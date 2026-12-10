export type DriveAssetRole =
  | 'brochure'
  | 'cost_sheet'
  | 'landlord_units'
  | 'floor_plan'
  | 'layout'
  | 'elevation'
  | 'other';

export interface DriveFileEntry {
  id: string;
  name: string;
  mimeType: string;
  sizeBytes: number;
  modifiedTime?: string;
  webViewLink?: string;
  relativePath: string;
  role: DriveAssetRole;
  isGoogleWorkspaceFile: boolean;
}

export interface ScannedDriveProject {
  folderId: string;
  folderName: string;
  folderUrl: string;
  files: DriveFileEntry[];
  brochures: DriveFileEntry[];
  costSheets: DriveFileEntry[];
  landlordUnitFiles: DriveFileEntry[];
  floorPlans: DriveFileEntry[];
  layouts: DriveFileEntry[];
  elevations: DriveFileEntry[];
  others: DriveFileEntry[];
  totalSizeBytes: number;
}

export interface DriveFolderScanResult {
  rootFolderId: string;
  rootFolderName: string;
  rootFolderUrl: string;
  projects: ScannedDriveProject[];
}

const FOLDER_MIME = 'application/vnd.google-apps.folder';
const SHORTCUT_MIME = 'application/vnd.google-apps.shortcut';
const GOOGLE_SHEET_MIME = 'application/vnd.google-apps.spreadsheet';
const GOOGLE_DOC_MIME = 'application/vnd.google-apps.document';
const GOOGLE_SLIDE_MIME = 'application/vnd.google-apps.presentation';

interface RawDriveFile {
  id: string;
  name: string;
  mimeType: string;
  size?: string;
  modifiedTime?: string;
  webViewLink?: string;
  shortcutDetails?: {
    targetId?: string;
    targetMimeType?: string;
  };
}

export function extractDriveFolderId(input: string): string | null {
  const trimmed = (input || '').trim();
  if (!trimmed) return null;

  const folderMatch = trimmed.match(/\/folders\/([a-zA-Z0-9_-]{10,})/i);
  if (folderMatch?.[1]) return folderMatch[1];

  const queryIdMatch = trimmed.match(/[?&]id=([a-zA-Z0-9_-]{10,})/i);
  if (queryIdMatch?.[1]) return queryIdMatch[1];

  const rawIdMatch = trimmed.match(/^([a-zA-Z0-9_-]{15,})$/);
  return rawIdMatch ? rawIdMatch[1] : null;
}

export function isImageDriveEntry(entry: Pick<DriveFileEntry, 'name' | 'mimeType'>): boolean {
  const mime = (entry.mimeType || '').toLowerCase();
  const lower = (entry.name || '').toLowerCase();
  return mime.startsWith('image/') || /\.(png|jpe?g|webp|bmp|gif)$/i.test(lower);
}

export function isPdfDriveEntry(entry: Pick<DriveFileEntry, 'name' | 'mimeType'>): boolean {
  const mime = (entry.mimeType || '').toLowerCase();
  const lower = (entry.name || '').toLowerCase();
  return mime === 'application/pdf' || lower.endsWith('.pdf');
}

export function isSupportedDocumentOrMediaFile(raw: {
  name: string;
  mimeType: string;
}): boolean {
  const lower = (raw.name || '').toLowerCase();
  const mime = (raw.mimeType || '').toLowerCase();

  if (lower.startsWith('.') || lower === 'thumbs.db' || lower === 'desktop.ini') {
    return false;
  }
  if (
    mime.startsWith('video/') ||
    mime.startsWith('audio/') ||
    /\.(mp4|mov|avi|mkv|webm|mp3|wav|zip|rar|7z|dwg|dxf|rvt|psd|ai)$/i.test(lower)
  ) {
    return false;
  }
  if (
    mime === GOOGLE_SHEET_MIME ||
    mime === GOOGLE_DOC_MIME ||
    mime === GOOGLE_SLIDE_MIME ||
    mime === 'application/pdf' ||
    mime.startsWith('image/') ||
    mime.startsWith('text/') ||
    mime.includes('spreadsheet') ||
    mime.includes('excel') ||
    mime.includes('wordprocessingml') ||
    mime === 'application/msword' ||
    mime === 'application/rtf' ||
    /\.(pdf|png|jpe?g|webp|bmp|gif|xlsx|xls|ods|csv|tsv|txt|md|docx|doc|rtf)$/i.test(
      lower
    )
  ) {
    return true;
  }
  return false;
}

export function classifyDriveFileRole(
  relativePath: string,
  mimeType: string
): DriveAssetRole {
  const lowerPath = (relativePath || '').toLowerCase();
  const mime = (mimeType || '').toLowerCase();

  const isNonElevationUtilityImage =
    /(qr[\s_-]*code|qrcode|barcode|scanner|logo|watermark|rera[\s_-]*cert|certificate|signature|stamp|map[\s_-]*pin|contact[\s_-]*(?:us|details|number)|thank[\s_-]*you|back[\s_-]*cover|disclaimer|blank[\s_-]*page)/i.test(
      lowerPath
    );

  // Explicit "Landlord Units" / "Land Owner Units" / "Investor Units" files must be mapped
  // via the dedicated inventory pipeline rather than mixed into Builder costSheet terms.
  const isSpecialInventoryKeyword =
    /(land[\s_-]*lord(?:s)?(?:[\s_-]*(?:unit|units|share|list|inventory|flat|flats|villa|villas|plot|plots|price|pricing|sheet))?|land[\s_-]*owner(?:s)?(?:[\s_-]*(?:unit|units|share|list|inventory|price|pricing|sheet))?|ll[\s_-]*units?|investor(?:s)?[\s_-]*(?:unit|units|share|list|inventory|flat|flats|villa|villas|plot|plots|price|pricing|sheet)|inv[\s_-]*(?:unit|units|share))/i.test(
      lowerPath
    );

  if (isSpecialInventoryKeyword && !isNonElevationUtilityImage) {
    return 'landlord_units';
  }

  const isSpreadsheet =
    mime === GOOGLE_SHEET_MIME ||
    mime.includes('spreadsheet') ||
    mime.includes('excel') ||
    mime === 'text/csv' ||
    /\.(xlsx|xls|ods|csv|tsv)$/i.test(lowerPath);

  if (isSpreadsheet) {
    return 'cost_sheet';
  }

  const isWordOrSlides =
    mime === GOOGLE_DOC_MIME ||
    mime === GOOGLE_SLIDE_MIME ||
    mime.includes('wordprocessingml') ||
    mime === 'application/msword' ||
    mime === 'application/rtf' ||
    /\.(docx|doc|rtf)$/i.test(lowerPath);

  const isCostSheetKeyword =
    /(cost[\s_-]*sheet|price[\s_-]*sheet|price[\s_-]*list|pricing|payment[\s_-]*plan|payment[\s_-]*schedule|rate[\s_-]*card|rate[\s_-]*sheet|estimate|costing|allotment|investor|inventory|availability|unit[\s_-]*list|flat[\s_-]*list|resale[\s_-]*list|otp[\s_-]*sheet)/i.test(
      lowerPath
    );

  if (isCostSheetKeyword) {
    return 'cost_sheet';
  }

  const isBrochureKeyword =
    /(brochure|e-?brochure|digital[\s_-]*brochure|prospectus|booklet|presentation|catalogue|catalog|project[\s_-]*profile|fact[\s_-]*sheet|overview)/i.test(
      lowerPath
    );

  const isFloorPlanKeyword =
    /(floor[\s_-]*plan|unit[\s_-]*plan|typical[\s_-]*plan|flat[\s_-]*plan|villa[\s_-]*plan|plot[\s_-]*plan|bhk|sft|sq\.?\s*ft|sq\.?\s*yd|duplex|triplex|ground[\s_-]*floor|first[\s_-]*floor|second[\s_-]*floor|east[\s_-]*facing|west[\s_-]*facing|north[\s_-]*facing|south[\s_-]*facing)/i.test(
      lowerPath
    );

  const isLayoutKeyword =
    /(master[\s_-]*plan|site[\s_-]*plan|layout|key[\s_-]*plan|location[\s_-]*map|location[\s_-]*highlight|route[\s_-]*map|cluster[\s_-]*plan|block[\s_-]*plan|landscape[\s_-]*plan|amenity[\s_-]*plan|park|courtyard|walking[\s_-]*track|play[\s_-]*area|children)/i.test(
      lowerPath
    );

  const isElevationKeyword =
    /(elevation|exterior|facade|render|perspective|3d|entrance[\s_-]*arch|arrival[\s_-]*gate|clubhouse|model[\s_-]*flat|interior|tower|villa|building|cover|hero|gallery|aerial|amenity|view|master[\s_-]*view)/i.test(
      lowerPath
    );

  const isImage =
    mime.startsWith('image/') || /\.(png|jpe?g|webp|bmp|gif)$/i.test(lowerPath);
  const isPdf = mime === 'application/pdf' || lowerPath.endsWith('.pdf');

  if (isImage) {
    if (isNonElevationUtilityImage) return 'other';
    if (isFloorPlanKeyword) return 'floor_plan';
    if (isLayoutKeyword) return 'layout';
    if (isElevationKeyword) return 'elevation';
    return 'elevation';
  }

  if (isPdf) {
    if (isBrochureKeyword) return 'brochure';
    if (isFloorPlanKeyword) return 'floor_plan';
    if (isLayoutKeyword) return 'layout';
    return 'brochure';
  }

  if (isWordOrSlides) {
    if (isFloorPlanKeyword) return 'floor_plan';
    if (isLayoutKeyword) return 'layout';
    return 'brochure';
  }

  if (isBrochureKeyword) return 'brochure';
  if (isFloorPlanKeyword) return 'floor_plan';
  if (isLayoutKeyword) return 'layout';
  return 'other';
}

export function isExplicitElevationPath(relativePath: string): boolean {
  return /(elevation|exterior|facade|render|perspective|hero|master[\s_-]*elevation|tower[\s_-]*elevation|villa[\s_-]*elevation|tower[\s_-]*view|villa[\s_-]*view|aerial)/i.test(
    relativePath || ''
  );
}

function throwDriveApiError(status: number, message?: string, context?: string): never {
  if (status === 401) {
    throw new Error(
      'Google Workspace session expired. Click Reconnect Google Drive & Sheets.'
    );
  }
  if (status === 403) {
    const lower = (message || '').toLowerCase();
    if (lower.includes('insufficient') || lower.includes('scope')) {
      throw new Error(
        'Request had insufficient authentication scopes. Click Connect Google Drive & Sheets and allow Google Drive read access on the consent screen.'
      );
    }
    throw new Error(
      message ||
        `Access denied to Google Drive ${context || 'resource'}. Make sure the folder is shared with your signed-in Google account.`
    );
  }
  if (status === 404) {
    throw new Error(
      `Google Drive ${context || 'folder'} not found or you do not have permission to view it.`
    );
  }
  throw new Error(message || `Google Drive API error (${status}).`);
}

function resolveRawDriveNode(raw: RawDriveFile): RawDriveFile {
  if (raw.mimeType === SHORTCUT_MIME && raw.shortcutDetails?.targetId) {
    return {
      ...raw,
      id: raw.shortcutDetails.targetId,
      mimeType: raw.shortcutDetails.targetMimeType || raw.mimeType,
    };
  }
  return raw;
}

async function fetchDriveFolderMetadata(
  folderId: string,
  accessToken: string
): Promise<{ id: string; name: string; mimeType: string; webViewLink?: string }> {
  const params = new URLSearchParams({
    fields: 'id,name,mimeType,webViewLink,shortcutDetails(targetId,targetMimeType)',
    supportsAllDrives: 'true',
  });

  const res = await fetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(folderId)}?${params.toString()}`,
    { headers: { Authorization: `Bearer ${accessToken}` } }
  );

  const data = (await res.json().catch(() => ({}))) as RawDriveFile & {
    error?: { message?: string };
  };

  if (!res.ok) {
    throwDriveApiError(res.status, data.error?.message, 'folder');
  }

  const resolved = resolveRawDriveNode(data);
  if (resolved.mimeType !== FOLDER_MIME) {
    throw new Error(
      `"${resolved.name || folderId}" is not a Google Drive folder. Please paste a Google Drive folder link.`
    );
  }

  return {
    id: resolved.id,
    name: resolved.name || 'Google Drive Folder',
    mimeType: resolved.mimeType,
    webViewLink: resolved.webViewLink,
  };
}

async function listDriveChildren(
  folderId: string,
  accessToken: string
): Promise<RawDriveFile[]> {
  const collected: RawDriveFile[] = [];
  let pageToken = '';

  do {
    const params = new URLSearchParams({
      q: `'${folderId}' in parents and trashed=false`,
      fields:
        'nextPageToken,files(id,name,mimeType,size,modifiedTime,webViewLink,shortcutDetails(targetId,targetMimeType))',
      orderBy: 'folder,name',
      pageSize: '200',
      supportsAllDrives: 'true',
      includeItemsFromAllDrives: 'true',
    });
    if (pageToken) {
      params.set('pageToken', pageToken);
    }

    const res = await fetch(
      `https://www.googleapis.com/drive/v3/files?${params.toString()}`,
      { headers: { Authorization: `Bearer ${accessToken}` } }
    );

    const data = (await res.json().catch(() => ({}))) as {
      nextPageToken?: string;
      files?: RawDriveFile[];
      error?: { message?: string };
    };

    if (!res.ok) {
      throwDriveApiError(res.status, data.error?.message, 'folder contents');
    }

    for (const item of data.files || []) {
      collected.push(resolveRawDriveNode(item));
    }

    pageToken = data.nextPageToken || '';
  } while (pageToken && collected.length < 500);

  return collected;
}

async function collectProjectFilesRecursively(
  folderId: string,
  accessToken: string,
  prefixPath = '',
  depth = 0
): Promise<DriveFileEntry[]> {
  if (depth > 3) return [];
  const children = await listDriveChildren(folderId, accessToken);
  const files: DriveFileEntry[] = [];

  for (const child of children) {
    const relPath = prefixPath ? `${prefixPath}/${child.name}` : child.name;
    if (child.mimeType === FOLDER_MIME) {
      const nested = await collectProjectFilesRecursively(
        child.id,
        accessToken,
        relPath,
        depth + 1
      );
      files.push(...nested);
      continue;
    }

    if (!isSupportedDocumentOrMediaFile(child)) {
      continue;
    }

    const sizeBytes = Number(child.size || 0) || 0;
    const isWorkspace =
      child.mimeType === GOOGLE_SHEET_MIME ||
      child.mimeType === GOOGLE_DOC_MIME ||
      child.mimeType === GOOGLE_SLIDE_MIME;

    files.push({
      id: child.id,
      name: child.name,
      mimeType: child.mimeType,
      sizeBytes,
      modifiedTime: child.modifiedTime,
      webViewLink: child.webViewLink,
      relativePath: relPath,
      role: classifyDriveFileRole(relPath, child.mimeType),
      isGoogleWorkspaceFile: isWorkspace,
    });

    if (files.length >= 120) break;
  }

  return files;
}

export function groupProjectFilesByRole(
  files: DriveFileEntry[]
): Pick<
  ScannedDriveProject,
  | 'brochures'
  | 'costSheets'
  | 'landlordUnitFiles'
  | 'floorPlans'
  | 'layouts'
  | 'elevations'
  | 'others'
> {
  const brochures = files
    .filter((f) => f.role === 'brochure')
    .sort((a, b) => {
      const aScore = isPdfDriveEntry(a) ? 0 : 1;
      const bScore = isPdfDriveEntry(b) ? 0 : 1;
      return aScore - bScore || a.name.localeCompare(b.name);
    });
  const costSheets = files.filter((f) => f.role === 'cost_sheet');
  const landlordUnitFiles = files.filter((f) => f.role === 'landlord_units');
  const floorPlans = files.filter((f) => f.role === 'floor_plan');
  const layouts = files.filter((f) => f.role === 'layout');
  const elevations = files.filter((f) => f.role === 'elevation');
  const others = files.filter((f) => f.role === 'other');

  return {
    brochures,
    costSheets,
    landlordUnitFiles,
    floorPlans,
    layouts,
    elevations,
    others,
  };
}

export async function scanDriveProjectFolders(
  folderIdOrUrl: string,
  accessToken: string
): Promise<DriveFolderScanResult> {
  const rootId = extractDriveFolderId(folderIdOrUrl);
  if (!rootId) {
    throw new Error(
      'Enter a valid Google Drive folder URL (e.g. https://drive.google.com/drive/folders/...) or folder ID.'
    );
  }

  const rootMeta = await fetchDriveFolderMetadata(rootId, accessToken);
  const topChildren = await listDriveChildren(rootMeta.id, accessToken);
  const subfolders = topChildren.filter((c) => c.mimeType === FOLDER_MIME);

  const projects: ScannedDriveProject[] = [];

  if (subfolders.length > 0) {
    // Process subfolders with bounded concurrency (4 at a time)
    const queue = [...subfolders];
    const workerCount = Math.min(4, queue.length);
    const workers = Array.from({ length: workerCount }, async () => {
      while (queue.length > 0) {
        const folder = queue.shift();
        if (!folder) break;
        const files = await collectProjectFilesRecursively(
          folder.id,
          accessToken,
          '',
          0
        );
        const grouped = groupProjectFilesByRole(files);
        projects.push({
          folderId: folder.id,
          folderName: folder.name,
          folderUrl:
            folder.webViewLink ||
            `https://drive.google.com/drive/folders/${folder.id}`,
          files,
          ...grouped,
          totalSizeBytes: files.reduce((sum, f) => sum + (f.sizeBytes || 0), 0),
        });
      }
    });
    await Promise.all(workers);
    projects.sort((a, b) => a.folderName.localeCompare(b.folderName));
  } else {
    // Single project folder pasted directly
    const files: DriveFileEntry[] = topChildren
      .filter((c) => c.mimeType !== FOLDER_MIME && isSupportedDocumentOrMediaFile(c))
      .map((child) => ({
        id: child.id,
        name: child.name,
        mimeType: child.mimeType,
        sizeBytes: Number(child.size || 0) || 0,
        modifiedTime: child.modifiedTime,
        webViewLink: child.webViewLink,
        relativePath: child.name,
        role: classifyDriveFileRole(child.name, child.mimeType),
        isGoogleWorkspaceFile:
          child.mimeType === GOOGLE_SHEET_MIME ||
          child.mimeType === GOOGLE_DOC_MIME ||
          child.mimeType === GOOGLE_SLIDE_MIME,
      }));

    if (files.length > 0) {
      const grouped = groupProjectFilesByRole(files);
      projects.push({
        folderId: rootMeta.id,
        folderName: rootMeta.name,
        folderUrl:
          rootMeta.webViewLink ||
          `https://drive.google.com/drive/folders/${rootMeta.id}`,
        files,
        ...grouped,
        totalSizeBytes: files.reduce((sum, f) => sum + (f.sizeBytes || 0), 0),
      });
    }
  }

  return {
    rootFolderId: rootMeta.id,
    rootFolderName: rootMeta.name,
    rootFolderUrl:
      rootMeta.webViewLink ||
      `https://drive.google.com/drive/folders/${rootMeta.id}`,
    projects,
  };
}

export async function downloadDriveFileAsBrowserFile(
  entry: DriveFileEntry,
  accessToken: string
): Promise<File> {
  let url = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(
    entry.id
  )}?alt=media&supportsAllDrives=true`;
  let targetFileName = entry.name;
  let fallbackMime = entry.mimeType;

  if (entry.mimeType === GOOGLE_SHEET_MIME) {
    url = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(
      entry.id
    )}/export?mimeType=text/csv`;
    targetFileName = entry.name.endsWith('.csv') ? entry.name : `${entry.name}.csv`;
    fallbackMime = 'text/csv';
  } else if (entry.mimeType === GOOGLE_DOC_MIME) {
    url = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(
      entry.id
    )}/export?mimeType=text/plain`;
    targetFileName = entry.name.endsWith('.txt') ? entry.name : `${entry.name}.txt`;
    fallbackMime = 'text/plain';
  } else if (entry.mimeType === GOOGLE_SLIDE_MIME) {
    url = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(
      entry.id
    )}/export?mimeType=application/pdf`;
    targetFileName = entry.name.endsWith('.pdf') ? entry.name : `${entry.name}.pdf`;
    fallbackMime = 'application/pdf';
  }

  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });

  if (!res.ok) {
    throwDriveApiError(res.status, undefined, `file "${entry.name}"`);
  }

  const blob = await res.blob();
  const resolvedType = blob.type || fallbackMime || 'application/octet-stream';
  return new File([blob], targetFileName, { type: resolvedType });
}
