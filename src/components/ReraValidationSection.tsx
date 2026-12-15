import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  FileSearch,
  Globe,
  Loader2,
  QrCode,
  RefreshCw,
  Save,
  Search,
  ShieldAlert,
  ShieldCheck,
  ShieldQuestion,
  XCircle,
} from 'lucide-react';
import { updatePropertyReraId } from '../services/propertyService';
import { PropertyRecord } from '../types/property';
import { parseApiJsonResponse } from '../utils/apiResponse';
import {
  findDuplicateReraIds,
  getSuggestedPortalForCity,
  ReraValidationResult,
  validateReraNumber,
} from '../utils/reraValidator';
import { ReraQrScannerModal } from './ReraQrScannerModal';
import { fuzzyMatchesQuery } from '../utils/fuzzySearch';

type ExternalReraMatchStatus =
  | 'matched'
  | 'partial_match'
  | 'not_found'
  | 'inconclusive';

interface ExternalReraVerificationResult {
  reraId: string;
  externalStatus: ExternalReraMatchStatus;
  matchedProjectName: string;
  matchedPromoter: string;
  matchedAuthority: string;
  registrationValidity: string;
  summary: string;
  sources: { title: string; uri: string }[];
  checkedAtIso: string;
}

interface ExternalRowState {
  loading: boolean;
  result?: ExternalReraVerificationResult;
  error?: string;
}

interface ReraValidationSectionProps {
  properties: PropertyRecord[];
}

type FilterBucket = 'all' | 'valid' | 'review' | 'missing';

async function requestExternalReraVerification(params: {
  reraId: string;
  title?: string;
  developer?: string;
  city?: string;
  authorityHint?: string;
}): Promise<ExternalReraVerificationResult> {
  const response = await fetch('/api/verify-rera', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  const body = await parseApiJsonResponse<{
    data?: ExternalReraVerificationResult;
    error?: string;
  }>(response, `Verification request failed (HTTP ${response.status}).`);
  if (!body.data) {
    throw new Error(
      body.error || `Verification request failed (HTTP ${response.status}).`
    );
  }
  return body.data;
}

function FormatStatusDisplay({
  validation,
  isDuplicate,
}: {
  validation: ReraValidationResult;
  isDuplicate: boolean;
}) {
  if (validation.status === 'missing') {
    return (
      <div className="space-y-1">
        <div className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600">
          <ShieldQuestion className="w-3.5 h-3.5 text-slate-400 shrink-0" />
          <span>Missing ID</span>
        </div>
        <p className="text-[11px] text-slate-500">
          Suggested: {validation.authorityShort}
        </p>
      </div>
    );
  }

  if (validation.status === 'invalid') {
    return (
      <div className="space-y-1">
        <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-red-700">
          <XCircle className="w-3.5 h-3.5 text-red-600 shrink-0" />
          <span>Invalid Format</span>
        </div>
        <p className="text-[11px] text-red-700/90 max-w-[230px]">
          {validation.message}
        </p>
      </div>
    );
  }

  if (validation.status === 'warning' || isDuplicate) {
    return (
      <div className="space-y-1">
        <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-800">
          <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
          <span>
            {isDuplicate
              ? `Duplicate (${validation.authorityShort})`
              : validation.cityMismatch
                ? `State Mismatch (${validation.authorityShort})`
                : `Review (${validation.authorityShort})`}
          </span>
        </div>
        <p className="text-[11px] text-amber-800/90 max-w-[230px]">
          {isDuplicate
            ? 'This RERA ID is assigned to more than one project in the portfolio.'
            : validation.message}
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-1">
      <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-teal-800">
        <CheckCircle2 className="w-3.5 h-3.5 text-teal-700 shrink-0" />
        <span>Valid · {validation.authorityShort}</span>
      </div>
      <p className="text-[11px] text-slate-500 max-w-[230px]">
        {validation.stateName}
        {validation.segments.length > 0
          ? ` · ${validation.segments.map((s) => s.value).slice(0, 2).join(' · ')}`
          : ''}
      </p>
    </div>
  );
}

function ExternalStatusDisplay({
  state,
  expanded,
  onToggleExpand,
}: {
  state?: ExternalRowState;
  expanded: boolean;
  onToggleExpand: () => void;
}) {
  if (!state) {
    return <span className="text-[11px] text-slate-400">Not checked online</span>;
  }
  if (state.loading) {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs text-slate-600">
        <Loader2 className="w-3.5 h-3.5 animate-spin text-teal-700" />
        Checking registry...
      </span>
    );
  }
  if (state.error) {
    return (
      <div className="space-y-0.5 max-w-[240px]">
        <div className="inline-flex items-center gap-1.5 text-xs font-medium text-red-700">
          <ShieldAlert className="w-3.5 h-3.5 text-red-600 shrink-0" />
          <span>Lookup Error</span>
        </div>
        <p className="text-[11px] text-red-600">{state.error}</p>
      </div>
    );
  }

  const res = state.result;
  if (!res) return null;

  const meta: Record<
    ExternalReraMatchStatus,
    { label: string; textClass: string; icon: React.ReactNode }
  > = {
    matched: {
      label: 'Registry Match Confirmed',
      textClass: 'text-teal-800',
      icon: <ShieldCheck className="w-3.5 h-3.5 text-teal-700 shrink-0" />,
    },
    partial_match: {
      label: 'Partial Public Match',
      textClass: 'text-amber-800',
      icon: <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />,
    },
    not_found: {
      label: 'Not Found in Records',
      textClass: 'text-red-700',
      icon: <XCircle className="w-3.5 h-3.5 text-red-600 shrink-0" />,
    },
    inconclusive: {
      label: 'Inconclusive Index',
      textClass: 'text-slate-700',
      icon: <ShieldQuestion className="w-3.5 h-3.5 text-slate-500 shrink-0" />,
    },
  };

  const info = meta[res.externalStatus];

  return (
    <div className="space-y-1 max-w-[260px]">
      <div className="flex items-center gap-2">
        <span
          className={`inline-flex items-center gap-1.5 text-xs font-semibold ${info.textClass}`}
        >
          {info.icon}
          <span>{info.label}</span>
        </span>
        <button
          type="button"
          onClick={onToggleExpand}
          className="inline-flex items-center gap-0.5 text-[11px] font-medium text-slate-600 hover:text-slate-950"
        >
          {expanded ? (
            <>
              Hide
              <ChevronUp className="w-3 h-3" />
            </>
          ) : (
            <>
              Details
              <ChevronDown className="w-3 h-3" />
            </>
          )}
        </button>
      </div>
      {res.matchedProjectName && (
        <p className="text-[11px] text-slate-700 truncate">
          Record: {res.matchedProjectName}
        </p>
      )}
      {res.registrationValidity && (
        <p className="text-[11px] text-slate-500 truncate">
          Validity: {res.registrationValidity}
        </p>
      )}
    </div>
  );
}

export const ReraValidationSection: React.FC<ReraValidationSectionProps> = ({
  properties,
}) => {
  // Ad-hoc RERA Validator Workbench state
  const [adhocReraId, setAdhocReraId] = useState('');
  const [adhocTitle, setAdhocTitle] = useState('');
  const [adhocCity, setAdhocCity] = useState('Hyderabad');
  const [adhocFormatResult, setAdhocFormatResult] =
    useState<ReraValidationResult | null>(null);
  const [adhocExternal, setAdhocExternal] = useState<ExternalRowState | null>(
    null
  );

  // Portfolio Table state
  const [filterBucket, setFilterBucket] = useState<FilterBucket>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [draftReraMap, setDraftReraMap] = useState<Record<string, string>>({});
  const [savingRowId, setSavingRowId] = useState<string | null>(null);
  const [saveFeedback, setSaveFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [externalStates, setExternalStates] = useState<
    Record<string, ExternalRowState>
  >({});
  const [expandedRows, setExpandedRows] = useState<Record<string, boolean>>({});
  const [batchRunning, setBatchRunning] = useState(false);
  const [validationEpoch, setValidationEpoch] = useState(0);
  const [scannerModalState, setScannerModalState] = useState<{
    open: boolean;
    initialReraId?: string;
    initialCityHint?: string;
  } | null>(null);

  const duplicateReraIds = useMemo(
    () => findDuplicateReraIds(properties),
    [properties]
  );

  const evaluatedRows = useMemo(() => {
    return properties.map((prop) => {
      const currentValue =
        draftReraMap[prop.id] !== undefined
          ? draftReraMap[prop.id]
          : prop.reraId || '';
      const savedNormalized = (prop.reraId || '').trim().toUpperCase();
      const validation = validateReraNumber(currentValue, prop.city);
      const isDuplicate = Boolean(
        validation.normalizedId && duplicateReraIds.has(validation.normalizedId)
      );
      const isDirty = currentValue.trim() !== (prop.reraId || '').trim();
      const needsReview =
        validation.status === 'warning' ||
        validation.status === 'invalid' ||
        isDuplicate;

      return {
        prop,
        currentValue,
        savedNormalized,
        validation,
        isDuplicate,
        isDirty,
        needsReview,
      };
    });
  }, [properties, draftReraMap, duplicateReraIds, validationEpoch]);

  const metrics = useMemo(() => {
    const total = evaluatedRows.length;
    const valid = evaluatedRows.filter(
      (r) => r.validation.status === 'valid' && !r.isDuplicate
    ).length;
    const missing = evaluatedRows.filter(
      (r) => r.validation.status === 'missing'
    ).length;
    const review = evaluatedRows.filter((r) => r.needsReview).length;
    const externallyMatched = Object.values(externalStates).filter(
      (s) => s.result?.externalStatus === 'matched'
    ).length;
    return { total, valid, missing, review, externallyMatched };
  }, [evaluatedRows, externalStates]);

  const filteredRows = useMemo(() => {
    const q = searchQuery.trim();
    return evaluatedRows.filter((row) => {
      if (filterBucket === 'valid') {
        if (!(row.validation.status === 'valid' && !row.isDuplicate)) return false;
      } else if (filterBucket === 'review') {
        if (!row.needsReview) return false;
      } else if (filterBucket === 'missing') {
        if (row.validation.status !== 'missing') return false;
      }

      if (!q) return true;
      return fuzzyMatchesQuery(
        q,
        `${row.prop.title} ${row.prop.developer} ${row.prop.locality || ''} ${row.prop.city} ${row.currentValue} ${row.validation.authorityShort}`
      );
    });
  }, [evaluatedRows, filterBucket, searchQuery]);

  const handleValidateAdhocFormat = () => {
    const res = validateReraNumber(adhocReraId, adhocCity);
    setAdhocFormatResult(res);
  };

  const handleVerifyAdhocOnline = async () => {
    const formatted = validateReraNumber(adhocReraId, adhocCity);
    setAdhocFormatResult(formatted);
    if (!formatted.normalizedId) {
      setAdhocExternal({
        loading: false,
        error: 'Enter a RERA registration number before running an online check.',
      });
      return;
    }

    setAdhocExternal({ loading: true });
    try {
      const result = await requestExternalReraVerification({
        reraId: formatted.normalizedId,
        title: adhocTitle,
        city: adhocCity,
        authorityHint: formatted.authorityShort,
      });
      setAdhocExternal({ loading: false, result });
    } catch (err) {
      setAdhocExternal({
        loading: false,
        error: err instanceof Error ? err.message : 'External lookup failed.',
      });
    }
  };

  const handleSaveRowReraId = async (property: PropertyRecord, rawValue: string) => {
    setSavingRowId(property.id);
    setSaveFeedback(null);
    try {
      await updatePropertyReraId(property.id, rawValue);
      setDraftReraMap((prev) => {
        const next = { ...prev };
        delete next[property.id];
        return next;
      });
      setSaveFeedback({
        type: 'success',
        text: rawValue.trim()
          ? `Saved RERA ID "${rawValue.trim()}" for ${property.title}.`
          : `Cleared RERA ID for ${property.title}.`,
      });
    } catch (err) {
      setSaveFeedback({
        type: 'error',
        text:
          err instanceof Error
            ? err.message
            : `Failed to save RERA ID for ${property.title}.`,
      });
    } finally {
      setSavingRowId(null);
    }
  };

  const handleVerifyRowOnline = async (
    prop: PropertyRecord,
    reraValue: string,
    authorityHint: string
  ) => {
    const clean = reraValue.trim();
    if (!clean) {
      setExternalStates((prev) => ({
        ...prev,
        [prop.id]: {
          loading: false,
          error: 'Enter or save a RERA ID first.',
        },
      }));
      return;
    }

    setExternalStates((prev) => ({
      ...prev,
      [prop.id]: { loading: true },
    }));

    try {
      const result = await requestExternalReraVerification({
        reraId: clean,
        title: prop.title,
        developer: prop.developer,
        city: prop.city,
        authorityHint,
      });
      setExternalStates((prev) => ({
        ...prev,
        [prop.id]: { loading: false, result },
      }));
      setExpandedRows((prev) => ({ ...prev, [prop.id]: true }));
    } catch (err) {
      setExternalStates((prev) => ({
        ...prev,
        [prop.id]: {
          loading: false,
          error: err instanceof Error ? err.message : 'External verification failed.',
        },
      }));
    }
  };

  const handleVerifySelectedBatch = async () => {
    const targets = evaluatedRows.filter(
      (r) => selectedIds.includes(r.prop.id) && r.currentValue.trim().length > 0
    );
    if (targets.length === 0) return;

    setBatchRunning(true);
    try {
      for (const row of targets) {
        await handleVerifyRowOnline(
          row.prop,
          row.currentValue,
          row.validation.authorityShort
        );
      }
    } finally {
      setBatchRunning(false);
    }
  };

  const toggleSelectRow = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const toggleSelectAllVisible = () => {
    const visibleWithIds = filteredRows
      .filter((r) => r.currentValue.trim().length > 0)
      .map((r) => r.prop.id);
    const allSelected =
      visibleWithIds.length > 0 &&
      visibleWithIds.every((id) => selectedIds.includes(id));

    if (allSelected) {
      setSelectedIds((prev) => prev.filter((id) => !visibleWithIds.includes(id)));
    } else {
      setSelectedIds((prev) => Array.from(new Set([...prev, ...visibleWithIds])));
    }
  };

  const adhocPortal = getSuggestedPortalForCity(adhocCity);

  return (
    <div className="space-y-6">
      {/* 1. Compliance Audit KPI Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="flex items-center justify-between text-xs text-slate-500 mb-1.5">
            <span>Uploaded Developments</span>
            <Building2 className="w-4 h-4 text-slate-400" />
          </div>
          <div className="font-mono-nums text-2xl font-bold text-slate-950">
            {metrics.total}
          </div>
          <p className="text-[11px] text-slate-500 mt-1">
            {metrics.externallyMatched} confirmed online this session
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="flex items-center justify-between text-xs text-slate-500 mb-1.5">
            <span>Valid RERA Format</span>
            <ShieldCheck className="w-4 h-4 text-teal-700" />
          </div>
          <div className="font-mono-nums text-2xl font-bold text-teal-800">
            {metrics.valid}
          </div>
          <p className="text-[11px] text-slate-500 mt-1">
            Matches official KRERA / TGRERA / MahaRERA / state syntax
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="flex items-center justify-between text-xs text-slate-500 mb-1.5">
            <span>Needs Review / Warning</span>
            <AlertTriangle className="w-4 h-4 text-amber-600" />
          </div>
          <div className="font-mono-nums text-2xl font-bold text-amber-800">
            {metrics.review}
          </div>
          <p className="text-[11px] text-slate-500 mt-1">
            {duplicateReraIds.size} duplicate IDs · state mismatch or unrecognized syntax
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="flex items-center justify-between text-xs text-slate-500 mb-1.5">
            <span>Missing RERA ID</span>
            <ShieldAlert className="w-4 h-4 text-slate-500" />
          </div>
          <div className="font-mono-nums text-2xl font-bold text-slate-950">
            {metrics.missing}
          </div>
          <p className="text-[11px] text-slate-500 mt-1">
            Properties without a declared registration code
          </p>
        </div>
      </div>

      {/* 2. Ad-Hoc RERA Registration Validator Workbench */}
      <div className="bg-white border border-slate-200 rounded-xl p-6">
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3 mb-5">
          <div>
            <h2 className="font-display text-base font-bold text-slate-950">
              RERA Registration Lookup & Format Validator
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Validate state authority registration syntax locally or run a live external web & portal verification against public RERA records.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 self-start">
            <button
              type="button"
              onClick={() =>
                setScannerModalState({
                  open: true,
                  initialReraId: adhocReraId.trim() || undefined,
                  initialCityHint: adhocCity.trim() || undefined,
                })
              }
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-teal-800 bg-teal-50 border border-teal-200 rounded-lg hover:bg-teal-100 transition-colors"
            >
              <QrCode className="w-3.5 h-3.5" />
              Scan RERA QR &amp; Docs
            </button>
            <a
              href={adhocFormatResult?.portalUrl || adhocPortal.portalUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors"
            >
              <ExternalLink className="w-3.5 h-3.5 text-slate-500" />
              Open {adhocFormatResult?.authorityShort || adhocPortal.authorityShort} Portal
            </a>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
          <div className="md:col-span-5">
            <label className="block text-xs font-medium text-slate-700 mb-1">
              RERA Registration Number
            </label>
            <input
              type="text"
              value={adhocReraId}
              onChange={(e) => setAdhocReraId(e.target.value)}
              placeholder="e.g. PRM/KA/RERA/1251/446/PR/240118/006542 or P02400001234"
              className="w-full h-9 px-3 text-xs font-mono-nums border border-slate-200 rounded-lg focus:outline-none focus:border-teal-700"
            />
          </div>
          <div className="md:col-span-3">
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Project Name (Optional)
            </label>
            <input
              type="text"
              value={adhocTitle}
              onChange={(e) => setAdhocTitle(e.target.value)}
              placeholder="e.g. Prestige Lakeside Habitat"
              className="w-full h-9 px-3 text-xs border border-slate-200 rounded-lg focus:outline-none focus:border-teal-700"
            />
          </div>
          <div className="md:col-span-2">
            <label className="block text-xs font-medium text-slate-700 mb-1">
              City
            </label>
            <input
              type="text"
              value={adhocCity}
              onChange={(e) => setAdhocCity(e.target.value)}
              placeholder="Hyderabad / Bengaluru"
              className="w-full h-9 px-3 text-xs border border-slate-200 rounded-lg focus:outline-none focus:border-teal-700"
            />
          </div>
          <div className="md:col-span-2 flex items-center gap-2">
            <button
              type="button"
              onClick={handleValidateAdhocFormat}
              className="flex-1 h-9 px-3 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap"
            >
              Check Format
            </button>
            <button
              type="button"
              disabled={adhocExternal?.loading}
              onClick={() => void handleVerifyAdhocOnline()}
              className="flex-1 h-9 px-3 inline-flex items-center justify-center gap-1.5 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap"
            >
              {adhocExternal?.loading ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Globe className="w-3.5 h-3.5" />
              )}
              Verify Online
            </button>
          </div>
        </div>

        {(adhocFormatResult || adhocExternal) && (
          <div className="mt-5 grid grid-cols-1 lg:grid-cols-2 gap-4 pt-5 border-t border-slate-100">
            {adhocFormatResult && (
              <div className="p-4 rounded-lg bg-slate-50 border border-slate-200 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                    Structural Syntax Analysis
                  </span>
                  <span className="text-[11px] font-mono-nums text-slate-600">
                    {adhocFormatResult.authorityShort} · {adhocFormatResult.stateName}
                  </span>
                </div>
                <FormatStatusDisplay
                  validation={adhocFormatResult}
                  isDuplicate={Boolean(
                    adhocFormatResult.normalizedId &&
                      duplicateReraIds.has(adhocFormatResult.normalizedId)
                  )}
                />
                {adhocFormatResult.segments.length > 0 && (
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 pt-2 border-t border-slate-200/80">
                    {adhocFormatResult.segments.map((seg) => (
                      <div key={`${seg.label}-${seg.value}`}>
                        <div className="text-[10px] text-slate-500">{seg.label}</div>
                        <div className="text-xs font-mono-nums font-medium text-slate-900">
                          {seg.value}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {adhocExternal && (
              <div className="p-4 rounded-lg bg-slate-50 border border-slate-200 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                    Live External Registry Check
                  </span>
                  {adhocExternal.result?.checkedAtIso && (
                    <span className="text-[11px] font-mono-nums text-slate-500">
                      {new Date(adhocExternal.result.checkedAtIso).toLocaleTimeString()}
                    </span>
                  )}
                </div>

                {adhocExternal.loading && (
                  <div className="flex items-center gap-2 text-xs text-slate-600 py-2">
                    <Loader2 className="w-4 h-4 animate-spin text-teal-700" />
                    Searching state RERA portals and regulatory filings...
                  </div>
                )}

                {adhocExternal.error && (
                  <div className="text-xs text-red-700 flex items-start gap-2">
                    <ShieldAlert className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                    <span>{adhocExternal.error}</span>
                  </div>
                )}

                {adhocExternal.result && (
                  <div className="space-y-2">
                    <ExternalStatusDisplay
                      state={adhocExternal}
                      expanded={true}
                      onToggleExpand={() => {}}
                    />
                    <p className="text-xs text-slate-700 leading-relaxed">
                      {adhocExternal.result.summary}
                    </p>
                    {(adhocExternal.result.matchedPromoter ||
                      adhocExternal.result.matchedAuthority) && (
                      <div className="text-[11px] text-slate-600 space-y-0.5">
                        {adhocExternal.result.matchedPromoter && (
                          <div>Promoter: {adhocExternal.result.matchedPromoter}</div>
                        )}
                        {adhocExternal.result.matchedAuthority && (
                          <div>Authority: {adhocExternal.result.matchedAuthority}</div>
                        )}
                      </div>
                    )}
                    {adhocExternal.result.sources.length > 0 && (
                      <div className="pt-2 border-t border-slate-200/80 flex flex-wrap gap-3">
                        {adhocExternal.result.sources.map((src) => (
                          <a
                            key={src.uri}
                            href={src.uri}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-[11px] font-medium text-teal-800 hover:underline"
                          >
                            <ExternalLink className="w-3 h-3" />
                            {src.title}
                          </a>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {/* 3. Uploaded Projects RERA Audit Matrix */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div>
            <h2 className="font-display text-base font-bold text-slate-950">
              Uploaded Projects RERA Verification Matrix
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Edit, validate, and verify RERA registration numbers across all uploaded and draft developments.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setValidationEpoch((e) => e + 1)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Re-run Format Check
            </button>
            <button
              type="button"
              disabled={batchRunning || selectedIds.length === 0}
              onClick={() => void handleVerifySelectedBatch()}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-50 rounded-lg transition-colors"
            >
              {batchRunning ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Globe className="w-3.5 h-3.5" />
              )}
              Verify Selected Online ({selectedIds.length})
            </button>
          </div>
        </div>

        {/* Filter & Search Toolbar */}
        <div className="px-6 py-3 bg-slate-50 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-200/70 rounded-lg self-start">
            {(
              [
                ['all', `All (${metrics.total})`],
                ['valid', `Valid Format (${metrics.valid})`],
                ['review', `Needs Review (${metrics.review})`],
                ['missing', `Missing (${metrics.missing})`],
              ] as [FilterBucket, string][]
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setFilterBucket(key)}
                className={`px-3 py-1 text-xs font-medium rounded-md transition-colors ${
                  filterBucket === key
                    ? 'bg-white text-slate-950 shadow-sm'
                    : 'text-slate-600 hover:text-slate-950'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="relative w-full sm:w-72">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              spellCheck={false}
              autoCorrect="off"
              autoCapitalize="off"
              autoComplete="off"
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search project, city, or RERA ID..."
              className="w-full h-8 pl-8 pr-3 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-teal-700"
            />
          </div>
        </div>

        {saveFeedback && (
          <div
            className={`px-6 py-2.5 text-xs font-medium flex items-center justify-between border-b ${
              saveFeedback.type === 'success'
                ? 'bg-teal-50 border-teal-200 text-teal-900'
                : 'bg-red-50 border-red-200 text-red-800'
            }`}
          >
            <span>{saveFeedback.text}</span>
            <button
              type="button"
              onClick={() => setSaveFeedback(null)}
              className="hover:underline"
            >
              Dismiss
            </button>
          </div>
        )}

        {filteredRows.length === 0 ? (
          <div className="p-12 text-center text-xs text-slate-500">
            No uploaded projects match the active filter.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-500 border-b border-slate-200">
                <tr>
                  <th className="py-3 pl-6 pr-2 w-10">
                    <input
                      type="checkbox"
                      aria-label="Select all visible projects with RERA numbers"
                      onChange={toggleSelectAllVisible}
                      checked={
                        filteredRows.some((r) => r.currentValue.trim().length > 0) &&
                        filteredRows
                          .filter((r) => r.currentValue.trim().length > 0)
                          .every((r) => selectedIds.includes(r.prop.id))
                      }
                      className="rounded border-slate-300 text-teal-700 focus:ring-teal-700"
                    />
                  </th>
                  <th className="py-3 px-4 font-medium">Project & Location</th>
                  <th className="py-3 px-4 font-medium">RERA Registration ID</th>
                  <th className="py-3 px-4 font-medium">Format & Authority Check</th>
                  <th className="py-3 px-4 font-medium">External Verification</th>
                  <th className="py-3 pr-6 pl-4 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredRows.map((row) => {
                  const extState = externalStates[row.prop.id];
                  const isExpanded = Boolean(expandedRows[row.prop.id]);
                  const hasRera = row.currentValue.trim().length > 0;

                  return (
                    <React.Fragment key={row.prop.id}>
                      <tr className="hover:bg-slate-50/70 align-top">
                        <td className="py-3.5 pl-6 pr-2">
                          <input
                            type="checkbox"
                            aria-label={`Select ${row.prop.title}`}
                            disabled={!hasRera}
                            checked={selectedIds.includes(row.prop.id)}
                            onChange={() => toggleSelectRow(row.prop.id)}
                            className="rounded border-slate-300 text-teal-700 focus:ring-teal-700 disabled:opacity-40"
                          />
                        </td>
                        <td className="py-3.5 px-4">
                          <div className="font-semibold text-slate-950">
                            {row.prop.title}
                          </div>
                          <div className="text-[11px] text-slate-500 mt-0.5">
                            {row.prop.developer} · {row.prop.locality}, {row.prop.city}
                          </div>
                          <div className="text-[11px] text-slate-400 mt-0.5">
                            {row.prop.propertyType} · {row.prop.publishStatus}
                          </div>
                        </td>
                        <td className="py-3.5 px-4 min-w-[260px]">
                          <div className="flex items-center gap-1.5">
                            <input
                              type="text"
                              aria-label={`RERA ID for ${row.prop.title}`}
                              value={row.currentValue}
                              onChange={(e) =>
                                setDraftReraMap((prev) => ({
                                  ...prev,
                                  [row.prop.id]: e.target.value,
                                }))
                              }
                              placeholder="Enter RERA ID..."
                              className="w-full h-8 px-2.5 text-xs font-mono-nums border border-slate-200 rounded-md bg-white focus:outline-none focus:border-teal-700"
                            />
                            {row.isDirty && (
                              <button
                                type="button"
                                disabled={savingRowId === row.prop.id}
                                onClick={() =>
                                  void handleSaveRowReraId(
                                    row.prop,
                                    row.currentValue
                                  )
                                }
                                className="inline-flex items-center gap-1 h-8 px-2.5 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-60 rounded-md shrink-0"
                              >
                                {savingRowId === row.prop.id ? (
                                  <Loader2 className="w-3 h-3 animate-spin" />
                                ) : (
                                  <Save className="w-3 h-3" />
                                )}
                                Save
                              </button>
                            )}
                          </div>
                        </td>
                        <td className="py-3.5 px-4">
                          <FormatStatusDisplay
                            validation={row.validation}
                            isDuplicate={row.isDuplicate}
                          />
                        </td>
                        <td className="py-3.5 px-4">
                          <ExternalStatusDisplay
                            state={extState}
                            expanded={isExpanded}
                            onToggleExpand={() =>
                              setExpandedRows((prev) => ({
                                ...prev,
                                [row.prop.id]: !prev[row.prop.id],
                              }))
                            }
                          />
                        </td>
                        <td className="py-3.5 pr-6 pl-4 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              disabled={!hasRera || extState?.loading}
                              onClick={() =>
                                void handleVerifyRowOnline(
                                  row.prop,
                                  row.currentValue,
                                  row.validation.authorityShort
                                )
                              }
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-teal-800 bg-teal-50 border border-teal-200 rounded-md hover:bg-teal-100 disabled:opacity-40 transition-colors"
                            >
                              {extState?.loading ? (
                                <Loader2 className="w-3 h-3 animate-spin" />
                              ) : (
                                <Globe className="w-3 h-3" />
                              )}
                              Verify Online
                            </button>
                            <button
                              type="button"
                              disabled={!hasRera}
                              onClick={() =>
                                setScannerModalState({
                                  open: true,
                                  initialReraId: row.currentValue.trim(),
                                  initialCityHint: row.prop.city,
                                })
                              }
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-100 disabled:opacity-40 transition-colors"
                            >
                              <FileSearch className="w-3 h-3 text-teal-700" />
                              Docs
                            </button>
                            <a
                              href={row.validation.portalUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 border border-slate-200 rounded-md hover:bg-slate-100 transition-colors"
                            >
                              <ExternalLink className="w-3 h-3" />
                              {row.validation.authorityShort}
                            </a>
                          </div>
                        </td>
                      </tr>

                      {isExpanded && extState?.result && (
                        <tr className="bg-slate-50/80">
                          <td colSpan={6} className="px-6 py-3.5 border-t border-slate-100">
                            <div className="grid grid-cols-1 md:grid-cols-12 gap-4 text-xs">
                              <div className="md:col-span-7 space-y-1">
                                <div className="font-semibold text-slate-900">
                                  External Verification Findings
                                </div>
                                <p className="text-slate-700 leading-relaxed">
                                  {extState.result.summary}
                                </p>
                              </div>
                              <div className="md:col-span-5 space-y-1 text-[11px] text-slate-600">
                                {extState.result.matchedProjectName && (
                                  <div>
                                    <span className="font-medium text-slate-800">
                                      Matched Project:
                                    </span>{' '}
                                    {extState.result.matchedProjectName}
                                  </div>
                                )}
                                {extState.result.matchedPromoter && (
                                  <div>
                                    <span className="font-medium text-slate-800">
                                      Matched Promoter:
                                    </span>{' '}
                                    {extState.result.matchedPromoter}
                                  </div>
                                )}
                                {extState.result.matchedAuthority && (
                                  <div>
                                    <span className="font-medium text-slate-800">
                                      Authority:
                                    </span>{' '}
                                    {extState.result.matchedAuthority}
                                  </div>
                                )}
                                {extState.result.registrationValidity && (
                                  <div>
                                    <span className="font-medium text-slate-800">
                                      Validity / Status:
                                    </span>{' '}
                                    {extState.result.registrationValidity}
                                  </div>
                                )}
                                {extState.result.sources.length > 0 && (
                                  <div className="pt-1 flex flex-wrap gap-3">
                                    {extState.result.sources.map((src) => (
                                      <a
                                        key={src.uri}
                                        href={src.uri}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="inline-flex items-center gap-1 font-medium text-teal-800 hover:underline"
                                      >
                                        <ExternalLink className="w-3 h-3" />
                                        {src.title}
                                      </a>
                                    ))}
                                  </div>
                                )}
                              </div>
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {scannerModalState?.open && (
        <ReraQrScannerModal
          properties={properties}
          initialReraId={scannerModalState.initialReraId}
          initialCityHint={scannerModalState.initialCityHint}
          onOpenPropertyPage={() => setScannerModalState(null)}
          onClose={() => setScannerModalState(null)}
        />
      )}
    </div>
  );
};
