import { PropertyRecord } from '../types/property';

export type ReraFormatStatus = 'valid' | 'warning' | 'missing' | 'invalid';

export interface ReraSegment {
  label: string;
  value: string;
}

export interface ReraValidationResult {
  normalizedId: string;
  status: ReraFormatStatus;
  authorityShort: string;
  authorityName: string;
  stateName: string;
  portalUrl: string;
  message: string;
  segments: ReraSegment[];
  cityMismatch: boolean;
}

interface AuthorityRule {
  short: string;
  name: string;
  state: string;
  portalUrl: string;
  cities: string[];
  match: (id: string) => ReraSegment[] | null;
}

const DISTRICT_LABELS_TS: Record<string, string> = {
  '024': 'Rangareddy',
  '022': 'Medchal-Malkajgiri',
  '025': 'Sangareddy',
  '023': 'Hyderabad',
  '021': 'Vikarabad',
  '011': 'Guntur / AP Capital Region',
  '031': 'Visakhapatnam',
};

const DISTRICT_LABELS_KA: Record<string, string> = {
  '1251': 'Bengaluru Urban',
  '1250': 'Bengaluru Rural',
  '1252': 'Mysuru',
  '1253': 'Dakshina Kannada (Mangaluru)',
  '1254': 'Dharwad / Hubballi',
};

const AUTHORITY_RULES: AuthorityRule[] = [
  {
    short: 'KRERA',
    name: 'Karnataka RERA',
    state: 'Karnataka',
    portalUrl: 'https://rera.karnataka.gov.in/viewAllProjects',
    cities: ['bengaluru', 'bangalore', 'mysuru', 'mysore', 'mangaluru', 'mangalore', 'hubballi', 'belagavi'],
    match: (id: string) => {
      // Examples:
      // PRM/KA/RERA/1251/446/PR/240118/006542
      // PRM/KA/RERA/1251/310/2026
      // ACK/KA/RERA/1251/446/PR/210315/001234
      const fullMatch = id.match(
        /^(PRM|ACK|AGT)\/KA\/RERA\/(\d{4})\/(\d{3,4})\/(?:([A-Z]{2})\/)?(\d{4,8})(?:\/([A-Z0-9]+))?$/
      );
      if (fullMatch) {
        const prefixMap: Record<string, string> = {
          PRM: 'Project Registration',
          ACK: 'Acknowledgement',
          AGT: 'Agent Registration',
        };
        const segs: ReraSegment[] = [
          { label: 'Category', value: prefixMap[fullMatch[1]] || fullMatch[1] },
          {
            label: 'District Code',
            value: DISTRICT_LABELS_KA[fullMatch[2]]
              ? `${fullMatch[2]} (${DISTRICT_LABELS_KA[fullMatch[2]]})`
              : fullMatch[2],
          },
          { label: 'Taluk / Sub-Zone', value: fullMatch[3] },
          { label: 'Date / Year Token', value: fullMatch[5] },
        ];
        if (fullMatch[6]) segs.push({ label: 'Serial', value: fullMatch[6] });
        return segs;
      }
      if (/^(PRM|ACK|RERA)\/KA\/RERA\/[A-Z0-9\/\-]{4,}$/.test(id)) {
        return [{ label: 'Authority Prefix', value: 'KRERA Slash Registry' }];
      }
      return null;
    },
  },
  {
    short: 'TGRERA',
    name: 'Telangana RERA',
    state: 'Telangana',
    portalUrl: 'https://rerait.telangana.gov.in/SearchList/Search',
    cities: ['hyderabad', 'secunderabad', 'warangal', 'rangareddy', 'mokila', 'kokapet', 'narsingi', 'tellapur'],
    match: (id: string) => {
      // Official format: P02400001234 (P + 3-digit district + 8 digits = 12 chars)
      const std = id.match(/^P(02\d)(\d{8})$/);
      if (std) {
        return [
          { label: 'Category', value: 'Project Registration (P)' },
          {
            label: 'District Code',
            value: DISTRICT_LABELS_TS[std[1]]
              ? `${std[1]} (${DISTRICT_LABELS_TS[std[1]]})`
              : std[1],
          },
          { label: 'Registration Serial', value: std[2] },
        ];
      }
      if (/^(TG|TS)\/?RERA\/?[A-Z0-9\/\-]{4,}$/.test(id)) {
        return [{ label: 'Authority Prefix', value: 'Telangana RERA' }];
      }
      return null;
    },
  },
  {
    short: 'MahaRERA',
    name: 'Maharashtra RERA',
    state: 'Maharashtra',
    portalUrl: 'https://maharerait.mahaonline.gov.in/SearchList/Search',
    cities: ['mumbai', 'pune', 'thane', 'navi mumbai', 'nagpur', 'nashik', 'aurangabad'],
    match: (id: string) => {
      // Official format: P51800012345 (P + 3-digit district code 5xx + 8 digits)
      const m = id.match(/^P(5\d{2})(\d{8})$/);
      if (m) {
        return [
          { label: 'Category', value: 'Project Registration (P)' },
          { label: 'District Code', value: m[1] },
          { label: 'Serial', value: m[2] },
        ];
      }
      return null;
    },
  },
  {
    short: 'APRERA',
    name: 'Andhra Pradesh RERA',
    state: 'Andhra Pradesh',
    portalUrl: 'https://rera.ap.gov.in/RERA/Views/PublicInterface/ProjectSearch.aspx',
    cities: ['vijayawada', 'visakhapatnam', 'vizag', 'amaravati', 'tirupati', 'guntur'],
    match: (id: string) => {
      const m = id.match(/^P(0[134]\d)(\d{7,9})$/);
      if (m) {
        return [
          { label: 'Category', value: 'Project Registration (P)' },
          { label: 'District Code', value: m[1] },
          { label: 'Serial', value: m[2] },
        ];
      }
      if (/^AP\/?RERA\/?[A-Z0-9\/\-]{4,}$/.test(id)) {
        return [{ label: 'Authority Prefix', value: 'AP RERA' }];
      }
      return null;
    },
  },
  {
    short: 'TNRERA',
    name: 'Tamil Nadu RERA',
    state: 'Tamil Nadu',
    portalUrl: 'https://www.tnrera.in/reg_projects_tamilnadu.php',
    cities: ['chennai', 'coimbatore', 'madurai', 'trichy', 'kanchipuram', 'chengalpattu'],
    match: (id: string) => {
      // Official format: TN/29/Building/0123/2023 or TN/01/Layout/0045/2024
      const m = id.match(/^TN\/(\d{1,3})\/(BUILDING|LAYOUT|REGULARISATION)\/(\d{1,5})\/(20\d{2})$/i);
      if (m) {
        return [
          { label: 'District Code', value: m[1] },
          { label: 'Asset Category', value: m[2] },
          { label: 'Serial', value: m[3] },
          { label: 'Year', value: m[4] },
        ];
      }
      if (/^TN\/RERA\/[A-Z0-9\/\-]{4,}$/.test(id)) {
        return [{ label: 'Authority Prefix', value: 'Tamil Nadu RERA' }];
      }
      return null;
    },
  },
  {
    short: 'GujRERA',
    name: 'Gujarat RERA',
    state: 'Gujarat',
    portalUrl: 'https://gujrera.gujarat.gov.in/',
    cities: ['ahmedabad', 'surat', 'vadodara', 'gandhinagar', 'rajkot'],
    match: (id: string) => {
      // Official format: PR/GJ/AHMEDABAD/AHMEDABAD CITY/AUDA/RAA12345/010124
      const m = id.match(/^PR\/GJ\/([A-Z0-9\s\-]+)\/.+\/([A-Z0-9]+)\/(\d{6})$/);
      if (m) {
        return [
          { label: 'District', value: m[1] },
          { label: 'Registration Code', value: m[2] },
          { label: 'Issue Date', value: m[3] },
        ];
      }
      if (/^PR\/GJ\/[A-Z0-9\/\-\s]{6,}$/.test(id)) {
        return [{ label: 'Authority Prefix', value: 'GujRERA Registry' }];
      }
      return null;
    },
  },
  {
    short: 'UPRERA',
    name: 'Uttar Pradesh RERA',
    state: 'Uttar Pradesh',
    portalUrl: 'https://www.up-rera.in/projects',
    cities: ['noida', 'greater noida', 'lucknow', 'ghaziabad', 'kanpur', 'agra'],
    match: (id: string) => {
      const m = id.match(/^UPRERA(PRJ|PRM|AGT)(\d{5,8})$/);
      if (m) {
        return [
          { label: 'Registration Type', value: m[1] === 'PRJ' ? 'Project' : m[1] },
          { label: 'Serial', value: m[2] },
        ];
      }
      return null;
    },
  },
  {
    short: 'HRERA',
    name: 'Haryana RERA',
    state: 'Haryana',
    portalUrl: 'https://haryanarera.gov.in/',
    cities: ['gurugram', 'gurgaon', 'faridabad', 'panchkula', 'sonipat'],
    match: (id: string) => {
      const m = id.match(/^(?:RC\/REP\/HARERA\/(GGM|PKL)\/(\d+)\/(\d+)\/(20\d{2})|HRERA-(GGM|PKL)-[A-Z0-9\-]+)$/);
      if (m) {
        return [
          { label: 'Bench', value: m[1] || m[5] || 'HARERA' },
          ...(m[4] ? [{ label: 'Year', value: m[4] }] : []),
        ];
      }
      return null;
    },
  },
  {
    short: 'RAJ-RERA',
    name: 'Rajasthan RERA',
    state: 'Rajasthan',
    portalUrl: 'https://rera.rajasthan.gov.in/',
    cities: ['jaipur', 'udaipur', 'jodhpur', 'kota'],
    match: (id: string) => {
      const m = id.match(/^RAJ\/P\/(20\d{2})\/(\d{3,6})$/);
      if (m) {
        return [
          { label: 'Year', value: m[1] },
          { label: 'Serial', value: m[2] },
        ];
      }
      return null;
    },
  },
  {
    short: 'K-RERA',
    name: 'Kerala RERA',
    state: 'Kerala',
    portalUrl: 'https://rera.kerala.gov.in/',
    cities: ['kochi', 'ernakulam', 'thiruvananthapuram', 'trivandrum', 'kozhikode'],
    match: (id: string) => {
      const m = id.match(/^K-RERA\/PRJ\/([A-Z]{2,4})\/(\d+)\/(20\d{2})$/);
      if (m) {
        return [
          { label: 'District', value: m[1] },
          { label: 'Serial', value: m[2] },
          { label: 'Year', value: m[3] },
        ];
      }
      return null;
    },
  },
  {
    short: 'DLRERA',
    name: 'Delhi RERA',
    state: 'Delhi NCR',
    portalUrl: 'https://rera.delhi.gov.in/',
    cities: ['delhi', 'new delhi'],
    match: (id: string) => {
      const m = id.match(/^DLRERA(20\d{2})P(\d{4,6})$/);
      if (m) {
        return [
          { label: 'Year', value: m[1] },
          { label: 'Serial', value: m[2] },
        ];
      }
      return null;
    },
  },
];

export function getSuggestedPortalForCity(city?: string): {
  authorityShort: string;
  portalUrl: string;
} {
  const c = (city || '').trim().toLowerCase();
  if (c) {
    const found = AUTHORITY_RULES.find((r) =>
      r.cities.some((alias) => c.includes(alias) || alias.includes(c))
    );
    if (found) {
      return { authorityShort: found.short, portalUrl: found.portalUrl };
    }
  }
  return {
    authorityShort: 'RERA',
    portalUrl: 'https://rera.karnataka.gov.in/viewAllProjects',
  };
}

export function validateReraNumber(
  rawReraId: string | undefined,
  projectCity?: string
): ReraValidationResult {
  const normalizedId = (rawReraId || '').trim().toUpperCase().replace(/\s+/g, ' ');
  const cityLower = (projectCity || '').trim().toLowerCase();

  if (!normalizedId) {
    const suggested = getSuggestedPortalForCity(projectCity);
    return {
      normalizedId: '',
      status: 'missing',
      authorityShort: suggested.authorityShort,
      authorityName: 'Not Declared',
      stateName: projectCity || '—',
      portalUrl: suggested.portalUrl,
      message: 'No RERA registration number attached to this property.',
      segments: [],
      cityMismatch: false,
    };
  }

  for (const rule of AUTHORITY_RULES) {
    const segments = rule.match(normalizedId);
    if (segments) {
      let cityMismatch = false;
      if (cityLower) {
        const expectedOtherRule = AUTHORITY_RULES.find(
          (other) =>
            other.short !== rule.short &&
            other.cities.some((alias) => cityLower.includes(alias))
        );
        if (expectedOtherRule) {
          cityMismatch = true;
        }
      }

      return {
        normalizedId,
        status: cityMismatch ? 'warning' : 'valid',
        authorityShort: rule.short,
        authorityName: rule.name,
        stateName: rule.state,
        portalUrl: rule.portalUrl,
        message: cityMismatch
          ? `Valid ${rule.short} syntax, but project city "${projectCity}" typically falls under a different state authority.`
          : `Valid ${rule.name} (${rule.short}) registration structure.`,
        segments,
        cityMismatch,
      };
    }
  }

  // Fallback check: generic alphanumeric / slash RERA token vs malformed short strings
  const hasPlaceholders =
    /^(NA|N\/A|NONE|PENDING|TBA|TBD|TEST|SAMPLE|0+|X+)$/i.test(normalizedId);
  if (hasPlaceholders || normalizedId.length < 6) {
    const suggested = getSuggestedPortalForCity(projectCity);
    return {
      normalizedId,
      status: 'invalid',
      authorityShort: suggested.authorityShort,
      authorityName: 'Invalid / Placeholder',
      stateName: 'Unknown',
      portalUrl: suggested.portalUrl,
      message: hasPlaceholders
        ? 'Placeholder text detected instead of an official RERA registration number.'
        : 'RERA registration string is too short (minimum 6 alphanumeric characters).',
      segments: [],
      cityMismatch: false,
    };
  }

  // Check if it looks like a custom/municipal/regional permit format (e.g., LP/HMDA/..., RERA/...)
  const looksStructured =
    /^[A-Z0-9][A-Z0-9\/\-]{5,78}[A-Z0-9]$/.test(normalizedId) &&
    /\d{3,}/.test(normalizedId);

  const suggested = getSuggestedPortalForCity(projectCity);
  if (looksStructured) {
    return {
      normalizedId,
      status: 'warning',
      authorityShort: 'Custom / Regional',
      authorityName: 'Non-Standard or Regional Permit Format',
      stateName: projectCity || 'Regional',
      portalUrl: suggested.portalUrl,
      message:
        'Well-formed permit/registration code, but does not match standard KRERA/TGRERA/MahaRERA/TNRERA/UPRERA templates. Verify online.',
      segments: [{ label: 'Raw Identifier', value: normalizedId }],
      cityMismatch: false,
    };
  }

  return {
    normalizedId,
    status: 'invalid',
    authorityShort: suggested.authorityShort,
    authorityName: 'Unrecognized Format',
    stateName: 'Unknown',
    portalUrl: suggested.portalUrl,
    message:
      'Unrecognized characters or structure. Expected formats like PRM/KA/RERA/..., P0240000..., P518000..., or TN/...',
    segments: [],
    cityMismatch: false,
  };
}

export function findDuplicateReraIds(properties: PropertyRecord[]): Set<string> {
  const counts = new Map<string, number>();
  properties.forEach((p) => {
    const norm = (p.reraId || '').trim().toUpperCase();
    if (!norm) return;
    counts.set(norm, (counts.get(norm) || 0) + 1);
  });
  const duplicates = new Set<string>();
  counts.forEach((cnt, id) => {
    if (cnt > 1) duplicates.add(id);
  });
  return duplicates;
}
