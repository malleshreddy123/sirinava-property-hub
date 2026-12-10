import {
  getSuggestedPortalForCity,
  validateReraNumber,
} from './reraValidator';

export interface ParsedReraQrPayload {
  rawPayload: string;
  reraId: string;
  qrUrl: string | null;
  portalUrl: string;
  authorityShort: string;
  authorityName: string;
  stateName: string;
  projectNameHint?: string;
  sourceKind: 'qr_url' | 'qr_json' | 'qr_text' | 'manual_id';
}

const OFFICIAL_RERA_HOST_SUFFIXES = [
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
  'rera.bihar.gov.in',
  'rera.odisha.gov.in',
  'rera.punjab.gov.in',
  'rera.cgstate.gov.in',
  'rera.mp.gov.in',
  'rera.goa.gov.in',
  'rera.wb.gov.in',
];

export function isSafeHttpUrl(rawUrl: string | undefined | null): boolean {
  if (!rawUrl || typeof rawUrl !== 'string') return false;
  try {
    const parsed = new URL(rawUrl.trim());
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function isOfficialReraHost(hostname: string): boolean {
  const host = hostname.trim().toLowerCase();
  if (!host) return false;
  return OFFICIAL_RERA_HOST_SUFFIXES.some(
    (suffix) => host === suffix.replace(/^\./, '') || host.endsWith(suffix)
  );
}

export function isOfficialReraUrl(rawUrl: string | undefined | null): boolean {
  if (!isSafeHttpUrl(rawUrl)) return false;
  try {
    const parsed = new URL(String(rawUrl).trim());
    return isOfficialReraHost(parsed.hostname);
  } catch {
    return false;
  }
}

export function normalizeReraMatchKey(reraId: string | undefined | null): string {
  return String(reraId || '')
    .trim()
    .toUpperCase()
    .replace(/[\s\-_]+/g, '');
}

const RERA_ID_EXTRACTION_PATTERNS: RegExp[] = [
  /\b(?:PRM|ACK|AGT|RERA)\/[A-Z]{2}\/RERA\/\d{4}\/\d{3,4}(?:\/[A-Z0-9]+){1,4}\b/i,
  /\b(?:PRM|ACK|RERA)\/[A-Z]{2}\/RERA\/[A-Z0-9\/\-]{4,}\b/i,
  /\bUPRERAPRJ[A-Z0-9]{4,}\b/i,
  /\bRC\/REP\/HARERA\/[A-Z0-9\/\-]{4,}\b/i,
  /\bHARERA\/[A-Z0-9\/\-]{4,}\b/i,
  /\bPR\/GJ\/[A-Z0-9\/\-]{6,}\b/i,
  /\bK-RERA\/PRJ\/[A-Z0-9\/\-]{4,}\b/i,
  /\bTN\/\d{1,3}\/[A-Za-z]+\/[A-Z0-9\/\-]{4,}\b/i,
  /\bRAJ\/P\/\d{4}\/\d{2,}\b/i,
  /\bDLRERA\d{4}[A-Z0-9]+\b/i,
  /\bP[05]\d{2}\d{7,9}\b/i,
  /\b(?:AP|TG|TS|BR|OR|PB|WB|MP|CG)\/?RERA\/?[A-Z0-9\/\-]{4,}\b/i,
];

export function extractReraIdFromText(text: string): string {
  const input = String(text || '').trim();
  if (!input) return '';

  for (const pattern of RERA_ID_EXTRACTION_PATTERNS) {
    const match = input.match(pattern);
    if (match?.[0]) {
      return match[0].trim().toUpperCase();
    }
  }

  return '';
}

function inferAuthorityFromHostname(hostname: string): {
  short: string;
  name: string;
  state: string;
} | null {
  const host = hostname.toLowerCase();
  if (host.includes('karnataka')) {
    return { short: 'KRERA', name: 'Karnataka RERA', state: 'Karnataka' };
  }
  if (host.includes('telangana')) {
    return { short: 'TGRERA', name: 'Telangana RERA', state: 'Telangana' };
  }
  if (host.includes('maharera') || host.includes('mahaonline')) {
    return { short: 'MahaRERA', name: 'Maharashtra RERA', state: 'Maharashtra' };
  }
  if (host.includes('rera.ap.gov')) {
    return { short: 'APRERA', name: 'Andhra Pradesh RERA', state: 'Andhra Pradesh' };
  }
  if (host.includes('tnrera')) {
    return { short: 'TNRERA', name: 'Tamil Nadu RERA', state: 'Tamil Nadu' };
  }
  if (host.includes('gujrera')) {
    return { short: 'GujRERA', name: 'Gujarat RERA', state: 'Gujarat' };
  }
  if (host.includes('up-rera')) {
    return { short: 'UPRERA', name: 'Uttar Pradesh RERA', state: 'Uttar Pradesh' };
  }
  if (host.includes('haryanarera')) {
    return { short: 'HRERA', name: 'Haryana RERA', state: 'Haryana' };
  }
  if (host.includes('rajasthan')) {
    return { short: 'RAJ-RERA', name: 'Rajasthan RERA', state: 'Rajasthan' };
  }
  if (host.includes('kerala')) {
    return { short: 'K-RERA', name: 'Kerala RERA', state: 'Kerala' };
  }
  if (host.includes('delhi')) {
    return { short: 'DLRERA', name: 'Delhi RERA', state: 'Delhi NCR' };
  }
  return null;
}

export function parseReraQrPayload(
  rawText: string,
  cityHint?: string
): ParsedReraQrPayload {
  const trimmed = String(rawText || '').trim();
  const fallbackPortal = getSuggestedPortalForCity(cityHint);

  let qrUrl: string | null = null;
  let reraId = '';
  let projectNameHint = '';
  let sourceKind: ParsedReraQrPayload['sourceKind'] = 'manual_id';

  // 1. Check JSON QR payloads
  if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
    try {
      const parsed = JSON.parse(trimmed) as Record<string, unknown>;
      sourceKind = 'qr_json';
      const candidateId =
        parsed.reraId ||
        parsed.reraNo ||
        parsed.reraNumber ||
        parsed.registrationNo ||
        parsed.regNo ||
        parsed.reg_no ||
        parsed.id;
      if (typeof candidateId === 'string') {
        reraId = extractReraIdFromText(candidateId) || candidateId.trim().toUpperCase();
      }
      const candidateUrl =
        parsed.url || parsed.portalUrl || parsed.link || parsed.certificateUrl;
      if (typeof candidateUrl === 'string' && isSafeHttpUrl(candidateUrl)) {
        qrUrl = candidateUrl.trim();
      }
      const candidateProject =
        parsed.projectName || parsed.project || parsed.title || parsed.name;
      if (typeof candidateProject === 'string') {
        projectNameHint = candidateProject.trim();
      }
    } catch {
      // Not valid JSON; continue with URL/text extraction
    }
  }

  // 2. Check if payload is or contains an http(s) URL
  if (!qrUrl) {
    const urlMatch = trimmed.match(/https?:\/\/[^\s"'<>]+/i);
    if (urlMatch?.[0] && isSafeHttpUrl(urlMatch[0])) {
      qrUrl = urlMatch[0].trim();
      sourceKind = 'qr_url';
    }
  }

  if (qrUrl) {
    try {
      const parsedUrl = new URL(qrUrl);
      const paramKeys = [
        'rera',
        'reraId',
        'reraNo',
        'reraNumber',
        'regNo',
        'registrationNo',
        'projectId',
        'projId',
        'id',
        'q',
      ];
      for (const key of paramKeys) {
        const val = parsedUrl.searchParams.get(key);
        if (val) {
          const decoded = decodeURIComponent(val).trim();
          const matched = extractReraIdFromText(decoded);
          if (matched) {
            reraId = matched;
            break;
          }
          if (!reraId && /^[A-Z0-9\/\-]{6,40}$/i.test(decoded)) {
            reraId = decoded.toUpperCase();
          }
        }
      }
      if (!reraId) {
        reraId = extractReraIdFromText(decodeURIComponent(parsedUrl.pathname));
      }
    } catch {
      // Ignore malformed URL details
    }
  }

  // 3. Extract from raw text / multi-line certificate string
  if (!reraId) {
    reraId = extractReraIdFromText(trimmed);
  }

  if (!reraId && !qrUrl) {
    const labeledMatch = trimmed.match(
      /(?:RERA\s*(?:Reg(?:istration)?\.?\s*)?(?:No\.?|Number|ID)\s*[:\-]\s*)([A-Z0-9\/\-]{6,45})/i
    );
    if (labeledMatch?.[1]) {
      reraId = labeledMatch[1].trim().toUpperCase();
      sourceKind = 'qr_text';
    } else if (/^[A-Z0-9\/\-]{6,45}$/i.test(trimmed)) {
      reraId = trimmed.toUpperCase();
      sourceKind = 'manual_id';
    } else if (trimmed.length > 0) {
      sourceKind = 'qr_text';
    }
  } else if (sourceKind === 'manual_id' && trimmed.includes('\n')) {
    sourceKind = 'qr_text';
  }

  if (!projectNameHint) {
    const projMatch = trimmed.match(
      /(?:Project\s*(?:Name)?\s*[:\-]\s*)([^\n\r|;]{3,90})/i
    );
    if (projMatch?.[1]) {
      projectNameHint = projMatch[1].trim();
    }
  }

  const validation = validateReraNumber(reraId, cityHint);
  let authorityShort = validation.authorityShort;
  let authorityName = validation.authorityName;
  let stateName = validation.stateName;
  let portalUrl = validation.portalUrl || fallbackPortal.portalUrl;

  if (qrUrl) {
    try {
      const hostInfo = inferAuthorityFromHostname(new URL(qrUrl).hostname);
      if (hostInfo && (authorityShort === 'State RERA' || !reraId)) {
        authorityShort = hostInfo.short;
        authorityName = hostInfo.name;
        stateName = hostInfo.state;
      }
      if (isOfficialReraUrl(qrUrl)) {
        portalUrl = qrUrl;
      }
    } catch {
      // Keep validator defaults
    }
  }

  return {
    rawPayload: trimmed,
    reraId: validation.normalizedId || reraId,
    qrUrl,
    portalUrl,
    authorityShort,
    authorityName,
    stateName,
    ...(projectNameHint ? { projectNameHint } : {}),
    sourceKind,
  };
}
