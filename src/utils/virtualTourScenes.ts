import { FlatConfig, PropertyMediaItem, PropertyRecord } from '../types/property';

export interface VirtualTourHotspot {
  id: string;
  label: string;
  detail: string;
  yawDeg: number;
  pitchDeg: number;
  kind: 'navigate' | 'spec';
  targetSceneId?: string;
}

export interface VirtualTourScene {
  id: string;
  title: string;
  roomLabel: string;
  unitCategory: 'Villa' | 'Apartment';
  imageUrl: string;
  initialYawDeg: number;
  initialPitchDeg: number;
  description: string;
  hotspots: VirtualTourHotspot[];
}

const PANO_APARTMENT_LIVING =
  '/src/assets/images/pano_apartment_living_1795358117265.jpg';
const PANO_APARTMENT_SKYDECK =
  '/src/assets/images/pano_apartment_skydeck_1795358117297.jpg';
const PANO_VILLA_COURTYARD =
  '/src/assets/images/pano_villa_courtyard_1795358117252.jpg';
const PANO_VILLA_SUITE =
  '/src/assets/images/pano_villa_suite_1795358117268.jpg';

const FACING_AZIMUTH_MAP: Record<string, number> = {
  north: 0,
  'north-east': 45,
  northeast: 45,
  east: 90,
  'south-east': 135,
  southeast: 135,
  south: 180,
  'south-west': 225,
  southwest: 225,
  west: 270,
  'north-west': 315,
  northwest: 315,
};

export function getFacingBaseAzimuthDeg(facing?: string): number {
  const key = (facing || '').trim().toLowerCase();
  return FACING_AZIMUTH_MAP[key] ?? 90;
}

export function buildVirtualTourScenes(
  property: PropertyRecord,
  selectedConfig: FlatConfig | undefined,
  media: PropertyMediaItem[]
): VirtualTourScene[] {
  const isVillaLike = property.propertyType === 'Villa' || property.propertyType === 'Plot';
  const unitLabel = selectedConfig?.label || `${property.propertyType} Residence`;
  const facingLabel = selectedConfig?.facing ? `${selectedConfig.facing} Facing` : 'Cross-Ventilated';
  const areaLabel = selectedConfig?.superBuiltUpSqFt
    ? `${selectedConfig.superBuiltUpSqFt.toLocaleString()} sq.ft. (${selectedConfig.carpetAreaSqFt.toLocaleString()} sq.ft. carpet)`
    : `${property.minAreaSqFt.toLocaleString()}–${property.maxAreaSqFt.toLocaleString()} sq.ft.`;

  const primaryElevation =
    media.find((m) => m.category === 'elevation')?.imageUrl || property.coverImage;

  if (isVillaLike) {
    const villaFeatures = [
      selectedConfig?.villaType ? `${selectedConfig.villaType} Villa` : 'Architectural Villa',
      selectedConfig?.hasMaidRoom ? 'Dedicated Maid Room' : '',
      selectedConfig?.hasHomeTheater ? 'Private Home Theater' : '',
      property.landExtent ? `Estate: ${property.landExtent}` : '',
    ]
      .filter(Boolean)
      .join(' · ');

    const scenes: VirtualTourScene[] = [
      {
        id: 'villa-courtyard-living',
        title: `${unitLabel} — Ground Courtyard Pavilion`,
        roomLabel: 'Courtyard Living',
        unitCategory: 'Villa',
        imageUrl: PANO_VILLA_COURTYARD,
        initialYawDeg: 0,
        initialPitchDeg: -2,
        description: `Double-height living & dining pavilion opening onto a private reflecting water court. ${facingLabel} · ${areaLabel}.`,
        hotspots: [
          {
            id: 'hs-to-villa-suite',
            label: 'Upper Master Suite',
            detail: 'Ascend to the first-floor master suite and private garden terrace.',
            yawDeg: -72,
            pitchDeg: 6,
            kind: 'navigate',
            targetSceneId: 'villa-master-suite',
          },
          {
            id: 'hs-villa-watercourt',
            label: 'Reflecting Water Court',
            detail: `${facingLabel} indoor-outdoor court with Burma teak louvers and board-formed concrete framing.`,
            yawDeg: 4,
            pitchDeg: -8,
            kind: 'spec',
          },
          {
            id: 'hs-villa-specs',
            label: 'Unit Area & Spec',
            detail: `${areaLabel} · ${villaFeatures || 'Private landscaped setbacks'}`,
            yawDeg: -115,
            pitchDeg: -5,
            kind: 'spec',
          },
        ],
      },
      {
        id: 'villa-master-suite',
        title: `${unitLabel} — Upper Master Suite & Terrace`,
        roomLabel: 'Master Suite & Terrace',
        unitCategory: 'Villa',
        imageUrl: PANO_VILLA_SUITE,
        initialYawDeg: -10,
        initialPitchDeg: 0,
        description: `Upper-level master suite with clerestory canopy views and private outdoor lounge terrace. ${villaFeatures}.`,
        hotspots: [
          {
            id: 'hs-back-to-courtyard',
            label: 'Courtyard Living Level',
            detail: 'Return downstairs to the double-height living pavilion and water court.',
            yawDeg: -158,
            pitchDeg: -6,
            kind: 'navigate',
            targetSceneId: 'villa-courtyard-living',
          },
          {
            id: 'hs-villa-terrace',
            label: 'Private Canopy Terrace',
            detail: `${facingLabel} private sit-out overlooking landscaped villa avenue${
              property.roadWidthsFt?.length
                ? ` (${property.roadWidthsFt.join('/')} ft roads)`
                : ''
            }.`,
            yawDeg: -65,
            pitchDeg: -4,
            kind: 'spec',
          },
        ],
      },
    ];

    if (primaryElevation) {
      scenes.push({
        id: 'villa-elevation-surround',
        title: `${property.title} — Exterior Elevation View`,
        roomLabel: 'Exterior View',
        unitCategory: 'Villa',
        imageUrl: primaryElevation,
        initialYawDeg: 0,
        initialPitchDeg: 0,
        description: `Uploaded architectural facade & site perspective for ${property.title} in ${property.locality}, ${property.city}.`,
        hotspots: [
          {
            id: 'hs-enter-courtyard',
            label: 'Enter Living Pavilion',
            detail: 'Step inside the villa courtyard living space.',
            yawDeg: 0,
            pitchDeg: -2,
            kind: 'navigate',
            targetSceneId: 'villa-courtyard-living',
          },
        ],
      });
    }

    return scenes;
  }

  // Apartment / Penthouse / Mixed-Use
  const towerSummary =
    property.towers.length > 0
      ? `${property.towers[0].name} (${property.towers[0].floors} floors${
          property.towers[0].liftsPerFloor
            ? `, ${property.towers[0].liftsPerFloor} lifts/floor`
            : ''
        })`
      : `${property.totalTowers} Towers · ${property.totalUnits} Units`;

  const scenes: VirtualTourScene[] = [
    {
      id: 'apt-living-dining',
      title: `${unitLabel} — Living & Skyline Dining`,
      roomLabel: 'Living & Dining',
      unitCategory: 'Apartment',
      imageUrl: PANO_APARTMENT_LIVING,
      initialYawDeg: 10,
      initialPitchDeg: -2,
      description: `Open-plan living & dining gallery with full-height acoustic glazing. ${facingLabel} · ${areaLabel}.`,
      hotspots: [
        {
          id: 'hs-to-skydeck',
          label: 'Master Suite & Sky Deck',
          detail: 'Step into the master bedroom suite and wraparound sky balcony.',
          yawDeg: 88,
          pitchDeg: 0,
          kind: 'navigate',
          targetSceneId: 'apt-master-skydeck',
        },
        {
          id: 'hs-apt-glazing',
          label: 'Acoustic Glazing & Facing',
          detail: `${facingLabel} orientation · ${
            selectedConfig?.balconies ?? 2
          } balconies · ${towerSummary}.`,
          yawDeg: -18,
          pitchDeg: 2,
          kind: 'spec',
        },
        {
          id: 'hs-apt-pricing',
          label: 'Unit Area & Pricing',
          detail: `${areaLabel} · ${
            selectedConfig?.priceFormatted || property.priceDisplay
          } all-inclusive.`,
          yawDeg: -102,
          pitchDeg: -6,
          kind: 'spec',
        },
      ],
    },
    {
      id: 'apt-master-skydeck',
      title: `${unitLabel} — Master Suite & Sky Balcony`,
      roomLabel: 'Suite & Sky Deck',
      unitCategory: 'Apartment',
      imageUrl: PANO_APARTMENT_SKYDECK,
      initialYawDeg: 18,
      initialPitchDeg: 0,
      description: `Primary suite opening onto a timber-soffit wraparound sky balcony overlooking ${property.locality}.`,
      hotspots: [
        {
          id: 'hs-back-apt-living',
          label: 'Living & Dining Pavilion',
          detail: 'Return to the main living, dining, and kitchen bar.',
          yawDeg: -115,
          pitchDeg: -2,
          kind: 'navigate',
          targetSceneId: 'apt-living-dining',
        },
        {
          id: 'hs-apt-skydeck-spec',
          label: 'Sky Terrace Exposure',
          detail: `${facingLabel} sky deck with ${
            selectedConfig?.bathrooms ?? 3
          } bathrooms & ${selectedConfig?.balconies ?? 2} balconies across ${property.city}.`,
          yawDeg: 58,
          pitchDeg: -4,
          kind: 'spec',
        },
      ],
    },
  ];

  if (primaryElevation) {
    scenes.push({
      id: 'apt-exterior-elevation',
      title: `${property.title} — Tower Elevation View`,
      roomLabel: 'Tower Exterior',
      unitCategory: 'Apartment',
      imageUrl: primaryElevation,
      initialYawDeg: 0,
      initialPitchDeg: 0,
      description: `Uploaded architectural tower elevation for ${property.title} (${towerSummary}).`,
      hotspots: [
        {
          id: 'hs-enter-apt-living',
          label: 'Enter Unit Living Room',
          detail: 'Step inside the apartment living & dining panorama.',
          yawDeg: 0,
          pitchDeg: 0,
          kind: 'navigate',
          targetSceneId: 'apt-living-dining',
        },
      ],
    });
  }

  return scenes;
}
