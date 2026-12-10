import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Code2,
  Copy,
  Database,
  ExternalLink,
  FileSpreadsheet,
  Lock,
  Play,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import {
  PropertyRecord,
  UNIT_SELLER_CATEGORIES,
  UnitSellerCategory,
} from '../types/property';

interface AdminCrmFeedPanelProps {
  properties: PropertyRecord[];
}

interface FeedStatusPayload {
  tokenRequired: boolean;
  baseUrl: string;
}

type FeedResource = 'projects' | 'units';
type FeedFormat = 'json' | 'csv' | 'xml';

export const AdminCrmFeedPanel: React.FC<AdminCrmFeedPanelProps> = ({
  properties,
}) => {
  const [statusInfo, setStatusInfo] = useState<FeedStatusPayload | null>(null);
  const [resource, setResource] = useState<FeedResource>('projects');
  const [format, setFormat] = useState<FeedFormat>('json');
  const [includeUnits, setIncludeUnits] = useState<boolean>(true);
  const [unitScope, setUnitScope] = useState<'all' | 'persisted'>('all');
  const [selectedCity, setSelectedCity] = useState<string>('all');
  const [selectedProjectId, setSelectedProjectId] = useState<string>('all');
  const [selectedSellerType, setSelectedSellerType] = useState<
    'all' | UnitSellerCategory
  >('all');
  const [tokenPreviewInput, setTokenPreviewInput] = useState<string>('');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const [testing, setTesting] = useState<boolean>(false);
  const [testError, setTestError] = useState<string | null>(null);
  const [testResult, setTestResult] = useState<{
    status: number;
    sizeKb: string;
    summary: string;
    bodyPreview: string;
  } | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetch('/api/feed/status')
      .then((res) => (res.ok ? res.json() : null))
      .then((data: FeedStatusPayload | null) => {
        if (!cancelled && data) {
          setStatusInfo(data);
        }
      })
      .catch(() => {
        // Fallback to window.location.origin below
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const originBaseUrl = useMemo(() => {
    if (typeof window !== 'undefined' && window.location.origin) {
      return window.location.origin.replace(/\/+$/, '');
    }
    return (statusInfo?.baseUrl || '').replace(/\/+$/, '');
  }, [statusInfo]);

  const publishedProperties = useMemo(
    () => properties.filter((p) => p.publishStatus === 'published'),
    [properties]
  );

  const cityOptions = useMemo(
    () =>
      Array.from(
        new Set(publishedProperties.map((p) => p.city).filter(Boolean))
      ).sort(),
    [publishedProperties]
  );

  const effectiveFormat: FeedFormat =
    resource === 'units' && format === 'xml' ? 'json' : format;

  const builtFeedPath = useMemo(() => {
    const ext = effectiveFormat;
    const basePath =
      resource === 'projects' &&
      selectedProjectId !== 'all' &&
      effectiveFormat === 'json'
        ? `/api/feed/projects/${encodeURIComponent(selectedProjectId)}`
        : `/api/feed/${resource}.${ext}`;

    const params = new URLSearchParams();
    if (resource === 'projects') {
      if (!includeUnits) {
        params.set('include', 'summary');
      } else if (unitScope === 'persisted') {
        params.set('unitScope', 'persisted');
      }
      if (selectedProjectId !== 'all' && effectiveFormat !== 'json') {
        params.set('projectId', selectedProjectId);
      }
    } else {
      if (unitScope === 'persisted') {
        params.set('unitScope', 'persisted');
      }
      if (selectedProjectId !== 'all') {
        params.set('projectId', selectedProjectId);
      }
    }

    if (selectedCity !== 'all') {
      params.set('city', selectedCity);
    }
    if (selectedSellerType !== 'all') {
      params.set('sellerType', selectedSellerType);
    }

    const qs = params.toString();
    return qs ? `${basePath}?${qs}` : basePath;
  }, [
    resource,
    effectiveFormat,
    selectedProjectId,
    includeUnits,
    unitScope,
    selectedCity,
    selectedSellerType,
  ]);

  const builtFeedUrl = `${originBaseUrl}${builtFeedPath}`;

  const quickEndpoints = useMemo(
    () => [
      {
        id: 'projects-full-json',
        label: 'All Projects Full Feed (JSON)',
        description:
          'Complete schema: project specs, phases/towers, configurations, cost sheet, payment plans, pros/cons, FAQs, image URLs, and unit inventory.',
        path: '/api/feed/projects.json',
      },
      {
        id: 'projects-summary-json',
        label: 'Projects Summary Feed (JSON)',
        description:
          'Lightweight project directory with pricing, towers, cost sheet & availability counts (omits per-unit array).',
        path: '/api/feed/projects.json?include=summary',
      },
      {
        id: 'projects-csv',
        label: 'Projects Master Sheet (CSV)',
        description:
          'Ready for Zoho / HubSpot / LeadSquared CSV import or Google Sheets =IMPORTDATA().',
        path: '/api/feed/projects.csv',
      },
      {
        id: 'units-json',
        label: 'Live Unit Inventory Feed (JSON)',
        description:
          'Every unit across published projects with Seller Type (Builder / Landlord / Investor / Resale), Owner Name, Phase, and Payment Plans.',
        path: '/api/feed/units.json',
      },
      {
        id: 'units-csv',
        label: 'Live Unit Inventory Sheet (CSV)',
        description:
          'Flat spreadsheet feed of unit availability, owners, pricing, and plans.',
        path: '/api/feed/units.csv',
      },
      {
        id: 'projects-xml',
        label: 'Property Portal Feed (XML)',
        description:
          'Structured XML feed for real-estate portals and legacy XML CRM connectors.',
        path: '/api/feed/projects.xml',
      },
    ],
    []
  );

  const handleCopy = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      window.setTimeout(() => {
        setCopiedKey((prev) => (prev === key ? null : prev));
      }, 2200);
    } catch {
      // Clipboard blocked in restricted context
    }
  };

  const handleTestLiveFeed = async () => {
    setTesting(true);
    setTestError(null);
    try {
      const headers: Record<string, string> = {};
      if (tokenPreviewInput.trim()) {
        headers.Authorization = `Bearer ${tokenPreviewInput.trim()}`;
      }
      const res = await fetch(builtFeedPath, { headers });
      const rawText = await res.text();
      const sizeKb = (new TextEncoder().encode(rawText).length / 1024).toFixed(1);

      if (!res.ok) {
        setTestError(`HTTP ${res.status}: ${rawText.slice(0, 260)}`);
        setTestResult(null);
        return;
      }

      let summary = `HTTP ${res.status} · ${sizeKb} KB`;
      let bodyPreview = rawText;

      if (effectiveFormat === 'json') {
        try {
          const parsed = JSON.parse(rawText) as {
            totalProjects?: number;
            totalUnits?: number;
            project?: { title?: string };
          };
          if (typeof parsed.totalProjects === 'number') {
            summary = `${parsed.totalProjects} published project(s) · ${sizeKb} KB`;
          } else if (typeof parsed.totalUnits === 'number') {
            summary = `${parsed.totalUnits} inventory unit(s) · ${sizeKb} KB`;
          } else if (parsed.project?.title) {
            summary = `Project: ${parsed.project.title} · ${sizeKb} KB`;
          }
          bodyPreview = JSON.stringify(parsed, null, 2);
        } catch {
          // Keep raw
        }
      }

      const maxPreviewChars = 4200;
      if (bodyPreview.length > maxPreviewChars) {
        bodyPreview = `${bodyPreview.slice(0, maxPreviewChars)}\n... (truncated preview, total ${sizeKb} KB)`;
      }

      setTestResult({
        status: res.status,
        sizeKb,
        summary,
        bodyPreview,
      });
    } catch (err) {
      setTestError(
        err instanceof Error ? err.message : 'Failed to reach CRM feed endpoint.'
      );
      setTestResult(null);
    } finally {
      setTesting(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Database className="w-4 h-4 text-teal-700" />
            <h2 className="font-display text-base font-semibold text-slate-950">
              CRM Live Feed URLs &amp; Integration Hub
            </h2>
          </div>
          <p className="text-xs text-slate-600 max-w-2xl">
            Expose all{' '}
            <span className="font-mono-nums font-semibold text-slate-900">
              {publishedProperties.length}
            </span>{' '}
            published projects—including tower phases, RERA IDs, configurations, itemized cost sheet templates, payment plans, pros &amp; cons, FAQs, and Landlord / Investor / Resale unit inventory—into your external CRM in real time.
          </p>
        </div>

        <div className="px-3.5 py-2.5 rounded-lg border border-slate-200 bg-slate-50 text-xs shrink-0 space-y-0.5">
          <div className="flex items-center gap-1.5 font-semibold text-slate-900">
            {statusInfo?.tokenRequired ? (
              <>
                <Lock className="w-3.5 h-3.5 text-teal-700" />
                <span>Token Protection Active</span>
              </>
            ) : (
              <>
                <ShieldCheck className="w-3.5 h-3.5 text-teal-700" />
                <span>Published Catalog Feed Active</span>
              </>
            )}
          </div>
          <p className="text-[11px] text-slate-500">
            {statusInfo?.tokenRequired
              ? 'Requires CRM_FEED_TOKEN via Bearer header, X-API-Key, or ?token='
              : 'Exposes published catalog data only (zero buyer PII or drafts). Optional: set CRM_FEED_TOKEN in Secrets to lock access.'}
          </p>
        </div>
      </div>

      {/* Ready-to-Use CRM Endpoints */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200">
          <h3 className="font-display text-sm font-semibold text-slate-950">
            Ready-to-Use Feed Endpoints
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Copy any URL below into your CRM connector, webhook scheduler, or spreadsheet.
          </p>
        </div>
        <div className="divide-y divide-slate-100">
          {quickEndpoints.map((ep) => {
            const fullUrl = `${originBaseUrl}${ep.path}`;
            const isCopied = copiedKey === ep.id;
            return (
              <div
                key={ep.id}
                className="px-6 py-4 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3 hover:bg-slate-50/70"
              >
                <div className="min-w-0 space-y-1">
                  <p className="text-xs font-semibold text-slate-950">{ep.label}</p>
                  <p className="text-[11px] text-slate-500">{ep.description}</p>
                  <code className="block font-mono text-[11px] text-teal-800 bg-teal-50/70 border border-teal-200/80 rounded px-2.5 py-1 truncate">
                    {fullUrl}
                  </code>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => void handleCopy(ep.id, fullUrl)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-800 bg-white border border-slate-200 hover:bg-slate-100 rounded-lg transition-colors whitespace-nowrap shrink-0"
                  >
                    {isCopied ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-teal-700" />
                        Copied
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5 text-slate-500" />
                        Copy URL
                      </>
                    )}
                  </button>
                  <a
                    href={ep.path}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-teal-800 bg-teal-50 border border-teal-200 hover:bg-teal-100 rounded-lg transition-colors whitespace-nowrap shrink-0"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    Open
                  </a>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Custom Feed URL Builder & Live Tester */}
      <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <div>
            <h3 className="font-display text-sm font-semibold text-slate-950">
              Custom Feed URL Builder &amp; Live Tester
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Filter the feed by city, project, seller type, or format and inspect the live payload.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void handleTestLiveFeed()}
            disabled={testing}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap shrink-0 self-start sm:self-auto"
          >
            {testing ? (
              <>
                <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                Fetching Live Feed...
              </>
            ) : (
              <>
                <Play className="w-3.5 h-3.5" />
                Test Live Feed
              </>
            )}
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
          <div>
            <label className="block text-[11px] font-medium text-slate-500 mb-1">
              Feed Resource
            </label>
            <select
              value={resource}
              onChange={(e) => setResource(e.target.value as FeedResource)}
              className="w-full h-9 px-2.5 bg-white border border-slate-200 rounded-lg text-slate-900"
            >
              <option value="projects">Projects Master + Details</option>
              <option value="units">Flat / Unit Inventory List</option>
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-medium text-slate-500 mb-1">
              Output Format
            </label>
            <select
              value={effectiveFormat}
              onChange={(e) => setFormat(e.target.value as FeedFormat)}
              className="w-full h-9 px-2.5 bg-white border border-slate-200 rounded-lg text-slate-900"
            >
              <option value="json">JSON (.json)</option>
              <option value="csv">CSV Spreadsheet (.csv)</option>
              {resource === 'projects' && <option value="xml">XML (.xml)</option>}
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-medium text-slate-500 mb-1">
              Specific Project
            </label>
            <select
              value={selectedProjectId}
              onChange={(e) => setSelectedProjectId(e.target.value)}
              className="w-full h-9 px-2.5 bg-white border border-slate-200 rounded-lg text-slate-900"
            >
              <option value="all">All Published Projects ({publishedProperties.length})</option>
              {publishedProperties.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.title} ({p.city})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-medium text-slate-500 mb-1">
              City Filter
            </label>
            <select
              value={selectedCity}
              onChange={(e) => setSelectedCity(e.target.value)}
              className="w-full h-9 px-2.5 bg-white border border-slate-200 rounded-lg text-slate-900"
            >
              <option value="all">All Cities</option>
              {cityOptions.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-medium text-slate-500 mb-1">
              Seller Category Filter
            </label>
            <select
              value={selectedSellerType}
              onChange={(e) =>
                setSelectedSellerType(e.target.value as 'all' | UnitSellerCategory)
              }
              className="w-full h-9 px-2.5 bg-white border border-slate-200 rounded-lg text-slate-900"
            >
              <option value="all">All Seller Types</option>
              {UNIT_SELLER_CATEGORIES.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-medium text-slate-500 mb-1">
              Unit Payload Scope
            </label>
            <div className="flex items-center gap-2 h-9">
              {resource === 'projects' && (
                <label className="inline-flex items-center gap-1.5 text-xs text-slate-700 cursor-pointer whitespace-nowrap">
                  <input
                    type="checkbox"
                    checked={includeUnits}
                    onChange={(e) => setIncludeUnits(e.target.checked)}
                    className="rounded border-slate-300 text-teal-700"
                  />
                  Include Units
                </label>
              )}
              <select
                value={unitScope}
                disabled={resource === 'projects' && !includeUnits}
                onChange={(e) =>
                  setUnitScope(e.target.value as 'all' | 'persisted')
                }
                className="flex-1 h-9 px-2.5 bg-white border border-slate-200 rounded-lg text-slate-900 disabled:opacity-50"
              >
                <option value="all">All Units (Matrix + Tagged)</option>
                <option value="persisted">Only Custom / Tagged Units</option>
              </select>
            </div>
          </div>
        </div>

        {statusInfo?.tokenRequired && (
          <div className="max-w-md">
            <label className="block text-[11px] font-medium text-slate-500 mb-1">
              CRM_FEED_TOKEN (for live test request only)
            </label>
            <input
              type="password"
              value={tokenPreviewInput}
              onChange={(e) => setTokenPreviewInput(e.target.value)}
              placeholder="Enter CRM_FEED_TOKEN to test protected feed"
              className="w-full h-9 px-3 text-xs border border-slate-200 rounded-lg bg-white text-slate-900"
            />
          </div>
        )}

        <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5">
          <code className="font-mono text-xs text-slate-900 break-all">
            {builtFeedUrl}
          </code>
          <button
            type="button"
            onClick={() => void handleCopy('custom-built', builtFeedUrl)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap shrink-0 self-start sm:self-auto"
          >
            {copiedKey === 'custom-built' ? (
              <>
                <Check className="w-3.5 h-3.5" />
                Copied URL
              </>
            ) : (
              <>
                <Copy className="w-3.5 h-3.5" />
                Copy Custom URL
              </>
            )}
          </button>
        </div>

        {testError && (
          <div className="p-3.5 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">
            {testError}
          </div>
        )}

        {testResult && (
          <div className="border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-4 py-2.5 bg-slate-950 text-white flex items-center justify-between gap-2 text-xs">
              <span className="font-semibold">Live Response Preview</span>
              <span className="font-mono-nums text-teal-300">{testResult.summary}</span>
            </div>
            <pre className="p-4 bg-slate-900 text-slate-100 font-mono text-[11px] leading-relaxed overflow-x-auto max-h-80">
              {testResult.bodyPreview}
            </pre>
          </div>
        )}
      </div>

      {/* Quick CRM Usage Snippets */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-2.5">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-950">
            <Code2 className="w-4 h-4 text-teal-700" />
            <span>REST API / Webhook Sync (Incremental Polling)</span>
          </div>
          <p className="text-[11px] text-slate-500">
            Poll periodically with <code className="font-mono">updatedSince</code> to sync only modified projects into your CRM database:
          </p>
          <pre className="p-3 rounded-lg bg-slate-900 text-slate-100 font-mono text-[11px] overflow-x-auto">
{`curl -s "${originBaseUrl}/api/feed/projects.json?updatedSince=2026-01-01T00:00:00Z"${
  statusInfo?.tokenRequired ? ` \\\n  -H "Authorization: Bearer YOUR_CRM_FEED_TOKEN"` : ''
}`}
          </pre>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-2.5">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-950">
            <FileSpreadsheet className="w-4 h-4 text-teal-700" />
            <span>Google Sheets / Excel Live Feed Import</span>
          </div>
          <p className="text-[11px] text-slate-500">
            Paste this formula in cell A1 of a Google Sheet to stream live projects and prices automatically:
          </p>
          <pre className="p-3 rounded-lg bg-slate-900 text-slate-100 font-mono text-[11px] overflow-x-auto">
{`=IMPORTDATA("${originBaseUrl}/api/feed/projects.csv")`}
          </pre>
        </div>
      </div>
    </div>
  );
};
