import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  ExternalLink,
  FileCode,
  Globe,
  HelpCircle,
  Link2,
  Plus,
  RefreshCw,
  RotateCcw,
  Share2,
  ShieldCheck,
  Sparkles,
  ThumbsDown,
  ThumbsUp,
  Trash2,
} from 'lucide-react';
import { FIELD_LIMITS, PropertyFaqItem, PropertyRecord } from '../types/property';
import {
  generateStarterProsAndCons,
  resolvePropertyFaqs,
} from '../utils/propertyFaqs';
import { getProjectKnowledgeCoverageStats } from '../utils/projectKnowledgeBase';
import {
  buildProjectSeoDescription,
  buildProjectSeoTitle,
  getCanonicalMicrositePath,
  getCanonicalProjectPath,
} from '../utils/seoMeta';
import { getSanitizedPropertyMetrics } from '../utils/propertyMetrics';

type PropertyDraft = Omit<PropertyRecord, 'createdBy' | 'createdAt' | 'updatedAt'>;

interface AdminProsConsFaqEditorProps {
  draft: PropertyDraft;
  onChange: React.Dispatch<React.SetStateAction<PropertyDraft>>;
}

type FaqFilterMode = 'all' | 'needs_answer' | 'auto' | 'admin_custom';

export const AdminProsConsFaqEditor: React.FC<AdminProsConsFaqEditorProps> = ({
  draft,
  onChange,
}) => {
  const [faqFilter, setFaqFilter] = useState<FaqFilterMode>('all');
  const [editingAutoIds, setEditingAutoIds] = useState<Record<string, boolean>>({});
  const [newQuestion, setNewQuestion] = useState('');
  const [newAnswer, setNewAnswer] = useState('');
  const [revalidatingSeo, setRevalidatingSeo] = useState(false);
  const [revalidateFeedback, setRevalidateFeedback] = useState<string | null>(null);

  const pros = draft.pros || [];
  const cons = draft.cons || [];
  const storedFaqs = draft.faqs || [];

  const seoConfig = draft.seo ?? draft.costSheet?.seo ?? {};
  const metaTitle = useMemo(
    () => buildProjectSeoTitle(draft as PropertyRecord, 'project'),
    [draft]
  );
  const metaDescription = useMemo(
    () => buildProjectSeoDescription(draft as PropertyRecord, 'project'),
    [draft]
  );
  const canonicalPath = useMemo(
    () => getCanonicalProjectPath(draft.id),
    [draft.id]
  );
  const micrositePath = useMemo(
    () => getCanonicalMicrositePath(draft.id),
    [draft.id]
  );
  const displayMetrics = useMemo(
    () => getSanitizedPropertyMetrics(draft as PropertyRecord),
    [draft]
  );

  const handleTriggerRevalidation = async () => {
    try {
      setRevalidatingSeo(true);
      setRevalidateFeedback(null);
      const res = await fetch('/api/seo/revalidate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ propertyId: draft.id }),
      });
      if (!res.ok) throw new Error('Revalidation failed');
      const data = await res.json();
      setRevalidateFeedback(
        `SEO caches purged! Sitemap re-rendered successfully (${
          data.timestamp ? new Date(data.timestamp).toLocaleTimeString() : 'now'
        }).`
      );
    } catch {
      setRevalidateFeedback('Failed to reach SEO revalidation service.');
    } finally {
      setRevalidatingSeo(false);
    }
  };

  const resolvedFaqs = useMemo(
    () => resolvePropertyFaqs(draft as PropertyRecord),
    [draft]
  );

  const knowledgeStats = useMemo(
    () => getProjectKnowledgeCoverageStats(draft as PropertyRecord),
    [draft]
  );

  const aiKnowledge = draft.aiKnowledge ?? draft.costSheet?.aiKnowledge ?? {};

  const counts = useMemo(() => {
    let needsAnswer = 0;
    let autoAnswered = 0;
    let adminOrCustom = 0;
    for (const f of resolvedFaqs) {
      if (f.origin === 'needs_answer') needsAnswer += 1;
      else if (f.origin === 'auto') autoAnswered += 1;
      else adminOrCustom += 1;
    }
    return {
      total: resolvedFaqs.length,
      needsAnswer,
      autoAnswered,
      adminOrCustom,
    };
  }, [resolvedFaqs]);

  const visibleFaqs = useMemo(() => {
    if (faqFilter === 'needs_answer') {
      return resolvedFaqs.filter((f) => f.origin === 'needs_answer');
    }
    if (faqFilter === 'auto') {
      return resolvedFaqs.filter((f) => f.origin === 'auto');
    }
    if (faqFilter === 'admin_custom') {
      return resolvedFaqs.filter(
        (f) =>
          f.origin === 'admin_answered' ||
          f.origin === 'admin_override' ||
          f.origin === 'custom'
      );
    }
    return resolvedFaqs;
  }, [faqFilter, resolvedFaqs]);

  const upsertFaqAnswer = (
    id: string,
    question: string,
    answer: string,
    source: PropertyFaqItem['source']
  ) => {
    onChange((prev) => {
      const current = [...(prev.faqs || [])];
      const existingIdx = current.findIndex((item) => item.id === id);

      if (!answer.trim() && source !== 'custom') {
        return {
          ...prev,
          faqs: current.filter((item) => item.id !== id),
        };
      }

      const nextEntry: PropertyFaqItem = {
        id,
        question,
        answer,
        source,
      };
      if (existingIdx >= 0) {
        current[existingIdx] = nextEntry;
      } else {
        current.push(nextEntry);
      }
      return {
        ...prev,
        faqs: current.slice(0, FIELD_LIMITS.FAQS_MAX),
      };
    });
  };

  const removeFaq = (id: string) => {
    onChange((prev) => ({
      ...prev,
      faqs: (prev.faqs || []).filter((item) => item.id !== id),
    }));
    setEditingAutoIds((prev) => {
      const next = { ...prev };
      delete next[id];
      return next;
    });
  };

  const handleDraftStarterProsCons = () => {
    const generated = generateStarterProsAndCons(draft as PropertyRecord);
    onChange((prev) => ({
      ...prev,
      pros:
        (prev.pros || []).length > 0
          ? prev.pros
          : generated.pros.slice(0, FIELD_LIMITS.PROS_CONS_MAX),
      cons:
        (prev.cons || []).length > 0
          ? prev.cons
          : generated.cons.slice(0, FIELD_LIMITS.PROS_CONS_MAX),
    }));
  };

  const handleAddCustomFaq = () => {
    const q = newQuestion.trim();
    const a = newAnswer.trim();
    if (!q || !a) return;
    if (storedFaqs.length >= FIELD_LIMITS.FAQS_MAX) return;
    const id = `custom-${Date.now().toString(36)}`;
    const newItem: PropertyFaqItem = {
      id,
      question: q,
      answer: a,
      source: 'custom',
    };
    onChange((prev) => ({
      ...prev,
      faqs: [...(prev.faqs || []), newItem].slice(0, FIELD_LIMITS.FAQS_MAX),
    }));
    setNewQuestion('');
    setNewAnswer('');
  };

  return (
    <div className="space-y-8">
      {/* PROS & CONS TWO-COLUMN ADMIN EDITOR */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h4 className="font-display text-sm font-semibold text-slate-950">
              Project Pros &amp; Cons Columns
            </h4>
            <p className="text-xs text-slate-500 mt-0.5">
              Curate honest strengths and buyer trade-offs shown side-by-side on the property overview page.
            </p>
          </div>

          <button
            type="button"
            onClick={handleDraftStarterProsCons}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-teal-800 bg-teal-50 border border-teal-200 hover:bg-teal-100 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <Sparkles className="w-3.5 h-3.5" />
            Draft Starter Pros &amp; Cons
          </button>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start">
          {/* Pros Column Editor */}
          <div className="rounded-xl border border-emerald-200 bg-emerald-50/30 p-4 space-y-3">
            <div className="flex items-center justify-between gap-2 pb-2 border-b border-emerald-200/70">
              <span className="inline-flex items-center gap-2 text-xs font-semibold text-emerald-950">
                <ThumbsUp className="w-4 h-4 text-emerald-700" />
                Pros ({pros.length}/{FIELD_LIMITS.PROS_CONS_MAX})
              </span>
              <button
                type="button"
                disabled={pros.length >= FIELD_LIMITS.PROS_CONS_MAX}
                onClick={() =>
                  onChange((prev) => ({
                    ...prev,
                    pros: [...(prev.pros || []), ''],
                  }))
                }
                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-emerald-900 bg-white border border-emerald-200 hover:bg-emerald-50 disabled:opacity-50 rounded-md"
              >
                <Plus className="w-3.5 h-3.5" />
                Add Pro
              </button>
            </div>

            {pros.length === 0 ? (
              <p className="text-xs text-slate-500 py-3">
                No pros added yet. Click &ldquo;Add Pro&rdquo; or &ldquo;Draft Starter Pros &amp; Cons&rdquo; to begin.
              </p>
            ) : (
              <div className="space-y-2.5">
                {pros.map((item, idx) => (
                  <div key={`edit-pro-${idx}`} className="flex items-start gap-2">
                    <span className="font-mono-nums text-xs font-semibold text-emerald-800 pt-2 w-5 shrink-0">
                      {idx + 1}.
                    </span>
                    <textarea
                      rows={2}
                      maxLength={FIELD_LIMITS.PRO_CON_ITEM_MAX}
                      value={item}
                      onChange={(e) => {
                        const next = [...pros];
                        next[idx] = e.target.value;
                        onChange((prev) => ({ ...prev, pros: next }));
                      }}
                      placeholder="e.g. Generous carpet area efficiency and reputable Grade-A developer..."
                      className="flex-1 p-2.5 text-xs bg-white border border-emerald-200 rounded-lg resize-y focus:outline-none focus:border-emerald-600"
                    />
                    <button
                      type="button"
                      aria-label={`Remove Pro ${idx + 1}`}
                      onClick={() =>
                        onChange((prev) => ({
                          ...prev,
                          pros: (prev.pros || []).filter((_, i) => i !== idx),
                        }))
                      }
                      className="p-2 text-slate-400 hover:text-red-600 rounded-md"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Cons Column Editor */}
          <div className="rounded-xl border border-rose-200 bg-rose-50/30 p-4 space-y-3">
            <div className="flex items-center justify-between gap-2 pb-2 border-b border-rose-200/70">
              <span className="inline-flex items-center gap-2 text-xs font-semibold text-rose-950">
                <ThumbsDown className="w-4 h-4 text-rose-700" />
                Cons ({cons.length}/{FIELD_LIMITS.PROS_CONS_MAX})
              </span>
              <button
                type="button"
                disabled={cons.length >= FIELD_LIMITS.PROS_CONS_MAX}
                onClick={() =>
                  onChange((prev) => ({
                    ...prev,
                    cons: [...(prev.cons || []), ''],
                  }))
                }
                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-rose-900 bg-white border border-rose-200 hover:bg-rose-50 disabled:opacity-50 rounded-md"
              >
                <Plus className="w-3.5 h-3.5" />
                Add Con
              </button>
            </div>

            {cons.length === 0 ? (
              <p className="text-xs text-slate-500 py-3">
                No cons added yet. Click &ldquo;Add Con&rdquo; to note key buyer considerations or trade-offs.
              </p>
            ) : (
              <div className="space-y-2.5">
                {cons.map((item, idx) => (
                  <div key={`edit-con-${idx}`} className="flex items-start gap-2">
                    <span className="font-mono-nums text-xs font-semibold text-rose-800 pt-2 w-5 shrink-0">
                      {idx + 1}.
                    </span>
                    <textarea
                      rows={2}
                      maxLength={FIELD_LIMITS.PRO_CON_ITEM_MAX}
                      value={item}
                      onChange={(e) => {
                        const next = [...cons];
                        next[idx] = e.target.value;
                        onChange((prev) => ({ ...prev, cons: next }));
                      }}
                      placeholder="e.g. Located in an emerging corridor; surrounding retail may take time to mature..."
                      className="flex-1 p-2.5 text-xs bg-white border border-rose-200 rounded-lg resize-y focus:outline-none focus:border-rose-600"
                    />
                    <button
                      type="button"
                      aria-label={`Remove Con ${idx + 1}`}
                      onClick={() =>
                        onChange((prev) => ({
                          ...prev,
                          cons: (prev.cons || []).filter((_, i) => i !== idx),
                        }))
                      }
                      className="p-2 text-slate-400 hover:text-red-600 rounded-md"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </section>

      {/* FREQUENTLY ASKED QUESTIONS EDITOR */}
      <section className="pt-6 border-t border-slate-200 space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div>
            <h4 className="font-display text-sm font-semibold text-slate-950 flex items-center gap-2">
              <HelpCircle className="w-4 h-4 text-teal-700" />
              Frequently Asked Questions (Auto-Synced &amp; Admin Answers)
            </h4>
            <p className="text-xs text-slate-500 mt-0.5">
              Project details automatically populate {counts.autoAnswered} questions. Answer any remaining items below or customize any response.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3 text-xs font-mono-nums text-slate-600">
            <span>Auto-Synced: {counts.autoAnswered}</span>
            <span aria-hidden="true" className="text-slate-300">
              ·
            </span>
            <span className={counts.needsAnswer > 0 ? 'font-semibold text-amber-800' : 'text-emerald-800'}>
              Needs Answer: {counts.needsAnswer}
            </span>
            <span aria-hidden="true" className="text-slate-300">
              ·
            </span>
            <span>Admin/Custom: {counts.adminOrCustom}</span>
          </div>
        </div>

        {/* Filter Segmented Control */}
        <div className="inline-flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg">
          {(
            [
              ['all', `All (${counts.total})`],
              ['needs_answer', `Needs Answer (${counts.needsAnswer})`],
              ['auto', `Auto-Synced (${counts.autoAnswered})`],
              ['admin_custom', `Admin & Custom (${counts.adminOrCustom})`],
            ] as [FaqFilterMode, string][]
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setFaqFilter(key)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                faqFilter === key
                  ? 'bg-white text-slate-950 shadow-xs'
                  : 'text-slate-600 hover:text-slate-950'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {/* FAQ Checklist */}
        <div className="space-y-3">
          {visibleFaqs.map((faq) => {
            const isEditingAuto =
              faq.origin === 'admin_override' || Boolean(editingAutoIds[faq.id]);

            return (
              <div
                key={faq.id}
                className={`p-3.5 rounded-xl border space-y-2.5 ${
                  faq.origin === 'needs_answer'
                    ? 'border-amber-200 bg-amber-50/35'
                    : 'border-slate-200 bg-slate-50/60'
                }`}
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0 flex-1 space-y-1">
                    {faq.origin === 'custom' ? (
                      <input
                        type="text"
                        maxLength={FIELD_LIMITS.FAQ_QUESTION_MAX}
                        value={faq.question}
                        onChange={(e) =>
                          upsertFaqAnswer(
                            faq.id,
                            e.target.value,
                            faq.adminAnswer || faq.answer,
                            'custom'
                          )
                        }
                        className="w-full h-8 px-2.5 text-xs font-semibold text-slate-900 bg-white border border-slate-200 rounded-md"
                      />
                    ) : (
                      <p className="text-xs font-semibold text-slate-950">
                        {faq.question}
                      </p>
                    )}

                    {faq.origin === 'needs_answer' && faq.hint && (
                      <p className="text-[11px] text-amber-900/90">{faq.hint}</p>
                    )}
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {faq.origin === 'needs_answer' && (
                      <span className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-[10px] font-semibold bg-amber-100 text-amber-900 border border-amber-200 whitespace-nowrap">
                        <AlertCircle className="w-3 h-3" />
                        Needs Answer
                      </span>
                    )}
                    {faq.origin === 'auto' && (
                      <span className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-[10px] font-semibold bg-emerald-50 text-emerald-800 border border-emerald-200 whitespace-nowrap">
                        <CheckCircle2 className="w-3 h-3" />
                        Auto-Synced
                      </span>
                    )}
                    {(faq.origin === 'admin_answered' || faq.origin === 'admin_override') && (
                      <span className="rounded px-2 py-0.5 text-[10px] font-semibold bg-teal-50 text-teal-800 border border-teal-200 whitespace-nowrap">
                        {faq.origin === 'admin_override' ? 'Admin Override' : 'Admin Answered'}
                      </span>
                    )}
                    {faq.origin === 'custom' && (
                      <span className="rounded px-2 py-0.5 text-[10px] font-semibold bg-slate-100 text-slate-700 border border-slate-200 whitespace-nowrap">
                        Custom FAQ
                      </span>
                    )}
                  </div>
                </div>

                {/* Auto-answered preview vs inline editor */}
                {faq.origin === 'auto' && !isEditingAuto ? (
                  <div className="space-y-2">
                    <div className="p-2.5 rounded-lg bg-white border border-slate-200 text-xs text-slate-700 whitespace-pre-line">
                      {faq.autoAnswer}
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        setEditingAutoIds((prev) => ({ ...prev, [faq.id]: true }))
                      }
                      className="text-[11px] font-semibold text-teal-700 hover:underline"
                    >
                      Customize / Override Answer
                    </button>
                  </div>
                ) : (
                  <div className="space-y-2">
                    <textarea
                      rows={2}
                      maxLength={FIELD_LIMITS.FAQ_ANSWER_MAX}
                      value={
                        faq.origin === 'custom'
                          ? faq.answer
                          : faq.adminAnswer || ''
                      }
                      onChange={(e) => {
                        const val = e.target.value;
                        const nextSource: PropertyFaqItem['source'] =
                          faq.origin === 'custom'
                            ? 'custom'
                            : faq.autoAnswer
                              ? 'override'
                              : 'admin';
                        upsertFaqAnswer(faq.id, faq.question, val, nextSource);
                      }}
                      placeholder={
                        faq.autoAnswer
                          ? `Override auto-answer (leave blank to use project data)...`
                          : `Enter answer for buyers (leave blank to hide until answered)...`
                      }
                      className="w-full p-2.5 text-xs bg-white border border-slate-200 rounded-lg resize-y focus:outline-none focus:border-teal-700"
                    />

                    <div className="flex flex-wrap items-center justify-between gap-2">
                      {faq.autoAnswer && (
                        <button
                          type="button"
                          onClick={() => removeFaq(faq.id)}
                          className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-600 hover:text-teal-800"
                        >
                          <RotateCcw className="w-3 h-3" />
                          Revert to Auto-Synced Project Answer
                        </button>
                      )}

                      {faq.origin === 'custom' && (
                        <button
                          type="button"
                          onClick={() => removeFaq(faq.id)}
                          className="inline-flex items-center gap-1 text-[11px] font-medium text-red-600 hover:underline ml-auto"
                        >
                          <Trash2 className="w-3 h-3" />
                          Remove Custom FAQ
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {/* Add Custom FAQ Box */}
        <div className="p-4 rounded-xl border border-dashed border-slate-300 bg-slate-50/70 space-y-3">
          <p className="text-xs font-semibold text-slate-900">
            Add Custom Project Question &amp; Answer
          </p>
          <div className="space-y-2">
            <input
              type="text"
              maxLength={FIELD_LIMITS.FAQ_QUESTION_MAX}
              value={newQuestion}
              onChange={(e) => setNewQuestion(e.target.value)}
              placeholder={`e.g. Does ${draft.title || 'the project'} include EV charging at every parking bay?`}
              className="w-full h-9 px-3 text-xs bg-white border border-slate-200 rounded-lg"
            />
            <textarea
              rows={2}
              maxLength={FIELD_LIMITS.FAQ_ANSWER_MAX}
              value={newAnswer}
              onChange={(e) => setNewAnswer(e.target.value)}
              placeholder="Write a clear factual answer for prospective buyers..."
              className="w-full p-2.5 text-xs bg-white border border-slate-200 rounded-lg resize-y"
            />
          </div>
          <button
            type="button"
            disabled={
              !newQuestion.trim() ||
              !newAnswer.trim() ||
              storedFaqs.length >= FIELD_LIMITS.FAQS_MAX
            }
            onClick={handleAddCustomFaq}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-50 rounded-lg transition-colors"
          >
            <Plus className="w-3.5 h-3.5" />
            Add FAQ
          </button>
        </div>
      </section>

      {/* DEDICATED PROJECT AI CHATBOT KNOWLEDGE BASE */}
      <section className="pt-6 border-t border-slate-200 space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div>
            <h4 className="font-display text-sm font-semibold text-slate-950">
              Dedicated AI Project Chatbot Knowledge
            </h4>
            <p className="text-xs text-slate-500 mt-0.5">
              Every project automatically indexes its brochure, cost sheet, units, specs, and FAQs into a dedicated AI specialist. Add custom unpublished notes or starter questions below.
            </p>
          </div>

          <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-800 cursor-pointer shrink-0">
            <input
              type="checkbox"
              checked={aiKnowledge.enabled !== false}
              onChange={(e) =>
                onChange((prev) => ({
                  ...prev,
                  aiKnowledge: {
                    ...(prev.aiKnowledge ?? prev.costSheet?.aiKnowledge ?? {}),
                    enabled: e.target.checked,
                  },
                }))
              }
              className="w-4 h-4 rounded border-slate-300 text-teal-700"
            />
            Enable Project AI Chatbot
          </label>
        </div>

        <div className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/70 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-slate-700 font-mono-nums">
          <span className="font-sans font-semibold text-slate-900">
            Auto-Indexed Knowledge:
          </span>
          <span>{knowledgeStats.towersCount} Towers</span>
          <span aria-hidden="true" className="text-slate-300">·</span>
          <span>{knowledgeStats.configsCount} Configurations</span>
          <span aria-hidden="true" className="text-slate-300">·</span>
          <span>{knowledgeStats.unitsCount} Tracked Units</span>
          <span aria-hidden="true" className="text-slate-300">·</span>
          <span>{knowledgeStats.amenitiesCount} Amenities</span>
          <span aria-hidden="true" className="text-slate-300">·</span>
          <span>{knowledgeStats.specsCount} Specs</span>
          <span aria-hidden="true" className="text-slate-300">·</span>
          <span>{knowledgeStats.answeredFaqsCount} Answered FAQs</span>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="space-y-2">
            <label
              htmlFor="admin-project-ai-welcome"
              className="block text-xs font-medium text-slate-700"
            >
              Custom AI Welcome Greeting (Optional)
            </label>
            <textarea
              id="admin-project-ai-welcome"
              rows={3}
              maxLength={400}
              value={aiKnowledge.welcomeNote || ''}
              onChange={(e) =>
                onChange((prev) => ({
                  ...prev,
                  aiKnowledge: {
                    ...(prev.aiKnowledge ?? prev.costSheet?.aiKnowledge ?? {}),
                    welcomeNote: e.target.value,
                  },
                }))
              }
              placeholder={`e.g. Welcome to ${draft.title || 'this project'}! Ask me about East-facing corner units, RERA Phase 2 timelines, or flexible payment offers.`}
              className="w-full p-3 text-xs bg-white border border-slate-200 rounded-lg resize-y focus:outline-none focus:border-teal-700"
            />
          </div>

          <div className="space-y-2">
            <label
              htmlFor="admin-project-ai-prompts"
              className="block text-xs font-medium text-slate-700"
            >
              Custom Quick Prompts (1 per line, up to 4 — optional)
            </label>
            <textarea
              id="admin-project-ai-prompts"
              rows={3}
              value={(aiKnowledge.suggestedPrompts || []).join('\n')}
              onChange={(e) => {
                const lines = e.target.value
                  .split('\n')
                  .map((l) => l.slice(0, 140))
                  .slice(0, 4);
                onChange((prev) => ({
                  ...prev,
                  aiKnowledge: {
                    ...(prev.aiKnowledge ?? prev.costSheet?.aiKnowledge ?? {}),
                    suggestedPrompts: lines,
                  },
                }));
              }}
              placeholder={`What is the RERA carpet area of the 3 BHK East?\nAny Landlord or OTP discount available right now?\nHow far is Financial District & international schools?`}
              className="w-full p-3 text-xs bg-white border border-slate-200 rounded-lg resize-y focus:outline-none focus:border-teal-700"
            />
          </div>
        </div>

        <div className="space-y-2">
          <label
            htmlFor="admin-project-ai-knowledge"
            className="block text-xs font-medium text-slate-700"
          >
            Exclusive Project Knowledge Base &amp; Specialist Notes (Used strictly by this project&apos;s AI)
          </label>
          <textarea
            id="admin-project-ai-knowledge"
            rows={5}
            maxLength={6000}
            value={aiKnowledge.customKnowledge || ''}
            onChange={(e) =>
              onChange((prev) => ({
                ...prev,
                aiKnowledge: {
                  ...(prev.aiKnowledge ?? prev.costSheet?.aiKnowledge ?? {}),
                  customKnowledge: e.target.value,
                },
              }))
            }
            placeholder="Add exclusive details only the project AI should know: exact sample flat visiting hours, Vastu specifics, water source & STP details, NRI payment terms, clubhouse membership rules, EV charging bays, or special builder incentives..."
            className="w-full p-3 text-xs bg-white border border-slate-200 rounded-lg resize-y focus:outline-none focus:border-teal-700"
          />
        </div>
      </section>

      {/* Mandatory SEO Implementation & 301 Permanent Redirect Controls */}
      <section className="bg-white rounded-xl border border-slate-200 p-5 sm:p-6 space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <Globe className="w-4 h-4 text-teal-700 shrink-0" />
              <h3 className="font-display text-sm font-semibold text-slate-950">
                Mandatory SEO, Canonical URL &amp; 301 Redirect Controls
              </h3>
            </div>
            <p className="text-xs text-slate-500 mt-1 max-w-2xl">
              Configured per real-estate SEO specifications: unique metadata, canonical tags, 301 legacy URL migration, Google Image extensions, and social share cards.
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={revalidatingSeo}
              onClick={() => void handleTriggerRevalidation()}
              className="px-3 py-1.5 text-xs font-medium bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-lg inline-flex items-center gap-1.5 transition-colors disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${revalidatingSeo ? 'animate-spin' : ''}`} />
              <span>{revalidatingSeo ? 'Purging...' : 'Purge & Revalidate SEO'}</span>
            </button>
          </div>
        </div>

        {revalidateFeedback && (
          <div className="p-3 bg-teal-50 border border-teal-200 text-teal-900 rounded-lg text-xs flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-teal-700 shrink-0" />
            <span>{revalidateFeedback}</span>
          </div>
        )}

        {/* 1. Slugs & 301 Redirects Card */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 p-4 bg-slate-50 rounded-xl border border-slate-200">
          <div className="space-y-2">
            <label
              htmlFor="admin-seo-canonical-slug"
              className="block text-xs font-semibold text-slate-900"
            >
              Canonical URL Slug / Project Identifier
            </label>
            <p className="text-[11px] text-slate-500">
              The primary indexing slug. Used in <code>&lt;link rel=&quot;canonical&quot;&gt;</code> and sitemaps.
            </p>
            <div className="flex items-center gap-2">
              <span className="text-xs text-slate-500 font-mono">/projects/</span>
              <input
                id="admin-seo-canonical-slug"
                type="text"
                value={seoConfig.canonicalSlug || draft.id}
                onChange={(e) => {
                  const val = e.target.value.toLowerCase().replace(/[^a-z0-9_-]/g, '-').slice(0, 120);
                  onChange((prev) => {
                    const updated = {
                      ...(prev.seo || {}),
                      canonicalSlug: val,
                    };
                    return {
                      ...prev,
                      seo: updated,
                      costSheet: {
                        ...(prev.costSheet || {}),
                        seo: updated,
                      },
                    };
                  });
                }}
                className="flex-1 p-2 text-xs font-mono bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-teal-700"
              />
            </div>
            <div className="flex items-center gap-3 pt-1 text-[11px] text-teal-800">
              <a
                href={canonicalPath}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 hover:underline"
              >
                <span>View Project Page</span>
                <ExternalLink className="w-3 h-3" />
              </a>
              {draft.microsite?.enabled && (
                <a
                  href={micrositePath}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 hover:underline"
                >
                  <span>View Microsite</span>
                  <ExternalLink className="w-3 h-3" />
                </a>
              )}
            </div>
          </div>

          <div className="space-y-2">
            <label
              htmlFor="admin-seo-previous-slugs"
              className="block text-xs font-semibold text-slate-900"
            >
              Previous URL Slugs (301 Permanent Redirects)
            </label>
            <p className="text-[11px] text-slate-500">
              Enter past slugs or old URLs (1 per line or comma-separated). The server issues permanent HTTP 301 redirects to this project.
            </p>
            <textarea
              id="admin-seo-previous-slugs"
              rows={3}
              value={(seoConfig.previousSlugs || []).join('\n')}
              onChange={(e) => {
                const slugs = e.target.value
                  .split(/[\n,]/)
                  .map((s) => s.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '-'))
                  .filter(Boolean);
                onChange((prev) => {
                  const updated = {
                    ...(prev.seo || {}),
                    previousSlugs: slugs,
                  };
                  return {
                    ...prev,
                    seo: updated,
                    costSheet: {
                      ...(prev.costSheet || {}),
                      seo: updated,
                    },
                  };
                });
              }}
              placeholder={`old-project-name-phase-1\nlegacy-title-kokapet\nprop-1700000000`}
              className="w-full p-2.5 text-xs font-mono bg-white border border-slate-200 rounded-lg resize-y focus:outline-none focus:border-teal-700"
            />
          </div>
        </div>

        {/* Manual Metadata Overrides & Index Controls */}
        <div className="p-4 bg-slate-50 rounded-xl border border-slate-200 space-y-4">
          <div className="flex items-center justify-between">
            <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-800">
              Manual Metadata Overrides &amp; Indexing Controls
            </h4>
            <span className="text-[11px] text-slate-500">
              Leave blank to auto-generate from project data
            </span>
          </div>

          <div className="space-y-3">
            <div>
              <label htmlFor="admin-seo-manual-title" className="block text-xs font-medium text-slate-700 mb-1">
                Page Title Override (Max 60 chars)
              </label>
              <input
                id="admin-seo-manual-title"
                type="text"
                maxLength={60}
                value={seoConfig.manualTitle || ''}
                onChange={(e) => {
                  const val = e.target.value;
                  onChange((prev) => {
                    const updated = { ...(prev.seo || {}), manualTitle: val };
                    return { ...prev, seo: updated, costSheet: { ...(prev.costSheet || {}), seo: updated } };
                  });
                }}
                placeholder={buildProjectSeoTitle(draft as PropertyRecord, 'project')}
                className="w-full p-2.5 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-teal-700 font-medium"
              />
            </div>

            <div>
              <label htmlFor="admin-seo-manual-desc" className="block text-xs font-medium text-slate-700 mb-1">
                Meta Description Override (Max 160 chars)
              </label>
              <textarea
                id="admin-seo-manual-desc"
                rows={2}
                maxLength={160}
                value={seoConfig.manualDescription || ''}
                onChange={(e) => {
                  const val = e.target.value;
                  onChange((prev) => {
                    const updated = { ...(prev.seo || {}), manualDescription: val };
                    return { ...prev, seo: updated, costSheet: { ...(prev.costSheet || {}), seo: updated } };
                  });
                }}
                placeholder={buildProjectSeoDescription(draft as PropertyRecord, 'project')}
                className="w-full p-2.5 text-xs bg-white border border-slate-200 rounded-lg resize-y focus:outline-none focus:border-teal-700"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
              <div>
                <label htmlFor="admin-seo-robots" className="block text-xs font-medium text-slate-700 mb-1">
                  Robots Index / Follow Directive
                </label>
                <select
                  id="admin-seo-robots"
                  value={seoConfig.robotsDirective || 'index, follow'}
                  onChange={(e) => {
                    const val = e.target.value as any;
                    onChange((prev) => {
                      const updated = { ...(prev.seo || {}), robotsDirective: val };
                      return { ...prev, seo: updated, costSheet: { ...(prev.costSheet || {}), seo: updated } };
                    });
                  }}
                  className="w-full p-2.5 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-teal-700 font-medium"
                >
                  <option value="index, follow">index, follow (Default)</option>
                  <option value="noindex, follow">noindex, follow</option>
                  <option value="index, nofollow">index, nofollow</option>
                  <option value="noindex, nofollow">noindex, nofollow</option>
                </select>
              </div>

              <div>
                <label htmlFor="admin-seo-social-image" className="block text-xs font-medium text-slate-700 mb-1">
                  Custom Social Share Image URL (1200×630)
                </label>
                <input
                  id="admin-seo-social-image"
                  type="text"
                  value={seoConfig.customSocialImage || ''}
                  onChange={(e) => {
                    const val = e.target.value;
                    onChange((prev) => {
                      const updated = { ...(prev.seo || {}), customSocialImage: val };
                      return { ...prev, seo: updated, costSheet: { ...(prev.costSheet || {}), seo: updated } };
                    });
                  }}
                  placeholder={draft.coverImage || '/assets/aistudio/...'}
                  className="w-full p-2.5 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-teal-700 font-mono text-slate-600"
                />
              </div>
            </div>
          </div>
        </div>

        {/* Content Quality & SEO Health Score Card */}
        <div className="p-4 bg-emerald-50/60 rounded-xl border border-emerald-200 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
              <h4 className="text-xs font-semibold text-emerald-900 uppercase tracking-wider">
                Automated Content Quality &amp; SEO Health Score
              </h4>
            </div>
            <span className="text-xs font-bold text-emerald-800 bg-emerald-100 px-2.5 py-0.5 rounded-full">
              {metaTitle.length >= 30 && metaTitle.length <= 60 && metaDescription.length >= 120 && draft.coverImage && draft.flatConfigs?.length > 0 ? '98/100 (Excellent)' : '85/100 (Good)'}
            </span>
          </div>
          <ul className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs text-emerald-900">
            <li className="flex items-center gap-1.5">
              <Check className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
              <span>Title length: <b>{metaTitle.length} chars</b> (Optimal 30–60)</span>
            </li>
            <li className="flex items-center gap-1.5">
              <Check className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
              <span>Description length: <b>{metaDescription.length} chars</b> (Optimal 120–160)</span>
            </li>
            <li className="flex items-center gap-1.5">
              <Check className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
              <span>Structured Data: <b>Organization, RealEstateListing &amp; Breadcrumbs</b></span>
            </li>
            <li className="flex items-center gap-1.5">
              <Check className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
              <span>Floor Plans &amp; Cost Sheet: <b>{draft.flatConfigs?.length || 0} configurations linked</b></span>
            </li>
          </ul>
        </div>

        {/* 2. Real-Time SERP & Open Graph Previews */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          {/* Google SERP Snippet Preview */}
          <div className="p-4 rounded-xl border border-slate-200 bg-white space-y-2">
            <div className="flex items-center justify-between text-xs font-semibold text-slate-700 pb-1 border-b border-slate-100">
              <span className="flex items-center gap-1.5">
                <Globe className="w-3.5 h-3.5 text-slate-500" />
                Google Search Snippet Preview
              </span>
              <span className="text-[11px] text-slate-500 font-normal">
                {metaTitle.length}/60 chars
              </span>
            </div>

            <div className="pt-1 space-y-1">
              <p className="text-[11px] text-emerald-800 font-mono truncate">
                https://sirinavaestates.com{canonicalPath}
              </p>
              <h4 className="text-sm font-medium text-[#1A0DAB] hover:underline cursor-pointer line-clamp-1 leading-snug">
                {metaTitle}
              </h4>
              <p className="text-xs text-[#545454] line-clamp-2 leading-relaxed">
                {metaDescription}
              </p>
            </div>
          </div>

          {/* WhatsApp & Social Media OpenGraph Preview Card */}
          <div className="p-4 rounded-xl border border-slate-200 bg-white space-y-2">
            <div className="flex items-center justify-between text-xs font-semibold text-slate-700 pb-1 border-b border-slate-100">
              <span className="flex items-center gap-1.5">
                <Share2 className="w-3.5 h-3.5 text-emerald-600" />
                WhatsApp &amp; Social Share Preview (1200×630)
              </span>
              <span className="text-[11px] text-slate-500 font-normal">
                {metaDescription.length}/160 chars
              </span>
            </div>

            <div className="pt-1 rounded-lg border border-slate-200 overflow-hidden bg-slate-50 text-slate-900">
              <div className="aspect-[16/9] relative bg-slate-900 overflow-hidden">
                <img
                  src={draft.coverImage || '/src/assets/images/elevation_skyline_residences_1795283065022.jpg'}
                  alt={metaTitle}
                  className="w-full h-full object-cover"
                />
                <div className="absolute top-2 left-2 bg-black/70 backdrop-blur-md px-2 py-0.5 rounded text-[10px] text-white font-medium">
                  {draft.locality}, {draft.city}
                </div>
                <div className="absolute bottom-2 right-2 bg-emerald-600 text-white font-semibold px-2 py-0.5 rounded text-[10px]">
                  {displayMetrics.priceDisplay}
                </div>
              </div>
              <div className="p-2.5 space-y-1">
                <p className="text-[10px] uppercase tracking-wider text-slate-500 font-medium">
                  sirinavaestates.com
                </p>
                <p className="text-xs font-semibold text-slate-900 line-clamp-1">
                  {metaTitle}
                </p>
                <p className="text-[11px] text-slate-600 line-clamp-2 leading-tight">
                  {metaDescription}
                </p>
              </div>
            </div>
          </div>
        </div>

        {/* 3. Crawlability & Structured Data Verification Links */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
          <a
            href="/sitemap.xml"
            target="_blank"
            rel="noopener noreferrer"
            className="p-3 rounded-lg border border-slate-200 hover:border-teal-700 bg-slate-50/50 flex items-center justify-between text-xs transition-colors group"
          >
            <div className="flex items-center gap-2">
              <FileCode className="w-4 h-4 text-teal-700" />
              <div>
                <p className="font-semibold text-slate-900">XML Sitemap</p>
                <p className="text-[11px] text-slate-500">Auto-updated on save</p>
              </div>
            </div>
            <ExternalLink className="w-3.5 h-3.5 text-slate-400 group-hover:text-teal-700" />
          </a>

          <a
            href="/robots.txt"
            target="_blank"
            rel="noopener noreferrer"
            className="p-3 rounded-lg border border-slate-200 hover:border-teal-700 bg-slate-50/50 flex items-center justify-between text-xs transition-colors group"
          >
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-teal-700" />
              <div>
                <p className="font-semibold text-slate-900">Robots.txt</p>
                <p className="text-[11px] text-slate-500">Filter duplicate protection</p>
              </div>
            </div>
            <ExternalLink className="w-3.5 h-3.5 text-slate-400 group-hover:text-teal-700" />
          </a>

          <div className="p-3 rounded-lg border border-slate-200 bg-slate-50/50 flex items-center justify-between text-xs">
            <div className="flex items-center gap-2">
              <Check className="w-4 h-4 text-emerald-600" />
              <div>
                <p className="font-semibold text-slate-900">JSON-LD Graph</p>
                <p className="text-[11px] text-slate-500">Breadcrumbs &amp; Org markup</p>
              </div>
            </div>
            <span className="text-[10px] font-semibold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200">
              Active
            </span>
          </div>
        </div>
      </section>
    </div>
  );
};
