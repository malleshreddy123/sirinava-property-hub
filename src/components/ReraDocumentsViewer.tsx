import React, { useEffect, useMemo, useState } from 'react';
import QRCode from 'qrcode';
import {
  AlertTriangle,
  ArrowUpRight,
  Building2,
  CheckCircle2,
  Download,
  ExternalLink,
  FileCheck2,
  FileSpreadsheet,
  FileText,
  Globe,
  Image as ImageIcon,
  Layers,
  Loader2,
  QrCode,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  ShieldQuestion,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import {
  fetchPropertyMedia,
  formatFirestoreErrorMessage,
} from '../services/propertyService';
import { PropertyMediaItem, PropertyRecord } from '../types/property';
import { parseApiJsonResponse } from '../utils/apiResponse';
import {
  buildGeneratedCostSheet,
  createCostSheetPdfFile,
  downloadCostSheetPdf,
} from '../utils/costSheetGenerator';
import {
  isOfficialReraUrl,
  isSafeHttpUrl,
  normalizeReraMatchKey,
  parseReraQrPayload,
} from '../utils/reraQrParser';
import {
  getSuggestedPortalForCity,
  validateReraNumber,
} from '../utils/reraValidator';

export type ReraDocCategory =
  | 'Registration Certificate'
  | 'Sanctioned Plans & Layout'
  | 'Land Title & NOCs'
  | 'Engineer / Architect / CA Certificates'
  | 'Quarterly Progress Reports'
  | 'Official Portal Record';

export interface ReraPortalDocumentItem {
  id: string;
  title: string;
  category: ReraDocCategory;
  docType: 'pdf' | 'image' | 'portal_page';
  url: string;
  canProxyInline: boolean;
  sourceLabel: string;
  notes?: string;
}

export interface ReraDocumentsApiPayload {
  reraId: string;
  qrUrlUsed: string | null;
  portalFetchStatus: 'parsed' | 'blocked_or_captcha' | 'skipped' | 'error';
  portalFetchNote: string;
  externalStatus: 'matched' | 'partial_match' | 'not_found' | 'inconclusive';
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
  sources: { title: string; uri: string }[];
  checkedAtIso: string;
  geminiNote?: string;
}

interface InspectedPortalPage {
  kind: 'html' | 'pdf' | 'image' | 'blocked';
  url: string;
  pageTitle: string;
  message?: string;
  fallbackPortalUrl?: string;
  fields: { label: string; value: string }[];
  textBlocks: string[];
  documents: ReraPortalDocumentItem[];
}

export type ReraViewerTarget =
  | { kind: 'overview' }
  | { kind: 'portal_doc'; doc: ReraPortalDocumentItem }
  | { kind: 'local_media'; item: PropertyMediaItem }
  | { kind: 'local_cost_sheet' }
  | { kind: 'local_brochure' };

interface ReraDocumentsViewerProps {
  reraId: string;
  qrUrl?: string | null;
  rawQrPayload?: string;
  cityHint?: string;
  allProperties?: PropertyRecord[];
  matchedProperty?: PropertyRecord | null;
  preloadedMedia?: PropertyMediaItem[];
  initialData?: ReraDocumentsApiPayload | null;
  initialSelectedDoc?: ReraPortalDocumentItem | null;
  initialViewerTarget?: ReraViewerTarget | null;
  onOpenPropertyPage?: (property: PropertyRecord) => void;
  onScanAnother?: () => void;
}

export async function fetchReraDocumentsApi(params: {
  reraId: string;
  qrUrl?: string;
  title?: string;
  developer?: string;
  city?: string;
  authorityHint?: string;
}): Promise<ReraDocumentsApiPayload> {
  const res = await fetch('/api/rera-documents', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      reraId: params.reraId,
      qrUrl: params.qrUrl || '',
      title: params.title || '',
      developer: params.developer || '',
      city: params.city || '',
      authorityHint: params.authorityHint || '',
    }),
  });
  const body = await parseApiJsonResponse<{
    data?: ReraDocumentsApiPayload;
    error?: string;
  }>(res, `RERA documents lookup failed (HTTP ${res.status}).`);
  if (!body.data) {
    throw new Error(body.error || 'No RERA data returned.');
  }
  return body.data;
}

function buildSafeProxyUrl(targetUrl: string): string | null {
  if (!isOfficialReraUrl(targetUrl)) return null;
  return `/api/rera-document-proxy?url=${encodeURIComponent(targetUrl)}`;
}

export const ReraDocumentsViewer: React.FC<ReraDocumentsViewerProps> = ({
  reraId,
  qrUrl = null,
  rawQrPayload,
  cityHint,
  allProperties = [],
  matchedProperty: matchedPropertyProp = null,
  preloadedMedia,
  initialData = null,
  initialSelectedDoc = null,
  initialViewerTarget = null,
  onOpenPropertyPage,
  onScanAnother,
}) => {
  const { isAdmin } = useAuth();
  const [pairedReraId, setPairedReraId] = useState('');
  const [pairInput, setPairInput] = useState('');
  const cleanReraId = (pairedReraId || reraId).trim();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [apiData, setApiData] = useState<ReraDocumentsApiPayload | null>(initialData);
  const [refreshEpoch, setRefreshEpoch] = useState(0);

  useEffect(() => {
    setPairedReraId('');
    setPairInput('');
  }, [reraId, qrUrl]);

  const matchedProperty = useMemo(() => {
    if (matchedPropertyProp && !pairedReraId) return matchedPropertyProp;
    const key = normalizeReraMatchKey(cleanReraId);
    if (!key) return matchedPropertyProp;
    return (
      allProperties.find((p) => normalizeReraMatchKey(p.reraId) === key) ||
      matchedPropertyProp
    );
  }, [matchedPropertyProp, allProperties, cleanReraId, pairedReraId]);

  const effectiveCity = matchedProperty?.city || cityHint || '';

  const qrHostInfo = useMemo(() => {
    if (!qrUrl) return null;
    return parseReraQrPayload(qrUrl, effectiveCity);
  }, [qrUrl, effectiveCity]);

  const syntaxValidation = useMemo(
    () => validateReraNumber(cleanReraId, effectiveCity),
    [cleanReraId, effectiveCity]
  );

  const displayAuthorityShort =
    cleanReraId || !qrHostInfo
      ? syntaxValidation.authorityShort
      : qrHostInfo.authorityShort;
  const displayAuthorityName =
    cleanReraId || !qrHostInfo
      ? syntaxValidation.authorityName
      : qrHostInfo.authorityName;
  const displayStateName =
    cleanReraId || !qrHostInfo
      ? syntaxValidation.stateName
      : qrHostInfo.stateName;

  const officialPortalUrl = useMemo(() => {
    if (qrUrl && isOfficialReraUrl(qrUrl)) return qrUrl;
    if (syntaxValidation.portalUrl && isSafeHttpUrl(syntaxValidation.portalUrl)) {
      return syntaxValidation.portalUrl;
    }
    return getSuggestedPortalForCity(effectiveCity).portalUrl;
  }, [qrUrl, syntaxValidation.portalUrl, effectiveCity]);

  const stateSearchPortalUrl = useMemo(() => {
    if (syntaxValidation.portalUrl && isSafeHttpUrl(syntaxValidation.portalUrl)) {
      return syntaxValidation.portalUrl;
    }
    if (qrHostInfo?.portalUrl && !qrHostInfo.portalUrl.includes('PrintPreview')) {
      return qrHostInfo.portalUrl;
    }
    return getSuggestedPortalForCity(effectiveCity).portalUrl;
  }, [syntaxValidation.portalUrl, qrHostInfo?.portalUrl, effectiveCity]);

  const [propertyMedia, setPropertyMedia] = useState<PropertyMediaItem[]>(
    preloadedMedia || []
  );
  const [loadingMedia, setLoadingMedia] = useState(false);
  const [mediaError, setMediaError] = useState<string | null>(null);

  useEffect(() => {
    if (preloadedMedia && preloadedMedia.length > 0) {
      setPropertyMedia(preloadedMedia);
      setMediaError(null);
      return;
    }
    if (!matchedProperty) {
      setPropertyMedia([]);
      setMediaError(null);
      return;
    }
    let active = true;
    setLoadingMedia(true);
    setMediaError(null);
    fetchPropertyMedia(matchedProperty.id, isAdmin)
      .then((items) => {
        if (active) setPropertyMedia(items);
      })
      .catch((err) => {
        if (active) {
          setPropertyMedia([]);
          setMediaError(
            formatFirestoreErrorMessage(
              err,
              'Unable to load sanctioned plan images from Firestore.'
            )
          );
        }
      })
      .finally(() => {
        if (active) setLoadingMedia(false);
      });
    return () => {
      active = false;
    };
  }, [matchedProperty, preloadedMedia, isAdmin]);

  // Load RERA documents from backend
  useEffect(() => {
    if (!cleanReraId && !qrUrl) return;
    const effectiveNormalized = syntaxValidation.normalizedId || cleanReraId;
    if (
      initialData &&
      refreshEpoch === 0 &&
      !pairedReraId &&
      (initialData.reraId === effectiveNormalized || initialData.reraId === cleanReraId)
    ) {
      setApiData(initialData);
      setLoading(false);
      setError(null);
      return;
    }
    let active = true;
    setLoading(true);
    setError(null);

    fetchReraDocumentsApi({
      reraId: effectiveNormalized,
      qrUrl: qrUrl || '',
      title: matchedProperty?.title || '',
      developer: matchedProperty?.developer || '',
      city: effectiveCity,
      authorityHint: displayAuthorityShort,
    })
      .then((data) => {
        if (!active) return;
        setApiData(data);
      })
      .catch((err) => {
        if (!active) return;
        setError(
          err instanceof Error
            ? err.message
            : 'Unable to fetch RERA documents.'
        );
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [
    cleanReraId,
    pairedReraId,
    qrUrl,
    syntaxValidation.normalizedId,
    displayAuthorityShort,
    matchedProperty?.title,
    matchedProperty?.developer,
    effectiveCity,
    refreshEpoch,
    initialData,
  ]);

  // Generate local scannable RERA QR badge
  const [qrPreviewDataUrl, setQrPreviewDataUrl] = useState<string>('');
  const [showQrPreview, setShowQrPreview] = useState(false);

  useEffect(() => {
    const qrContent =
      (qrUrl && isSafeHttpUrl(qrUrl) ? qrUrl : '') ||
      syntaxValidation.normalizedId ||
      cleanReraId;
    if (!qrContent) {
      setQrPreviewDataUrl('');
      return;
    }
    let active = true;
    QRCode.toDataURL(qrContent, {
      width: 180,
      margin: 1,
      color: { dark: '#0F172A', light: '#FFFFFF' },
    })
      .then((dataUrl) => {
        if (active) setQrPreviewDataUrl(dataUrl);
      })
      .catch(() => {
        if (active) setQrPreviewDataUrl('');
      });
    return () => {
      active = false;
    };
  }, [qrUrl, syntaxValidation.normalizedId, cleanReraId]);

  const [activeItem, setActiveItem] = useState<ReraViewerTarget>(() => {
    if (initialViewerTarget) return initialViewerTarget;
    if (initialSelectedDoc) return { kind: 'portal_doc', doc: initialSelectedDoc };
    return { kind: 'overview' };
  });

  useEffect(() => {
    if (initialViewerTarget) {
      setActiveItem(initialViewerTarget);
    } else if (initialSelectedDoc) {
      setActiveItem({ kind: 'portal_doc', doc: initialSelectedDoc });
    }
  }, [initialSelectedDoc, initialViewerTarget]);

  // Auto-select first official PDF/portal doc if available from direct QR scan
  useEffect(() => {
    if (!apiData || initialSelectedDoc || initialViewerTarget) return;
    if (apiData.portalDocuments.length > 0 && activeItem.kind === 'overview') {
      const firstPdf = apiData.portalDocuments.find((d) => d.docType === 'pdf');
      if (firstPdf) {
        setActiveItem({ kind: 'portal_doc', doc: firstPdf });
      }
    }
  }, [apiData, initialSelectedDoc, initialViewerTarget]);

  // Portal HTML page inspection state when user selects a 'portal_page' document
  const [inspectedPage, setInspectedPage] = useState<InspectedPortalPage | null>(
    null
  );
  const [inspectingPage, setInspectingPage] = useState(false);
  const [inspectError, setInspectError] = useState<string | null>(null);

  useEffect(() => {
    if (
      activeItem.kind !== 'portal_doc' ||
      activeItem.doc.docType !== 'portal_page'
    ) {
      setInspectedPage(null);
      setInspectError(null);
      setInspectingPage(false);
      return;
    }

    const targetUrl = activeItem.doc.url;
    if (!isOfficialReraUrl(targetUrl)) {
      setInspectError('URL is outside official Indian RERA portal domains.');
      return;
    }

    let active = true;
    setInspectingPage(true);
    setInspectError(null);
    setInspectedPage(null);

    fetch(`/api/rera-page-inspect?url=${encodeURIComponent(targetUrl)}`)
      .then((res) =>
        parseApiJsonResponse<{ data?: InspectedPortalPage; error?: string }>(
          res,
          `Portal page inspection failed (HTTP ${res.status}).`
        )
      )
      .then((body) => {
        if (!active) return;
        if (!body.data) {
          throw new Error(body.error || 'Unable to inspect RERA portal page.');
        }
        setInspectedPage(body.data);
      })
      .catch((err) => {
        if (!active) return;
        setInspectError(
          err instanceof Error
            ? err.message
            : 'Unable to inspect RERA portal page internally.'
        );
      })
      .finally(() => {
        if (active) setInspectingPage(false);
      });

    return () => {
      active = false;
    };
  }, [activeItem]);

  // Inline Cost Sheet PDF preview blob for matched portfolio property
  const generatedCostSheetDoc = useMemo(() => {
    if (!matchedProperty) return null;
    try {
      return buildGeneratedCostSheet({
        property: matchedProperty,
        config: matchedProperty.flatConfigs[0],
        towerName: matchedProperty.towers[0]?.name || 'Tower A',
      });
    } catch {
      return null;
    }
  }, [matchedProperty]);

  const [costSheetBlobUrl, setCostSheetBlobUrl] = useState<string>('');
  useEffect(() => {
    if (activeItem.kind !== 'local_cost_sheet' || !generatedCostSheetDoc) {
      setCostSheetBlobUrl('');
      return;
    }
    const file = createCostSheetPdfFile(generatedCostSheetDoc);
    const objectUrl = URL.createObjectURL(file);
    setCostSheetBlobUrl(objectUrl);
    return () => {
      URL.revokeObjectURL(objectUrl);
    };
  }, [activeItem, generatedCostSheetDoc]);

  const localFloorAndLayoutDocs = useMemo(() => {
    if (!matchedProperty) return [];
    const items: PropertyMediaItem[] = [...propertyMedia];
    const seenUrls = new Set(items.map((m) => m.imageUrl));

    matchedProperty.flatConfigs.forEach((cfg, idx) => {
      const candidates = [
        { url: cfg.floorPlanUrl, title: `${cfg.label} — Floor Plan` },
        { url: cfg.groundFloorPlanUrl, title: `${cfg.label} — Ground Floor Plan` },
        { url: cfg.firstFloorPlanUrl, title: `${cfg.label} — First Floor Plan` },
        { url: cfg.secondFloorPlanUrl, title: `${cfg.label} — Second Floor Plan` },
      ];
      candidates.forEach((cand) => {
        if (cand.url && !seenUrls.has(cand.url)) {
          seenUrls.add(cand.url);
          items.push({
            id: `cfg_plan_${idx}_${cand.title}`,
            propertyId: matchedProperty.id,
            publishStatus: matchedProperty.publishStatus,
            category: 'floor_plan',
            title: cand.title,
            flatConfigLabel: cfg.label,
            imageUrl: cand.url,
            sortOrder: 500 + idx,
            createdBy: matchedProperty.createdBy,
          });
        }
      });
    });

    return items.filter(
      (item) => item.category === 'layout' || item.category === 'floor_plan'
    );
  }, [matchedProperty, propertyMedia]);

  const statusBadge = useMemo(() => {
    if (apiData?.externalStatus === 'matched') {
      return {
        label: 'RERA Registry Verified',
        cls: 'bg-teal-50 text-teal-800 border-teal-200',
        icon: <ShieldCheck className="w-3.5 h-3.5 text-teal-700 shrink-0" />,
      };
    }
    if (apiData?.externalStatus === 'partial_match') {
      return {
        label: 'Partial Public Record',
        cls: 'bg-amber-50 text-amber-800 border-amber-200',
        icon: <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />,
      };
    }
    if (cleanReraId && syntaxValidation.status === 'valid') {
      return {
        label: `Valid ${displayAuthorityShort} Syntax`,
        cls: 'bg-teal-50 text-teal-800 border-teal-200',
        icon: <CheckCircle2 className="w-3.5 h-3.5 text-teal-700 shrink-0" />,
      };
    }
    if (cleanReraId && syntaxValidation.status === 'invalid') {
      return {
        label: 'Invalid RERA Syntax',
        cls: 'bg-red-50 text-red-700 border-red-200',
        icon: <ShieldAlert className="w-3.5 h-3.5 text-red-600 shrink-0" />,
      };
    }
    return {
      label: `${displayAuthorityShort} Lookup`,
      cls: 'bg-slate-100 text-slate-700 border-slate-200',
      icon: <ShieldQuestion className="w-3.5 h-3.5 text-slate-500 shrink-0" />,
    };
  }, [apiData?.externalStatus, syntaxValidation.status, cleanReraId, displayAuthorityShort]);

  const portalDocuments = apiData?.portalDocuments || [];
  const canInspectMainPortal = isOfficialReraUrl(officialPortalUrl);

  return (
    <div className="space-y-4">
      {/* Top RERA Identity & Status Strip */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="space-y-1.5 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold border rounded-lg ${statusBadge.cls}`}
              >
                {statusBadge.icon}
                {statusBadge.label}
              </span>
              <span className="text-xs font-medium text-slate-600">
                {apiData?.projectRecord.authority || displayAuthorityName} ·{' '}
                {displayStateName}
              </span>
              {rawQrPayload && (
                <span className="text-[11px] text-slate-500 font-mono-nums">
                  Decoded from QR
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-baseline gap-2.5">
              <h3 className="font-mono-nums text-base sm:text-lg font-bold text-slate-950 break-all">
                {syntaxValidation.normalizedId || cleanReraId || `${displayAuthorityShort} QR Portal Link`}
              </h3>
              {(apiData?.projectRecord.projectName || matchedProperty?.title) && (
                <span className="text-sm font-medium text-slate-700">
                  · {matchedProperty?.title || apiData?.projectRecord.projectName}
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600">
              {(apiData?.projectRecord.promoter || matchedProperty?.developer) && (
                <span>
                  Promoter:{' '}
                  <strong className="font-medium text-slate-900">
                    {matchedProperty?.developer || apiData?.projectRecord.promoter}
                  </strong>
                </span>
              )}
              {apiData?.projectRecord.registrationStatus && (
                <span>
                  Status:{' '}
                  <strong className="font-medium text-slate-900">
                    {apiData.projectRecord.registrationStatus}
                  </strong>
                </span>
              )}
              {apiData?.projectRecord.validTill && (
                <span className="font-mono-nums">
                  Valid Till:{' '}
                  <strong className="font-medium text-slate-900">
                    {apiData.projectRecord.validTill}
                  </strong>
                </span>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {qrPreviewDataUrl && (
              <button
                type="button"
                onClick={() => setShowQrPreview((v) => !v)}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                <QrCode className="w-3.5 h-3.5 text-teal-700" />
                {showQrPreview ? 'Hide RERA QR' : 'Show RERA QR'}
              </button>
            )}

            <button
              type="button"
              disabled={loading}
              onClick={() => setRefreshEpoch((n) => n + 1)}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`}
              />
              Refresh RERA Docs
            </button>

            {onScanAnother && (
              <button
                type="button"
                onClick={onScanAnother}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-teal-800 bg-teal-50 border border-teal-200 hover:bg-teal-100 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                <QrCode className="w-3.5 h-3.5" />
                Scan Another QR
              </button>
            )}

            {matchedProperty && onOpenPropertyPage && (
              <button
                type="button"
                onClick={() => onOpenPropertyPage(matchedProperty)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                <Building2 className="w-3.5 h-3.5" />
                Open Property Page
                <ArrowUpRight className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        {!cleanReraId && qrUrl && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const next = pairInput.trim().toUpperCase();
              if (next) {
                setPairedReraId(next);
              }
            }}
            className="mt-3 pt-3 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center gap-2.5 bg-amber-50/70 border border-amber-200 rounded-lg p-3"
          >
            <div className="text-xs text-amber-950 flex-1">
              <span className="font-semibold">Encrypted QR Token Detected:</span>{' '}
              This {displayAuthorityShort} QR encodes a session-bound portal URL without plaintext ID. Enter the RERA No. printed beneath the QR (e.g. <span className="font-mono-nums font-semibold">P02400007343</span>) to match projects &amp; search filings.
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <input
                type="text"
                value={pairInput}
                onChange={(e) => setPairInput(e.target.value)}
                placeholder="e.g. P02400007343"
                className="px-3 py-1.5 text-xs font-mono-nums bg-white border border-amber-300 rounded-lg text-slate-900 focus:outline-none focus:border-teal-700 w-44"
              />
              <button
                type="submit"
                className="px-3 py-1.5 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg whitespace-nowrap"
              >
                Pair RERA ID
              </button>
            </div>
          </form>
        )}

        {showQrPreview && qrPreviewDataUrl && (
          <div className="mt-4 pt-4 border-t border-slate-100 flex flex-wrap items-center gap-4">
            <img
              src={qrPreviewDataUrl}
              alt={`RERA QR Code for ${cleanReraId}`}
              className="w-28 h-28 rounded-lg border border-slate-200 p-1 bg-white"
            />
            <div className="space-y-1 text-xs text-slate-600 max-w-md">
              <p className="font-semibold text-slate-900">
                RERA Registration QR Code
              </p>
              <p>
                Encodes{' '}
                <span className="font-mono-nums text-slate-900">
                  {(qrUrl && isSafeHttpUrl(qrUrl) ? qrUrl : '') ||
                    syntaxValidation.normalizedId ||
                    cleanReraId}
                </span>
              </p>
              <a
                href={qrPreviewDataUrl}
                download={`${(cleanReraId || 'rera').replace(/[^a-zA-Z0-9]+/g, '_')}_QR.png`}
                className="inline-flex items-center gap-1 text-teal-700 font-medium hover:underline"
              >
                <Download className="w-3.5 h-3.5" />
                Download QR PNG
              </a>
            </div>
          </div>
        )}
      </div>

      {/* Main Split Document Directory + Internal Reader */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        {/* Left Directory */}
        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl overflow-hidden divide-y divide-slate-200">
          {/* Core RERA Filing Dossier Row */}
          <div className="p-3 bg-slate-50/70">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 px-1 mb-2">
              Official RERA Site &amp; Filings
            </p>
            <div className="space-y-1.5">
              <button
                type="button"
                onClick={() => setActiveItem({ kind: 'overview' })}
                className={`w-full text-left px-3 py-2.5 rounded-lg border text-xs transition-colors flex items-start gap-2.5 ${
                  activeItem.kind === 'overview'
                    ? 'bg-teal-50 border-teal-700 text-teal-950'
                    : 'bg-white border-slate-200 text-slate-800 hover:bg-slate-50'
                }`}
              >
                <ShieldCheck className="w-4 h-4 text-teal-700 shrink-0 mt-0.5" />
                <span className="min-w-0 flex-1">
                  <span className="block font-semibold">
                    RERA Registration Dossier &amp; Extracted Fields
                  </span>
                  <span className="block text-[11px] text-slate-500 truncate mt-0.5">
                    {apiData?.portalFields.length
                      ? `${apiData.portalFields.length} registry fields extracted`
                      : `${displayAuthorityShort} verification summary`}
                  </span>
                </span>
              </button>

              {canInspectMainPortal && (
                <button
                  type="button"
                  onClick={() =>
                    setActiveItem({
                      kind: 'portal_doc',
                      doc: {
                        id: 'official_state_portal',
                        title: `${displayAuthorityShort} Official Portal View`,
                        category: 'Official Portal Record',
                        docType: 'portal_page',
                        url: officialPortalUrl,
                        canProxyInline: true,
                        sourceLabel: new URL(officialPortalUrl).hostname,
                      },
                    })
                  }
                  className={`w-full text-left px-3 py-2.5 rounded-lg border text-xs transition-colors flex items-start gap-2.5 ${
                    activeItem.kind === 'portal_doc' &&
                    activeItem.doc.id === 'official_state_portal'
                      ? 'bg-teal-50 border-teal-700 text-teal-950'
                      : 'bg-white border-slate-200 text-slate-800 hover:bg-slate-50'
                  }`}
                >
                  <Globe className="w-4 h-4 text-teal-700 shrink-0 mt-0.5" />
                  <span className="min-w-0 flex-1">
                    <span className="block font-semibold">
                      Inspect {displayAuthorityShort} Site Internally
                    </span>
                    <span className="block text-[11px] text-slate-500 truncate mt-0.5">
                      {new URL(officialPortalUrl).hostname}
                    </span>
                  </span>
                </button>
              )}
            </div>
          </div>

          {/* Official RERA Documents List */}
          <div className="p-3 space-y-2">
            <div className="flex items-center justify-between px-1">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                RERA Portal Documents ({portalDocuments.length})
              </p>
              {loading && (
                <Loader2 className="w-3.5 h-3.5 animate-spin text-teal-700" />
              )}
            </div>

            {loading && portalDocuments.length === 0 ? (
              <div className="space-y-2 py-2">
                <div className="h-12 rounded-lg bg-slate-100 animate-pulse" />
                <div className="h-12 rounded-lg bg-slate-100 animate-pulse" />
              </div>
            ) : portalDocuments.length === 0 ? (
              <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-[11px] text-slate-600 space-y-2">
                <p>
                  {apiData?.portalFetchNote ||
                    'No direct public PDF links were exposed in the state portal index for this registration number.'}
                </p>
                <div className="flex flex-wrap items-center gap-3">
                  {isSafeHttpUrl(stateSearchPortalUrl) && (
                    <a
                      href={stateSearchPortalUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 font-semibold text-teal-700 hover:underline"
                    >
                      <ExternalLink className="w-3 h-3" />
                      Open {displayAuthorityShort} Search Portal
                    </a>
                  )}
                  {qrUrl && isSafeHttpUrl(qrUrl) && qrUrl !== stateSearchPortalUrl && (
                    <a
                      href={qrUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 font-medium text-slate-700 hover:underline"
                    >
                      <ExternalLink className="w-3 h-3" />
                      Open Decoded QR Link
                    </a>
                  )}
                </div>
              </div>
            ) : (
              <div className="space-y-1.5 max-h-[260px] overflow-y-auto pr-0.5">
                {portalDocuments.map((doc) => {
                  const isActive =
                    activeItem.kind === 'portal_doc' &&
                    activeItem.doc.id === doc.id &&
                    activeItem.doc.url === doc.url;
                  return (
                    <button
                      key={`${doc.id}-${doc.url}`}
                      type="button"
                      onClick={() => setActiveItem({ kind: 'portal_doc', doc })}
                      className={`w-full text-left px-3 py-2 rounded-lg border text-xs transition-colors flex items-start gap-2.5 ${
                        isActive
                          ? 'bg-teal-50 border-teal-700 text-teal-950'
                          : 'bg-white border-slate-200 text-slate-800 hover:bg-slate-50'
                      }`}
                    >
                      {doc.docType === 'pdf' ? (
                        <FileText className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                      ) : doc.docType === 'image' ? (
                        <ImageIcon className="w-4 h-4 text-teal-700 shrink-0 mt-0.5" />
                      ) : (
                        <Globe className="w-4 h-4 text-slate-600 shrink-0 mt-0.5" />
                      )}
                      <span className="min-w-0 flex-1">
                        <span className="block font-medium truncate">
                          {doc.title}
                        </span>
                        <span className="block text-[11px] text-slate-500 truncate mt-0.5">
                          {doc.category} · {doc.sourceLabel}
                        </span>
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Matched Development Plans & Documents */}
          {matchedProperty && (
            <div className="p-3 space-y-2">
              <div className="flex items-center justify-between px-1">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  Property Plans &amp; Cost Sheet ({localFloorAndLayoutDocs.length + 2})
                </p>
                {loadingMedia && (
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-teal-700" />
                )}
              </div>

              {mediaError && (
                <div className="px-2.5 py-2 rounded-lg bg-amber-50 border border-amber-200 text-[11px] text-amber-900">
                  {mediaError}
                </div>
              )}

              <div className="space-y-1.5 max-h-[260px] overflow-y-auto pr-0.5">
                <button
                  type="button"
                  onClick={() => setActiveItem({ kind: 'local_brochure' })}
                  className={`w-full text-left px-3 py-2 rounded-lg border text-xs transition-colors flex items-start gap-2.5 ${
                    activeItem.kind === 'local_brochure'
                      ? 'bg-teal-50 border-teal-700 text-teal-950'
                      : 'bg-white border-slate-200 text-slate-800 hover:bg-slate-50'
                  }`}
                >
                  <FileCheck2 className="w-4 h-4 text-teal-700 shrink-0 mt-0.5" />
                  <span className="min-w-0 flex-1">
                    <span className="block font-medium truncate">
                      Project Brochure &amp; Technical Specs
                    </span>
                    <span className="block text-[11px] text-slate-500 truncate mt-0.5">
                      {matchedProperty.brochureFileName || matchedProperty.title}
                    </span>
                  </span>
                </button>

                {generatedCostSheetDoc && (
                  <button
                    type="button"
                    onClick={() => setActiveItem({ kind: 'local_cost_sheet' })}
                    className={`w-full text-left px-3 py-2 rounded-lg border text-xs transition-colors flex items-start gap-2.5 ${
                      activeItem.kind === 'local_cost_sheet'
                        ? 'bg-teal-50 border-teal-700 text-teal-950'
                        : 'bg-white border-slate-200 text-slate-800 hover:bg-slate-50'
                    }`}
                  >
                    <FileSpreadsheet className="w-4 h-4 text-teal-700 shrink-0 mt-0.5" />
                    <span className="min-w-0 flex-1">
                      <span className="block font-medium truncate">
                        Official Cost Sheet &amp; Payment Schedule (PDF)
                      </span>
                      <span className="block text-[11px] text-slate-500 truncate mt-0.5">
                        {matchedProperty.costSheetFileName ||
                          generatedCostSheetDoc.quoteNumber}
                      </span>
                    </span>
                  </button>
                )}

                {localFloorAndLayoutDocs.map((item, index) => {
                  const isActive =
                    activeItem.kind === 'local_media' &&
                    activeItem.item.imageUrl === item.imageUrl;
                  return (
                    <button
                      key={`${item.id || index}-${item.imageUrl}`}
                      type="button"
                      onClick={() => setActiveItem({ kind: 'local_media', item })}
                      className={`w-full text-left px-3 py-2 rounded-lg border text-xs transition-colors flex items-start gap-2.5 ${
                        isActive
                          ? 'bg-teal-50 border-teal-700 text-teal-950'
                          : 'bg-white border-slate-200 text-slate-800 hover:bg-slate-50'
                      }`}
                    >
                      <Layers className="w-4 h-4 text-slate-600 shrink-0 mt-0.5" />
                      <span className="min-w-0 flex-1">
                        <span className="block font-medium truncate">
                          {item.title}
                        </span>
                        <span className="block text-[11px] text-slate-500 truncate mt-0.5">
                          {item.category === 'layout'
                            ? 'Master Layout & Towers'
                            : item.flatConfigLabel || 'Unit Floor Plan'}
                        </span>
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Right Internal Document Reader */}
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl overflow-hidden min-h-[460px] flex flex-col">
          {activeItem.kind === 'overview' && (
            <div className="p-5 space-y-5 flex-1">
              <div className="flex items-center justify-between gap-3 border-b border-slate-100 pb-3">
                <div>
                  <h4 className="font-display text-sm font-bold text-slate-950">
                    Internal RERA Dossier &amp; Verification Record
                  </h4>
                  <p className="text-xs text-slate-500 mt-0.5">
                    {apiData?.checkedAtIso
                      ? `Checked ${new Date(apiData.checkedAtIso).toLocaleTimeString()}`
                      : 'Running regulatory verification...'}
                  </p>
                </div>
                {isSafeHttpUrl(officialPortalUrl) && (
                  <a
                    href={officialPortalUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 border border-slate-200 hover:bg-slate-50 rounded-lg whitespace-nowrap shrink-0"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    Official Portal
                  </a>
                )}
              </div>

              {error && (
                <div className="p-3.5 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800 flex items-start gap-2">
                  <ShieldAlert className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                  <span>{error}</span>
                </div>
              )}

              {apiData?.geminiNote && (
                <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900">
                  {apiData.geminiNote}
                </div>
              )}

              {/* Summary & Status */}
              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                <p className="text-xs font-semibold text-slate-900">
                  Regulatory Summary
                </p>
                <p className="text-xs text-slate-700 leading-relaxed">
                  {apiData?.projectRecord.summary ||
                    syntaxValidation.message ||
                    'Validating RERA number and retrieving public regulatory documents.'}
                </p>
              </div>

              {/* Syntax Segment Breakdown */}
              {syntaxValidation.segments.length > 0 && (
                <div>
                  <p className="text-xs font-semibold text-slate-900 mb-2">
                    Registration Number Breakdown
                  </p>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                    {syntaxValidation.segments.map((seg) => (
                      <div
                        key={`${seg.label}-${seg.value}`}
                        className="p-2.5 rounded-lg border border-slate-200 bg-white"
                      >
                        <p className="text-[10px] uppercase tracking-wide text-slate-500">
                          {seg.label}
                        </p>
                        <p className="font-mono-nums text-xs font-semibold text-slate-900 mt-0.5">
                          {seg.value}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Live Parsed RERA Portal Fields */}
              {apiData && apiData.portalFields.length > 0 && (
                <div>
                  <p className="text-xs font-semibold text-slate-900 mb-2">
                    Extracted Official Portal Registry Fields
                  </p>
                  <div className="border border-slate-200 rounded-xl overflow-hidden">
                    <table className="w-full text-left text-xs">
                      <tbody className="divide-y divide-slate-100">
                        {apiData.portalFields.slice(0, 14).map((row, idx) => (
                          <tr key={`${row.label}-${idx}`} className="hover:bg-slate-50/70">
                            <td className="py-2 px-3 font-medium text-slate-600 w-2/5">
                              {row.label}
                            </td>
                            <td className="py-2 px-3 text-slate-900 break-words">
                              {row.value}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* Grounded Public RERA Sources */}
              {apiData && apiData.sources.length > 0 && (
                <div className="pt-2 border-t border-slate-100">
                  <p className="text-xs font-semibold text-slate-900 mb-2">
                    Grounded Public RERA References
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {apiData.sources
                      .filter((src) => isSafeHttpUrl(src.uri))
                      .map((src) => (
                        <a
                          key={src.uri}
                          href={src.uri}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-medium text-teal-800 bg-teal-50 border border-teal-200 rounded-lg hover:bg-teal-100"
                        >
                          <ExternalLink className="w-3 h-3 shrink-0" />
                          <span className="truncate max-w-[240px]">
                            {src.title}
                          </span>
                        </a>
                      ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {activeItem.kind === 'portal_doc' && (
            <div className="flex flex-col flex-1">
              <div className="px-4 py-3 border-b border-slate-200 bg-slate-50 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-slate-950 truncate">
                    {activeItem.doc.title}
                  </p>
                  <p className="text-[11px] text-slate-500 truncate">
                    {activeItem.doc.category} · {activeItem.doc.sourceLabel}
                  </p>
                </div>
                {isSafeHttpUrl(activeItem.doc.url) && (
                  <a
                    href={activeItem.doc.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-100 rounded-lg whitespace-nowrap shrink-0"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    Open Original
                  </a>
                )}
              </div>

              {activeItem.doc.docType === 'pdf' &&
                (() => {
                  const proxied = buildSafeProxyUrl(activeItem.doc.url);
                  if (!proxied) {
                    return (
                      <div className="p-6 text-xs text-red-700">
                        This URL is outside official Indian RERA domains and cannot be proxied internally.
                      </div>
                    );
                  }
                  return (
                    <div className="flex-1 flex flex-col min-h-[440px]">
                      <iframe
                        title={activeItem.doc.title}
                        src={proxied}
                        className="w-full flex-1 min-h-[440px] border-0 bg-slate-100"
                      />
                    </div>
                  );
                })()}

              {activeItem.doc.docType === 'image' &&
                (() => {
                  const proxied = buildSafeProxyUrl(activeItem.doc.url);
                  if (!proxied) {
                    return (
                      <div className="p-6 text-xs text-red-700">
                        This URL is outside official Indian RERA domains and cannot be proxied internally.
                      </div>
                    );
                  }
                  return (
                    <div className="flex-1 p-4 bg-slate-100 flex items-center justify-center">
                      <img
                        src={proxied}
                        alt={activeItem.doc.title}
                        className="max-w-full max-h-[460px] object-contain rounded-lg border border-slate-200 bg-white"
                      />
                    </div>
                  );
                })()}

              {activeItem.doc.docType === 'portal_page' && (
                <div className="p-5 space-y-4 flex-1 overflow-y-auto max-h-[520px]">
                  {inspectingPage && (
                    <div className="flex items-center gap-2 text-xs text-slate-600 py-6 justify-center">
                      <Loader2 className="w-4 h-4 animate-spin text-teal-700" />
                      Loading official RERA portal page internally...
                    </div>
                  )}

                  {inspectError && (
                    <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 space-y-2">
                      <p className="font-semibold">
                        Unable to render this official RERA portal page directly
                      </p>
                      <p>{inspectError}</p>
                      {isSafeHttpUrl(activeItem.doc.url) && (
                        <a
                          href={activeItem.doc.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 font-semibold text-teal-800 hover:underline"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                          Open {activeItem.doc.sourceLabel} in Browser
                        </a>
                      )}
                    </div>
                  )}

                  {inspectedPage && (
                    <div className="space-y-4">
                      {inspectedPage.kind === 'blocked' && (
                        <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-950 space-y-3">
                          <div className="flex items-start gap-2.5">
                            <ShieldAlert className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                            <div className="space-y-1">
                              <p className="font-semibold">
                                State Portal Restricted Direct Automated View
                              </p>
                              <p className="text-amber-900 leading-relaxed">
                                {inspectedPage.message ||
                                  'This official state RERA endpoint redirected to an Unauthorized / CAPTCHA-protected gate.'}
                              </p>
                            </div>
                          </div>
                          <div className="flex flex-wrap items-center gap-2.5 pt-1">
                            {inspectedPage.fallbackPortalUrl &&
                              isSafeHttpUrl(inspectedPage.fallbackPortalUrl) && (
                                <a
                                  href={inspectedPage.fallbackPortalUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg"
                                >
                                  <ExternalLink className="w-3.5 h-3.5" />
                                  Open {displayAuthorityShort} Search Portal
                                </a>
                              )}
                            {isSafeHttpUrl(activeItem.doc.url) && (
                              <a
                                href={activeItem.doc.url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-800 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg"
                              >
                                <ExternalLink className="w-3.5 h-3.5" />
                                Open Original URL
                              </a>
                            )}
                          </div>
                        </div>
                      )}

                      {inspectedPage.kind === 'pdf' &&
                        (() => {
                          const proxied = buildSafeProxyUrl(inspectedPage.url);
                          return proxied ? (
                            <iframe
                              title={inspectedPage.pageTitle}
                              src={proxied}
                              className="w-full h-[440px] border border-slate-200 rounded-lg"
                            />
                          ) : null;
                        })()}

                      {inspectedPage.kind === 'html' && (
                        <>
                          <div>
                            <p className="text-xs font-semibold text-slate-900">
                              {inspectedPage.pageTitle}
                            </p>
                            <p className="text-[11px] text-slate-500 truncate mt-0.5">
                              {inspectedPage.url}
                            </p>
                          </div>

                          {inspectedPage.documents.length > 0 && (
                            <div>
                              <p className="text-xs font-semibold text-slate-900 mb-2">
                                Documents Discovered on This Page (
                                {inspectedPage.documents.length})
                              </p>
                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                {inspectedPage.documents.map((subDoc) => (
                                  <button
                                    key={subDoc.url}
                                    type="button"
                                    onClick={() =>
                                      setActiveItem({
                                        kind: 'portal_doc',
                                        doc: subDoc,
                                      })
                                    }
                                    className="text-left p-2.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-teal-50 hover:border-teal-300 text-xs transition-colors flex items-center gap-2"
                                  >
                                    {subDoc.docType === 'pdf' ? (
                                      <FileText className="w-3.5 h-3.5 text-red-600 shrink-0" />
                                    ) : (
                                      <Globe className="w-3.5 h-3.5 text-teal-700 shrink-0" />
                                    )}
                                    <span className="truncate font-medium text-slate-800">
                                      {subDoc.title}
                                    </span>
                                  </button>
                                ))}
                              </div>
                            </div>
                          )}

                          {inspectedPage.fields.length > 0 && (
                            <div className="border border-slate-200 rounded-xl overflow-hidden">
                              <table className="w-full text-left text-xs">
                                <tbody className="divide-y divide-slate-100">
                                  {inspectedPage.fields.map((field, idx) => (
                                    <tr key={`${field.label}-${idx}`}>
                                      <td className="py-2 px-3 font-medium text-slate-600 w-2/5 bg-slate-50/50">
                                        {field.label}
                                      </td>
                                      <td className="py-2 px-3 text-slate-900">
                                        {field.value}
                                      </td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </div>
                          )}

                          {inspectedPage.textBlocks.length > 0 && (
                            <div className="space-y-2 pt-2 border-t border-slate-100">
                              <p className="text-xs font-semibold text-slate-900">
                                Portal Content Excerpt
                              </p>
                              <div className="space-y-1.5 text-xs text-slate-700 leading-relaxed">
                                {inspectedPage.textBlocks.slice(0, 10).map((line, i) => (
                                  <p key={i}>{line}</p>
                                ))}
                              </div>
                            </div>
                          )}

                          {inspectedPage.fields.length === 0 &&
                            inspectedPage.documents.length === 0 &&
                            inspectedPage.textBlocks.length === 0 && (
                              <div className="p-4 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-600 space-y-2">
                                <p>
                                  This RERA portal page renders dynamically via server-side form tokens or CAPTCHA. Use the official portal link above to query the registration ID directly on the state site.
                                </p>
                              </div>
                            )}
                        </>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {activeItem.kind === 'local_media' && (
            <div className="flex flex-col flex-1">
              <div className="px-4 py-3 border-b border-slate-200 bg-slate-50 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-slate-950 truncate">
                    {activeItem.item.title}
                  </p>
                  <p className="text-[11px] text-slate-500 truncate">
                    {matchedProperty?.title} ·{' '}
                    {activeItem.item.category === 'layout'
                      ? 'Master Layout'
                      : activeItem.item.flatConfigLabel || 'Floor Plan'}
                  </p>
                </div>
              </div>
              <div className="flex-1 p-4 bg-slate-100 flex items-center justify-center">
                <img
                  src={activeItem.item.imageUrl}
                  alt={activeItem.item.title}
                  referrerPolicy="no-referrer"
                  className="max-w-full max-h-[460px] object-contain rounded-lg border border-slate-200 bg-white"
                />
              </div>
            </div>
          )}

          {activeItem.kind === 'local_cost_sheet' && generatedCostSheetDoc && (
            <div className="flex flex-col flex-1">
              <div className="px-4 py-3 border-b border-slate-200 bg-slate-50 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-slate-950 truncate">
                    Official Cost Sheet PDF — {generatedCostSheetDoc.configLabel}
                  </p>
                  <p className="text-[11px] text-slate-500 font-mono-nums">
                    Quote Ref: {generatedCostSheetDoc.quoteNumber}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => downloadCostSheetPdf(generatedCostSheetDoc)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg whitespace-nowrap shrink-0"
                >
                  <Download className="w-3.5 h-3.5" />
                  Download PDF
                </button>
              </div>
              {costSheetBlobUrl ? (
                <iframe
                  title="Official Property Cost Sheet PDF"
                  src={costSheetBlobUrl}
                  className="w-full flex-1 min-h-[460px] border-0 bg-slate-100"
                />
              ) : (
                <div className="p-6 text-xs text-slate-500">
                  Generating Cost Sheet PDF preview...
                </div>
              )}
            </div>
          )}

          {activeItem.kind === 'local_brochure' && matchedProperty && (
            <div className="p-5 space-y-4 overflow-y-auto max-h-[520px]">
              <div className="border-b border-slate-100 pb-3">
                <h4 className="font-display text-sm font-bold text-slate-950">
                  {matchedProperty.title} — Brochure &amp; Technical Specifications
                </h4>
                <p className="text-xs text-slate-500 mt-0.5">
                  {matchedProperty.developer} · {matchedProperty.address}
                </p>
              </div>

              {matchedProperty.description && (
                <p className="text-xs text-slate-700 leading-relaxed">
                  {matchedProperty.description}
                </p>
              )}

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 text-xs">
                <div className="p-2.5 rounded-lg border border-slate-200 bg-slate-50">
                  <p className="text-[10px] text-slate-500">Property Type</p>
                  <p className="font-semibold text-slate-900 mt-0.5">
                    {matchedProperty.propertyType}
                  </p>
                </div>
                <div className="p-2.5 rounded-lg border border-slate-200 bg-slate-50">
                  <p className="text-[10px] text-slate-500">Possession</p>
                  <p className="font-semibold text-slate-900 mt-0.5">
                    {matchedProperty.possessionStatus}
                  </p>
                </div>
                <div className="p-2.5 rounded-lg border border-slate-200 bg-slate-50">
                  <p className="text-[10px] text-slate-500">Scale</p>
                  <p className="font-mono-nums font-semibold text-slate-900 mt-0.5">
                    {matchedProperty.totalUnits} Units
                    {matchedProperty.totalTowers > 0
                      ? ` · ${matchedProperty.totalTowers} Towers`
                      : ''}
                  </p>
                </div>
              </div>

              {matchedProperty.flatConfigs.length > 0 && (
                <div>
                  <p className="text-xs font-semibold text-slate-900 mb-2">
                    Approved Unit Configurations &amp; RERA Carpet Area
                  </p>
                  <div className="border border-slate-200 rounded-xl overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-slate-50 text-slate-500 border-b border-slate-200">
                        <tr>
                          <th className="py-2 px-3 font-medium">Configuration</th>
                          <th className="py-2 px-3 font-medium text-right">
                            Super Built-Up
                          </th>
                          <th className="py-2 px-3 font-medium text-right">
                            RERA Carpet
                          </th>
                          <th className="py-2 px-3 font-medium text-right">
                            Indicative Price
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {matchedProperty.flatConfigs.map((cfg) => (
                          <tr key={cfg.id}>
                            <td className="py-2 px-3 font-medium text-slate-900">
                              {cfg.label}
                            </td>
                            <td className="py-2 px-3 text-right font-mono-nums text-slate-700">
                              {cfg.superBuiltUpSqFt.toLocaleString()} sq.ft.
                            </td>
                            <td className="py-2 px-3 text-right font-mono-nums text-teal-800 font-semibold">
                              {cfg.carpetAreaSqFt > 0
                                ? `${cfg.carpetAreaSqFt.toLocaleString()} sq.ft.`
                                : '—'}
                            </td>
                            <td className="py-2 px-3 text-right font-mono-nums text-slate-900">
                              {cfg.priceFormatted}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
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
