'use client';

import { useEffect, useRef, useState } from 'react';
import {
  BookOpen,
  Loader2,
  MessageSquare,
  RotateCcw,
  Send,
  Sparkles,
  Users,
  Zap,
} from 'lucide-react';
import { parseApiResponse } from '@/lib/http';

export interface CouncilChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  coachesConsulted?: string[];
  wikiPagesUsed?: string[];
  suggestedFollowups?: string[];
}

interface CouncilChatViewProps {
  currentWeekStart: string;
  ftpWatts: number;
  messages: CouncilChatMessage[];
  onMessagesChange: React.Dispatch<React.SetStateAction<CouncilChatMessage[]>>;
}

const STARTER_PROMPTS = [
  'What does my current power curve say is my biggest limiter right now?',
  'How should I pace and fuel my next long endurance ride?',
  'Compare Lars vs Michel on building threshold vs VO2 repeatability for me.',
  'My legs feel heavy today — how would Craig & Nathan adjust?',
];

function renderInlineBold(text: string): React.ReactNode[] {
  const parts = text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
  return parts.map((part, idx) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return (
        <strong key={idx} className="font-semibold text-[#132238]">
          {part.slice(2, -2)}
        </strong>
      );
    }
    if (part.startsWith('`') && part.endsWith('`') && part.length > 2) {
      return (
        <code
          key={idx}
          className="rounded bg-[#F1F5F9] px-1 py-0.5 font-mono text-[11px] text-[#0F172A]"
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    return part;
  });
}

function FormattedCouncilMarkdown({ text }: { text: string }) {
  const lines = text.split(/\r?\n/);

  return (
    <div className="space-y-2 text-[13px] leading-relaxed text-[#334155]">
      {lines.map((rawLine, idx) => {
        const line = rawLine.trim();
        if (!line) return <div key={idx} className="h-1" />;

        if (/^#{1,3}\s+/.test(line)) {
          const heading = line.replace(/^#{1,3}\s+/, '');
          return (
            <h4
              key={idx}
              className="pt-1 font-mono text-[11px] font-bold tracking-wider text-[#0077C8] uppercase"
            >
              {renderInlineBold(heading)}
            </h4>
          );
        }

        if (/^[-*•]\s+/.test(line)) {
          const body = line.replace(/^[-*•]\s+/, '');
          return (
            <div key={idx} className="flex items-start gap-2 pl-0.5">
              <span className="mt-[7px] h-1.5 w-1.5 shrink-0 rounded-full bg-[#0077C8]" />
              <div className="min-w-0 flex-1">{renderInlineBold(body)}</div>
            </div>
          );
        }

        return <p key={idx}>{renderInlineBold(line)}</p>;
      })}
    </div>
  );
}

export function CouncilChatView({
  currentWeekStart,
  ftpWatts,
  messages,
  onMessagesChange,
}: CouncilChatViewProps) {
  const [input, setInput] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const msgSeqRef = useRef(0);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages.length, isSending]);

  async function sendQuestion(questionText: string) {
    const trimmed = questionText.trim();
    if (!trimmed || isSending) return;

    setError(null);
    msgSeqRef.current += 1;
    const userMessage: CouncilChatMessage = {
      id: `user-${msgSeqRef.current}`,
      role: 'user',
      content: trimmed,
    };

    const nextHistory = [...messages, userMessage];
    onMessagesChange(nextHistory);
    setInput('');
    setIsSending(true);

    try {
      const res = await fetch('/api/council/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          currentWeekStart,
          messages: nextHistory.map((m) => ({
            role: m.role,
            content: m.content,
          })),
        }),
      });

      const payload = await parseApiResponse<{
        reply?: {
          content: string;
          coachesConsulted?: string[];
          wikiPagesUsed?: string[];
          suggestedFollowups?: string[];
        };
      }>(res, 'Unable to reach the coaching council');

      if (!payload.reply?.content) {
        throw new Error('The coaching council returned an empty reply.');
      }

      msgSeqRef.current += 1;
      const assistantMessage: CouncilChatMessage = {
        id: `council-${msgSeqRef.current}`,
        role: 'assistant',
        content: payload.reply.content,
        coachesConsulted: payload.reply.coachesConsulted ?? [],
        wikiPagesUsed: payload.reply.wikiPagesUsed ?? [],
        suggestedFollowups: payload.reply.suggestedFollowups ?? [],
      };

      onMessagesChange((prev) => [...prev, assistantMessage]);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Unable to reach the coaching council.'
      );
    } finally {
      setIsSending(false);
    }
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    void sendQuestion(input);
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void sendQuestion(input);
    }
  }

  const lastAssistantId = [...messages]
    .reverse()
    .find((m) => m.role === 'assistant')?.id;

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-4">
      {/* Council Header Card */}
      <section className="rounded-lg border border-[#1E3352] bg-[#132238] p-4 text-white shadow-[0_1px_3px_rgba(16,24,40,0.12)] sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2 font-mono text-[11px] font-semibold tracking-wider text-[#7DD3FC] uppercase">
              <Users className="h-3.5 w-3.5" />
              Chow Brain Coaching Council
            </div>
            <h1 className="mt-1.5 text-lg font-bold tracking-tight text-white">
              Ask Your Wiki &amp; Coaches
            </h1>
            <p className="mt-1 text-xs leading-relaxed text-[#CBD5E1]">
              #1 Craig Upton · #2 Nathan Haas · Tier 3 Lars Skjønnhaug Holm &amp; Michel Geerinck — answering with your live FTP ({ftpWatts}W), power curve, rides &amp; schedule.
            </p>
          </div>

          <div className="flex items-center gap-2">
            <span className="inline-flex items-center gap-1 rounded bg-[#1D314F] px-2.5 py-1 font-mono text-[10px] font-semibold text-[#7DD3FC] uppercase">
              <Zap className="h-3 w-3" />
              mFTP {ftpWatts}W
            </span>
            {messages.length > 0 ? (
              <button
                type="button"
                disabled={isSending}
                onClick={() => {
                  onMessagesChange([]);
                  setError(null);
                }}
                className="inline-flex h-8 items-center gap-1.5 rounded border border-[#2C456B] bg-[#1D314F] px-2.5 font-mono text-[10px] font-semibold text-[#CBD5E1] uppercase transition hover:bg-[#274066] hover:text-white disabled:opacity-50"
              >
                <RotateCcw className="h-3 w-3" />
                New Chat
              </button>
            ) : null}
          </div>
        </div>
      </section>

      {/* Messages Window */}
      <section className="flex min-h-[420px] flex-col justify-between rounded-lg border border-[#E1E5EB] bg-white shadow-[0_1px_3px_rgba(16,24,40,0.06)]">
        <div className="flex-1 space-y-4 overflow-y-auto p-4 sm:p-5">
          {messages.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-8 text-center">
              <div className="flex h-11 w-11 items-center justify-center rounded-full bg-[#EFF6FF] text-[#0077C8]">
                <MessageSquare className="h-5 w-5 stroke-[2]" />
              </div>
              <h2 className="mt-3 text-sm font-bold text-[#1B2733]">
                Start a Council Session
              </h2>
              <p className="mt-1 max-w-md text-xs leading-relaxed text-[#64748B]">
                Ask anything about pacing, nutrition, recovery, heat blocks, power profile limiters, or upcoming workouts—your wiki coaches weigh in together using your live Chowbike &amp; Intervals.icu data.
              </p>

              <div className="mt-5 grid w-full grid-cols-1 gap-2 sm:grid-cols-2">
                {STARTER_PROMPTS.map((q) => (
                  <button
                    key={q}
                    type="button"
                    disabled={isSending}
                    onClick={() => void sendQuestion(q)}
                    className="rounded-md border border-[#E1E5EB] bg-[#F8FAFC] px-3.5 py-2.5 text-left text-xs font-medium text-[#1B2733] transition hover:border-[#0077C8] hover:bg-[#EFF6FF]"
                  >
                    {q}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            messages.map((msg) => {
              if (msg.role === 'user') {
                return (
                  <div key={msg.id} className="flex justify-end">
                    <div className="max-w-[85%] rounded-lg bg-[#0077C8] px-3.5 py-2.5 text-[13px] leading-relaxed text-white shadow-xs sm:max-w-[75%]">
                      {msg.content}
                    </div>
                  </div>
                );
              }

              const showFollowups =
                msg.id === lastAssistantId &&
                !isSending &&
                (msg.suggestedFollowups?.length ?? 0) > 0;

              return (
                <div key={msg.id} className="flex justify-start">
                  <div className="w-full max-w-[96%] rounded-lg border border-[#E1E5EB] bg-[#F8FAFC] p-3.5 sm:max-w-[88%] sm:p-4">
                    {(msg.coachesConsulted?.length ?? 0) > 0 ? (
                      <div className="mb-2.5 flex flex-wrap items-center gap-1.5">
                        {msg.coachesConsulted?.map((coach) => (
                          <span
                            key={coach}
                            className="inline-flex items-center gap-1 rounded bg-[#132238] px-2 py-0.5 font-mono text-[10px] font-semibold text-[#7DD3FC]"
                          >
                            <Sparkles className="h-2.5 w-2.5" />
                            {coach}
                          </span>
                        ))}
                      </div>
                    ) : null}

                    <FormattedCouncilMarkdown text={msg.content} />

                    {(msg.wikiPagesUsed?.length ?? 0) > 0 ? (
                      <div className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-[#E1E5EB] pt-2.5">
                        <span className="inline-flex items-center gap-1 font-mono text-[10px] font-semibold text-[#64748B] uppercase">
                          <BookOpen className="h-3 w-3" />
                          Wiki:
                        </span>
                        {msg.wikiPagesUsed?.map((page) => (
                          <span
                            key={page}
                            className="rounded border border-[#E1E5EB] bg-white px-1.5 py-0.5 font-mono text-[10px] text-[#475569]"
                          >
                            {page}
                          </span>
                        ))}
                      </div>
                    ) : null}

                    {showFollowups ? (
                      <div className="mt-3 flex flex-wrap gap-1.5">
                        {msg.suggestedFollowups?.map((followup) => (
                          <button
                            key={followup}
                            type="button"
                            onClick={() => void sendQuestion(followup)}
                            className="rounded-md border border-[#CBD5E1] bg-white px-2.5 py-1.5 text-left text-[11px] font-medium text-[#0077C8] transition hover:border-[#0077C8] hover:bg-[#EFF6FF]"
                          >
                            {followup}
                          </button>
                        ))}
                      </div>
                    ) : null}
                  </div>
                </div>
              );
            })
          )}

          {isSending ? (
            <div className="flex items-center gap-2 rounded-lg border border-[#E1E5EB] bg-[#F8FAFC] px-3.5 py-3 text-xs text-[#64748B]">
              <Loader2 className="h-4 w-4 animate-spin text-[#0077C8]" />
              <span className="font-mono text-[11px] uppercase">
                Council is consulting your wiki &amp; live telemetry…
              </span>
            </div>
          ) : null}

          {error ? (
            <div className="rounded-md border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 font-mono text-xs text-[#991B1B]">
              {error}
            </div>
          ) : null}

          <div ref={bottomRef} />
        </div>

        {/* Bottom Chat Composer */}
        <form
          onSubmit={handleSubmit}
          className="border-t border-[#E1E5EB] bg-[#F8FAFC] p-3 sm:p-4"
        >
          <div className="flex items-end gap-2">
            <textarea
              rows={2}
              value={input}
              disabled={isSending}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder="Ask the council about pacing, fueling, recovery, limiters, or upcoming sessions…"
              aria-label="Question for coaching council"
              className="min-h-[44px] flex-1 resize-none rounded-md border border-[#CBD5E1] bg-white px-3 py-2 text-base leading-snug text-[#1B2733] placeholder:text-[#94A3B8] focus:border-[#0077C8] focus:outline-none disabled:opacity-60 sm:text-sm"
            />
            <button
              type="submit"
              disabled={!input.trim() || isSending}
              aria-label="Send message to council"
              className="inline-flex h-11 shrink-0 items-center justify-center gap-1.5 rounded-md bg-[#0077C8] px-4 font-mono text-[11px] font-semibold text-white uppercase transition hover:bg-[#0062A3] disabled:opacity-50 sm:h-10"
            >
              {isSending ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Send className="h-3.5 w-3.5 stroke-[2]" />
              )}
              <span className="hidden sm:inline">Ask</span>
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}
