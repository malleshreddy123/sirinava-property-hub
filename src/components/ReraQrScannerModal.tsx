import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import jsQR from 'jsqr';
import QRCode from 'qrcode';
import {
  AlertCircle,
  ArrowLeft,
  Camera,
  CheckCircle2,
  FileSearch,
  ImageUp,
  Keyboard,
  Loader2,
  QrCode,
  RefreshCw,
  ShieldCheck,
  X,
} from 'lucide-react';
import { PropertyRecord } from '../types/property';
import { ParsedReraQrPayload, parseReraQrPayload } from '../utils/reraQrParser';
import { ReraDocumentsViewer } from './ReraDocumentsViewer';

type ScannerInputMode = 'camera' | 'upload' | 'manual';

interface ReraQrScannerModalProps {
  properties: PropertyRecord[];
  initialReraId?: string;
  initialQrUrl?: string | null;
  initialCityHint?: string;
  onOpenPropertyPage: (property: PropertyRecord) => void;
  onClose: () => void;
}

function decodeQrFromCanvas(canvas: HTMLCanvasElement): string | null {
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx || canvas.width === 0 || canvas.height === 0) return null;
  const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const code = jsQR(imgData.data, imgData.width, imgData.height, {
    inversionAttempts: 'attemptBoth',
  });
  return code?.data ? code.data.trim() : null;
}

async function decodeQrFromImageFile(file: File): Promise<string | null> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Unable to read image file.'));
      el.src = objectUrl;
    });

    const natW = img.naturalWidth;
    const natH = img.naturalHeight;
    if (natW < 30 || natH < 30) return null;

    // Include 2x/3x upscales for compact QR images (e.g. 256px RERA downloads) as well as downscales for huge photos
    const candidateScales = Array.from(
      new Set([
        ...(natW < 700 ? [2, 3] : []),
        1,
        ...(natW > 1200 ? [1200 / natW, 800 / natW] : []),
        ...(natW > 520 ? [520 / natW] : []),
      ])
    );

    const cropRegions: { sx: number; sy: number; sw: number; sh: number }[] = [
      { sx: 0, sy: 0, sw: natW, sh: natH },
    ];
    // If image is taller or wider (e.g., QR code with RERA ID caption underneath), also try centered/top square crop
    if (Math.abs(natW - natH) > 4) {
      const sq = Math.min(natW, natH);
      cropRegions.push({
        sx: Math.max(0, Math.floor((natW - sq) / 2)),
        sy: 0,
        sw: sq,
        sh: sq,
      });
    }

    for (const region of cropRegions) {
      for (const scale of candidateScales) {
        const targetW = Math.max(80, Math.round(region.sw * scale));
        const targetH = Math.max(80, Math.round(region.sh * scale));
        const canvas = document.createElement('canvas');
        canvas.width = targetW;
        canvas.height = targetH;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) continue;

        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, targetW, targetH);
        ctx.imageSmoothingEnabled = scale < 1;
        ctx.drawImage(
          img,
          region.sx,
          region.sy,
          region.sw,
          region.sh,
          0,
          0,
          targetW,
          targetH
        );

        const direct = decodeQrFromCanvas(canvas);
        if (direct) return direct;

        // High-contrast monochrome binarization pass for anti-aliased/colored QR captures
        const imgData = ctx.getImageData(0, 0, targetW, targetH);
        const data = imgData.data;
        for (let i = 0; i < data.length; i += 4) {
          const lum = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
          const v = lum < 150 ? 0 : 255;
          data[i] = v;
          data[i + 1] = v;
          data[i + 2] = v;
          data[i + 3] = 255;
        }
        const bw = jsQR(data, targetW, targetH, {
          inversionAttempts: 'attemptBoth',
        });
        if (bw?.data) return bw.data.trim();
      }
    }
    return null;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export const ReraQrScannerModal: React.FC<ReraQrScannerModalProps> = ({
  properties,
  initialReraId = '',
  initialQrUrl = null,
  initialCityHint,
  onOpenPropertyPage,
  onClose,
}) => {
  const [inputMode, setInputMode] = useState<ScannerInputMode>('camera');
  const [scannedPayload, setScannedPayload] =
    useState<ParsedReraQrPayload | null>(() => {
      const seeded = (initialQrUrl || initialReraId || '').trim();
      if (!seeded) return null;
      return parseReraQrPayload(seeded, initialCityHint);
    });

  // Camera state
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const scanCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [cameraState, setCameraState] = useState<
    'idle' | 'starting' | 'active' | 'error'
  >('idle');
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [facingMode, setFacingMode] = useState<'environment' | 'user'>(
    'environment'
  );

  // Image Upload state
  const [uploadDecoding, setUploadDecoding] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Manual entry state
  const [manualInput, setManualInput] = useState(initialReraId || '');
  const [manualError, setManualError] = useState<string | null>(null);

  // Portfolio sample QR thumbnails
  const reraPortfolioItems = useMemo(
    () => properties.filter((p) => (p.reraId || '').trim().length > 0).slice(0, 6),
    [properties]
  );
  const [sampleQrMap, setSampleQrMap] = useState<Record<string, string>>({});

  useEffect(() => {
    let active = true;
    Promise.all(
      reraPortfolioItems.map(async (prop) => {
        const id = (prop.reraId || '').trim();
        if (!id) return null;
        try {
          const url = await QRCode.toDataURL(id, {
            width: 96,
            margin: 1,
            color: { dark: '#0F172A', light: '#FFFFFF' },
          });
          return [prop.id, url] as const;
        } catch {
          return null;
        }
      })
    ).then((entries) => {
      if (!active) return;
      const next: Record<string, string> = {};
      entries.forEach((entry) => {
        if (entry) next[entry[0]] = entry[1];
      });
      setSampleQrMap(next);
    });
    return () => {
      active = false;
    };
  }, [reraPortfolioItems]);

  const stopCameraStream = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  }, []);

  const handleDecodedRawText = useCallback(
    (rawText: string) => {
      stopCameraStream();
      const parsed = parseReraQrPayload(rawText, initialCityHint);
      setScannedPayload(parsed);
    },
    [stopCameraStream, initialCityHint]
  );

  // Start / stop live camera QR scanning
  useEffect(() => {
    if (scannedPayload || inputMode !== 'camera') {
      stopCameraStream();
      setCameraState('idle');
      return;
    }

    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices ||
      !navigator.mediaDevices.getUserMedia
    ) {
      setCameraState('error');
      setCameraError(
        'Camera access is unavailable in this browser context. Upload a RERA QR image or enter the RERA ID below.'
      );
      return;
    }

    let cancelled = false;
    let rafId = 0;
    let lastScanAt = 0;

    setCameraState('starting');
    setCameraError(null);

    navigator.mediaDevices
      .getUserMedia({
        video: {
          facingMode: { ideal: facingMode },
          width: { ideal: 1280 },
          height: { ideal: 720 },
        },
        audio: false,
      })
      .then(async (stream) => {
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        const video = videoRef.current;
        if (!video) return;
        video.srcObject = stream;
        await video.play().catch(() => {});
        if (cancelled) return;
        setCameraState('active');

        const scanLoop = (timestamp: number) => {
          if (cancelled) return;
          if (timestamp - lastScanAt >= 120) {
            lastScanAt = timestamp;
            const v = videoRef.current;
            if (v && v.readyState >= 2 && v.videoWidth > 0 && v.videoHeight > 0) {
              const canvas =
                scanCanvasRef.current || document.createElement('canvas');
              scanCanvasRef.current = canvas;
              const targetW = Math.min(v.videoWidth, 960);
              const scale = targetW / v.videoWidth;
              const targetH = Math.round(v.videoHeight * scale);
              if (canvas.width !== targetW || canvas.height !== targetH) {
                canvas.width = targetW;
                canvas.height = targetH;
              }
              const ctx = canvas.getContext('2d', { willReadFrequently: true });
              if (ctx) {
                ctx.drawImage(v, 0, 0, targetW, targetH);
                const decoded = decodeQrFromCanvas(canvas);
                if (decoded) {
                  handleDecodedRawText(decoded);
                  return;
                }
              }
            }
          }
          rafId = requestAnimationFrame(scanLoop);
        };
        rafId = requestAnimationFrame(scanLoop);
      })
      .catch((err) => {
        if (cancelled) return;
        setCameraState('error');
        const msg =
          err instanceof Error ? err.message : 'Camera permission was denied.';
        setCameraError(
          msg.toLowerCase().includes('permission') ||
            msg.toLowerCase().includes('notallowed')
            ? 'Camera permission was blocked or dismissed. Allow camera access or upload a QR code screenshot instead.'
            : `Unable to start camera (${msg}). Upload a QR image or enter the RERA number directly.`
        );
      });

    return () => {
      cancelled = true;
      if (rafId) cancelAnimationFrame(rafId);
      stopCameraStream();
    };
  }, [scannedPayload, inputMode, facingMode, handleDecodedRawText, stopCameraStream]);

  // Escape key close
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const handleUploadFile = async (file: File | undefined) => {
    if (!file) return;
    setUploadDecoding(true);
    setUploadError(null);
    try {
      const decoded = await decodeQrFromImageFile(file);
      if (!decoded) {
        setUploadError(
          'No QR code detected in that image. Try cropping closer to the RERA QR square or enter the RERA number manually.'
        );
        return;
      }
      handleDecodedRawText(decoded);
    } catch (err) {
      setUploadError(
        err instanceof Error ? err.message : 'Unable to process image file.'
      );
    } finally {
      setUploadDecoding(false);
    }
  };

  const handleManualSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = manualInput.trim();
    if (!clean) {
      setManualError('Enter a RERA registration number or scanned QR link.');
      return;
    }
    setManualError(null);
    const parsed = parseReraQrPayload(clean, initialCityHint);
    setScannedPayload(parsed);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="rera-qr-scanner-title"
      className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-6 overflow-y-auto"
      onClick={onClose}
    >
      <div
        className="w-full max-w-6xl bg-[#F8F9FA] border border-slate-200 rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[92vh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Header */}
        <header className="bg-white border-b border-slate-200 px-5 py-3.5 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            {scannedPayload ? (
              <button
                type="button"
                onClick={() => {
                  setScannedPayload(null);
                  setInputMode('camera');
                }}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                Back to Scanner
              </button>
            ) : (
              <div className="w-9 h-9 rounded-lg bg-teal-50 border border-teal-200 flex items-center justify-center shrink-0">
                <QrCode className="w-4 h-4 text-teal-700" />
              </div>
            )}
            <div className="min-w-0">
              <h2
                id="rera-qr-scanner-title"
                className="font-display text-base font-bold text-slate-950 truncate"
              >
                {scannedPayload
                  ? 'Internal RERA Documents & Regulatory Dossier'
                  : 'RERA QR Code Scanner & Document Lookup'}
              </h2>
              <p className="text-xs text-slate-500 truncate">
                {scannedPayload
                  ? 'Inspect official RERA portal records, certificates, plans, and cost sheets without leaving the app.'
                  : 'Scan a RERA registration QR code or upload a certificate screenshot to view all property documents internally.'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close RERA QR Scanner"
            className="p-2 rounded-lg text-slate-500 hover:text-slate-950 hover:bg-slate-100 transition-colors shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </header>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6">
          {scannedPayload ? (
            <ReraDocumentsViewer
              reraId={scannedPayload.reraId}
              qrUrl={scannedPayload.qrUrl}
              rawQrPayload={
                scannedPayload.sourceKind !== 'manual_id'
                  ? scannedPayload.rawPayload
                  : undefined
              }
              cityHint={initialCityHint}
              allProperties={properties}
              onOpenPropertyPage={(prop) => {
                onClose();
                onOpenPropertyPage(prop);
              }}
              onScanAnother={() => {
                setScannedPayload(null);
                setInputMode('camera');
              }}
            />
          ) : (
            <div className="space-y-5">
              {/* Scanner Input Mode Tabs */}
              <div
                role="tablist"
                aria-label="QR Scanner Input Method"
                className="grid grid-cols-1 sm:grid-cols-3 gap-2 bg-white p-1.5 rounded-xl border border-slate-200"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={inputMode === 'camera'}
                  onClick={() => setInputMode('camera')}
                  className={`flex items-center justify-center gap-2 py-2.5 px-3 rounded-lg text-xs font-semibold transition-colors ${
                    inputMode === 'camera'
                      ? 'bg-slate-900 text-white'
                      : 'text-slate-600 hover:text-slate-950 hover:bg-slate-50'
                  }`}
                >
                  <Camera className="w-4 h-4 shrink-0" />
                  Live Camera Scan
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={inputMode === 'upload'}
                  onClick={() => setInputMode('upload')}
                  className={`flex items-center justify-center gap-2 py-2.5 px-3 rounded-lg text-xs font-semibold transition-colors ${
                    inputMode === 'upload'
                      ? 'bg-slate-900 text-white'
                      : 'text-slate-600 hover:text-slate-950 hover:bg-slate-50'
                  }`}
                >
                  <ImageUp className="w-4 h-4 shrink-0" />
                  Upload QR Image
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={inputMode === 'manual'}
                  onClick={() => setInputMode('manual')}
                  className={`flex items-center justify-center gap-2 py-2.5 px-3 rounded-lg text-xs font-semibold transition-colors ${
                    inputMode === 'manual'
                      ? 'bg-slate-900 text-white'
                      : 'text-slate-600 hover:text-slate-950 hover:bg-slate-50'
                  }`}
                >
                  <Keyboard className="w-4 h-4 shrink-0" />
                  Enter RERA No. / QR Link
                </button>
              </div>

              {/* Mode 1: Live Camera */}
              {inputMode === 'camera' && (
                <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-4">
                  <div className="relative aspect-[16/10] max-h-[380px] w-full rounded-xl overflow-hidden bg-slate-950 border border-slate-800 flex items-center justify-center">
                    <video
                      ref={videoRef}
                      playsInline
                      muted
                      autoPlay
                      className={`w-full h-full object-cover ${
                        cameraState === 'active' ? 'opacity-100' : 'opacity-20'
                      }`}
                    />

                    {/* Reticle Overlay */}
                    {cameraState === 'active' && (
                      <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
                        <div className="w-52 h-52 sm:w-60 sm:h-60 rounded-2xl border-2 border-teal-400 shadow-[0_0_0_9999px_rgba(2,6,23,0.45)] relative">
                          <span className="absolute -bottom-7 left-1/2 -translate-x-1/2 whitespace-nowrap px-2.5 py-0.5 rounded bg-slate-900/90 text-[11px] font-medium text-white">
                            Align RERA QR code inside frame
                          </span>
                        </div>
                      </div>
                    )}

                    {cameraState === 'starting' && (
                      <div className="absolute inset-0 flex flex-col items-center justify-center text-white gap-2 text-xs">
                        <Loader2 className="w-6 h-6 animate-spin text-teal-400" />
                        <span>Initializing camera scanner...</span>
                      </div>
                    )}

                    {cameraState === 'error' && (
                      <div className="absolute inset-0 p-6 flex flex-col items-center justify-center text-center max-w-md mx-auto space-y-3">
                        <AlertCircle className="w-7 h-7 text-amber-400" />
                        <p className="text-xs text-slate-200 leading-relaxed">
                          {cameraError}
                        </p>
                        <div className="flex flex-wrap items-center justify-center gap-2">
                          <button
                            type="button"
                            onClick={() => setInputMode('upload')}
                            className="px-3.5 py-2 text-xs font-semibold text-slate-950 bg-white hover:bg-slate-100 rounded-lg"
                          >
                            Upload QR Image
                          </button>
                          <button
                            type="button"
                            onClick={() => setInputMode('manual')}
                            className="px-3.5 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-600 rounded-lg"
                          >
                            Enter RERA Number
                          </button>
                        </div>
                      </div>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
                    <span className="inline-flex items-center gap-1.5">
                      <CheckCircle2 className="w-3.5 h-3.5 text-teal-700" />
                      Supports KRERA, TGRERA, MahaRERA, APRERA, TNRERA &amp; all state RERA QR codes
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setFacingMode((m) =>
                          m === 'environment' ? 'user' : 'environment'
                        )
                      }
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 border border-slate-200 rounded-lg hover:bg-slate-50"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      Switch Camera
                    </button>
                  </div>
                </div>
              )}

              {/* Mode 2: Upload QR Screenshot / Certificate */}
              {inputMode === 'upload' && (
                <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
                  <div
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={(e) => {
                      e.preventDefault();
                      void handleUploadFile(e.dataTransfer.files?.[0]);
                    }}
                    className="border-2 border-dashed border-slate-300 hover:border-teal-600 rounded-xl p-8 text-center transition-colors bg-slate-50/70"
                  >
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/png,image/jpeg,image/webp,image/gif"
                      className="hidden"
                      onChange={(e) => {
                        void handleUploadFile(e.target.files?.[0]);
                        e.target.value = '';
                      }}
                    />
                    {uploadDecoding ? (
                      <div className="flex flex-col items-center gap-2 text-xs text-slate-600">
                        <Loader2 className="w-7 h-7 animate-spin text-teal-700" />
                        <span>Decoding QR code from image...</span>
                      </div>
                    ) : (
                      <div className="space-y-3">
                        <ImageUp className="w-8 h-8 text-teal-700 mx-auto" />
                        <div>
                          <p className="text-sm font-semibold text-slate-900">
                            Drop a RERA QR code screenshot or photo here
                          </p>
                          <p className="text-xs text-slate-500 mt-1">
                            PNG, JPG, or WebP from a brochure, RERA certificate, or site hoarding
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => fileInputRef.current?.click()}
                          className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors"
                        >
                          <ImageUp className="w-3.5 h-3.5" />
                          Choose QR Image
                        </button>
                      </div>
                    )}
                  </div>

                  {uploadError && (
                    <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800 flex items-start gap-2">
                      <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                      <span>{uploadError}</span>
                    </div>
                  )}
                </div>
              )}

              {/* Mode 3: Manual RERA Number or QR URL */}
              {inputMode === 'manual' && (
                <form
                  onSubmit={handleManualSubmit}
                  className="bg-white border border-slate-200 rounded-xl p-5 space-y-3"
                >
                  <div>
                    <label
                      htmlFor="manual-rera-qr-input"
                      className="block text-xs font-semibold text-slate-900 mb-1"
                    >
                      RERA Registration Number or Scanned Official RERA Portal URL
                    </label>
                    <p className="text-xs text-slate-500 mb-2.5">
                      Paste a RERA QR URL (e.g. from Karnataka/Telangana/MahaRERA) or enter a registration ID to open its regulatory documents internally.
                    </p>
                    <div className="flex flex-col sm:flex-row gap-2">
                      <input
                        id="manual-rera-qr-input"
                        type="text"
                        value={manualInput}
                        onChange={(e) => setManualInput(e.target.value)}
                        placeholder="e.g. PRM/KA/RERA/1251/446/PR/240118/006542 or P02400001234"
                        className="flex-1 h-10 px-3.5 text-xs font-mono-nums bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:bg-white focus:border-teal-700"
                      />
                      <button
                        type="submit"
                        className="h-10 px-5 inline-flex items-center justify-center gap-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
                      >
                        <FileSearch className="w-3.5 h-3.5" />
                        Open RERA Documents
                      </button>
                    </div>
                  </div>
                  {manualError && (
                    <p className="text-xs text-red-700">{manualError}</p>
                  )}
                </form>
              )}

              {/* Quick-Pick RERA-Registered Portfolio Developments with Scannable QRs */}
              {reraPortfolioItems.length > 0 && (
                <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="font-display text-sm font-bold text-slate-950 flex items-center gap-1.5">
                        <ShieldCheck className="w-4 h-4 text-teal-700" />
                        Registered Developments Ready for RERA Inspection
                      </h3>
                      <p className="text-xs text-slate-500 mt-0.5">
                        Select any development below to open its RERA portal dossier &amp; project documents internally, or scan its QR with your phone.
                      </p>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                    {reraPortfolioItems.map((prop) => (
                      <button
                        key={prop.id}
                        type="button"
                        onClick={() =>
                          handleDecodedRawText((prop.reraId || '').trim())
                        }
                        className="text-left p-3 rounded-xl border border-slate-200 hover:border-teal-700 hover:bg-teal-50/40 transition-colors flex items-center gap-3 bg-slate-50/60"
                      >
                        {sampleQrMap[prop.id] ? (
                          <img
                            src={sampleQrMap[prop.id]}
                            alt={`QR for ${prop.title}`}
                            className="w-14 h-14 rounded-lg border border-slate-200 bg-white p-0.5 shrink-0"
                          />
                        ) : (
                          <div className="w-14 h-14 rounded-lg border border-slate-200 bg-white flex items-center justify-center shrink-0">
                            <QrCode className="w-6 h-6 text-slate-400" />
                          </div>
                        )}
                        <div className="min-w-0 flex-1">
                          <p className="text-xs font-semibold text-slate-950 truncate">
                            {prop.title}
                          </p>
                          <p className="text-[11px] text-slate-500 truncate">
                            {prop.locality}, {prop.city}
                          </p>
                          <p className="font-mono-nums text-[11px] font-medium text-teal-800 truncate mt-1">
                            {prop.reraId}
                          </p>
                        </div>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
