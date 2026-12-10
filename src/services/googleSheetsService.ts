export interface DriveSpreadsheetSummary {
  id: string;
  name: string;
  modifiedTime?: string;
  webViewLink?: string;
}

export interface SpreadsheetTabInfo {
  sheetId: number;
  title: string;
  rowCount: number;
}

export interface SheetImportRow {
  rowNumber: number;
  title: string;
  developer: string;
  propertyType: string;
  possessionStatus: string;
  reraId: string;
  city: string;
  locality: string;
  address: string;
  googleMapsUrl: string;
  priceDisplay: string;
  minPrice: number | null;
  maxPrice: number | null;
  minAreaSqFt: number | null;
  maxAreaSqFt: number | null;
  totalUnits: number | null;
  totalTowers: number | null;
  liftsPerFloor: number | null;
  landExtent: string;
  roadWidthsRaw: string;
  hasClubhouse: string;
  bhkOptionsRaw: string;
  facingsRaw: string;
  plotSizesSqYardsRaw: string;
  cornerUnitsNotes: string;
  villaSpecsNotes: string;
  amenitiesRaw: string;
  description: string;
  brochureUrl: string;
  costSheetUrl: string;
  virtualTourUrl: string;
  walkthroughVideoUrl: string;
  rawRow: Record<string, string>;
}

export function extractSpreadsheetId(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) return null;
  const urlMatch = trimmed.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/i);
  if (urlMatch?.[1]) return urlMatch[1];
  const idMatch = trimmed.match(/^([a-zA-Z0-9-_]{20,})$/);
  return idMatch ? idMatch[1] : null;
}

export async function listDriveSpreadsheets(
  accessToken: string
): Promise<DriveSpreadsheetSummary[]> {
  const params = new URLSearchParams({
    q: "mimeType='application/vnd.google-apps.spreadsheet' and trashed=false",
    fields: 'files(id,name,modifiedTime,webViewLink)',
    orderBy: 'modifiedTime desc',
    pageSize: '25',
  });

  const res = await fetch(
    `https://www.googleapis.com/drive/v3/files?${params.toString()}`,
    {
      headers: { Authorization: `Bearer ${accessToken}` },
    }
  );

  const data = (await res.json()) as {
    files?: DriveSpreadsheetSummary[];
    error?: { message?: string; code?: number };
  };

  if (!res.ok) {
    if (res.status === 401) {
      throw new Error('Google Workspace session expired. Reconnect Google Sheets & Drive.');
    }
    throw new Error(data.error?.message || 'Unable to list spreadsheets from Google Drive.');
  }

  return data.files || [];
}

export async function fetchSpreadsheetMetadata(
  spreadsheetId: string,
  accessToken: string
): Promise<{ title: string; tabs: SpreadsheetTabInfo[] }> {
  const params = new URLSearchParams({
    fields: 'properties.title,sheets.properties(sheetId,title,gridProperties.rowCount)',
  });

  const res = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}?${params.toString()}`,
    {
      headers: { Authorization: `Bearer ${accessToken}` },
    }
  );

  const data = (await res.json()) as {
    properties?: { title?: string };
    sheets?: Array<{
      properties?: {
        sheetId?: number;
        title?: string;
        gridProperties?: { rowCount?: number };
      };
    }>;
    error?: { message?: string };
  };

  if (!res.ok) {
    if (res.status === 401) {
      throw new Error('Google Workspace session expired. Reconnect Google Sheets & Drive.');
    }
    throw new Error(data.error?.message || 'Unable to read Google Sheet metadata.');
  }

  const tabs: SpreadsheetTabInfo[] = (data.sheets || [])
    .map((s) => ({
      sheetId: s.properties?.sheetId ?? 0,
      title: s.properties?.title || 'Sheet',
      rowCount: s.properties?.gridProperties?.rowCount ?? 100,
    }))
    .filter((t) => Boolean(t.title));

  return {
    title: data.properties?.title || 'Untitled Spreadsheet',
    tabs,
  };
}

function normalizeHeader(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function pickField(row: Record<string, string>, candidates: string[]): string {
  const entries = Object.entries(row);
  for (const cand of candidates) {
    const normCand = normalizeHeader(cand);
    const exact = entries.find(([k]) => normalizeHeader(k) === normCand);
    if (exact && exact[1].trim()) return exact[1].trim();
  }
  for (const cand of candidates) {
    const normCand = normalizeHeader(cand);
    const partial = entries.find(([k]) => normalizeHeader(k).includes(normCand));
    if (partial && partial[1].trim()) return partial[1].trim();
  }
  return '';
}

function parseOptionalNumber(raw: string): number | null {
  if (!raw) return null;
  const cleaned = raw.replace(/[,₹$€£\s]/g, '');
  const num = Number(cleaned);
  return Number.isFinite(num) && num >= 0 ? num : null;
}

export async function fetchSpreadsheetRows(
  spreadsheetId: string,
  tabTitle: string,
  accessToken: string
): Promise<{ headers: string[]; rows: SheetImportRow[] }> {
  const safeTab = `'${tabTitle.replace(/'/g, "''")}'!A1:ZZ300`;
  const res = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      spreadsheetId
    )}/values/${encodeURIComponent(safeTab)}?valueRenderOption=FORMATTED_VALUE`,
    {
      headers: { Authorization: `Bearer ${accessToken}` },
    }
  );

  const data = (await res.json()) as {
    values?: string[][];
    error?: { message?: string };
  };

  if (!res.ok) {
    if (res.status === 401) {
      throw new Error('Google Workspace session expired. Reconnect Google Sheets & Drive.');
    }
    throw new Error(data.error?.message || 'Unable to read rows from selected sheet tab.');
  }

  const matrix = data.values || [];
  if (matrix.length < 2) {
    return { headers: matrix[0] || [], rows: [] };
  }

  const headers = matrix[0].map((h, idx) => (h || `Column_${idx + 1}`).trim());
  const rows: SheetImportRow[] = [];

  for (let i = 1; i < matrix.length; i++) {
    const line = matrix[i];
    if (!line || line.every((cell) => !String(cell || '').trim())) {
      continue;
    }

    const rawRow: Record<string, string> = {};
    headers.forEach((header, colIdx) => {
      rawRow[header] = String(line[colIdx] ?? '').trim();
    });

    const title = pickField(rawRow, [
      'property title',
      'project name',
      'project title',
      'title',
      'property name',
      'name',
    ]);
    const address = pickField(rawRow, ['address', 'full address', 'site address', 'location']);
    const locality = pickField(rawRow, ['locality', 'micro market', 'neighborhood', 'area name']);
    const city = pickField(rawRow, ['city', 'metro']);

    if (!title && !address && !locality) {
      continue;
    }

    rows.push({
      rowNumber: i + 1,
      title: title || `Project Row ${i + 1}`,
      developer: pickField(rawRow, ['developer', 'builder', 'promoter']),
      propertyType: pickField(rawRow, ['property type', 'project type', 'type', 'category']),
      possessionStatus: pickField(rawRow, ['possession status', 'possession', 'stage', 'status']),
      reraId: pickField(rawRow, ['rera id', 'rera', 'rera number', 'permit']),
      city: city || 'Hyderabad',
      locality: locality || (!city || city.toLowerCase() === 'hyderabad' ? 'Kokapet' : ''),
      address: address || [locality, city || 'Hyderabad'].filter(Boolean).join(', '),
      googleMapsUrl: pickField(rawRow, [
        'google map link',
        'google maps link',
        'google maps url',
        'map link',
        'maps link',
        'location link',
        'gmap',
      ]),
      priceDisplay: pickField(rawRow, ['price display', 'price range', 'price']),
      minPrice: parseOptionalNumber(pickField(rawRow, ['min price', 'starting price'])),
      maxPrice: parseOptionalNumber(pickField(rawRow, ['max price', 'highest price'])),
      minAreaSqFt: parseOptionalNumber(
        pickField(rawRow, ['min area sqft', 'min area', 'min size'])
      ),
      maxAreaSqFt: parseOptionalNumber(
        pickField(rawRow, ['max area sqft', 'max area', 'max size'])
      ),
      totalUnits: parseOptionalNumber(pickField(rawRow, ['total units', 'units', 'total plots'])),
      totalTowers: parseOptionalNumber(pickField(rawRow, ['total towers', 'towers'])),
      liftsPerFloor: parseOptionalNumber(
        pickField(rawRow, ['lifts per floor', 'lifts', 'elevators'])
      ),
      landExtent: pickField(rawRow, ['land extent', 'total land', 'project area', 'acres']),
      roadWidthsRaw: pickField(rawRow, ['road widths', 'road width', 'roads', 'internal roads']),
      hasClubhouse: pickField(rawRow, ['clubhouse', 'has clubhouse', 'club house']),
      bhkOptionsRaw: pickField(rawRow, ['bhk', 'bhk options', 'configurations', 'unit types']),
      facingsRaw: pickField(rawRow, ['facing', 'facings', 'orientation']),
      plotSizesSqYardsRaw: pickField(rawRow, ['plot sizes', 'plot size sq yards', 'sq yards']),
      cornerUnitsNotes: pickField(rawRow, ['corner units', 'corner plots', 'corner']),
      villaSpecsNotes: pickField(rawRow, [
        'villa specs',
        'duplex triplex',
        'maid room',
        'home theater',
      ]),
      amenitiesRaw: pickField(rawRow, ['amenities', 'features']),
      description: pickField(rawRow, ['description', 'overview', 'summary']),
      brochureUrl: pickField(rawRow, [
        'brochure link',
        'brochure url',
        'brochure',
        'project brochure',
      ]),
      costSheetUrl: pickField(rawRow, [
        'cost sheet link',
        'cost sheet url',
        'cost sheet',
        'pricing sheet',
      ]),
      virtualTourUrl: pickField(rawRow, [
        'virtual tour url',
        '3d walkthrough url',
        '3d walkthrough',
        '3d tour',
        'matterport',
        'virtual tour',
      ]),
      walkthroughVideoUrl: pickField(rawRow, [
        'walkthrough video url',
        'video walkthrough',
        'walkthrough video',
        'video url',
        'video link',
      ]),
      rawRow,
    });
  }

  return { headers, rows };
}

export function buildSampleMassUploadCsv(): string {
  const headers = [
    'Title',
    'Developer',
    'Property Type',
    'Possession Status',
    'RERA ID',
    'City',
    'Locality',
    'Address',
    'Google Map Link',
    'Price Display',
    'Min Price',
    'Max Price',
    'Min Area SqFt',
    'Max Area SqFt',
    'Total Towers',
    'Lifts Per Floor',
    'Total Units',
    'Land Extent',
    'Road Widths Ft',
    'Clubhouse',
    'BHK Options',
    'Facing',
    'Plot Sizes Sq Yards',
    'Corner Units',
    'Villa Specs',
    'Amenities',
    'Brochure Link',
    'Cost Sheet Link',
    'Virtual Tour URL',
    'Walkthrough Video URL',
    'Description',
  ];

  const rows = [
    [
      'Aurelia Skycrest Towers',
      'Aurelia Urban',
      'Apartment',
      'Under Construction',
      'PRM/KA/RERA/1251/446/2026',
      'Bengaluru',
      'Hebbal',
      'Outer Ring Road, Hebbal, Bengaluru',
      'https://maps.google.com/?q=13.0358,77.5970',
      '₹1.65 Cr – ₹2.95 Cr',
      '16500000',
      '29500000',
      '1350',
      '2450',
      '3',
      '4',
      '320',
      '7.5 Acres',
      '60, 80',
      'Yes',
      '2 BHK, 3 BHK, 4 BHK',
      'East, West, North',
      '',
      '',
      '',
      'Sky Pool, Co-Working Lounge, Clubhouse',
      '',
      '',
      '',
      '',
      'High-rise twin-core towers with 4 lifts per floor and East/West/North vastu layouts.',
    ],
    [
      'Verdant Courtyard Villas',
      'Vanguard Collective',
      'Villa',
      'New Launch',
      'PRM/KA/RERA/1251/309/2026',
      'Bengaluru',
      'Sarjapur',
      'Sarjapur Attibele Road, Bengaluru',
      'https://maps.google.com/?q=12.8576,77.7864',
      '₹3.80 Cr – ₹5.90 Cr',
      '38000000',
      '59000000',
      '2950',
      '4600',
      '0',
      '0',
      '68',
      '18 Acres',
      '33, 40, 60, 80',
      'Yes',
      '3 BHK, 4 BHK, 5 BHK',
      'East, West, North',
      '',
      '',
      'Triplex & Duplex Villas with Maid Room & Home Theater; Ground, First & Second Floor Plans',
      'Grand Clubhouse, Tennis Court, Botanical Spine',
      '',
      '',
      '',
      '',
      'Triplex & Duplex gated villa estate with zero towers, 33/40/60/80 ft avenue roads, and clubhouse.',
    ],
    [
      'Terrace Greens Open Plots',
      'Sirinava Landworks',
      'Plot',
      'Ready to Move',
      'PRM/KA/RERA/1251/310/2026',
      'Hyderabad',
      'Mokila',
      'Shankarpally Mokila Corridor, Hyderabad',
      'https://maps.google.com/?q=17.4483,78.1872',
      '₹72 L – ₹3.15 Cr',
      '7200000',
      '31500000',
      '1350',
      '5400',
      '0',
      '0',
      '185',
      '26 Acres',
      '30, 33, 40, 60, 100',
      'Yes',
      '150 Sq.Yds, 240 Sq.Yds, 400 Sq.Yds, 600 Sq.Yds',
      'East, West, North, South',
      '150, 240, 400, 600',
      'East-North & East-South Corner Plots available',
      '',
      'Underground Cabling, Avenue Plantation, Clubhouse',
      '',
      '',
      '',
      '',
      'HMDA-approved open plotted development (150 to 700 Sq Yards) with 30 to 100 ft roads and corner plots.',
    ],
  ];

  const escapeCsv = (val: string) =>
    `"${String(val || '').replace(/"/g, '""')}"`;

  return [
    headers.map(escapeCsv).join(','),
    ...rows.map((r) => r.map(escapeCsv).join(',')),
  ].join('\n');
}
