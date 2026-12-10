import { PropertyMediaItem, PropertyRecord } from '../types/property';

export interface SamplePropertySeed {
  property: Omit<PropertyRecord, 'createdBy' | 'createdAt' | 'updatedAt'>;
  media: Omit<PropertyMediaItem, 'createdBy' | 'createdAt'>[];
}

export const SAMPLE_BROCHURE_TEXT = `THE MERIDIAN CREST — WATERFRONT RESIDENCES
Developer: Aurelia Urban Developments
RERA ID: PRM/KA/RERA/1251/446/PR/240915/006821
Location: 42 Harbourfront Promenade, Indiranagar East, Bengaluru, Karnataka 560038
Property Type: Apartment
Possession: Under Construction (December 2027)

ARCHITECTURAL OVERVIEW
The Meridian Crest comprises twin 24-storey limestone and double-glazed glass residential towers connected by landscaped sky bridges at levels 10 and 16. Designed for cross-ventilation and unobstructed lakeside views across 6.4 acres of central parkland.

TOWERS & BLOCKS
1. Tower A (Solstice Wing): 24 Floors, 4 Units per Floor, Structure Complete, Handover Dec 2027, Corner sky-deck residences overlooking the waterfront.
2. Tower B (Horizon Wing): 24 Floors, 4 Units per Floor, Facade Work Active, Handover Mar 2028, Direct private lift lobby access to central clubhouse.

UNIT CONFIGURATIONS & FLOOR PLANS
- 2 BHK Courtyard Residence: Carpet Area 980 sq.ft., Super Built-Up Area 1,340 sq.ft., East Facing, 2 Bathrooms, 2 Balconies.
- 3 BHK Corner Waterfront: Carpet Area 1,385 sq.ft., Super Built-Up Area 1,890 sq.ft., North-East Facing, 3 Bathrooms, 2 Balconies.
- 4 BHK Sky Pavilion: Carpet Area 2,040 sq.ft., Super Built-Up Area 2,760 sq.ft., North Facing, 4 Bathrooms, 3 Balconies.

LOCATION HIGHLIGHTS
- Transit: Indiranagar Metro Station — 1.2 km (4 mins drive)
- Tech Hub: Bagmane Constellation Business Park — 3.4 km (10 mins drive)
- Healthcare: Manipal Hospital Old Airport Road — 2.1 km (7 mins drive)
- Education: National Public School — 1.8 km (6 mins drive)
- Retail: 100 Feet Road High Street — 0.9 km (3 mins walk)

AMENITIES
Infinity Rooftop Pool, 28,000 sq.ft. Clubhouse, Sky Bridge Botanical Walk, Indoor Squash Courts, Co-Working Conservatory, EV Fast-Charging Bays, 24/7 Biometric Security.`;

export const SAMPLE_COST_SHEET_TEXT = `THE MERIDIAN CREST — OFFICIAL COST SHEET (Q4 2026)
Currency: INR
Base Rate: ₹11,800 per sq.ft. (Super Built-Up Area)
Floor Rise Charge: ₹45 per sq.ft. per floor from 5th floor upwards
Preferential Location Charge (PLC): ₹250 per sq.ft. for Lakeside & Corner Units
Covered Car Parking: ₹6,50,000 (1 slot for 2/3 BHK) | ₹11,50,000 (2 tandem slots for 4 BHK)
Clubhouse & Infrastructure Fee: ₹4,75,000 one-time
Corpus & Maintenance Advance (24 months): ₹180 per sq.ft.
GST: 5% on total agreement value (non-creditable)
Stamp Duty & Registration: As per Karnataka Govt norms (~6.6% at registration)

ALL-INCLUSIVE PRICE SUMMARY
- 2 BHK Courtyard (1,340 sq.ft.): Base ₹1,58,12,000 | All-Inclusive ₹1,76,50,000 (₹1.76 Cr)
- 3 BHK Corner Waterfront (1,890 sq.ft.): Base ₹2,23,02,000 | All-Inclusive ₹2,48,90,000 (₹2.49 Cr)
- 4 BHK Sky Pavilion (2,760 sq.ft.): Base ₹3,25,68,000 | All-Inclusive ₹3,64,00,000 (₹3.64 Cr)

CONSTRUCTION-LINKED PAYMENT SCHEDULE
1. Booking Token: 10% (On Allotment)
2. Agreement Execution: 10% (Within 30 days)
3. Plinth & Podium Completion: 15% (Milestone)
4. Superstructure 12th Slab: 20% (Milestone)
5. Superstructure Top Slab: 20% (Milestone)
6. Internal Finishing & Flooring: 15% (Milestone)
7. Possession & Handover: 10% (On OC Receipt)`;

export const SAMPLE_PORTFOLIO_SEEDS: SamplePropertySeed[] = [
  {
    property: {
      id: 'meridian-crest-waterfront',
      title: 'The Meridian Crest',
      developer: 'Aurelia Urban Developments',
      propertyType: 'Apartment',
      possessionStatus: 'Under Construction',
      publishStatus: 'published',
      reraId: 'PRM/KA/RERA/1251/446/PR/240915',
      description:
        'Twin 24-storey limestone and glass residential towers connected by landscaped sky bridges, overlooking a landscaped waterfront promenade.',
      address: '42 Harbourfront Promenade, Indiranagar East, Bengaluru 560038',
      locality: 'Indiranagar',
      city: 'Bengaluru',
      lat: 12.9784,
      lng: 77.6408,
      currency: 'INR',
      minPrice: 17650000,
      maxPrice: 36400000,
      priceDisplay: '₹1.76 Cr – ₹3.64 Cr',
      minAreaSqFt: 1340,
      maxAreaSqFt: 2760,
      totalUnits: 192,
      totalTowers: 2,
      coverImage: '/src/assets/images/elevation_skyline_residences_1795283065022.jpg',
      bhkOptions: ['2 BHK', '3 BHK', '4 BHK'],
      towers: [
        {
          name: 'Tower A · Solstice',
          floors: 24,
          unitsPerFloor: 4,
          status: 'Structure Complete',
          completionDate: 'Dec 2027',
          highlights: 'Corner sky-deck residences overlooking waterfront.',
        },
        {
          name: 'Tower B · Horizon',
          floors: 24,
          unitsPerFloor: 4,
          status: 'Facade Work Active',
          completionDate: 'Mar 2028',
          highlights: 'Direct private lift lobby access to clubhouse.',
        },
      ],
      flatConfigs: [
        {
          id: 'mc-2bhk',
          label: '2 BHK Courtyard',
          bhk: '2 BHK',
          carpetAreaSqFt: 980,
          superBuiltUpSqFt: 1340,
          facing: 'East',
          bathrooms: 2,
          balconies: 2,
          basePrice: 15812000,
          allInclusivePrice: 17650000,
          priceFormatted: '₹1.76 Cr',
          floorPlanUrl: '/src/assets/images/floorplan_three_bhk_1795283065210.jpg',
        },
        {
          id: 'mc-3bhk',
          label: '3 BHK Corner Waterfront',
          bhk: '3 BHK',
          carpetAreaSqFt: 1385,
          superBuiltUpSqFt: 1890,
          facing: 'North-East',
          bathrooms: 3,
          balconies: 2,
          basePrice: 22302000,
          allInclusivePrice: 24890000,
          priceFormatted: '₹2.49 Cr',
          floorPlanUrl: '/src/assets/images/floorplan_three_bhk_1795283065210.jpg',
        },
        {
          id: 'mc-4bhk',
          label: '4 BHK Sky Pavilion',
          bhk: '4 BHK',
          carpetAreaSqFt: 2040,
          superBuiltUpSqFt: 2760,
          facing: 'North',
          bathrooms: 4,
          balconies: 3,
          basePrice: 32568000,
          allInclusivePrice: 36400000,
          priceFormatted: '₹3.64 Cr',
          floorPlanUrl: '/src/assets/images/floorplan_three_bhk_1795283065210.jpg',
        },
      ],
      costSheet: {
        baseRatePerSqFt: '₹11,800 / sq.ft.',
        floorRiseCharge: '₹45 / sq.ft. per floor (5th floor+)',
        plcNotes: '₹250 / sq.ft. for lakeside & corner exposures',
        carParkingFee: '₹6,50,000 per covered bay',
        clubhouseFee: '₹4,75,000 one-time membership',
        gstNotes: '5% GST on agreement value',
        stampDutyNotes: '~6.6% on registration as per state norms',
        otherCharges: 'Corpus & 24-month advance maintenance at ₹180 / sq.ft.',
        paymentSchedule: [
          { milestone: 'Booking & Allotment', percentage: '10%', notes: 'On unit reservation' },
          { milestone: 'Agreement Execution', percentage: '10%', notes: 'Within 30 days' },
          { milestone: 'Plinth & Podium', percentage: '15%', notes: 'On podium slab completion' },
          { milestone: '12th Floor Slab', percentage: '20%', notes: 'Structural milestone' },
          { milestone: 'Top Terrace Slab', percentage: '20%', notes: 'Superstructure complete' },
          { milestone: 'Interior Finishing', percentage: '15%', notes: 'Flooring & MEP fixturing' },
          { milestone: 'Possession & OC', percentage: '10%', notes: 'On occupancy certificate' },
        ],
      },
      locationHighlights: [
        { category: 'Transit', name: 'Indiranagar Metro Station', distance: '1.2 km', travelTime: '4 mins' },
        { category: 'Tech Hub', name: 'Bagmane Constellation Park', distance: '3.4 km', travelTime: '10 mins' },
        { category: 'Healthcare', name: 'Manipal Hospital', distance: '2.1 km', travelTime: '7 mins' },
        { category: 'Education', name: 'National Public School', distance: '1.8 km', travelTime: '6 mins' },
      ],
      amenities: [
        'Temperature-Controlled Lap Pool',
        'Squash & Padel Courts',
        'Lakeside Jogging Track',
        'EV Charging Bays',
        'Children Adventure Play Lawn',
        '28,000 sq.ft. Clubhouse',
        'Co-Working Conservatory',
        'Private Preview Theatre',
        'Banquet & Party Hall',
        'Infinity Rooftop Pool',
        'Sky Bridge Walk',
        'Stargazing Sky Deck',
        'Sky Yoga & Meditation Terrace',
        'Spa, Sauna & Steam',
        'Panoramic Gymnasium',
      ],
      categorizedAmenities: {
        outdoor: [
          'Temperature-Controlled Lap Pool',
          'Squash & Padel Courts',
          'Lakeside Jogging Track',
          'EV Charging Bays',
          'Children Adventure Play Lawn',
        ],
        indoorClubhouse: [
          '28,000 sq.ft. Clubhouse',
          'Co-Working Conservatory',
          'Private Preview Theatre',
          'Banquet & Party Hall',
        ],
        rooftop: [
          'Infinity Rooftop Pool',
          'Sky Bridge Walk',
          'Stargazing Sky Deck',
        ],
        wellness: [
          'Sky Yoga & Meditation Terrace',
          'Spa, Sauna & Steam',
          'Panoramic Gymnasium',
        ],
      },
      specifications: [
        {
          category: 'Structure',
          details: 'RCC shear-wall seismic zone II compliant superstructure with engineered concrete blocks.',
        },
        {
          category: 'Flooring & Dado',
          details: '1200×1200 mm Italian marble-finish vitrified tiles in living/dining; engineered wood in master bedroom; anti-skid tiles in balconies & baths.',
        },
        {
          category: 'Doors & Windows',
          details: '8 ft engineered teakwood main door frame with biometric lock; anodized UPVC 3-track acoustic glazed windows with mosquito mesh.',
        },
        {
          category: 'Kitchen & Utility',
          details: 'Provision for modular island kitchen, piped gas, RO purifier, chimney exhaust & dedicated dishwasher/washing machine points.',
        },
        {
          category: 'Toilets & Sanitary',
          details: 'Wall-mounted concealed-cistern EWCs and rain-shower CP fittings by Kohler / Grohe with solar hot-water line in master bath.',
        },
        {
          category: 'Electrical & Power Backup',
          details: 'Fire-retardant concealed copper wiring (Finolex), Schneider modular switches, 100% DG backup & EV charger conduit per bay.',
        },
        {
          category: 'Elevators & Security',
          details: 'High-speed Mitsubishi automatic passenger & service lifts with ARD; 24×7 CCTV, video door phone & boom-barrier RFID access.',
        },
      ],
      paymentPlans: ['20:80', '10:80:10', 'Flexible'],
      approvedBanks: ['ICICI Bank', 'SBI', 'Axis Bank', 'Kotak Mahindra Bank', 'HDFC Bank'],
      builderExperienceYears: 14,
      builderLocations: ['Bengaluru', 'Hyderabad'],
      builderAbout:
        'Aurelia Urban Developments specializes in high-density waterfront residential towers and transit-oriented urban neighborhoods across South India, pairing stone-and-glass facades with transparent milestone schedules and tier-1 bank APF approvals.',
      brochureFileName: 'Meridian_Crest_Brochure.pdf',
      costSheetFileName: 'Meridian_Crest_Cost_Sheet_Q4.xlsx',
      pros: [
        'Developed by Aurelia Urban Developments with a strong RERA delivery track record and tier-1 bank APF approvals.',
        'Generously proportioned 2, 3, and 4 BHK layouts connected via landscaped sky bridges across 6.4 acres of central parkland.',
        'Walking distance to Indiranagar Metro Station and major East Bengaluru business corridors.',
      ],
      cons: [
        'Under construction with scheduled handover in Dec 2027 – Mar 2028; not suited for buyers seeking immediate possession.',
        'Higher floor-rise and lakeside PLC charges apply on waterfront-facing stacks above the 5th floor.',
      ],
      faqs: [
        {
          id: 'sample-flat-visit',
          question: 'Can I visit the sample flat of The Meridian Crest?',
          answer: 'Yes, the fully furnished 3 BHK Corner Waterfront experience suite at The Meridian Crest is open daily from 10:00 AM to 6:30 PM by prior appointment.',
          source: 'admin',
        },
        {
          id: 'litigation-status',
          question: 'Is there any litigation against The Meridian Crest?',
          answer: 'No. The project carries clear marketable freehold title with zero pending litigation as verified in RERA disclosures.',
          source: 'admin',
        },
        {
          id: 'monthly-maintenance',
          question: 'What are the monthly maintenance charges for The Meridian Crest?',
          answer: 'Indicative monthly maintenance is ₹5.25 per sq.ft. (with 24 months advance collected in the initial cost sheet corpus).',
          source: 'admin',
        },
        {
          id: 'cc-oc-approvals',
          question: 'Does The Meridian Crest have CC and OC approvals?',
          answer: 'Commencement Certificate (CC) and BBMP plan sanction are approved. Occupancy Certificate (OC) will be applied for prior to Tower A handover in Dec 2027.',
          source: 'admin',
        },
      ],
    },
    media: [
      {
        propertyId: 'meridian-crest-waterfront',
        publishStatus: 'published',
        category: 'elevation',
        title: 'Twin Towers Golden Hour Elevation',
        imageUrl: '/src/assets/images/elevation_skyline_residences_1795283065022.jpg',
        sortOrder: 0,
      },
      {
        propertyId: 'meridian-crest-waterfront',
        publishStatus: 'published',
        category: 'layout',
        title: 'Master Site Plan & Central Parkland',
        imageUrl: '/src/assets/images/master_layout_plan_1795283064321.jpg',
        sortOrder: 1,
      },
      {
        propertyId: 'meridian-crest-waterfront',
        publishStatus: 'published',
        category: 'floor_plan',
        title: '3 BHK Corner Waterfront Floor Plan',
        flatConfigLabel: '3 BHK Corner Waterfront',
        imageUrl: '/src/assets/images/floorplan_three_bhk_1795283065210.jpg',
        sortOrder: 2,
      },
    ],
  },
  {
    property: {
      id: 'solis-courtyard-enclave',
      title: 'Solis Courtyard Enclave',
      developer: 'Vanguard Habitat Collective',
      propertyType: 'Villa',
      possessionStatus: 'Ready to Move',
      publishStatus: 'published',
      reraId: 'PRM/KA/RERA/1251/310/PR/220410',
      description:
        'Low-rise architectural courtyard villas crafted in board-formed concrete and Burma teak louvers around a central reflecting water court.',
      address: '18 Whitefield Golf Links Road, Whitefield, Bengaluru 560066',
      locality: 'Whitefield',
      city: 'Bengaluru',
      lat: 12.9698,
      lng: 77.7499,
      currency: 'INR',
      minPrice: 32500000,
      maxPrice: 44800000,
      priceDisplay: '₹3.25 Cr – ₹4.48 Cr',
      minAreaSqFt: 2650,
      maxAreaSqFt: 3680,
      totalUnits: 44,
      totalTowers: 4,
      coverImage: '/src/assets/images/elevation_courtyard_villas_1795283064609.jpg',
      bhkOptions: ['3 BHK', '4 BHK'],
      towers: [
        {
          name: 'Cluster East · Water Court',
          floors: 3,
          unitsPerFloor: 4,
          status: 'Ready to Move',
          completionDate: 'OC Received',
          highlights: 'Direct step-out access to reflecting pool garden.',
        },
        {
          name: 'Cluster West · Canopy Walk',
          floors: 3,
          unitsPerFloor: 4,
          status: 'Ready to Move',
          completionDate: 'OC Received',
          highlights: 'Private terrace decks shaded by native rain trees.',
        },
      ],
      flatConfigs: [
        {
          id: 'sc-3bhk-villa',
          label: '3 BHK Courtyard Villa',
          bhk: '3 BHK',
          carpetAreaSqFt: 2120,
          superBuiltUpSqFt: 2650,
          facing: 'East',
          bathrooms: 3,
          balconies: 3,
          basePrice: 30200000,
          allInclusivePrice: 32500000,
          priceFormatted: '₹3.25 Cr',
          floorPlanUrl: '/src/assets/images/floorplan_three_bhk_1795283065210.jpg',
        },
        {
          id: 'sc-4bhk-villa',
          label: '4 BHK Corner Pavilion Villa',
          bhk: '4 BHK',
          carpetAreaSqFt: 2940,
          superBuiltUpSqFt: 3680,
          facing: 'North-East',
          bathrooms: 4,
          balconies: 4,
          basePrice: 41600000,
          allInclusivePrice: 44800000,
          priceFormatted: '₹4.48 Cr',
          floorPlanUrl: '/src/assets/images/floorplan_three_bhk_1795283065210.jpg',
        },
      ],
      costSheet: {
        baseRatePerSqFt: '₹11,400 / sq.ft.',
        floorRiseCharge: 'Not applicable (low-rise enclave)',
        plcNotes: '₹300 / sq.ft. for central water-court frontage',
        carParkingFee: 'Included (2 private covered bays)',
        clubhouseFee: '₹5,50,000 lifetime club & spa access',
        gstNotes: 'Exempt (Occupancy Certificate received)',
        stampDutyNotes: '6.6% stamp duty & registration',
        otherCharges: 'Sinking fund ₹200 / sq.ft.',
        paymentSchedule: [
          { milestone: 'Booking Amount', percentage: '15%', notes: 'On unit selection' },
          { milestone: 'Sale Deed & Handover', percentage: '85%', notes: 'Within 45 days (Ready to Move)' },
        ],
      },
      locationHighlights: [
        { category: 'Tech Hub', name: 'ITPL & Brigade Tech Gardens', distance: '2.3 km', travelTime: '8 mins' },
        { category: 'Transit', name: 'Kadugodi Metro Station', distance: '2.9 km', travelTime: '9 mins' },
        { category: 'Education', name: 'Inventure Academy', distance: '5.5 km', travelTime: '14 mins' },
        { category: 'Healthcare', name: 'Vydehi Super Specialty', distance: '2.5 km', travelTime: '8 mins' },
      ],
      amenities: [
        'Reflecting Water Court',
        'Organic Kitchen Garden',
        'Private EV Chargers',
        'Avenue Tree Boulevard',
        'Teak Timber Clubhouse',
        'Library & Reading Lounge',
        'Indoor Badminton Court',
        'Lap Pool & Cold Plunge',
        'Boutique Spa & Steam Suite',
        'Courtyard Yoga Pavilion',
      ],
      categorizedAmenities: {
        outdoor: [
          'Reflecting Water Court',
          'Organic Kitchen Garden',
          'Private EV Chargers',
          'Avenue Tree Boulevard',
        ],
        indoorClubhouse: [
          'Teak Timber Clubhouse',
          'Library & Reading Lounge',
          'Indoor Badminton Court',
        ],
        wellness: [
          'Lap Pool & Cold Plunge',
          'Boutique Spa & Steam Suite',
          'Courtyard Yoga Pavilion',
        ],
      },
      specifications: [
        {
          category: 'Structure',
          details: 'Low-rise reinforced RCC frame with Porotherm thermal-insulating clay masonry walls.',
        },
        {
          category: 'Flooring',
          details: 'Hand-honed Kota & crema marfil stone in living courts; Burmese teak finish wood in private suites.',
        },
        {
          category: 'Doors & Windows',
          details: 'Seasoned Burma teak main entrance doors; double-glazed architectural timber-clad UPVC windows.',
        },
        {
          category: 'Bathrooms & Wellness',
          details: 'TOTO sanitary ware, Hansgrohe thermostatic mixers & private rainwater harvesting greywater recycling.',
        },
        {
          category: 'Sustainability & Power',
          details: '3 kW rooftop solar readiness per villa, 100% DG backup & dual dedicated EV charging spurs.',
        },
      ],
      paymentPlans: ['OTP', '50:50', 'Flexible'],
      approvedBanks: ['HDFC Bank', 'ICICI Bank', 'SBI', 'Citibank', 'Axis Bank'],
      builderExperienceYears: 11,
      builderLocations: ['Bengaluru', 'Pune'],
      builderAbout:
        'Vanguard Habitat Collective crafts low-rise courtyard communities and boutique villa enclaves centered around sustainable timber architecture, rainwater retention courts, and ready-to-occupy handover quality.',
      brochureFileName: 'Solis_Courtyard_Brochure.pdf',
      costSheetFileName: 'Solis_Ready_Inventory_Cost_Sheet.pdf',
      pros: [
        'Ready-to-Move enclave with Occupancy Certificate (OC) received and 5% GST exemption on completed inventory.',
        'Low-density 44-villa community featuring private water-court gardens and 2 covered car parking bays included.',
      ],
      cons: [
        'Boutique low-rise layout with limited 44-unit inventory; remaining units are concentrated in higher ticket sizes above ₹3.25 Cr.',
        'Peak-hour traffic along Whitefield Golf Links approach road can extend metro commute times.',
      ],
      faqs: [
        {
          id: 'sample-flat-visit',
          question: 'Can I visit the model villa of Solis Courtyard Enclave?',
          answer: 'Yes, actual ready villas in both East and West clusters are open for guided walkthroughs Monday through Sunday.',
          source: 'admin',
        },
        {
          id: 'cc-oc-approvals',
          question: 'Does Solis Courtyard Enclave have CC and OC approvals?',
          answer: 'Yes, both Commencement Certificate (CC) and final Occupancy Certificate (OC) have been received for all 44 villas.',
          source: 'admin',
        },
        {
          id: 'litigation-status',
          question: 'Is there any litigation against Solis Courtyard Enclave?',
          answer: 'No pending legal disputes or encumbrances; A-Khata and clear title deeds are ready for immediate registration.',
          source: 'admin',
        },
      ],
    },
    media: [
      {
        propertyId: 'solis-courtyard-enclave',
        publishStatus: 'published',
        category: 'elevation',
        title: 'Reflecting Water Court & Teak Facade',
        imageUrl: '/src/assets/images/elevation_courtyard_villas_1795283064609.jpg',
        sortOrder: 0,
      },
      {
        propertyId: 'solis-courtyard-enclave',
        publishStatus: 'published',
        category: 'layout',
        title: 'Enclave Site Layout',
        imageUrl: '/src/assets/images/master_layout_plan_1795283064321.jpg',
        sortOrder: 1,
      },
      {
        propertyId: 'solis-courtyard-enclave',
        publishStatus: 'published',
        category: 'floor_plan',
        title: '3 BHK Courtyard Villa Floor Plan',
        flatConfigLabel: '3 BHK Courtyard Villa',
        imageUrl: '/src/assets/images/floorplan_three_bhk_1795283065210.jpg',
        sortOrder: 2,
      },
    ],
  },
  {
    property: {
      id: 'kensington-atrium-heights',
      title: 'Kensington Atrium Heights',
      developer: 'Crestline Architectural Estates',
      propertyType: 'Penthouse',
      possessionStatus: 'New Launch',
      publishStatus: 'published',
      reraId: 'PRM/KA/RERA/1251/446/PR/260118',
      description:
        'Boutique high-rise residences in Sadashivanagar featuring double-height corner terraces, acoustic glazing, and a 4-tower central park.',
      address: '9 Sankey Tank Crescent, Sadashivanagar, Bengaluru 560080',
      locality: 'Sadashivanagar',
      city: 'Bengaluru',
      lat: 13.0068,
      lng: 77.5813,
      currency: 'INR',
      minPrice: 28900000,
      maxPrice: 54500000,
      priceDisplay: '₹2.89 Cr – ₹5.45 Cr',
      minAreaSqFt: 1960,
      maxAreaSqFt: 3820,
      totalUnits: 128,
      totalTowers: 4,
      coverImage: '/src/assets/images/elevation_skyline_residences_1795283065022.jpg',
      bhkOptions: ['3 BHK', '4 BHK'],
      towers: [
        {
          name: 'North Atrium Tower',
          floors: 18,
          unitsPerFloor: 2,
          status: 'Excavation Complete',
          completionDate: 'Jun 2029',
          highlights: '2 residences per floor with private foyer.',
        },
        {
          name: 'South Park Tower',
          floors: 18,
          unitsPerFloor: 2,
          status: 'New Launch',
          completionDate: 'Sep 2029',
          highlights: 'Unobstructed Sankey Tank canopy views.',
        },
      ],
      flatConfigs: [
        {
          id: 'ka-3bhk',
          label: '3 BHK Parkside Suite',
          bhk: '3 BHK',
          carpetAreaSqFt: 1490,
          superBuiltUpSqFt: 1960,
          facing: 'North',
          bathrooms: 3,
          balconies: 2,
          basePrice: 26200000,
          allInclusivePrice: 28900000,
          priceFormatted: '₹2.89 Cr',
          floorPlanUrl: '/src/assets/images/floorplan_three_bhk_1795283065210.jpg',
        },
        {
          id: 'ka-4bhk-ph',
          label: '4 BHK Duplex Penthouse',
          bhk: '4 BHK',
          carpetAreaSqFt: 2980,
          superBuiltUpSqFt: 3820,
          facing: 'East',
          bathrooms: 5,
          balconies: 4,
          basePrice: 49800000,
          allInclusivePrice: 54500000,
          priceFormatted: '₹5.45 Cr',
          floorPlanUrl: '/src/assets/images/floorplan_three_bhk_1795283065210.jpg',
        },
      ],
      costSheet: {
        baseRatePerSqFt: '₹13,400 / sq.ft.',
        floorRiseCharge: '₹60 / sq.ft. per floor (4th floor+)',
        plcNotes: '₹350 / sq.ft. for Sankey Lake view',
        carParkingFee: '₹8,00,000 per bay',
        clubhouseFee: '₹6,00,000 one-time',
        gstNotes: '5% GST applicable',
        stampDutyNotes: 'As per Karnataka Govt schedule',
        otherCharges: 'Legal & Documentation ₹75,000',
        paymentSchedule: [
          { milestone: 'Launch Booking', percentage: '10%', notes: 'EOI conversion' },
          { milestone: 'RERA Agreement', percentage: '15%', notes: 'Within 45 days' },
          { milestone: 'Foundation & Podium', percentage: '20%', notes: 'Milestone' },
          { milestone: 'Superstructure', percentage: '35%', notes: 'Progressive slabs' },
          { milestone: 'Handover & OC', percentage: '20%', notes: 'On completion' },
        ],
      },
      locationHighlights: [
        { category: 'Leisure', name: 'Sankey Tank Park', distance: '0.4 km', travelTime: '2 mins walk' },
        { category: 'Education', name: 'IISc Campus', distance: '1.5 km', travelTime: '5 mins' },
        { category: 'Transit', name: 'Mantri Square Metro', distance: '2.8 km', travelTime: '8 mins' },
        { category: 'Healthcare', name: 'Ramaiah Memorial Hospital', distance: '2.2 km', travelTime: '7 mins' },
      ],
      amenities: [
        'Central Botanical Park',
        'Multi-Sport Floodlit Court',
        'Children Sensory Play Zone',
        'Concierge Desk & Private Lift Lobby',
        'Acoustic Double-Glazed Lounge',
        'Billiards & Private Dining Room',
        'Stilt Senior Citizen Sit-Out',
        'Stilt Co-Working & Study Pods',
        'Sky Terrace Observation Deck',
        'Temperature-Controlled Pool',
        'Pilates & Strength Studio',
      ],
      categorizedAmenities: {
        outdoor: [
          'Central Botanical Park',
          'Multi-Sport Floodlit Court',
          'Children Sensory Play Zone',
        ],
        indoorClubhouse: [
          'Concierge Desk & Private Lift Lobby',
          'Acoustic Double-Glazed Lounge',
          'Billiards & Private Dining Room',
        ],
        stilt: [
          'Stilt Senior Citizen Sit-Out',
          'Stilt Co-Working & Study Pods',
        ],
        rooftop: ['Sky Terrace Observation Deck'],
        wellness: ['Temperature-Controlled Pool', 'Pilates & Strength Studio'],
      },
      specifications: [
        {
          category: 'Structure & Facade',
          details: 'Mivan aluminium formwork shear-wall structure with double-glazed acoustic curtain walling.',
        },
        {
          category: 'Flooring & Finishes',
          details: 'Imported large-format marble slabs in living & dining; natural oak planks in bedrooms.',
        },
        {
          category: 'Smart Home & Electrical',
          details: 'KNX home automation pre-wiring, VRV central air-conditioning provision & 100% power backup.',
        },
        {
          category: 'Elevators & Access',
          details: 'Keycard-controlled private elevator foyers opening directly into each residence.',
        },
      ],
      paymentPlans: ['20:80', 'No Pre-EMI', '1% Monthly', 'Flexible'],
      approvedBanks: ['ICICI Bank', 'Kotak Mahindra Bank', 'Axis Bank', 'HDFC Bank', 'SBI'],
      builderExperienceYears: 16,
      builderLocations: ['Bengaluru', 'Mumbai', 'Pune'],
      builderAbout:
        'Crestline Architectural Estates develops low-density luxury high-rises and duplex sky residences in prime central neighbourhoods, engineered with acoustic double glazing, private lift lobbies, and full RERA escrow compliance.',
      brochureFileName: 'Kensington_Atrium_Brochure.pdf',
      costSheetFileName: 'Kensington_Launch_Cost_Sheet.csv',
      pros: [
        'Prime Sadashivanagar address steps away from Sankey Tank Park with only 2 private-foyer residences per floor.',
        'Flexible launch payment plans including 20:80 and No Pre-EMI options backed by Crestline Architectural Estates.',
      ],
      cons: [
        'New Launch stage (Jun–Sep 2029 possession), requiring a longer 3+ year horizon before handover.',
        'Entry ticket price starts at ₹2.89 Cr, positioning the project purely in the ultra-luxury bracket.',
      ],
      faqs: [
        {
          id: 'sample-flat-visit',
          question: 'Can I visit the sample flat of Kensington Atrium Heights?',
          answer: 'The on-site experience gallery and Sankey view simulation deck are open by appointment; the full-scale mock residence is slated to open next quarter.',
          source: 'admin',
        },
        {
          id: 'minimum-down-payment',
          question: 'What is the minimum down payment required for Kensington Atrium Heights?',
          answer: 'Launch allotment requires a 10% booking token followed by 15% on RERA agreement execution within 45 days (or 20% upfront under the 20:80 plan).',
          source: 'admin',
        },
      ],
    },
    media: [
      {
        propertyId: 'kensington-atrium-heights',
        publishStatus: 'published',
        category: 'elevation',
        title: 'Atrium Heights Tower Elevation',
        imageUrl: '/src/assets/images/elevation_skyline_residences_1795283065022.jpg',
        sortOrder: 0,
      },
      {
        propertyId: 'kensington-atrium-heights',
        publishStatus: 'published',
        category: 'layout',
        title: 'Four-Tower Master Site Plan',
        imageUrl: '/src/assets/images/master_layout_plan_1795283064321.jpg',
        sortOrder: 1,
      },
      {
        propertyId: 'kensington-atrium-heights',
        publishStatus: 'published',
        category: 'floor_plan',
        title: '3 BHK Parkside Suite Plan',
        flatConfigLabel: '3 BHK Parkside Suite',
        imageUrl: '/src/assets/images/floorplan_three_bhk_1795283065210.jpg',
        sortOrder: 2,
      },
    ],
  },
];
