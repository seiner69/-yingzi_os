/**
 * 记忆检索 — Yingzi 独立视觉：层级、主色气泡、玻璃质感主面板
 */
import { useState, useRef, useEffect } from 'react';
import { Check, ChevronDown, ChevronUp, Copy, Loader2, Send, Sparkles, Trash2 } from 'lucide-react';
import { useSessionStore } from '../store/session';
import { queryMemory } from '../api/backend';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { ScrollArea } from '@/components/ui/scroll-area';
import { SidebarTrigger } from '@/components/ui/sidebar';
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@/components/ui/tooltip';
import { Markdown } from '@/components/MarkdownRenderer';

interface Message {
  role: 'user' | 'assistant';
  content: string;
  timestamp: number;
  context?: string;
}

function formatTime(ts: number) {
  return new Date(ts).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' });
}

function HumanBubble({ text, time }: { text: string; time: number }) {
  return (
    <div className="flex flex-col items-end gap-1.5 py-3">
      <span className="pr-1 text-[11px] tabular-nums text-muted-foreground">{formatTime(time)}</span>
      <div className="max-w-[min(100%,34rem)] rounded-2xl rounded-br-md bg-primary px-4 py-3 text-[15px] leading-relaxed text-primary-foreground shadow-md shadow-primary/25">
        {text}
      </div>
    </div>
  );
}

function AssistantBubble({ text, time, context }: { text: string; time: number; context?: string }) {
  const [showContext, setShowContext] = useState(false);
  const [copied, setCopied] = useState(false);
  const [contextCopied, setContextCopied] = useState(false);
  const contextLines = (context || '')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);

  const copyAnswer = async () => {
    try {
      await navigator.clipboard.writeText(text.replace(/\\n/g, '\n'));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1400);
    } catch {
      setCopied(false);
    }
  };

  const copyContext = async () => {
    if (!contextLines.length) return;
    try {
      await navigator.clipboard.writeText(contextLines.map((line) => line.replace(/^- /, '')).join('\n'));
      setContextCopied(true);
      window.setTimeout(() => setContextCopied(false), 1400);
    } catch {
      setContextCopied(false);
    }
  };

  return (
    <div className="flex flex-col items-start gap-1.5 py-3">
      <div className="flex items-center gap-2 pl-1">
        <Sparkles className="h-3.5 w-3.5 text-primary" aria-hidden />
        <span className="text-[11px] font-medium text-primary">影子军师</span>
        <span className="text-[11px] tabular-nums text-muted-foreground">{formatTime(time)}</span>
        <button
          type="button"
          className="ml-1 inline-flex h-6 items-center gap-1 rounded-md px-1.5 text-[11px] text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
          onClick={copyAnswer}
          aria-label="复制回答"
        >
          {copied ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
          {copied ? '已复制' : '复制'}
        </button>
      </div>
      <div className="max-w-[min(100%,34rem)] rounded-2xl rounded-bl-md border border-border/80 bg-card/95 px-4 py-3 text-[15px] leading-relaxed text-card-foreground shadow-sm ring-1 ring-black/[0.03] dark:ring-white/[0.06]">
        <div className="border-l-[3px] border-primary/50 pl-3 -ml-0.5">
          <Markdown>{text.replace(/\\n/g, '\n')}</Markdown>
        </div>
        {contextLines.length > 0 && (
          <div className="mt-3 border-t border-border/70 pt-3">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                className="inline-flex items-center gap-1.5 rounded-lg px-1 text-xs font-medium text-primary transition-colors hover:text-primary/80"
                onClick={() => setShowContext((value) => !value)}
              >
                {showContext ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                检索依据 · {contextLines.length} 条
              </button>
              <button
                type="button"
                className="inline-flex items-center gap-1 rounded-md px-1.5 text-xs text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                onClick={copyContext}
              >
                {contextCopied ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                {contextCopied ? '已复制依据' : '复制依据'}
              </button>
            </div>
            {showContext && (
              <div className="mt-2 space-y-2 rounded-xl border border-border/70 bg-muted/35 p-3">
                {contextLines.map((line, index) => (
                  <div key={`${line}-${index}`} className="text-xs leading-relaxed text-muted-foreground">
                    <span className="mr-2 font-mono text-[10px] text-primary">#{index + 1}</span>
                    {line.replace(/^- /, '')}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

export default function Chat() {
  const { messages, fatigue, addMessage, clearMessages, setFatigue } = useSessionStore();
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, loading]);

  useEffect(() => {
    textareaRef.current?.focus();
  }, []);

  const handleSubmit = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!input.trim() || loading) return;

    const now = Date.now();
    const recent = fatigue.queryTimestamps.filter((ts) => now - ts < 120_000);
    const newTimestamps = [...recent, now];
    const fatigueMode = newTimestamps.length > 5;
    setFatigue(newTimestamps);

    const userMsg: Message = { role: 'user', content: input.trim(), timestamp: now };
    addMessage(userMsg);
    const query = input.trim();
    setInput('');
    setLoading(true);

    try {
      const data = await queryMemory({ query, k: 4, fatigue_mode: fatigueMode });
      addMessage({ role: 'assistant', content: data.response, context: data.context, timestamp: Date.now() });
    } catch (err) {
      addMessage({
        role: 'assistant',
        content: `请求失败: ${err instanceof Error ? err.message : String(err)}`,
        timestamp: Date.now(),
      });
    } finally {
      setLoading(false);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.nativeEvent.isComposing) return;
    if (e.key === 'Enter' && !e.shiftKey && !e.metaKey && input.trim()) {
      e.preventDefault();
      handleSubmit();
    }
  };

  return (
    <TooltipProvider delayDuration={280}>
      <div className="flex h-full min-h-0 w-full flex-col px-4 pb-5 pt-4 sm:px-6">
        <div
          className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-2xl border border-border/70 bg-card/90 shadow-[0_24px_64px_-16px_rgba(15,23,42,0.12)] backdrop-blur-md dark:shadow-[0_24px_64px_-16px_rgba(0,0,0,0.45)]"
        >
          {fatigue.fatigueMode && (
            <div className="mx-4 mt-4 flex items-center gap-2 rounded-xl border border-amber-200/90 bg-amber-50 px-3 py-2.5 text-xs text-amber-950 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-100">
              <span aria-hidden>⚡</span>
              <span className="font-medium">高认知负荷 — 已启用节能模式</span>
            </div>
          )}

          <header className="flex shrink-0 items-start justify-between gap-4 border-b border-border/60 px-4 py-4 sm:px-5">
            <div className="flex min-w-0 flex-1 items-start gap-3">
              <SidebarTrigger variant="outline" size="icon" className="mt-0.5 size-9 shrink-0 rounded-xl shadow-sm" />
              <div className="min-w-0">
                <h1 className="text-lg font-semibold tracking-tight text-foreground sm:text-xl">记忆检索</h1>
                <p className="mt-0.5 text-sm text-muted-foreground">RAG + 大模型 · Enter 发送 · Shift+Enter 换行</p>
              </div>
            </div>
            <Tooltip>
              <TooltipTrigger asChild>
                <Button variant="outline" size="icon" className="size-9 shrink-0 rounded-xl" onClick={clearMessages}>
                  <Trash2 className="h-4 w-4" />
                </Button>
              </TooltipTrigger>
              <TooltipContent>清空对话</TooltipContent>
            </Tooltip>
          </header>

          <div className="min-h-0 flex-1 overflow-hidden">
            <ScrollArea className="h-full">
              <div className="mx-auto max-w-3xl px-4 pb-6 pt-2 sm:px-6">
                {messages.length === 0 && !loading && (
                  <div className="flex min-h-[280px] flex-col items-center justify-center gap-5 py-16 text-center">
                    <div className="relative">
                      <div
                        className="absolute inset-0 scale-150 rounded-full bg-primary/20 blur-2xl"
                        aria-hidden
                      />
                      <div className="relative flex h-20 w-20 items-center justify-center rounded-2xl border border-border/80 bg-card text-4xl shadow-lg">
                        🧠
                      </div>
                    </div>
                    <div className="max-w-sm space-y-2">
                      <p className="text-base font-semibold text-foreground">开始提问</p>
                      <p className="text-sm leading-relaxed text-muted-foreground">
                        向影子军师提问，从私有语义记忆中检索并整合答案
                      </p>
                    </div>
                  </div>
                )}

                {messages.map((msg, i) =>
                  msg.role === 'user' ? (
                    <HumanBubble key={i} text={msg.content} time={msg.timestamp} />
                  ) : (
                    <AssistantBubble key={i} text={msg.content} context={msg.context} time={msg.timestamp} />
                  )
                )}

                {loading && (
                  <div className="py-4">
                    <div className="inline-flex items-center gap-2 rounded-full border border-border bg-muted/60 px-4 py-2 text-sm text-muted-foreground">
                      <Loader2 className="h-4 w-4 animate-spin text-primary" />
                      检索思维宫殿中…
                    </div>
                  </div>
                )}

                <div ref={bottomRef} className="h-3" />
              </div>
            </ScrollArea>
          </div>

          <div className="shrink-0 border-t border-border/60 bg-muted/25 px-4 py-4 sm:px-5">
            <form onSubmit={handleSubmit} className="mx-auto max-w-3xl">
              <div className="relative rounded-2xl border border-border/80 bg-background shadow-inner ring-1 ring-black/[0.04] transition-[box-shadow,border-color] focus-within:border-primary/35 focus-within:ring-2 focus-within:ring-primary/15 dark:ring-white/[0.06]">
                <Textarea
                  ref={textareaRef}
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  onKeyDown={handleKeyDown}
                  placeholder="例如：我最近记录了哪些关键判断？"
                  disabled={loading}
                  className="min-h-[112px] resize-none rounded-2xl border-0 bg-transparent px-4 pb-14 pt-4 text-[15px] shadow-none focus-visible:ring-0"
                />
                <div className="absolute bottom-3 right-3 flex items-center gap-2">
                  {loading && <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />}
                  <Button
                    type="submit"
                    size="icon"
                    className="h-10 w-10 rounded-xl shadow-md"
                    disabled={!input.trim() || loading}
                  >
                    <Send className="h-4 w-4" />
                  </Button>
                </div>
              </div>
              <p className="mt-2 text-center text-[11px] text-muted-foreground">生成内容请自行核对事实与引用</p>
            </form>
          </div>
        </div>
      </div>
    </TooltipProvider>
  );
}
