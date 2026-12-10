import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Building2,
  Calendar,
  Loader2,
  MessageCircle,
  MessageSquareText,
  RotateCcw,
  Send,
  X,
} from 'lucide-react';
import {
  ProjectMicrositeTheme,
  PropertyRecord,
  PropertyUnitItem,
} from '../types/property';
import {
  buildProjectKnowledgeDossier,
  buildProjectSuggestedQuestions,
  getProjectKnowledgeCoverageStats,
} from '../utils/projectKnowledgeBase';
import {
  buildProjectWhatsAppUrl,
  getSanitizedPropertyMetrics,
} from '../utils/propertyMetrics';

export type ProjectChatbotQuickTab =
  | 'floor_plans'
  | 'cost_sheet'
  | 'units'
  | 'rera_docs';

interface ProjectAiChatbotWidgetProps {
  property: PropertyRecord;
  persistedUnits?: Partial<PropertyUnitItem>[];
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  variant?: 'portal' | 'microsite';
  micrositeTheme?: ProjectMicrositeTheme;
  hasBottomTray?: boolean;
  onJumpToTab?: (tab: ProjectChatbotQuickTab) => void;
  onRequestTour?: () => void;
}

interface ChatTurn {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  citedSections?: string[];
  suggestedFollowUps?: string[];
  confidence?: 'verified' | 'partial' | 'not_specified';
}

const STORAGE_PREFIX = 'meridian_project_ai_chat_v1_';

function loadStoredChat(propertyId: string): ChatTurn[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.sessionStorage.getItem(`${STORAGE_PREFIX}${propertyId}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is ChatTurn =>
        Boolean(item) &&
        typeof item === 'object' &&
        (item.role === 'user' || item.role === 'assistant') &&
        typeof item.text === 'string' &&
        typeof item.id === 'string'
    );
  } catch {
    return [];
  }
}

function saveStoredChat(propertyId: string, turns: ChatTurn[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(
      `${STORAGE_PREFIX}${propertyId}`,
      JSON.stringify(turns.slice(-24))
    );
  } catch {
    // Ignore sessionStorage quota issues
  }
}

export const ProjectAiChatbotWidget: React.FC<ProjectAiChatbotWidgetProps> = ({
  property,
  persistedUnits = [],
  open,
  onOpenChange,
  variant = 'portal',
  micrositeTheme = 'obsidian_gold',
  hasBottomTray = false,
  onJumpToTab,
  onRequestTour,
}) => {
  const aiKnowledge = property.aiKnowledge ?? property.costSheet?.aiKnowledge;

  const [internalOpen, setInternalOpen] = useState(false);
  const isControlled = typeof open === 'boolean';
  const isOpen = isControlled ? open : internalOpen;

  const setOpen = (next: boolean) => {
    if (!isControlled) setInternalOpen(next);
    onOpenChange?.(next);
  };

  const [coverFailed, setCoverFailed] = useState(false);
  const [turns, setTurns] = useState<ChatTurn[]>(() => loadStoredChat(property.id));
  const [inputValue, setInputValue] = useState('');
  const [sending, setSending] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [lastFailedPrompt, setLastFailedPrompt] = useState<string | null>(null);

  const threadEndRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    setCoverFailed(false);
    setTurns(loadStoredChat(property.id));
    setInputValue('');
    setErrorMessage(null);
    setLastFailedPrompt(null);
  }, [property.id]);

  useEffect(() => {
    saveStoredChat(property.id, turns);
  }, [property.id, turns]);

  useEffect(() => {
    if (!isOpen) return;
    const scrollTimer = window.setTimeout(() => {
      threadEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }, 60);
    const focusTimer = window.setTimeout(() => {
      inputRef.current?.focus();
    }, 120);
    return () => {
      window.clearTimeout(scrollTimer);
      window.clearTimeout(focusTimer);
    };
  }, [isOpen, turns.length, sending]);

  const knowledgeStats = useMemo(
    () => getProjectKnowledgeCoverageStats(property, persistedUnits),
    [property, persistedUnits]
  );

  const knowledgeDossier = useMemo(
    () => buildProjectKnowledgeDossier(property, persistedUnits),
    [property, persistedUnits]
  );

  const starterQuestions = useMemo(
    () => buildProjectSuggestedQuestions(property, persistedUnits),
    [property, persistedUnits]
  );

  const metrics = useMemo(
    () => getSanitizedPropertyMetrics(property, persistedUnits),
    [property, persistedUnits]
  );

  const welcomeMessage = useMemo(() => {
    if (aiKnowledge?.welcomeNote?.trim()) {
      return aiKnowledge.welcomeNote.trim();
    }
    const configSummary =
      (property.bhkOptions || []).length > 0
        ? property.bhkOptions.slice(0, 3).join(', ')
        : property.propertyType;
    return `Ask anything about ${property.title} by ${property.developer} in ${property.locality}. I have the complete project dossier (${configSummary}, ${metrics.priceDisplay}, cost sheet, ${knowledgeStats.unitsCount} tracked units, amenities, and RERA details).`;
  }, [
    aiKnowledge?.welcomeNote,
    property.title,
    property.developer,
    property.locality,
    property.bhkOptions,
    property.propertyType,
    metrics.priceDisplay,
    knowledgeStats.unitsCount,
  ]);

  const knowledgeCoverageLine = useMemo(() => {
    const parts: string[] = ['Brochure', 'Cost Sheet'];
    if (knowledgeStats.unitsCount > 0) {
      parts.push(`${knowledgeStats.unitsCount} Units`);
    }
    if (property.reraId) {
      parts.push('RERA');
    }
    if (knowledgeStats.answeredFaqsCount > 0) {
      parts.push(`${knowledgeStats.answeredFaqsCount} FAQs`);
    }
    if (knowledgeStats.hasCustomNotes) {
      parts.push('Specialist Notes');
    }
    return parts.join(' · ');
  }, [knowledgeStats, property.reraId]);

  const lastUserQuestion = useMemo(() => {
    for (let i = turns.length - 1; i >= 0; i--) {
      if (turns[i].role === 'user') return turns[i].text;
    }
    return '';
  }, [turns]);

  const whatsappUrl = useMemo(() => {
    const baseUrl = buildProjectWhatsAppUrl(property);
    if (!lastUserQuestion) return baseUrl;
    const customMsg = `Hi, I was asking the AI specialist about *${property.title}*: "${lastUserQuestion}". Please share more details.`;
    return baseUrl.replace(/([?&])text=[^&]*/, `$1text=${encodeURIComponent(customMsg)}`);
  }, [property, lastUserQuestion]);

  const sendMessage = async (rawText: string) => {
    const trimmed = rawText.trim();
    if (!trimmed || sending) return;

    setErrorMessage(null);
    setLastFailedPrompt(null);

    const userTurn: ChatTurn = {
      id: `user-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      role: 'user',
      text: trimmed,
    };
    const nextHistory = [...turns, userTurn];
    setTurns(nextHistory);
    setInputValue('');
    setSending(true);

    try {
      const response = await fetch('/api/project-chatbot', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          projectId: property.id,
          projectTitle: property.title,
          knowledgeContext: knowledgeDossier,
          history: turns.slice(-10).map((t) => ({ role: t.role, text: t.text })),
          message: trimmed,
        }),
      });

      const payload = (await response.json().catch(() => ({}))) as {
        data?: {
          reply?: string;
          citedSections?: string[];
          suggestedFollowUps?: string[];
          confidence?: 'verified' | 'partial' | 'not_specified';
        };
        error?: string;
      };

      if (!response.ok || !payload.data?.reply) {
        throw new Error(
          payload.error || `Unable to reach the ${property.title} AI specialist right now.`
        );
      }

      const assistantTurn: ChatTurn = {
        id: `bot-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        role: 'assistant',
        text: payload.data.reply,
        citedSections: payload.data.citedSections || [],
        suggestedFollowUps: payload.data.suggestedFollowUps || [],
        confidence: payload.data.confidence || 'verified',
      };

      setTurns((prev) => [...prev, assistantTurn]);
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Network error while querying the project assistant.';
      setErrorMessage(msg);
      setLastFailedPrompt(trimmed);
    } finally {
      setSending(false);
    }
  };

  const handleReset = () => {
    setTurns([]);
    setErrorMessage(null);
    setLastFailedPrompt(null);
    setInputValue('');
  };

  const isDarkMicrosite =
    variant === 'microsite' && micrositeTheme === 'obsidian_gold';
  const launcherBg =
    variant === 'microsite' && micrositeTheme === 'obsidian_gold'
      ? 'bg-[#C9A461] text-[#0C0D10] hover:bg-[#D8B574] border-[#D8B574]'
      : variant === 'microsite' && micrositeTheme === 'travertine_forest'
        ? 'bg-[#0F3D32] text-[#F9F6F0] hover:bg-[#0B2D25] border-[#0F3D32]'
        : 'bg-[#0F2942] text-white hover:bg-[#163B5E] border-[#0F2942]';

  const headerBg =
    variant === 'microsite' && micrositeTheme === 'travertine_forest'
      ? 'bg-[#0F2922] text-[#F6F2EA]'
      : isDarkMicrosite
        ? 'bg-[#14161B] text-[#F5F2EB] border-b border-[#272622]'
        : 'bg-[#0F243C] text-white';

  const bottomOffset = hasBottomTray ? 'bottom-20' : 'bottom-6';

  const latestFollowUps = useMemo(() => {
    for (let i = turns.length - 1; i >= 0; i--) {
      const turn = turns[i];
      if (
        turn.role === 'assistant' &&
        Array.isArray(turn.suggestedFollowUps) &&
        turn.suggestedFollowUps.length > 0
      ) {
        return turn.suggestedFollowUps;
      }
    }
    return [];
  }, [turns]);

  if (aiKnowledge?.enabled === false) {
    return null;
  }

  return (
    <>
      {isOpen && (
        <section
          role="dialog"
          aria-label={`${property.title} Dedicated AI Project Assistant`}
          className={`fixed right-4 sm:right-6 ${bottomOffset} z-50 w-[calc(100vw-2rem)] sm:w-[420px] max-h-[min(680px,calc(100vh-5.5rem))] rounded-2xl border shadow-2xl flex flex-col overflow-hidden ${
            isDarkMicrosite
              ? 'bg-[#14161B] border-[#272622] text-[#F5F2EB]'
              : 'bg-white border-slate-200 text-slate-900'
          }`}
        >
          {/* Header */}
          <header className={`${headerBg} px-4 py-3.5 flex items-center justify-between gap-3 shrink-0`}>
            <div className="flex items-center gap-3 min-w-0">
              {!coverFailed && property.coverImage ? (
                <img
                  src={property.coverImage}
                  alt={property.title}
                  referrerPolicy="no-referrer"
                  onError={() => setCoverFailed(true)}
                  className="w-10 h-10 rounded-lg object-cover border border-white/20 shrink-0 bg-slate-800"
                />
              ) : (
                <div className="w-10 h-10 rounded-lg bg-white/10 border border-white/20 flex items-center justify-center shrink-0">
                  <Building2 className="w-4 h-4 text-white" />
                </div>
              )}

              <div className="min-w-0">
                <p className="text-sm font-semibold truncate">
                  {property.title} · Project AI
                </p>
                <p className="text-[11px] opacity-80 truncate">
                  {knowledgeCoverageLine}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              {turns.length > 0 && (
                <button
                  type="button"
                  onClick={handleReset}
                  title="Clear project conversation"
                  aria-label="Reset conversation"
                  className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 inline-flex items-center justify-center transition-colors"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                </button>
              )}
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Minimize project AI assistant"
                className="w-8 h-8 rounded-full bg-white/15 hover:bg-white/25 inline-flex items-center justify-center transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </header>

          {/* Optional Quick Navigation Strip inside Project Modal */}
          {(onJumpToTab || onRequestTour) && (
            <div
              className={`px-4 py-2 border-b flex items-center gap-2 overflow-x-auto shrink-0 text-[11px] font-medium ${
                isDarkMicrosite
                  ? 'bg-[#1A1D24] border-[#272622] text-[#A6A095]'
                  : 'bg-slate-50 border-slate-200 text-slate-600'
              }`}
            >
              {onJumpToTab && (
                <>
                  <button
                    type="button"
                    onClick={() => onJumpToTab('floor_plans')}
                    className="hover:text-teal-700 whitespace-nowrap shrink-0"
                  >
                    Floor Plans
                  </button>
                  <span aria-hidden="true" className="opacity-40">
                    ·
                  </span>
                  <button
                    type="button"
                    onClick={() => onJumpToTab('cost_sheet')}
                    className="hover:text-teal-700 whitespace-nowrap shrink-0"
                  >
                    Cost Sheet
                  </button>
                  <span aria-hidden="true" className="opacity-40">
                    ·
                  </span>
                  <button
                    type="button"
                    onClick={() => onJumpToTab('units')}
                    className="hover:text-teal-700 whitespace-nowrap shrink-0"
                  >
                    Live Units
                  </button>
                </>
              )}
              {onRequestTour && (
                <button
                  type="button"
                  onClick={() => {
                    onRequestTour();
                    setOpen(false);
                  }}
                  className={`ml-auto inline-flex items-center gap-1 font-semibold whitespace-nowrap shrink-0 ${
                    isDarkMicrosite ? 'text-[#D6B472] hover:underline' : 'text-teal-800 hover:underline'
                  }`}
                >
                  <Calendar className="w-3 h-3" />
                  Book Tour
                </button>
              )}
            </div>
          )}

          {/* Conversation Thread */}
          <div
            className={`flex-1 min-h-0 overflow-y-auto overscroll-contain px-4 py-4 space-y-3.5 ${
              isDarkMicrosite ? 'bg-[#0C0D10]' : 'bg-[#F8FAFC]'
            }`}
          >
            {/* Initial Dedicated Project Intro */}
            <div
              className={`rounded-2xl rounded-bl-md px-3.5 py-3 text-[13px] leading-relaxed border ${
                isDarkMicrosite
                  ? 'bg-[#14161B] border-[#272622] text-[#F5F2EB]'
                  : 'bg-white border-slate-200 text-slate-800 shadow-[0_1px_2px_rgba(15,23,42,0.04)]'
              }`}
            >
              <p>{welcomeMessage}</p>
              {turns.length === 0 && starterQuestions.length > 0 && (
                <div className="mt-3 pt-2.5 border-t border-slate-200/70 space-y-1.5">
                  <p
                    className={`text-[11px] font-medium ${
                      isDarkMicrosite ? 'text-[#A6A095]' : 'text-slate-500'
                    }`}
                  >
                    Ask about {property.title}
                  </p>
                  <div className="flex flex-col gap-1.5">
                    {starterQuestions.map((q) => (
                      <button
                        key={q}
                        type="button"
                        disabled={sending}
                        onClick={() => void sendMessage(q)}
                        className={`text-left px-3 py-2 rounded-lg border text-xs font-medium transition-colors ${
                          isDarkMicrosite
                            ? 'bg-[#1A1D24] border-[#2D2C26] text-[#F5F2EB] hover:border-[#C9A461]'
                            : 'bg-slate-50 border-slate-200 text-slate-800 hover:border-teal-700 hover:bg-teal-50/40'
                        }`}
                      >
                        {q}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {turns.map((turn) =>
              turn.role === 'user' ? (
                <div key={turn.id} className="flex justify-end">
                  <div
                    className={`rounded-2xl rounded-br-md px-3.5 py-2.5 text-[13px] leading-relaxed max-w-[85%] font-medium ${
                      isDarkMicrosite
                        ? 'bg-[#C9A461] text-[#0C0D10]'
                        : 'bg-[#0F2942] text-white'
                    }`}
                  >
                    {turn.text}
                  </div>
                </div>
              ) : (
                <div key={turn.id} className="space-y-1.5 max-w-[94%]">
                  <div
                    className={`rounded-2xl rounded-bl-md px-3.5 py-2.5 text-[13px] leading-relaxed border whitespace-pre-line ${
                      isDarkMicrosite
                        ? 'bg-[#14161B] border-[#272622] text-[#F5F2EB]'
                        : 'bg-white border-slate-200 text-slate-800 shadow-[0_1px_2px_rgba(15,23,42,0.04)]'
                    }`}
                  >
                    {turn.text}
                  </div>
                  {(turn.citedSections && turn.citedSections.length > 0) ||
                  turn.confidence === 'not_specified' ? (
                    <div
                      className={`px-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] ${
                        isDarkMicrosite ? 'text-[#A6A095]' : 'text-slate-500'
                      }`}
                    >
                      {turn.citedSections && turn.citedSections.length > 0 && (
                        <span>Sources: {turn.citedSections.join(' · ')}</span>
                      )}
                      {turn.confidence === 'not_specified' && (
                        <>
                          {turn.citedSections && turn.citedSections.length > 0 && (
                            <span aria-hidden="true">·</span>
                          )}
                          <a
                            href={whatsappUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="font-semibold text-teal-700 hover:underline"
                          >
                            Confirm with advisor on WhatsApp
                          </a>
                        </>
                      )}
                    </div>
                  ) : null}
                </div>
              )
            )}

            {sending && (
              <div
                className={`inline-flex items-center gap-2 rounded-2xl rounded-bl-md px-3.5 py-2.5 text-xs border ${
                  isDarkMicrosite
                    ? 'bg-[#14161B] border-[#272622] text-[#A6A095]'
                    : 'bg-white border-slate-200 text-slate-600'
                }`}
              >
                <Loader2 className="w-3.5 h-3.5 animate-spin text-teal-700 shrink-0" />
                <span>Checking {property.title} project knowledge...</span>
              </div>
            )}

            {errorMessage && (
              <div
                role="alert"
                className="rounded-xl border border-red-200 bg-red-50 px-3 py-2.5 text-xs text-red-900 space-y-2"
              >
                <div className="flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                  <span>{errorMessage}</span>
                </div>
                {lastFailedPrompt && (
                  <button
                    type="button"
                    onClick={() => void sendMessage(lastFailedPrompt)}
                    className="text-xs font-semibold text-red-800 underline hover:text-red-950"
                  >
                    Retry last question
                  </button>
                )}
              </div>
            )}

            <div ref={threadEndRef} />
          </div>

          {/* Dynamic Follow-Up Prompt Buttons */}
          {!sending && turns.length > 0 && latestFollowUps.length > 0 && (
            <div
              className={`px-3.5 py-2 border-t flex items-center gap-1.5 overflow-x-auto shrink-0 ${
                isDarkMicrosite
                  ? 'bg-[#14161B] border-[#272622]'
                  : 'bg-slate-50 border-slate-200'
              }`}
            >
              {latestFollowUps.map((followUp) => (
                <button
                  key={followUp}
                  type="button"
                  onClick={() => void sendMessage(followUp)}
                  className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-medium whitespace-nowrap shrink-0 transition-colors ${
                    isDarkMicrosite
                      ? 'bg-[#1A1D24] border-[#2D2C26] text-[#F5F2EB] hover:border-[#C9A461]'
                      : 'bg-white border-slate-200 text-slate-700 hover:border-teal-700 hover:text-teal-900'
                  }`}
                >
                  {followUp}
                </button>
              ))}
            </div>
          )}

          {/* Input Composer */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void sendMessage(inputValue);
            }}
            className={`p-3 border-t shrink-0 space-y-2 ${
              isDarkMicrosite
                ? 'bg-[#14161B] border-[#272622]'
                : 'bg-white border-slate-200'
            }`}
          >
            <div className="flex items-end gap-2">
              <textarea
                ref={inputRef}
                rows={1}
                value={inputValue}
                onChange={(e) => setInputValue(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    void sendMessage(inputValue);
                  }
                }}
                placeholder={`Ask anything about ${property.title}...`}
                aria-label={`Ask a question about ${property.title}`}
                className={`flex-1 min-h-[40px] max-h-24 px-3 py-2.5 rounded-xl border text-xs resize-none focus:outline-none ${
                  isDarkMicrosite
                    ? 'bg-[#0C0D10] border-[#31302B] text-[#F5F2EB] placeholder:text-[#787166] focus:border-[#C9A461]'
                    : 'bg-slate-50 border-slate-300 text-slate-900 placeholder:text-slate-400 focus:bg-white focus:border-teal-700'
                }`}
              />
              <button
                type="submit"
                disabled={sending || !inputValue.trim()}
                aria-label="Send message"
                className={`h-10 w-10 rounded-xl inline-flex items-center justify-center shrink-0 transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${
                  isDarkMicrosite
                    ? 'bg-[#C9A461] text-[#0C0D10] hover:bg-[#D8B574]'
                    : 'bg-teal-700 text-white hover:bg-teal-800'
                }`}
              >
                <Send className="w-4 h-4" />
              </button>
            </div>

            <div className="flex items-center justify-between gap-2 text-[11px] px-0.5">
              <span className={isDarkMicrosite ? 'text-[#A6A095]' : 'text-slate-500'}>
                Dedicated AI for {property.title}
              </span>
              <a
                href={whatsappUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 font-semibold text-emerald-600 hover:underline whitespace-nowrap shrink-0"
              >
                <MessageCircle className="w-3 h-3" />
                Human Advisor
              </a>
            </div>
          </form>
        </section>
      )}

      {/* Floating Launcher Button */}
      {!isOpen && (
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-label={`Ask ${property.title} AI Specialist`}
          className={`fixed right-4 sm:right-6 ${bottomOffset} z-40 h-11 px-4 rounded-xl border shadow-xl inline-flex items-center gap-2 text-xs font-semibold transition-transform hover:-translate-y-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-700 whitespace-nowrap ${launcherBg}`}
        >
          <MessageSquareText className="w-4 h-4 shrink-0" />
          <span>Ask {property.title} AI</span>
        </button>
      )}
    </>
  );
};
