import { getDownloadURL, ref, uploadBytes } from 'firebase/storage';
import { auth, storage } from '../lib/firebase';
import { FlatConfig, PropertyMediaItem } from '../types/property';
import { fitDataUrlToMaxLength } from '../utils/documentProcessor';

const MAX_STORAGE_UPLOAD_CHARS = 1_600_000;

export function isDataImageUrl(value: unknown): value is string {
  return typeof value === 'string' && value.trim().startsWith('data:image/');
}

function hashStringShort(input: string): string {
  let hash = 2166136261;
  const step = Math.max(1, Math.floor(input.length / 512));
  for (let i = 0; i < input.length; i += step) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `${input.length.toString(36)}-${(hash >>> 0).toString(36)}`;
}

function sanitizeStorageSegment(raw: string, fallback = 'asset'): string {
  const cleaned = raw
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
  return cleaned || fallback;
}

function getExtensionFromMime(mime: string): string {
  const clean = mime.toLowerCase();
  if (clean.includes('png')) return 'png';
  if (clean.includes('webp')) return 'webp';
  if (clean.includes('gif')) return 'gif';
  return 'jpg';
}

function dataUrlToBlob(dataUrl: string): Blob {
  const commaIdx = dataUrl.indexOf(',');
  if (commaIdx < 0) {
    throw new Error('Invalid image data URL provided for Storage upload.');
  }
  const header = dataUrl.slice(5, commaIdx);
  const body = dataUrl.slice(commaIdx + 1);
  const mime = header.split(';')[0] || 'image/jpeg';
  const isBase64 = header.includes(';base64');

  if (!isBase64) {
    return new Blob([decodeURIComponent(body)], { type: mime });
  }

  const binary = atob(body);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mime });
}

function formatStorageUploadError(err: unknown, path: string): Error {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code?: unknown }).code || '')
      : '';
  const rawMessage = err instanceof Error ? err.message : String(err);

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return new Error('Offline: unable to upload property images to Firebase Storage.');
  }
  if (code === 'storage/unauthorized' || code === 'storage/unauthenticated') {
    return new Error(
      `Firebase Storage permission denied (${code}) while uploading "${path}". Ensure Storage rules allow authorized admin uploads or re-sign in.`
    );
  }
  if (code === 'storage/quota-exceeded') {
    return new Error(
      `Firebase Storage quota exceeded (${code}) while uploading "${path}".`
    );
  }
  if (code === 'storage/bucket-not-found' || code === 'storage/project-not-found') {
    return new Error(
      `Firebase Storage bucket not configured (${code}) while uploading "${path}".`
    );
  }
  if (code === 'storage/retry-limit-exceeded') {
    return new Error(
      `Network timeout while uploading image to Firebase Storage (${path}). Please check your connection and retry.`
    );
  }
  return new Error(
    `Firebase Storage upload failed${code ? ` (${code})` : ''}: ${rawMessage}`
  );
}

export async function uploadImageDataUrlToStorage(params: {
  propertyId: string;
  folder: 'cover' | 'floor-plans' | 'media';
  nameHint: string;
  dataUrl: string;
  maxDimension?: number;
}): Promise<string> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new Error('Offline: cannot upload images to Firebase Storage while offline.');
  }
  if (!auth.currentUser) {
    throw new Error('Authentication required before uploading property images to Firebase Storage.');
  }

  let preparedUrl = params.dataUrl.trim();
  if (!preparedUrl.startsWith('data:image/')) {
    return preparedUrl;
  }

  if (preparedUrl.length > MAX_STORAGE_UPLOAD_CHARS) {
    preparedUrl = await fitDataUrlToMaxLength(
      preparedUrl,
      params.maxDimension ?? 2000,
      MAX_STORAGE_UPLOAD_CHARS
    );
  }

  const blob = dataUrlToBlob(preparedUrl);
  const ext = getExtensionFromMime(blob.type);
  const cleanPropId = sanitizeStorageSegment(params.propertyId, 'property');
  const cleanHint = sanitizeStorageSegment(params.nameHint, 'image');
  const contentHash = hashStringShort(preparedUrl);
  const objectPath = `properties/${cleanPropId}/${params.folder}/${cleanHint}-${contentHash}.${ext}`;

  try {
    const storageRef = ref(storage, objectPath);
    await uploadBytes(storageRef, blob, {
      contentType: blob.type || 'image/jpeg',
      cacheControl: 'public, max-age=31536000',
    });
    return await getDownloadURL(storageRef);
  } catch (err) {
    throw formatStorageUploadError(err, objectPath);
  }
}

export async function uploadPropertyAssetsToStorage(params: {
  propertyId: string;
  coverImage?: string;
  flatConfigs?: FlatConfig[];
  mediaItems?: Array<Omit<PropertyMediaItem, 'createdBy' | 'createdAt'>>;
}): Promise<{
  coverImage: string;
  flatConfigs: FlatConfig[];
  mediaItems: Array<Omit<PropertyMediaItem, 'createdBy' | 'createdAt'>>;
  uploadedCount: number;
}> {
  const dedupCache = new Map<string, string>();
  let uploadedCount = 0;

  const resolveUrl = async (
    rawUrl: string | undefined,
    folder: 'cover' | 'floor-plans' | 'media',
    nameHint: string,
    maxDimension?: number
  ): Promise<string> => {
    if (!rawUrl || !rawUrl.trim()) return '';
    const trimmed = rawUrl.trim();
    if (!isDataImageUrl(trimmed)) {
      return trimmed;
    }
    const existing = dedupCache.get(trimmed);
    if (existing) {
      return existing;
    }
    const downloadUrl = await uploadImageDataUrlToStorage({
      propertyId: params.propertyId,
      folder,
      nameHint,
      dataUrl: trimmed,
      maxDimension,
    });
    dedupCache.set(trimmed, downloadUrl);
    uploadedCount += 1;
    return downloadUrl;
  };

  const nextCoverImage = params.coverImage
    ? await resolveUrl(params.coverImage, 'cover', 'cover-elevation', 1800)
    : '';

  const planFields = [
    'floorPlanUrl',
    'groundFloorPlanUrl',
    'firstFloorPlanUrl',
    'secondFloorPlanUrl',
  ] as const;

  const nextFlatConfigs: FlatConfig[] = [];
  for (let i = 0; i < (params.flatConfigs || []).length; i++) {
    const cfg = params.flatConfigs![i];
    const nextCfg: FlatConfig = { ...cfg };
    for (const field of planFields) {
      const val = nextCfg[field];
      if (isDataImageUrl(val)) {
        nextCfg[field] = await resolveUrl(
          val,
          'floor-plans',
          `${cfg.id || `unit-${i + 1}`}-${field}`,
          2200
        );
      }
    }
    nextFlatConfigs.push(nextCfg);
  }

  const nextMediaItems: Array<Omit<PropertyMediaItem, 'createdBy' | 'createdAt'>> = [];
  for (let i = 0; i < (params.mediaItems || []).length; i++) {
    const item = params.mediaItems![i];
    const nextUrl = await resolveUrl(
      item.imageUrl,
      item.category === 'floor_plan' ? 'floor-plans' : 'media',
      `${item.category}-${item.id || i + 1}`,
      item.category === 'floor_plan' ? 2200 : 1800
    );
    nextMediaItems.push({
      ...item,
      imageUrl: nextUrl,
    });
  }

  return {
    coverImage: nextCoverImage,
    flatConfigs: nextFlatConfigs,
    mediaItems: nextMediaItems,
    uploadedCount,
  };
}
