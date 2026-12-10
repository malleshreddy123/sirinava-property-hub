import { PaymentMilestone, PropertyRecord, TowerSpec } from '../types/property';

export type MilestoneStatus = 'completed' | 'in_progress' | 'upcoming';

export interface ConstructionMilestoneItem {
  id: string;
  stepNumber: number;
  phaseKey: 'approvals' | 'foundation' | 'structure' | 'mep_facade' | 'finishing' | 'handover';
  title: string;
  shortLabel: string;
  status: MilestoneStatus;
  statusLabel: string;
  dateLabel: string;
  completionPct: number;
  summary: string;
  deliverables: string[];
  linkedPaymentMilestone?: string;
}

export interface ConstructionTimelineSummary {
  scopeLabel: string;
  currentPhaseTitle: string;
  targetCompletionLabel: string;
  overallProgressPct: number;
  completedCount: number;
  totalCount: number;
  milestones: ConstructionMilestoneItem[];
}

const MONTH_INDEX: Record<string, number> = {
  jan: 0,
  january: 0,
  feb: 1,
  february: 1,
  mar: 2,
  march: 2,
  apr: 3,
  april: 3,
  may: 4,
  jun: 5,
  june: 5,
  jul: 6,
  july: 6,
  aug: 7,
  august: 7,
  sep: 8,
  sept: 8,
  september: 8,
  oct: 9,
  october: 9,
  nov: 10,
  november: 10,
  dec: 11,
  december: 11,
};

function parseCompletionDate(raw?: string): Date | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  const lower = trimmed.toLowerCase();
  if (!trimmed || lower === 'tbd' || lower.includes('oc received') || lower.includes('ready')) {
    return null;
  }

  // e.g. "Dec 2027" or "December 2027"
  const monthYear = trimmed.match(/([a-zA-Z]+)\s+(\d{4})/);
  if (monthYear) {
    const mIdx = MONTH_INDEX[monthYear[1].toLowerCase()];
    const yr = Number(monthYear[2]);
    if (mIdx !== undefined && Number.isFinite(yr)) {
      return new Date(yr, mIdx, 15);
    }
  }

  // e.g. "Q4 2027"
  const quarterYear = trimmed.match(/q([1-4])\s+(\d{4})/i);
  if (quarterYear) {
    const q = Number(quarterYear[1]);
    const yr = Number(quarterYear[2]);
    return new Date(yr, q * 3 - 1, 15);
  }

  // e.g. "2028"
  const yearOnly = trimmed.match(/\b(20\d{2})\b/);
  if (yearOnly) {
    return new Date(Number(yearOnly[1]), 11, 15);
  }

  return null;
}

function addMonths(base: Date, deltaMonths: number): Date {
  return new Date(base.getFullYear(), base.getMonth() + deltaMonths, 15);
}

function formatMonthYear(date: Date): string {
  return date.toLocaleDateString('en-IN', {
    month: 'short',
    year: 'numeric',
  });
}

function resolveActiveStageIndex(statusText: string, totalStages: number): number {
  const s = statusText.toLowerCase();
  if (s.includes('ready to move') || s.includes('oc received') || s.includes('completed') || s.includes('handed over')) {
    return totalStages; // All completed
  }
  if (s.includes('handover') || s.includes('possession') || s.includes('oc applied')) {
    return totalStages - 1;
  }
  if (s.includes('finishing') || s.includes('interior') || s.includes('flooring') || s.includes('painting')) {
    return Math.max(0, totalStages - 2);
  }
  if (s.includes('facade') || s.includes('glazing') || s.includes('mep') || s.includes('structure complete')) {
    return Math.min(totalStages - 1, 3);
  }
  if (s.includes('superstructure') || s.includes('slab') || s.includes('structure')) {
    return Math.min(totalStages - 1, 2);
  }
  if (s.includes('excavation') || s.includes('foundation') || s.includes('plinth') || s.includes('podium') || s.includes('new launch')) {
    return 1;
  }
  // Standard Under Construction fallback
  return Math.min(totalStages - 1, 2);
}

function findPaymentLink(
  schedule: PaymentMilestone[],
  keywords: string[]
): string | undefined {
  if (!schedule || schedule.length === 0) return undefined;
  const match = schedule.find((item) => {
    const text = `${item.milestone} ${item.notes}`.toLowerCase();
    return keywords.some((kw) => text.includes(kw));
  });
  if (!match) return undefined;
  return `${match.milestone} (${match.percentage})`;
}

export function buildConstructionTimeline(
  property: PropertyRecord,
  selectedTowerName?: string
): ConstructionTimelineSummary {
  const isPlot = property.propertyType === 'Plot';
  const isVilla = property.propertyType === 'Villa';

  const matchedTower: TowerSpec | undefined =
    selectedTowerName && selectedTowerName !== 'all'
      ? property.towers.find((t) => t.name === selectedTowerName)
      : property.towers[0];

  const scopeLabel =
    selectedTowerName && selectedTowerName !== 'all' && matchedTower
      ? matchedTower.name
      : property.towers.length > 0
        ? `Overall Development (${property.towers.length} ${
            isPlot ? 'Phases' : isVilla ? 'Clusters' : 'Towers'
          })`
        : property.title;

  const combinedStatusText =
    selectedTowerName && selectedTowerName !== 'all' && matchedTower
      ? `${matchedTower.status} ${matchedTower.completionDate}`
      : `${property.possessionStatus} ${property.towers.map((t) => `${t.status} ${t.completionDate}`).join(' ')}`;

  const parsedAnchor =
    parseCompletionDate(matchedTower?.completionDate) ||
    property.towers
      .map((t) => parseCompletionDate(t.completionDate))
      .find((d): d is Date => d !== null) ||
    new Date(new Date().getFullYear() + (property.possessionStatus === 'Ready to Move' ? 0 : 2), 11, 15);

  const schedule = property.costSheet?.paymentSchedule || [];

  const stageTemplates: Array<{
    phaseKey: ConstructionMilestoneItem['phaseKey'];
    title: string;
    shortLabel: string;
    monthOffset: number;
    summary: string;
    deliverables: string[];
    paymentKeywords: string[];
  }> = isPlot
    ? [
        {
          phaseKey: 'approvals',
          title: 'RERA & Layout Sanctions',
          shortLabel: 'Approvals',
          monthOffset: -18,
          summary: 'Master layout sanctioning, clear land title verification, and RERA project registration.',
          deliverables: ['RERA registration certificate', 'Survey & boundary demarcation', 'Master road alignment plan'],
          paymentKeywords: ['booking', 'allotment', 'agreement', 'launch'],
        },
        {
          phaseKey: 'foundation',
          title: 'Earthwork & Site Grading',
          shortLabel: 'Foundation',
          monthOffset: -14,
          summary: 'Site clearing, level compaction, peripheral compound walling, and stormwater drainage.',
          deliverables: ['Perimeter security wall', 'Soil compaction & grading', 'Rainwater harvesting trenches'],
          paymentKeywords: ['plinth', 'foundation', 'grading', 'earthwork'],
        },
        {
          phaseKey: 'structure',
          title: 'Internal Roads & Utilities',
          shortLabel: 'Structure',
          monthOffset: -8,
          summary: 'Blacktop carriageway laying, underground power cabling, water supply lines, and STP setup.',
          deliverables: ['30ft/40ft paved avenues', 'Underground electrical & fiber ducts', 'Sewage treatment & overhead tank'],
          paymentKeywords: ['road', 'infra', 'utility', 'superstructure', 'slab'],
        },
        {
          phaseKey: 'finishing',
          title: 'Landscaping & Clubhouse',
          shortLabel: 'Finishing',
          monthOffset: -3,
          summary: 'Avenue plantation, park gazebos, solar street lighting, and resident clubhouse completion.',
          deliverables: ['Central park & avenue trees', 'LED street illumination', 'Clubhouse & entry pavilion'],
          paymentKeywords: ['finish', 'amenity', 'clubhouse', 'landscape'],
        },
        {
          phaseKey: 'handover',
          title: 'Plot Demarcation & Handover',
          shortLabel: 'Handover',
          monthOffset: 0,
          summary: 'Final corner-stone numbering, release order verification, and sale deed registration.',
          deliverables: ['Numbered plot corner stones', 'Final release certificate', 'Sale deed & key possession'],
          paymentKeywords: ['possession', 'handover', 'oc', 'deed'],
        },
      ]
    : [
        {
          phaseKey: 'approvals',
          title: 'RERA & Design Sanctions',
          shortLabel: 'Approvals',
          monthOffset: -28,
          summary: 'Statutory plan approvals, environmental clearances, and RERA registration.',
          deliverables: ['RERA project registration', 'Structural & fire NOC', 'Soil bearing & geo-tech signoff'],
          paymentKeywords: ['booking', 'allotment', 'agreement', 'launch'],
        },
        {
          phaseKey: 'foundation',
          title: isVilla ? 'Foundation & Plinth Beams' : 'Excavation & Foundation',
          shortLabel: 'Foundation',
          monthOffset: -22,
          summary: isVilla
            ? 'Excavation, isolated footings, anti-termite treatment, and ground plinth beam casting.'
            : 'Deep excavation, pile foundation, retaining walls, and basement/podium slab completion.',
          deliverables: ['Footings & pile caps', 'Waterproofing & anti-termite layer', 'Plinth & podium slab casting'],
          paymentKeywords: ['foundation', 'plinth', 'podium', 'excavation'],
        },
        {
          phaseKey: 'structure',
          title: isVilla ? 'Villa Structure & Roof Slabs' : 'Superstructure & Core Slabs',
          shortLabel: 'Structure',
          monthOffset: -14,
          summary: isVilla
            ? 'RCC column framing, first & second floor slabs, staircase core, and terrace waterproofing.'
            : 'Progressive RCC floor slab casting, shear walls, lift shafts, and structural terrace.',
          deliverables: [
            matchedTower ? `${matchedTower.floors}-floor RCC structural frame` : 'Multi-floor RCC frame',
            'Brick / AAC block masonry',
            'Terrace structural slab',
          ],
          paymentKeywords: ['superstructure', 'slab', 'floor', 'terrace'],
        },
        {
          phaseKey: 'mep_facade',
          title: 'Facade, Glazing & MEP',
          shortLabel: 'MEP & Facade',
          monthOffset: -8,
          summary: 'External weather-shield plastering, double-glazed windows, plumbing risers, and electrical conduits.',
          deliverables: ['Acoustic / UPVC window frames', 'Concealed plumbing & HV cabling', 'Lift installation & fire lines'],
          paymentKeywords: ['plaster', 'mep', 'facade', 'brickwork'],
        },
        {
          phaseKey: 'finishing',
          title: 'Interior Finishing & Amenities',
          shortLabel: 'Finishing',
          monthOffset: -3,
          summary: 'Vitrified/marble flooring, modular fixtures, painting, lobby interiors, and clubhouse handover.',
          deliverables: ['Flooring & bathroom CP fittings', 'Exterior texture & interior paint', 'Clubhouse & landscaped courts'],
          paymentKeywords: ['finish', 'flooring', 'interior', 'tile'],
        },
        {
          phaseKey: 'handover',
          title: 'OC Receipt & Handover',
          shortLabel: 'Handover',
          monthOffset: 0,
          summary: 'Final quality snag inspection, Occupancy Certificate receipt, and residence key handover.',
          deliverables: ['Occupancy Certificate (OC)', 'Pre-handover snag clearance', 'Deed registration & keys'],
          paymentKeywords: ['possession', 'handover', 'oc', 'deed'],
        },
      ];

  const activeIndex = resolveActiveStageIndex(combinedStatusText, stageTemplates.length);
  const allCompleted = activeIndex >= stageTemplates.length;

  const milestones: ConstructionMilestoneItem[] = stageTemplates.map((tpl, idx) => {
    let status: MilestoneStatus = 'upcoming';
    let statusLabel = 'Upcoming';
    let completionPct = 0;

    if (allCompleted || idx < activeIndex) {
      status = 'completed';
      statusLabel = 'Completed';
      completionPct = 100;
    } else if (idx === activeIndex) {
      status = 'in_progress';
      statusLabel = 'In Progress';
      completionPct = 55;
    }

    const milestoneDate = addMonths(parsedAnchor, tpl.monthOffset);
    const isFinalReady =
      allCompleted && idx === stageTemplates.length - 1;
    const rawTarget =
      idx === stageTemplates.length - 1 &&
      matchedTower?.completionDate &&
      !matchedTower.completionDate.toLowerCase().includes('tbd')
        ? matchedTower.completionDate
        : formatMonthYear(milestoneDate);

    const dateLabel = isFinalReady
      ? matchedTower?.completionDate || 'OC Received'
      : status === 'completed'
        ? `Done · ${rawTarget}`
        : status === 'in_progress'
          ? `Active · Target ${rawTarget}`
          : `Target · ${rawTarget}`;

    return {
      id: `${property.id}-ms-${tpl.phaseKey}`,
      stepNumber: idx + 1,
      phaseKey: tpl.phaseKey,
      title: tpl.title,
      shortLabel: tpl.shortLabel,
      status,
      statusLabel,
      dateLabel,
      completionPct,
      summary: tpl.summary,
      deliverables: tpl.deliverables,
      linkedPaymentMilestone: findPaymentLink(schedule, tpl.paymentKeywords),
    };
  });

  const completedCount = milestones.filter((m) => m.status === 'completed').length;
  const totalCount = milestones.length;
  const weightedSum = milestones.reduce((acc, m) => acc + m.completionPct, 0);
  const overallProgressPct = Math.round(weightedSum / totalCount);

  const activeMilestone =
    milestones.find((m) => m.status === 'in_progress') ||
    milestones[milestones.length - 1];

  const targetCompletionLabel =
    allCompleted
      ? 'Ready for Handover'
      : matchedTower?.completionDate || formatMonthYear(parsedAnchor);

  return {
    scopeLabel,
    currentPhaseTitle: allCompleted
      ? 'All Phases Completed'
      : activeMilestone.title,
    targetCompletionLabel,
    overallProgressPct,
    completedCount,
    totalCount,
    milestones,
  };
}
