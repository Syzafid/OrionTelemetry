import { useEffect, useRef, useState, type FormEvent } from "react";
import { Bot, RotateCcw, Send, X } from "lucide-react";
import { useAuth } from "@/context/auth-store";
import { useTelemetry } from "@/context/TelemetryContext";
import {
  DEFAULT_ASSISTANT_PROMPTS,
  fetchAssistantStatus,
  formatAssistantSourceBadge,
  sendAssistantMessage,
  type AssistantMessage,
  type AssistantStatus,
} from "@/lib/assistant";
import { isLaravelApiUrl, resolveLaravelApiBase } from "@/lib/orion-auth";
import { cn } from "@/lib/utils";

interface OrionAssistantDrawerProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  variant?: "gcui" | "classic";
}

export function OrionAssistantDrawer({
  open,
  onOpenChange,
  variant = "gcui",
}: OrionAssistantDrawerProps) {
  const isGcui = variant === "gcui";
  const { dataSource, apiUrl } = useTelemetry();
  const {
    user,
    branches,
    activeBranchId,
    isAuthenticated,
    getAuthHeaders,
    clearSessionOnUnauthorized,
    apiBase: authApiBase,
  } = useAuth();

  const isLiveLaravel = dataSource === "LIVE_API" && isAuthenticated;
  const apiBase = authApiBase ?? (isLaravelApiUrl(apiUrl) ? resolveLaravelApiBase(apiUrl) : null);

  const [status, setStatus] = useState<AssistantStatus | null>(null);
  const [messages, setMessages] = useState<AssistantMessage[]>([]);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const requestGenRef = useRef(0);

  const branchObj = branches.find((b) => b.id === activeBranchId) ?? user?.branch ?? null;
  const branchBadgeLabel =
    user?.role === "SUPER_ADMIN" && !activeBranchId
      ? "Semua Cabang"
      : (branchObj?.name ?? branchObj?.code ?? "Cabang Aktif");

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onOpenChange(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onOpenChange]);

  useEffect(() => {
    if (!open || !isLiveLaravel || !apiBase) return;
    void fetchAssistantStatus(apiBase, getAuthHeaders()).then((s) => setStatus(s));
  }, [open, isLiveLaravel, apiBase, getAuthHeaders]);

  useEffect(() => {
    if (!open) return;
    const endEl = messagesEndRef.current;
    if (!endEl || typeof endEl.scrollIntoView !== "function") return;
    const reduceMotion =
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    endEl.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "end" });
  }, [open, messages.length, sending]);

  if (!open) return null;

  const handleResetChat = () => {
    requestGenRef.current += 1;
    setSending(false);
    setMessages([]);
    setErrorBanner(null);
    setInput("");
  };

  const prompts =
    status?.suggested_prompts && status.suggested_prompts.length > 0
      ? status.suggested_prompts
      : DEFAULT_ASSISTANT_PROMPTS;

  const submitQuestion = async (rawText: string) => {
    const trimmed = rawText.trim().slice(0, 600);
    if (trimmed.length < 2 || sending) return;

    setErrorBanner(null);
    const userMsg: AssistantMessage = { role: "user", text: trimmed };
    const nextHistory = [...messages, userMsg];
    setMessages(nextHistory);
    setInput("");

    if (!isLiveLaravel || !apiBase) {
      setMessages((prev) => [
        ...prev,
        {
          role: "assistant",
          text: "Asisten AI memerlukan koneksi LIVE_API ke backend Laravel (/api/v1) yang terautentikasi. Pada mode SIMULATOR, data cabang live tidak dipanggil.",
          provider: "simulator",
          mode: "fallback",
          tools_used: [],
        },
      ]);
      return;
    }

    setSending(true);
    const reqGen = requestGenRef.current;
    let res: Awaited<ReturnType<typeof sendAssistantMessage>>;
    try {
      res = await sendAssistantMessage(apiBase, getAuthHeaders(), trimmed, messages);
    } finally {
      if (reqGen === requestGenRef.current) {
        setSending(false);
      }
    }
    if (reqGen !== requestGenRef.current) {
      return;
    }

    if (!res.ok) {
      if (res.unauthorized) {
        clearSessionOnUnauthorized();
        onOpenChange(false);
        if (typeof window !== "undefined") {
          window.location.replace("/login");
        }
        return;
      }
      setErrorBanner(res.message);
      setMessages((prev) => [
        ...prev,
        { role: "assistant", text: res.message, provider: "error", mode: "fallback" },
      ]);
      return;
    }

    setMessages((prev) => [
      ...prev,
      {
        role: "assistant",
        text: res.data.answer,
        provider: res.data.provider,
        model: res.data.model,
        mode: res.data.mode,
        is_fallback: res.data.is_fallback,
        fallback_reason: res.data.fallback_reason,
        tools_used: res.data.tools_used,
        generated_at: res.data.generated_at,
      },
    ]);
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    void submitQuestion(input);
  };

  const headerStatusBadge = status?.enabled
    ? status.provider_configured === "gemini"
      ? { label: "Gemini Live", tone: "live" as const }
      : { label: "Groq Live", tone: "live" as const }
    : { label: "Fallback Lokal", tone: "fallback" as const };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/80"
      role="dialog"
      aria-modal="true"
      aria-label="Asisten AI ORION"
    >
      <button
        type="button"
        aria-label="Tutup area luar Asisten AI"
        onClick={() => onOpenChange(false)}
        className="orion-scrim-in flex-1 cursor-default bg-transparent"
        tabIndex={-1}
      />
      <div
        className={cn(
          "orion-drawer-in flex h-dvh min-h-0 w-full max-w-[440px] flex-col overflow-hidden border-l",
          isGcui
            ? "border-[var(--gc-border)] bg-[var(--gc-surface)] text-[var(--gc-ink)]"
            : "border-hairline bg-card text-foreground",
        )}
      >
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-current/15 px-3.5 py-2.5">
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <Bot className="h-4 w-4 shrink-0" aria-hidden="true" />
              <h2 className="text-sm font-semibold">Asisten AI ORION</h2>
              {isLiveLaravel && status && (
                <span
                  className={cn(
                    "inline-flex shrink-0 rounded-[2px] border px-1.5 py-0.5 text-xs font-medium",
                    headerStatusBadge.tone === "live"
                      ? "border-emerald-600/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                      : "border-amber/60 bg-amber/10 text-amber",
                  )}
                >
                  {headerStatusBadge.label}
                </span>
              )}
            </div>
            <span
              className={cn(
                "inline-flex max-w-full truncate rounded-[2px] border px-2 py-0.5 text-xs font-medium",
                isGcui
                  ? "border-[var(--gc-border)] bg-[var(--gc-surface-alt)] text-[var(--gc-ink-secondary)]"
                  : "border-hairline bg-secondary text-muted-foreground",
              )}
            >
              Cabang: {branchBadgeLabel}
            </span>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            {messages.length > 0 && (
              <button
                type="button"
                onClick={handleResetChat}
                aria-label="Bersihkan percakapan"
                title="Mulai percakapan baru"
                className="orion-chip-interactive inline-flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-[2px] border border-current/15 hover:opacity-80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:h-9 sm:w-9"
              >
                <RotateCcw className="h-4 w-4" aria-hidden="true" />
              </button>
            )}
            <button
              type="button"
              onClick={() => onOpenChange(false)}
              aria-label="Tutup Asisten AI"
              className="orion-chip-interactive inline-flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-[2px] border border-current/15 hover:opacity-80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:h-9 sm:w-9"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="min-h-0 flex-1 space-y-2.5 overflow-x-hidden overflow-y-auto px-3.5 py-3 text-xs">
          {!isLiveLaravel && (
            <div className="rounded-[2px] border border-current/15 px-3 py-2 opacity-85">
              Mode SIMULATOR aktif. Sambungkan ke LIVE_API Laravel untuk membaca data live cabang
              dan AI.
            </div>
          )}

          {isLiveLaravel && status && !status.enabled && (
            <div
              role="alert"
              className="rounded-[2px] border border-amber/60 bg-amber/10 px-3 py-2 text-amber"
            >
              {status.config_reason ??
                "Mode Asisten AI belum diaktifkan di server (ORION_AI_ENABLED=false)."}{" "}
              Ringkasan lokal cabang tetap dapat dijawab.
            </div>
          )}

          {errorBanner && (
            <div
              role="alert"
              className="orion-banner-in rounded-[2px] border border-crimson/50 bg-crimson/10 px-3 py-2 text-crimson"
            >
              {errorBanner}
            </div>
          )}

          {/* Quick prompts */}
          <div className="space-y-1.5">
            <p className={isGcui ? "text-[var(--gc-ink-muted)]" : "text-muted-foreground"}>
              Pertanyaan cepat operator:
            </p>
            <div className="flex flex-col gap-1.5">
              {prompts.slice(0, 3).map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  disabled={sending}
                  onClick={() => void submitQuestion(prompt)}
                  className={cn(
                    "orion-press orion-chip-interactive min-h-[44px] w-full cursor-pointer rounded-[2px] border px-3 py-2 text-left text-xs leading-snug break-words focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60 sm:min-h-[36px]",
                    isGcui
                      ? "border-[var(--gc-border)] bg-[var(--gc-surface-alt)] hover:bg-[var(--gc-hover)]"
                      : "border-hairline bg-background hover:bg-secondary",
                  )}
                >
                  {prompt}
                </button>
              ))}
            </div>
          </div>

          {messages.map((msg, idx) => {
            const badge = msg.role === "assistant" ? formatAssistantSourceBadge(msg) : null;

            return (
              <div
                key={`${msg.role}-${idx}`}
                className={cn(
                  "orion-msg-in min-w-0 space-y-1.5 overflow-hidden rounded-[2px] border px-3 py-2 leading-relaxed break-words whitespace-pre-wrap [overflow-wrap:anywhere]",
                  msg.role === "user"
                    ? isGcui
                      ? "ml-4 border-[var(--gc-primary)] bg-[var(--gc-active-bg)] text-[var(--gc-ink)] sm:ml-6"
                      : "ml-4 border-foreground/40 bg-secondary text-foreground sm:ml-6"
                    : isGcui
                      ? "mr-2 border-[var(--gc-border)] bg-[var(--gc-surface-alt)] sm:mr-4"
                      : "mr-2 border-hairline bg-background sm:mr-4",
                )}
              >
                <div>{msg.text}</div>
                {badge && (
                  <div className="flex flex-wrap items-center gap-1.5 pt-1 text-xs">
                    <span
                      className={cn(
                        "inline-flex rounded-[2px] border px-1.5 py-0.5 font-medium",
                        badge.tone === "live"
                          ? "border-emerald-600/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                          : badge.tone === "error"
                            ? "border-crimson/50 bg-crimson/10 text-crimson"
                            : "border-amber/60 bg-amber/10 text-amber",
                      )}
                    >
                      {badge.label}
                    </span>
                    {msg.tools_used && msg.tools_used.length > 0 && (
                      <span className="opacity-75">Sumber: Data Live Cabang</span>
                    )}
                    {msg.model && badge.tone === "live" && (
                      <span className="num opacity-65">{msg.model}</span>
                    )}
                  </div>
                )}
                {msg.role === "assistant" && msg.is_fallback && msg.fallback_reason && (
                  <div className="text-xs opacity-75">Catatan: {msg.fallback_reason}</div>
                )}
              </div>
            );
          })}

          {sending && (
            <div
              role="status"
              aria-live="polite"
              className={cn(
                "orion-msg-in mr-4 rounded-[2px] border px-3 py-2 text-xs",
                isGcui
                  ? "border-[var(--gc-border)] bg-[var(--gc-surface-alt)] text-[var(--gc-ink-muted)]"
                  : "border-hairline bg-background text-muted-foreground",
              )}
            >
              Memproses pertanyaan ke layanan AI...
            </div>
          )}

          <div ref={messagesEndRef} aria-hidden="true" />
        </div>

        {/* Input Footer */}
        <form
          onSubmit={handleSubmit}
          className="shrink-0 space-y-1.5 border-t border-current/15 px-3.5 pt-2.5 pb-[calc(0.75rem+env(safe-area-inset-bottom,0px))]"
        >
          <div className="flex items-center justify-between gap-2 text-xs opacity-75">
            <span className="truncate">Tanya armada, DTC, atau teknis ORION</span>
            <span className="num shrink-0">{input.length}/600</span>
          </div>
          <div className="flex gap-2">
            <input
              type="text"
              enterKeyHint="send"
              aria-label="Pertanyaan untuk Asisten AI"
              maxLength={600}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Ketik pertanyaan..."
              className={cn(
                "min-h-[44px] min-w-0 flex-1 rounded-[2px] border px-3 text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:h-10 sm:min-h-[40px]",
                isGcui
                  ? "border-[var(--gc-control-border)] bg-[var(--gc-surface)] text-[var(--gc-ink)]"
                  : "border-input bg-background text-foreground",
              )}
            />
            <button
              type="submit"
              disabled={sending || input.trim().length < 2}
              className={cn(
                "orion-press inline-flex min-h-[44px] shrink-0 cursor-pointer items-center gap-1.5 rounded-[2px] px-3 text-xs font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50 sm:h-10 sm:min-h-[40px]",
                isGcui
                  ? "gcui-focus gcui-btn-primary"
                  : "bg-foreground text-background hover:bg-foreground/90",
              )}
            >
              <Send className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Kirim</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
