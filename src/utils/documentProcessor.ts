import * as pdfjsLib from 'pdfjs-dist';
import * as XLSX from 'xlsx';

pdfjsLib.GlobalWorkerOptions.workerSrc = new URL(
  'pdfjs-dist/build/pdf.worker.min.mjs',
  import.meta.url
).toString();

export interface ExtractedPageImage {
  pageNumber: number;
  dataUrl: string;
}

export interface PreparedDocument {
  name: string;
  mimeType: string;
  formatLabel: string;
  base64?: string;
  textContent?: string;
  pageCount: number;
  pageImages: ExtractedPageImage[];
  /** Client-only raw PDF bytes kept in memory for second-pass high-res floor plan rendering. */
  rawPdfBuffer?: ArrayBuffer;
}

const DOCX_MIME =
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const DOC_MIME = 'application/msword';

// Cloud Run HTTP/1.1 request ceiling is 32 MB and Gemini inline PDF limit is ~20 MB.
// Above 7 MB raw PDF (~9.3 MB base64), extract per-page text + compressed page JPEGs in-browser.
const MAX_INLINE_RAW_PDF_BYTES = 7 * 1024 * 1024;
const MAX_EXTRACTED_TEXT_CHARS = 120000;
const MAX_RENDERED_BROCHURE_PAGES = 36;
const MAX_RENDERED_COST_SHEET_PAGES = 12;

async function readFileAsArrayBuffer(file: File): Promise<ArrayBuffer> {
  if (typeof file.arrayBuffer === 'function') {
    return file.arrayBuffer();
  }
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as ArrayBuffer);
    reader.onerror = () => reject(new Error(`Failed to read file: ${file.name}`));
    reader.readAsArrayBuffer(file);
  });
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  if (!buffer || buffer.byteLength === 0) return '';
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

function decodeUtf8Text(buffer: ArrayBuffer): string {
  const text = new TextDecoder('utf-8').decode(buffer);
  return text.replace(/^\uFEFF/, '');
}

let cachedPreferredCanvasMime: string | null = null;

function getPreferredCanvasMime(): string {
  if (cachedPreferredCanvasMime) return cachedPreferredCanvasMime;
  try {
    const probe = document.createElement('canvas');
    probe.width = 2;
    probe.height = 2;
    const webp = probe.toDataURL('image/webp', 0.85);
    cachedPreferredCanvasMime = webp.startsWith('data:image/webp')
      ? 'image/webp'
      : 'image/jpeg';
  } catch {
    cachedPreferredCanvasMime = 'image/jpeg';
  }
  return cachedPreferredCanvasMime;
}

function drawResampledToCanvas(
  source: HTMLImageElement | HTMLCanvasElement,
  sourceWidth: number,
  sourceHeight: number,
  targetW: number,
  targetH: number
): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = targetW;
  canvas.height = targetH;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Canvas context unavailable');
  }
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, targetW, targetH);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  // Two-step 50% downscale prevents aliasing/blurriness when shrinking >2x
  if (sourceWidth > targetW * 2.1 && sourceHeight > targetH * 2.1) {
    let curSource: HTMLImageElement | HTMLCanvasElement = source;
    let curW = sourceWidth;
    let curH = sourceHeight;
    const tempCanvases: HTMLCanvasElement[] = [];

    while (curW * 0.5 > targetW * 1.25 && curH * 0.5 > targetH * 1.25) {
      const nextW = Math.max(targetW, Math.round(curW * 0.5));
      const nextH = Math.max(targetH, Math.round(curH * 0.5));
      const stepCanvas = document.createElement('canvas');
      stepCanvas.width = nextW;
      stepCanvas.height = nextH;
      const stepCtx = stepCanvas.getContext('2d');
      if (!stepCtx) break;
      stepCtx.fillStyle = '#FFFFFF';
      stepCtx.fillRect(0, 0, nextW, nextH);
      stepCtx.imageSmoothingEnabled = true;
      stepCtx.imageSmoothingQuality = 'high';
      stepCtx.drawImage(curSource, 0, 0, nextW, nextH);
      tempCanvases.push(stepCanvas);
      curSource = stepCanvas;
      curW = nextW;
      curH = nextH;
    }

    ctx.drawImage(curSource, 0, 0, targetW, targetH);
    tempCanvases.forEach((c) => {
      c.width = 0;
      c.height = 0;
    });
  } else {
    ctx.drawImage(source, 0, 0, targetW, targetH);
  }

  return canvas;
}

function isCanvasNearlyBlank(canvas: HTMLCanvasElement): boolean {
  try {
    const sampleSize = 24;
    const probe = document.createElement('canvas');
    probe.width = sampleSize;
    probe.height = sampleSize;
    const pCtx = probe.getContext('2d');
    if (!pCtx) return false;
    pCtx.fillStyle = '#FFFFFF';
    pCtx.fillRect(0, 0, sampleSize, sampleSize);
    pCtx.drawImage(canvas, 0, 0, sampleSize, sampleSize);
    const { data } = pCtx.getImageData(0, 0, sampleSize, sampleSize);
    probe.width = 0;
    probe.height = 0;

    // Sample corner color as background baseline and count pixels that diverge meaningfully
    const bgR = data[0];
    const bgG = data[1];
    const bgB = data[2];
    let distinctPixels = 0;
    const totalPixels = sampleSize * sampleSize;
    for (let i = 0; i < data.length; i += 4) {
      const dr = Math.abs(data[i] - bgR);
      const dg = Math.abs(data[i + 1] - bgG);
      const db = Math.abs(data[i + 2] - bgB);
      if (dr + dg + db > 28) {
        distinctPixels += 1;
      }
    }
    // Nearly uniform solid page with almost zero visual variance
    return distinctPixels / totalPixels < 0.012;
  } catch {
    return false;
  }
}

function encodeCanvasWithinBudget(
  sourceCanvas: HTMLCanvasElement,
  maxCharLength: number,
  minQuality = 0.54,
  minWidth = 760
): string {
  const mime = getPreferredCanvasMime();
  let workingCanvas = sourceCanvas;
  let bestOutput = workingCanvas.toDataURL(mime, 0.94);
  if (bestOutput.length <= maxCharLength) {
    return bestOutput;
  }

  const binarySearchQuality = (
    canvas: HTMLCanvasElement,
    floorQ = minQuality
  ): string | null => {
    let low = floorQ;
    let high = 0.94;
    let found: string | null = null;
    for (let i = 0; i < 6; i++) {
      const mid = Number(((low + high) / 2).toFixed(3));
      const candidate = canvas.toDataURL(mime, mid);
      if (candidate.length <= maxCharLength) {
        found = candidate;
        low = mid;
      } else {
        high = mid;
      }
    }
    return found;
  };

  const firstFit = binarySearchQuality(workingCanvas, minQuality);
  if (firstFit) {
    return firstFit;
  }

  // Gradual resolution trim only when even minQuality exceeds Firestore byte limit
  if (workingCanvas.width > Math.max(820, minWidth)) {
    const ratio = Math.max(
      0.72,
      Math.min(0.9, Math.sqrt(maxCharLength / Math.max(1, bestOutput.length)) * 1.1)
    );
    const nextW = Math.max(minWidth, Math.round(workingCanvas.width * ratio));
    const nextH = Math.max(
      1,
      Math.round((workingCanvas.height * nextW) / Math.max(1, workingCanvas.width))
    );
    const resized = drawResampledToCanvas(
      workingCanvas,
      workingCanvas.width,
      workingCanvas.height,
      nextW,
      nextH
    );
    const resizedFit = binarySearchQuality(resized, Math.max(0.58, minQuality - 0.08));
    const fallbackOut = resizedFit || resized.toDataURL(mime, Math.max(0.58, minQuality - 0.08));
    resized.width = 0;
    resized.height = 0;
    return fallbackOut;
  }

  return workingCanvas.toDataURL(mime, minQuality);
}

export async function compressImageDataUrl(
  sourceDataUrl: string,
  maxWidth = 1800,
  maxCharLength = 338000,
  options?: {
    preserveOriginalIfUnderBudget?: boolean;
    minQuality?: number;
    minWidth?: number;
  }
): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      try {
        if (
          options?.preserveOriginalIfUnderBudget &&
          sourceDataUrl.startsWith('data:image/') &&
          sourceDataUrl.length <= maxCharLength &&
          img.width <= maxWidth
        ) {
          resolve(sourceDataUrl);
          return;
        }
        const scale = img.width > maxWidth ? maxWidth / img.width : 1;
        const targetW = Math.max(1, Math.round(img.width * scale));
        const targetH = Math.max(1, Math.round(img.height * scale));
        const canvas = drawResampledToCanvas(
          img,
          img.width,
          img.height,
          targetW,
          targetH
        );
        const output = encodeCanvasWithinBudget(
          canvas,
          maxCharLength,
          options?.minQuality ?? 0.56,
          options?.minWidth ?? 760
        );
        canvas.width = 0;
        canvas.height = 0;
        resolve(output);
      } catch (err) {
        reject(err);
      }
    };
    img.onerror = () => reject(new Error('Failed to decode image for compression.'));
    img.src = sourceDataUrl;
  });
}

export async function fitDataUrlToMaxLength(
  dataUrl: string,
  maxWidth = 1440,
  maxCharLength = 242000,
  options?: { minWidth?: number; minQuality?: number }
): Promise<string> {
  if (!dataUrl || !dataUrl.startsWith('data:') || dataUrl.length <= maxCharLength) {
    return dataUrl;
  }
  return compressImageDataUrl(dataUrl, maxWidth, maxCharLength, {
    minWidth: options?.minWidth,
    minQuality: options?.minQuality,
  });
}

export async function compressImageFile(
  file: File,
  maxWidth = 1800,
  maxCharLength = 338000,
  options?: {
    preserveOriginalIfUnderBudget?: boolean;
    minQuality?: number;
    minWidth?: number;
  }
): Promise<string> {
  const buffer = await readFileAsArrayBuffer(file);
  const base64 = arrayBufferToBase64(buffer);
  const mimeType = file.type || 'image/jpeg';
  const rawUrl = `data:${mimeType};base64,${base64}`;
  return compressImageDataUrl(rawUrl, maxWidth, maxCharLength, options);
}

interface PixelRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface ProbeAnalysisResult {
  rect: PixelRect;
  foundSplitGutter: boolean;
  trimmedSignificantMargin: boolean;
}

function analyzeSingleCleanPanelInImage(
  img: HTMLImageElement,
  initialRect: PixelRect
): ProbeAnalysisResult {
  const { x: baseX, y: baseY, w: baseW, h: baseH } = initialRect;
  if (baseW < 40 || baseH < 40) {
    return { rect: initialRect, foundSplitGutter: false, trimmedSignificantMargin: false };
  }

  const maxProbeDim = 960;
  const scale = Math.min(1, maxProbeDim / Math.max(baseW, baseH));
  const pw = Math.max(24, Math.round(baseW * scale));
  const ph = Math.max(24, Math.round(baseH * scale));

  const probeCanvas = document.createElement('canvas');
  probeCanvas.width = pw;
  probeCanvas.height = ph;
  const pCtx = probeCanvas.getContext('2d', { willReadFrequently: true });
  if (!pCtx) {
    return { rect: initialRect, foundSplitGutter: false, trimmedSignificantMargin: false };
  }

  // Disable bilinear smoothing so narrow 2px-6px white brochure dividers stay crisp
  pCtx.imageSmoothingEnabled = false;
  pCtx.drawImage(img, baseX, baseY, baseW, baseH, 0, 0, pw, ph);
  const pixels = pCtx.getImageData(0, 0, pw, ph).data;
  probeCanvas.width = 0;
  probeCanvas.height = 0;

  const getPx = (px: number, py: number) => {
    const idx = (py * pw + px) * 4;
    const r = pixels[idx];
    const g = pixels[idx + 1];
    const b = pixels[idx + 2];
    const luma = 0.299 * r + 0.587 * g + 0.114 * b;
    const chroma = Math.max(r, g, b) - Math.min(r, g, b);
    return { r, g, b, luma, chroma };
  };

  const isRowOuterMargin = (
    py: number,
    x1: number,
    x2: number,
    allowPatternedFooter: boolean
  ): boolean => {
    const len = x2 - x1;
    if (len < 8) return false;
    let lightCount = 0;
    let smoothCount = 0;
    let sameAsEdgeCount = 0;
    const edgePx = getPx(x1, py);
    let prev = edgePx;

    for (let x = x1; x < x2; x++) {
      const p = getPx(x, py);
      if (p.luma >= 236 && p.chroma <= 18) lightCount++;
      else if (allowPatternedFooter && p.luma >= 218 && p.chroma <= 26) lightCount++;

      const edgeDiff =
        Math.abs(p.r - edgePx.r) + Math.abs(p.g - edgePx.g) + Math.abs(p.b - edgePx.b);
      if (edgeDiff <= 32) sameAsEdgeCount++;

      const stepDiff =
        Math.abs(p.r - prev.r) + Math.abs(p.g - prev.g) + Math.abs(p.b - prev.b);
      if (stepDiff <= 22) smoothCount++;
      prev = p;
    }

    const lightFrac = lightCount / len;
    const smoothFrac = smoothCount / len;
    const flatFrac = sameAsEdgeCount / len;

    if (flatFrac >= 0.94 && smoothFrac >= 0.92) return true;
    if (allowPatternedFooter) {
      return lightFrac >= 0.84 && smoothFrac >= 0.85;
    }
    return lightFrac >= 0.92 && smoothFrac >= 0.9;
  };

  const isColOuterMargin = (px: number, y1: number, y2: number): boolean => {
    const len = y2 - y1;
    if (len < 8) return false;
    let lightCount = 0;
    let smoothCount = 0;
    let sameAsEdgeCount = 0;
    const edgePx = getPx(px, y1);
    let prev = edgePx;

    for (let y = y1; y < y2; y++) {
      const p = getPx(px, y);
      if (p.luma >= 236 && p.chroma <= 18) lightCount++;
      const edgeDiff =
        Math.abs(p.r - edgePx.r) + Math.abs(p.g - edgePx.g) + Math.abs(p.b - edgePx.b);
      if (edgeDiff <= 32) sameAsEdgeCount++;
      const stepDiff =
        Math.abs(p.r - prev.r) + Math.abs(p.g - prev.g) + Math.abs(p.b - prev.b);
      if (stepDiff <= 22) smoothCount++;
      prev = p;
    }

    return (
      (sameAsEdgeCount / len >= 0.94 && smoothCount / len >= 0.92) ||
      (lightCount / len >= 0.92 && smoothCount / len >= 0.9)
    );
  };

  const trimMargins = (rect: PixelRect): PixelRect => {
    let x1 = rect.x;
    let y1 = rect.y;
    let x2 = rect.x + rect.w;
    let y2 = rect.y + rect.h;

    const maxTopTrim = Math.floor(rect.h * 0.22);
    const maxBottomTrim = Math.floor(rect.h * 0.28);
    const maxSideTrim = Math.floor(rect.w * 0.2);

    let trimmed = 0;
    while (trimmed < maxTopTrim && y2 - y1 > 16 && isRowOuterMargin(y1, x1, x2, false)) {
      y1++;
      trimmed++;
    }

    trimmed = 0;
    while (
      trimmed < maxBottomTrim &&
      y2 - y1 > 16 &&
      isRowOuterMargin(y2 - 1, x1, x2, true)
    ) {
      y2--;
      trimmed++;
    }

    trimmed = 0;
    while (trimmed < maxSideTrim && x2 - x1 > 16 && isColOuterMargin(x1, y1, y2)) {
      x1++;
      trimmed++;
    }

    trimmed = 0;
    while (trimmed < maxSideTrim && x2 - x1 > 16 && isColOuterMargin(x2 - 1, y1, y2)) {
      x2--;
      trimmed++;
    }

    return { x: x1, y: y1, w: Math.max(1, x2 - x1), h: Math.max(1, y2 - y1) };
  };

  const computeRegionVisualMetrics = (rect: PixelRect): { richness: number; nonBlankFrac: number } => {
    if (rect.w < 6 || rect.h < 6) return { richness: 0, nonBlankFrac: 0 };
    let gradSum = 0;
    let nonWhite = 0;
    let samples = 0;
    for (let y = rect.y + 1; y < rect.y + rect.h; y += 2) {
      for (let x = rect.x + 1; x < rect.x + rect.w; x += 2) {
        const c = getPx(x, y);
        const l = getPx(x - 1, y);
        const t = getPx(x, y - 1);
        gradSum += Math.abs(c.luma - l.luma) + Math.abs(c.luma - t.luma);
        if (c.luma < 238 || c.chroma > 20) nonWhite++;
        samples++;
      }
    }
    if (samples === 0) return { richness: 0, nonBlankFrac: 0 };
    return {
      richness: gradSum / samples,
      nonBlankFrac: nonWhite / samples,
    };
  };

  const isVerticalGutterCol = (px: number, y1: number, y2: number): boolean => {
    const len = y2 - y1;
    if (len < 20) return false;
    const stepY = Math.max(1, Math.floor(len / 140));
    let samples = 0;
    let whiteFlat = 0;
    let brightRidge = 0;
    let smoothVert = 0;
    let sameTone = 0;
    const midPx = getPx(px, Math.floor((y1 + y2) / 2));
    const topPx = getPx(px, y1 + Math.min(4, Math.floor(len * 0.05)));
    let prev = getPx(px, y1);
    const hasNeighbors = px >= 4 && px + 4 < pw;

    for (let y = y1; y < y2; y += stepY) {
      const p = getPx(px, y);
      samples++;
      if (p.luma >= 210 && p.chroma <= 32) whiteFlat++;
      if (hasNeighbors && p.luma >= 192 && p.chroma <= 34) {
        const lLuma = getPx(px - 4, y).luma;
        const rLuma = getPx(px + 4, y).luma;
        if (p.luma >= Math.min(lLuma, rLuma) + 22) {
          brightRidge++;
        }
      }
      if (
        Math.abs(p.r - midPx.r) + Math.abs(p.g - midPx.g) + Math.abs(p.b - midPx.b) <= 28 ||
        Math.abs(p.r - topPx.r) + Math.abs(p.g - topPx.g) + Math.abs(p.b - topPx.b) <= 28
      ) {
        sameTone++;
      }
      if (
        Math.abs(p.r - prev.r) + Math.abs(p.g - prev.g) + Math.abs(p.b - prev.b) <= 24
      ) {
        smoothVert++;
      }
      prev = p;
    }

    if (samples === 0) return false;
    const whiteFrac = whiteFlat / samples;
    const ridgeFrac = brightRidge / samples;
    const toneFrac = sameTone / samples;
    const smoothFrac = smoothVert / samples;

    return (
      (whiteFrac >= 0.86 && smoothFrac >= 0.86) ||
      (ridgeFrac >= 0.84 && smoothFrac >= 0.84) ||
      (toneFrac >= 0.94 && smoothFrac >= 0.92 && (midPx.luma >= 200 || midPx.luma <= 36))
    );
  };

  const isHorizontalGutterRow = (py: number, x1: number, x2: number): boolean => {
    const len = x2 - x1;
    if (len < 20) return false;
    const stepX = Math.max(1, Math.floor(len / 140));
    let samples = 0;
    let whiteFlat = 0;
    let brightRidge = 0;
    let smoothHoriz = 0;
    let sameTone = 0;
    const midPx = getPx(Math.floor((x1 + x2) / 2), py);
    let prev = getPx(x1, py);
    const hasNeighbors = py >= 4 && py + 4 < ph;

    for (let x = x1; x < x2; x += stepX) {
      const p = getPx(x, py);
      samples++;
      if (p.luma >= 210 && p.chroma <= 32) whiteFlat++;
      if (hasNeighbors && p.luma >= 192 && p.chroma <= 34) {
        const tLuma = getPx(x, py - 4).luma;
        const bLuma = getPx(x, py + 4).luma;
        if (p.luma >= Math.min(tLuma, bLuma) + 22) {
          brightRidge++;
        }
      }
      if (
        Math.abs(p.r - midPx.r) + Math.abs(p.g - midPx.g) + Math.abs(p.b - midPx.b) <= 26
      ) {
        sameTone++;
      }
      if (
        Math.abs(p.r - prev.r) + Math.abs(p.g - prev.g) + Math.abs(p.b - prev.b) <= 24
      ) {
        smoothHoriz++;
      }
      prev = p;
    }

    if (samples === 0) return false;
    const whiteFrac = whiteFlat / samples;
    const ridgeFrac = brightRidge / samples;
    const toneFrac = sameTone / samples;
    const smoothFrac = smoothHoriz / samples;
    return (
      (whiteFrac >= 0.87 && smoothFrac >= 0.87) ||
      (ridgeFrac >= 0.85 && smoothFrac >= 0.85) ||
      (toneFrac >= 0.94 && smoothFrac >= 0.92 && (midPx.luma >= 200 || midPx.luma <= 36))
    );
  };

  const findBestGutterSplit = (
    rect: PixelRect
  ): { axis: 'v' | 'h'; first: PixelRect; second: PixelRect } | null => {
    const minSideFrac = 0.12;
    const xStart = rect.x + Math.max(6, Math.round(rect.w * minSideFrac));
    const xEnd = rect.x + rect.w - Math.max(6, Math.round(rect.w * minSideFrac));

    let bestVertical: { bandStart: number; bandEnd: number; score: number } | null = null;
    let runStart = -1;
    for (let x = xStart; x <= xEnd; x++) {
      const isGutter = x < xEnd && isVerticalGutterCol(x, rect.y, rect.y + rect.h);
      if (isGutter) {
        if (runStart === -1) runStart = x;
      } else if (runStart !== -1) {
        const bandStart = runStart;
        const bandEnd = x;
        const bandW = bandEnd - bandStart;
        const leftRect: PixelRect = {
          x: rect.x,
          y: rect.y,
          w: bandStart - rect.x,
          h: rect.h,
        };
        const rightRect: PixelRect = {
          x: bandEnd,
          y: rect.y,
          w: rect.x + rect.w - bandEnd,
          h: rect.h,
        };
        const lm = computeRegionVisualMetrics(leftRect);
        const rm = computeRegionVisualMetrics(rightRect);
        // Require photographic content on BOTH sides of the divider
        if (lm.richness >= 5 && lm.nonBlankFrac >= 0.25 && rm.richness >= 5 && rm.nonBlankFrac >= 0.25) {
          const splitScore =
            Math.min(leftRect.w, rightRect.w) * 1.5 + bandW * 4 + Math.min(lm.richness, rm.richness);
          if (!bestVertical || splitScore > bestVertical.score) {
            bestVertical = { bandStart, bandEnd, score: splitScore };
          }
        }
        runStart = -1;
      }
    }

    const yStart = rect.y + Math.max(6, Math.round(rect.h * minSideFrac));
    const yEnd = rect.y + rect.h - Math.max(6, Math.round(rect.h * minSideFrac));

    let bestHorizontal: { bandStart: number; bandEnd: number; score: number } | null = null;
    runStart = -1;
    for (let y = yStart; y <= yEnd; y++) {
      const isGutter = y < yEnd && isHorizontalGutterRow(y, rect.x, rect.x + rect.w);
      if (isGutter) {
        if (runStart === -1) runStart = y;
      } else if (runStart !== -1) {
        const bandStart = runStart;
        const bandEnd = y;
        const bandH = bandEnd - bandStart;
        const topRect: PixelRect = {
          x: rect.x,
          y: rect.y,
          w: rect.w,
          h: bandStart - rect.y,
        };
        const bottomRect: PixelRect = {
          x: rect.x,
          y: bandEnd,
          w: rect.w,
          h: rect.y + rect.h - bandEnd,
        };
        const tm = computeRegionVisualMetrics(topRect);
        const bm = computeRegionVisualMetrics(bottomRect);
        if (tm.richness >= 5 && tm.nonBlankFrac >= 0.25 && bm.richness >= 5 && bm.nonBlankFrac >= 0.25) {
          const splitScore =
            Math.min(topRect.h, bottomRect.h) * 1.5 + bandH * 4 + Math.min(tm.richness, bm.richness);
          if (!bestHorizontal || splitScore > bestHorizontal.score) {
            bestHorizontal = { bandStart, bandEnd, score: splitScore };
          }
        }
        runStart = -1;
      }
    }

    if (bestVertical && (!bestHorizontal || bestVertical.score >= bestHorizontal.score)) {
      return {
        axis: 'v',
        first: {
          x: rect.x,
          y: rect.y,
          w: bestVertical.bandStart - rect.x,
          h: rect.h,
        },
        second: {
          x: bestVertical.bandEnd,
          y: rect.y,
          w: rect.x + rect.w - bestVertical.bandEnd,
          h: rect.h,
        },
      };
    }

    if (bestHorizontal) {
      return {
        axis: 'h',
        first: {
          x: rect.x,
          y: rect.y,
          w: rect.w,
          h: bestHorizontal.bandStart - rect.y,
        },
        second: {
          x: rect.x,
          y: bestHorizontal.bandEnd,
          w: rect.w,
          h: rect.y + rect.h - bestHorizontal.bandEnd,
        },
      };
    }

    return null;
  };

  const rootTrimmed = trimMargins({ x: 0, y: 0, w: pw, h: ph });
  const candidates: PixelRect[] = [];
  let foundSplitGutter = false;

  const collectCleanPanels = (rect: PixelRect, depth: number) => {
    const trimmed = trimMargins(rect);
    if (trimmed.w < 12 || trimmed.h < 12) return;
    if (depth < 2) {
      const split = findBestGutterSplit(trimmed);
      if (split) {
        foundSplitGutter = true;
        collectCleanPanels(split.first, depth + 1);
        collectCleanPanels(split.second, depth + 1);
        return;
      }
    }
    candidates.push(trimmed);
  };

  collectCleanPanels(rootTrimmed, 0);

  let chosen = rootTrimmed;
  if (candidates.length > 0) {
    let bestScore = -1;
    for (const c of candidates) {
      const metrics = computeRegionVisualMetrics(c);
      if (metrics.nonBlankFrac < 0.2 || metrics.richness < 3) continue;
      const area = c.w * c.h;
      const widthShare = c.w / Math.max(1, rootTrimmed.w);
      const heightShare = c.h / Math.max(1, rootTrimmed.h);
      const aspect = c.w / Math.max(1, c.h);

      let completeness = 1;
      if (widthShare < 0.36) completeness *= 0.35;
      if (heightShare < 0.36) completeness *= 0.45;
      if (aspect < 0.72) completeness *= 0.55;
      else if (aspect >= 0.92 && aspect <= 2.35) completeness *= 1.15;

      const richnessFactor = 0.7 + Math.min(1.3, metrics.richness / 18);
      const score = area * completeness * richnessFactor;
      if (score > bestScore) {
        bestScore = score;
        chosen = c;
      }
    }
  }

  const trimmedMarginAreaRatio =
    1 - (rootTrimmed.w * rootTrimmed.h) / Math.max(1, pw * ph);
  const trimmedSignificantMargin = trimmedMarginAreaRatio > 0.08;

  const invScaleX = baseW / pw;
  const invScaleY = baseH / ph;

  const finalSx = Math.max(baseX, Math.round(baseX + chosen.x * invScaleX));
  const finalSy = Math.max(baseY, Math.round(baseY + chosen.y * invScaleY));
  const finalEx = Math.min(baseX + baseW, Math.round(baseX + (chosen.x + chosen.w) * invScaleX));
  const finalEy = Math.min(baseY + baseH, Math.round(baseY + (chosen.y + chosen.h) * invScaleY));

  return {
    rect: {
      x: finalSx,
      y: finalSy,
      w: Math.max(1, finalEx - finalSx),
      h: Math.max(1, finalEy - finalSy),
    },
    foundSplitGutter,
    trimmedSignificantMargin,
  };
}

const COLLAGE_SANITIZE_CACHE = new Map<string, string>();
const MAX_COLLAGE_CACHE_ENTRIES = 80;

export async function sanitizeElevationCollageIfNeeded(
  sourceDataUrl: string,
  options?: {
    targetAspect?: number;
    maxWidth?: number;
    maxCharLength?: number;
  }
): Promise<string> {
  const isProcessable =
    Boolean(sourceDataUrl) &&
    (sourceDataUrl.startsWith('data:image/') ||
      sourceDataUrl.startsWith('http://') ||
      sourceDataUrl.startsWith('https://') ||
      sourceDataUrl.startsWith('/'));
  if (!isProcessable) {
    return sourceDataUrl;
  }
  const cacheKey = `${options?.targetAspect ?? 'nat'}:${sourceDataUrl.slice(0, 96)}:${sourceDataUrl.length}`;
  const cached = COLLAGE_SANITIZE_CACHE.get(cacheKey);
  if (cached) return cached;

  const cleaned = await extractNeatMasterElevationImage(sourceDataUrl, {
    focalPoint: 'center',
    targetAspect: options?.targetAspect,
    preservePanelAspect: !options?.targetAspect,
    onlyModifyIfCollageOrMargin: true,
    maxWidth: options?.maxWidth ?? 1600,
    maxCharLength: options?.maxCharLength ?? 240000,
  });

  if (COLLAGE_SANITIZE_CACHE.size >= MAX_COLLAGE_CACHE_ENTRIES) {
    const oldestKey = COLLAGE_SANITIZE_CACHE.keys().next().value;
    if (oldestKey) COLLAGE_SANITIZE_CACHE.delete(oldestKey);
  }
  COLLAGE_SANITIZE_CACHE.set(cacheKey, cleaned);
  return cleaned;
}

export async function extractNeatMasterElevationImage(
  sourceDataUrl: string,
  options?: {
    cropBox?: {
      yMin?: number;
      xMin?: number;
      yMax?: number;
      xMax?: number;
    };
    focalPoint?: string;
    targetAspect?: number;
    preservePanelAspect?: boolean;
    onlyModifyIfCollageOrMargin?: boolean;
    maxWidth?: number;
    maxCharLength?: number;
  }
): Promise<string> {
  const isProcessable =
    Boolean(sourceDataUrl) &&
    (sourceDataUrl.startsWith('data:image/') ||
      sourceDataUrl.startsWith('http://') ||
      sourceDataUrl.startsWith('https://') ||
      sourceDataUrl.startsWith('/'));
  if (!isProcessable) {
    return sourceDataUrl;
  }

  const preservePanelAspect = Boolean(options?.preservePanelAspect);
  const targetAspect = preservePanelAspect ? undefined : options?.targetAspect ?? 16 / 10;
  const maxWidth = options?.maxWidth ?? 1600;
  const maxCharLength = options?.maxCharLength ?? 240000;

  return new Promise((resolve) => {
    const img = new Image();
    if (!sourceDataUrl.startsWith('data:')) {
      img.crossOrigin = 'anonymous';
    }
    img.onload = () => {
      try {
        const imgW = img.naturalWidth || img.width;
        const imgH = img.naturalHeight || img.height;
        if (!imgW || !imgH) {
          resolve(sourceDataUrl);
          return;
        }

        // 1. Start from Gemini normalized 0..1000 cropBox if valid & meaningful
        let sx = 0;
        let sy = 0;
        let sw = imgW;
        let sh = imgH;
        let hasValidGeminiCrop = false;

        const cb = options?.cropBox;
        if (
          cb &&
          Number.isFinite(cb.xMin) &&
          Number.isFinite(cb.xMax) &&
          Number.isFinite(cb.yMin) &&
          Number.isFinite(cb.yMax)
        ) {
          const x1 = Math.max(0, Math.min(1000, Number(cb.xMin))) / 1000;
          const x2 = Math.max(0, Math.min(1000, Number(cb.xMax))) / 1000;
          const y1 = Math.max(0, Math.min(1000, Number(cb.yMin))) / 1000;
          const y2 = Math.max(0, Math.min(1000, Number(cb.yMax))) / 1000;
          if (x2 - x1 >= 0.25 && y2 - y1 >= 0.22) {
            sx = Math.round(x1 * imgW);
            sy = Math.round(y1 * imgH);
            sw = Math.max(1, Math.round((x2 - x1) * imgW));
            sh = Math.max(1, Math.round((y2 - y1) * imgH));
            hasValidGeminiCrop = x2 - x1 < 0.96 || y2 - y1 < 0.96;
          }
        }

        // 2. Enforce single uncut panel isolation: strip outer brochure margins, patterned footers,
        //    and vertical/horizontal split-gutter dividers separating multi-image collages.
        const analysis = analyzeSingleCleanPanelInImage(img, {
          x: sx,
          y: sy,
          w: sw,
          h: sh,
        });

        if (
          options?.onlyModifyIfCollageOrMargin &&
          !analysis.foundSplitGutter &&
          !analysis.trimmedSignificantMargin &&
          !hasValidGeminiCrop
        ) {
          resolve(sourceDataUrl);
          return;
        }

        const safePanel = analysis.rect;
        sx = safePanel.x;
        sy = safePanel.y;
        sw = safePanel.w;
        sh = safePanel.h;

        // 3. Harmonize crop rect cleanly toward target aspect ratio STRICTLY INSIDE safePanel
        //    so we never re-expand across a stripped gutter into an adjacent partial panel.
        if (targetAspect) {
          const currentRatio = sw / Math.max(1, sh);
          const focal = (options?.focalPoint || 'center').toLowerCase();
          const verticalBias = focal === 'top' ? 0.14 : focal === 'bottom' ? 0.78 : 0.34;

          if (currentRatio < targetAspect * 0.92) {
            const desiredH = Math.max(1, Math.round(sw / targetAspect));
            const maxShift = Math.max(0, sh - desiredH);
            sy = sy + Math.round(maxShift * verticalBias);
            sh = Math.min(desiredH, safePanel.y + safePanel.h - sy);
          } else if (currentRatio > targetAspect * 1.15) {
            const panelBottom = safePanel.y + safePanel.h;
            const idealH = Math.min(safePanel.h, Math.round(sw / targetAspect));
            if (idealH > sh) {
              const extraH = idealH - sh;
              const addTop = Math.round(extraH * 0.55);
              sy = Math.max(safePanel.y, sy - addTop);
              sh = Math.min(panelBottom - sy, idealH);
              if (sh < idealH && sy > safePanel.y) {
                const deficit = idealH - sh;
                sy = Math.max(safePanel.y, sy - deficit);
                sh = Math.min(panelBottom - sy, idealH);
              }
            }
            const updatedRatio = sw / Math.max(1, sh);
            if (updatedRatio > targetAspect * 1.24) {
              const desiredW = Math.max(
                1,
                Math.round(sh * Math.min(2.02, targetAspect * 1.24))
              );
              const maxShiftX = Math.max(0, sw - desiredW);
              sx = sx + Math.round(maxShiftX * 0.5);
              sw = desiredW;
            }
          }
        }

        const outW = Math.max(1, Math.min(maxWidth, sw));
        const outH = Math.max(1, Math.round((outW * sh) / Math.max(1, sw)));

        const canvas = document.createElement('canvas');
        canvas.width = outW;
        canvas.height = outH;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(sourceDataUrl);
          return;
        }

        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, outW, outH);
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(img, sx, sy, sw, sh, 0, 0, outW, outH);

        const encoded = encodeCanvasWithinBudget(canvas, maxCharLength, 0.56);
        canvas.width = 0;
        canvas.height = 0;
        resolve(encoded);
      } catch {
        resolve(sourceDataUrl);
      }
    };
    img.onerror = () => resolve(sourceDataUrl);
    img.src = sourceDataUrl;
  });
}

export interface NormalizedCropBox {
  yMin: number;
  xMin: number;
  yMax: number;
  xMax: number;
}

export function isMeaningfulSubRegionCrop(box?: {
  yMin?: number;
  xMin?: number;
  yMax?: number;
  xMax?: number;
}): box is NormalizedCropBox {
  if (!box) return false;
  const xMin = Number(box.xMin);
  const xMax = Number(box.xMax);
  const yMin = Number(box.yMin);
  const yMax = Number(box.yMax);
  if (
    !Number.isFinite(xMin) ||
    !Number.isFinite(xMax) ||
    !Number.isFinite(yMin) ||
    !Number.isFinite(yMax)
  ) {
    return false;
  }
  const w = xMax - xMin;
  const h = yMax - yMin;
  // Valid box covering at least 10% each side, and meaningfully narrower than entire sheet
  return (
    xMin >= 0 &&
    yMin >= 0 &&
    xMax <= 1000 &&
    yMax <= 1000 &&
    w >= 100 &&
    h >= 100 &&
    (w < 940 || h < 940)
  );
}

export async function cropFloorPlanRegion(
  sourceDataUrl: string,
  cropBox: NormalizedCropBox,
  options?: {
    padFraction?: number;
    maxWidth?: number;
    maxCharLength?: number;
  }
): Promise<string> {
  const isProcessable =
    Boolean(sourceDataUrl) &&
    (sourceDataUrl.startsWith('data:image/') ||
      sourceDataUrl.startsWith('http://') ||
      sourceDataUrl.startsWith('https://') ||
      sourceDataUrl.startsWith('/'));
  if (!isProcessable) return sourceDataUrl;

  const padFraction = options?.padFraction ?? 0.015;
  const maxWidth = options?.maxWidth ?? 1440;
  const maxCharLength = options?.maxCharLength ?? 145000;

  return new Promise((resolve) => {
    const img = new Image();
    if (!sourceDataUrl.startsWith('data:')) {
      img.crossOrigin = 'anonymous';
    }
    img.onload = () => {
      try {
        const imgW = img.naturalWidth || img.width;
        const imgH = img.naturalHeight || img.height;
        if (!imgW || !imgH) {
          resolve(sourceDataUrl);
          return;
        }

        const x1Frac = Math.max(0, Math.min(1, cropBox.xMin / 1000));
        const x2Frac = Math.max(0, Math.min(1, cropBox.xMax / 1000));
        const y1Frac = Math.max(0, Math.min(1, cropBox.yMin / 1000));
        const y2Frac = Math.max(0, Math.min(1, cropBox.yMax / 1000));

        if (x2Frac - x1Frac < 0.08 || y2Frac - y1Frac < 0.08) {
          resolve(sourceDataUrl);
          return;
        }

        const padX = Math.round((x2Frac - x1Frac) * imgW * padFraction);
        const padY = Math.round((y2Frac - y1Frac) * imgH * padFraction);

        const sx = Math.max(0, Math.round(x1Frac * imgW) - padX);
        const sy = Math.max(0, Math.round(y1Frac * imgH) - padY);
        const ex = Math.min(imgW, Math.round(x2Frac * imgW) + padX);
        const ey = Math.min(imgH, Math.round(y2Frac * imgH) + padY);
        const sw = Math.max(1, ex - sx);
        const sh = Math.max(1, ey - sy);

        const outW = Math.max(1, Math.min(maxWidth, sw));
        const outH = Math.max(1, Math.round((outW * sh) / sw));

        const canvas = document.createElement('canvas');
        canvas.width = outW;
        canvas.height = outH;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(sourceDataUrl);
          return;
        }

        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, outW, outH);
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(img, sx, sy, sw, sh, 0, 0, outW, outH);

        const encoded = encodeCanvasWithinBudget(canvas, maxCharLength, 0.64, 720);
        canvas.width = 0;
        canvas.height = 0;
        resolve(encoded || sourceDataUrl);
      } catch {
        resolve(sourceDataUrl);
      }
    };
    img.onerror = () => resolve(sourceDataUrl);
    img.src = sourceDataUrl;
  });
}

const HIGH_SIGNAL_PDF_REGEX =
  /\b(entrance\s*arch|floor\s*plan|unit\s*plan|typical\s*plan|master\s*plan|site\s*plan|layout|elevation|tower|block|bhk|sft|sq\.?\s*ft|sq\.?\s*yd|villa|plot|rera|location|highlight|clubhouse|amenit|park|courtyard|walking|play\s*area|model\s*flat|interior|about\s*builder|developer|price|cost|specification|schedule|acre|unit|facing)\b/i;

const HIGH_SIGNAL_FLOOR_PLAN_REGEX =
  /\b(floor\s*plan|unit\s*plan|typical\s*plan|flat\s*plan|villa\s*plan|ground\s*floor|first\s*floor|second\s*floor|carpet\s*area|super\s*built|living\s*\/?\s*dining|master\s*bedroom)\b/i;

const CONTACT_ONLY_PDF_REGEX =
  /\b(contact\s*us|corporate\s*office|site\s*office|for\s*bookings\s*call|toll\s*free|disclaimer\s*:|thank\s*you\s*for\s*your\s*interest)\b/i;

function selectPdfPagesToRender(
  totalPages: number,
  pageTexts: Map<number, string>,
  maxRenderPages: number
): number[] {
  if (totalPages <= maxRenderPages) {
    return Array.from({ length: totalPages }, (_, i) => i + 1);
  }

  const chosen = new Set<number>();
  for (let p = 1; p <= Math.min(8, totalPages); p++) {
    const txt = pageTexts.get(p) || '';
    if (!CONTACT_ONLY_PDF_REGEX.test(txt) || HIGH_SIGNAL_PDF_REGEX.test(txt)) {
      chosen.add(p);
    }
  }

  for (let p = 1; p <= totalPages && chosen.size < maxRenderPages; p++) {
    const txt = pageTexts.get(p) || '';
    if (HIGH_SIGNAL_PDF_REGEX.test(txt)) {
      chosen.add(p);
    }
  }

  if (chosen.size < maxRenderPages) {
    const step = totalPages / maxRenderPages;
    for (let i = 0; i < maxRenderPages && chosen.size < maxRenderPages; i++) {
      const candidate = Math.min(totalPages, Math.max(1, Math.round(1 + i * step)));
      const txt = pageTexts.get(candidate) || '';
      if (!CONTACT_ONLY_PDF_REGEX.test(txt) || HIGH_SIGNAL_PDF_REGEX.test(txt)) {
        chosen.add(candidate);
      }
    }
  }

  return Array.from(chosen).sort((a, b) => a - b).slice(0, maxRenderPages);
}

async function extractPdfDocumentData(
  buffer: ArrayBuffer,
  options: {
    maxRenderPages: number;
    renderScale?: number;
    isCostSheet?: boolean;
    highResAllPages?: boolean;
    forcePageNumbers?: number[];
  }
): Promise<{
  totalPages: number;
  textContent: string;
  pageImages: ExtractedPageImage[];
}> {
  if (!buffer || buffer.byteLength === 0) {
    throw new Error('PDF file is empty (0 bytes).');
  }

  // Clone the buffer before passing to PDF.js because the worker transfers/detaches the underlying ArrayBuffer.
  const pdfBytesCopy = new Uint8Array(buffer.slice(0));
  const loadingTask = pdfjsLib.getDocument({ data: pdfBytesCopy });
  const pdf = await loadingTask.promise;
  const totalPages = pdf.numPages || 1;

  try {
    const pageTexts = new Map<number, string>();
    const textSections: string[] = [];

    for (let p = 1; p <= totalPages; p++) {
      try {
        const page = await pdf.getPage(p);
        const content = await page.getTextContent();
        const lines: string[] = [];
        let currentLine = '';
        let lastY: number | null = null;

        for (const item of content.items) {
          if (!('str' in item)) continue;
          const str = item.str;
          const y = Array.isArray(item.transform) ? item.transform[5] : null;
          if (lastY !== null && y !== null && Math.abs(y - lastY) > 4) {
            if (currentLine.trim()) lines.push(currentLine.trim());
            currentLine = str;
          } else {
            currentLine += (currentLine && str && !currentLine.endsWith(' ') ? ' ' : '') + str;
          }
          if (y !== null) lastY = y;
        }
        if (currentLine.trim()) lines.push(currentLine.trim());

        const cleaned = lines.join('\n').trim();
        pageTexts.set(p, cleaned);
        if (cleaned) {
          textSections.push(`=== Page ${p} ===\n${cleaned}`);
        }
      } catch {
        // Skip text extraction error on individual malformed page
      }
    }

    const forcedSet = new Set(
      (options.forcePageNumbers || []).filter(
        (n) => Number.isFinite(n) && n >= 1 && n <= totalPages
      )
    );

    const pagesToRender =
      forcedSet.size > 0
        ? Array.from(forcedSet).sort((a, b) => a - b)
        : selectPdfPagesToRender(totalPages, pageTexts, options.maxRenderPages);

    const count = pagesToRender.length;
    const defaultMaxWidth = options.highResAllPages
      ? 2400
      : options.isCostSheet
        ? 1800
        : count <= 12
          ? 1800
          : count <= 24
            ? 1600
            : 1440;
    const targetMaxChars = options.highResAllPages
      ? 342000
      : options.isCostSheet
        ? 340000
        : 338000;
    const defaultDesiredScale =
      options.renderScale ??
      (options.highResAllPages
        ? 2.6
        : options.isCostSheet
          ? 2.2
          : count <= 12
            ? 2.1
            : count <= 24
              ? 1.85
              : 1.65);

    const pageImages: ExtractedPageImage[] = [];
    for (const p of pagesToRender) {
      try {
        const page = await pdf.getPage(p);
        const pageText = pageTexts.get(p) || '';
        const isHighResFloorPlan =
          options.highResAllPages ||
          forcedSet.has(p) ||
          HIGH_SIGNAL_FLOOR_PLAN_REGEX.test(pageText);

        const pageMaxWidth = isHighResFloorPlan ? 2400 : defaultMaxWidth;
        const pageDesiredScale = isHighResFloorPlan
          ? Math.max(defaultDesiredScale, 2.55)
          : defaultDesiredScale;
        const pageCharBudget = isHighResFloorPlan ? 342000 : targetMaxChars;

        const baseViewport = page.getViewport({ scale: 1 });
        const effectiveScale = Math.min(
          pageDesiredScale,
          pageMaxWidth / Math.max(1, baseViewport.width)
        );
        const viewport = page.getViewport({ scale: Math.max(0.5, effectiveScale) });
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(viewport.width));
        canvas.height = Math.max(1, Math.round(viewport.height));
        const ctx = canvas.getContext('2d');
        if (!ctx) continue;

        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';

        await page.render({ canvasContext: ctx, viewport, canvas }).promise;

        // Skip completely empty/blank pages without design when extracting full brochures
        if (!isHighResFloorPlan && forcedSet.size === 0 && isCanvasNearlyBlank(canvas)) {
          canvas.width = 0;
          canvas.height = 0;
          continue;
        }

        const encoded = encodeCanvasWithinBudget(
          canvas,
          pageCharBudget,
          isHighResFloorPlan ? 0.72 : 0.56,
          isHighResFloorPlan ? 1400 : 760
        );
        pageImages.push({ pageNumber: p, dataUrl: encoded });
        // Release canvas memory between pages on large brochures
        canvas.width = 0;
        canvas.height = 0;
      } catch {
        // Skip single page render failure cleanly
      }
    }

    return {
      totalPages,
      textContent: textSections.join('\n\n').slice(0, MAX_EXTRACTED_TEXT_CHARS),
      pageImages,
    };
  } finally {
    await loadingTask.destroy().catch(() => undefined);
  }
}

function base64ToArrayBuffer(base64: string): ArrayBuffer {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
}

export async function reextractHighResFloorPlanPages(
  source:
    | Pick<PreparedDocument, 'mimeType' | 'base64' | 'rawPdfBuffer' | 'pageImages'>
    | null
    | undefined,
  floorPlanPageNumbers: number[]
): Promise<ExtractedPageImage[]> {
  const existing = source?.pageImages || [];
  if (!source || source.mimeType !== 'application/pdf' || floorPlanPageNumbers.length === 0) {
    return existing;
  }

  const buffer =
    source.rawPdfBuffer && source.rawPdfBuffer.byteLength > 0
      ? source.rawPdfBuffer
      : source.base64
        ? base64ToArrayBuffer(source.base64)
        : null;

  if (!buffer) {
    return existing;
  }

  try {
    const highRes = await extractPdfDocumentData(buffer, {
      maxRenderPages: floorPlanPageNumbers.length,
      highResAllPages: true,
      forcePageNumbers: floorPlanPageNumbers,
    });
    if (highRes.pageImages.length === 0) {
      return existing;
    }
    const upgradedMap = new Map<number, ExtractedPageImage>();
    existing.forEach((pg) => upgradedMap.set(pg.pageNumber, pg));
    highRes.pageImages.forEach((pg) => upgradedMap.set(pg.pageNumber, pg));
    return Array.from(upgradedMap.values()).sort(
      (a, b) => a.pageNumber - b.pageNumber
    );
  } catch {
    return existing;
  }
}

export async function extractPageImagesFromBase64(
  base64: string,
  mimeType: string,
  highResPageNumbers?: number[]
): Promise<ExtractedPageImage[]> {
  if (!base64) return [];
  if (mimeType === 'application/pdf') {
    try {
      const buffer = base64ToArrayBuffer(base64);
      const extracted = await extractPdfDocumentData(buffer, {
        maxRenderPages: 24,
      });
      if (highResPageNumbers && highResPageNumbers.length > 0) {
        return reextractHighResFloorPlanPages(
          {
            mimeType,
            rawPdfBuffer: buffer,
            pageImages: extracted.pageImages,
          },
          highResPageNumbers
        );
      }
      return extracted.pageImages;
    } catch {
      return [];
    }
  }
  if (mimeType.startsWith('image/')) {
    try {
      const compressed = await compressImageDataUrl(
        `data:${mimeType};base64,${base64}`,
        2200,
        340000,
        { preserveOriginalIfUnderBudget: true, minWidth: 1200 }
      );
      return [{ pageNumber: 1, dataUrl: compressed }];
    } catch {
      return [];
    }
  }
  return [];
}

function isWordDocx(file: File, lowerName: string): boolean {
  return lowerName.endsWith('.docx') || file.type === DOCX_MIME;
}

function isWordDoc(file: File, lowerName: string): boolean {
  return lowerName.endsWith('.doc') || file.type === DOC_MIME;
}

function isRtfFile(file: File, lowerName: string): boolean {
  return (
    lowerName.endsWith('.rtf') ||
    file.type === 'application/rtf' ||
    file.type === 'text/rtf'
  );
}

function isImageFile(file: File, lowerName: string): boolean {
  return (
    file.type.startsWith('image/') ||
    /\.(png|jpe?g|webp|bmp|gif)$/i.test(lowerName)
  );
}

export async function prepareBrochureDocument(
  file: File,
  options?: { highResAllPages?: boolean }
): Promise<PreparedDocument> {
  const buffer = await readFileAsArrayBuffer(file);
  const lower = file.name.toLowerCase();

  if (buffer.byteLength === 0) {
    throw new Error(`File "${file.name}" is empty (0 bytes).`);
  }

  if (file.type === 'application/pdf' || lower.endsWith('.pdf')) {
    const isLargePdf = buffer.byteLength > MAX_INLINE_RAW_PDF_BYTES;
    const sizeMb = (buffer.byteLength / (1024 * 1024)).toFixed(1);
    const inlineBase64 = isLargePdf ? undefined : arrayBufferToBase64(buffer);

    let totalPages = 1;
    let textContent = '';
    let pageImages: ExtractedPageImage[] = [];

    try {
      const extracted = await extractPdfDocumentData(buffer, {
        maxRenderPages: MAX_RENDERED_BROCHURE_PAGES,
        highResAllPages: options?.highResAllPages,
      });
      totalPages = extracted.totalPages;
      textContent = extracted.textContent;
      pageImages = extracted.pageImages;
    } catch (err) {
      console.warn('PDF page extraction fallback:', err);
      if (isLargePdf) {
        throw new Error(
          `Unable to extract pages from "${file.name}" (${sizeMb} MB). Please verify the PDF is not password-protected or corrupted.`
        );
      }
    }

    return {
      name: file.name,
      mimeType: 'application/pdf',
      formatLabel: isLargePdf ? `PDF (${sizeMb} MB · Smart Extract)` : 'PDF',
      ...(inlineBase64 ? { base64: inlineBase64 } : {}),
      ...(textContent ? { textContent } : {}),
      pageCount: totalPages,
      pageImages,
      rawPdfBuffer: buffer.slice(0),
    };
  }

  if (isImageFile(file, lower)) {
    const compressedUrl = await compressImageFile(file, 1800, 338000);
    const base64 = compressedUrl.split(',')[1] || '';
    const resolvedMime =
      compressedUrl.match(/^data:([^;]+);/)?.[1] || 'image/jpeg';
    return {
      name: file.name,
      mimeType: resolvedMime,
      formatLabel: 'Image',
      base64,
      pageCount: 1,
      pageImages: [{ pageNumber: 1, dataUrl: compressedUrl }],
    };
  }

  if (isWordDocx(file, lower)) {
    return {
      name: file.name,
      mimeType: DOCX_MIME,
      formatLabel: 'MS Word (.docx)',
      base64: arrayBufferToBase64(buffer),
      pageCount: 1,
      pageImages: [],
    };
  }

  if (isWordDoc(file, lower)) {
    return {
      name: file.name,
      mimeType: DOC_MIME,
      formatLabel: 'MS Word (.doc)',
      base64: arrayBufferToBase64(buffer),
      pageCount: 1,
      pageImages: [],
    };
  }

  if (isRtfFile(file, lower)) {
    return {
      name: file.name,
      mimeType: 'application/rtf',
      formatLabel: 'Rich Text (.rtf)',
      textContent: decodeUtf8Text(buffer),
      pageCount: 1,
      pageImages: [],
    };
  }

  const textContent = decodeUtf8Text(buffer);
  return {
    name: file.name,
    mimeType: 'text/plain',
    formatLabel: 'Text',
    textContent,
    pageCount: 1,
    pageImages: [],
  };
}

export async function prepareCostSheetDocument(
  file: File
): Promise<PreparedDocument> {
  const buffer = await readFileAsArrayBuffer(file);
  const lower = file.name.toLowerCase();

  if (buffer.byteLength === 0) {
    throw new Error(`Cost sheet "${file.name}" is empty (0 bytes).`);
  }

  if (/\.(xlsx|xls|ods)$/i.test(lower)) {
    const workbook = XLSX.read(buffer, { type: 'array' });
    const sheetTexts = workbook.SheetNames.map((sheetName) => {
      const sheet = workbook.Sheets[sheetName];
      const csv = XLSX.utils.sheet_to_csv(sheet, { blankrows: false });
      return `=== Sheet: ${sheetName} ===\n${csv}`;
    });
    return {
      name: file.name,
      mimeType: 'text/csv',
      formatLabel: 'Excel Spreadsheet',
      textContent: sheetTexts.join('\n\n'),
      pageCount: workbook.SheetNames.length || 1,
      pageImages: [],
    };
  }

  if (
    /\.(csv|tsv|txt|md)$/i.test(lower) ||
    file.type === 'text/csv' ||
    file.type === 'application/csv' ||
    file.type.startsWith('text/')
  ) {
    const textContent = decodeUtf8Text(buffer);
    const isCsv = lower.endsWith('.csv') || lower.endsWith('.tsv') || file.type.includes('csv');
    return {
      name: file.name,
      mimeType: isCsv ? 'text/csv' : 'text/plain',
      formatLabel: lower.endsWith('.csv')
        ? 'CSV'
        : lower.endsWith('.tsv')
          ? 'TSV'
          : 'Text',
      textContent,
      pageCount: 1,
      pageImages: [],
    };
  }

  if (file.type === 'application/pdf' || lower.endsWith('.pdf')) {
    const isLargePdf = buffer.byteLength > MAX_INLINE_RAW_PDF_BYTES;
    const sizeMb = (buffer.byteLength / (1024 * 1024)).toFixed(1);

    if (!isLargePdf) {
      const inlineBase64 = arrayBufferToBase64(buffer);
      const extracted = await extractPdfDocumentData(buffer, {
        maxRenderPages: 0,
      }).catch(() => ({ totalPages: 1, textContent: '', pageImages: [] }));
      return {
        name: file.name,
        mimeType: 'application/pdf',
        formatLabel: 'PDF',
        base64: inlineBase64,
        ...(extracted.textContent ? { textContent: extracted.textContent } : {}),
        pageCount: extracted.totalPages,
        pageImages: [],
      };
    }

    const extracted = await extractPdfDocumentData(buffer, {
      maxRenderPages: MAX_RENDERED_COST_SHEET_PAGES,
      isCostSheet: true,
    });
    return {
      name: file.name,
      mimeType: 'application/pdf',
      formatLabel: `PDF (${sizeMb} MB · Smart Extract)`,
      ...(extracted.textContent ? { textContent: extracted.textContent } : {}),
      pageCount: extracted.totalPages,
      pageImages: extracted.pageImages,
    };
  }

  if (isImageFile(file, lower)) {
    const compressedUrl = await compressImageFile(file, 1800, 420000);
    const base64 = compressedUrl.split(',')[1] || '';
    const resolvedMime =
      compressedUrl.match(/^data:([^;]+);/)?.[1] || 'image/jpeg';
    return {
      name: file.name,
      mimeType: resolvedMime,
      formatLabel: lower.endsWith('.png') ? 'PNG Image' : 'JPEG Image',
      base64,
      pageCount: 1,
      pageImages: [],
    };
  }

  if (isWordDocx(file, lower)) {
    return {
      name: file.name,
      mimeType: DOCX_MIME,
      formatLabel: 'MS Word (.docx)',
      base64: arrayBufferToBase64(buffer),
      pageCount: 1,
      pageImages: [],
    };
  }

  if (isWordDoc(file, lower)) {
    return {
      name: file.name,
      mimeType: DOC_MIME,
      formatLabel: 'MS Word (.doc)',
      base64: arrayBufferToBase64(buffer),
      pageCount: 1,
      pageImages: [],
    };
  }

  if (isRtfFile(file, lower)) {
    return {
      name: file.name,
      mimeType: 'application/rtf',
      formatLabel: 'Rich Text (.rtf)',
      textContent: decodeUtf8Text(buffer),
      pageCount: 1,
      pageImages: [],
    };
  }

  throw new Error(
    'Unsupported cost sheet format. Please upload PDF, JPEG/PNG image, CSV, Excel (.xlsx/.xls), or MS Word (.doc/.docx).'
  );
}
