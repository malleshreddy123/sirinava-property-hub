import {
  CarpetAreaRoom,
  FlatConfig,
  NormalizedLayoutBox,
  PropertyType,
} from '../types/property';
import { resolveEffectiveCarpetAreaSqFt } from './carpetAreaCalculator';

export type RoomCategory =
  | 'living'
  | 'bedroom'
  | 'kitchen'
  | 'bathroom'
  | 'balcony'
  | 'utility'
  | 'circulation'
  | 'specialty'
  | 'site';

export type FixtureType =
  | 'sofa_dining'
  | 'bed_master'
  | 'bed_single'
  | 'kitchen'
  | 'bath'
  | 'balcony'
  | 'home_theater'
  | 'foyer'
  | 'study'
  | 'none';

export type WallSide = 'top' | 'right' | 'bottom' | 'left' | 'none';

export interface BlueprintRoom {
  id: string;
  name: string;
  category: RoomCategory;
  x: number;
  y: number;
  width: number;
  height: number;
  areaSqFt: number;
  dimensionsLabel: string;
  doorSide: WallSide;
  windowSide: WallSide;
  fixtureType: FixtureType;
  imageBounds?: NormalizedLayoutBox;
  isMainEntrance?: boolean;
}

export interface BlueprintLayoutResult {
  canvasWidth: number;
  canvasHeight: number;
  outerFrame: { x: number; y: number; width: number; height: number };
  rooms: BlueprintRoom[];
  carpetAreaSqFt: number;
  superBuiltUpSqFt: number;
  balconyAreaSqFt: number;
  utilityAreaSqFt: number;
  wallAndCommonAreaSqFt: number;
  dataSource: 'measured_floor_plan' | 'unit_spec_parametric';
  isExactFromDrawing?: boolean;
  facingAngleDeg: number;
  scaleLabel: string;
  floorLevelLabel?: string;
  roadWidthFt?: number;
  isCornerUnit?: boolean;
  plotSizeSqYards?: number;
}

export function getFacingAngleDeg(facing?: string): number {
  const f = (facing || '').trim().toLowerCase();
  if (f.includes('north-east') || f === 'ne') return 45;
  if (f.includes('north-west') || f === 'nw') return 315;
  if (f.includes('south-east') || f === 'se') return 135;
  if (f.includes('south-west') || f === 'sw') return 225;
  if (f.includes('east')) return 90;
  if (f.includes('south')) return 180;
  if (f.includes('west')) return 270;
  return 0; // North default
}

export function formatFeetInches(feetDecimal: number): string {
  const safe = Math.max(3, feetDecimal);
  const wholeFeet = Math.floor(safe);
  let inches = Math.round((safe - wholeFeet) * 12);
  let finalFeet = wholeFeet;
  if (inches >= 12) {
    finalFeet += 1;
    inches = 0;
  }
  return `${finalFeet}'${String(inches).padStart(2, '0')}"`;
}

function classifyRoom(name: string): {
  category: RoomCategory;
  fixtureType: FixtureType;
} {
  const n = name.toLowerCase();
  if (n.includes('balcon') || n.includes('sit-out') || n.includes('sitout') || n.includes('deck') || n.includes('terrace') || n.includes('patio') || n.includes('verandah')) {
    return { category: 'balcony', fixtureType: 'balcony' };
  }
  if (n.includes('theater') || n.includes('theatre') || n.includes('media')) {
    return { category: 'specialty', fixtureType: 'home_theater' };
  }
  if (n.includes('study') || n.includes('office') || n.includes('pooja') || n.includes('puja')) {
    return { category: 'specialty', fixtureType: 'study' };
  }
  if (n.includes('living') || n.includes('dining') || n.includes('lounge') || n.includes('drawing') || n.includes('hall')) {
    return { category: 'living', fixtureType: 'sofa_dining' };
  }
  if (n.includes('master')) {
    return { category: 'bedroom', fixtureType: 'bed_master' };
  }
  if (n.includes('bed') || n.includes('suite') || n.includes('guest') || n.includes('maid') || n.includes('servant')) {
    return { category: 'bedroom', fixtureType: 'bed_single' };
  }
  if (n.includes('kitchen') || n.includes('pantry')) {
    return { category: 'kitchen', fixtureType: 'kitchen' };
  }
  if (n.includes('utility') || n.includes('wash') || n.includes('store') || n.includes('laundry')) {
    return { category: 'utility', fixtureType: 'none' };
  }
  if (n.includes('bath') || n.includes('toilet') || n.includes('wc') || n.includes('powder')) {
    return { category: 'bathroom', fixtureType: 'bath' };
  }
  if (n.includes('foyer') || n.includes('entry') || n.includes('lobby') || n.includes('passage') || n.includes('corridor') || n.includes('dress') || n.includes('walk-in')) {
    return { category: 'circulation', fixtureType: 'foyer' };
  }
  return { category: 'living', fixtureType: 'none' };
}

export type AreaDisplayUnit = 'sqft' | 'sqm';

export function formatAreaByUnit(areaSqFt: number, unit: AreaDisplayUnit): string {
  const safe = Math.max(0, Number(areaSqFt) || 0);
  if (unit === 'sqm') {
    const sqm = safe * 0.092903;
    return `${sqm.toFixed(2)} Sq.M`;
  }
  return `${Math.round(safe).toLocaleString()} Sq.Ft`;
}

export function formatFeetInchesSpaced(feetDecimal: number): string {
  const safe = Math.max(2, feetDecimal);
  const wholeFeet = Math.floor(safe);
  let inches = Math.round((safe - wholeFeet) * 12);
  let finalFeet = wholeFeet;
  if (inches >= 12) {
    finalFeet += 1;
    inches = 0;
  }
  return `${finalFeet}' ${inches}"`;
}

export function formatDimensionsByUnit(
  dimensionsLabel: string,
  areaSqFt: number,
  unit: AreaDisplayUnit
): string {
  const parsed = parseDimensionPair(dimensionsLabel);
  if (parsed) {
    if (unit === 'sqm') {
      const wM = (parsed.wFt * 0.3048).toFixed(2);
      const hM = (parsed.hFt * 0.3048).toFixed(2);
      return `${wM}m X ${hM}m`;
    }
    return `${formatFeetInchesSpaced(parsed.wFt)} X ${formatFeetInchesSpaced(parsed.hFt)}`;
  }
  const safeArea = Math.max(16, areaSqFt || 100);
  const wFt = Math.sqrt(safeArea * 1.15);
  const hFt = safeArea / wFt;
  if (unit === 'sqm') {
    return `${(wFt * 0.3048).toFixed(2)}m X ${(hFt * 0.3048).toFixed(2)}m`;
  }
  return `${formatFeetInchesSpaced(wFt)} X ${formatFeetInchesSpaced(hFt)}`;
}

export function parseDimensionPair(raw: string): { wFt: number; hFt: number } | null {
  if (!raw) return null;
  const cleaned = raw
    .replace(/×/g, 'x')
    .replace(/\*/g, 'x')
    .toLowerCase();
  const parts = cleaned.split(/\s*x\s*/);
  if (parts.length !== 2) return null;

  const parseToken = (tok: string): number | null => {
    const ftInMatch = tok.match(/(\d+(?:\.\d+)?)\s*['’ft-]+\s*(\d+(?:\.\d+)?)?\s*["”in]?/);
    if (ftInMatch) {
      const ft = Number(ftInMatch[1]);
      const inch = ftInMatch[2] ? Number(ftInMatch[2]) : 0;
      if (Number.isFinite(ft) && ft > 0) {
        return ft + inch / 12;
      }
    }
    const meterMatch = tok.match(/(\d+(?:\.\d+)?)\s*m\b/);
    if (meterMatch) {
      const m = Number(meterMatch[1]);
      if (Number.isFinite(m) && m > 0) return m * 3.28084;
    }
    const numMatch = tok.match(/(\d+(?:\.\d+)?)/);
    if (numMatch) {
      const n = Number(numMatch[1]);
      if (Number.isFinite(n) && n > 0) return n;
    }
    return null;
  };

  const wFt = parseToken(parts[0]);
  const hFt = parseToken(parts[1]);
  if (!wFt || !hFt) return null;
  return { wFt, hFt };
}

function parseBhkCount(bhk: string, label: string): number {
  const match = `${bhk} ${label}`.match(/(\d+)\s*bhk/i);
  if (match) {
    return Math.max(1, Math.min(6, Number(match[1])));
  }
  if (/studio|1\s*rk/i.test(`${bhk} ${label}`)) return 1;
  return 3;
}

interface RawSpecRoom {
  id: string;
  name: string;
  category: RoomCategory;
  fixtureType: FixtureType;
  areaSqFt: number;
  dimensionsLabel: string;
  aspectRatio: number;
  imageBounds?: NormalizedLayoutBox;
  doorSide?: WallSide;
  windowSide?: WallSide;
  isMainEntrance?: boolean;
}

/**
 * Clean recursive binary space partition (squarified strip treemap)
 * that packs architectural rooms inside a bounding frame with zero overlap.
 */
function packRoomsIntoRect(
  items: RawSpecRoom[],
  frame: { x: number; y: number; width: number; height: number }
): BlueprintRoom[] {
  if (items.length === 0) return [];
  if (items.length === 1) {
    const r = items[0];
    const onTop = frame.y < 140;
    const onLeft = frame.x < 140;
    const onRight = frame.x + frame.width > 640;
    const windowSide: WallSide = onTop
      ? 'top'
      : onRight
        ? 'right'
        : onLeft
          ? 'left'
          : 'bottom';
    const doorSide: WallSide =
      windowSide === 'bottom'
        ? 'top'
        : windowSide === 'top'
          ? 'bottom'
          : windowSide === 'left'
            ? 'right'
            : 'left';

    return [
      {
        id: r.id,
        name: r.name,
        category: r.category,
        x: Math.round(frame.x),
        y: Math.round(frame.y),
        width: Math.round(frame.width),
        height: Math.round(frame.height),
        areaSqFt: r.areaSqFt,
        dimensionsLabel: r.dimensionsLabel,
        doorSide,
        windowSide,
        fixtureType: r.fixtureType,
        ...(r.imageBounds ? { imageBounds: r.imageBounds } : {}),
      },
    ];
  }

  const totalArea = items.reduce((sum, item) => sum + Math.max(1, item.areaSqFt), 0);
  // Partition items into two balanced halves preserving architectural ordering
  let running = 0;
  let splitIdx = 1;
  let bestDiff = Infinity;
  for (let i = 0; i < items.length - 1; i++) {
    running += Math.max(1, items[i].areaSqFt);
    const diff = Math.abs(running - totalArea / 2);
    if (diff < bestDiff) {
      bestDiff = diff;
      splitIdx = i + 1;
    }
  }

  const firstGroup = items.slice(0, splitIdx);
  const secondGroup = items.slice(splitIdx);
  const firstArea = firstGroup.reduce((s, r) => s + Math.max(1, r.areaSqFt), 0);
  const ratio = firstArea / Math.max(1, totalArea);

  const splitHorizontally = frame.width >= frame.height * 1.1;

  if (splitHorizontally) {
    const w1 = frame.width * ratio;
    const w2 = frame.width - w1;
    return [
      ...packRoomsIntoRect(firstGroup, {
        x: frame.x,
        y: frame.y,
        width: w1,
        height: frame.height,
      }),
      ...packRoomsIntoRect(secondGroup, {
        x: frame.x + w1,
        y: frame.y,
        width: w2,
        height: frame.height,
      }),
    ];
  }

  const h1 = frame.height * ratio;
  const h2 = frame.height - h1;
  return [
    ...packRoomsIntoRect(firstGroup, {
      x: frame.x,
      y: frame.y,
      width: frame.width,
      height: h1,
    }),
    ...packRoomsIntoRect(secondGroup, {
      x: frame.x,
      y: frame.y + h1,
      width: frame.width,
      height: h2,
    }),
  ];
}

function makeRoomDims(areaSqFt: number, aspect = 1.2): string {
  const safeArea = Math.max(18, areaSqFt);
  const w = Math.sqrt(safeArea * aspect);
  const h = safeArea / w;
  return `${formatFeetInches(w)} × ${formatFeetInches(h)}`;
}

function hasValidBounds(b?: NormalizedLayoutBox): b is NormalizedLayoutBox {
  return Boolean(
    b &&
      Number.isFinite(b.xMin) &&
      Number.isFinite(b.yMin) &&
      Number.isFinite(b.xMax) &&
      Number.isFinite(b.yMax) &&
      b.xMax > b.xMin + 8 &&
      b.yMax > b.yMin + 8
  );
}

/**
 * Snap nearly-aligned edge coordinates (within thresholdPx) onto shared architectural wall lines
 * so adjacent rooms extracted from vision bounds lock edge-to-edge cleanly.
 */
function snapAxisCoordinates(values: number[], thresholdPx = 16): Map<number, number> {
  const unique = Array.from(new Set(values)).sort((a, b) => a - b);
  const mapping = new Map<number, number>();
  if (unique.length === 0) return mapping;

  let cluster: number[] = [unique[0]];
  const flushCluster = () => {
    const avg = Math.round(cluster.reduce((s, v) => s + v, 0) / cluster.length);
    for (const v of cluster) {
      mapping.set(v, avg);
    }
  };

  for (let i = 1; i < unique.length; i++) {
    if (unique[i] - cluster[cluster.length - 1] <= thresholdPx) {
      cluster.push(unique[i]);
    } else {
      flushCluster();
      cluster = [unique[i]];
    }
  }
  flushCluster();
  return mapping;
}

function buildExactBoundedLayout(
  specRooms: RawSpecRoom[],
  canvasWidth: number,
  canvasHeight: number
): {
  outerFrame: { x: number; y: number; width: number; height: number };
  rooms: BlueprintRoom[];
} {
  const bounded = specRooms.filter((r) => hasValidBounds(r.imageBounds));
  const unbounded = specRooms.filter((r) => !hasValidBounds(r.imageBounds));

  let uXMin = Infinity;
  let uYMin = Infinity;
  let uXMax = -Infinity;
  let uYMax = -Infinity;
  for (const r of bounded) {
    const b = r.imageBounds!;
    if (b.xMin < uXMin) uXMin = b.xMin;
    if (b.yMin < uYMin) uYMin = b.yMin;
    if (b.xMax > uXMax) uXMax = b.xMax;
    if (b.yMax > uYMax) uYMax = b.yMax;
  }

  const uW = Math.max(40, uXMax - uXMin);
  const uH = Math.max(40, uYMax - uYMin);

  const maxDrawW = canvasWidth - 128; // 672
  const maxDrawH = canvasHeight - 112; // 408
  const reserveRightW = unbounded.length > 0 ? 116 : 0;
  const fitScale = Math.min((maxDrawW - reserveRightW) / uW, maxDrawH / uH);

  const drawW = Math.round(uW * fitScale);
  const drawH = Math.round(uH * fitScale);
  const offsetX = Math.round((canvasWidth - (drawW + reserveRightW)) / 2);
  const offsetY = Math.round((canvasHeight - drawH) / 2);

  interface RectRoom {
    spec: RawSpecRoom;
    x1: number;
    y1: number;
    x2: number;
    y2: number;
  }

  const rects: RectRoom[] = bounded.map((r) => {
    const b = r.imageBounds!;
    const x1 = Math.round(offsetX + (b.xMin - uXMin) * fitScale);
    const y1 = Math.round(offsetY + (b.yMin - uYMin) * fitScale);
    const x2 = Math.max(x1 + 26, Math.round(offsetX + (b.xMax - uXMin) * fitScale));
    const y2 = Math.max(y1 + 24, Math.round(offsetY + (b.yMax - uYMin) * fitScale));
    return { spec: r, x1, y1, x2, y2 };
  });

  // Snap shared wall coordinates cleanly along X and Y
  const snapX = snapAxisCoordinates(
    rects.flatMap((r) => [r.x1, r.x2]),
    16
  );
  const snapY = snapAxisCoordinates(
    rects.flatMap((r) => [r.y1, r.y2]),
    16
  );
  for (const r of rects) {
    const nx1 = snapX.get(r.x1) ?? r.x1;
    const nx2 = snapX.get(r.x2) ?? r.x2;
    const ny1 = snapY.get(r.y1) ?? r.y1;
    const ny2 = snapY.get(r.y2) ?? r.y2;
    r.x1 = nx1;
    r.x2 = Math.max(nx1 + 26, nx2);
    r.y1 = ny1;
    r.y2 = Math.max(ny1 + 24, ny2);
  }

  // Gently resolve partial wall overlaps between neighboring rooms without shrinking rooms below minimum
  for (let i = 0; i < rects.length; i++) {
    for (let j = i + 1; j < rects.length; j++) {
      const a = rects[i];
      const b = rects[j];
      const ox = Math.min(a.x2, b.x2) - Math.max(a.x1, b.x1);
      const oy = Math.min(a.y2, b.y2) - Math.max(a.y1, b.y1);
      if (ox <= 3 || oy <= 3) continue;
      const areaA = (a.x2 - a.x1) * (a.y2 - a.y1);
      const areaB = (b.x2 - b.x1) * (b.y2 - b.y1);
      if (ox * oy > Math.min(areaA, areaB) * 0.65) continue;

      if (ox <= oy) {
        const acx = (a.x1 + a.x2) / 2;
        const bcx = (b.x1 + b.x2) / 2;
        if (acx <= bcx) {
          const mid = Math.round((a.x2 + b.x1) / 2);
          if (mid - a.x1 >= 26 && b.x2 - mid >= 26) {
            a.x2 = mid;
            b.x1 = mid;
          }
        } else {
          const mid = Math.round((b.x2 + a.x1) / 2);
          if (mid - b.x1 >= 26 && a.x2 - mid >= 26) {
            b.x2 = mid;
            a.x1 = mid;
          }
        }
      } else {
        const acy = (a.y1 + a.y2) / 2;
        const bcy = (b.y1 + b.y2) / 2;
        if (acy <= bcy) {
          const mid = Math.round((a.y2 + b.y1) / 2);
          if (mid - a.y1 >= 24 && b.y2 - mid >= 24) {
            a.y2 = mid;
            b.y1 = mid;
          }
        } else {
          const mid = Math.round((b.y2 + a.y1) / 2);
          if (mid - b.y1 >= 24 && a.y2 - mid >= 24) {
            b.y2 = mid;
            a.y1 = mid;
          }
        }
      }
    }
  }

  // Place any rare unbounded rooms neatly in a side column so nothing overlaps
  if (unbounded.length > 0) {
    const extraX = offsetX + drawW;
    const eachH = Math.max(30, Math.floor(drawH / unbounded.length));
    unbounded.forEach((spec, idx) => {
      const y1 = offsetY + idx * eachH;
      const y2 = idx === unbounded.length - 1 ? offsetY + drawH : y1 + eachH;
      rects.push({
        spec,
        x1: extraX,
        y1,
        x2: extraX + reserveRightW,
        y2,
      });
    });
  }

  const finalMinX = Math.min(...rects.map((r) => r.x1));
  const finalMinY = Math.min(...rects.map((r) => r.y1));
  const finalMaxX = Math.max(...rects.map((r) => r.x2));
  const finalMaxY = Math.max(...rects.map((r) => r.y2));

  const outerFrame = {
    x: finalMinX,
    y: finalMinY,
    width: Math.max(60, finalMaxX - finalMinX),
    height: Math.max(60, finalMaxY - finalMinY),
  };

  // Compute adjacency & infer doorSide / windowSide whenever explicit side wasn't supplied
  const edgeTouchTol = 12;
  const overlapLen = (a1: number, a2: number, b1: number, b2: number) =>
    Math.max(0, Math.min(a2, b2) - Math.max(a1, b1));

  const rooms: BlueprintRoom[] = rects.map((r, idx) => {
    const rw = r.x2 - r.x1;
    const rh = r.y2 - r.y1;

    const sideStats: Record<
      'top' | 'bottom' | 'left' | 'right',
      { sharedRatio: number; touchesSocial: boolean; touchesNeighbor: boolean; len: number }
    > = {
      top: { sharedRatio: 0, touchesSocial: false, touchesNeighbor: false, len: rw },
      bottom: { sharedRatio: 0, touchesSocial: false, touchesNeighbor: false, len: rw },
      left: { sharedRatio: 0, touchesSocial: false, touchesNeighbor: false, len: rh },
      right: { sharedRatio: 0, touchesSocial: false, touchesNeighbor: false, len: rh },
    };

    rects.forEach((other, oIdx) => {
      if (oIdx === idx) return;
      const isSocial =
        other.spec.category === 'living' || other.spec.category === 'circulation';

      if (Math.abs(r.y1 - other.y2) <= edgeTouchTol) {
        const ov = overlapLen(r.x1, r.x2, other.x1, other.x2);
        if (ov > 10) {
          sideStats.top.sharedRatio = Math.min(1, sideStats.top.sharedRatio + ov / rw);
          sideStats.top.touchesNeighbor = true;
          if (isSocial) sideStats.top.touchesSocial = true;
        }
      }
      if (Math.abs(r.y2 - other.y1) <= edgeTouchTol) {
        const ov = overlapLen(r.x1, r.x2, other.x1, other.x2);
        if (ov > 10) {
          sideStats.bottom.sharedRatio = Math.min(1, sideStats.bottom.sharedRatio + ov / rw);
          sideStats.bottom.touchesNeighbor = true;
          if (isSocial) sideStats.bottom.touchesSocial = true;
        }
      }
      if (Math.abs(r.x1 - other.x2) <= edgeTouchTol) {
        const ov = overlapLen(r.y1, r.y2, other.y1, other.y2);
        if (ov > 10) {
          sideStats.left.sharedRatio = Math.min(1, sideStats.left.sharedRatio + ov / rh);
          sideStats.left.touchesNeighbor = true;
          if (isSocial) sideStats.left.touchesSocial = true;
        }
      }
      if (Math.abs(r.x2 - other.x1) <= edgeTouchTol) {
        const ov = overlapLen(r.y1, r.y2, other.y1, other.y2);
        if (ov > 10) {
          sideStats.right.sharedRatio = Math.min(1, sideStats.right.sharedRatio + ov / rh);
          sideStats.right.touchesNeighbor = true;
          if (isSocial) sideStats.right.touchesSocial = true;
        }
      }
    });

    const sidesOrder: Array<'top' | 'bottom' | 'left' | 'right'> = [
      'top',
      'right',
      'bottom',
      'left',
    ];

    let windowSide: WallSide = r.spec.windowSide || 'none';
    if (!r.spec.windowSide) {
      const exposedSides = sidesOrder
        .filter((s) => sideStats[s].sharedRatio < 0.3)
        .sort((a, b) => sideStats[b].len - sideStats[a].len);
      if (r.spec.category === 'balcony' && exposedSides.length > 0) {
        windowSide = exposedSides[0];
      } else if (
        r.spec.category !== 'circulation' &&
        !r.spec.isMainEntrance &&
        exposedSides.length > 0
      ) {
        windowSide = exposedSides[0];
      }
    }

    let doorSide: WallSide = r.spec.doorSide || 'none';
    if (!r.spec.doorSide) {
      if (r.spec.fixtureType === 'foyer' || r.spec.isMainEntrance) {
        const exposed = sidesOrder.find((s) => sideStats[s].sharedRatio < 0.3);
        doorSide = exposed || 'top';
      } else {
        const socialTouch = sidesOrder.find(
          (s) => sideStats[s].touchesSocial && s !== windowSide
        );
        const anyTouch = sidesOrder.find(
          (s) => sideStats[s].touchesNeighbor && s !== windowSide
        );
        doorSide = socialTouch || anyTouch || (windowSide === 'top' ? 'bottom' : 'top');
      }
    }

    return {
      id: r.spec.id,
      name: r.spec.name,
      category: r.spec.category,
      x: r.x1,
      y: r.y1,
      width: rw,
      height: rh,
      areaSqFt: r.spec.areaSqFt,
      dimensionsLabel: r.spec.dimensionsLabel,
      doorSide,
      windowSide,
      fixtureType: r.spec.fixtureType,
      ...(r.spec.imageBounds ? { imageBounds: r.spec.imageBounds } : {}),
      ...(r.spec.isMainEntrance || r.spec.fixtureType === 'foyer'
        ? { isMainEntrance: true }
        : {}),
    };
  });

  return { outerFrame, rooms };
}

function buildMeasuredLayout(
  cfg: FlatConfig,
  measuredRooms: CarpetAreaRoom[]
): BlueprintLayoutResult {
  const canvasWidth = 800;
  const canvasHeight = 520;
  const defaultOuterFrame = { x: 64, y: 56, width: 672, height: 408 };

  const orderWeight: Record<RoomCategory, number> = {
    circulation: 1,
    living: 2,
    balcony: 3,
    kitchen: 4,
    utility: 5,
    specialty: 6,
    bedroom: 7,
    bathroom: 8,
    site: 9,
  };

  const specRooms: RawSpecRoom[] = measuredRooms
    .filter((r) => r.room && r.areaSqFt > 0)
    .map((r, idx) => {
      const cls = classifyRoom(r.room);
      const parsed = parseDimensionPair(r.dimensions);
      const aspect = parsed ? parsed.wFt / Math.max(0.4, parsed.hFt) : 1.2;
      return {
        id: `room-${idx}-${r.room.toLowerCase().replace(/[^a-z0-9]/g, '')}`,
        name: r.room,
        category: cls.category,
        fixtureType: cls.fixtureType,
        areaSqFt: Math.round(r.areaSqFt),
        dimensionsLabel: r.dimensions || makeRoomDims(r.areaSqFt, aspect),
        aspectRatio: aspect,
        ...(r.bounds ? { imageBounds: r.bounds } : {}),
        ...(r.doorSide ? { doorSide: r.doorSide } : {}),
        ...(r.windowSide ? { windowSide: r.windowSide } : {}),
        ...(r.isMainEntrance ? { isMainEntrance: true } : {}),
      };
    });

  const balconyTotal = specRooms
    .filter((r) => r.category === 'balcony')
    .reduce((s, r) => s + r.areaSqFt, 0);
  const utilityTotal = specRooms
    .filter((r) => r.category === 'utility')
    .reduce((s, r) => s + r.areaSqFt, 0);
  const carpetArea = resolveEffectiveCarpetAreaSqFt({
    carpetAreaSqFt: cfg.carpetAreaSqFt,
    carpetAreaRooms: measuredRooms,
    superBuiltUpSqFt: cfg.superBuiltUpSqFt,
  });
  const sbuArea = Math.max(carpetArea, Math.round(cfg.superBuiltUpSqFt || carpetArea));

  const boundedCount = specRooms.filter((r) => hasValidBounds(r.imageBounds)).length;
  const useExactBounds =
    boundedCount >= 2 && boundedCount >= Math.ceil(specRooms.length * 0.5);

  if (useExactBounds) {
    const exact = buildExactBoundedLayout(specRooms, canvasWidth, canvasHeight);
    return {
      canvasWidth,
      canvasHeight,
      outerFrame: exact.outerFrame,
      rooms: exact.rooms,
      carpetAreaSqFt: carpetArea,
      superBuiltUpSqFt: sbuArea,
      balconyAreaSqFt: balconyTotal,
      utilityAreaSqFt: utilityTotal,
      wallAndCommonAreaSqFt: Math.max(0, sbuArea - carpetArea),
      dataSource: 'measured_floor_plan',
      isExactFromDrawing: true,
      facingAngleDeg: getFacingAngleDeg(cfg.facing),
      scaleLabel: `${cfg.label} · Synced to Exact Drawing`,
    };
  }

  const sortedRooms = [...specRooms].sort(
    (a, b) => orderWeight[a.category] - orderWeight[b.category]
  );

  // Separate explicit balconies onto exterior edge strip if present
  const balconyRooms = sortedRooms.filter((r) => r.category === 'balcony');
  const interiorRooms = sortedRooms.filter((r) => r.category !== 'balcony');

  let rooms: BlueprintRoom[] = [];
  if (balconyRooms.length > 0 && interiorRooms.length > 0) {
    const balconyStripH = Math.min(78, Math.max(52, Math.round(defaultOuterFrame.height * 0.16)));
    const interiorFrame = {
      x: defaultOuterFrame.x,
      y: defaultOuterFrame.y,
      width: defaultOuterFrame.width,
      height: defaultOuterFrame.height - balconyStripH,
    };
    const balconyFrame = {
      x: defaultOuterFrame.x,
      y: defaultOuterFrame.y + interiorFrame.height,
      width: defaultOuterFrame.width,
      height: balconyStripH,
    };
    rooms = [
      ...packRoomsIntoRect(interiorRooms, interiorFrame),
      ...packRoomsIntoRect(balconyRooms, balconyFrame),
    ];
  } else {
    rooms = packRoomsIntoRect(sortedRooms, defaultOuterFrame);
  }

  return {
    canvasWidth,
    canvasHeight,
    outerFrame: defaultOuterFrame,
    rooms,
    carpetAreaSqFt: carpetArea,
    superBuiltUpSqFt: sbuArea,
    balconyAreaSqFt: balconyTotal,
    utilityAreaSqFt: utilityTotal,
    wallAndCommonAreaSqFt: Math.max(0, sbuArea - carpetArea),
    dataSource: 'measured_floor_plan',
    isExactFromDrawing: false,
    facingAngleDeg: getFacingAngleDeg(cfg.facing),
    scaleLabel: `${cfg.label} · Measured Plan Schedule`,
  };
}

function buildOpenPlotLayout(cfg: FlatConfig): BlueprintLayoutResult {
  const canvasWidth = 800;
  const canvasHeight = 520;
  const sqYards =
    cfg.plotSizeSqYards && cfg.plotSizeSqYards > 0
      ? Math.round(cfg.plotSizeSqYards)
      : Math.max(120, Math.round((cfg.superBuiltUpSqFt || 1800) / 9));
  const sqFt = sqYards * 9;

  // Realistic plot proportions (e.g. 30x60, 40x60, 50x80)
  const depthFt = sqFt >= 3600 ? 80 : sqFt >= 2400 ? 60 : 50;
  const widthFt = Math.max(24, Math.round(sqFt / depthFt));
  const actualDepthFt = Math.max(30, Math.round(sqFt / widthFt));

  const outerFrame = { x: 140, y: 74, width: 520, height: 356 };
  const setback = 44;

  const rooms: BlueprintRoom[] = [
    {
      id: 'plot-buildable',
      name: `Buildable Envelope (${sqYards} Sq.Yds)`,
      category: 'site',
      x: outerFrame.x + setback,
      y: outerFrame.y + setback,
      width: outerFrame.width - setback * 2,
      height: outerFrame.height - setback * 2,
      areaSqFt: Math.round(sqFt * 0.65),
      dimensionsLabel: `${formatFeetInches(widthFt - 8)} × ${formatFeetInches(actualDepthFt - 10)}`,
      doorSide: 'bottom',
      windowSide: 'top',
      fixtureType: 'none',
    },
    {
      id: 'plot-front-yard',
      name: 'Front Setback & Lawn',
      category: 'balcony',
      x: outerFrame.x + setback,
      y: outerFrame.y + outerFrame.height - setback,
      width: outerFrame.width - setback * 2,
      height: setback,
      areaSqFt: Math.round(sqFt * 0.15),
      dimensionsLabel: `${formatFeetInches(widthFt - 8)} × 6'0"`,
      doorSide: 'none',
      windowSide: 'bottom',
      fixtureType: 'balcony',
    },
    {
      id: 'plot-rear-setback',
      name: 'Rear & Side Setbacks',
      category: 'circulation',
      x: outerFrame.x,
      y: outerFrame.y,
      width: outerFrame.width,
      height: setback,
      areaSqFt: Math.round(sqFt * 0.2),
      dimensionsLabel: `${formatFeetInches(widthFt)} × 4'6"`,
      doorSide: 'none',
      windowSide: 'top',
      fixtureType: 'none',
    },
  ];

  return {
    canvasWidth,
    canvasHeight,
    outerFrame,
    rooms,
    carpetAreaSqFt: sqFt,
    superBuiltUpSqFt: sqFt,
    balconyAreaSqFt: 0,
    utilityAreaSqFt: 0,
    wallAndCommonAreaSqFt: 0,
    dataSource: 'unit_spec_parametric',
    facingAngleDeg: getFacingAngleDeg(cfg.facing),
    scaleLabel: `${sqYards} Sq.Yds (${widthFt}' × ${actualDepthFt}')`,
    roadWidthFt: cfg.roadWidthFt || 40,
    isCornerUnit: cfg.isCornerUnit,
    plotSizeSqYards: sqYards,
  };
}

function buildParametricResidentialLayout(
  cfg: FlatConfig,
  propertyType: PropertyType,
  floorLevel?: string
): BlueprintLayoutResult {
  const canvasWidth = 800;
  const canvasHeight = 520;
  const outerFrame = { x: 64, y: 54, width: 672, height: 412 };

  const bhkCount = parseBhkCount(cfg.bhk || '', cfg.label || '');
  const sbu = Math.max(550, Math.round(cfg.superBuiltUpSqFt || bhkCount * 560));
  const bathrooms = Math.max(1, Math.min(6, Math.round(cfg.bathrooms || bhkCount)));
  const balconies = Math.max(
    0,
    Math.min(4, Math.round(cfg.balconies ?? (bhkCount >= 3 ? 2 : 1)))
  );
  const isVilla = propertyType === 'Villa';

  const balconyAreaEach = Math.max(36, Math.round(sbu * 0.032));
  const totalBalconyArea = balconies * balconyAreaEach;
  const rawCarpet =
    cfg.carpetAreaSqFt > 0 && cfg.carpetAreaSqFt <= sbu
      ? Math.round(cfg.carpetAreaSqFt)
      : Math.min(sbu, Math.round(sbu * 0.72) + totalBalconyArea);
  const interiorRoomBudget =
    rawCarpet > totalBalconyArea + 280 ? rawCarpet - totalBalconyArea : rawCarpet;
  const wallAndCommon = Math.max(0, sbu - rawCarpet);

  // Build architectural room list based on configuration & floor level
  const rooms: BlueprintRoom[] = [];
  const scaleArea = (weight: number, totalWeight: number) =>
    Math.max(24, Math.round((interiorRoomBudget * weight) / totalWeight));

  // Level-specific villa partition
  if (isVilla && floorLevel === 'First Floor') {
    const levelArea = Math.round(rawCarpet * 0.42);
    const leftW = Math.round(outerFrame.width * 0.44);
    const rightW = outerFrame.width - leftW;
    const topH = Math.round(outerFrame.height * 0.56);
    const botH = outerFrame.height - topH;

    const loungeA = Math.round(levelArea * 0.24);
    const masterA = Math.round(levelArea * 0.32);
    const mBathA = Math.round(levelArea * 0.11);
    const bed2A = Math.round(levelArea * 0.22);
    const bath2A = Math.round(levelArea * 0.08);
    const upperBalcA = Math.max(48, Math.round(balconyAreaEach * 1.3));

    rooms.push(
      {
        id: 'ff-lounge',
        name: 'Family Lounge & Stair',
        category: 'living',
        x: outerFrame.x,
        y: outerFrame.y,
        width: leftW,
        height: topH,
        areaSqFt: loungeA,
        dimensionsLabel: makeRoomDims(loungeA, 1.15),
        doorSide: 'right',
        windowSide: 'left',
        fixtureType: 'sofa_dining',
      },
      {
        id: 'ff-master',
        name: 'Master Suite',
        category: 'bedroom',
        x: outerFrame.x + leftW,
        y: outerFrame.y,
        width: Math.round(rightW * 0.68),
        height: topH,
        areaSqFt: masterA,
        dimensionsLabel: makeRoomDims(masterA, 1.15),
        doorSide: 'left',
        windowSide: 'top',
        fixtureType: 'bed_master',
      },
      {
        id: 'ff-mbath',
        name: 'Master Bath & Dress',
        category: 'bathroom',
        x: outerFrame.x + leftW + Math.round(rightW * 0.68),
        y: outerFrame.y,
        width: rightW - Math.round(rightW * 0.68),
        height: topH,
        areaSqFt: mBathA,
        dimensionsLabel: makeRoomDims(mBathA, 0.72),
        doorSide: 'left',
        windowSide: 'right',
        fixtureType: 'bath',
      },
      {
        id: 'ff-bed2',
        name: 'Bedroom 2',
        category: 'bedroom',
        x: outerFrame.x,
        y: outerFrame.y + topH,
        width: Math.round(outerFrame.width * 0.36),
        height: botH,
        areaSqFt: bed2A,
        dimensionsLabel: makeRoomDims(bed2A, 1.2),
        doorSide: 'top',
        windowSide: 'left',
        fixtureType: 'bed_single',
      },
      {
        id: 'ff-bath2',
        name: 'Bath 2',
        category: 'bathroom',
        x: outerFrame.x + Math.round(outerFrame.width * 0.36),
        y: outerFrame.y + topH,
        width: Math.round(outerFrame.width * 0.18),
        height: botH,
        areaSqFt: bath2A,
        dimensionsLabel: makeRoomDims(bath2A, 0.75),
        doorSide: 'left',
        windowSide: 'bottom',
        fixtureType: 'bath',
      },
      {
        id: 'ff-balcony',
        name: 'Private Sky Balcony',
        category: 'balcony',
        x: outerFrame.x + Math.round(outerFrame.width * 0.54),
        y: outerFrame.y + topH,
        width: outerFrame.width - Math.round(outerFrame.width * 0.54),
        height: botH,
        areaSqFt: upperBalcA,
        dimensionsLabel: makeRoomDims(upperBalcA, 2.2),
        doorSide: 'top',
        windowSide: 'bottom',
        fixtureType: 'balcony',
      }
    );

    return {
      canvasWidth,
      canvasHeight,
      outerFrame,
      rooms,
      carpetAreaSqFt: rawCarpet,
      superBuiltUpSqFt: sbu,
      balconyAreaSqFt: totalBalconyArea,
      utilityAreaSqFt: 0,
      wallAndCommonAreaSqFt: wallAndCommon,
      dataSource: 'unit_spec_parametric',
      facingAngleDeg: getFacingAngleDeg(cfg.facing),
      scaleLabel: `${cfg.label} · First Floor Plan`,
      floorLevelLabel: 'First Floor',
    };
  }

  if (isVilla && floorLevel === 'Second Floor') {
    const levelArea = Math.round(rawCarpet * 0.24);
    const hasTheater = Boolean(cfg.hasHomeTheater) || cfg.villaType === 'Triplex';
    const leftW = Math.round(outerFrame.width * 0.54);
    const rightW = outerFrame.width - leftW;
    const topH = Math.round(outerFrame.height * 0.58);
    const botH = outerFrame.height - topH;

    const mainA = Math.round(levelArea * 0.55);
    const studyA = Math.round(levelArea * 0.3);
    const bathA = Math.round(levelArea * 0.15);
    const terraceA = Math.max(120, Math.round(levelArea * 0.65));

    rooms.push(
      {
        id: 'sf-lounge',
        name: hasTheater ? 'Home Theater & AV Lounge' : 'Upper Terrace Lounge',
        category: 'specialty',
        x: outerFrame.x,
        y: outerFrame.y,
        width: leftW,
        height: topH,
        areaSqFt: mainA,
        dimensionsLabel: makeRoomDims(mainA, 1.3),
        doorSide: 'right',
        windowSide: 'left',
        fixtureType: hasTheater ? 'home_theater' : 'sofa_dining',
      },
      {
        id: 'sf-study',
        name: bhkCount >= 4 ? 'Bedroom 4 / Study' : 'Executive Study',
        category: 'bedroom',
        x: outerFrame.x + leftW,
        y: outerFrame.y,
        width: Math.round(rightW * 0.65),
        height: topH,
        areaSqFt: studyA,
        dimensionsLabel: makeRoomDims(studyA, 1.1),
        doorSide: 'left',
        windowSide: 'top',
        fixtureType: 'study',
      },
      {
        id: 'sf-bath',
        name: 'Powder / Bath',
        category: 'bathroom',
        x: outerFrame.x + leftW + Math.round(rightW * 0.65),
        y: outerFrame.y,
        width: rightW - Math.round(rightW * 0.65),
        height: topH,
        areaSqFt: bathA,
        dimensionsLabel: makeRoomDims(bathA, 0.7),
        doorSide: 'left',
        windowSide: 'right',
        fixtureType: 'bath',
      },
      {
        id: 'sf-terrace',
        name: 'Open Landscaped Terrace Deck',
        category: 'balcony',
        x: outerFrame.x,
        y: outerFrame.y + topH,
        width: outerFrame.width,
        height: botH,
        areaSqFt: terraceA,
        dimensionsLabel: makeRoomDims(terraceA, 2.6),
        doorSide: 'top',
        windowSide: 'bottom',
        fixtureType: 'balcony',
      }
    );

    return {
      canvasWidth,
      canvasHeight,
      outerFrame,
      rooms,
      carpetAreaSqFt: rawCarpet,
      superBuiltUpSqFt: sbu,
      balconyAreaSqFt: totalBalconyArea,
      utilityAreaSqFt: 0,
      wallAndCommonAreaSqFt: wallAndCommon,
      dataSource: 'unit_spec_parametric',
      facingAngleDeg: getFacingAngleDeg(cfg.facing),
      scaleLabel: `${cfg.label} · Second Floor Plan`,
      floorLevelLabel: 'Second Floor',
    };
  }

  // Standard Apartment / Penthouse / Villa Ground Floor architectural zoning:
  // Three clean architectural bands:
  // 1. Left Wing (Living / Dining Spine + Foyer + Kitchen / Utility)
  // 2. Right Wing (Private Bedrooms & Attached Bathrooms)
  // 3. Exterior Balcony / Sit-Out Strip (if balconies > 0)
  const balconyH = balconies > 0 ? 74 : 0;
  const interiorH = outerFrame.height - balconyH;

  // Wing split proportional to BHK count (larger BHK = wider bedroom wing)
  const socialRatio = bhkCount <= 1 ? 0.56 : bhkCount === 2 ? 0.48 : bhkCount === 3 ? 0.43 : 0.4;
  const socialW = Math.round(outerFrame.width * socialRatio);
  const privateW = outerFrame.width - socialW;

  // Social Wing weights
  const foyerH = bhkCount >= 3 ? Math.round(interiorH * 0.16) : 0;
  const kitchenH = Math.round((interiorH - foyerH) * (bhkCount <= 1 ? 0.36 : 0.34));
  const livingH = interiorH - foyerH - kitchenH;

  // Weight calibration for area allocation
  const livingWWeight = bhkCount === 1 ? 26 : bhkCount === 2 ? 27 : bhkCount === 3 ? 25 : 24;
  const kitchenWeight = bhkCount <= 2 ? 10 : 9;
  const utilityWeight = bhkCount >= 2 ? 4 : 0;
  const foyerWeight = bhkCount >= 3 ? 5 : 0;
  const masterWeight = bhkCount <= 2 ? 18 : 16;
  const otherBedWeight = 13;
  const bathWeight = 4.5;
  const maidWeight = isVilla && cfg.hasMaidRoom ? 5 : 0;
  const totalWeight =
    livingWWeight +
    kitchenWeight +
    utilityWeight +
    foyerWeight +
    masterWeight +
    Math.max(0, bhkCount - 1) * otherBedWeight +
    bathrooms * bathWeight +
    maidWeight;

  // 1. Foyer (for 3+ BHK)
  if (foyerH > 0) {
    const fArea = scaleArea(foyerWeight, totalWeight);
    rooms.push({
      id: 'foyer',
      name: isVilla ? 'Double-Ht Entry Foyer' : 'Entrance Foyer',
      category: 'circulation',
      x: outerFrame.x,
      y: outerFrame.y,
      width: socialW,
      height: foyerH,
      areaSqFt: fArea,
      dimensionsLabel: makeRoomDims(fArea, 1.8),
      doorSide: 'left',
      windowSide: 'none',
      fixtureType: 'foyer',
    });
  }

  // 2. Living & Dining Hall
  const livingArea = scaleArea(livingWWeight, totalWeight);
  rooms.push({
    id: 'living-dining',
    name: isVilla ? 'Formal Living & Dining' : 'Living / Dining',
    category: 'living',
    x: outerFrame.x,
    y: outerFrame.y + foyerH,
    width: socialW,
    height: livingH,
    areaSqFt: livingArea,
    dimensionsLabel: makeRoomDims(livingArea, 0.85),
    doorSide: foyerH > 0 ? 'top' : 'left',
    windowSide: balconies > 0 ? 'bottom' : 'left',
    fixtureType: 'sofa_dining',
  });

  // 3. Kitchen + Utility / Maid Room
  const kitchenY = outerFrame.y + foyerH + livingH;
  const hasUtility = utilityWeight > 0;
  const hasMaid = maidWeight > 0;
  const kitchenPartW = hasUtility
    ? Math.round(socialW * (hasMaid ? 0.5 : 0.64))
    : socialW;
  const kitchenArea = scaleArea(kitchenWeight, totalWeight);
  rooms.push({
    id: 'kitchen',
    name: 'Modular Kitchen',
    category: 'kitchen',
    x: outerFrame.x,
    y: kitchenY,
    width: kitchenPartW,
    height: kitchenH,
    areaSqFt: kitchenArea,
    dimensionsLabel: makeRoomDims(kitchenArea, 1.1),
    doorSide: 'top',
    windowSide: 'left',
    fixtureType: 'kitchen',
  });

  if (hasUtility) {
    const utilW = hasMaid
      ? Math.round((socialW - kitchenPartW) * 0.5)
      : socialW - kitchenPartW;
    const utilArea = scaleArea(utilityWeight, totalWeight);
    rooms.push({
      id: 'utility',
      name: 'Utility',
      category: 'utility',
      x: outerFrame.x + kitchenPartW,
      y: kitchenY,
      width: utilW,
      height: kitchenH,
      areaSqFt: utilArea,
      dimensionsLabel: makeRoomDims(utilArea, 0.75),
      doorSide: 'left',
      windowSide: 'bottom',
      fixtureType: 'none',
    });

    if (hasMaid) {
      const maidArea = scaleArea(maidWeight, totalWeight);
      rooms.push({
        id: 'maid-room',
        name: 'Maid Room',
        category: 'utility',
        x: outerFrame.x + kitchenPartW + utilW,
        y: kitchenY,
        width: socialW - kitchenPartW - utilW,
        height: kitchenH,
        areaSqFt: maidArea,
        dimensionsLabel: makeRoomDims(maidArea, 0.85),
        doorSide: 'top',
        windowSide: 'bottom',
        fixtureType: 'bed_single',
      });
    }
  }

  // 4. Bedroom & Bath Suites in Private Wing (stacked vertically)
  const suiteCount = bhkCount;
  let cursorY = outerFrame.y;
  for (let i = 0; i < suiteCount; i++) {
    const isMaster = i === 0;
    const suiteH =
      i === suiteCount - 1
        ? outerFrame.y + interiorH - cursorY
        : Math.round(interiorH * (isMaster ? (suiteCount === 1 ? 1 : 0.42) : 0.58 / (suiteCount - 1)));
    const hasAttachedBath = i < bathrooms;
    const bathColW = hasAttachedBath ? Math.round(privateW * 0.28) : 0;
    const bedColW = privateW - bathColW;

    const bedArea = scaleArea(isMaster ? masterWeight : otherBedWeight, totalWeight);
    rooms.push({
      id: isMaster ? 'master-bedroom' : `bedroom-${i + 1}`,
      name: isMaster
        ? isVilla
          ? 'Ground Guest / Suite'
          : 'Master Bedroom'
        : `Bedroom ${i + 1}`,
      category: 'bedroom',
      x: outerFrame.x + socialW,
      y: cursorY,
      width: bedColW,
      height: suiteH,
      areaSqFt: bedArea,
      dimensionsLabel: makeRoomDims(bedArea, 1.2),
      doorSide: 'left',
      windowSide: i === 0 ? 'top' : 'right',
      fixtureType: isMaster ? 'bed_master' : 'bed_single',
    });

    if (hasAttachedBath) {
      const bathArea = scaleArea(bathWeight, totalWeight);
      rooms.push({
        id: `bath-${i + 1}`,
        name: isMaster ? 'Master Toilet' : `Toilet ${i + 1}`,
        category: 'bathroom',
        x: outerFrame.x + socialW + bedColW,
        y: cursorY,
        width: bathColW,
        height: suiteH,
        areaSqFt: bathArea,
        dimensionsLabel: makeRoomDims(bathArea, 0.65),
        doorSide: 'left',
        windowSide: 'right',
        fixtureType: 'bath',
      });
    }

    cursorY += suiteH;
  }

  // 5. Exterior Balconies along bottom edge
  if (balconies > 0) {
    const balconyY = outerFrame.y + interiorH;
    const count = Math.min(3, balconies);
    const segW = Math.round(outerFrame.width / count);
    for (let b = 0; b < count; b++) {
      const x = outerFrame.x + b * segW;
      const w = b === count - 1 ? outerFrame.x + outerFrame.width - x : segW;
      rooms.push({
        id: `balcony-${b + 1}`,
        name:
          b === 0
            ? isVilla
              ? 'Garden Patio Deck'
              : 'Main Sit-Out Balcony'
            : `Balcony ${b + 1}`,
        category: 'balcony',
        x,
        y: balconyY,
        width: w,
        height: balconyH,
        areaSqFt: balconyAreaEach,
        dimensionsLabel: makeRoomDims(balconyAreaEach, 2.4),
        doorSide: 'top',
        windowSide: 'bottom',
        fixtureType: 'balcony',
      });
    }
  }

  const utilityTotal = rooms
    .filter((r) => r.category === 'utility')
    .reduce((s, r) => s + r.areaSqFt, 0);

  return {
    canvasWidth,
    canvasHeight,
    outerFrame,
    rooms,
    carpetAreaSqFt: rawCarpet,
    superBuiltUpSqFt: sbu,
    balconyAreaSqFt: totalBalconyArea,
    utilityAreaSqFt: utilityTotal,
    wallAndCommonAreaSqFt: wallAndCommon,
    dataSource: 'unit_spec_parametric',
    facingAngleDeg: getFacingAngleDeg(cfg.facing),
    scaleLabel: isVilla && floorLevel ? `${cfg.label} · ${floorLevel}` : `${cfg.label} · ${cfg.bhk}`,
    floorLevelLabel: isVilla ? floorLevel || 'Ground Floor' : undefined,
  };
}

export function generateUnitFloorPlanLayout(
  cfg: FlatConfig,
  propertyType: PropertyType,
  floorLevel?: string
): BlueprintLayoutResult {
  if (propertyType === 'Plot' || (cfg.plotSizeSqYards && cfg.plotSizeSqYards > 0 && !cfg.bhk.toLowerCase().includes('bhk'))) {
    return buildOpenPlotLayout(cfg);
  }

  if (
    cfg.carpetAreaRooms &&
    cfg.carpetAreaRooms.length >= 3 &&
    (!floorLevel || floorLevel === 'Ground Floor' || propertyType !== 'Villa')
  ) {
    return buildMeasuredLayout(cfg, cfg.carpetAreaRooms);
  }

  return buildParametricResidentialLayout(cfg, propertyType, floorLevel);
}
