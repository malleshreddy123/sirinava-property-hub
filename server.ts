import express from 'express';
import dotenv from 'dotenv';
import dns from 'dns/promises';
import fs from 'fs/promises';
import net from 'net';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import mammoth from 'mammoth';
import WordExtractor from 'word-extractor';
import * as XLSX from 'xlsx';
import { registerCrmFeedRoutes } from './server/crmFeed';
import {
  createSeoRedirectMiddleware,
  injectSeoIntoHtml,
  isHtmlPageRequest,
  registerSeoRoutes,
} from './server/seo';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = Number(process.env.PORT ?? 3000);
if (!Number.isInteger(PORT) || PORT < 1 || PORT > 65535) {
  throw new Error(`Invalid PORT value: ${process.env.PORT}`);
}

app.use(express.json({ limit: '128mb' }));
app.use(express.urlencoded({ extended: true, limit: '128mb' }));

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

const PRIMARY_GEMINI_MODEL = 'gemini-4-hydrogen';
const FALLBACK_GEMINI_MODEL = 'gemini-3.5-flash-lite';

function isTransientGeminiError(error: unknown): boolean {
  const raw = (
    error instanceof Error ? error.message : String(error || '')
  ).toLowerCase();
  const status = (error as { status?: number; code?: number })?.status ??
    (error as { code?: number })?.code;
  if (status === 503 || status === 429 || status === 500 || status === 502 || status === 504) {
    return true;
  }
  return (
    raw.includes('unavailable') ||
    raw.includes('high demand') ||
    raw.includes('overloaded') ||
    raw.includes('"code":503') ||
    raw.includes('resource_exhausted') ||
    raw.includes('"code":429') ||
    raw.includes('"code":500') ||
    raw.includes('"code":502') ||
    raw.includes('"code":504') ||
    raw.includes('etimedout') ||
    raw.includes('econnreset') ||
    raw.includes('fetch failed')
  );
}

let geminiQuotaCooldownUntil = 0;

function isQuotaExhaustedError(error: unknown): boolean {
  const raw = (
    error instanceof Error ? error.message : String(error || '')
  ).toLowerCase();
  const status =
    (error as { status?: number; code?: number })?.status ??
    (error as { code?: number })?.code;
  if (
    raw.includes('exceeded your current quota') ||
    raw.includes('plan and billing') ||
    raw.includes('check your quota') ||
    raw.includes('quota exceeded')
  ) {
    return true;
  }
  return status === 429 && raw.includes('quota');
}

async function generateContentWithRetry(
  params: Omit<Parameters<typeof ai.models.generateContent>[0], 'model'> & {
    model?: string;
  },
  options?: { allowNoToolFallback?: boolean }
) {
  const primaryModel = params.model || PRIMARY_GEMINI_MODEL;
  const backoffDelaysMs = [1500, 3500, 6500];
  let lastError: unknown;

  for (let attempt = 0; attempt <= backoffDelaysMs.length; attempt++) {
    try {
      const response = await ai.models.generateContent({
        ...params,
        model: primaryModel,
      });
      geminiQuotaCooldownUntil = 0;
      return response;
    } catch (err) {
      lastError = err;
      if (!isTransientGeminiError(err) || isQuotaExhaustedError(err)) {
        break;
      }
      if (attempt < backoffDelaysMs.length) {
        const jitter = Math.floor(Math.random() * 500);
        await new Promise((resolve) =>
          setTimeout(resolve, backoffDelaysMs[attempt] + jitter)
        );
      }
    }
  }

  // Final resilience attempt on standard flash-lite model if primary remains unavailable (503/429)
  if (primaryModel !== FALLBACK_GEMINI_MODEL && isTransientGeminiError(lastError)) {
    const fallbackConfig = params.config
      ? (() => {
          const { thinkingConfig: _omit, ...rest } = params.config as Record<string, unknown>;
          return Object.keys(rest).length > 0 ? rest : undefined;
        })()
      : undefined;

    try {
      const fallbackResponse = await ai.models.generateContent({
        ...params,
        model: FALLBACK_GEMINI_MODEL,
        ...(fallbackConfig ? { config: fallbackConfig } : {}),
      });
      geminiQuotaCooldownUntil = 0;
      return fallbackResponse;
    } catch (fallbackErr) {
      if (isQuotaExhaustedError(fallbackErr)) {
        geminiQuotaCooldownUntil = Date.now() + 90_000;
        throw fallbackErr;
      }
      // Only retry without tools when grounding/tools failed for non-quota reasons
      if (
        options?.allowNoToolFallback &&
        fallbackConfig &&
        'tools' in fallbackConfig
      ) {
        const { tools: _omitTools, ...noToolConfig } = fallbackConfig;
        try {
          return await ai.models.generateContent({
            ...params,
            model: FALLBACK_GEMINI_MODEL,
            ...(Object.keys(noToolConfig).length > 0 ? { config: noToolConfig } : {}),
          });
        } catch (noToolErr) {
          if (isQuotaExhaustedError(noToolErr)) {
            geminiQuotaCooldownUntil = Date.now() + 90_000;
            throw noToolErr;
          }
        }
      }
      if (!isTransientGeminiError(fallbackErr)) {
        throw fallbackErr;
      }
      lastError = fallbackErr;
    }
  }

  if (isQuotaExhaustedError(lastError)) {
    geminiQuotaCooldownUntil = Date.now() + 90_000;
  }

  throw lastError;
}

const COMPONENT_OVERRIDE_ENTRY_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    componentKey: {
      type: Type.STRING,
      description:
        'Exact key: floorRise, facing, amenities, carParking, corner, view, clubhouse, infra, gst, registration, corpus, maintenance, or legal.',
    },
    mode: {
      type: Type.STRING,
      description:
        'One of: charge, included, excluded. Use "included" if bundled at no extra charge, "excluded" if waived/not applicable/not charged, "charge" if an extra fee applies.',
    },
    amount: {
      type: Type.NUMBER,
      description:
        'Numeric fee amount if mode is "charge" (e.g. 150 for per sq.ft., 300000 for ₹3L fixed). 0 otherwise.',
    },
    unit: {
      type: Type.STRING,
      description:
        'One of: per_area, fixed, percent_of_base. Use "per_area" for per-sq.ft./sq.yd. charges, "fixed" for lump-sum, and "percent_of_base" for % rates like GST or Registration.',
    },
    thresholdFloor: {
      type: Type.INTEGER,
      description:
        'For floorRise per_area: starting floor (e.g. 5 or 6), or 0 if already multiplied total.',
    },
    note: { type: Type.STRING, description: 'Short detail from sheet.' },
  },
  required: ['componentKey', 'mode'],
};

const PLAN_PRICING_OVERRIDE_ITEM_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    planName: {
      type: Type.STRING,
      description:
        'Canonical payment plan ("OTP", "50:50", "20:80", "10:80:10", "No Pre-EMI", "1% Monthly", "Flexible") OR "default" for the unit default across all plans.',
    },
    baseRatePerSqFt: {
      type: Type.NUMBER,
      description: 'Quoted base rate per sq.ft. for this payment plan, or 0 if unstated.',
    },
    totalPackagePrice: {
      type: Type.NUMBER,
      description: 'Total quoted price for this payment plan if explicitly listed, or 0.',
    },
    gstPct: {
      type: Type.NUMBER,
      description: 'Explicit GST % for this plan if stated (e.g. 0, 5), or -1 if unstated.',
    },
    components: {
      type: Type.ARRAY,
      items: COMPONENT_OVERRIDE_ENTRY_SCHEMA,
      description:
        'Case-by-case component rules (floorRise, facing, amenities, carParking, corner, view, clubhouse, infra, gst, registration, corpus, maintenance, legal) with mode "charge" | "included" | "excluded".',
    },
  },
  required: ['planName'],
};

const PROPERTY_PARSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    title: { type: Type.STRING, description: 'Official name of the residential property or project.' },
    developer: { type: Type.STRING, description: 'Builder or developer company name.' },
    propertyType: {
      type: Type.STRING,
      description: 'One of: Apartment, Villa, Penthouse, Plot, Mixed-Use',
    },
    possessionStatus: {
      type: Type.STRING,
      description: 'One of: Ready to Move, Under Construction, New Launch',
    },
    reraId: { type: Type.STRING, description: 'RERA registration number or regulatory permit ID if present, else empty string.' },
    description: { type: Type.STRING, description: 'Concise architectural overview of the project (2-4 sentences).' },
    address: { type: Type.STRING, description: 'Full street/project address.' },
    locality: { type: Type.STRING, description: 'Neighborhood or micro-market name.' },
    city: { type: Type.STRING, description: 'City name.' },
    approximateLat: { type: Type.NUMBER, description: 'Best estimated latitude for the project address/locality.' },
    approximateLng: { type: Type.NUMBER, description: 'Best estimated longitude for the project address/locality.' },
    currency: { type: Type.STRING, description: 'Currency code such as INR, USD, AED, EUR, GBP.' },
    minPrice: { type: Type.NUMBER, description: 'Lowest total unit price as numeric value in base currency units (e.g. 14500000 for 1.45 Cr INR or 850000 for $850K).' },
    maxPrice: { type: Type.NUMBER, description: 'Highest total unit price as numeric value in base currency units.' },
    priceDisplay: { type: Type.STRING, description: 'Human readable price range such as "₹1.45 Cr – ₹3.10 Cr" or "$850K – $2.4M".' },
    minAreaSqFt: { type: Type.NUMBER, description: 'Smallest flat/unit area in sq.ft.' },
    maxAreaSqFt: { type: Type.NUMBER, description: 'Largest flat/unit area in sq.ft.' },
    totalUnits: { type: Type.NUMBER, description: 'Total number of units/apartments/villas/plots across the project.' },
    totalTowers: { type: Type.NUMBER, description: 'Total number of towers/blocks. Set to 0 for Villa or Open Plot projects without towers.' },
    landExtent: { type: Type.STRING, description: 'Total project land extent, e.g. "18 Acres" or "6.4 Acres".' },
    roadWidthsFt: {
      type: Type.ARRAY,
      items: { type: Type.NUMBER },
      description: 'Internal and approach road widths in feet (e.g. 30, 33, 40, 60, 80, 100).',
    },
    hasClubhouse: { type: Type.BOOLEAN, description: 'Whether the project includes a clubhouse.' },
    bhkOptions: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: 'Distinct unit configurations like "2 BHK", "3 BHK", "4 BHK", "5 BHK", "6 BHK", or plot sizes like "200 Sq.Yds", "400 Sq.Yds".',
    },
    towers: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          name: { type: Type.STRING },
          phaseName: { type: Type.STRING, description: 'Optional project phase label e.g. "Phase 1" or "Phase 2" when the project has multiple phases with distinct base rates, handover dates, or RERA IDs.' },
          reraId: { type: Type.STRING, description: 'Optional phase-specific or tower-specific RERA number if different from main project RERA, else empty string.' },
          floors: { type: Type.NUMBER },
          unitsPerFloor: { type: Type.NUMBER },
          liftsPerFloor: { type: Type.NUMBER, description: 'Number of elevators/lifts serving each floor in this tower.' },
          status: { type: Type.STRING },
          completionDate: { type: Type.STRING },
          highlights: { type: Type.STRING },
          baseRatePerSqFt: {
            type: Type.NUMBER,
            description:
              'Builder base price rate per sq.ft. (numeric, e.g. 7500) specific to this tower when the uploaded Price Sheet states different Builder base rates across towers/wings/phases. Use 0 if one uniform project rate applies.',
          },
          planBaseRateOverrides: {
            type: Type.ARRAY,
            description:
              'Optional list when the Price Sheet specifies different Builder base rates per payment plan for this tower (e.g. OTP vs CLP/Flexible).',
            items: {
              type: Type.OBJECT,
              properties: {
                planName: {
                  type: Type.STRING,
                  description:
                    'Canonical payment plan: OTP, 50:50, 20:80, 10:80:10, No Pre-EMI, 1% Monthly, or Flexible.',
                },
                baseRatePerSqFt: {
                  type: Type.NUMBER,
                  description: 'Builder base price rate per sq.ft. for this tower under this payment plan.',
                },
              },
              required: ['planName', 'baseRatePerSqFt'],
            },
          },
        },
        required: ['name', 'floors', 'unitsPerFloor', 'status', 'completionDate', 'highlights'],
      },
    },
    flatConfigs: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          id: { type: Type.STRING },
          label: { type: Type.STRING, description: 'Display name e.g. "3 BHK Luxe East", "4 BHK Triplex Villa", or "300 Sq.Yds East Corner Plot"' },
          bhk: { type: Type.STRING, description: 'e.g. "3 BHK", "4 BHK", "5 BHK", "6 BHK", or "300 Sq.Yds"' },
          carpetAreaSqFt: {
            type: Type.NUMBER,
            description:
              'Total Carpet Area in sq.ft. including Utility and Balcony / Sit-out / Deck areas. Calculate directly from the floor plan room dimensions by summing all internal usable rooms (Living/Dining, Bedrooms, Kitchen, Bathrooms/Toilets, Passages, Foyer) PLUS Utility and Balcony / Sit-out / Deck areas (or add Utility & Balcony areas if RERA carpet area is listed without them). Never blindly duplicate superBuiltUpSqFt for apartments or villas.',
          },
          carpetAreaSource: {
            type: Type.STRING,
            description: 'One of: floor_plan_dimensions, brochure_stated, estimated',
          },
          carpetAreaRooms: {
            type: Type.ARRAY,
            description: 'Room-by-room dimensions extracted from the unit floor plan.',
            items: {
              type: Type.OBJECT,
              properties: {
                room: { type: Type.STRING, description: 'Room name e.g. Living / Dining, Master Bedroom, Kitchen' },
                dimensions: { type: Type.STRING, description: 'Measured dimensions e.g. 12\'0" x 18\'6"' },
                areaSqFt: { type: Type.NUMBER, description: 'Calculated room area in sq.ft.' },
              },
              required: ['room', 'dimensions', 'areaSqFt'],
            },
          },
          superBuiltUpSqFt: { type: Type.NUMBER, description: 'For Open Plots convert Sq Yards to Sq Ft (plotSizeSqYards * 9).' },
          facing: { type: Type.STRING, description: 'Unit facing e.g. East, West, North, South, North-East.' },
          bathrooms: { type: Type.NUMBER },
          balconies: { type: Type.NUMBER },
          basePrice: { type: Type.NUMBER },
          allInclusivePrice: { type: Type.NUMBER },
          priceFormatted: { type: Type.STRING },
          availabilityStatus: {
            type: Type.STRING,
            description:
              'Optional availability of this unit configuration if stated in price sheet/brochure: "available", "limited", "sold_out", or "auto".',
          },
          villaType: { type: Type.STRING, description: 'For Villa configs: "Duplex" or "Triplex", else empty string.' },
          hasMaidRoom: { type: Type.BOOLEAN, description: 'True if villa includes a Maid Room / servant quarters.' },
          hasHomeTheater: { type: Type.BOOLEAN, description: 'True if villa includes a dedicated Home Theater / media room.' },
          plotSizeSqYards: { type: Type.NUMBER, description: 'For Open Plots (typically 150 to 700 Sq Yards) or villa plot area in Sq Yards.' },
          isCornerUnit: { type: Type.BOOLEAN, description: 'True if this unit or open plot is a corner unit/plot.' },
          roadWidthFt: { type: Type.NUMBER, description: 'Facing road width in feet (e.g. 30, 33, 40, 60, 80, 100).' },
          brochurePageNumber: { type: Type.NUMBER, description: '1-based brochure page number where this floor/plot plan appears, or 0 if unknown.' },
          groundFloorPageNumber: { type: Type.NUMBER, description: 'For Villas: 1-based brochure page number for Ground Floor Plan, or 0.' },
          firstFloorPageNumber: { type: Type.NUMBER, description: 'For Villas: 1-based brochure page number for First Floor Plan, or 0.' },
          secondFloorPageNumber: { type: Type.NUMBER, description: 'For Villas: 1-based brochure page number for Second Floor Plan, or 0.' },
          floorPlanGroup: { type: Type.STRING, description: 'Canonical layout family name grouping units that share the exact same or mirrored floor plan across towers/floors (e.g. "Type A · 3 BHK 1890"). Assign identical or mirrored floor plans the SAME floorPlanGroup string.' },
          unitSeries: { type: Type.STRING, description: 'Unit series/stack numbers or tower applicability printed on the plan (e.g. "Series 01 & 04 · Towers A, B") if stated, else empty string.' },
          floorPlanYMin: { type: Type.NUMBER, description: 'Normalized top Y (0..1000) tightly framing ONLY THIS SINGLE UNIT floor plan drawing and its room labels/dimensions when brochurePageNumber shows 2 or more unit floor plans (or wide page margins). Use 0 if full page is a single unit.' },
          floorPlanXMin: { type: Type.NUMBER, description: 'Normalized left X (0..1000) tightly framing ONLY THIS SINGLE UNIT floor plan (excluding neighboring unit plans). Use 0 if unknown.' },
          floorPlanYMax: { type: Type.NUMBER, description: 'Normalized bottom Y (0..1000) tightly framing ONLY THIS SINGLE UNIT floor plan. Use 0 if unknown.' },
          floorPlanXMax: { type: Type.NUMBER, description: 'Normalized right X (0..1000) tightly framing ONLY THIS SINGLE UNIT floor plan. Use 0 if unknown.' },
        },
        required: [
          'id', 'label', 'bhk', 'carpetAreaSqFt', 'superBuiltUpSqFt', 'facing',
          'bathrooms', 'balconies', 'basePrice', 'allInclusivePrice', 'priceFormatted',
        ],
      },
    },
    costSheet: {
      type: Type.OBJECT,
      properties: {
        baseRatePerSqFt: { type: Type.STRING },
        floorRiseCharge: { type: Type.STRING },
        plcNotes: { type: Type.STRING },
        carParkingFee: { type: Type.STRING },
        clubhouseFee: { type: Type.STRING },
        amenitiesFee: { type: Type.STRING, description: 'Separate amenities fee if stated apart from clubhouse, else empty string.' },
        infraFee: { type: Type.STRING, description: 'Separate infrastructure/utilities charge if stated, else empty string.' },
        gstNotes: { type: Type.STRING },
        stampDutyNotes: { type: Type.STRING },
        otherCharges: { type: Type.STRING },
        paymentSchedule: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              milestone: { type: Type.STRING },
              percentage: { type: Type.STRING },
              notes: { type: Type.STRING },
            },
            required: ['milestone', 'percentage', 'notes'],
          },
        },
        builderPlanOverrides: {
          type: Type.ARRAY,
          items: PLAN_PRICING_OVERRIDE_ITEM_SCHEMA,
          description: 'Optional list when Builder Cost Sheet specifies different base rate or included/excluded components for specific payment plans (e.g. OTP vs 50:50 vs CLP).',
        },
      },
      required: [
        'baseRatePerSqFt', 'floorRiseCharge', 'plcNotes', 'carParkingFee',
        'clubhouseFee', 'gstNotes', 'stampDutyNotes', 'otherCharges', 'paymentSchedule',
      ],
    },
    locationHighlights: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          category: { type: Type.STRING, description: 'e.g. Transit, Tech Hub, Education, Healthcare, Retail' },
          name: { type: Type.STRING },
          distance: { type: Type.STRING },
          travelTime: { type: Type.STRING },
        },
        required: ['category', 'name', 'distance', 'travelTime'],
      },
    },
    amenities: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description:
        'Complete deduplicated flat list of ALL amenities across outdoor, indoor/clubhouse, rooftop, stilt, and wellness sections.',
    },
    categorizedAmenities: {
      type: Type.OBJECT,
      description:
        'Case-by-case categorization of all brochure amenities across the 5 buckets. Leave a bucket empty ([]) if the project does NOT have amenities in that category.',
      properties: {
        outdoor: {
          type: Type.ARRAY,
          items: { type: Type.STRING },
          description:
            'Outdoor / podium / landscape amenities (e.g. Swimming Pool, Kids Pool, Cricket Net, Basketball/Tennis/Padel Court, Jogging Track, Cycling Track, Amphitheatre, Children Play Area, Pet Park, Landscaped Lawn, EV Charging, Seating Plaza, BBQ Deck). Empty [] if none.',
        },
        indoorClubhouse: {
          type: Type.ARRAY,
          items: { type: Type.STRING },
          description:
            'Indoor & Clubhouse amenities (e.g. Grand Clubhouse, Indoor Badminton/Squash Courts, Table Tennis, Billiards/Snooker, Carrom/Chess, Banquet/Multipurpose Hall, Mini/Preview Theatre, Co-Working Lounge, Business Centre, Library, Creche, Supermarket, Cafeteria, Guest Suites). Empty [] if none.',
        },
        rooftop: {
          type: Type.ARRAY,
          items: { type: Type.STRING },
          description:
            'Rooftop / Terrace / Sky-level amenities ONLY if explicitly mentioned (e.g. Rooftop Infinity Pool, Sky Lounge, Sky Bridge Walk, Terrace Party Lawn, Stargazing Deck, Rooftop Yoga Deck, Sky Cinema). Return [] if project has NO rooftop amenities.',
        },
        stilt: {
          type: Type.ARRAY,
          items: { type: Type.STRING },
          description:
            'Stilt-floor / Open stilt-level amenities ONLY if explicitly mentioned (e.g. Stilt Tot-Lot, Senior Citizens Seating Lounge, Stilt Fitness/Hobby Rooms, Co-Working Pods, Pharmacy/Clinic at Stilt, Waiting Lounge). Return [] if project has NO stilt amenities.',
        },
        wellness: {
          type: Type.ARRAY,
          items: { type: Type.STRING },
          description:
            'Wellness, Fitness & Rejuvenation amenities (e.g. Gymnasium / Fitness Studio, Yoga & Meditation Hall, Spa, Sauna & Steam, Jacuzzi, Salon, Aerobics/Zumba Studio, Reflexology/Acupressure Path, Herbal Garden). Empty [] if none.',
        },
      },
    },
    specifications: {
      type: Type.ARRAY,
      description:
        'Technical construction, architectural & finishing specifications extracted from the brochure Specifications section (kept separate from Amenities). Return [] if brochure states no specifications.',
      items: {
        type: Type.OBJECT,
        properties: {
          category: {
            type: Type.STRING,
            description:
              'Specification heading e.g. "Structure", "Flooring & Dado", "Doors & Windows", "Kitchen & Utility", "Toilets & Sanitary", "Painting & Finishes", "Electrical & Power Backup", "Elevators / Lifts", "Security & Telecom", "Water & Sustainability".',
          },
          details: {
            type: Type.STRING,
            description:
              'Complete factual brochure specification details for this category (materials, brands, tile sizes, wiring/switches, fittings, backup capacity).',
          },
        },
        required: ['category', 'details'],
      },
    },
    paymentPlans: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description:
        'Available payment plan options across the project, cost sheet, and landlord/investor inventory. Map values strictly to: "OTP", "50:50", "20:80", "10:80:10", "No Pre-EMI", "1% Monthly", "Flexible".',
    },
    approvedBanks: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description:
        'Home loan / APF approved partner banks explicitly named or shown with logos in the brochure or cost sheet (e.g. "ICICI Bank", "SBI", "Axis Bank", "Kotak Mahindra Bank", "HDFC Bank", "LIC Housing Finance"). Return empty array if none stated.',
    },
    builderAbout: {
      type: Type.STRING,
      description:
        'Builder Profile / About Builder summary extracted directly from the brochure (company heritage, ethos, notable completed developments, awards, and architectural track record). Write 2-4 crisp factual sentences.',
    },
    builderExperienceYears: {
      type: Type.NUMBER,
      description:
        'Numeric years of developer experience mentioned in the brochure (or derived from founding year e.g. "Since 2006"), else 0 if unstated.',
    },
    builderLocations: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description:
        'Cities or regions where the developer/builder operates or has delivered projects (e.g. ["Hyderabad", "Bengaluru", "Pune"]).',
    },
    masterElevation: {
      type: Type.OBJECT,
      description:
        'Single best brochure page and normalized crop rectangle (0..1000) framing ONE complete, uncut architectural exterior Master Elevation for landscape 16:10 Explore cards. For Apartment/Penthouse/Mixed-Use projects MUST pick the widest multi-tower Exterior Elevation render showing the MAXIMUM number of residential towers together across the full skyline (avoid single-tower close-ups, entrance gates, or clubhouse close-ups when a full multi-tower skyline view exists). For Villa projects MUST pick ONE crisp Villa Exterior Elevation (or multi-villa cluster streetscape). CRITICAL: If a brochure page contains a multi-panel collage or two images separated by a white/colored divider line or gutter (e.g., a complete villa on one side and a cropped/partial secondary villa or patterned text footer on the other), set xMin..xMax and yMin..yMax STRICTLY around the ONE complete uncut primary architectural render ONLY — NEVER span across a divider gutter into a partial adjacent render or text/watermark strip. NEVER pick blank pages, plain logo/text covers, contact pages, floor plans, or location maps.',
      properties: {
        pageNumber: {
          type: Type.INTEGER,
          description:
            '1-based brochure page number containing the wide multi-tower Exterior Elevation showing maximum towers (when Apartment/Penthouse/Mixed-Use) or crisp Villa Exterior Elevation (when propertyType is Villa), or 0 if unavailable.',
        },
        title: {
          type: Type.STRING,
          description:
            'Descriptive exterior elevation title e.g. "Master Exterior Elevation — All Residential Towers" or "Signature Villa Exterior Elevation". NEVER use "Brochure Page X".',
        },
        yMin: { type: Type.NUMBER, description: 'Top normalized Y coordinate (0..1000) of ONE complete uncut elevation panel, excluding headers/margins.' },
        xMin: { type: Type.NUMBER, description: 'Left normalized X coordinate (0..1000) of that single uncut panel, never crossing a divider gutter into another image.' },
        yMax: { type: Type.NUMBER, description: 'Bottom normalized Y coordinate (0..1000) of that single uncut panel, excluding text footers/watermarks.' },
        xMax: { type: Type.NUMBER, description: 'Right normalized X coordinate (0..1000) of that single uncut panel, never crossing a divider gutter into a partial adjacent image.' },
        focalPoint: { type: Type.STRING, description: 'One of: top, center, bottom (prefer top or center so tower crowns and villa roofs stay intact).' },
      },
      required: ['pageNumber', 'title'],
    },
    extractedUnits: {
      type: Type.ARRAY,
      description:
        'Individual unit rows extracted from attached cost sheets, availability sheets, or landlord/investor inventory sheets (up to 60 units).',
      items: {
        type: Type.OBJECT,
        properties: {
          unitNumber: { type: Type.STRING, description: 'Flat/Villa/Plot number e.g. "A-1204", "Villa 14", "P-108".' },
          blockName: { type: Type.STRING, description: 'Tower/Block/Phase name e.g. "Tower A", "Cluster East".' },
          floorNumber: { type: Type.INTEGER, description: 'Floor number (0 for villas/plots).' },
          configLabel: { type: Type.STRING, description: 'Configuration label e.g. "3 BHK Luxe East".' },
          bhk: { type: Type.STRING, description: 'BHK or plot size e.g. "3 BHK", "4 BHK", "300 Sq.Yds".' },
          areaSqFt: { type: Type.NUMBER, description: 'Super built-up or total unit area in sq.ft.' },
          plotSizeSqYards: { type: Type.NUMBER, description: 'Plot size in sq. yards if applicable.' },
          facing: { type: Type.STRING, description: 'Unit facing e.g. East, West, North, South.' },
          price: { type: Type.NUMBER, description: 'Exact total unit price from the sheet in base currency units (e.g. 16500000 for ₹1.65 Cr). Compute rate * area if sheet gives per-sq.ft. rate.' },
          priceFormatted: { type: Type.STRING, description: 'Readable price e.g. "₹1.65 Cr".' },
          status: { type: Type.STRING, description: 'One of: available, reserved, sold' },
          sellerType: { type: Type.STRING, description: 'One of: Builder Unit, Investor Unit, Landlord Unit, Resale' },
          ownerName: { type: Type.STRING, description: 'Individual landlord, investor, or resale owner name if stated in the sheet (e.g. "Santosh", "Suresh"), else empty string.' },
          paymentPlans: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
            description: 'Payment plan(s) applicable to this unit from: OTP, 50:50, 20:80, 10:80:10, No Pre-EMI, 1% Monthly, Flexible.',
          },
          notes: { type: Type.STRING, description: 'Special remarks from sheet such as per-sq.ft. rate, OTP offer, landlord share, or corner unit note.' },
          planPricingOverrides: {
            type: Type.ARRAY,
            items: PLAN_PRICING_OVERRIDE_ITEM_SCHEMA,
            description: 'Optional case-by-case component charges (floorRise, facing, amenities, carParking, corner, view, clubhouse, infra, gst, registration, corpus, maintenance, legal) and plan-specific prices for this unit.',
          },
        },
        required: ['unitNumber', 'blockName', 'price', 'sellerType', 'paymentPlans'],
      },
    },
    extractedLandlordUnits: {
      type: Type.ARRAY,
      description:
        'Individual units extracted specifically from any dedicated Landlord or Investor Units sheet (NOT part of the Builder Cost Sheet). Preserve each row/section sellerType as "Landlord Unit" or "Investor Unit" and extract ownerName if named.',
      items: {
        type: Type.OBJECT,
        properties: {
          unitNumber: { type: Type.STRING },
          blockName: { type: Type.STRING },
          floorNumber: { type: Type.INTEGER },
          configLabel: { type: Type.STRING },
          bhk: { type: Type.STRING },
          areaSqFt: { type: Type.NUMBER },
          plotSizeSqYards: { type: Type.NUMBER },
          facing: { type: Type.STRING },
          price: { type: Type.NUMBER },
          priceFormatted: { type: Type.STRING },
          status: { type: Type.STRING },
          sellerType: { type: Type.STRING },
          ownerName: { type: Type.STRING },
          paymentPlans: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
          },
          notes: { type: Type.STRING },
          planPricingOverrides: {
            type: Type.ARRAY,
            items: PLAN_PRICING_OVERRIDE_ITEM_SCHEMA,
          },
        },
        required: ['unitNumber', 'blockName', 'price', 'sellerType', 'paymentPlans'],
      },
    },
    pageClassification: {
      type: Type.ARRAY,
      description:
        'Intelligently classify every page of the brochure PDF (1..N) into the 9 architectural brochure sections or mark empty/contact/back-cover pages to skip. NEVER output "Brochure Page X" in title.',
      items: {
        type: Type.OBJECT,
        properties: {
          pageNumber: { type: Type.NUMBER },
          category: {
            type: Type.STRING,
            description:
              'One of: elevation (for entrance_arch, tower_elevation, villa_elevation, model_flat_interior, clubhouse_amenities), layout (for layout_plan, location_map, location_highlights, parks_courtyards), floor_plan (for unit/flat/villa/plot floor plans), or other (for blank_or_contact).',
          },
          sectionType: {
            type: Type.STRING,
            description:
              'Exact brochure section: "entrance_arch" | "layout_plan" | "tower_elevation" | "villa_elevation" | "model_flat_interior" | "clubhouse_amenities" | "floor_plan" | "location_map" | "location_highlights" | "parks_courtyards" | "blank_or_contact".',
          },
          includeInGallery: {
            type: Type.BOOLEAN,
            description:
              'Set to false for empty/blank pages without design, plain text/logo-only covers or dividers, legal disclaimers, and contact-number / back-cover pages. Set to true for all architectural design, interior, amenity, layout, map, park, and floor plan pages.',
          },
          title: {
            type: Type.STRING,
            description:
              'Specific, descriptive architectural caption based on the visual page content e.g. "Grand Entrance Arch & Arrival Gate", "Master Site & Layout Plan", "East & West Towers Exterior Elevation", "4 BHK Villa Exterior Elevation", "Model Flat Living & Dining Interior", "Clubhouse Facade & Infinity Pool", "3 BHK East Facing Floor Plan (1,890 Sq.Ft.)", "Location Map & Highway Connectivity", "Location Highlights & IT Corridor Proximity", "Central Park, Walking Track & Children Play Area". NEVER write "Brochure Page X".',
          },
          flatConfigLabel: { type: Type.STRING, description: 'Matching unit config label if category is floor_plan.' },
          floorLevel: { type: Type.STRING, description: 'For Villa floor plans: "Ground Floor", "First Floor", or "Second Floor". Empty string otherwise.' },
          yMin: { type: Type.NUMBER, description: 'Optional top normalized Y (0..1000) framing ONLY the single clearest uncut render on the page when the page is a multi-panel collage or has wide decorative margins.' },
          xMin: { type: Type.NUMBER, description: 'Optional left normalized X (0..1000) framing ONLY the single clearest uncut render on the page (never crossing a white/solid divider gutter into a partial adjacent render).' },
          yMax: { type: Type.NUMBER, description: 'Optional bottom normalized Y (0..1000) framing ONLY the single clearest uncut render on the page, excluding footer text/watermarks.' },
          xMax: { type: Type.NUMBER, description: 'Optional right normalized X (0..1000) framing ONLY the single clearest uncut render on the page (never crossing a white/solid divider gutter into a partial adjacent render).' },
        },
        required: ['pageNumber', 'category', 'sectionType', 'includeInGallery', 'title'],
      },
    },
  },
  required: [
    'title', 'developer', 'propertyType', 'possessionStatus', 'reraId', 'description',
    'address', 'locality', 'city', 'approximateLat', 'approximateLng', 'currency',
    'minPrice', 'maxPrice', 'priceDisplay', 'minAreaSqFt', 'maxAreaSqFt', 'totalUnits',
    'totalTowers', 'bhkOptions', 'towers', 'flatConfigs', 'costSheet',
    'locationHighlights', 'amenities', 'categorizedAmenities', 'specifications',
    'paymentPlans', 'approvedBanks', 'builderAbout',
    'builderExperienceYears', 'builderLocations', 'masterElevation', 'extractedUnits',
    'extractedLandlordUnits', 'pageClassification',
  ],
};

const INVENTORY_SHEET_PARSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    detectedSellerTypes: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: 'Distinct seller categories present in the sheet from: "Builder Unit", "Investor Unit", "Landlord Unit", "Resale".',
    },
    detectedPaymentPlans: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: 'All payment models/plans explicitly stated or applicable across the sheet from: "OTP", "50:50", "20:80", "10:80:10", "No Pre-EMI", "1% Monthly", "Flexible".',
    },
    priceNotes: {
      type: Type.STRING,
      description: 'Concise summary of sheet pricing basis, per-sq.ft. rate, payment model terms, GST/amenities inclusion, or special investor/landlord notes.',
    },
    extractedUnits: {
      type: Type.ARRAY,
      description: 'Every individual Flat, Villa, or Plot row found in the inventory sheet (up to 160 units).',
      items: {
        type: Type.OBJECT,
        properties: {
          unitNumber: { type: Type.STRING, description: 'Flat/Villa/Plot number e.g. "A-1204", "Villa 14", "P-108".' },
          blockName: { type: Type.STRING, description: 'Tower/Block/Wing/Phase/Cluster e.g. "Tower A", "Cluster East".' },
          floorNumber: { type: Type.INTEGER, description: 'Floor number (0 for villas/plots).' },
          configLabel: { type: Type.STRING, description: 'Configuration or unit type label.' },
          bhk: { type: Type.STRING, description: 'BHK or plot size e.g. "3 BHK", "4 BHK", "300 Sq.Yds".' },
          areaSqFt: { type: Type.NUMBER, description: 'Super built-up / saleable area in sq.ft. (for plots: sq.yds * 9).' },
          plotSizeSqYards: { type: Type.NUMBER, description: 'Plot size in sq. yards if applicable, else 0.' },
          facing: { type: Type.STRING, description: 'Facing direction e.g. East, West, North, South.' },
          price: { type: Type.NUMBER, description: 'Exact total unit price in base currency units (e.g. 16500000 for ₹1.65 Cr). Multiply per-sq.ft./sq.yd. rate * area when only a rate is provided. Never put per-sq.ft. rates or GST/booking fees here.' },
          priceFormatted: { type: Type.STRING, description: 'Readable price e.g. "₹1.65 Cr".' },
          status: { type: Type.STRING, description: 'One of: available, reserved, sold' },
          sellerType: { type: Type.STRING, description: 'One of: Landlord Unit, Investor Unit, Builder Unit, Resale' },
          ownerName: { type: Type.STRING, description: 'Landlord, Investor, or Resale Owner name (e.g. "Santosh", "Suresh") if stated in the sheet or section header.' },
          paymentPlans: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
            description: 'Canonical payment plans for this unit from: OTP, 50:50, 20:80, 10:80:10, No Pre-EMI, 1% Monthly, Flexible.',
          },
          notes: { type: Type.STRING, description: 'Per-sq.ft. rate, payment model details, or remarks from the row.' },
          planPricingOverrides: {
            type: Type.ARRAY,
            items: PLAN_PRICING_OVERRIDE_ITEM_SCHEMA,
            description: 'Optional case-by-case pricing & component breakdown ("default" and/or per payment plan) recording baseRatePerSqFt, totalPackagePrice, and whether floorRise, facing, amenities, carParking, corner, view, clubhouse, infra, gst, registration, corpus, maintenance, legal are "charge", "included", or "excluded".',
          },
        },
        required: ['unitNumber', 'blockName', 'price', 'sellerType', 'paymentPlans'],
      },
    },
  },
  required: ['detectedSellerTypes', 'detectedPaymentPlans', 'priceNotes', 'extractedUnits'],
};

app.get('/api/health', (_req, res) => {
  res.json({ ok: true });
});

interface UploadedPageImagePayload {
  pageNumber: number;
  dataUrl: string;
}

interface UploadedDocPayload {
  name: string;
  mimeType: string;
  base64?: string;
  textContent?: string;
  pageCount?: number;
  pageImages?: UploadedPageImagePayload[];
}

type GeminiPart = { text: string } | { inlineData: { mimeType: string; data: string } };

const GEMINI_INLINE_MIME_TYPES = new Set([
  'application/pdf',
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
]);

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_m, dec) => {
      const code = Number(dec);
      return Number.isFinite(code) ? String.fromCharCode(code) : '';
    });
}

function htmlToStructuredText(html: string): string {
  const formatted = html
    .replace(/<\/(tr|p|div|h[1-6]|li|section|article)>/gi, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(td|th)>/gi, ' | ')
    .replace(/<li[^>]*>/gi, '- ')
    .replace(/<[^>]+>/g, '');

  return decodeHtmlEntities(formatted)
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/\|\s*\n/g, '\n')
    .trim();
}

function rtfToPlainText(rtf: string): string {
  const withoutGroups = rtf
    .replace(/\{\\\*\\[^}]*\}/g, ' ')
    .replace(/\{\\(?:fonttbl|colortbl|stylesheet|info|pict|object)[^}]*\}/gi, ' ')
    .replace(/\\par\b|\\line\b/gi, '\n')
    .replace(/\\tab\b/gi, ' | ')
    .replace(/\\'([0-9a-f]{2})/gi, (_m, hex) =>
      String.fromCharCode(parseInt(hex, 16))
    )
    .replace(/\\[a-z]+-?\d* ?/gi, '')
    .replace(/[{}]/g, '');

  return withoutGroups.replace(/\n{3,}/g, '\n\n').trim();
}

async function extractDocxParts(buffer: Buffer): Promise<GeminiPart[]> {
  const embeddedImages: GeminiPart[] = [];
  const result = await mammoth.convertToHtml(
    { buffer },
    {
      convertImage: mammoth.images.imgElement(async (image) => {
        if (
          embeddedImages.length < 4 &&
          (image.contentType === 'image/png' ||
            image.contentType === 'image/jpeg' ||
            image.contentType === 'image/webp')
        ) {
          const imgBase64 = await image.read('base64');
          if (imgBase64 && imgBase64.length <= 2_500_000) {
            embeddedImages.push({
              inlineData: {
                mimeType: image.contentType,
                data: imgBase64,
              },
            });
          }
        }
        return { src: '' };
      }),
    }
  );

  const structuredText = htmlToStructuredText(result.value);
  const parts: GeminiPart[] = [];
  if (structuredText) {
    parts.push({ text: structuredText });
  }
  parts.push(...embeddedImages);
  return parts;
}

async function extractWordDocumentParts(
  doc: UploadedDocPayload
): Promise<GeminiPart[]> {
  const lowerName = (doc.name || '').toLowerCase();

  if (
    (doc.mimeType === 'application/rtf' ||
      doc.mimeType === 'text/rtf' ||
      lowerName.endsWith('.rtf')) &&
    doc.textContent
  ) {
    const plain = rtfToPlainText(doc.textContent);
    return plain ? [{ text: plain }] : [];
  }

  if (!doc.base64) {
    return doc.textContent ? [{ text: doc.textContent }] : [];
  }

  const buffer = Buffer.from(doc.base64, 'base64');
  const headAscii = buffer.subarray(0, 64).toString('utf8').trimStart();
  const isZipMagic =
    buffer.length >= 4 && buffer[0] === 0x50 && buffer[1] === 0x4b;

  if (
    isZipMagic ||
    doc.mimeType ===
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document' ||
    lowerName.endsWith('.docx')
  ) {
    return extractDocxParts(buffer);
  }

  if (headAscii.startsWith('{\\rtf')) {
    const plain = rtfToPlainText(buffer.toString('utf8'));
    return plain ? [{ text: plain }] : [];
  }

  if (
    headAscii.toLowerCase().startsWith('<html') ||
    headAscii.toLowerCase().startsWith('<!doctype') ||
    headAscii.startsWith('<?xml')
  ) {
    const plain = htmlToStructuredText(buffer.toString('utf8'));
    return plain ? [{ text: plain }] : [];
  }

  const extractor = new WordExtractor();
  const extracted = await extractor.extract(buffer);
  const sections = [
    extracted.getHeaders({ includeFooters: false }),
    extracted.getBody(),
    extracted.getTextboxes({ includeHeadersAndFooters: false }),
    extracted.getFootnotes(),
    extracted.getFooters(),
  ]
    .map((s) => (s || '').trim())
    .filter(Boolean);

  const combined = sections.join('\n\n');
  return combined ? [{ text: combined }] : [];
}

async function buildGeminiDocParts(doc: UploadedDocPayload): Promise<GeminiPart[]> {
  const parts: GeminiPart[] = [];
  const lowerName = (doc.name || '').toLowerCase();
  const mime = (doc.mimeType || '').toLowerCase();

  const isWordOrRtf =
    mime ===
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document' ||
    mime === 'application/msword' ||
    mime === 'application/rtf' ||
    mime === 'text/rtf' ||
    lowerName.endsWith('.docx') ||
    lowerName.endsWith('.doc') ||
    lowerName.endsWith('.rtf');

  if (isWordOrRtf) {
    const wordParts = await extractWordDocumentParts(doc);
    if (wordParts.length === 0) {
      throw new Error(`Could not extract readable text or tables from ${doc.name}.`);
    }
    return wordParts;
  }

  if (doc.textContent) {
    parts.push({ text: doc.textContent.slice(0, 120000) });
  }

  if (doc.base64) {
    const resolvedMime =
      GEMINI_INLINE_MIME_TYPES.has(mime)
        ? mime
        : lowerName.endsWith('.pdf')
          ? 'application/pdf'
          : lowerName.endsWith('.png')
            ? 'image/png'
            : lowerName.endsWith('.webp')
              ? 'image/webp'
              : 'image/jpeg';

    parts.push({
      inlineData: {
        mimeType: resolvedMime,
        data: doc.base64,
      },
    });
  } else if (Array.isArray(doc.pageImages) && doc.pageImages.length > 0) {
    let totalInlineChars = 0;
    for (const pg of doc.pageImages.slice(0, 36)) {
      const dataUrl = String(pg?.dataUrl || '');
      const match = dataUrl.match(/^data:(image\/[a-zA-Z0-9+.-]+);base64,(.+)$/);
      if (!match) continue;
      const imgMime = match[1];
      const imgData = match[2];
      if (!imgData || totalInlineChars + imgData.length > 16_000_000) {
        continue;
      }
      totalInlineChars += imgData.length;
      parts.push({ text: `[Brochure / Document Page ${pg.pageNumber}]` });
      parts.push({
        inlineData: {
          mimeType: imgMime,
          data: imgData,
        },
      });
    }
  }

  return parts;
}

const BROCHURE_FORMAT_RULES = `
Rules across all three project brochure archetypes:
1. HIGHRISE APARTMENTS ("Apartment", "Penthouse", "Mixed-Use"):
   - Extract each tower's name, phaseName (e.g. "Phase 1" / "Phase 2" whenever the project is split into phases), reraId (tower/phase-specific RERA if distinct), floors, unitsPerFloor, liftsPerFloor (number of lifts/elevators per floor), status, completionDate (exact phase/tower handover date), highlights, AND whenever the Price Sheet states tower-wise or phase-wise Builder base prices (e.g., Phase 1 Towers A/B/C at ₹9,499/sft, Phase 2 Towers D/E/F/G at ₹10,499/sft), strictly populate each tower's baseRatePerSqFt (and planBaseRateOverrides if rates vary by payment plan for that tower).
   - Extract each flat configuration with super built-up sq.ft., facing (East, West, North, South, etc.), bathrooms, balconies, and prices.
   - INDIVIDUAL UNIT FLOOR PLAN SPLITTING & SIMILAR PLAN GROUPING:
     * Whenever a brochure page or typical floor-plate sheet shows MULTIPLE unit floor plans side-by-side or in a cluster (e.g. Unit 01 & Unit 02 on one page, or 4 flats on a typical floor plan), emit a SEPARATE entry in flatConfigs[] for EVERY distinct unit layout/series/facing AND set brochurePageNumber along with exact normalized 0..1000 crop bounds (floorPlanYMin, floorPlanXMin, floorPlanYMax, floorPlanXMax) tightly framing ONLY that single unit's floor plan (including its room labels, balconies, and dimensions, without overlapping neighboring units).
     * Assign floorPlanGroup on every config so units with identical or mirrored floor plans across different towers/wings/series share the EXACT SAME floorPlanGroup name (e.g. "Type A · 3 BHK 1890"), and populate unitSeries with any unit series / tower stack printed (e.g. "Series 01, 04 · Tower A & B").
   - Calculate carpetAreaSqFt from each unit's floor plan including Utility and Balcony / Sit-out / Deck areas: read every room's dimensions on the floor plan image (converting ft/in e.g. 12'0" x 14'6" = 174 sq.ft. or meters to sq.ft.), sum ALL usable unit spaces (living/dining, bedrooms, kitchen, toilets, utility/wash/store, balconies/sit-outs/decks, dressing, foyers/passages + ~4% internal partition walls, excluding only exterior perimeter walls & common building corridors/staircases), populate carpetAreaRooms (including Utility and Balconies), and set carpetAreaSource = "floor_plan_dimensions" (or "brochure_stated" if the brochure explicitly prints Carpet Area inclusive of Balcony & Utility).
2. VILLA PROJECTS ("Villa"):
   - Villa developments have NO towers: set totalTowers to 0 and towers to [].
   - Extract landExtent (e.g. "18 Acres"), roadWidthsFt (e.g. [33, 40, 60, 80, 100]), and hasClubhouse (boolean).
   - Extract each villa configuration: 3 BHK / 4 BHK / 5 BHK / 6 BHK, villaType ("Duplex" or "Triplex"), hasMaidRoom (boolean), hasHomeTheater (boolean), facing (East, West, North, etc.), areas, and prices.
   - Calculate carpetAreaSqFt across all villa floor plan levels (Ground + First + Second floor rooms) and populate carpetAreaRooms + carpetAreaSource.
   - Segregate Villa Floor Plans by level: set floorLevel on pageClassification to "Ground Floor", "First Floor", or "Second Floor" and populate groundFloorPageNumber, firstFloorPageNumber, and secondFloorPageNumber on flatConfigs when pages match.
3. OPEN PLOT PROJECTS ("Plot"):
   - Open Plot projects have NO towers: set totalTowers to 0 and towers to [].
   - Extract landExtent, roadWidthsFt (e.g. [30, 33, 40, 60, 80, 100]), and hasClubhouse if present.
   - Plot sizes are expressed in Sq Yards (typically 150 to 700 Sq Yards): populate plotSizeSqYards, set superBuiltUpSqFt and carpetAreaSqFt to plotSizeSqYards * 9, set bhk to "<size> Sq.Yds", facing (East, West, North, South), isCornerUnit (boolean), and roadWidthFt (facing road width in ft).
4. Extract itemized cost sheet components (base rate/sq.ft. or sq.yd., tower-specific baseRatePerSqFt on towers[] whenever towers have different Builder base rates in the same project, floor rise, PLC, car parking, clubhouseFee, amenitiesFee, infraFee, GST, stamp duty, payment schedule milestones, and builderPlanOverrides if builder quotes different base rate or included/excluded add-ons per payment plan) and location highlights (transit, schools, IT hubs, hospitals, retail).
5. INTELLIGENT BROCHURE SPLITTING, 9 SECTIONS & 16:10 MASTER ELEVATION:
   - Read every page carefully and classify it in pageClassification using sectionType and category:
     1) Entrance Arch -> sectionType = "entrance_arch", category = "elevation"
     2) Layout Plan / Master Site Plan -> sectionType = "layout_plan", category = "layout"
     3) Tower Elevations (Apartments) / Villa Elevations (Villas) -> sectionType = "tower_elevation" or "villa_elevation", category = "elevation"
     4) Model Flat Interior Designs (living, dining, bedrooms, kitchen) -> sectionType = "model_flat_interior", category = "elevation"
     5) Clubhouse Elevations, Pool Deck & Indoor Amenities -> sectionType = "clubhouse_amenities", category = "elevation"
     6) Floor Plans (Flat / Villa / Plot plans with room dimensions) -> sectionType = "floor_plan", category = "floor_plan"
     7) Location Map / Route Connectivity Map -> sectionType = "location_map", category = "layout"
     8) Location Highlights / Proximity & Transit Landmarks Graphic -> sectionType = "location_highlights", category = "layout"
     9) Parks, Courtyards, Walking Tracks & Children Play Areas -> sectionType = "parks_courtyards", category = "layout"
   - SKIP BLANK & CONTACT PAGES: Do NOT include empty pages without architectural artwork, plain title/divider pages with only logos/text, legal disclaimer pages, or Contact Us / phone-number / back-cover pages — set sectionType = "blank_or_contact", category = "other", and includeInGallery = false.
   - NEVER use "Brochure Page X" or "Page X" as a title. Always write a clear architectural caption naming the exact render, building, flat type, or amenity shown.
   - MASTER ELEVATION (16:10 EXPLORE CARD) & ANTI-COLLAGE CROP RULES:
     * When propertyType is "Villa", masterElevation.pageNumber MUST pick ONE crisp Villa Exterior Elevation or multi-villa streetscape render ("villa_elevation").
     * When propertyType is "Apartment", "Penthouse", or "Mixed-Use", masterElevation.pageNumber MUST pick the widest full-project Residential Towers Exterior Elevation render ("tower_elevation") that displays the MAXIMUM number of towers together across the skyline (prefer full multi-tower skyline renders over single-tower close-ups, entrance gates, or clubhouse crops).
     * NEVER keep a multi-panel split collage whole: if any brochure/elevation page contains TWO or more separate renders divided by a white/colored gutter or border line (e.g., one full clear villa render on the left and a cropped/partial secondary villa or decorative patterned text footer on the right), set yMin, xMin, yMax, xMax STRICTLY around the ONE complete, uncut primary architectural render ONLY — NEVER cross a divider gutter into a partial adjacent render or text/watermark margin. If a page contains only fragmented slivers with no complete render, set includeInGallery = false.
     * Provide normalized 0..1000 crop coordinates (yMin, xMin, yMax, xMax) on BOTH masterElevation AND any elevation/layout pageClassification item that contains multi-panel gutters, side slivers, or text/watermark footers, keeping every tower/villa in that chosen single panel intact without clipping roofs.
6. BUILDER PROFILE & PROJECT APPROVED BANKS:
   - Extract the developer's profile from the "About Builder" / "Promoter Profile" brochure section into builderAbout (2-4 factual sentences covering legacy, completed projects, and philosophy), builderExperienceYears (numeric years), and builderLocations (operating cities).
   - Extract any bank/home-loan partner names or logos (APF / Project Approved By) into approvedBanks (e.g. ["ICICI Bank", "SBI", "Axis Bank", "Kotak Mahindra Bank", "HDFC Bank"]).
7. PRICING FROM SHEET & LANDLORD / INVESTOR INVENTORY:
   - Whenever prices, unit prices, total cost, or rate per sq.ft./sq.yd. appear in the attached Cost Sheet, Landlord Units file, Excel, CSV, or Google Sheet, ALWAYS take pricing directly from the sheet for minPrice, maxPrice, priceDisplay, flatConfigs prices, towers[].baseRatePerSqFt, and extracted unit prices (multiplying rate * area ONLY if the sheet gives a per-sq.ft. rate like ₹8,500/sq.ft. and no total price; NEVER multiply an already-total unit price by area, and NEVER put booking amounts, floor-rise rates, GST, maintenance, or per-sq.ft. rates like ₹225 or ₹9,000 into minPrice, maxPrice, or extractedUnits[].price; convert Crores like 1.65 Cr -> 16500000 and Lakhs like 85 L -> 8500000).
   - TOWER-WISE BUILDER BASE PRICES: When a project's Builder Price Sheet specifies different base prices per sq.ft. for different towers/wings/blocks in the same project (e.g., Tower A ₹7,200/sq.ft., Tower B ₹7,500/sq.ft., Tower C ₹7,800/sq.ft.), strictly extract each tower's Builder base rate into towers[].baseRatePerSqFt (and towers[].planBaseRateOverrides if per-plan tower rates exist), summarize the range in costSheet.baseRatePerSqFt (e.g. "₹7,200 – ₹7,800/sq.ft."), and ensure minPrice/maxPrice span the lowest-rate tower to highest-rate tower.
   - Ensure minAreaSqFt and maxAreaSqFt strictly match the lowest and highest unit Super Built-Up / Saleable Area (or Villa/Plot total area) in flatConfigs and the Cost Sheet — never mix carpet area for minAreaSqFt with super built-up area for maxAreaSqFt. When a price or inventory sheet marks a configuration as Limited or Sold Out, set flatConfigs[].availabilityStatus to "limited" or "sold_out" accordingly (otherwise "available").
   - Extract available payment plans across brochure, cost sheet, and individual unit rows into paymentPlans using canonical tokens: "OTP", "50:50", "20:80", "10:80:10", "No Pre-EMI", "1% Monthly", "Flexible" (map One-Time/Full Payment -> "OTP", CLP/Custom -> "Flexible").
   - CASE-BY-CASE COMPONENT PRICING ACROSS PAYMENT MODES & NAMED OWNERS: Record unit-specific or owner-specific charges (baseRatePerSqFt, totalPackagePrice, floorRise, facing, amenities, carParking, corner, view, clubhouse, infra, gst, registration, corpus, maintenance, legal) inside planPricingOverrides with mode "charge" | "included" | "excluded" (and set ownerName when a landlord/investor/resale owner like "Santosh" or "Suresh" is named).
   - IMPORTANT — LANDLORD, INVESTOR & RESALE INVENTORY FILES ARE SEPARATE FROM BUILDER COST SHEET: If a dedicated Landlord Units, Investor Units, or Resale file (or mixed special inventory sheet) is provided, extract EVERY unit from that file into extractedLandlordUnits with its true sellerType ("Landlord Unit", "Investor Unit", or "Resale"), ownerName, sheet price (computing rate * area when per-sq.ft. rate is listed), component inclusions/exclusions (such as Car Parking/Amenities waived, or Resale All-Inclusive with GST/Corpus/Maintenance included or excluded and Registration extra), and payment model(s). Do NOT mix Landlord/Investor/Resale inventory pricing into builder costSheet, and keep Builder Units in extractedUnits separate from extractedLandlordUnits.
8. CATEGORIZED AMENITIES & SEPARATE SPECIFICATIONS:
   - AMENITIES (CASE-BY-CASE ACROSS ALL LEVELS): Inspect every amenity page, master plan legend, clubhouse spread, stilt-floor spread, and terrace/sky spread to extract ALL listed amenities into categorizedAmenities:
     * outdoor: Outdoor & podium amenities (pools, sports courts, parks, tracks, amphitheatre, children's play, EV bays, pet park, etc.).
     * indoorClubhouse: Clubhouse & indoor amenities (badminton/squash, indoor games, banquet/party hall, mini theatre, co-working, library, creche, cafe, supermarket, guest rooms, etc.).
     * rooftop: ONLY populate when the brochure explicitly offers rooftop/terrace/sky-level amenities (rooftop pool, sky bridge, sky lounge, terrace party/yoga deck, stargazing). Leave [] if absent.
     * stilt: ONLY populate when the brochure explicitly offers open stilt-floor amenities (stilt tot-lot, senior citizens' lounge, stilt hobby/study/co-working/fitness rooms, pharmacy at stilt, etc.). Leave [] if absent.
     * wellness: Fitness, yoga, meditation, spa, sauna, steam, jacuzzi, aerobics, salon, reflexology/herbal wellness spaces.
     Also output the full deduplicated union of all amenities in amenities[].
   - SPECIFICATIONS (SEPARATE FROM AMENITIES): Extract the brochure's "Specifications" / "Technical Specifications" / "Construction Details" section into specifications[] as { category, details } pairs covering Structure, Flooring & Dado, Doors & Windows, Kitchen & Utility, Toilets & Sanitary/CP Fittings, Painting, Electrical & Power Backup, Lifts/Elevators, Security & Telecom, and Water/STP/Solar (or Road/Underground Infra for Plot projects). Never mix construction specifications into amenities[].
9. Estimate accurate latitude/longitude coordinates for the project address/locality/city.
10. Normalize propertyType to one of: "Apartment", "Villa", "Penthouse", "Plot", "Mixed-Use".
11. Normalize possessionStatus to one of: "Ready to Move", "Under Construction", "New Launch".
12. Ensure minPrice <= maxPrice and minAreaSqFt <= maxAreaSqFt. Keep descriptions factual and clear.`;

type ServerSellerCategory = 'Builder Unit' | 'Investor Unit' | 'Landlord Unit' | 'Resale';

function normalizeSpecialSellerType(raw: unknown): ServerSellerCategory | null {
  if (typeof raw !== 'string') return null;
  const lower = raw.trim().toLowerCase();
  if (!lower || lower === 'auto') return null;
  if (
    /\b(land[\s_-]*lord(?:s)?|land[\s_-]*owner(?:s)?|owner[\s_-]*share|lo[\s_-]*unit(?:s)?|lo[\s_-]*share)\b/.test(
      lower
    )
  ) {
    return 'Landlord Unit';
  }
  if (/\b(investor(?:s)?|inv[\s_-]*unit(?:s)?|inv[\s_-]*share|investor[\s_-]*share)\b/.test(lower)) {
    return 'Investor Unit';
  }
  if (/\b(resale|secondary)\b/.test(lower)) {
    return 'Resale';
  }
  if (/\b(builder|developer|primary)\b/.test(lower)) {
    return 'Builder Unit';
  }
  return null;
}

const CANONICAL_PAYMENT_PLANS_SERVER = [
  'OTP',
  '50:50',
  '20:80',
  '10:80:10',
  'No Pre-EMI',
  '1% Monthly',
  'Flexible',
] as const;

function normalizePaymentPlansServer(raw: unknown): string[] {
  const tokens = Array.isArray(raw)
    ? raw.flatMap((v) => (typeof v === 'string' ? v.split(/[,;|/&+\n]+/) : []))
    : typeof raw === 'string'
      ? raw.split(/[,;|/&+\n]+/)
      : [];
  const found = new Set<string>();
  for (const t of tokens) {
    const lower = t.trim().toLowerCase();
    if (!lower) continue;
    const exact = CANONICAL_PAYMENT_PLANS_SERVER.find((p) => p.toLowerCase() === lower);
    if (exact) {
      found.add(exact);
      continue;
    }
    if (/\b(otp|one[\s-]*time|single[\s-]*payment|100%\s*(?:upfront|down|cash|payment|otp)|full\s*(?:upfront|down\s*payment|payment)|outright)\b/.test(lower)) {
      found.add('OTP');
    } else if (/50\s*[:/-]\s*50/.test(lower)) {
      found.add('50:50');
    } else if (/20\s*[:/-]\s*80|80\s*[:/-]\s*20/.test(lower)) {
      found.add('20:80');
    } else if (/10\s*[:/-]\s*80\s*[:/-]\s*10/.test(lower)) {
      found.add('10:80:10');
    } else if (/(?:no|zero)\s*pre[\s-]*emi|subvention|emi\s*free/.test(lower)) {
      found.add('No Pre-EMI');
    } else if (/1\s*%\s*(?:monthly|per\s*month|p\.?m\.?|pm)/.test(lower)) {
      found.add('1% Monthly');
    } else if (/\b(flexible|clp|construction[\s-]*linked|custom|milestone|stage\s*payment)\b/.test(lower)) {
      found.add('Flexible');
    }
  }
  return Array.from(found).slice(0, 10);
}

const SERVER_COMPONENT_KEYS = [
  'floorRise',
  'facing',
  'amenities',
  'carParking',
  'corner',
  'view',
  'clubhouse',
  'infra',
  'gst',
  'registration',
  'corpus',
  'maintenance',
  'legal',
] as const;

function normalizeComponentOverrideServer(raw: unknown) {
  if (!raw || typeof raw !== 'object') return undefined;
  const r = raw as Record<string, unknown>;
  const modeRaw = typeof r.mode === 'string' ? r.mode.trim().toLowerCase() : '';
  const mode =
    modeRaw === 'included'
      ? 'included'
      : modeRaw === 'excluded'
        ? 'excluded'
        : modeRaw === 'charge'
          ? 'charge'
          : null;
  if (!mode) return undefined;

  const out: Record<string, unknown> = { mode };
  if (mode === 'charge') {
    const unitRaw = typeof r.unit === 'string' ? r.unit.trim().toLowerCase() : '';
    out.unit =
      unitRaw === 'per_area'
        ? 'per_area'
        : unitRaw === 'percent_of_base'
          ? 'percent_of_base'
          : 'fixed';
    if (r.amount !== undefined && Number.isFinite(Number(r.amount)) && Number(r.amount) >= 0) {
      out.amount = Math.round(Number(r.amount) * 100) / 100;
    }
    if (
      r.thresholdFloor !== undefined &&
      Number.isFinite(Number(r.thresholdFloor)) &&
      Number(r.thresholdFloor) >= 0
    ) {
      out.thresholdFloor = Math.min(200, Math.round(Number(r.thresholdFloor)));
    }
  }
  if (typeof r.note === 'string' && r.note.trim()) {
    out.note = r.note.trim().slice(0, 120);
  }
  return out;
}

function normalizePlanOverrideEntryServer(raw: unknown) {
  if (!raw || typeof raw !== 'object') return undefined;
  const r = raw as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  let hasAny = false;

  if (
    r.baseRatePerSqFt !== undefined &&
    Number.isFinite(Number(r.baseRatePerSqFt)) &&
    Number(r.baseRatePerSqFt) > 0
  ) {
    out.baseRatePerSqFt = Math.round(Number(r.baseRatePerSqFt));
    hasAny = true;
  }
  if (
    r.totalPackagePrice !== undefined &&
    Number.isFinite(Number(r.totalPackagePrice)) &&
    Number(r.totalPackagePrice) > 0
  ) {
    out.totalPackagePrice = Math.round(Number(r.totalPackagePrice));
    hasAny = true;
  }
  if (
    r.gstPct !== undefined &&
    Number.isFinite(Number(r.gstPct)) &&
    Number(r.gstPct) >= 0
  ) {
    out.gstPct = Math.min(30, Math.round(Number(r.gstPct) * 100) / 100);
    hasAny = true;
  }
  if (Array.isArray(r.components)) {
    for (const item of r.components) {
      if (!item || typeof item !== 'object') continue;
      const itemRec = item as Record<string, unknown>;
      const rawKey = typeof itemRec.componentKey === 'string' ? itemRec.componentKey.trim() : '';
      const matchedKey = SERVER_COMPONENT_KEYS.find(
        (k) => k.toLowerCase() === rawKey.toLowerCase()
      );
      if (!matchedKey) continue;
      const comp = normalizeComponentOverrideServer(itemRec);
      if (comp) {
        out[matchedKey] = comp;
        hasAny = true;
      }
    }
  }
  for (const key of SERVER_COMPONENT_KEYS) {
    const comp = normalizeComponentOverrideServer(r[key]);
    if (comp) {
      out[key] = comp;
      hasAny = true;
    }
  }
  return hasAny ? out : undefined;
}

function buildPricingMatrixFromServerOverrides(rawOverrides: unknown) {
  if (!Array.isArray(rawOverrides) || rawOverrides.length === 0) return undefined;
  let defaultPricing: Record<string, unknown> | undefined;
  const byPlan: Record<string, Record<string, unknown>> = {};
  let hasByPlan = false;

  for (const entry of rawOverrides) {
    if (!entry || typeof entry !== 'object') continue;
    const rec = entry as Record<string, unknown>;
    const profile = normalizePlanOverrideEntryServer(rec);
    if (!profile) continue;
    const rawPlanName = typeof rec.planName === 'string' ? rec.planName.trim() : '';
    if (!rawPlanName || /^default$/i.test(rawPlanName)) {
      defaultPricing = { ...(defaultPricing || {}), ...profile };
    } else {
      const canonical = normalizePaymentPlansServer([rawPlanName])[0];
      if (canonical) {
        byPlan[canonical] = { ...(byPlan[canonical] || {}), ...profile };
        hasByPlan = true;
      }
    }
  }

  if (!defaultPricing && !hasByPlan) return undefined;
  return {
    ...(defaultPricing ? { defaultPricing } : {}),
    ...(hasByPlan ? { byPlan } : {}),
  };
}

function normalizeServerUnitRecord(rec: Record<string, unknown>) {
  const pricingMatrix = buildPricingMatrixFromServerOverrides(rec.planPricingOverrides);
  const { planPricingOverrides: _omit, ...rest } = rec;
  return pricingMatrix ? { ...rest, pricingMatrix } : rest;
}

function normalizeParsedTowersAndCostSheet(parsed: Record<string, unknown>) {
  if (parsed.costSheet && typeof parsed.costSheet === 'object') {
    const csRec = parsed.costSheet as Record<string, unknown>;
    const matrix = buildPricingMatrixFromServerOverrides(csRec.builderPlanOverrides);
    const { builderPlanOverrides: _omitBuilderOverrides, ...csRest } = csRec;
    if (matrix?.byPlan) {
      parsed.costSheet = {
        ...csRest,
        builderPlanPricing: matrix.byPlan,
      };
    } else {
      parsed.costSheet = csRest;
    }
  }

  if (Array.isArray(parsed.towers)) {
    const towerRates: number[] = [];
    parsed.towers = parsed.towers
      .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
      .map((tRec) => {
        const { planBaseRateOverrides, baseRatePerSqFt, ...restTower } = tRec;
        const cleanBaseRate =
          baseRatePerSqFt !== undefined &&
          Number.isFinite(Number(baseRatePerSqFt)) &&
          Number(baseRatePerSqFt) > 0
            ? Math.round(Number(baseRatePerSqFt))
            : undefined;
        if (cleanBaseRate) {
          towerRates.push(cleanBaseRate);
        }

        const planBaseRates: Record<string, number> = {};
        if (Array.isArray(planBaseRateOverrides)) {
          for (const entry of planBaseRateOverrides) {
            if (!entry || typeof entry !== 'object') continue;
            const eRec = entry as Record<string, unknown>;
            const planName = typeof eRec.planName === 'string' ? eRec.planName.trim() : '';
            const rateNum = Number(eRec.baseRatePerSqFt);
            if (!planName || !Number.isFinite(rateNum) || rateNum <= 0) continue;
            const canonical = normalizePaymentPlansServer([planName])[0];
            if (canonical) {
              planBaseRates[canonical] = Math.round(rateNum);
            }
          }
        }

        const hasPlanBaseRates = Object.keys(planBaseRates).length > 0;
        const derivedDefaultTowerRate =
          cleanBaseRate ||
          (hasPlanBaseRates
            ? planBaseRates.Flexible || Object.values(planBaseRates)[0]
            : undefined);

        return {
          ...restTower,
          ...(derivedDefaultTowerRate ? { baseRatePerSqFt: derivedDefaultTowerRate } : {}),
          ...(hasPlanBaseRates ? { planBaseRates } : {}),
        };
      });

    if (
      towerRates.length > 0 &&
      parsed.costSheet &&
      typeof parsed.costSheet === 'object'
    ) {
      const csRec = parsed.costSheet as Record<string, unknown>;
      const existingBaseStr =
        typeof csRec.baseRatePerSqFt === 'string' ? csRec.baseRatePerSqFt.trim() : '';
      if (!existingBaseStr) {
        const minR = Math.min(...towerRates);
        const maxR = Math.max(...towerRates);
        csRec.baseRatePerSqFt =
          minR === maxR
            ? `₹${minR.toLocaleString('en-IN')}/sq.ft.`
            : `₹${minR.toLocaleString('en-IN')} – ₹${maxR.toLocaleString('en-IN')}/sq.ft.`;
      }
    }
  }

  normalizeParsedAmenitiesAndSpecs(parsed);
}

const SERVER_AMENITY_KEYS = [
  'outdoor',
  'indoorClubhouse',
  'rooftop',
  'stilt',
  'wellness',
] as const;

function dedupeServerStrings(items: unknown[], limitCount: number, maxLen = 80): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of items) {
    if (typeof item !== 'string') continue;
    const clean = item.trim().replace(/\s+/g, ' ').slice(0, maxLen);
    if (!clean) continue;
    const lower = clean.toLowerCase();
    if (seen.has(lower)) continue;
    seen.add(lower);
    out.push(clean);
    if (out.length >= limitCount) break;
  }
  return out;
}

function classifyServerAmenityBucket(amenity: string): (typeof SERVER_AMENITY_KEYS)[number] {
  const n = amenity.trim().toLowerCase();
  if (
    /\b(roof\s*top|rooftop|sky\s*(?:deck|lounge|bridge|walk|cinema|cafe|garden|pool|bar|observation|observatory|yoga|club)|terrace\s*(?:pool|lounge|garden|party|jogging|yoga|deck|cinema)|star\s*gazing|stargazing)\b/i.test(
      n
    )
  ) {
    return 'rooftop';
  }
  if (
    /\b(stilt|elation\s*station|open\s*stilt|stilt\s*level|stilt\s*floor|under\s*stilt)\b/i.test(
      n
    )
  ) {
    return 'stilt';
  }
  if (
    /\b(gym|gymnasium|fitness|crossfit|workout|yoga|meditation|spa|sauna|steam|jacuzzi|salon|massage|wellness|aerobics|zumba|pilates|reflexology|acupressure|hydrotherapy|herbal|prana|zen\s*garden)\b/i.test(
      n
    )
  ) {
    return 'wellness';
  }
  if (
    /\b(club\s*house|clubhouse|indoor|squash|badminton|shuttle\s*court|table\s*tennis|billiard|snooker|pool\s*table|carrom|chess|foosball|banquet|multipurpose\s*hall|party\s*hall|mini\s*theat|preview\s*theat|cinema|co[-\s]?work|cowork|business\s*cent|conference|library|reading|creche|daycare|day\s*care|cafeteria|cafe|bistro|super\s*market|supermarket|grocery|convenience|pharmacy|clinic|guest\s*suite|guest\s*room|hobby\s*room|tuition|music\s*room|dance\s*studio|waiting\s*lounge|concierge|lobby|arcade|bowling|golf\s*simulator)\b/i.test(
      n
    )
  ) {
    return 'indoorClubhouse';
  }
  return 'outdoor';
}

function normalizeParsedAmenitiesAndSpecs(parsed: Record<string, unknown>) {
  const rawCategorized =
    parsed.categorizedAmenities && typeof parsed.categorizedAmenities === 'object'
      ? (parsed.categorizedAmenities as Record<string, unknown>)
      : {};

  const buckets: Record<(typeof SERVER_AMENITY_KEYS)[number], string[]> = {
    outdoor: [],
    indoorClubhouse: [],
    rooftop: [],
    stilt: [],
    wellness: [],
  };
  const globalSeen = new Set<string>();

  for (const key of SERVER_AMENITY_KEYS) {
    const cleanBucket = Array.isArray(rawCategorized[key])
      ? dedupeServerStrings(rawCategorized[key] as unknown[], 30)
      : [];
    for (const val of cleanBucket) {
      const lower = val.toLowerCase();
      if (globalSeen.has(lower)) continue;
      globalSeen.add(lower);
      buckets[key].push(val);
    }
  }

  const rawFlat = Array.isArray(parsed.amenities)
    ? dedupeServerStrings(parsed.amenities as unknown[], 80)
    : [];
  for (const val of rawFlat) {
    const lower = val.toLowerCase();
    if (globalSeen.has(lower)) continue;
    globalSeen.add(lower);
    const inferred = classifyServerAmenityBucket(val);
    if (buckets[inferred].length < 30) {
      buckets[inferred].push(val);
    }
  }

  const cleanCategorized: Record<string, string[]> = {};
  const mergedFlat: string[] = [];
  for (const key of SERVER_AMENITY_KEYS) {
    if (buckets[key].length > 0) {
      cleanCategorized[key] = buckets[key];
      for (const val of buckets[key]) {
        if (mergedFlat.length < 80) {
          mergedFlat.push(val);
        }
      }
    }
  }

  parsed.amenities = mergedFlat;
  if (Object.keys(cleanCategorized).length > 0) {
    parsed.categorizedAmenities = cleanCategorized;
  } else {
    delete parsed.categorizedAmenities;
  }

  if (Array.isArray(parsed.specifications)) {
    const seenSpecs = new Set<string>();
    const cleanSpecs: Array<{ category: string; details: string }> = [];
    for (const entry of parsed.specifications) {
      if (!entry || typeof entry !== 'object') continue;
      const rec = entry as Record<string, unknown>;
      const category =
        typeof rec.category === 'string'
          ? rec.category.trim().replace(/\s+/g, ' ').slice(0, 60)
          : '';
      const details =
        typeof rec.details === 'string'
          ? rec.details.trim().replace(/\s+/g, ' ').slice(0, 400)
          : '';
      if (!category || !details) continue;
      const key = `${category.toLowerCase()}::${details.toLowerCase()}`;
      if (seenSpecs.has(key)) continue;
      seenSpecs.add(key);
      cleanSpecs.push({ category, details });
      if (cleanSpecs.length >= 25) break;
    }
    parsed.specifications = cleanSpecs;
  } else {
    parsed.specifications = [];
  }
}

app.post('/api/parse-inventory-sheet', async (req, res) => {
  try {
    if (!process.env.GEMINI_API_KEY) {
      return res.status(500).json({ error: 'Gemini API key is not configured in server secrets.' });
    }

    const { file, projectContext, sellerCategoryHint, defaultPaymentPlans } = req.body as {
      file?: UploadedDocPayload;
      projectContext?: {
        title?: string;
        propertyType?: string;
        currency?: string;
        defaultBlock?: string;
        flatConfigs?: Array<{
          label: string;
          bhk: string;
          superBuiltUpSqFt: number;
          plotSizeSqYards?: number;
          facing?: string;
        }>;
      };
      sellerCategoryHint?: string;
      defaultPaymentPlans?: string[];
    };

    if (!file) {
      return res.status(400).json({ error: 'Please upload a Landlord or Investor inventory file (PDF, Image, or Excel).' });
    }

    const docParts = await buildGeminiDocParts(file);
    if (docParts.length === 0) {
      return res.status(400).json({ error: `Could not read content from "${file.name}".` });
    }

    const explicitSellerHint = normalizeSpecialSellerType(sellerCategoryHint);
    const filenameSellerHint = normalizeSpecialSellerType(file.name);
    const cleanDefaultPlans = normalizePaymentPlansServer(defaultPaymentPlans);
    const contextConfigs = Array.isArray(projectContext?.flatConfigs)
      ? projectContext!.flatConfigs
          .slice(0, 20)
          .map(
            (c) =>
              `${c.label} (${c.bhk}, ${c.superBuiltUpSqFt} sq.ft.${
                c.plotSizeSqYards ? `, ${c.plotSizeSqYards} sq.yds` : ''
              }, ${c.facing || 'East'})`
          )
          .join('; ')
      : '';

    const parts: GeminiPart[] = [
      {
        text: `You are a senior real-estate inventory & pricing auditor.
Extract EVERY single unit, price, seller category (Landlord Unit vs Investor Unit vs Builder Unit vs Resale), and payment model/plan from this standalone inventory sheet (${file.name}).

Project Context:
- Project Title: ${projectContext?.title || 'Project'}
- Property Type: ${projectContext?.propertyType || 'Apartment'}
- Currency: ${projectContext?.currency || 'INR'}
- Default Tower/Block/Phase: ${projectContext?.defaultBlock || 'Tower A'}
${contextConfigs ? `- Known Project Configurations: ${contextConfigs}` : ''}
${explicitSellerHint ? `- Admin Selected Seller Category Override: ${explicitSellerHint} (apply this to rows unless explicitly labeled otherwise)` : filenameSellerHint ? `- Filename Seller Hint: ${filenameSellerHint}` : '- Auto-detect Seller Category per sheet header/row ("Landlord Unit", "Investor Unit", "Builder Unit", or "Resale")'}
${cleanDefaultPlans.length > 0 ? `- Fallback Payment Plans if a row omits a payment model: ${cleanDefaultPlans.join(', ')}` : ''}

Strict Extraction Rules:
1. Extract EVERY unit row or list item (up to 160 units) from tables, scanned PDFs, screenshots/images, or spreadsheets.
2. PRICING ACCURACY:
   - Use the total unit price shown on the sheet (converting e.g. 1.65 Cr -> 16500000, 85 L -> 8500000).
   - If the sheet gives a per-sq.ft. or per-sq.yd. rate (e.g. ₹7,800/sft) WITHOUT a total price, compute total price = Math.round(rate * unit areaSqFt) (or rate * plotSizeSqYards for per-sq.yd. rates). If unit area is not repeated on a row, match the unit's BHK/config against Known Project Configurations.
   - NEVER output a per-sq.ft. rate, booking token, GST, or maintenance fee into the total unit price field! Put per-sq.ft. rates or extra payment terms into "notes".
   - If multiple payment-plan prices are shown on one row (e.g. OTP price and 50:50 price), set price to the primary/lowest listed price, include ALL applicable payment plans in paymentPlans, and record the breakdown in "notes".
3. PAYMENT MODEL EXTRACTION:
   - Read any "Payment Model", "Payment Plan", "Mode", "Scheme", "Terms", or column/header mentions (e.g. Full Payment / Outright -> "OTP", 50-50 -> "50:50", 20-80 -> "20:80", 10-80-10 -> "10:80:10", Zero/No Pre-EMI -> "No Pre-EMI", 1% Monthly -> "1% Monthly", CLP / Construction Linked / Flexible -> "Flexible").
4. SELLER TYPE, NAMED OWNERS & COMPONENT RULES:
   - Identify whether units belong to "Landlord Unit" (Landowner/LO share), "Investor Unit" (Investor share), "Builder Unit", or "Resale". Do NOT force Investor Units into Landlord Unit or vice versa.
   - Extract individual owner/landlord/resale party names (e.g. "Santosh", "Suresh") into ownerName whenever present.
   - Extract per-component inclusions/exclusions/charges into planPricingOverrides ("default" and/or plan-specific): e.g. if Floor Rise, Facing, Infra are charged while Car Parking, Amenities, View are waived/not charged ("excluded"), or if a Resale owner quotes an all-inclusive package/rate with GST/Corpus/Maintenance either "included" or "excluded" and only Registration charged ("charge" or default).`,
      },
      ...docParts,
    ];

    const response = await generateContentWithRetry({
      model: PRIMARY_GEMINI_MODEL,
      contents: { parts },
      config: {
        responseMimeType: 'application/json',
        responseSchema: INVENTORY_SHEET_PARSE_SCHEMA,
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
      },
    });

    const rawText = response.text?.trim();
    if (!rawText) {
      return res.status(502).json({ error: 'Inventory sheet parser returned an empty response.' });
    }

    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(rawText) as Record<string, unknown>;
    } catch {
      return res.status(502).json({ error: 'Inventory sheet parser returned incomplete JSON. Please retry.' });
    }

    const rawUnits = Array.isArray(parsed.extractedUnits) ? parsed.extractedUnits : [];
    const normalizedUnits = rawUnits
      .filter((u): u is Record<string, unknown> => Boolean(u && typeof u === 'object'))
      .map((u) => {
        const cleanU = normalizeServerUnitRecord(u);
        const rowSeller = normalizeSpecialSellerType(u.sellerType);
        const resolvedSeller: ServerSellerCategory =
          explicitSellerHint || rowSeller || filenameSellerHint || 'Landlord Unit';
        const plans = normalizePaymentPlansServer(u.paymentPlans);
        return {
          ...cleanU,
          sellerType: resolvedSeller,
          paymentPlans:
            plans.length > 0
              ? plans
              : cleanDefaultPlans.length > 0
                ? cleanDefaultPlans
                : ['Flexible'],
        };
      });

    const detectedSellerTypes = Array.from(
      new Set(normalizedUnits.map((u) => u.sellerType))
    );
    const detectedPaymentPlans = Array.from(
      new Set([
        ...normalizePaymentPlansServer(parsed.detectedPaymentPlans),
        ...normalizedUnits.flatMap((u) => u.paymentPlans),
      ])
    );

    return res.json({
      data: {
        extractedUnits: normalizedUnits,
        detectedSellerTypes,
        detectedPaymentPlans: detectedPaymentPlans.length > 0 ? detectedPaymentPlans : ['Flexible'],
        priceNotes: typeof parsed.priceNotes === 'string' ? parsed.priceNotes : '',
      },
    });
  } catch (error) {
    const formatted = formatGeminiError(error, 'Failed to parse inventory sheet.');
    console.warn(`[/api/parse-inventory-sheet] status ${formatted.status}: ${formatted.message}`);
    return res.status(formatted.status).json({ error: formatted.message });
  }
});

app.post('/api/parse-property', async (req, res) => {
  try {
    if (!process.env.GEMINI_API_KEY) {
      return res.status(500).json({ error: 'Gemini API key is not configured in server secrets.' });
    }

    const { brochure, costSheet, landlordUnits, extraCostSheetDocs, extraInventoryDocs, projectHint } = req.body as {
      brochure?: UploadedDocPayload;
      costSheet?: UploadedDocPayload;
      landlordUnits?: UploadedDocPayload;
      extraCostSheetDocs?: UploadedDocPayload[];
      extraInventoryDocs?: UploadedDocPayload[];
      projectHint?: {
        folderName?: string;
        assetManifest?: string[];
        extraNotes?: string;
        defaultSellerType?: string;
        defaultPaymentPlans?: string[];
        landlordUnitsFileNames?: string[];
      };
    };

    if (!brochure && !costSheet && !landlordUnits) {
      return res.status(400).json({ error: 'Please upload at least a Property Brochure, Cost Sheet, or Inventory Sheet.' });
    }

    const parts: GeminiPart[] = [];

    const hintLines: string[] = [];
    if (projectHint?.folderName) {
      hintLines.push(`Google Drive Project Folder Name: ${projectHint.folderName}`);
    }
    const hintDefaultSeller = normalizeSpecialSellerType(projectHint?.defaultSellerType);
    if (hintDefaultSeller) {
      hintLines.push(`Default Seller Category for Unlabeled Units: ${hintDefaultSeller}`);
    }
    if (Array.isArray(projectHint?.defaultPaymentPlans) && projectHint.defaultPaymentPlans.length > 0) {
      hintLines.push(`Fallback Payment Plans for Unlabeled Units: ${projectHint.defaultPaymentPlans.join(', ')}`);
    }
    if (Array.isArray(projectHint?.landlordUnitsFileNames) && projectHint.landlordUnitsFileNames.length > 0) {
      hintLines.push(
        `Dedicated Landlord / Investor Inventory Files (map units as "Landlord Unit" or "Investor Unit" accurately per sheet/filename, NOT part of builder costSheet): ${projectHint.landlordUnitsFileNames.join(', ')}`
      );
    }
    if (Array.isArray(projectHint?.assetManifest) && projectHint.assetManifest.length > 0) {
      hintLines.push(
        `Project Folder Asset Manifest:\n${projectHint.assetManifest.slice(0, 60).join('\n')}`
      );
    }

    parts.push({
      text: `You are a senior real-estate underwriter and architectural document parser.
Analyze the uploaded Property Brochure (pages: ${brochure?.pageCount || 1}), Builder Cost Sheet, and/or Dedicated Landlord/Investor Inventory File thoroughly and segregate every detail into the structured JSON schema.
${hintLines.length > 0 ? `\n${hintLines.join('\n\n')}\n` : ''}
${BROCHURE_FORMAT_RULES}`,
    });

    if (brochure) {
      parts.push({ text: `--- PROPERTY BROCHURE (${brochure.name}, pages: ${brochure.pageCount || 1}) ---` });
      parts.push(...(await buildGeminiDocParts(brochure)));
    }

    if (costSheet) {
      parts.push({ text: `--- BUILDER PROPERTY COST SHEET (${costSheet.name}) ---` });
      parts.push(...(await buildGeminiDocParts(costSheet)));
    }

    if (Array.isArray(extraCostSheetDocs)) {
      for (const extraCs of extraCostSheetDocs.slice(0, 3)) {
        if (!extraCs) continue;
        parts.push({ text: `--- ADDITIONAL COST SHEET FILE (${extraCs.name}) ---` });
        parts.push(...(await buildGeminiDocParts(extraCs)));
      }
    }

    if (landlordUnits) {
      parts.push({
        text: `--- DEDICATED LANDLORD / INVESTOR INVENTORY FILE (${landlordUnits.name}) — EXTRACT EVERY UNIT, PRICE & PAYMENT MODEL WITH ITS TRUE SELLER TYPE ("Landlord Unit" or "Investor Unit"), NOT PART OF BUILDER COST SHEET ---`,
      });
      parts.push(...(await buildGeminiDocParts(landlordUnits)));
    }

    if (Array.isArray(extraInventoryDocs)) {
      for (const extraInv of extraInventoryDocs.slice(0, 3)) {
        if (!extraInv) continue;
        parts.push({
          text: `--- ADDITIONAL LANDLORD / INVESTOR INVENTORY FILE (${extraInv.name}) — EXTRACT EVERY UNIT, PRICE & PAYMENT MODEL WITH ITS TRUE SELLER TYPE ---`,
        });
        parts.push(...(await buildGeminiDocParts(extraInv)));
      }
    }

    if (projectHint?.extraNotes && projectHint.extraNotes.trim()) {
      parts.push({
        text: `--- ADDITIONAL FLOOR PLAN / FOLDER NOTES ---\n${projectHint.extraNotes.slice(
          0,
          60000
        )}`,
      });
    }

    const response = await generateContentWithRetry({
      model: PRIMARY_GEMINI_MODEL,
      contents: { parts },
      config: {
        responseMimeType: 'application/json',
        responseSchema: PROPERTY_PARSE_SCHEMA,
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
      },
    });

    const rawText = response.text?.trim();
    if (!rawText) {
      return res.status(502).json({ error: 'Document parser returned an empty response.' });
    }

    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(rawText) as Record<string, unknown>;
    } catch (parseErr) {
      console.warn(
        '[/api/parse-property] malformed model JSON:',
        parseErr instanceof Error ? parseErr.message : String(parseErr)
      );
      return res.status(502).json({
        error: 'Document parser returned incomplete JSON. Please retry synthesis.',
      });
    }

    // Normalize builderPlanOverrides on parsed costSheet and per-tower Builder base rates
    normalizeParsedTowersAndCostSheet(parsed);

    // Merge units from dedicated Landlord / Investor Inventory files while preserving BOTH Builder & Non-Builder sellers
    const baseUnits = (Array.isArray(parsed.extractedUnits) ? parsed.extractedUnits : [])
      .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
      .map((rec) => normalizeServerUnitRecord(rec));
    const landlordExtracted = (
      Array.isArray(parsed.extractedLandlordUnits) ? parsed.extractedLandlordUnits : []
    )
      .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
      .map((rec) => normalizeServerUnitRecord(rec));
    const specialFallbackSeller: ServerSellerCategory =
      hintDefaultSeller ||
      normalizeSpecialSellerType(landlordUnits?.name) ||
      'Landlord Unit';

    if (landlordExtracted.length > 0) {
      const mergedByKey = new Map<string, Record<string, unknown>>();
      for (const rec of baseUnits) {
        const seller = normalizeSpecialSellerType(rec.sellerType) || 'Builder Unit';
        const key = `${String(rec.blockName || '').trim().toLowerCase()}::${String(rec.unitNumber || '').trim().toLowerCase()}::${seller}`;
        mergedByKey.set(key, { ...rec, sellerType: seller });
      }
      for (const rec of landlordExtracted) {
        const detectedRowSeller = normalizeSpecialSellerType(rec.sellerType);
        const resolvedSeller: ServerSellerCategory =
          hintDefaultSeller ||
          (detectedRowSeller && detectedRowSeller !== 'Builder Unit'
            ? detectedRowSeller
            : specialFallbackSeller);
        const key = `${String(rec.blockName || '').trim().toLowerCase()}::${String(rec.unitNumber || '').trim().toLowerCase()}::${resolvedSeller}`;
        mergedByKey.set(key, {
          ...rec,
          sellerType: resolvedSeller,
        });
      }
      parsed.extractedUnits = Array.from(mergedByKey.values());
    } else if (landlordUnits && !costSheet && baseUnits.length > 0) {
      parsed.extractedUnits = baseUnits.map((rec) => {
        const detectedRowSeller = normalizeSpecialSellerType(rec.sellerType);
        return {
          ...rec,
          sellerType:
            hintDefaultSeller ||
            (detectedRowSeller && detectedRowSeller !== 'Builder Unit'
              ? detectedRowSeller
              : specialFallbackSeller),
        };
      });
    } else {
      parsed.extractedUnits = baseUnits;
    }

    return res.json({ data: parsed });
  } catch (error) {
    const formatted = formatGeminiError(error, 'Failed to parse property documents.');
    if (formatted.status >= 500 && formatted.status !== 503) {
      console.error('Error in /api/parse-property:', error);
    } else {
      console.warn(`[/api/parse-property] status ${formatted.status}: ${formatted.message}`);
    }
    return res.status(formatted.status).json({ error: formatted.message });
  }
});

function isPrivateOrUnsafeHost(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  if (
    lower === 'localhost' ||
    lower === '127.0.0.1' ||
    lower === '::1' ||
    lower === '0.0.0.0' ||
    lower.endsWith('.local') ||
    lower.endsWith('.internal')
  ) {
    return true;
  }
  const ipv4 = lower.match(/^(\d+)\.(\d+)\.(\d+)\.(\d+)$/);
  if (ipv4) {
    const [a, b] = [Number(ipv4[1]), Number(ipv4[2])];
    if (
      a === 10 ||
      a === 127 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168)
    ) {
      return true;
    }
  }
  return false;
}

function validateSafeExternalUrl(rawUrl: string): URL | null {
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return null;
    }
    if (isPrivateOrUnsafeHost(parsed.hostname)) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function extractLatLngFromString(text: string): { lat: number; lng: number } | null {
  if (!text) return null;
  const decoded = (() => {
    try {
      return decodeURIComponent(text);
    } catch {
      return text;
    }
  })();

  const patterns = [
    /@(-?\d{1,2}\.\d+),(-?\d{1,3}\.\d+)/,
    /!3d(-?\d{1,2}\.\d+)!4d(-?\d{1,3}\.\d+)/,
    /[?&](?:q|ll|destination|center|sll)=(-?\d{1,2}\.\d+),\s*(-?\d{1,3}\.\d+)/,
    /\/search\/(-?\d{1,2}\.\d+),\s*(-?\d{1,3}\.\d+)/,
    /"center":\s*\[\s*(-?\d{1,2}\.\d+)\s*,\s*(-?\d{1,3}\.\d+)\s*\]/,
    /center=(-?\d{1,2}\.\d+)%2C(-?\d{1,3}\.\d+)/i,
  ];

  for (const re of patterns) {
    const match = decoded.match(re);
    if (match) {
      const lat = Number(match[1]);
      const lng = Number(match[2]);
      if (
        Number.isFinite(lat) &&
        Number.isFinite(lng) &&
        lat >= -90 &&
        lat <= 90 &&
        lng >= -180 &&
        lng <= 180 &&
        !(lat === 0 && lng === 0)
      ) {
        return { lat: Number(lat.toFixed(6)), lng: Number(lng.toFixed(6)) };
      }
    }
  }
  return null;
}

async function resolveGoogleMapsCoords(
  rawUrl?: string,
  fallbackAddress?: string
): Promise<{ lat: number; lng: number; resolvedUrl?: string } | null> {
  const urlStr = (rawUrl || '').trim();
  if (urlStr) {
    const direct = extractLatLngFromString(urlStr);
    if (direct) {
      return { ...direct, resolvedUrl: urlStr };
    }

    const parsedUrl = validateSafeExternalUrl(urlStr);
    const allowedHosts = [
      'maps.app.goo.gl',
      'goo.gl',
      'g.co',
      'maps.google.com',
      'www.google.com',
      'google.com',
    ];
    if (
      parsedUrl &&
      allowedHosts.some(
        (h) => parsedUrl.hostname === h || parsedUrl.hostname.endsWith(`.${h}`)
      )
    ) {
      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 7000);
        const resp = await fetch(parsedUrl.toString(), {
          redirect: 'follow',
          signal: controller.signal,
          headers: { 'User-Agent': 'Mozilla/5.0' },
        });
        clearTimeout(timer);

        const fromFinalUrl = extractLatLngFromString(resp.url || '');
        if (fromFinalUrl) {
          return { ...fromFinalUrl, resolvedUrl: resp.url || urlStr };
        }
        const html = await resp.text();
        const fromHtml = extractLatLngFromString(html.slice(0, 60000));
        if (fromHtml) {
          return { ...fromHtml, resolvedUrl: resp.url || urlStr };
        }
      } catch {
        // Fall through to Geocoding API fallback
      }
    }
  }

  const mapsApiKey =
    process.env.GOOGLE_MAPS_API_KEY || process.env.VITE_GOOGLE_MAPS_API_KEY;
  if (mapsApiKey && fallbackAddress?.trim()) {
    try {
      const geoResp = await fetch(
        `https://maps.googleapis.com/maps/api/geocode/json?address=${encodeURIComponent(
          fallbackAddress.trim()
        )}&key=${encodeURIComponent(mapsApiKey)}`
      );
      if (geoResp.ok) {
        const geoData = (await geoResp.json()) as {
          results?: Array<{ geometry?: { location?: { lat: number; lng: number } } }>;
        };
        const loc = geoData.results?.[0]?.geometry?.location;
        if (loc && Number.isFinite(loc.lat) && Number.isFinite(loc.lng)) {
          return {
            lat: Number(loc.lat.toFixed(6)),
            lng: Number(loc.lng.toFixed(6)),
            resolvedUrl: urlStr || undefined,
          };
        }
      }
    } catch {
      // Ignore geocoding error
    }
  }

  return null;
}

function extractDriveResource(rawUrl: string): {
  kind: 'drive_file' | 'google_doc' | 'google_sheet' | 'google_slides' | 'external';
  id?: string;
} {
  const sheetMatch = rawUrl.match(/docs\.google\.com\/spreadsheets\/d\/([a-zA-Z0-9_-]+)/i);
  if (sheetMatch?.[1]) return { kind: 'google_sheet', id: sheetMatch[1] };

  const docMatch = rawUrl.match(/docs\.google\.com\/document\/d\/([a-zA-Z0-9_-]+)/i);
  if (docMatch?.[1]) return { kind: 'google_doc', id: docMatch[1] };

  const slideMatch = rawUrl.match(/docs\.google\.com\/presentation\/d\/([a-zA-Z0-9_-]+)/i);
  if (slideMatch?.[1]) return { kind: 'google_slides', id: slideMatch[1] };

  const driveFileMatch =
    rawUrl.match(/drive\.google\.com\/file\/d\/([a-zA-Z0-9_-]+)/i) ||
    rawUrl.match(/drive\.google\.com\/(?:open|uc)\?(?:[^#]*&)?id=([a-zA-Z0-9_-]+)/i);
  if (driveFileMatch?.[1]) return { kind: 'drive_file', id: driveFileMatch[1] };

  return { kind: 'external' };
}

async function fetchLinkedDocumentForParse(
  rawUrl: string,
  authHeader: string | undefined,
  defaultName: string
): Promise<{ doc: UploadedDocPayload; returnPdfOrImage?: boolean } | null> {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed) return null;

  const parsedUrl = validateSafeExternalUrl(trimmed);
  if (!parsedUrl) {
    throw new Error(`Invalid or unsupported URL for ${defaultName}`);
  }

  const resource = extractDriveResource(trimmed);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);

  try {
    if (
      resource.id &&
      (resource.kind === 'google_doc' ||
        resource.kind === 'google_sheet' ||
        resource.kind === 'google_slides')
    ) {
      if (!authHeader) {
        throw new Error(`Google Workspace authorization required to access ${defaultName}.`);
      }
      const exportMime =
        resource.kind === 'google_sheet'
          ? 'text/csv'
          : resource.kind === 'google_slides'
            ? 'application/pdf'
            : 'text/plain';

      const exportUrl = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(
        resource.id
      )}/export?mimeType=${encodeURIComponent(exportMime)}`;
      const resp = await fetch(exportUrl, {
        headers: { Authorization: authHeader },
        signal: controller.signal,
      });
      if (!resp.ok) {
        throw new Error(`Unable to export linked Google document (${resp.status}).`);
      }
      if (exportMime === 'application/pdf') {
        const buf = Buffer.from(await resp.arrayBuffer());
        return {
          doc: {
            name: `${defaultName}.pdf`,
            mimeType: 'application/pdf',
            base64: buf.toString('base64'),
            pageCount: 1,
          },
          returnPdfOrImage: buf.length <= 8_000_000,
        };
      }
      const textContent = await resp.text();
      return {
        doc: {
          name: resource.kind === 'google_sheet' ? `${defaultName}.csv` : `${defaultName}.txt`,
          mimeType: exportMime,
          textContent: textContent.slice(0, 120000),
          pageCount: 1,
        },
      };
    }

    let downloadUrl = parsedUrl.toString();
    let headers: Record<string, string> = {};
    let fileName = defaultName;
    let fileMime = '';

    if (resource.kind === 'drive_file' && resource.id) {
      if (authHeader) {
        const metaResp = await fetch(
          `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(
            resource.id
          )}?fields=name,mimeType,size`,
          {
            headers: { Authorization: authHeader },
            signal: controller.signal,
          }
        );
        if (metaResp.ok) {
          const meta = (await metaResp.json()) as {
            name?: string;
            mimeType?: string;
            size?: string;
          };
          fileName = meta.name || fileName;
          fileMime = meta.mimeType || '';
          if (fileMime === 'application/vnd.google-apps.spreadsheet') {
            downloadUrl = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(
              resource.id
            )}/export?mimeType=text/csv`;
            fileMime = 'text/csv';
          } else if (fileMime === 'application/vnd.google-apps.document') {
            downloadUrl = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(
              resource.id
            )}/export?mimeType=text/plain`;
            fileMime = 'text/plain';
          } else {
            downloadUrl = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(
              resource.id
            )}?alt=media`;
          }
          headers = { Authorization: authHeader };
        } else {
          downloadUrl = `https://drive.google.com/uc?export=download&id=${encodeURIComponent(
            resource.id
          )}`;
        }
      } else {
        downloadUrl = `https://drive.google.com/uc?export=download&id=${encodeURIComponent(
          resource.id
        )}`;
      }
    }

    const resp = await fetch(downloadUrl, {
      headers,
      redirect: 'follow',
      signal: controller.signal,
    });
    if (!resp.ok) {
      throw new Error(`Failed to fetch ${defaultName} (${resp.status}).`);
    }

    const headerMime = (resp.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
    const effectiveMime = fileMime || headerMime;
    const arrayBuf = await resp.arrayBuffer();
    if (arrayBuf.byteLength > 18 * 1024 * 1024) {
      throw new Error(`${defaultName} exceeds 18MB limit for automated import.`);
    }
    const buffer = Buffer.from(arrayBuf);
    const lowerUrl = parsedUrl.pathname.toLowerCase();

    if (
      effectiveMime.includes('spreadsheetml') ||
      effectiveMime === 'application/vnd.ms-excel' ||
      lowerUrl.endsWith('.xlsx') ||
      lowerUrl.endsWith('.xls')
    ) {
      const wb = XLSX.read(buffer, { type: 'buffer' });
      const textContent = wb.SheetNames.map(
        (name) => `=== Sheet: ${name} ===\n${XLSX.utils.sheet_to_csv(wb.Sheets[name])}`
      ).join('\n\n');
      return {
        doc: {
          name: fileName.endsWith('.xlsx') ? fileName : `${fileName}.xlsx`,
          mimeType: 'text/csv',
          textContent: textContent.slice(0, 120000),
          pageCount: wb.SheetNames.length || 1,
        },
      };
    }

    if (
      effectiveMime.startsWith('text/') ||
      effectiveMime === 'application/csv' ||
      lowerUrl.endsWith('.csv') ||
      lowerUrl.endsWith('.txt')
    ) {
      return {
        doc: {
          name: fileName,
          mimeType: effectiveMime || 'text/plain',
          textContent: buffer.toString('utf8').slice(0, 120000),
          pageCount: 1,
        },
      };
    }

    if (
      effectiveMime === 'application/pdf' ||
      lowerUrl.endsWith('.pdf') ||
      (buffer.length >= 4 && buffer.subarray(0, 4).toString('utf8') === '%PDF')
    ) {
      return {
        doc: {
          name: fileName.toLowerCase().endsWith('.pdf') ? fileName : `${fileName}.pdf`,
          mimeType: 'application/pdf',
          base64: buffer.toString('base64'),
          pageCount: 1,
        },
        returnPdfOrImage: buffer.length <= 8_000_000,
      };
    }

    if (effectiveMime.startsWith('image/') || /\.(png|jpe?g|webp)$/i.test(lowerUrl)) {
      const mime = effectiveMime.startsWith('image/') ? effectiveMime : 'image/jpeg';
      return {
        doc: {
          name: fileName,
          mimeType: mime,
          base64: buffer.toString('base64'),
          pageCount: 1,
        },
        returnPdfOrImage: buffer.length <= 4_000_000,
      };
    }

    // Fallback for Word docs (.docx/.doc)
    return {
      doc: {
        name: fileName.includes('.') ? fileName : `${fileName}.docx`,
        mimeType: effectiveMime || 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        base64: buffer.toString('base64'),
        pageCount: 1,
      },
    };
  } finally {
    clearTimeout(timer);
  }
}

app.post('/api/resolve-maps-link', async (req, res) => {
  try {
    const { url, fallbackAddress } = req.body as {
      url?: string;
      fallbackAddress?: string;
    };
    const coords = await resolveGoogleMapsCoords(url, fallbackAddress);
    if (!coords) {
      return res.status(404).json({ error: 'Could not extract coordinates from Google Maps link or address.' });
    }
    return res.json({ data: coords });
  } catch (error) {
    console.error('Error in /api/resolve-maps-link:', error);
    return res.status(500).json({ error: 'Unable to resolve Google Maps coordinates.' });
  }
});

app.post('/api/import-sheet-row', async (req, res) => {
  try {
    if (!process.env.GEMINI_API_KEY) {
      return res.status(500).json({ error: 'Gemini API key is not configured in server secrets.' });
    }

    const authHeader = req.headers.authorization;
    const { row } = req.body as {
      row?: {
        title?: string;
        developer?: string;
        propertyType?: string;
        possessionStatus?: string;
        reraId?: string;
        city?: string;
        locality?: string;
        address?: string;
        googleMapsUrl?: string;
        brochureUrl?: string;
        costSheetUrl?: string;
        virtualTourUrl?: string;
        walkthroughVideoUrl?: string;
        rawRow?: Record<string, string>;
      };
    };

    if (!row) {
      return res.status(400).json({ error: 'Spreadsheet row payload is required.' });
    }

    const warnings: string[] = [];
    const fallbackAddr = [row.address, row.locality, row.city].filter(Boolean).join(', ');
    const resolvedCoords = await resolveGoogleMapsCoords(row.googleMapsUrl, fallbackAddr);

    let brochureLoaded: Awaited<ReturnType<typeof fetchLinkedDocumentForParse>> = null;
    if (row.brochureUrl?.trim()) {
      try {
        brochureLoaded = await fetchLinkedDocumentForParse(
          row.brochureUrl,
          authHeader,
          `${row.title || 'Property'}_Brochure`
        );
      } catch (err) {
        warnings.push(
          `Brochure link warning: ${err instanceof Error ? err.message : 'Unable to fetch brochure link'}`
        );
      }
    }

    let costSheetLoaded: Awaited<ReturnType<typeof fetchLinkedDocumentForParse>> = null;
    if (row.costSheetUrl?.trim()) {
      try {
        costSheetLoaded = await fetchLinkedDocumentForParse(
          row.costSheetUrl,
          authHeader,
          `${row.title || 'Property'}_CostSheet`
        );
      } catch (err) {
        warnings.push(
          `Cost sheet link warning: ${err instanceof Error ? err.message : 'Unable to fetch cost sheet link'}`
        );
      }
    }

    const parts: GeminiPart[] = [
      {
        text: `You are a senior real-estate underwriter and data ingestion engineer.
Synthesize the structured Google Sheet property row together with any attached linked Brochure and/or Cost Sheet documents into the unified JSON schema.
Prioritize exact values from linked Cost Sheet / Brochure documents when available, and use the spreadsheet row values to fill or confirm all fields.
${
  resolvedCoords
    ? `IMPORTANT: Use exact resolved Google Maps coordinates: approximateLat=${resolvedCoords.lat}, approximateLng=${resolvedCoords.lng}.`
    : ''
}
${BROCHURE_FORMAT_RULES}

--- GOOGLE SHEET ROW DATA ---
${JSON.stringify(row.rawRow || row, null, 2)}`,
      },
    ];

    if (brochureLoaded) {
      parts.push({ text: `--- LINKED PROPERTY BROCHURE (${brochureLoaded.doc.name}) ---` });
      parts.push(...(await buildGeminiDocParts(brochureLoaded.doc)));
    }

    if (costSheetLoaded) {
      parts.push({ text: `--- LINKED PROPERTY COST SHEET (${costSheetLoaded.doc.name}) ---` });
      parts.push(...(await buildGeminiDocParts(costSheetLoaded.doc)));
    }

    const response = await generateContentWithRetry({
      model: PRIMARY_GEMINI_MODEL,
      contents: { parts },
      config: {
        responseMimeType: 'application/json',
        responseSchema: PROPERTY_PARSE_SCHEMA,
      },
    });

    const rawText = response.text?.trim();
    if (!rawText) {
      return res.status(502).json({ error: 'Sheet row synthesizer returned empty output.' });
    }

    const parsed = JSON.parse(rawText) as Record<string, unknown>;
    normalizeParsedTowersAndCostSheet(parsed);
    if (Array.isArray(parsed.extractedUnits)) {
      parsed.extractedUnits = parsed.extractedUnits
        .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
        .map((rec) => normalizeServerUnitRecord(rec));
    }
    if (Array.isArray(parsed.extractedLandlordUnits)) {
      parsed.extractedLandlordUnits = parsed.extractedLandlordUnits
        .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
        .map((rec) => normalizeServerUnitRecord(rec));
    }
    if (resolvedCoords) {
      parsed.approximateLat = resolvedCoords.lat;
      parsed.approximateLng = resolvedCoords.lng;
    }
    if (row.googleMapsUrl?.trim()) {
      parsed.googleMapsUrl = row.googleMapsUrl.trim();
    }
    if (row.virtualTourUrl?.trim()) {
      parsed.virtualTourUrl = row.virtualTourUrl.trim();
    }
    if (row.walkthroughVideoUrl?.trim()) {
      parsed.walkthroughVideoUrl = row.walkthroughVideoUrl.trim();
    }

    return res.json({
      data: parsed,
      warnings,
      brochureFileName: brochureLoaded?.doc.name || '',
      costSheetFileName: costSheetLoaded?.doc.name || '',
      brochureAsset:
        brochureLoaded?.returnPdfOrImage && brochureLoaded.doc.base64
          ? {
              name: brochureLoaded.doc.name,
              mimeType: brochureLoaded.doc.mimeType,
              base64: brochureLoaded.doc.base64,
            }
          : undefined,
    });
  } catch (error) {
    const formatted = formatGeminiError(error, 'Failed to import property row.');
    if (formatted.status >= 500 && formatted.status !== 503) {
      console.error('Error in /api/import-sheet-row:', error);
    } else {
      console.warn(`[/api/import-sheet-row] status ${formatted.status}: ${formatted.message}`);
    }
    return res.status(formatted.status).json({ error: formatted.message });
  }
});

function extractReadableGeminiMessage(raw: string): string {
  const sanitized = raw
    .replace(/([?&]key=)[^&\s"']+/gi, '$1***')
    .replace(/AIza[0-9A-Za-z_-]{20,}/g, '***')
    .trim();
  const jsonStart = sanitized.indexOf('{');
  if (jsonStart >= 0) {
    try {
      const parsed = JSON.parse(sanitized.slice(jsonStart)) as {
        error?: { message?: string; status?: string };
        message?: string;
      };
      const inner = parsed?.error?.message || parsed?.message;
      if (typeof inner === 'string' && inner.trim()) {
        return inner.trim().slice(0, 240);
      }
    } catch {
      // Fall back to plain sanitized string
    }
  }
  return sanitized.slice(0, 240);
}

function formatGeminiError(
  error: unknown,
  fallback: string
): { status: number; message: string } {
  const raw = error instanceof Error ? error.message : String(error || '');
  const lower = raw.toLowerCase();
  const numericStatus =
    (error as { status?: number; code?: number })?.status ??
    (error as { code?: number })?.code;

  if (
    numericStatus === 503 ||
    lower.includes('unavailable') ||
    lower.includes('high demand') ||
    lower.includes('overloaded') ||
    raw.includes('"code":503')
  ) {
    return {
      status: 503,
      message:
        'AI service is experiencing temporary high demand (503). Please retry in a moment.',
    };
  }
  if (
    numericStatus === 429 ||
    lower.includes('resource_exhausted') ||
    lower.includes('exceeded your current quota') ||
    lower.includes('rate limit') ||
    raw.includes('"code":429')
  ) {
    return {
      status: 429,
      message:
        'Gemini API quota or rate limit reached (429). Check your quota or select a billing-enabled API key in Settings > Secrets, then retry.',
    };
  }
  if (
    numericStatus === 403 ||
    lower.includes('permission_denied') ||
    raw.includes('"code":403')
  ) {
    return {
      status: 403,
      message:
        'Gemini API permission denied (403). Please verify your API key in Settings > Secrets.',
    };
  }
  if (
    lower.includes('api_key_invalid') ||
    lower.includes('api key not valid') ||
    lower.includes('api key expired') ||
    lower.includes('invalid api key')
  ) {
    return {
      status: 400,
      message:
        'Invalid Gemini API key (400). Please check your GEMINI_API_KEY configuration in Settings > Secrets.',
    };
  }
  if (
    numericStatus === 400 ||
    raw.includes('"code":400') ||
    lower.includes('invalid_argument')
  ) {
    const detail = extractReadableGeminiMessage(raw);
    return {
      status: 400,
      message: detail
        ? `Gemini request error (400): ${detail}`
        : fallback || 'Gemini rejected the request payload (400).',
    };
  }
  return { status: 500, message: extractReadableGeminiMessage(raw) || fallback };
}

interface MarketAppreciationPoint {
  period: string;
  localityMarketRate: number;
  propertyProjectedRate: number;
  yoyChangePct: number;
}

interface MarketAppreciationSource {
  title: string;
  uri: string;
}

interface MarketAppreciationPayload {
  locality: string;
  city: string;
  currency: string;
  cagr5YrPct: number;
  totalAppreciationPct: number;
  marketSummary: string;
  history: MarketAppreciationPoint[];
  sources: MarketAppreciationSource[];
}

const marketAppreciationCache = new Map<
  string,
  { expiresAt: number; payload: MarketAppreciationPayload }
>();
const marketAppreciationInFlight = new Map<string, Promise<MarketAppreciationPayload>>();

function applyAnchorRateToPayload(
  base: MarketAppreciationPayload,
  anchorRate: number
): MarketAppreciationPayload {
  const latestMarketRate =
    base.history[base.history.length - 1]?.localityMarketRate || 0;
  const scaleFactor =
    anchorRate > 0 && latestMarketRate > 0 ? anchorRate / latestMarketRate : 1;

  const history = base.history.map((pt, idx) => {
    const isLast = idx === base.history.length - 1;
    const projected =
      anchorRate > 0
        ? isLast
          ? anchorRate
          : Math.max(1, Math.round(pt.localityMarketRate * scaleFactor))
        : pt.localityMarketRate;
    return {
      ...pt,
      propertyProjectedRate: projected,
    };
  });

  const firstVal =
    anchorRate > 0 ? history[0].propertyProjectedRate : history[0].localityMarketRate;
  const lastVal =
    anchorRate > 0
      ? history[history.length - 1].propertyProjectedRate
      : history[history.length - 1].localityMarketRate;

  const totalAppreciationPct =
    firstVal > 0
      ? Number((((lastVal - firstVal) / firstVal) * 100).toFixed(1))
      : base.totalAppreciationPct;
  const yearsSpan = Math.max(1, history.length - 1);
  const cagr5YrPct =
    firstVal > 0 && lastVal > 0
      ? Number(((Math.pow(lastVal / firstVal, 1 / yearsSpan) - 1) * 100).toFixed(1))
      : base.cagr5YrPct;

  return {
    ...base,
    cagr5YrPct,
    totalAppreciationPct,
    history,
  };
}

function extractJsonObjectFromText(raw: string): Record<string, unknown> {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : trimmed;
  const firstBrace = candidate.indexOf('{');
  const lastBrace = candidate.lastIndexOf('}');
  if (firstBrace === -1 || lastBrace === -1 || lastBrace <= firstBrace) {
    throw new Error('Market intelligence response did not contain valid JSON.');
  }
  return JSON.parse(candidate.slice(firstBrace, lastBrace + 1)) as Record<
    string,
    unknown
  >;
}

app.post('/api/market-appreciation', async (req, res) => {
  try {
    if (!process.env.GEMINI_API_KEY) {
      return res
        .status(500)
        .json({ error: 'Gemini API key is not configured in server secrets.' });
    }

    const {
      locality = '',
      city = '',
      propertyType = 'Apartment',
      currency = 'INR',
      currentRatePerSqFt = 0,
      force = false,
    } = req.body as {
      title?: string;
      locality?: string;
      city?: string;
      propertyType?: string;
      currency?: string;
      currentRatePerSqFt?: number;
      force?: boolean;
    };

    const cleanLocality = String(locality || '').trim();
    const cleanCity = String(city || '').trim();
    if (!cleanLocality && !cleanCity) {
      return res
        .status(400)
        .json({ error: 'Locality or city is required for market appreciation lookup.' });
    }

    const anchorRate =
      Number.isFinite(Number(currentRatePerSqFt)) && Number(currentRatePerSqFt) > 0
        ? Math.round(Number(currentRatePerSqFt))
        : 0;

    const localityCacheKey = `${cleanLocality.toLowerCase()}__${cleanCity.toLowerCase()}__${String(
      propertyType
    ).toLowerCase()}__${String(currency).toUpperCase()}`;

    const cached = marketAppreciationCache.get(localityCacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return res.json({ data: applyAnchorRateToPayload(cached.payload, anchorRate) });
    }

    if (!force && geminiQuotaCooldownUntil > Date.now()) {
      return res.json({
        data: null,
        unavailable: true,
        code: 429,
        error:
          'Market trend lookup is paused temporarily because the Gemini API quota limit was reached (429). Retry in a moment or update your API key in Settings > Secrets.',
      });
    }

    let lookupPromise = marketAppreciationInFlight.get(localityCacheKey);
    if (!lookupPromise) {
      const locationLabel = [cleanLocality, cleanCity].filter(Boolean).join(', ');
      const prompt = `Search current and historical residential real estate market data for ${propertyType} properties in ${locationLabel}.
Return ONLY a valid JSON object (no markdown prose outside JSON) describing the 5-year annual historical average price per sq.ft. trend from 2021 through 2026 in ${currency}.
Set "propertyProjectedRate" equal to "localityMarketRate" for each year.
Required JSON structure:
{
  "cagr5YrPct": number,
  "totalAppreciationPct": number,
  "marketSummary": "1-2 concise factual sentences citing real neighborhood drivers and historical price movement.",
  "history": [
    { "period": "2021", "localityMarketRate": number, "propertyProjectedRate": number, "yoyChangePct": number },
    { "period": "2022", "localityMarketRate": number, "propertyProjectedRate": number, "yoyChangePct": number },
    { "period": "2023", "localityMarketRate": number, "propertyProjectedRate": number, "yoyChangePct": number },
    { "period": "2024", "localityMarketRate": number, "propertyProjectedRate": number, "yoyChangePct": number },
    { "period": "2025", "localityMarketRate": number, "propertyProjectedRate": number, "yoyChangePct": number },
    { "period": "2026", "localityMarketRate": number, "propertyProjectedRate": number, "yoyChangePct": number }
  ]
}`;

      let createdPromise: Promise<MarketAppreciationPayload> | null = null;
      createdPromise = (async (): Promise<MarketAppreciationPayload> => {
        try {
          const response = await generateContentWithRetry(
            {
              model: PRIMARY_GEMINI_MODEL,
              contents: prompt,
              config: {
                tools: [{ googleSearch: {} }],
                thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
              },
            },
            { allowNoToolFallback: true }
          );

          const rawText = response.text?.trim();
          if (!rawText) {
            throw Object.assign(
              new Error('Market intelligence search returned an empty response.'),
              { statusCode: 502 }
            );
          }

          const parsed = extractJsonObjectFromText(rawText);
          const rawHistory = Array.isArray(parsed.history) ? parsed.history : [];
          const history: MarketAppreciationPoint[] = rawHistory
            .map((item) => {
              const row = item as Record<string, unknown>;
              const localityMarketRate = Math.round(Number(row.localityMarketRate) || 0);
              const propertyProjectedRate = Math.round(
                Number(row.propertyProjectedRate) || localityMarketRate
              );
              return {
                period: String(row.period || ''),
                localityMarketRate,
                propertyProjectedRate,
                yoyChangePct: Number((Number(row.yoyChangePct) || 0).toFixed(1)),
              };
            })
            .filter(
              (p) => p.period && (p.localityMarketRate > 0 || p.propertyProjectedRate > 0)
            );

          if (history.length < 2) {
            throw Object.assign(
              new Error('Insufficient historical market points returned for this locality.'),
              { statusCode: 502 }
            );
          }

          const firstVal = history[0].localityMarketRate;
          const lastVal = history[history.length - 1].localityMarketRate;
          const computedTotalPct =
            firstVal > 0 ? Number((((lastVal - firstVal) / firstVal) * 100).toFixed(1)) : 0;
          const yearsSpan = Math.max(1, history.length - 1);
          const computedCagr =
            firstVal > 0 && lastVal > 0
              ? Number(((Math.pow(lastVal / firstVal, 1 / yearsSpan) - 1) * 100).toFixed(1))
              : 0;

          const chunks =
            response.candidates?.[0]?.groundingMetadata?.groundingChunks || [];
          const seenUris = new Set<string>();
          const sources: MarketAppreciationSource[] = [];
          for (const chunk of chunks) {
            const web = (chunk as { web?: { uri?: string; title?: string } }).web;
            if (web?.uri && !seenUris.has(web.uri)) {
              seenUris.add(web.uri);
              sources.push({
                title: web.title || 'Market Report',
                uri: web.uri,
              });
              if (sources.length >= 4) break;
            }
          }

          const payload: MarketAppreciationPayload = {
            locality: cleanLocality || cleanCity,
            city: cleanCity,
            currency: String(currency || 'INR'),
            cagr5YrPct: Number.isFinite(Number(parsed.cagr5YrPct))
              ? Number(Number(parsed.cagr5YrPct).toFixed(1))
              : computedCagr,
            totalAppreciationPct: Number.isFinite(Number(parsed.totalAppreciationPct))
              ? Number(Number(parsed.totalAppreciationPct).toFixed(1))
              : computedTotalPct,
            marketSummary: String(parsed.marketSummary || '').trim(),
            history,
            sources,
          };

          marketAppreciationCache.set(localityCacheKey, {
            expiresAt: Date.now() + 6 * 60 * 60 * 1000,
            payload,
          });

          return payload;
        } finally {
          if (
            createdPromise &&
            marketAppreciationInFlight.get(localityCacheKey) === createdPromise
          ) {
            marketAppreciationInFlight.delete(localityCacheKey);
          }
        }
      })();

      lookupPromise = createdPromise;
      marketAppreciationInFlight.set(localityCacheKey, lookupPromise);
    }

    const basePayload = await lookupPromise;
    return res.json({ data: applyAnchorRateToPayload(basePayload, anchorRate) });
  } catch (error) {
    const customStatus = (error as { statusCode?: number })?.statusCode;
    if (customStatus === 502) {
      return res.json({
        data: null,
        unavailable: true,
        code: 502,
        error:
          error instanceof Error
            ? error.message
            : 'Unable to retrieve historical market appreciation data.',
      });
    }
    const formatted = formatGeminiError(
      error,
      'Unable to retrieve historical market appreciation data.'
    );
    if (formatted.status === 429 || formatted.status === 503) {
      if (formatted.status === 429) {
        geminiQuotaCooldownUntil = Math.max(
          geminiQuotaCooldownUntil,
          Date.now() + 90_000
        );
      }
      console.warn(`[/api/market-appreciation] status ${formatted.status}: ${formatted.message}`);
      return res.json({
        data: null,
        unavailable: true,
        code: formatted.status,
        error: formatted.message,
      });
    }
    console.error('Error in /api/market-appreciation:', error);
    return res.status(formatted.status).json({ error: formatted.message });
  }
});

type ExternalReraMatchStatus =
  | 'matched'
  | 'partial_match'
  | 'not_found'
  | 'inconclusive';

interface ExternalReraVerificationPayload {
  reraId: string;
  externalStatus: ExternalReraMatchStatus;
  matchedProjectName: string;
  matchedPromoter: string;
  matchedAuthority: string;
  registrationValidity: string;
  summary: string;
  sources: MarketAppreciationSource[];
  checkedAtIso: string;
}

const reraVerificationCache = new Map<
  string,
  { expiresAt: number; payload: ExternalReraVerificationPayload }
>();

app.post('/api/verify-rera', async (req, res) => {
  try {
    if (!process.env.GEMINI_API_KEY) {
      return res
        .status(500)
        .json({ error: 'Gemini API key is not configured in server secrets.' });
    }

    const {
      reraId = '',
      title = '',
      developer = '',
      city = '',
      authorityHint = '',
    } = req.body as {
      reraId?: string;
      title?: string;
      developer?: string;
      city?: string;
      authorityHint?: string;
    };

    const cleanReraId = String(reraId || '').trim().slice(0, 80);
    if (!cleanReraId) {
      return res
        .status(400)
        .json({ error: 'A RERA registration number is required for verification.' });
    }

    const cleanTitle = String(title || '').trim().slice(0, 140);
    const cleanDeveloper = String(developer || '').trim().slice(0, 140);
    const cleanCity = String(city || '').trim().slice(0, 100);
    const cleanAuthority = String(authorityHint || '').trim().slice(0, 100);

    const cacheKey = [
      cleanReraId.toUpperCase(),
      cleanTitle.toLowerCase(),
      cleanCity.toLowerCase(),
    ].join('__');

    const cached = reraVerificationCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return res.json({ data: cached.payload });
    }

    const contextHints = [
      cleanTitle ? `Project Name: "${cleanTitle}"` : '',
      cleanDeveloper ? `Developer / Promoter: "${cleanDeveloper}"` : '',
      cleanCity ? `City: "${cleanCity}"` : '',
      cleanAuthority ? `Expected Authority: ${cleanAuthority}` : '',
    ]
      .filter(Boolean)
      .join(' | ');

    const prompt = `Search official Indian state RERA portals (e.g., rera.karnataka.gov.in, rerait.telangana.gov.in, maharerait.mahaonline.gov.in, rera.ap.gov.in, tnrera.in, up-rera.in, gujrera.gujarat.gov.in, haryanarera.gov.in) and public real-estate regulatory filings for the RERA registration number "${cleanReraId}".
${contextHints ? `Listing Context: ${contextHints}` : ''}

Determine whether this RERA registration number exists in public/official records and whether it matches the supplied project/promoter.
Return ONLY a valid JSON object (no markdown outside JSON) with this exact shape:
{
  "externalStatus": "matched" | "partial_match" | "not_found" | "inconclusive",
  "matchedProjectName": "Official project name found on RERA/public records, or empty string if none",
  "matchedPromoter": "Official developer/promoter name found, or empty string if none",
  "matchedAuthority": "State RERA authority name (e.g., KRERA, TGRERA, MahaRERA, TNRERA) or empty string",
  "registrationValidity": "Registration status or validity dates if found (e.g., Valid till 2028-12-31, Registered, Lapsed), or empty string",
  "summary": "1-2 concise factual sentences explaining what public/official records show for this RERA number."
}

Guidance:
- Use "matched" only if public search results explicitly corroborate this RERA registration number with matching authority/project details.
- Use "partial_match" if the RERA number format/prefix or project name appears in records but full details differ or cannot be fully confirmed.
- Use "not_found" if public records show no trace of this RERA registration number or confirm it as invalid/non-existent.
- Use "inconclusive" if official portal indexes are not publicly crawlable or search snippets are ambiguous. Never invent project names or dates.`;

    const response = await generateContentWithRetry({
      model: PRIMARY_GEMINI_MODEL,
      contents: prompt,
      config: {
        tools: [{ googleSearch: {} }],
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
      },
    });

    const rawText = response.text?.trim();
    if (!rawText) {
      return res
        .status(502)
        .json({ error: 'External RERA search returned an empty response.' });
    }

    const parsed = extractJsonObjectFromText(rawText);
    const allowedStatuses: ExternalReraMatchStatus[] = [
      'matched',
      'partial_match',
      'not_found',
      'inconclusive',
    ];
    const rawStatus = String(parsed.externalStatus || 'inconclusive').trim();
    const externalStatus: ExternalReraMatchStatus = allowedStatuses.includes(
      rawStatus as ExternalReraMatchStatus
    )
      ? (rawStatus as ExternalReraMatchStatus)
      : 'inconclusive';

    const chunks =
      response.candidates?.[0]?.groundingMetadata?.groundingChunks || [];
    const seenUris = new Set<string>();
    const sources: MarketAppreciationSource[] = [];
    for (const chunk of chunks) {
      const web = (chunk as { web?: { uri?: string; title?: string } }).web;
      if (web?.uri && !seenUris.has(web.uri)) {
        seenUris.add(web.uri);
        sources.push({
          title: web.title || 'RERA Public Record',
          uri: web.uri,
        });
        if (sources.length >= 5) break;
      }
    }

    const payload: ExternalReraVerificationPayload = {
      reraId: cleanReraId,
      externalStatus,
      matchedProjectName: String(parsed.matchedProjectName || '').trim(),
      matchedPromoter: String(parsed.matchedPromoter || '').trim(),
      matchedAuthority: String(parsed.matchedAuthority || '').trim(),
      registrationValidity: String(parsed.registrationValidity || '').trim(),
      summary:
        String(parsed.summary || '').trim() ||
        'Verification check completed against public search records.',
      sources,
      checkedAtIso: new Date().toISOString(),
    };

    reraVerificationCache.set(cacheKey, {
      expiresAt: Date.now() + 30 * 60 * 1000,
      payload,
    });

    return res.json({ data: payload });
  } catch (error) {
    const formatted = formatGeminiError(
      error,
      'Unable to complete external RERA verification.'
    );
    if (formatted.status >= 500 && formatted.status !== 503) {
      console.error('Error in /api/verify-rera:', error);
    } else {
      console.warn(`[/api/verify-rera] status ${formatted.status}: ${formatted.message}`);
    }
    return res.status(formatted.status).json({ error: formatted.message });
  }
});

const ALLOWED_RERA_HOST_SUFFIXES = [
  '.gov.in',
  '.nic.in',
  'maharerait.mahaonline.gov.in',
  'mahaonline.gov.in',
  'tnrera.in',
  'up-rera.in',
  'gujrera.gujarat.gov.in',
  'haryanarera.gov.in',
  'rera.karnataka.gov.in',
  'rerait.telangana.gov.in',
  'rera.ap.gov.in',
  'rera.rajasthan.gov.in',
  'rera.kerala.gov.in',
  'rera.delhi.gov.in',
];

function isAllowedReraHostname(hostname: string): boolean {
  const host = hostname.trim().toLowerCase().replace(/\.$/, '');
  if (!host || net.isIP(host) !== 0) return false;
  return ALLOWED_RERA_HOST_SUFFIXES.some((suffix) => {
    const bare = suffix.replace(/^\./, '');
    return host === bare || host.endsWith(suffix);
  });
}

function isPrivateOrReservedIpv4(ip: string): boolean {
  const parts = ip.split('.').map((n) => Number(n));
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b] = parts;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 0) return true;
  if (a === 192 && b === 168) return true;
  if (a >= 224) return true;
  return false;
}

function isPrivateOrReservedIp(ipRaw: string): boolean {
  const ip = ipRaw.trim().toLowerCase();
  if (net.isIPv4(ip)) {
    return isPrivateOrReservedIpv4(ip);
  }
  if (net.isIPv6(ip)) {
    if (ip === '::' || ip === '::1') return true;
    if (ip.startsWith('::ffff:')) {
      return isPrivateOrReservedIpv4(ip.slice(7));
    }
    if (ip.startsWith('fe80:') || ip.startsWith('fc') || ip.startsWith('fd')) {
      return true;
    }
    return false;
  }
  return true;
}

async function assertSafeReraUrl(rawUrl: string): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(String(rawUrl || '').trim());
  } catch {
    throw new Error('Invalid RERA portal URL.');
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('Only HTTP/HTTPS RERA portal URLs are supported.');
  }
  if (parsed.username || parsed.password) {
    throw new Error('Credentials are not allowed in RERA portal URLs.');
  }
  if (parsed.port && parsed.port !== '80' && parsed.port !== '443') {
    throw new Error('Unsupported port in RERA portal URL.');
  }
  if (!isAllowedReraHostname(parsed.hostname)) {
    throw new Error(
      `Host "${parsed.hostname}" is not an allowlisted official Indian RERA domain.`
    );
  }

  const records = await dns.lookup(parsed.hostname, { all: true });
  if (!records || records.length === 0) {
    throw new Error('Unable to resolve RERA portal domain.');
  }
  for (const record of records) {
    if (isPrivateOrReservedIp(record.address)) {
      throw new Error('Blocked private or loopback RERA resolution target.');
    }
  }
  return parsed;
}

async function fetchSafeReraResponse(
  rawUrl: string,
  acceptHeader: string
): Promise<{ response: Response; finalUrl: URL }> {
  let currentUrl = await assertSafeReraUrl(rawUrl);

  for (let hop = 0; hop <= 3; hop++) {
    const response = await fetch(currentUrl.toString(), {
      method: 'GET',
      redirect: 'manual',
      signal: AbortSignal.timeout(12000),
      headers: {
        'User-Agent':
          'Mozilla/5.0 (compatible; SirinavaReraVerifier/1.0)',
        Accept: acceptHeader,
      },
    });

    if (
      response.status >= 300 &&
      response.status < 400 &&
      response.headers.get('location')
    ) {
      const nextTarget = new URL(
        response.headers.get('location')!,
        currentUrl
      ).toString();
      currentUrl = await assertSafeReraUrl(nextTarget);
      continue;
    }

    return { response, finalUrl: currentUrl };
  }

  throw new Error('Too many redirects from official RERA portal.');
}

async function readResponseBufferWithLimit(
  response: Response,
  maxBytes: number
): Promise<Buffer> {
  const lenHeader = Number(response.headers.get('content-length') || 0);
  if (lenHeader > maxBytes) {
    throw new Error('RERA document exceeds maximum allowed download size.');
  }
  const reader = response.body?.getReader();
  if (!reader) {
    const arr = await response.arrayBuffer();
    if (arr.byteLength > maxBytes) {
      throw new Error('RERA document exceeds maximum allowed download size.');
    }
    return Buffer.from(arr);
  }
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel();
        throw new Error('RERA document exceeds maximum allowed download size.');
      }
      chunks.push(value);
    }
  }
  return Buffer.concat(chunks.map((c) => Buffer.from(c)));
}

function stripHtmlToText(htmlFragment: string): string {
  return decodeHtmlEntities(
    htmlFragment
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
  );
}

type ReraDocCategory =
  | 'Registration Certificate'
  | 'Sanctioned Plans & Layout'
  | 'Land Title & NOCs'
  | 'Engineer / Architect / CA Certificates'
  | 'Quarterly Progress Reports'
  | 'Official Portal Record';

interface ReraPortalDocumentItem {
  id: string;
  title: string;
  category: ReraDocCategory;
  docType: 'pdf' | 'image' | 'portal_page';
  url: string;
  canProxyInline: boolean;
  sourceLabel: string;
  notes?: string;
}

function classifyReraDocument(
  title: string,
  url: string
): { category: ReraDocCategory; docType: 'pdf' | 'image' | 'portal_page' } {
  const combined = `${title} ${url}`.toLowerCase();
  const docType: 'pdf' | 'image' | 'portal_page' =
    /\.pdf(\?|$)/i.test(url) || combined.includes('downloadpdf') || combined.includes('viewcertificate')
      ? 'pdf'
      : /\.(png|jpe?g|webp|gif)(\?|$)/i.test(url)
        ? 'image'
        : 'portal_page';

  if (
    combined.includes('certificate') ||
    combined.includes('form c') ||
    combined.includes('registration')
  ) {
    return { category: 'Registration Certificate', docType };
  }
  if (
    combined.includes('plan') ||
    combined.includes('layout') ||
    combined.includes('elevation') ||
    combined.includes('sanction') ||
    combined.includes('drawing')
  ) {
    return { category: 'Sanctioned Plans & Layout', docType };
  }
  if (
    combined.includes('title') ||
    combined.includes('encumbrance') ||
    combined.includes('commencement') ||
    combined.includes('noc') ||
    combined.includes('land') ||
    combined.includes('agreement') ||
    combined.includes('allotment')
  ) {
    return { category: 'Land Title & NOCs', docType };
  }
  if (
    combined.includes('form 1') ||
    combined.includes('form 2') ||
    combined.includes('form 3') ||
    combined.includes('form 4') ||
    combined.includes('form 5') ||
    combined.includes('architect') ||
    combined.includes('engineer') ||
    combined.includes('chartered') ||
    combined.includes('ca ')
  ) {
    return { category: 'Engineer / Architect / CA Certificates', docType };
  }
  if (
    combined.includes('quarter') ||
    combined.includes('qpr') ||
    combined.includes('progress')
  ) {
    return { category: 'Quarterly Progress Reports', docType };
  }
  return { category: 'Official Portal Record', docType };
}

function extractReraHtmlDetails(html: string, baseUrl: URL): {
  pageTitle: string;
  fields: { label: string; value: string }[];
  textBlocks: string[];
  documents: ReraPortalDocumentItem[];
} {
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const pageTitle = titleMatch ? stripHtmlToText(titleMatch[1]) : baseUrl.hostname;

  const fields: { label: string; value: string }[] = [];
  const seenFields = new Set<string>();
  const trRegex = /<tr[^>]*>([\s\S]*?)<\/tr>/gi;
  let trMatch: RegExpExecArray | null;
  while ((trMatch = trRegex.exec(html)) !== null && fields.length < 30) {
    const cells = [...trMatch[1].matchAll(/<(?:td|th)[^>]*>([\s\S]*?)<\/(?:td|th)>/gi)]
      .map((m) => stripHtmlToText(m[1]))
      .filter(Boolean);
    if (cells.length >= 2) {
      const label = cells[0].slice(0, 80);
      const value = cells.slice(1).join(' · ').slice(0, 220);
      if (label.length >= 2 && value.length >= 1 && label !== value) {
        const key = `${label.toLowerCase()}::${value.toLowerCase()}`;
        if (!seenFields.has(key)) {
          seenFields.add(key);
          fields.push({ label, value });
        }
      }
    }
  }

  const documents: ReraPortalDocumentItem[] = [];
  const seenUrls = new Set<string>();
  const linkRegex = /<a[^>]+href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  let linkMatch: RegExpExecArray | null;
  while ((linkMatch = linkRegex.exec(html)) !== null && documents.length < 40) {
    const rawHref = linkMatch[1]?.trim();
    if (
      !rawHref ||
      rawHref.startsWith('#') ||
      rawHref.toLowerCase().startsWith('javascript:') ||
      rawHref.toLowerCase().startsWith('mailto:')
    ) {
      continue;
    }

    let resolved: URL;
    try {
      resolved = new URL(rawHref, baseUrl);
    } catch {
      continue;
    }
    if (
      (resolved.protocol !== 'https:' && resolved.protocol !== 'http:') ||
      !isAllowedReraHostname(resolved.hostname)
    ) {
      continue;
    }

    const linkText = stripHtmlToText(linkMatch[2]).slice(0, 120);
    const hrefLower = resolved.toString().toLowerCase();
    const isLikelyDoc =
      /\.(pdf|png|jpe?g|webp)(\?|$)/i.test(hrefLower) ||
      /certificate|document|plan|layout|sanction|approval|form|noc|progress|project|detail|view|download/i.test(
        `${linkText} ${hrefLower}`
      );

    if (!isLikelyDoc) continue;

    const absUrl = resolved.toString();
    if (seenUrls.has(absUrl)) continue;
    seenUrls.add(absUrl);

    const { category, docType } = classifyReraDocument(linkText, absUrl);
    documents.push({
      id: `portal_doc_${documents.length + 1}`,
      title: linkText || `${category} (${resolved.pathname.split('/').pop() || 'Document'})`,
      category,
      docType,
      url: absUrl,
      canProxyInline: isAllowedReraHostname(resolved.hostname),
      sourceLabel: resolved.hostname,
    });
  }

  const bodyOnly = html.replace(/<header[\s\S]*?<\/header>/gi, ' ').replace(/<nav[\s\S]*?<\/nav>/gi, ' ');
  const rawParagraphs = bodyOnly
    .split(/<\/(?:p|div|li|h1|h2|h3|h4|section)>/i)
    .map((frag) => stripHtmlToText(frag))
    .filter((line) => line.length >= 24 && line.length <= 420);
  const textBlocks = Array.from(new Set(rawParagraphs)).slice(0, 20);

  return { pageTitle, fields, textBlocks, documents };
}

function getReraPortalSearchFallbackUrl(hostname: string, origin: string): string {
  const host = hostname.toLowerCase();
  if (host.includes('telangana')) return 'https://rerait.telangana.gov.in/SearchList/Search';
  if (host.includes('karnataka')) return 'https://rera.karnataka.gov.in/viewAllProjects';
  if (host.includes('maharera') || host.includes('mahaonline')) {
    return 'https://maharerait.mahaonline.gov.in/SearchList/Search';
  }
  if (host.includes('rera.ap.gov')) return 'https://rera.ap.gov.in/RERA/Views/ProjectInfo/ProjectSearch.aspx';
  if (host.includes('tnrera')) return 'https://www.tnrera.in/reg_projects_tamilnadu.php';
  if (host.includes('gujrera')) return 'https://gujrera.gujarat.gov.in/';
  if (host.includes('up-rera')) return 'https://www.up-rera.in/projects';
  if (host.includes('haryanarera')) return 'https://haryanarera.gov.in/';
  return `${origin}/`;
}

function detectBlockedReraPortalResponse(params: {
  finalUrl: URL;
  html: string;
  pageTitle: string;
  fieldsCount: number;
  docsCount: number;
}): { blocked: boolean; reason: string; fallbackPortalUrl: string } {
  const { finalUrl, html, pageTitle, fieldsCount, docsCount } = params;
  const pathLower = finalUrl.pathname.toLowerCase();
  const fallbackPortalUrl = getReraPortalSearchFallbackUrl(
    finalUrl.hostname,
    finalUrl.origin
  );

  const isErrorRedirectPath =
    pathLower.includes('/error/unauthorized') ||
    pathLower.includes('unauthorizedpage') ||
    pathLower.includes('/accessdenied') ||
    pathLower.includes('/error/') ||
    pathLower.endsWith('/login') ||
    pathLower.includes('/account/login');

  const combinedText = `${pageTitle} ${html.slice(0, 24000)}`;
  const hasAccessGateText =
    /unauthorized access|access denied|session expired|invalid request|searchcaptcha|verify you are human|enter security code|captcha/i.test(
      combinedText
    );

  if (isErrorRedirectPath || (hasAccessGateText && fieldsCount === 0 && docsCount === 0)) {
    const reason = isErrorRedirectPath || /unauthorized access|access denied/i.test(combinedText)
      ? `${finalUrl.hostname} redirected this encrypted QR link to an Unauthorized / session-gated page. Encrypted state RERA QR tokens often require an active portal session; open the state RERA Search Portal or pair the printed RERA No. to view filings.`
      : `${finalUrl.hostname} enforces an interactive CAPTCHA or session token challenge for direct automated retrieval.`;
    return { blocked: true, reason, fallbackPortalUrl };
  }

  return { blocked: false, reason: '', fallbackPortalUrl };
}

interface ReraDocumentsPayload {
  reraId: string;
  qrUrlUsed: string | null;
  portalFetchStatus: 'parsed' | 'blocked_or_captcha' | 'skipped' | 'error';
  portalFetchNote: string;
  externalStatus: ExternalReraMatchStatus;
  projectRecord: {
    projectName: string;
    promoter: string;
    authority: string;
    registrationStatus: string;
    validFrom: string;
    validTill: string;
    location: string;
    summary: string;
  };
  portalFields: { label: string; value: string }[];
  portalDocuments: ReraPortalDocumentItem[];
  sources: MarketAppreciationSource[];
  checkedAtIso: string;
  geminiNote?: string;
}

const reraDocumentsCache = new Map<
  string,
  { expiresAt: number; payload: ReraDocumentsPayload }
>();

app.post('/api/rera-documents', async (req, res) => {
  try {
    const {
      reraId = '',
      qrUrl = '',
      title = '',
      developer = '',
      city = '',
      authorityHint = '',
    } = req.body as {
      reraId?: string;
      qrUrl?: string;
      title?: string;
      developer?: string;
      city?: string;
      authorityHint?: string;
    };

    const cleanReraId = String(reraId || '').trim().slice(0, 100);
    const cleanQrUrl = String(qrUrl || '').trim().slice(0, 500);
    if (!cleanReraId && !cleanQrUrl) {
      return res.status(400).json({
        error: 'Provide a RERA registration number or official RERA QR link.',
      });
    }

    const cleanTitle = String(title || '').trim().slice(0, 140);
    const cleanDeveloper = String(developer || '').trim().slice(0, 140);
    const cleanCity = String(city || '').trim().slice(0, 100);
    const cleanAuthority = String(authorityHint || '').trim().slice(0, 100);

    const cacheKey = [
      cleanReraId.toUpperCase(),
      cleanQrUrl,
      cleanTitle.toLowerCase(),
      cleanCity.toLowerCase(),
    ].join('__');

    const cached = reraDocumentsCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return res.json({ data: cached.payload });
    }

    // 1. Attempt live server-side parse of official RERA QR URL if provided & allowlisted
    let portalFetchStatus: ReraDocumentsPayload['portalFetchStatus'] = 'skipped';
    let portalFetchNote = 'No direct official RERA QR URL was provided in the scan payload.';
    let portalFields: { label: string; value: string }[] = [];
    let portalDocuments: ReraPortalDocumentItem[] = [];
    let qrUrlUsed: string | null = null;
    let parsedPageTitle = '';

    if (cleanQrUrl) {
      try {
        const { response, finalUrl } = await fetchSafeReraResponse(
          cleanQrUrl,
          'text/html,application/pdf,image/*;q=0.9,*/*;q=0.8'
        );
        qrUrlUsed = finalUrl.toString();
        const contentType = (response.headers.get('content-type') || '').toLowerCase();

        if (!response.ok) {
          portalFetchStatus = 'blocked_or_captcha';
          portalFetchNote = `Official RERA portal responded with HTTP ${response.status}. Some state portals require interactive session tokens or CAPTCHA.`;
        } else if (contentType.includes('application/pdf')) {
          portalFetchStatus = 'parsed';
          portalFetchNote =
            'Official RERA Registration Certificate PDF resolved directly from scanned QR code.';
          portalDocuments.push({
            id: 'qr_direct_pdf',
            title: `Official RERA Certificate PDF (${cleanReraId || finalUrl.hostname})`,
            category: 'Registration Certificate',
            docType: 'pdf',
            url: finalUrl.toString(),
            canProxyInline: true,
            sourceLabel: finalUrl.hostname,
          });
        } else if (contentType.startsWith('image/')) {
          portalFetchStatus = 'parsed';
          portalFetchNote = 'Official RERA document image resolved directly from QR code.';
          portalDocuments.push({
            id: 'qr_direct_image',
            title: `Official RERA Document Image (${cleanReraId || finalUrl.hostname})`,
            category: 'Registration Certificate',
            docType: 'image',
            url: finalUrl.toString(),
            canProxyInline: true,
            sourceLabel: finalUrl.hostname,
          });
        } else {
          const buf = await readResponseBufferWithLimit(response, 2 * 1024 * 1024);
          const html = buf.toString('utf8');
          const extracted = extractReraHtmlDetails(html, finalUrl);
          parsedPageTitle = extracted.pageTitle;
          portalFields = extracted.fields;
          portalDocuments = extracted.documents;

          const gateCheck = detectBlockedReraPortalResponse({
            finalUrl,
            html,
            pageTitle: extracted.pageTitle,
            fieldsCount: portalFields.length,
            docsCount: portalDocuments.length,
          });

          if (gateCheck.blocked) {
            portalFetchStatus = 'blocked_or_captcha';
            portalFetchNote = gateCheck.reason;
            portalFields = [];
            portalDocuments = [];
            parsedPageTitle = '';
          } else {
            portalFetchStatus = 'parsed';
            portalFetchNote =
              portalDocuments.length > 0 || portalFields.length > 0
                ? `Extracted ${portalFields.length} registry fields and ${portalDocuments.length} official document links from ${finalUrl.hostname}.`
                : `Connected to ${finalUrl.hostname}; page loaded without direct public PDF attachments.`;

            portalDocuments.unshift({
              id: 'qr_portal_page',
              title: parsedPageTitle || `Official RERA Project Page (${finalUrl.hostname})`,
              category: 'Official Portal Record',
              docType: 'portal_page',
              url: finalUrl.toString(),
              canProxyInline: true,
              sourceLabel: finalUrl.hostname,
            });
          }
        }
      } catch (err) {
        portalFetchStatus = 'error';
        portalFetchNote =
          err instanceof Error
            ? err.message
            : 'Unable to fetch official RERA QR target URL.';
      }
    }

    // 2. Grounded RERA regulatory dossier & official document discovery via Gemini
    let externalStatus: ExternalReraMatchStatus =
      portalFetchStatus === 'parsed' ? 'matched' : 'inconclusive';
    let projectRecord: ReraDocumentsPayload['projectRecord'] = {
      projectName: cleanTitle || (portalFetchStatus === 'parsed' ? parsedPageTitle : '') || '',
      promoter: cleanDeveloper || '',
      authority: cleanAuthority || '',
      registrationStatus: portalFetchStatus === 'parsed' ? 'Portal Verified' : '',
      validFrom: '',
      validTill: '',
      location: cleanCity || '',
      summary: portalFetchNote,
    };
    const sources: MarketAppreciationSource[] = [];
    let geminiNote: string | undefined;

    if (
      process.env.GEMINI_API_KEY &&
      (!geminiQuotaCooldownUntil || Date.now() >= geminiQuotaCooldownUntil)
    ) {
      try {
        const searchContext = [
          cleanReraId ? `RERA ID: "${cleanReraId}"` : '',
          cleanTitle ? `Project Name: "${cleanTitle}"` : '',
          cleanDeveloper ? `Promoter: "${cleanDeveloper}"` : '',
          cleanCity ? `City: "${cleanCity}"` : '',
          cleanAuthority ? `Authority: "${cleanAuthority}"` : '',
        ]
          .filter(Boolean)
          .join(' | ');

        const prompt = `Search official Indian state RERA portals (rera.karnataka.gov.in, rerait.telangana.gov.in, maharerait.mahaonline.gov.in, rera.ap.gov.in, tnrera.in, up-rera.in, gujrera.gujarat.gov.in, haryanarera.gov.in, rera.rajasthan.gov.in, rera.kerala.gov.in) for project registration and statutory documents.
Lookup Target: ${searchContext}

Return ONLY a valid JSON object (no markdown outside JSON) with this exact structure:
{
  "externalStatus": "matched" | "partial_match" | "not_found" | "inconclusive",
  "projectName": "Official registered project name or empty string",
  "promoter": "Registered builder/promoter legal name or empty string",
  "authority": "State RERA authority name",
  "registrationStatus": "Registered / Active / Extended / Lapsed / Pending",
  "validFrom": "Start/Approval date if found, else empty string",
  "validTill": "Completion/Validity date if found, else empty string",
  "location": "District / Locality / State if found",
  "summary": "2 concise sentences summarizing RERA registration status and statutory filings available.",
  "documents": [
    {
      "title": "Document name (e.g. Form C Registration Certificate, Sanctioned Master Plan, Encumbrance Certificate, QPR Filing)",
      "category": "Registration Certificate" | "Sanctioned Plans & Layout" | "Land Title & NOCs" | "Engineer / Architect / CA Certificates" | "Quarterly Progress Reports" | "Official Portal Record",
      "url": "Direct official *.gov.in / RERA portal URL if verified in search results, else empty string",
      "notes": "Brief factual note about filing/validity"
    }
  ]
}
Never invent URLs or dates. Only include document URLs actually found on official RERA/gov domains.`;

        const response = await generateContentWithRetry({
          model: PRIMARY_GEMINI_MODEL,
          contents: prompt,
          config: {
            tools: [{ googleSearch: {} }],
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          },
        });

        const rawText = response.text?.trim();
        if (rawText) {
          const parsed = extractJsonObjectFromText(rawText);
          const allowedStatuses: ExternalReraMatchStatus[] = [
            'matched',
            'partial_match',
            'not_found',
            'inconclusive',
          ];
          const rawStatus = String(parsed.externalStatus || '').trim();
          if (allowedStatuses.includes(rawStatus as ExternalReraMatchStatus)) {
            externalStatus = rawStatus as ExternalReraMatchStatus;
          }

          projectRecord = {
            projectName:
              String(parsed.projectName || '').trim() || projectRecord.projectName,
            promoter:
              String(parsed.promoter || '').trim() || projectRecord.promoter,
            authority:
              String(parsed.authority || '').trim() || projectRecord.authority,
            registrationStatus:
              String(parsed.registrationStatus || '').trim() ||
              projectRecord.registrationStatus,
            validFrom: String(parsed.validFrom || '').trim(),
            validTill: String(parsed.validTill || '').trim(),
            location:
              String(parsed.location || '').trim() || projectRecord.location,
            summary: String(parsed.summary || '').trim() || projectRecord.summary,
          };

          const rawDocs = Array.isArray(parsed.documents) ? parsed.documents : [];
          const existingUrls = new Set(portalDocuments.map((d) => d.url));
          for (const item of rawDocs) {
            const row = item as Record<string, unknown>;
            const docUrl = String(row.url || '').trim();
            const docTitle = String(row.title || '').trim();
            if (!docTitle) continue;

            let safeOfficialUrl = '';
            let hostname = '';
            if (docUrl) {
              try {
                const u = new URL(docUrl);
                if (
                  (u.protocol === 'https:' || u.protocol === 'http:') &&
                  isAllowedReraHostname(u.hostname)
                ) {
                  safeOfficialUrl = u.toString();
                  hostname = u.hostname;
                }
              } catch {
                // Ignore invalid URLs
              }
            }

            if (safeOfficialUrl && !existingUrls.has(safeOfficialUrl)) {
              existingUrls.add(safeOfficialUrl);
              const classified = classifyReraDocument(docTitle, safeOfficialUrl);
              portalDocuments.push({
                id: `search_doc_${portalDocuments.length + 1}`,
                title: docTitle,
                category: classified.category,
                docType: classified.docType,
                url: safeOfficialUrl,
                canProxyInline: true,
                sourceLabel: hostname,
                ...(row.notes ? { notes: String(row.notes).trim() } : {}),
              });
            }
          }

          const chunks =
            response.candidates?.[0]?.groundingMetadata?.groundingChunks || [];
          const seenUris = new Set<string>();
          for (const chunk of chunks) {
            const web = (chunk as { web?: { uri?: string; title?: string } }).web;
            if (web?.uri && !seenUris.has(web.uri)) {
              seenUris.add(web.uri);
              sources.push({
                title: web.title || 'Official RERA Record',
                uri: web.uri,
              });
              try {
                const u = new URL(web.uri);
                if (
                  (u.protocol === 'https:' || u.protocol === 'http:') &&
                  isAllowedReraHostname(u.hostname) &&
                  !existingUrls.has(u.toString())
                ) {
                  existingUrls.add(u.toString());
                  const classified = classifyReraDocument(
                    web.title || 'RERA Portal Filing',
                    u.toString()
                  );
                  portalDocuments.push({
                    id: `grounding_doc_${portalDocuments.length + 1}`,
                    title: web.title || `RERA Portal Filing (${u.hostname})`,
                    category: classified.category,
                    docType: classified.docType,
                    url: u.toString(),
                    canProxyInline: true,
                    sourceLabel: u.hostname,
                  });
                }
              } catch {
                // Ignore non-URL grounding URIs
              }
              if (sources.length >= 6) break;
            }
          }
        }
      } catch (err) {
        const formatted = formatGeminiError(
          err,
          'Public RERA web lookup temporarily unavailable.'
        );
        geminiNote = formatted.message;
      }
    } else if (geminiQuotaCooldownUntil > Date.now()) {
      geminiNote =
        'Live external RERA web indexing is briefly cooling down due to API rate limits; displaying portal & local RERA filings.';
    }

    const payload: ReraDocumentsPayload = {
      reraId: cleanReraId,
      qrUrlUsed,
      portalFetchStatus,
      portalFetchNote,
      externalStatus,
      projectRecord,
      portalFields,
      portalDocuments,
      sources,
      checkedAtIso: new Date().toISOString(),
      ...(geminiNote ? { geminiNote } : {}),
    };

    reraDocumentsCache.set(cacheKey, {
      expiresAt: Date.now() + 30 * 60 * 1000,
      payload,
    });

    return res.json({ data: payload });
  } catch (error) {
    console.error('Error in /api/rera-documents:', error);
    return res.status(500).json({
      error:
        error instanceof Error
          ? error.message
          : 'Unable to load RERA documents.',
    });
  }
});

app.get('/api/rera-document-proxy', async (req, res) => {
  try {
    const rawUrl = String(req.query.url || '').trim();
    if (!rawUrl) {
      return res.status(400).json({ error: 'Missing url parameter.' });
    }

    const { response } = await fetchSafeReraResponse(
      rawUrl,
      'application/pdf,image/*;q=0.9,*/*;q=0.5'
    );

    if (!response.ok) {
      return res.status(502).json({
        error: `Official RERA server returned HTTP ${response.status}.`,
      });
    }

    const contentType = (response.headers.get('content-type') || '').toLowerCase();
    const cleanMime = contentType.split(';')[0].trim();

    if (cleanMime.includes('text/html') || cleanMime.includes('xhtml')) {
      return res.status(415).json({
        error: 'Target is an HTML portal page. Use the structured RERA reader.',
        isHtmlPage: true,
      });
    }

    const allowedBinaryMimes = [
      'application/pdf',
      'image/png',
      'image/jpeg',
      'image/jpg',
      'image/webp',
      'image/gif',
      'text/plain',
    ];
    if (!allowedBinaryMimes.includes(cleanMime)) {
      return res.status(415).json({
        error: `Unsupported RERA document content type (${cleanMime || 'unknown'}).`,
      });
    }

    const buffer = await readResponseBufferWithLimit(response, 12 * 1024 * 1024);
    res.setHeader('Content-Type', cleanMime);
    res.setHeader('Content-Disposition', 'inline');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, max-age=300');
    return res.send(buffer);
  } catch (error) {
    return res.status(400).json({
      error:
        error instanceof Error
          ? error.message
          : 'Unable to proxy official RERA document.',
    });
  }
});

app.get('/api/rera-page-inspect', async (req, res) => {
  try {
    const rawUrl = String(req.query.url || '').trim();
    if (!rawUrl) {
      return res.status(400).json({ error: 'Missing url parameter.' });
    }

    const { response, finalUrl } = await fetchSafeReraResponse(
      rawUrl,
      'text/html,application/xhtml+xml;q=0.9,*/*;q=0.8'
    );

    if (!response.ok) {
      return res.status(502).json({
        error: `Official RERA portal returned HTTP ${response.status}.`,
      });
    }

    const contentType = (response.headers.get('content-type') || '').toLowerCase();
    if (contentType.includes('application/pdf')) {
      return res.json({
        data: {
          kind: 'pdf',
          url: finalUrl.toString(),
          pageTitle: 'Official RERA PDF Document',
          fields: [],
          textBlocks: [],
          documents: [],
        },
      });
    }

    if (contentType.startsWith('image/')) {
      return res.json({
        data: {
          kind: 'image',
          url: finalUrl.toString(),
          pageTitle: 'Official RERA Document Image',
          fields: [],
          textBlocks: [],
          documents: [],
        },
      });
    }

    const buf = await readResponseBufferWithLimit(response, 2 * 1024 * 1024);
    const html = buf.toString('utf8');
    const extracted = extractReraHtmlDetails(html, finalUrl);

    const gateCheck = detectBlockedReraPortalResponse({
      finalUrl,
      html,
      pageTitle: extracted.pageTitle,
      fieldsCount: extracted.fields.length,
      docsCount: extracted.documents.length,
    });

    if (gateCheck.blocked) {
      return res.json({
        data: {
          kind: 'blocked',
          url: finalUrl.toString(),
          pageTitle: extracted.pageTitle,
          message: gateCheck.reason,
          fallbackPortalUrl: gateCheck.fallbackPortalUrl,
          fields: [],
          textBlocks: [],
          documents: [],
        },
      });
    }

    return res.json({
      data: {
        kind: 'html',
        url: finalUrl.toString(),
        ...extracted,
      },
    });
  } catch (error) {
    return res.status(400).json({
      error:
        error instanceof Error
          ? error.message
          : 'Unable to inspect official RERA portal page.',
    });
  }
});

const CARPET_AREA_CALC_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    carpetAreaSqFt: {
      type: Type.NUMBER,
      description: 'Total calculated Carpet Area including Utility and Balcony / Sit-out / Deck areas in square feet (rounded integer).',
    },
    source: {
      type: Type.STRING,
      description: 'One of: floor_plan_dimensions, brochure_stated, estimated',
    },
    notes: {
      type: Type.STRING,
      description: 'Short plain-language explanation of how the carpet area was derived from the floor plan.',
    },
    rooms: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          room: { type: Type.STRING },
          dimensions: { type: Type.STRING },
          areaSqFt: { type: Type.NUMBER },
          bounds: {
            type: Type.OBJECT,
            description: 'Normalized 0..1000 bounding box of this room inside the floor plan image (0,0 = top-left, 1000,1000 = bottom-right).',
            properties: {
              xMin: { type: Type.INTEGER },
              yMin: { type: Type.INTEGER },
              xMax: { type: Type.INTEGER },
              yMax: { type: Type.INTEGER },
            },
            required: ['xMin', 'yMin', 'xMax', 'yMax'],
          },
          doorSide: {
            type: Type.STRING,
            description: 'Wall side of this room where the door opening/swing arc sits on the drawing: "top", "right", "bottom", "left", or "none".',
          },
          windowSide: {
            type: Type.STRING,
            description: 'Wall side of this room with an exterior window or open balcony rail: "top", "right", "bottom", "left", or "none".',
          },
          isMainEntrance: {
            type: Type.BOOLEAN,
            description: 'True only for the room/foyer/living zone containing the main unit entrance door with entry arrow.',
          },
        },
        required: ['room', 'dimensions', 'areaSqFt', 'bounds', 'doorSide', 'windowSide'],
      },
    },
  },
  required: ['carpetAreaSqFt', 'source', 'notes', 'rooms'],
};

async function resolveFloorPlanImagePart(rawUrl: string): Promise<GeminiPart | null> {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) return null;

  const dataMatch = trimmed.match(/^data:(image\/[a-zA-Z0-9+.-]+);base64,(.+)$/);
  if (dataMatch) {
    return {
      inlineData: {
        mimeType: GEMINI_INLINE_MIME_TYPES.has(dataMatch[1].toLowerCase())
          ? dataMatch[1].toLowerCase()
          : 'image/jpeg',
        data: dataMatch[2],
      },
    };
  }

  // Safely resolve local static sample/public image assets if referenced
  if (trimmed.startsWith('/src/assets/') || trimmed.startsWith('/assets/')) {
    const allowedRoots = [
      path.resolve(__dirname, 'src', 'assets'),
      path.resolve(__dirname, 'public', 'assets'),
    ];
    const rel = trimmed.startsWith('/src/assets/')
      ? path.resolve(__dirname, trimmed.slice(1))
      : path.resolve(__dirname, 'public', trimmed.slice(1));

    const isAllowed = allowedRoots.some(
      (root) => rel.startsWith(`${root}${path.sep}`) || rel === root
    );
    if (!isAllowed) return null;

    try {
      const fileBuf = await fs.readFile(rel);
      const lower = rel.toLowerCase();
      const mimeType = lower.endsWith('.png')
        ? 'image/png'
        : lower.endsWith('.webp')
          ? 'image/webp'
          : 'image/jpeg';
      return {
        inlineData: {
          mimeType,
          data: fileBuf.toString('base64'),
        },
      };
    } catch {
      return null;
    }
  }

  // Safely fetch public HTTPS floor plan images (reject localhost / private IPs)
  if (/^https:\/\//i.test(trimmed)) {
    try {
      const parsedUrl = new URL(trimmed);
      const host = parsedUrl.hostname.toLowerCase();
      if (
        !host ||
        host === 'localhost' ||
        host === '127.0.0.1' ||
        host === '::1' ||
        host.endsWith('.local') ||
        host.endsWith('.internal') ||
        /^10\./.test(host) ||
        /^192\.168\./.test(host) ||
        /^172\.(1[6-9]|2\d|3[0-1])\./.test(host) ||
        /^169\.254\./.test(host)
      ) {
        return null;
      }

      const fetchRes = await fetch(parsedUrl.toString(), {
        signal: AbortSignal.timeout(6500),
      });
      if (!fetchRes.ok) return null;
      const contentType = (fetchRes.headers.get('content-type') || '')
        .split(';')[0]
        .trim()
        .toLowerCase();
      if (!contentType.startsWith('image/')) return null;

      const arrBuf = await fetchRes.arrayBuffer();
      if (arrBuf.byteLength === 0 || arrBuf.byteLength > 5 * 1024 * 1024) {
        return null;
      }
      const mimeType = GEMINI_INLINE_MIME_TYPES.has(contentType)
        ? contentType
        : 'image/jpeg';
      return {
        inlineData: {
          mimeType,
          data: Buffer.from(arrBuf).toString('base64'),
        },
      };
    } catch {
      return null;
    }
  }

  return null;
}

app.post('/api/calculate-carpet-area', async (req, res) => {
  try {
    if (!process.env.GEMINI_API_KEY) {
      return res.status(500).json({ error: 'Gemini API key is not configured in server secrets.' });
    }

    const { imageUrls, unitLabel, bhk, superBuiltUpSqFt, propertyType } = req.body as {
      imageUrls?: string[];
      unitLabel?: string;
      bhk?: string;
      superBuiltUpSqFt?: number;
      propertyType?: string;
    };

    const candidateUrls = Array.isArray(imageUrls) ? imageUrls.slice(0, 4) : [];
    const imageParts = (
      await Promise.all(candidateUrls.map((u) => resolveFloorPlanImagePart(u)))
    ).filter((p): p is GeminiPart => Boolean(p));

    if (imageParts.length === 0) {
      return res.status(400).json({
        error: 'Attach or upload a readable floor plan image for this unit to calculate carpet area.',
      });
    }

    const sbuNum = Number(superBuiltUpSqFt) || 0;
    const promptText = `You are a licensed RERA architectural quantity surveyor and CAD spatial annotator.
Examine the attached floor plan image(s) for unit "${unitLabel || bhk || 'Residential Unit'}" (${propertyType || 'Apartment'}${sbuNum > 0 ? `, Super Built-Up Area: ${sbuNum} sq.ft.` : ''}).

Task:
1. Check if an explicit Carpet Area (inclusive of Utility and Balcony) is printed on this specific unit's plan or legend. Note: If the brochure prints a RERA Carpet Area that excludes Utility or Balcony, you MUST ADD the measured Utility and Balcony / Sit-out / Deck areas to it so carpetAreaSqFt includes internal rooms + Utility + Balcony.
2. Read every labeled internal room, balcony, sit-out, deck, utility, foyer, and bathroom and its printed dimensions on the primary floor plan image (e.g., Living & Dining, Kitchen, Master Bedroom, Bedrooms, Toilets, Foyer, Balcony, Utility, Study/Home Theater, Maid Room).
   - Convert feet/inches accurately: e.g. 12'-6" x 14'-0" = 12.5 * 14.0 = 175 sq.ft.
   - Convert meters accurately if in metric: 1 sq.m = 10.7639 sq.ft.
    - List each room (including Utility and every Balcony / Sit-out) in "rooms" with its exact printed dimensions string, rounded areaSqFt, AND its precise normalized bounding box "bounds" ({ xMin, yMin, xMax, yMax }) on a 0..1000 scale relative to the full image (where x=0,y=0 is top-left of the image and x=1000,y=1000 is bottom-right of the image). Align bounds tightly to the shared wall centerlines of each room so adjacent rooms touch cleanly edge-to-edge on the drawing (allowing realistic 2D/3D reconstruction of the exact floor plan shape).
   - Also inspect the door swing arcs and window/glazing lines on the drawing to populate "doorSide" ("top" | "right" | "bottom" | "left" | "none"), "windowSide" ("top" | "right" | "bottom" | "left" | "none"), and "isMainEntrance" (true on the room where the main entry door/arrow sits).
3. Calculate total Carpet Area (INCLUDING Utility and Balcony / Sit-out / Deck areas):
   - Sum ALL usable rooms and outdoor unit spaces: Living/Dining, Bedrooms, Kitchen, Bathrooms/Toilets, Utility/Wash/Laundry, Balconies/Sit-outs/Decks/Terrace, Study/Home Theater, Dressing, Foyer, and Passages (add ~4% for internal partition walls if dimensions are room-clear; exclude only external perimeter walls, shafts, and common building corridors/staircases).
   - Ensure the calculated carpetAreaSqFt is consistent with the unit's scale (${sbuNum > 0 ? `typically 70% to 88% of Super Built-Up ${sbuNum} sq.ft. when Utility & Balconies are included, never exceeding ${sbuNum} sq.ft. unless clearly labeled otherwise` : 'realistic residential proportions'}).
   - Set source = "floor_plan_dimensions" when derived from room dimensions, or "estimated" only if dimensions are completely illegible.`;

    const response = await generateContentWithRetry({
      model: PRIMARY_GEMINI_MODEL,
      contents: { parts: [{ text: promptText }, ...imageParts] },
      config: {
        responseMimeType: 'application/json',
        responseSchema: CARPET_AREA_CALC_SCHEMA,
      },
    });

    const rawText = response.text?.trim();
    if (!rawText) {
      return res.status(502).json({ error: 'Floor plan analyzer returned an empty response.' });
    }

    const parsed = JSON.parse(rawText) as {
      carpetAreaSqFt?: number;
      source?: string;
      notes?: string;
      rooms?: Array<{
        room?: string;
        dimensions?: string;
        areaSqFt?: number;
        bounds?: { xMin?: number; yMin?: number; xMax?: number; yMax?: number };
        doorSide?: string;
        windowSide?: string;
        isMainEntrance?: boolean;
      }>;
    };

    const normalizeSide = (v?: string): 'top' | 'right' | 'bottom' | 'left' | 'none' | undefined => {
      const lower = String(v || '').trim().toLowerCase();
      if (lower === 'top' || lower === 'right' || lower === 'bottom' || lower === 'left' || lower === 'none') {
        return lower;
      }
      return undefined;
    };

    const cleanRooms = Array.isArray(parsed.rooms)
      ? parsed.rooms
          .slice(0, 25)
          .map((r) => {
            const b = r.bounds;
            const rawXMin = Number(b?.xMin);
            const rawYMin = Number(b?.yMin);
            const rawXMax = Number(b?.xMax);
            const rawYMax = Number(b?.yMax);
            const hasValidBounds =
              Number.isFinite(rawXMin) &&
              Number.isFinite(rawYMin) &&
              Number.isFinite(rawXMax) &&
              Number.isFinite(rawYMax) &&
              rawXMax > rawXMin + 10 &&
              rawYMax > rawYMin + 10;
            const doorSide = normalizeSide(r.doorSide);
            const windowSide = normalizeSide(r.windowSide);

            return {
              room: String(r.room || 'Room').trim().slice(0, 60),
              dimensions: String(r.dimensions || '').trim().slice(0, 40),
              areaSqFt: Math.max(0, Math.round(Number(r.areaSqFt) || 0)),
              ...(hasValidBounds
                ? {
                    bounds: {
                      xMin: Math.max(0, Math.min(985, Math.round(rawXMin))),
                      yMin: Math.max(0, Math.min(985, Math.round(rawYMin))),
                      xMax: Math.max(15, Math.min(1000, Math.round(rawXMax))),
                      yMax: Math.max(15, Math.min(1000, Math.round(rawYMax))),
                    },
                  }
                : {}),
              ...(doorSide ? { doorSide } : {}),
              ...(windowSide ? { windowSide } : {}),
              ...(r.isMainEntrance ? { isMainEntrance: true } : {}),
            };
          })
          .filter((r) => r.room && r.areaSqFt > 0)
      : [];

    const roomSum = cleanRooms.reduce((acc, r) => acc + r.areaSqFt, 0);
    let totalCarpet = Math.round(Number(parsed.carpetAreaSqFt) || 0);
    if (totalCarpet <= 0 && roomSum > 0) {
      totalCarpet = Math.round(roomSum * 1.04);
    }
    // Ensure Utility & Balcony rooms listed in cleanRooms are always included in totalCarpet
    if (roomSum > 0 && totalCarpet < roomSum) {
      const cap = sbuNum > 0 && propertyType !== 'Plot' ? sbuNum : Infinity;
      totalCarpet = Math.min(cap, Math.round(roomSum));
    }
    if (sbuNum > 0 && propertyType !== 'Plot' && totalCarpet >= sbuNum && roomSum > 0 && roomSum < sbuNum) {
      totalCarpet = Math.min(Math.round(sbuNum * 0.92), Math.round(roomSum * 1.04));
    }

    if (totalCarpet <= 0) {
      return res.status(422).json({
        error: 'Could not read room dimensions from this floor plan image.',
      });
    }

    const validSource =
      parsed.source === 'brochure_stated' ||
      parsed.source === 'floor_plan_dimensions' ||
      parsed.source === 'estimated'
        ? parsed.source
        : cleanRooms.length > 0
          ? 'floor_plan_dimensions'
          : 'estimated';

    return res.json({
      data: {
        carpetAreaSqFt: totalCarpet,
        source: validSource,
        notes:
          String(parsed.notes || '').trim().slice(0, 240) ||
          (cleanRooms.length > 0
            ? `Calculated from ${cleanRooms.length} rooms on the unit floor plan.`
            : 'Calculated from floor plan analysis.'),
        rooms: cleanRooms,
      },
    });
  } catch (error) {
    const formatted = formatGeminiError(
      error,
      'Failed to calculate carpet area from floor plan.'
    );
    if (formatted.status >= 500 && formatted.status !== 503) {
      console.error('Error in /api/calculate-carpet-area:', error);
    } else {
      console.warn(`[/api/calculate-carpet-area] status ${formatted.status}: ${formatted.message}`);
    }
    return res.status(formatted.status).json({ error: formatted.message });
  }
});

const SPLIT_FLOOR_PLAN_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    isMultiUnitSheet: {
      type: Type.BOOLEAN,
      description: 'True if this image shows 2 or more individual unit floor plans or a typical floor cluster, false if it contains only 1 unit plan.',
    },
    summary: {
      type: Type.STRING,
      description: 'Short 1-sentence summary of the detected individual unit plans on this sheet.',
    },
    panels: {
      type: Type.ARRAY,
      description: 'Every individual unit floor plan detected on the image with tight normalized 0..1000 bounding boxes.',
      items: {
        type: Type.OBJECT,
        properties: {
          label: { type: Type.STRING, description: 'Specific unit/series/configuration title e.g. "Series 01 · 3 BHK East (1,890 Sq.Ft.)" or "Flat 02 · 3 BHK West".' },
          bhk: { type: Type.STRING, description: 'BHK or plot size e.g. "2 BHK", "3 BHK", "4 BHK", "300 Sq.Yds".' },
          superBuiltUpSqFt: { type: Type.NUMBER, description: 'Printed super built-up or saleable area in sq.ft., or 0 if not visible.' },
          carpetAreaSqFt: { type: Type.NUMBER, description: 'Printed carpet area in sq.ft. if visible, else 0.' },
          facing: { type: Type.STRING, description: 'Facing direction printed on plan (East, West, North, South, North-East, etc.).' },
          bathrooms: { type: Type.INTEGER, description: 'Number of toilets/bathrooms counted on plan.' },
          balconies: { type: Type.INTEGER, description: 'Number of balconies/sit-outs counted on plan.' },
          floorPlanGroup: { type: Type.STRING, description: 'Shared architectural layout family name so identical or mirrored plans across the sheet/project share the exact same group name (e.g. "Type A · 3 BHK 1890").' },
          unitSeries: { type: Type.STRING, description: 'Series/flat/tower identifier printed inside or next to this unit plan (e.g. "Unit 01, 04 · Tower A & B").' },
          yMin: { type: Type.NUMBER, description: 'Normalized top Y (0..1000) tightly enclosing ONLY this single unit plan and its room/dimension text.' },
          xMin: { type: Type.NUMBER, description: 'Normalized left X (0..1000) tightly enclosing ONLY this single unit plan.' },
          yMax: { type: Type.NUMBER, description: 'Normalized bottom Y (0..1000) tightly enclosing ONLY this single unit plan.' },
          xMax: { type: Type.NUMBER, description: 'Normalized right X (0..1000) tightly enclosing ONLY this single unit plan.' },
        },
        required: ['label', 'bhk', 'facing', 'yMin', 'xMin', 'yMax', 'xMax'],
      },
    },
  },
  required: ['isMultiUnitSheet', 'summary', 'panels'],
};

app.post('/api/split-floor-plan-sheet', async (req, res) => {
  try {
    if (!process.env.GEMINI_API_KEY) {
      return res.status(500).json({ error: 'Gemini API key is not configured in server secrets.' });
    }

    const { imageUrl, propertyType, existingConfigs } = req.body as {
      imageUrl?: string;
      propertyType?: string;
      existingConfigs?: Array<{
        id?: string;
        label?: string;
        bhk?: string;
        superBuiltUpSqFt?: number;
        facing?: string;
      }>;
    };

    const imagePart = imageUrl ? await resolveFloorPlanImagePart(imageUrl) : null;
    if (!imagePart) {
      return res.status(400).json({
        error: 'Provide a readable floor plan image or data URL to detect individual unit plans.',
      });
    }

    const hintConfigs = Array.isArray(existingConfigs)
      ? existingConfigs
          .slice(0, 20)
          .map(
            (c) =>
              `- ${c.label || c.bhk || 'Unit'}: ${c.bhk || ''} · ${c.superBuiltUpSqFt || 0} sq.ft. · ${c.facing || ''}`
          )
          .join('\n')
      : '';

    const promptText = `You are a senior architectural CAD draftsman and real-estate analyst.
Examine the uploaded ${propertyType || 'Residential'} floor plan sheet image.

Task:
1. Determine whether this sheet contains MULTIPLE individual unit floor plans (for example: a typical floor plate showing 2, 4, 6, or 8 apartments around a lobby/corridor, or a brochure page showing two unit plans side-by-side) OR only 1 unit plan.
2. For EVERY individual unit floor plan visible on the sheet, extract:
   - Exact tight normalized bounding rectangle (yMin, xMin, yMax, xMax in 0..1000 coordinates) that cleanly frames ONLY that individual unit's floor plan including its room names, internal dimensions, balconies, and its unit label/facing tag — WITHOUT clipping its exterior walls and WITHOUT overlapping neighboring units.
   - If two units on the sheet have identical or mirrored floor plans (same BHK and roughly same layout/sq.ft.), give them the EXACT SAME "floorPlanGroup" string (e.g. "Type A · 3 BHK 1890").
   - Extract unitSeries (e.g. "Flat 01", "Series 02 & 05", "Tower A/B West Wing"), bhk, superBuiltUpSqFt, carpetAreaSqFt, facing, bathrooms, balconies.
${hintConfigs ? `\nKnown unit configurations in this project (match labels/areas cleanly when they match visual units on the sheet):\n${hintConfigs}` : ''}`;

    const response = await generateContentWithRetry({
      model: PRIMARY_GEMINI_MODEL,
      contents: { parts: [{ text: promptText }, imagePart] },
      config: {
        responseMimeType: 'application/json',
        responseSchema: SPLIT_FLOOR_PLAN_SCHEMA,
      },
    });

    const rawText = response.text?.trim();
    if (!rawText) {
      return res.status(502).json({ error: 'Floor plan splitter returned an empty response.' });
    }

    const parsed = JSON.parse(rawText) as {
      isMultiUnitSheet?: boolean;
      summary?: string;
      panels?: Array<Record<string, unknown>>;
    };

    const rawPanels = Array.isArray(parsed.panels) ? parsed.panels : [];
    const cleanPanels = rawPanels
      .slice(0, 16)
      .map((p, idx) => {
        const yMin = Math.max(0, Math.min(990, Number(p.yMin) || 0));
        const xMin = Math.max(0, Math.min(990, Number(p.xMin) || 0));
        const yMax = Math.max(yMin + 50, Math.min(1000, Number(p.yMax) || 1000));
        const xMax = Math.max(xMin + 50, Math.min(1000, Number(p.xMax) || 1000));
        return {
          label: String(p.label || `Unit Plan ${idx + 1}`).trim().slice(0, 80),
          bhk: String(p.bhk || '3 BHK').trim().slice(0, 30),
          superBuiltUpSqFt: Math.max(0, Math.round(Number(p.superBuiltUpSqFt) || 0)),
          carpetAreaSqFt: Math.max(0, Math.round(Number(p.carpetAreaSqFt) || 0)),
          facing: String(p.facing || 'East').trim().slice(0, 40),
          bathrooms: Math.max(0, Math.round(Number(p.bathrooms) || 0)),
          balconies: Math.max(0, Math.round(Number(p.balconies) || 0)),
          floorPlanGroup: String(p.floorPlanGroup || '').trim().slice(0, 80),
          unitSeries: String(p.unitSeries || '').trim().slice(0, 80),
          yMin,
          xMin,
          yMax,
          xMax,
        };
      })
      .filter((p) => p.xMax - p.xMin >= 80 && p.yMax - p.yMin >= 80);

    return res.json({
      data: {
        isMultiUnitSheet: Boolean(parsed.isMultiUnitSheet) || cleanPanels.length > 1,
        summary:
          String(parsed.summary || '').trim().slice(0, 220) ||
          `Detected ${cleanPanels.length} individual unit floor plan${cleanPanels.length === 1 ? '' : 's'}.`,
        panels: cleanPanels,
      },
    });
  } catch (error) {
    const formatted = formatGeminiError(error, 'Failed to split multi-unit floor plan sheet.');
    if (formatted.status >= 500 && formatted.status !== 503) {
      console.error('Error in /api/split-floor-plan-sheet:', error);
    } else {
      console.warn(`[/api/split-floor-plan-sheet] status ${formatted.status}: ${formatted.message}`);
    }
    return res.status(formatted.status).json({ error: formatted.message });
  }
});

const DETECT_MASTER_LAYOUT_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    summary: {
      type: Type.STRING,
      description: 'Short 1-sentence summary of the towers/blocks and unit footprints detected on the Master Site Plan.',
    },
    towers: {
      type: Type.ARRAY,
      description: 'Every tower, block, cluster, or wing visible on the Master Site Plan with its unit footprints.',
      items: {
        type: Type.OBJECT,
        properties: {
          towerName: {
            type: Type.STRING,
            description: 'Tower or block name printed on the site plan (e.g. "Astrid (A)", "Block A", "Tower 1"), aligned with known tower names if provided.',
          },
          xMin: { type: Type.NUMBER, description: 'Normalized left X (0..1000) enclosing this tower building footprint.' },
          yMin: { type: Type.NUMBER, description: 'Normalized top Y (0..1000) enclosing this tower building footprint.' },
          xMax: { type: Type.NUMBER, description: 'Normalized right X (0..1000) enclosing this tower building footprint.' },
          yMax: { type: Type.NUMBER, description: 'Normalized bottom Y (0..1000) enclosing this tower building footprint.' },
          units: {
            type: Type.ARRAY,
            description: 'Individual unit/flat/villa/plot footprints printed inside this tower or block.',
            items: {
              type: Type.OBJECT,
              properties: {
                unitSeriesNumber: {
                  type: Type.STRING,
                  description: 'Unit number, series number, or plot number printed inside this footprint (e.g. "1", "2", "3", "4", "01", "P-12").',
                },
                areaSqFt: {
                  type: Type.NUMBER,
                  description: 'Area in sq.ft. printed inside or next to this unit footprint (e.g. 4575, 2040, 1730, 1380), or 0 if not printed.',
                },
                bhk: {
                  type: Type.STRING,
                  description: 'Matched BHK or typology e.g. "2 BHK", "3 BHK", "4 BHK" if identifiable from area/configs, else "".',
                },
                facing: {
                  type: Type.STRING,
                  description: 'Facing direction using the site plan compass rose if clear (e.g. "East", "West", "North", "South"), else "".',
                },
                configLabel: {
                  type: Type.STRING,
                  description: 'Closest matching configuration label from the known project configurations list if applicable.',
                },
                xMin: { type: Type.NUMBER, description: 'Normalized left X (0..1000) framing ONLY this individual unit footprint.' },
                yMin: { type: Type.NUMBER, description: 'Normalized top Y (0..1000) framing ONLY this individual unit footprint.' },
                xMax: { type: Type.NUMBER, description: 'Normalized right X (0..1000) framing ONLY this individual unit footprint.' },
                yMax: { type: Type.NUMBER, description: 'Normalized bottom Y (0..1000) framing ONLY this individual unit footprint.' },
              },
              required: ['unitSeriesNumber', 'xMin', 'yMin', 'xMax', 'yMax'],
            },
          },
        },
        required: ['towerName', 'xMin', 'yMin', 'xMax', 'yMax', 'units'],
      },
    },
  },
  required: ['summary', 'towers'],
};

app.post('/api/detect-master-layout-units', async (req, res) => {
  try {
    if (!process.env.GEMINI_API_KEY) {
      return res.status(500).json({ error: 'Gemini API key is not configured in server secrets.' });
    }

    const { imageUrl, propertyType, towers, existingConfigs } = req.body as {
      imageUrl?: string;
      propertyType?: string;
      towers?: Array<{ name?: string; floors?: number; unitsPerFloor?: number }>;
      existingConfigs?: Array<{
        id?: string;
        label?: string;
        bhk?: string;
        superBuiltUpSqFt?: number;
        facing?: string;
        unitSeries?: string;
      }>;
    };

    const imagePart = imageUrl ? await resolveFloorPlanImagePart(imageUrl) : null;
    if (!imagePart) {
      return res.status(400).json({
        error: 'Provide a readable Master Layout image or data URL to detect tower and unit hotspots.',
      });
    }

    const towerHints = Array.isArray(towers)
      ? towers
          .slice(0, 20)
          .map(
            (t) =>
              `- ${t.name || 'Tower'}${t.floors ? ` (${t.floors} floors` : ''}${t.unitsPerFloor ? `, ${t.unitsPerFloor} units/floor)` : t.floors ? ')' : ''}`
          )
          .join('\n')
      : '';

    const configHints = Array.isArray(existingConfigs)
      ? existingConfigs
          .slice(0, 25)
          .map(
            (c) =>
              `- ${c.label || c.bhk || 'Config'}: ${c.bhk || ''} · ${c.superBuiltUpSqFt || 0} sq.ft. · ${c.facing || ''}${c.unitSeries ? ` · Series: ${c.unitSeries}` : ''}`
          )
          .join('\n')
      : '';

    const promptText = `You are a precision architectural site-plan digitizer for a luxury ${propertyType || 'Residential'} development.
Examine the Master Site Layout image carefully.

Task:
1. Locate EVERY residential tower, block, wing, villa, or cluster building footprint shown on the Master Site Plan (do NOT treat clubhouse, swimming pool, parks, roads, or transformer yards as residential towers).
2. For EACH tower/block:
   - Provide its exact name (aligning cleanly to Known Project Towers when present, e.g. "Astrid (A)", "Block A", "Emerald (E)", etc.).
   - Provide tight normalized bounding coordinates (xMin, yMin, xMax, yMax in 0..1000 integers where 0,0 is top-left and 1000,1000 is bottom-right) enclosing the building footprint of that tower.
   - Inside that tower footprint, locate EVERY individual unit/flat/series footprint shown (for example numbered "1", "2", "3", "4", "5", "6", "7", "8" with printed areas like "4575 Sft.", "2040 Sft.", "1730 Sft.", "1380 Sft.", "2355 Sft.", "3000 Sft.", etc.).
   - For each individual unit footprint, extract:
     * unitSeriesNumber (exact printed number/code such as "1", "2", "3", ..., "8")
     * areaSqFt (numeric printed sq.ft. inside or beside that unit, or 0 if unreadable)
     * bhk and configLabel (match against Known Unit Configurations when area/facing matches)
     * facing (from the compass rose on the layout if clear, e.g. East/West/North/South)
     * Tight normalized 0..1000 bounding box (xMin, yMin, xMax, yMax) tightly framing ONLY that single unit's footprint within the tower so clicking inside that rectangle selects that exact unit!
3. Double-check left-to-right and top-to-bottom spatial accuracy so every bounding box sits squarely over its unit footprint on the image.
${towerHints ? `\nKnown Project Towers:\n${towerHints}` : ''}
${configHints ? `\nKnown Unit Configurations:\n${configHints}` : ''}`;

    const response = await generateContentWithRetry({
      model: PRIMARY_GEMINI_MODEL,
      contents: { parts: [{ text: promptText }, imagePart] },
      config: {
        responseMimeType: 'application/json',
        responseSchema: DETECT_MASTER_LAYOUT_SCHEMA,
      },
    });

    const rawText = response.text?.trim();
    if (!rawText) {
      return res.status(502).json({ error: 'Master layout detector returned an empty response.' });
    }

    const parsed = JSON.parse(rawText) as {
      summary?: string;
      towers?: Array<Record<string, unknown>>;
    };

    const clampBox = (obj: Record<string, unknown>, minSpan = 12) => {
      const xMin = Math.max(0, Math.min(990, Math.round(Number(obj.xMin) || 0)));
      const yMin = Math.max(0, Math.min(990, Math.round(Number(obj.yMin) || 0)));
      const xMax = Math.max(xMin + minSpan, Math.min(1000, Math.round(Number(obj.xMax) || xMin + minSpan)));
      const yMax = Math.max(yMin + minSpan, Math.min(1000, Math.round(Number(obj.yMax) || yMin + minSpan)));
      return { xMin, yMin, xMax, yMax };
    };

    const rawTowers = Array.isArray(parsed.towers) ? parsed.towers : [];
    const cleanTowers = rawTowers.slice(0, 20).map((t, tIdx) => {
      const tBox = clampBox(t, 30);
      const rawUnits = Array.isArray(t.units) ? (t.units as Array<Record<string, unknown>>) : [];
      const cleanUnits = rawUnits.slice(0, 24).map((u, uIdx) => {
        const uBox = clampBox(u, 10);
        return {
          unitSeriesNumber: String(u.unitSeriesNumber || `${uIdx + 1}`).trim().slice(0, 24),
          areaSqFt: Math.max(0, Math.round(Number(u.areaSqFt) || 0)),
          bhk: String(u.bhk || '').trim().slice(0, 30),
          facing: String(u.facing || '').trim().slice(0, 30),
          configLabel: String(u.configLabel || '').trim().slice(0, 80),
          ...uBox,
        };
      });
      return {
        towerName: String(t.towerName || `Tower ${tIdx + 1}`).trim().slice(0, 80),
        ...tBox,
        units: cleanUnits,
      };
    });

    const totalUnitCount = cleanTowers.reduce((sum, t) => sum + t.units.length, 0);

    return res.json({
      data: {
        summary:
          String(parsed.summary || '').trim().slice(0, 220) ||
          `Detected ${cleanTowers.length} tower${cleanTowers.length === 1 ? '' : 's'} with ${totalUnitCount} clickable unit footprints.`,
        towers: cleanTowers,
      },
    });
  } catch (error) {
    const formatted = formatGeminiError(error, 'Failed to detect units on Master Layout.');
    if (formatted.status >= 500 && formatted.status !== 503) {
      console.error('Error in /api/detect-master-layout-units:', error);
    } else {
      console.warn(`[/api/detect-master-layout-units] status ${formatted.status}: ${formatted.message}`);
    }
    return res.status(formatted.status).json({ error: formatted.message });
  }
});

type NewsTopicKey =
  | 'all'
  | 'bangalore'
  | 'hyderabad'
  | 'rera'
  | 'infrastructure'
  | 'luxury';

interface RealEstateNewsItemPayload {
  id: string;
  title: string;
  summary: string;
  link: string;
  sourceName: string;
  sourceUrl: string;
  publishedAtIso: string;
  publishedLabel: string;
  category: string;
  imageKey: 'skyline' | 'metro' | 'villa' | 'rera';
  readTimeLabel: string;
}

const NEWS_TOPIC_QUERIES: Record<NewsTopicKey, string> = {
  all: '(Bangalore OR Hyderabad OR India) "real estate" OR housing OR RERA OR apartments',
  bangalore: 'Bangalore OR Bengaluru "real estate" apartments RERA metro Whitefield Sarjapur',
  hyderabad: 'Hyderabad "real estate" apartments Kokapet Neopolis RERA metro',
  rera: 'RERA India real estate homebuyers housing regulation',
  infrastructure: '(Bangalore OR Hyderabad) metro corridor expressway "real estate" housing',
  luxury: 'India luxury homes villas penthouses "real estate" residential market',
};

const realEstateNewsCache = new Map<
  string,
  { expiresAt: number; items: RealEstateNewsItemPayload[]; fetchedAt: string }
>();

function decodeXmlEntities(input: string): string {
  return input
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#x27;/gi, "'")
    .replace(/&nbsp;/gi, ' ')
    .replace(/&#(\d+);/g, (_m, dec) => String.fromCharCode(Number(dec) || 32));
}

function extractXmlTag(block: string, tag: string): string {
  const re = new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tag}>`, 'i');
  const match = block.match(re);
  return match ? decodeXmlEntities(match[1]).trim() : '';
}

function classifyNewsArticle(
  title: string,
  topic: NewsTopicKey
): {
  category: string;
  imageKey: 'skyline' | 'metro' | 'villa' | 'rera';
  contextLine: string;
} {
  const lower = title.toLowerCase();
  if (/\brera\b|registry|regulatory|stamp duty|policy|guideline|tax|sebi|rbi|home loan|rate/i.test(lower)) {
    return {
      category: 'RERA & Policy',
      imageKey: 'rera',
      contextLine: 'Regulatory policy update, buyer protections, and financing shifts shaping residential purchases.',
    };
  }
  if (/metro|corridor|airport|expressway|rail|flyover|infra|transit|ring road/i.test(lower)) {
    return {
      category: 'Infra & Metro',
      imageKey: 'metro',
      contextLine: 'Transit expansion and civic infrastructure corridors influencing neighborhood housing demand.',
    };
  }
  if (/villa|luxury|penthouse|ultra-luxury|mansion|gated|clubhouse|resort/i.test(lower)) {
    return {
      category: 'Luxury & Design',
      imageKey: 'villa',
      contextLine: 'Premium residential launches, low-density villa living, and high-ticket buyer sentiment.',
    };
  }
  if (/bengaluru|bangalore|whitefield|sarjapur|hebbal|yelahanka|devanahalli/i.test(lower) || topic === 'bangalore') {
    return {
      category: 'Bengaluru Market',
      imageKey: 'skyline',
      contextLine: 'Inventory absorption, new residential launches, and price momentum across Bengaluru micro-markets.',
    };
  }
  if (/hyderabad|kokapet|neopolis|gachibowli|tellapur|jubilee hills|madhapur/i.test(lower) || topic === 'hyderabad') {
    return {
      category: 'Hyderabad Market',
      imageKey: 'skyline',
      contextLine: 'High-rise supply, IT corridor appreciation, and residential demand trends across Hyderabad.',
    };
  }
  return {
    category: 'Market Watch',
    imageKey: 'skyline',
    contextLine: 'Broader residential market activity, developer launches, and price trajectories across key corridors.',
  };
}

function formatNewsDateLabel(pubDateRaw: string): { iso: string; label: string } {
  const parsedMs = Date.parse(pubDateRaw);
  if (!Number.isFinite(parsedMs)) {
    return { iso: new Date().toISOString(), label: 'Recent' };
  }
  const date = new Date(parsedMs);
  const label = date.toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
  return { iso: date.toISOString(), label };
}

app.get('/api/real-estate-news', async (req, res) => {
  try {
    const rawTopic = String(req.query.topic || 'hyderabad').toLowerCase() as NewsTopicKey;
    const topic: NewsTopicKey = rawTopic in NEWS_TOPIC_QUERIES ? rawTopic : 'hyderabad';
    const forceRefresh = req.query.refresh === '1';

    const cached = realEstateNewsCache.get(topic);
    if (!forceRefresh && cached && cached.expiresAt > Date.now()) {
      return res.json({
        topic,
        fetchedAt: cached.fetchedAt,
        items: cached.items,
      });
    }

    const query = NEWS_TOPIC_QUERIES[topic];
    const rssUrl = `https://news.google.com/rss/search?q=${encodeURIComponent(
      query
    )}&hl=en-IN&gl=IN&ceid=IN:en`;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 9000);
    let xml = '';
    try {
      const upstream = await fetch(rssUrl, {
        signal: controller.signal,
        headers: { 'User-Agent': 'SirinavaEstates/1.0' },
      });
      if (!upstream.ok) {
        throw new Error(`News feed returned HTTP ${upstream.status}`);
      }
      xml = await upstream.text();
    } finally {
      clearTimeout(timer);
    }

    const rawItems = xml.match(/<item>[\s\S]*?<\/item>/gi) || [];
    const seenTitles = new Set<string>();
    const parsedItems: RealEstateNewsItemPayload[] = [];

    for (let idx = 0; idx < rawItems.length; idx++) {
      const block = rawItems[idx];
      const rawTitle = extractXmlTag(block, 'title');
      const link = extractXmlTag(block, 'link');
      if (!rawTitle || !link || !/^https?:\/\//i.test(link)) continue;

      const sourceMatch = block.match(/<source(?:\s+url="([^"]*)")?>([\s\S]*?)<\/source>/i);
      let sourceName = sourceMatch ? decodeXmlEntities(sourceMatch[2]).trim() : '';
      const sourceUrl = sourceMatch?.[1] ? decodeXmlEntities(sourceMatch[1]).trim() : '';

      let headline = rawTitle;
      const splitIdx = rawTitle.lastIndexOf(' - ');
      if (splitIdx > 12) {
        const trailing = rawTitle.slice(splitIdx + 3).trim();
        if (!sourceName || trailing.toLowerCase() === sourceName.toLowerCase()) {
          headline = rawTitle.slice(0, splitIdx).trim();
          if (!sourceName) sourceName = trailing;
        }
      }
      if (!sourceName) sourceName = 'Real Estate Desk';

      const dedupeKey = headline.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 64);
      if (!dedupeKey || seenTitles.has(dedupeKey)) continue;
      seenTitles.add(dedupeKey);

      const rawDesc = extractXmlTag(block, 'description')
        .replace(/<[^>]+>/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();

      const pubDateRaw = extractXmlTag(block, 'pubDate');
      const { iso, label } = formatNewsDateLabel(pubDateRaw);
      const { category, imageKey, contextLine } = classifyNewsArticle(headline, topic);

      const descNormalized = rawDesc.toLowerCase().replace(/[^a-z0-9]/g, '');
      const titlePlusSource = `${headline} ${sourceName}`.toLowerCase().replace(/[^a-z0-9]/g, '');
      const hasDistinctSummary =
        rawDesc.length > 40 &&
        !titlePlusSource.includes(descNormalized) &&
        !descNormalized.startsWith(headline.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 28));

      const summary = hasDistinctSummary
        ? rawDesc.slice(0, 220)
        : `${sourceName} report: ${contextLine}`;

      const wordHint = Math.max(2, Math.min(6, Math.round(headline.split(/\s+/).length / 3) + 1));

      parsedItems.push({
        id: `news_${topic}_${idx}_${dedupeKey.slice(0, 12)}`,
        title: headline,
        summary,
        link,
        sourceName,
        sourceUrl,
        publishedAtIso: iso,
        publishedLabel: label,
        category,
        imageKey,
        readTimeLabel: `${wordHint} min read`,
      });

      if (parsedItems.length >= 24) break;
    }

    parsedItems.sort(
      (a, b) => Date.parse(b.publishedAtIso) - Date.parse(a.publishedAtIso)
    );

    const fetchedAt = new Date().toISOString();
    if (parsedItems.length > 0) {
      realEstateNewsCache.set(topic, {
        expiresAt: Date.now() + 20 * 60 * 1000,
        items: parsedItems,
        fetchedAt,
      });
    }

    return res.json({
      topic,
      fetchedAt,
      items: parsedItems,
    });
  } catch (error) {
    console.warn(
      '[/api/real-estate-news] feed error:',
      error instanceof Error ? error.message : String(error)
    );
    const rawTopic = String(req.query.topic || 'hyderabad').toLowerCase() as NewsTopicKey;
    const stale = realEstateNewsCache.get(rawTopic in NEWS_TOPIC_QUERIES ? rawTopic : 'hyderabad');
    if (stale && stale.items.length > 0) {
      return res.json({
        topic: rawTopic,
        fetchedAt: stale.fetchedAt,
        items: stale.items,
      });
    }
    return res.status(502).json({
      error: 'Unable to fetch live real estate news right now. Please try refreshing shortly.',
    });
  }
});

app.post('/api/marketing/copy', async (req, res) => {
  try {
    const { property, language = 'English', style = 'Luxury' } = req.body || {};
    if (!property || typeof property !== 'object') {
      return res.status(400).json({ error: 'Property record is required.' });
    }

    const prompt = `You are a world-class real estate copywriter and digital marketing expert for top-tier properties.
Generate comprehensive, professional marketing copy for the following real estate project:

Project Name: ${property.title || 'Project'}
Developer: ${property.developer || 'Developer'}
Location: ${property.locality || ''}, ${property.city || ''}
Property Type: ${property.propertyType || 'Apartment'}
Possession: ${property.possessionStatus || 'Ready'}
Price Range: ${property.priceDisplay || 'On Request'}
Unit Sizes: ${property.minAreaSqFt || 0} - ${property.maxAreaSqFt || 0} sq.ft.
BHK Options: ${(property.bhkOptions || []).join(', ')}
Amenities: ${(property.amenities || []).slice(0, 15).join(', ')}
Description: ${property.description || ''}

Requested Language / Region Style: ${language}
Marketing Tone & Style: ${style}

Produce JSON adhering strictly to this schema:
{
  "headline": "Compelling primary attention-grabbing marketing headline",
  "subheadline": "Persuasive secondary supporting headline",
  "projectDescription": "Detailed 2-3 paragraph professional marketing description highlighting luxury/value",
  "shortPromo": "Short 2-sentence promotional snippet",
  "instagramCaption": "Engaging Instagram post caption with hooks and emojis",
  "facebookCaption": "Informative Facebook post caption",
  "whatsappMessage": "Direct WhatsApp promotional message formatted with spacing and emojis",
  "adHeadline": "High-converting ad headline (under 40 chars)",
  "adDescription": "Persuasive ad description",
  "callToAction": "Clear Call to Action e.g. Book Site Visit Now",
  "hashtags": ["#RealEstate", "#HyderabadProperties", "#LuxuryLiving", "...5 more relevant tags"],
  "youtubeDescription": "Professional YouTube video description with property overview and CTA"
}
Return ONLY valid JSON without markdown fencing or extra commentary.`;

    const response = await generateContentWithRetry({
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
      config: {
        temperature: 0.7,
        responseMimeType: 'application/json',
      },
    });

    const text = response.text?.trim() || '{}';
    const parsed = JSON.parse(text);
    return res.json(parsed);
  } catch (error) {
    console.warn('[/api/marketing/copy] error:', error instanceof Error ? error.message : String(error));
    return res.status(500).json({
      error: 'Failed to generate AI marketing copy. Please try again.',
    });
  }
});

interface AiSearchCatalogHighlight {
  category?: string;
  name?: string;
  distance?: string;
  travelTime?: string;
}

interface AiSearchCatalogConfig {
  label?: string;
  bhk?: string;
  areaSqFt?: number;
  price?: number;
  facing?: string;
  plotSizeSqYards?: number;
}

interface AiSearchCatalogItem {
  id: string;
  title: string;
  developer?: string;
  city?: string;
  locality?: string;
  address?: string;
  propertyType?: string;
  possessionStatus?: string;
  completionDate?: string;
  minPrice?: number;
  maxPrice?: number;
  priceDisplay?: string;
  minAreaSqFt?: number;
  maxAreaSqFt?: number;
  bhkOptions?: string[];
  paymentPlans?: string[];
  amenities?: string[];
  approvedBanks?: string[];
  isGroupBuyEnabled?: boolean;
  totalUnits?: number;
  description?: string;
  highlights?: AiSearchCatalogHighlight[];
  configs?: AiSearchCatalogConfig[];
}

const AI_PROPERTY_SEARCH_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    interpretation: {
      type: Type.STRING,
      description: 'Brief 1-sentence summary of how the query matched the database.',
    },
    summaryTokens: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: '3 to 5 short chips (e.g. "3 BHK", "Under ₹1.5 Cr", "≤30m Financial District").',
    },
    city: { type: Type.STRING },
    propertyType: { type: Type.STRING },
    possessionStatus: { type: Type.STRING },
    bhk: { type: Type.ARRAY, items: { type: Type.STRING } },
    minPrice: { type: Type.NUMBER },
    maxPrice: { type: Type.NUMBER },
    paymentPlans: { type: Type.ARRAY, items: { type: Type.STRING } },
    localities: { type: Type.ARRAY, items: { type: Type.STRING } },
    facing: { type: Type.STRING },
    sellerType: { type: Type.STRING },
    sortBy: { type: Type.STRING },
    matchedProperties: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          propertyId: { type: Type.STRING },
          matchReason: {
            type: Type.STRING,
            description: 'Short (<120 chars) factual reason citing only DB price/BHK/commute/highlights.',
          },
        },
        required: ['propertyId', 'matchReason'],
      },
    },
    databaseNote: { type: Type.STRING },
  },
  required: [
    'interpretation',
    'summaryTokens',
    'city',
    'propertyType',
    'possessionStatus',
    'bhk',
    'matchedProperties',
  ],
};

const aiSearchServerCache = new Map<string, { expiresAt: number; data: Record<string, unknown> }>();

function buildCompactCatalogLine(item: AiSearchCatalogItem): string {
  const highlightsStr = (item.highlights || [])
    .slice(0, 6)
    .map((h) => `${h.category || ''}:${h.name || ''}(${h.distance || ''}${h.travelTime ? `,${h.travelTime}` : ''})`)
    .filter(Boolean)
    .join('; ');
  const configsStr = (item.configs || [])
    .slice(0, 6)
    .map((c) => `${c.bhk || c.label || ''}:${c.areaSqFt || 0}sf@${c.price || 0}${c.facing ? `(${c.facing})` : ''}`)
    .filter(Boolean)
    .join('; ');
  const amenitiesStr = (item.amenities || []).slice(0, 10).join(', ');
  const plansStr = (item.paymentPlans || []).join(',');
  return [
    item.id,
    item.title,
    item.developer || '',
    `${item.city || ''}/${item.locality || ''}`,
    item.propertyType || '',
    `${item.possessionStatus || ''}${item.completionDate ? `(${item.completionDate})` : ''}`,
    `BHK:${(item.bhkOptions || []).join(',')}`,
    `Price:${item.minPrice || 0}-${item.maxPrice || 0}${item.priceDisplay ? `(${item.priceDisplay})` : ''}`,
    `Area:${item.minAreaSqFt || 0}-${item.maxAreaSqFt || 0}`,
    plansStr ? `Plans:${plansStr}` : '',
    item.isGroupBuyEnabled ? 'GroupBuy:yes' : '',
    highlightsStr ? `Nearby:${highlightsStr}` : '',
    amenitiesStr ? `Amenities:${amenitiesStr}` : '',
    configsStr ? `Configs:${configsStr}` : '',
  ]
    .filter(Boolean)
    .join(' | ');
}

app.post('/api/ai-property-search', async (req, res) => {
  try {
    if (!process.env.GEMINI_API_KEY) {
      return res.status(500).json({
        error: 'Gemini API key is not configured on the server.',
      });
    }

    const rawQuery = typeof req.body?.query === 'string' ? req.body.query.trim() : '';
    const activeCity = typeof req.body?.activeCity === 'string' ? req.body.activeCity.trim() : 'all';
    const rawCatalog = Array.isArray(req.body?.catalog) ? req.body.catalog : [];

    if (!rawQuery) {
      return res.status(400).json({ error: 'Search query is required.' });
    }
    if (rawCatalog.length === 0) {
      return res.status(400).json({ error: 'Property database catalog is empty.' });
    }

    const sanitizedCatalog: AiSearchCatalogItem[] = rawCatalog
      .slice(0, 60)
      .filter((item: unknown): item is Record<string, unknown> =>
        Boolean(item && typeof item === 'object' && typeof (item as { id?: unknown }).id === 'string')
      )
      .map((item: Record<string, unknown>) => ({
        id: String(item.id),
        title: String(item.title || '').slice(0, 120),
        developer: String(item.developer || '').slice(0, 80),
        city: String(item.city || '').slice(0, 50),
        locality: String(item.locality || '').slice(0, 60),
        propertyType: String(item.propertyType || 'Apartment'),
        possessionStatus: String(item.possessionStatus || ''),
        completionDate: String(item.completionDate || '').slice(0, 30),
        minPrice: Number(item.minPrice) || 0,
        maxPrice: Number(item.maxPrice) || 0,
        priceDisplay: String(item.priceDisplay || ''),
        minAreaSqFt: Number(item.minAreaSqFt) || 0,
        maxAreaSqFt: Number(item.maxAreaSqFt) || 0,
        bhkOptions: Array.isArray(item.bhkOptions) ? item.bhkOptions.map(String).slice(0, 6) : [],
        paymentPlans: Array.isArray(item.paymentPlans) ? item.paymentPlans.map(String).slice(0, 8) : [],
        amenities: Array.isArray(item.amenities) ? item.amenities.map(String).slice(0, 10) : [],
        isGroupBuyEnabled: Boolean(item.isGroupBuyEnabled),
        highlights: Array.isArray(item.highlights)
          ? item.highlights.slice(0, 6).map((h: Record<string, unknown>) => ({
              category: String(h?.category || ''),
              name: String(h?.name || ''),
              distance: String(h?.distance || ''),
              travelTime: String(h?.travelTime || ''),
            }))
          : [],
        configs: Array.isArray(item.configs)
          ? item.configs.slice(0, 6).map((c: Record<string, unknown>) => ({
              label: String(c?.label || ''),
              bhk: String(c?.bhk || ''),
              areaSqFt: Number(c?.areaSqFt) || 0,
              price: Number(c?.price) || 0,
              facing: String(c?.facing || ''),
            }))
          : [],
      }));

    const cacheKey = `${rawQuery.toLowerCase()}::${activeCity.toLowerCase()}::${sanitizedCatalog
      .map((c) => `${c.id}:${c.minPrice}:${c.maxPrice}`)
      .join(',')}`;
    const cached = aiSearchServerCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return res.json({ data: cached.data });
    }

    const catalogById = new Map<string, AiSearchCatalogItem>(
      sanitizedCatalog.map((item) => [item.id, item])
    );

    const compactCatalogText = sanitizedCatalog
      .map((item, idx) => `${idx + 1}. ${buildCompactCatalogLine(item)}`)
      .join('\n');

    const systemInstruction = `Database-grounded real estate search engine.
RULES:
1. Return ONLY exact property "id" values from CATALOG. NEVER invent listings, prices, schools, or travel times.
2. INR math: 1 Cr = 10000000, 1 Lakh = 100000. Compare budget vs Configs price or minPrice/maxPrice.
3. Commute & nearby schools: Evaluate Nearby highlights (travelTime/distance/Education/Schools) and real ORR/corridor adjacency (e.g. Financial District, Nanakramguda, Kokapet, Narsingi, Puppalaguda, Gachibowli, Tellapur are within ~5-30m of Financial District; Whitefield/Varthur/Indiranagar/Sarjapur in Bengaluru). Cite only verified DB facts in matchReason (<120 chars).
4. NEVER invent filters not explicitly requested in QUERY: keep bhk=[] and minPrice=null and maxPrice=null and paymentPlans=[] unless the query specifically asks for them; set city/propertyType/possessionStatus/sellerType to "all" unless explicitly constrained by QUERY. Return matchedProperties ordered best-first, or [] + factual databaseNote if zero fit.`;

    const promptText = `QUERY: "${rawQuery}" | CITY_HINT: "${activeCity || 'all'}"
CATALOG:
${compactCatalogText}`;

    // Use ultra-fast ThinkingLevel.MINIMAL model for sub-second interactive search
    let response;
    try {
      response = await ai.models.generateContent({
        model: FALLBACK_GEMINI_MODEL,
        contents: [{ role: 'user', parts: [{ text: promptText }] }],
        config: {
          systemInstruction,
          responseMimeType: 'application/json',
          responseSchema: AI_PROPERTY_SEARCH_SCHEMA,
          thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
        },
      });
    } catch (fastErr) {
      if (!isTransientGeminiError(fastErr) || isQuotaExhaustedError(fastErr)) {
        throw fastErr;
      }
      await new Promise((r) => setTimeout(r, 350));
      response = await ai.models.generateContent({
        model: PRIMARY_GEMINI_MODEL,
        contents: [{ role: 'user', parts: [{ text: promptText }] }],
        config: {
          systemInstruction,
          responseMimeType: 'application/json',
          responseSchema: AI_PROPERTY_SEARCH_SCHEMA,
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        },
      });
    }

    const rawText = response.text?.trim() || '';
    if (!rawText) {
      return res.status(502).json({ error: 'AI search returned an empty response.' });
    }

    const parsedJson = JSON.parse(rawText) as Record<string, unknown>;

    const rawMatched = Array.isArray(parsedJson.matchedProperties)
      ? parsedJson.matchedProperties
      : [];
    const seenIds = new Set<string>();
    const verifiedMatches: Array<{
      propertyId: string;
      matchScore: number;
      matchReason: string;
    }> = [];

    for (let i = 0; i < rawMatched.length; i++) {
      const item = rawMatched[i];
      if (!item || typeof item !== 'object') continue;
      const rec = item as Record<string, unknown>;
      const pid = typeof rec.propertyId === 'string' ? rec.propertyId.trim() : '';
      if (!pid || seenIds.has(pid) || !catalogById.has(pid)) continue;
      seenIds.add(pid);
      verifiedMatches.push({
        propertyId: pid,
        matchScore: Math.max(50, 100 - i * 4),
        matchReason:
          typeof rec.matchReason === 'string' ? rec.matchReason.trim().slice(0, 160) : '',
      });
    }

    const normalizedResponse = {
      interpretation:
        typeof parsedJson.interpretation === 'string' && parsedJson.interpretation.trim()
          ? parsedJson.interpretation.trim()
          : `Database matches for "${rawQuery}"`,
      summaryTokens: Array.isArray(parsedJson.summaryTokens)
        ? parsedJson.summaryTokens.map(String).filter(Boolean).slice(0, 6)
        : [],
      city: typeof parsedJson.city === 'string' && parsedJson.city.trim() ? parsedJson.city.trim() : 'all',
      propertyType:
        typeof parsedJson.propertyType === 'string' && parsedJson.propertyType.trim()
          ? parsedJson.propertyType.trim()
          : 'all',
      possessionStatus:
        typeof parsedJson.possessionStatus === 'string' && parsedJson.possessionStatus.trim()
          ? parsedJson.possessionStatus.trim()
          : 'all',
      bhk: Array.isArray(parsedJson.bhk) ? parsedJson.bhk.map(String).filter(Boolean) : [],
      minPrice: Number(parsedJson.minPrice) > 0 ? Number(parsedJson.minPrice) : null,
      maxPrice: Number(parsedJson.maxPrice) > 0 ? Number(parsedJson.maxPrice) : null,
      paymentPlans: Array.isArray(parsedJson.paymentPlans)
        ? parsedJson.paymentPlans.map(String).filter(Boolean)
        : [],
      localities: Array.isArray(parsedJson.localities)
        ? parsedJson.localities.map(String).filter(Boolean)
        : [],
      facing: typeof parsedJson.facing === 'string' ? parsedJson.facing.trim() : '',
      sellerType:
        typeof parsedJson.sellerType === 'string' && parsedJson.sellerType.trim()
          ? parsedJson.sellerType.trim()
          : 'all',
      sortBy:
        typeof parsedJson.sortBy === 'string' && parsedJson.sortBy.trim()
          ? parsedJson.sortBy.trim()
          : 'recommended',
      matchedProperties: verifiedMatches,
      databaseNote:
        typeof parsedJson.databaseNote === 'string' && parsedJson.databaseNote.trim()
          ? parsedJson.databaseNote.trim()
          : undefined,
    };

    if (aiSearchServerCache.size >= 100) {
      const oldestKey = aiSearchServerCache.keys().next().value;
      if (oldestKey) aiSearchServerCache.delete(oldestKey);
    }
    aiSearchServerCache.set(cacheKey, {
      expiresAt: Date.now() + 90_000,
      data: normalizedResponse,
    });

    return res.json({ data: normalizedResponse });
  } catch (error) {
    const formatted = formatGeminiError(
      error,
      'Failed to search the property database with AI.'
    );
    if (formatted.status >= 500 && formatted.status !== 503) {
      console.error('Error in /api/ai-property-search:', error);
    } else {
      console.warn(`[/api/ai-property-search] status ${formatted.status}: ${formatted.message}`);
    }
    return res.status(formatted.status).json({ error: formatted.message });
  }
});

const ASK_AI_ANSWER_POINT_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    label: {
      type: Type.STRING,
      description: 'Short bold topic label (e.g. "RERA ID", "Base Rate & Floor Rise", "Kokapet ₹/Sq.Ft.", "Approved Banks", "Key Comparison").',
    },
    value: {
      type: Type.STRING,
      description: 'Crisp, factual answer grounded strictly in CATALOG, CORRIDOR_GUIDES, or PORTAL_SUMMARY.',
    },
  },
  required: ['label', 'value'],
};

const ASK_AI_RECOMMENDATION_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    propertyId: {
      type: Type.STRING,
      description: 'Exact property "id" from CATALOG. Must exist verbatim in CATALOG.',
    },
    title: {
      type: Type.STRING,
      description: 'Exact project title from CATALOG.',
    },
    priceRange: {
      type: Type.STRING,
      description:
        'Verified INR price range or monthly rent from CATALOG. Never invent numbers.',
    },
    whyItStandsOut: {
      type: Type.STRING,
      description:
        'Crisp 1-sentence reason highlighting verified connectivity, builder track record, cost sheet, amenities, or payment flexibility from CATALOG.',
    },
    details: {
      type: Type.STRING,
      description:
        'Concise factual line citing verified CATALOG fields: BHK types, possession status, area/plot size, unit count, amenities, RERA or completion date.',
    },
    povLabel: {
      type: Type.STRING,
      description:
        'Must be either "Investor POV" or "Home Buyer POV" matching user intent.',
    },
    povText: {
      type: Type.STRING,
      description:
        'Grounded 1-sentence perspective referencing real corridor proximity, IT hubs, schools, rental yield, or payment plans.',
    },
  },
  required: [
    'propertyId',
    'title',
    'priceRange',
    'whyItStandsOut',
    'details',
    'povLabel',
    'povText',
  ],
};

const ASK_AI_CONVERSATIONAL_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    greeting: {
      type: Type.STRING,
      description:
        'Warm short greeting on first turn (e.g. "Hey Suresh!" if userName provided, else "Hey there!"). Keep empty string on follow-up turns.',
    },
    intro: {
      type: Type.STRING,
      description:
        'Direct, clear 1–3 sentence answer addressing the exact user question naturally.',
    },
    answerPoints: {
      type: Type.ARRAY,
      items: ASK_AI_ANSWER_POINT_SCHEMA,
      description:
        'Optional 2 to 6 structured key-value answer bullets when answering specific project details (cost sheet, RERA, banks, specs, FAQs), comparisons, corridor benchmarks, or general buyer questions. Empty array if a project list alone answers best.',
    },
    sectionHeading: {
      type: Type.STRING,
      description:
        'Bold list title reflecting the exact count and topic (e.g. "4 Recommended Projects in Kokapet"). Empty string if 0 recommendations.',
    },
    recommendations: {
      type: Type.ARRAY,
      items: ASK_AI_RECOMMENDATION_SCHEMA,
      description:
        'Up to 6 best-fit verified projects from CATALOG (or up to 10 if user explicitly asks for all/10). Empty array if question is purely informational with no specific project list needed.',
    },
    outro: {
      type: Type.STRING,
      description:
        'Brief 1-sentence closing tip or transparent note if exact criteria had to be broadened.',
    },
    followUpPrompts: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: '2 to 3 short clickable follow-up questions (<55 chars each).',
    },
  },
  required: [
    'greeting',
    'intro',
    'answerPoints',
    'sectionHeading',
    'recommendations',
    'outro',
    'followUpPrompts',
  ],
};

const askAiServerCache = new Map<string, { expiresAt: number; data: Record<string, unknown> }>();

app.post('/api/ask-ai-search', async (req, res) => {
  try {
    if (!process.env.GEMINI_API_KEY) {
      return res.status(500).json({
        error: 'Gemini API key is not configured on the server.',
      });
    }

    const rawQuery = typeof req.body?.query === 'string' ? req.body.query.trim().slice(0, 1200) : '';
    const userName =
      typeof req.body?.userName === 'string' ? req.body.userName.trim().slice(0, 60) : '';
    const rawCatalog = Array.isArray(req.body?.catalog) ? req.body.catalog : [];
    const rawHistory = Array.isArray(req.body?.history) ? req.body.history : [];
    const portalSummary =
      typeof req.body?.portalSummary === 'string'
        ? req.body.portalSummary.trim().slice(0, 900)
        : '';
    const rawGuides = Array.isArray(req.body?.corridorGuides) ? req.body.corridorGuides : [];
    const rawPrefs =
      req.body?.preferences && typeof req.body.preferences === 'object'
        ? (req.body.preferences as Record<string, unknown>)
        : {};

    if (!rawQuery) {
      return res.status(400).json({ error: 'Please enter a question or search prompt.' });
    }
    if (rawCatalog.length === 0) {
      return res.status(400).json({
        error: 'No verified properties are currently loaded in the database.',
      });
    }

    interface RichAskAiCatalogItem extends AiSearchCatalogItem {
      reraId?: string;
      listingType?: string;
      landExtent?: string;
      totalTowers?: number;
      roadWidthsFt?: number[];
      hasClubhouse?: boolean;
      groupBuyMaxSavings?: string;
      costSheetSummary?: string;
      specsSummary?: string;
      prosConsSummary?: string;
      faqsSummary?: string;
      builderSummary?: string;
      rentalSummary?: string;
    }

    const sanitizedCatalog: RichAskAiCatalogItem[] = rawCatalog
      .slice(0, 40)
      .filter((item: unknown): item is Record<string, unknown> =>
        Boolean(item && typeof item === 'object' && typeof (item as { id?: unknown }).id === 'string')
      )
      .map((item: Record<string, unknown>) => ({
        id: String(item.id),
        title: String(item.title || '').slice(0, 120),
        developer: String(item.developer || '').slice(0, 80),
        city: String(item.city || '').slice(0, 50),
        locality: String(item.locality || '').slice(0, 60),
        propertyType: String(item.propertyType || 'Apartment'),
        possessionStatus: String(item.possessionStatus || ''),
        completionDate: String(item.completionDate || '').slice(0, 30),
        reraId: String(item.reraId || '').slice(0, 60),
        listingType: String(item.listingType || '').slice(0, 24),
        minPrice: Number(item.minPrice) || 0,
        maxPrice: Number(item.maxPrice) || 0,
        priceDisplay: String(item.priceDisplay || ''),
        minAreaSqFt: Number(item.minAreaSqFt) || 0,
        maxAreaSqFt: Number(item.maxAreaSqFt) || 0,
        totalUnits: Number(item.totalUnits) || 0,
        totalTowers: Number(item.totalTowers) || 0,
        landExtent: String(item.landExtent || '').slice(0, 50),
        roadWidthsFt: Array.isArray(item.roadWidthsFt)
          ? item.roadWidthsFt.map(Number).filter((n) => n > 0).slice(0, 4)
          : [],
        hasClubhouse: Boolean(item.hasClubhouse),
        groupBuyMaxSavings: String(item.groupBuyMaxSavings || '').slice(0, 40),
        bhkOptions: Array.isArray(item.bhkOptions) ? item.bhkOptions.map(String).slice(0, 6) : [],
        paymentPlans: Array.isArray(item.paymentPlans) ? item.paymentPlans.map(String).slice(0, 8) : [],
        amenities: Array.isArray(item.amenities) ? item.amenities.map(String).slice(0, 8) : [],
        approvedBanks: Array.isArray(item.approvedBanks) ? item.approvedBanks.map(String).slice(0, 8) : [],
        isGroupBuyEnabled: Boolean(item.isGroupBuyEnabled),
        description: String(item.description || '').slice(0, 160),
        costSheetSummary: String(item.costSheetSummary || '').slice(0, 280),
        specsSummary: String(item.specsSummary || '').slice(0, 200),
        prosConsSummary: String(item.prosConsSummary || '').slice(0, 220),
        faqsSummary: String(item.faqsSummary || '').slice(0, 260),
        builderSummary: String(item.builderSummary || '').slice(0, 160),
        rentalSummary: String(item.rentalSummary || '').slice(0, 140),
        highlights: Array.isArray(item.highlights)
          ? item.highlights.slice(0, 5).map((h: Record<string, unknown>) => ({
              category: String(h?.category || ''),
              name: String(h?.name || ''),
              distance: String(h?.distance || ''),
              travelTime: String(h?.travelTime || ''),
            }))
          : [],
        configs: Array.isArray(item.configs)
          ? item.configs.slice(0, 5).map((c: Record<string, unknown>) => ({
              label: String(c?.label || ''),
              bhk: String(c?.bhk || ''),
              areaSqFt: Number(c?.areaSqFt) || 0,
              price: Number(c?.price) || 0,
              facing: String(c?.facing || ''),
              plotSizeSqYards: Number(c?.plotSizeSqYards) || 0,
            }))
          : [],
      }));

    const catalogById = new Map<string, RichAskAiCatalogItem>(
      sanitizedCatalog.map((item) => [item.id, item])
    );

    const compactCatalogText = sanitizedCatalog
      .map((item, idx) => {
        const baseLine = buildCompactCatalogLine(item);
        const extras: string[] = [];
        if (item.reraId) extras.push(`RERA:${item.reraId}`);
        if (item.listingType && item.listingType !== 'new_development') {
          extras.push(`Listing:${item.listingType}`);
        }
        if (item.rentalSummary) extras.push(`Rental:${item.rentalSummary}`);
        if (item.landExtent) extras.push(`Land:${item.landExtent}`);
        if (item.totalTowers && item.totalTowers > 0) extras.push(`Towers:${item.totalTowers}`);
        if (item.totalUnits && item.totalUnits > 0) extras.push(`Units:${item.totalUnits}`);
        if (item.roadWidthsFt && item.roadWidthsFt.length > 0) {
          extras.push(`Roads:${item.roadWidthsFt.join('/')}ft`);
        }
        if (item.groupBuyMaxSavings) extras.push(`GroupSavings:${item.groupBuyMaxSavings}`);
        if (item.approvedBanks && item.approvedBanks.length > 0) {
          extras.push(`Banks:${item.approvedBanks.join(',')}`);
        }
        // Only send deep dossier details for the top 10 prioritized projects to keep prompt blazing fast
        if (idx < 10) {
          if (item.costSheetSummary) extras.push(`CostSheet:${item.costSheetSummary}`);
          if (item.specsSummary) extras.push(`Specs:${item.specsSummary}`);
          if (item.prosConsSummary) extras.push(`ProsCons:${item.prosConsSummary}`);
          if (item.faqsSummary) extras.push(`FAQs:${item.faqsSummary}`);
          if (item.builderSummary) extras.push(`Builder:${item.builderSummary}`);
          if (item.description) extras.push(`Note:${item.description}`);
        }
        return `${idx + 1}. ${baseLine}${extras.length ? ` | ${extras.join(' | ')}` : ''}`;
      })
      .join('\n');

    const corridorContextText = (rawGuides as unknown[])
      .slice(0, 8)
      .map((g: unknown) => String(g).trim().slice(0, 320))
      .filter(Boolean)
      .join('\n');

    const prefBits: string[] = [];
    if (typeof rawPrefs.city === 'string' && rawPrefs.city && rawPrefs.city !== 'all') {
      prefBits.push(`Preferred City: ${rawPrefs.city}`);
    }
    if (typeof rawPrefs.intent === 'string' && rawPrefs.intent) {
      prefBits.push(`Buyer Goal: ${rawPrefs.intent}`);
    }
    if (typeof rawPrefs.propertyType === 'string' && rawPrefs.propertyType && rawPrefs.propertyType !== 'all') {
      prefBits.push(`Property Type: ${rawPrefs.propertyType}`);
    }
    if (typeof rawPrefs.maxBudget === 'number' && rawPrefs.maxBudget > 0) {
      const budgetCr =
        rawPrefs.maxBudget >= 10_000_000
          ? `₹${(rawPrefs.maxBudget / 10_000_000).toFixed(2).replace(/\.?0+$/, '')} Cr`
          : `₹${Math.round(rawPrefs.maxBudget / 100_000)} Lakhs`;
      prefBits.push(`Max Budget Preference: ${budgetCr}`);
    }
    if (Array.isArray(rawPrefs.bhk) && rawPrefs.bhk.length > 0) {
      prefBits.push(`Preferred Configurations: ${rawPrefs.bhk.map(String).join(', ')}`);
    }

    const sanitizedHistory: Array<{ role: 'user' | 'model'; parts: Array<{ text: string }> }> = (
      rawHistory as unknown[]
    )
      .slice(-6)
      .filter(
        (turn: unknown): turn is { role: 'user' | 'assistant'; text: string } =>
          Boolean(
            turn &&
              typeof turn === 'object' &&
              ((turn as { role?: unknown }).role === 'user' ||
                (turn as { role?: unknown }).role === 'assistant') &&
              typeof (turn as { text?: unknown }).text === 'string' &&
              (turn as { text: string }).text.trim().length > 0
          )
      )
      .map((turn: { role: 'user' | 'assistant'; text: string }) => ({
        role: turn.role === 'assistant' ? ('model' as const) : ('user' as const),
        parts: [{ text: turn.text.trim().slice(0, 1200) }],
      }));

    while (sanitizedHistory.length > 0 && sanitizedHistory[0].role === 'model') {
      sanitizedHistory.shift();
    }

    const cacheKey = `${rawQuery.toLowerCase()}::${userName.toLowerCase()}::${prefBits.join('|')}::${sanitizedHistory
      .map((h) => h.parts[0].text.slice(0, 80))
      .join('~')}::${sanitizedCatalog
      .slice(0, 12)
      .map((c) => `${c.id}:${c.minPrice}`)
      .join(',')}`;

    const cached = askAiServerCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return res.json({ data: cached.data });
    }

    const isFirstTurn = sanitizedHistory.length === 0;
    const firstName = userName ? userName.split(/\s+/)[0] : '';

    const systemInstruction = `You are the Sirinava Estates Real Estate AI Advisor & Portal Search Engine.
Answer ANY property-related question in the portal accurately and concisely:
- Project discovery (budget, BHK, area/sq.ft./sq.yd., facing, possession, amenities, schools, commute, villas, plots, penthouses, rentals, resale, group buy).
- Project deep dives (RERA ID, base rate/sq.ft., floor rise, parking/clubhouse fees, GST/stamp duty, payment schedules like OTP/20:80/50:50/No Pre-EMI, approved banks, specifications, pros/cons, builder profile, FAQs).
- Multi-project comparisons & corridor/market benchmarks (price/sq.ft. bands, rental yields, top schools/hospitals, ORR/metro connectivity, RERA due-diligence).

STRICT RULES:
1. NEVER invent projects, prices, RERA IDs, unit counts, or distances. Use ONLY CATALOG, CORRIDOR_GUIDES, and PORTAL_SUMMARY for portal specifics.
2. INR math: 1 Cr = 10000000 INR, 1 Lakh = 100000 INR.
3. Typo tolerance: Silently resolve misspellings/partial localities ("lokaapet"/"kokapat"/"kokap" -> Kokapet, "narsngi" -> Narsingi, "tellpur" -> Tellapur, "bengalor" -> Bengaluru).
4. First turn greeting: ${firstName ? `"Hey ${firstName}!"` : `"Hey there!"`} (empty string on follow-ups).
5. Keep output crisp & fast: fill "answerPoints" for direct facts/cost sheets/comparisons/corridor questions, and "recommendations" (default up to 5 best-fit projects unless user asks for more) for project shortlists. Ensure sectionHeading matches the exact returned recommendations count.

${portalSummary ? `PORTAL_SUMMARY: ${portalSummary}\n` : ''}${prefBits.length > 0 ? `PREFERENCES: ${prefBits.join(' | ')}\n` : ''}${corridorContextText ? `CORRIDOR_GUIDES:\n${corridorContextText}\n` : ''}USER: ${firstName || 'Guest'} | FIRST_TURN: ${isFirstTurn ? 'yes' : 'no'}
CATALOG (${sanitizedCatalog.length} projects):
${compactCatalogText}`;

    const contents = [
      ...sanitizedHistory,
      { role: 'user' as const, parts: [{ text: rawQuery }] },
    ];

    // Fast path: use gemini-3.5-flash-lite with ThinkingLevel.MINIMAL for sub-second speed, fallback to gemini-4-hydrogen on transient issues
    let response;
    try {
      response = await ai.models.generateContent({
        model: FALLBACK_GEMINI_MODEL,
        contents,
        config: {
          systemInstruction,
          responseMimeType: 'application/json',
          responseSchema: ASK_AI_CONVERSATIONAL_SCHEMA,
          thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
        },
      });
    } catch (fastErr) {
      if (!isTransientGeminiError(fastErr) || isQuotaExhaustedError(fastErr)) {
        throw fastErr;
      }
      await new Promise((r) => setTimeout(r, 300));
      response = await ai.models.generateContent({
        model: PRIMARY_GEMINI_MODEL,
        contents,
        config: {
          systemInstruction,
          responseMimeType: 'application/json',
          responseSchema: ASK_AI_CONVERSATIONAL_SCHEMA,
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        },
      });
    }

    const rawText = response.text?.trim() || '';
    if (!rawText) {
      return res.status(502).json({ error: 'Ask AI returned an empty response.' });
    }

    const parsedJson = JSON.parse(rawText) as Record<string, unknown>;
    const rawRecs = Array.isArray(parsedJson.recommendations) ? parsedJson.recommendations : [];
    const seenIds = new Set<string>();

    const verifiedRecommendations: Array<{
      propertyId: string;
      title: string;
      priceRange: string;
      whyItStandsOut: string;
      details: string;
      povLabel: string;
      povText: string;
    }> = [];

    for (const item of rawRecs) {
      if (!item || typeof item !== 'object') continue;
      const rec = item as Record<string, unknown>;
      const pid = typeof rec.propertyId === 'string' ? rec.propertyId.trim() : '';
      const cat = pid ? catalogById.get(pid) : undefined;
      if (!cat || seenIds.has(pid)) continue;
      seenIds.add(pid);

      const fallbackPrice =
        cat.priceDisplay ||
        (cat.minPrice
          ? `₹${(cat.minPrice / 10_000_000).toFixed(2).replace(/\.?0+$/, '')} Cr`
          : 'Price on request');

      verifiedRecommendations.push({
        propertyId: cat.id,
        title: cat.title,
        priceRange:
          typeof rec.priceRange === 'string' && rec.priceRange.trim()
            ? rec.priceRange.trim().slice(0, 100)
            : fallbackPrice,
        whyItStandsOut:
          typeof rec.whyItStandsOut === 'string' && rec.whyItStandsOut.trim()
            ? rec.whyItStandsOut.trim().slice(0, 260)
            : `${cat.propertyType || 'Residential'} development by ${cat.developer || 'verified developer'} in ${cat.locality || cat.city || 'prime corridor'}.`,
        details:
          typeof rec.details === 'string' && rec.details.trim()
            ? rec.details.trim().slice(0, 320)
            : [
                (cat.bhkOptions || []).join(', '),
                cat.possessionStatus,
                cat.totalUnits ? `${cat.totalUnits} units` : '',
                (cat.amenities || []).slice(0, 3).join(', '),
              ]
                .filter(Boolean)
                .join(', '),
        povLabel:
          typeof rec.povLabel === 'string' && rec.povLabel.trim()
            ? rec.povLabel.trim().slice(0, 32)
            : 'Buyer POV',
        povText:
          typeof rec.povText === 'string' && rec.povText.trim()
            ? rec.povText.trim().slice(0, 260)
            : `Located in ${cat.locality || cat.city || 'key growth corridor'} with ${cat.possessionStatus || 'verified RERA'} status.`,
      });
    }

    const answerPoints = Array.isArray(parsedJson.answerPoints)
      ? parsedJson.answerPoints
          .filter(
            (pt: unknown): pt is { label: string; value: string } =>
              Boolean(
                pt &&
                  typeof pt === 'object' &&
                  typeof (pt as { label?: unknown }).label === 'string' &&
                  typeof (pt as { value?: unknown }).value === 'string'
              )
          )
          .map((pt) => ({
            label: pt.label.trim().slice(0, 80),
            value: pt.value.trim().slice(0, 360),
          }))
          .filter((pt) => pt.label && pt.value)
          .slice(0, 8)
      : [];

    const followUpPrompts = Array.isArray(parsedJson.followUpPrompts)
      ? parsedJson.followUpPrompts
          .map(String)
          .map((s) => s.trim())
          .filter(Boolean)
          .slice(0, 3)
      : [];

    const greeting =
      isFirstTurn && typeof parsedJson.greeting === 'string'
        ? parsedJson.greeting.trim().slice(0, 80)
        : '';

    const intro =
      typeof parsedJson.intro === 'string' && parsedJson.intro.trim()
        ? parsedJson.intro.trim().slice(0, 800)
        : `Here is what I found in our verified property catalog for "${rawQuery}".`;

    const rawSectionHeading =
      typeof parsedJson.sectionHeading === 'string' ? parsedJson.sectionHeading.trim().slice(0, 120) : '';

    const sectionHeading =
      verifiedRecommendations.length === 0
        ? ''
        : rawSectionHeading || `${verifiedRecommendations.length} Recommended Projects`;

    const outro =
      typeof parsedJson.outro === 'string' ? parsedJson.outro.trim().slice(0, 500) : '';

    const responseData = {
      greeting,
      intro,
      answerPoints,
      sectionHeading,
      recommendations: verifiedRecommendations,
      outro,
      followUpPrompts,
    };

    if (askAiServerCache.size >= 120) {
      const oldestKey = askAiServerCache.keys().next().value;
      if (oldestKey) askAiServerCache.delete(oldestKey);
    }
    askAiServerCache.set(cacheKey, {
      expiresAt: Date.now() + 120_000,
      data: responseData,
    });

    return res.json({ data: responseData });
  } catch (error) {
    const formatted = formatGeminiError(
      error,
      'Failed to run Ask AI property search.'
    );
    if (formatted.status >= 500 && formatted.status !== 503) {
      console.error('Error in /api/ask-ai-search:', error);
    } else {
      console.warn(`[/api/ask-ai-search] status ${formatted.status}: ${formatted.message}`);
    }
    return res.status(formatted.status).json({ error: formatted.message });
  }
});

const AI_PROJECT_CHATBOT_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    reply: {
      type: Type.STRING,
      description:
        'Accurate, concise answer strictly grounded in the provided PROJECT KNOWLEDGE DOSSIER. Use crisp plain text with clean line breaks or "-" bullet points (no raw HTML or markdown headings).',
    },
    citedSections: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description:
        'Up to 3 short section names used to answer (e.g. "Overview & RERA", "Configurations", "Cost Sheet", "Unit Inventory", "Amenities", "Specifications", "Connectivity", "Banks & Builder", "FAQs", "Project Notes").',
    },
    suggestedFollowUps: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description:
        'Up to 3 short, natural follow-up questions strictly about this specific project (<65 chars each).',
    },
    confidence: {
      type: Type.STRING,
      description: 'One of: verified, partial, not_specified',
    },
  },
  required: ['reply', 'citedSections', 'suggestedFollowUps', 'confidence'],
};

app.post('/api/project-chatbot', async (req, res) => {
  try {
    if (!process.env.GEMINI_API_KEY) {
      return res.status(500).json({
        error: 'Gemini API key is not configured on the server.',
      });
    }

    const projectId =
      typeof req.body?.projectId === 'string' ? req.body.projectId.trim().slice(0, 128) : '';
    const projectTitle =
      typeof req.body?.projectTitle === 'string'
        ? req.body.projectTitle.trim().slice(0, 140)
        : '';
    const knowledgeContext =
      typeof req.body?.knowledgeContext === 'string'
        ? req.body.knowledgeContext.trim().slice(0, 34000)
        : '';
    const userMessage =
      typeof req.body?.message === 'string' ? req.body.message.trim().slice(0, 1200) : '';
    const rawHistory = Array.isArray(req.body?.history) ? req.body.history : [];

    if (!projectId || !projectTitle || !knowledgeContext) {
      return res.status(400).json({
        error: 'Dedicated project knowledge context is required.',
      });
    }
    if (!userMessage) {
      return res.status(400).json({ error: 'Message is required.' });
    }

    const systemInstruction = `You are the Dedicated AI Project Specialist exclusively for "${projectTitle}" (Project ID: ${projectId}) on Meridian Estates.
STRICT GROUNDING RULES:
1. Answer ONLY using facts explicitly present in the PROJECT KNOWLEDGE DOSSIER below.
2. NEVER invent prices, per-sq.ft. rates, discounts, RERA numbers, carpet areas, possession dates, towers, floor numbers, banks, schools, or distances not explicitly stated in the dossier.
3. If the buyer asks for an unlisted detail (for example, exact unit floor plan measurements not listed, unstated sample flat hours, or bespoke discount negotiation), set confidence to "not_specified" or "partial", state clearly what is not listed in the project dossier, and suggest requesting a site tour or advisor callback for confirmation.
4. Keep every answer scannable, warm, concrete, and concise (around 60–150 words unless a multi-unit or cost-sheet breakdown is requested). Cite exact numbers, currency (₹), sq.ft., sq.yds., unit numbers, tower names, and RERA IDs directly from the dossier.
5. Do not recommend competing or unrelated projects. Stay 100% focused on "${projectTitle}".
6. Return plain text with clean line breaks and "- " bullet points where helpful (no HTML tags, no markdown "**" heavy formatting).

PROJECT KNOWLEDGE DOSSIER FOR "${projectTitle}":
${knowledgeContext}`;

    const sanitizedHistory = rawHistory
      .slice(-10)
      .filter(
        (turn: unknown): turn is { role: 'user' | 'assistant'; text: string } =>
          Boolean(
            turn &&
              typeof turn === 'object' &&
              ((turn as { role?: unknown }).role === 'user' ||
                (turn as { role?: unknown }).role === 'assistant') &&
              typeof (turn as { text?: unknown }).text === 'string' &&
              (turn as { text: string }).text.trim().length > 0
          )
      )
      .map((turn: { role: 'user' | 'assistant'; text: string }) => ({
        role: turn.role === 'assistant' ? ('model' as const) : ('user' as const),
        parts: [{ text: turn.text.trim().slice(0, 1500) }],
      }));

    // Ensure leading turn is user when sending multi-turn contents
    while (sanitizedHistory.length > 0 && sanitizedHistory[0].role === 'model') {
      sanitizedHistory.shift();
    }

    const contents = [
      ...sanitizedHistory,
      { role: 'user' as const, parts: [{ text: userMessage }] },
    ];

    const response = await generateContentWithRetry({
      model: PRIMARY_GEMINI_MODEL,
      contents,
      config: {
        systemInstruction,
        responseMimeType: 'application/json',
        responseSchema: AI_PROJECT_CHATBOT_SCHEMA,
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
      },
    });

    const rawText = response.text?.trim() || '';
    if (!rawText) {
      return res.status(502).json({
        error: `AI specialist for ${projectTitle} returned an empty response.`,
      });
    }

    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(rawText) as Record<string, unknown>;
    } catch {
      parsed = {
        reply: rawText,
        citedSections: ['Project Dossier'],
        suggestedFollowUps: [],
        confidence: 'verified',
      };
    }

    const reply =
      typeof parsed.reply === 'string' && parsed.reply.trim()
        ? parsed.reply.trim()
        : `I checked the ${projectTitle} dossier, but could not format a reply. Please try asking again.`;

    const citedSections = Array.isArray(parsed.citedSections)
      ? parsed.citedSections
          .map(String)
          .map((s) => s.trim())
          .filter(Boolean)
          .slice(0, 3)
      : [];

    const suggestedFollowUps = Array.isArray(parsed.suggestedFollowUps)
      ? parsed.suggestedFollowUps
          .map(String)
          .map((s) => s.trim())
          .filter(Boolean)
          .slice(0, 3)
      : [];

    const confidence =
      parsed.confidence === 'partial' || parsed.confidence === 'not_specified'
        ? parsed.confidence
        : 'verified';

    return res.json({
      data: {
        reply,
        citedSections,
        suggestedFollowUps,
        confidence,
      },
    });
  } catch (error) {
    const formatted = formatGeminiError(
      error,
      'Failed to get an answer from the dedicated project AI specialist.'
    );
    if (formatted.status >= 500 && formatted.status !== 503) {
      console.error('Error in /api/project-chatbot:', error);
    } else {
      console.warn(`[/api/project-chatbot] status ${formatted.status}: ${formatted.message}`);
    }
    return res.status(formatted.status).json({ error: formatted.message });
  }
});

const FLOOR_PLAN_ANALYSIS_POINT_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    title: {
      type: Type.STRING,
      description: 'Concise 4–8 word architectural observation title.',
    },
    detail: {
      type: Type.STRING,
      description: 'Specific 1–2 sentence explanation grounded strictly in the drawing or metrics (cite room dimensions, areas, or ratios when visible).',
    },
    category: {
      type: Type.STRING,
      description:
        'Must be one of: "Space Efficiency", "Natural Light & Ventilation", "Zoning & Privacy", "Vastu & Orientation", "Circulation & Dead Space", "Balcony & Utility", "Dimensions & Furniture Fit", "Plot & Road Geometry".',
    },
  },
  required: ['title', 'detail', 'category'],
};

const FLOOR_PLAN_ANALYSIS_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    summary: {
      type: Type.STRING,
      description: 'Crisp 2–3 sentence objective architectural overview of this unit layout.',
    },
    idealBuyerFit: {
      type: Type.STRING,
      description: '1 short sentence naming who this layout suits best (e.g. families wanting privacy between bedrooms, WFH households, etc.).',
    },
    efficiencyVerdict: {
      type: Type.STRING,
      description: 'Short 1-sentence assessment of Carpet-to-SBU efficiency, room proportions, or plot geometry.',
    },
    strengths: {
      type: Type.ARRAY,
      items: FLOOR_PLAN_ANALYSIS_POINT_SCHEMA,
      description: '3 to 5 concrete layout strengths supported by the floor plan drawing or specs.',
    },
    limitations: {
      type: Type.ARRAY,
      items: FLOOR_PLAN_ANALYSIS_POINT_SCHEMA,
      description: '3 to 5 honest architectural limitations, trade-offs, or buyer watch-outs observed in this layout.',
    },
    practicalTips: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: '2 to 3 actionable site-visit checks or interior furniture/partition tips tailored to this layout.',
    },
    vastuAndOrientationNote: {
      type: Type.STRING,
      description: '1 to 2 sentences analyzing unit facing, sunlight exposure (morning east vs afternoon west), and Vastu alignment visible from entry/kitchen/master bedroom placement.',
    },
  },
  required: [
    'summary',
    'idealBuyerFit',
    'efficiencyVerdict',
    'strengths',
    'limitations',
    'practicalTips',
    'vastuAndOrientationNote',
  ],
};

const VALID_FLOOR_PLAN_CATEGORIES = new Set([
  'Space Efficiency',
  'Natural Light & Ventilation',
  'Zoning & Privacy',
  'Vastu & Orientation',
  'Circulation & Dead Space',
  'Balcony & Utility',
  'Dimensions & Furniture Fit',
  'Plot & Road Geometry',
]);

app.post('/api/analyze-floor-plan', async (req, res) => {
  try {
    if (!process.env.GEMINI_API_KEY) {
      return res.status(500).json({
        error: 'Gemini API key is not configured on the server.',
      });
    }

    const body = (req.body || {}) as {
      imageUrls?: string[];
      projectTitle?: string;
      propertyType?: string;
      locality?: string;
      unitLabel?: string;
      bhk?: string;
      facing?: string;
      superBuiltUpSqFt?: number;
      carpetAreaSqFt?: number;
      plotSizeSqYards?: number;
      roadWidthFt?: number;
      isCornerUnit?: boolean;
      bathrooms?: number;
      balconies?: number;
      villaType?: string;
      hasMaidRoom?: boolean;
      hasHomeTheater?: boolean;
      unitSeries?: string;
      floorLevel?: string;
      selectedUnitNumber?: string;
      selectedFloorNumber?: number;
      selectedBlockName?: string;
      carpetAreaRooms?: Array<{ room?: string; dimensions?: string; areaSqFt?: number }>;
    };

    const unitLabel = String(body.unitLabel || body.bhk || 'Residential Layout').trim().slice(0, 120);
    const projectTitle = String(body.projectTitle || '').trim().slice(0, 120);
    const propertyType = String(body.propertyType || 'Apartment').trim().slice(0, 40);
    const facing = String(body.facing || 'Not specified').trim().slice(0, 40);
    const bhk = String(body.bhk || '').trim().slice(0, 40);
    const sbu = Math.max(0, Math.round(Number(body.superBuiltUpSqFt) || 0));
    const carpet = Math.max(0, Math.round(Number(body.carpetAreaSqFt) || 0));
    const plotSqYards = Math.max(0, Math.round(Number(body.plotSizeSqYards) || 0));
    const roadWidthFt = Math.max(0, Math.round(Number(body.roadWidthFt) || 0));
    const bathrooms = Math.max(0, Math.round(Number(body.bathrooms) || 0));
    const balconies = Math.max(0, Math.round(Number(body.balconies) || 0));

    const candidateUrls = Array.isArray(body.imageUrls) ? body.imageUrls.slice(0, 4) : [];
    const imageParts = (
      await Promise.all(candidateUrls.map((u) => resolveFloorPlanImagePart(u)))
    ).filter((p): p is GeminiPart => Boolean(p));

    const hasVisionImage = imageParts.length > 0;
    const roomsList = Array.isArray(body.carpetAreaRooms)
      ? body.carpetAreaRooms
          .slice(0, 25)
          .map((r) => {
            const name = String(r.room || '').trim();
            const dims = String(r.dimensions || '').trim();
            const area = Math.round(Number(r.areaSqFt) || 0);
            if (!name) return '';
            return `- ${name}: ${dims || 'dimensions n/a'}${area > 0 ? ` (${area} sq.ft.)` : ''}`;
          })
          .filter(Boolean)
      : [];

    const efficiencyPct =
      sbu > 0 && carpet > 0 && carpet <= sbu
        ? `${Math.round((carpet / sbu) * 100)}%`
        : 'Not stated';

    const specLines = [
      projectTitle ? `Project: ${projectTitle}` : '',
      body.locality ? `Locality: ${String(body.locality).trim().slice(0, 80)}` : '',
      `Property Type: ${propertyType}`,
      `Configuration: ${unitLabel}${bhk ? ` (${bhk})` : ''}`,
      body.floorLevel ? `Floor Level Focus: ${String(body.floorLevel).trim().slice(0, 40)}` : '',
      body.selectedUnitNumber
        ? `Selected Unit: ${String(body.selectedUnitNumber).trim()}${body.selectedBlockName ? `, ${body.selectedBlockName}` : ''}${body.selectedFloorNumber ? `, Floor ${body.selectedFloorNumber}` : ''}`
        : '',
      `Facing: ${facing}`,
      plotSqYards > 0 ? `Plot Size: ${plotSqYards} Sq.Yards` : '',
      roadWidthFt > 0 ? `Approach Road Width: ${roadWidthFt} ft` : '',
      body.isCornerUnit ? `Corner Plot / Unit: Yes` : '',
      sbu > 0 ? `Super Built-Up Area: ${sbu.toLocaleString()} sq.ft.` : '',
      carpet > 0 ? `RERA Carpet Area: ${carpet.toLocaleString()} sq.ft.` : '',
      efficiencyPct !== 'Not stated' ? `Carpet-to-SBU Efficiency: ${efficiencyPct}` : '',
      propertyType !== 'Plot' ? `Bathrooms: ${bathrooms} · Balconies: ${balconies}` : '',
      body.villaType ? `Villa Typology: ${body.villaType}` : '',
      body.hasMaidRoom ? `Includes Maid Room / Servant Quarters: Yes` : '',
      body.hasHomeTheater ? `Includes Home Theater / Media Room: Yes` : '',
      body.unitSeries ? `Unit Series / Stack: ${body.unitSeries}` : '',
      roomsList.length > 0 ? `Room Dimensions Schedule:\n${roomsList.join('\n')}` : '',
    ]
      .filter(Boolean)
      .join('\n');

    const promptText = `You are a senior residential architect and homebuyer technical advisor in India.
Perform an honest, rigorous architectural floor plan analysis highlighting BOTH **Layout Strengths** and **Layout Limitations / Trade-offs**.

${
  hasVisionImage
    ? 'Inspect the attached floor plan drawing image(s) carefully alongside the verified specifications below.'
    : 'Analyze the verified layout specifications and room breakdown below (note: no architectural raster drawing was attached, so evaluate spatial efficiency, ratios, orientation, and room proportions without inventing unseen drawing artifacts).'
}

VERIFIED UNIT SPECIFICATIONS:
${specLines}

EVALUATION CRITERIA:
1. Space Efficiency & Dead Area: Carpet-to-SBU ratio (ideal apartment benchmark ~68–76%), corridor/foyer waste, structural column placement if visible.
2. Natural Light, Ventilation & Cross-Breeze: Dual-aspect openings, window placements, balcony depth, sunken/internal bathrooms, or dark interior corners.
3. Zoning & Privacy: Separation between public entertaining (foyer/living/dining) and private bedroom suites; bathroom doors opening directly into dining/living vs discreet lobbies; guest powder room vs shared common bath.
4. Kitchen, Utility & Serviceability: Work-triangle flow, dedicated utility/wash balcony next to kitchen, odour/noise isolation.
5. Dimensions & Furniture Fit: Can bedrooms comfortably fit queen/king beds with wardrobes and side clearance? Are living and dining zones distinct?
6. Orientation & Vastu Practicality: Sunlight path (morning east sun vs harsh west heat), entrance/kitchen/master bedroom orientation where visible.
${propertyType === 'Plot' ? '7. For Open Plots: Approach road width, corner frontage advantage vs road-noise trade-off, Vastu facing appeal, and setback buildability.' : ''}

STRICT HONESTY RULES:
- Cite ONLY dimensions, rooms, orientations, or visual features actually present in the drawing or listed specs.
- Do NOT fabricate unseen pillars, balcony widths, or room dimensions if not shown.
- Every layout has genuine trade-offs—provide 3 to 5 balanced, specific strengths AND 3 to 5 realistic architectural limitations or buyer considerations (never sugarcoat or leave limitations empty).`;

    const contents = hasVisionImage
      ? { parts: [{ text: promptText }, ...imageParts] }
      : promptText;

    const response = await generateContentWithRetry({
      model: PRIMARY_GEMINI_MODEL,
      contents,
      config: {
        responseMimeType: 'application/json',
        responseSchema: FLOOR_PLAN_ANALYSIS_SCHEMA,
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
      },
    });

    const rawText = response.text?.trim();
    if (!rawText) {
      return res.status(502).json({
        error: 'Floor plan analyzer returned an empty response.',
      });
    }

    const parsed = JSON.parse(rawText) as Record<string, unknown>;
    const normalizePoints = (rawList: unknown) => {
      if (!Array.isArray(rawList)) return [];
      return rawList
        .slice(0, 6)
        .map((item) => {
          if (!item || typeof item !== 'object') return null;
          const rec = item as Record<string, unknown>;
          const title = typeof rec.title === 'string' ? rec.title.trim().slice(0, 120) : '';
          const detail = typeof rec.detail === 'string' ? rec.detail.trim().slice(0, 500) : '';
          const catRaw = typeof rec.category === 'string' ? rec.category.trim() : '';
          const category = VALID_FLOOR_PLAN_CATEGORIES.has(catRaw)
            ? catRaw
            : 'Space Efficiency';
          if (!title || !detail) return null;
          return { title, detail, category };
        })
        .filter((x): x is { title: string; detail: string; category: string } => x !== null);
    };

    const strengths = normalizePoints(parsed.strengths);
    const limitations = normalizePoints(parsed.limitations);
    const summary = typeof parsed.summary === 'string' ? parsed.summary.trim().slice(0, 900) : '';

    if (!summary || (strengths.length === 0 && limitations.length === 0)) {
      return res.status(422).json({
        error: 'Could not extract structured strengths and limitations for this floor plan.',
      });
    }

    const practicalTips = Array.isArray(parsed.practicalTips)
      ? parsed.practicalTips
          .map((t) => (typeof t === 'string' ? t.trim().slice(0, 360) : ''))
          .filter(Boolean)
          .slice(0, 4)
      : [];

    return res.json({
      data: {
        summary,
        idealBuyerFit:
          typeof parsed.idealBuyerFit === 'string'
            ? parsed.idealBuyerFit.trim().slice(0, 420)
            : '',
        efficiencyVerdict:
          typeof parsed.efficiencyVerdict === 'string'
            ? parsed.efficiencyVerdict.trim().slice(0, 420)
            : '',
        strengths,
        limitations,
        practicalTips,
        vastuAndOrientationNote:
          typeof parsed.vastuAndOrientationNote === 'string'
            ? parsed.vastuAndOrientationNote.trim().slice(0, 600)
            : '',
        analysisMode: hasVisionImage ? 'vision_and_specs' : 'specs_only',
        analyzedAt: new Date().toISOString(),
      },
    });
  } catch (error) {
    const formatted = formatGeminiError(
      error,
      'Failed to analyze floor plan layout.'
    );
    if (formatted.status >= 500 && formatted.status !== 503) {
      console.error('Error in /api/analyze-floor-plan:', error);
    } else {
      console.warn(`[/api/analyze-floor-plan] status ${formatted.status}: ${formatted.message}`);
    }
    return res.status(formatted.status).json({ error: formatted.message });
  }
});

registerCrmFeedRoutes(app);
registerSeoRoutes(app);

app.use('/api', (_req, res) => {
  return res.status(404).json({ error: 'API endpoint not found.' });
});

app.use(
  (
    err: unknown,
    req: express.Request,
    res: express.Response,
    next: express.NextFunction
  ) => {
    const anyErr = err as { type?: string; status?: number; message?: string };
    if (anyErr?.type === 'entity.too.large' || anyErr?.status === 413) {
      return res.status(413).json({
        error:
          'Uploaded document payload exceeded server request limit. Please re-select the PDF so large-file compression applies.',
      });
    }
    if (err instanceof SyntaxError && 'body' in anyErr) {
      return res.status(400).json({ error: 'Malformed JSON request payload.' });
    }
    if (req.path.startsWith('/api')) {
      return res
        .status(anyErr?.status && anyErr.status >= 400 ? anyErr.status : 500)
        .json({
          error: anyErr?.message || 'Unexpected server error.',
        });
    }
    return next(err);
  }
);

async function startServer() {
  app.use(createSeoRedirectMiddleware());

  const getHtmlCacheHeader = (reqPath: string) =>
    reqPath.startsWith('/admin') ||
    reqPath.startsWith('/marketing') ||
    reqPath.startsWith('/alerts') ||
    reqPath.startsWith('/saved')
      ? 'no-store'
      : 'public, max-age=180, stale-while-revalidate=600';

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(async (req, res, next) => {
      if (!isHtmlPageRequest(req)) return next();
      try {
        const templatePath = path.resolve(__dirname, 'index.html');
        const rawTemplate = await fs.readFile(templatePath, 'utf8');
        const transformed = await vite.transformIndexHtml(req.originalUrl, rawTemplate);
        const finalHtml = await injectSeoIntoHtml(transformed, req);
        return res
          .status(200)
          .set({
            'Content-Type': 'text/html; charset=utf-8',
            'Cache-Control': getHtmlCacheHeader(req.path || '/'),
          })
          .send(finalHtml);
      } catch (err) {
        vite.ssrFixStacktrace(err as Error);
        return next(err);
      }
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath, { index: false }));
    app.get('*', async (req, res) => {
      try {
        const template = await fs.readFile(path.join(distPath, 'index.html'), 'utf8');
        const finalHtml = await injectSeoIntoHtml(template, req);
        return res
          .status(200)
          .set({
            'Content-Type': 'text/html; charset=utf-8',
            'Cache-Control': getHtmlCacheHeader(req.path || '/'),
          })
          .send(finalHtml);
      } catch {
        return res.sendFile(path.join(distPath, 'index.html'));
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Sirinava Estates server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
