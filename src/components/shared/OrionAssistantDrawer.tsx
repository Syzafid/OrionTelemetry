import { useEffect, useState, type FormEvent } from "react";
import { Bot, Send, X } from "lucide-react";
import { useAuth } from "@/context/auth-store";
import { useTelemetry } from "@/context/TelemetryContext";
import {
  DEFAULT_ASSISTANT_PROMPTS,
  fetchAssistantStatus,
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

  if (!open) return null;

  const prompts =
    status?.suggested_prompts && status.suggested_prompts.length > 0
      ? status.suggested_prompts
      : DEFAULT_ASSISTANT_PROMPTS;

  const submitQuestion = async (rawText: string) => {
    const trimmed = rawText.trim().slice(0, 600);
    if (trimmed.length < 2 || sending) return;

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
          tools_used: [],
        },
      ]);
      return;
    }

    setSending(true);
    const res = await sendAssistantMessage(apiBase, getAuthHeaders(), trimmed, messages);
    setSending(false);

    if (!res.ok) {
      if (res.unauthorized) {
        clearSessionOnUnauthorized();
        onOpenChange(false);
        if (typeof window !== "undefined") {
          window.location.replace("/login");
        }
        return;
      }
      setMessages((prev) => [...prev, { role: "assistant", text: res.message, provider: "error" }]);
      return;
    }

    setMessages((prev) => [
      ...prev,
      {
        role: "assistant",
        text: res.data.answer,
        provider: res.data.provider,
        tools_used: res.data.tools_used,
        generated_at: res.data.generated_at,
      },
    ]);
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    void submitQuestion(input);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/80"
      role="dialog"
      aria-modal="true"
      aria-label="Asisten AI ORION"
    >
      <div
        className={cn(
          "flex h-dvh min-h-0 w-full max-w-[440px] flex-col overflow-hidden border-l",
          isGcui
            ? "border-[var(--gc-border)] bg-[var(--gc-surface)] text-[var(--gc-ink)]"
            : "border-hairline bg-card text-foreground",
        )}
      >
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-current/15 px-3.5 py-2.5">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <Bot className="h-4 w-4 shrink-0" aria-hidden="true" />
              <h2 className="text-sm font-semibold">Asisten AI ORION</h2>
            </div>
            <span
              className={cn(
                "inline-flex rounded-[2px] border px-2 py-0.5 text-xs font-medium",
                isGcui
                  ? "border-[var(--gc-border)] bg-[var(--gc-surface-alt)] text-[var(--gc-ink-secondary)]"
                  : "border-hairline bg-secondary text-muted-foreground",
              )}
            >
              Cabang: {branchBadgeLabel}
            </span>
          </div>
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            aria-label="Tutup Asisten AI"
            className="inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-[2px] border border-current/15 hover:opacity-80"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {/* Body */}
        <div className="min-h-0 flex-1 space-y-2.5 overflow-y-auto px-3.5 py-3 text-xs">
          {!isLiveLaravel && (
            <div className="rounded-[2px] border border-current/15 px-3 py-2 opacity-85">
              Mode SIMULATOR aktif. Sambungkan ke LIVE_API Laravel untuk membaca data live cabang
              dan AI.
            </div>
          )}

          {isLiveLaravel && status && !status.enabled && (
            <div className="rounded-[2px] border border-amber/60 bg-amber/10 px-3 py-2 text-amber">
              Mode Asisten AI belum diaktifkan di server (ORION_AI_ENABLED=false). Ringkasan cepat
              cabang tetap dapat dijawab.
            </div>
          )}

          {messages.length === 0 && (
            <div className="space-y-2">
              <p className={isGcui ? "text-[var(--gc-ink-muted)]" : "text-muted-foreground"}>
                Pertanyaan cepat:
              </p>
              <div className="flex flex-col gap-1.5">
                {prompts.map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    onClick={() => void submitQuestion(prompt)}
                    className={cn(
                      "cursor-pointer rounded-[2px] border px-3 py-2 text-left text-xs transition-colors",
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
          )}

          {messages.map((msg, idx) => (
            <div
              key={`${msg.role}-${idx}`}
              className={cn(
                "space-y-1 rounded-[2px] border px-3 py-2 leading-relaxed whitespace-pre-wrap",
                msg.role === "user"
                  ? isGcui
                    ? "ml-6 border-[var(--gc-primary)] bg-[var(--gc-active-bg)] text-[var(--gc-ink)]"
                    : "ml-6 border-foreground/40 bg-secondary text-foreground"
                  : isGcui
                    ? "mr-4 border-[var(--gc-border)] bg-[var(--gc-surface-alt)]"
                    : "mr-4 border-hairline bg-background",
              )}
            >
              <div>{msg.text}</div>
              {msg.role === "assistant" && (
                <div className="flex flex-wrap gap-1.5 pt-1 text-xs opacity-70">
                  {msg.tools_used && msg.tools_used.length > 0 && (
                    <span>Sumber: Data Live Cabang</span>
                  )}
                  {msg.provider === "gemini" && <span>Knowledge Base · Gemini</span>}
                  {msg.provider === "groq" && <span>Knowledge Base · Groq</span>}
                  {msg.provider === "disabled" && <span>Ringkasan Lokal Server</span>}
                </div>
              )}
            </div>
          ))}
        </div>

        {/* Input Footer */}
        <form
          onSubmit={handleSubmit}
          className="shrink-0 space-y-1.5 border-t border-current/15 px-3.5 py-2.5"
        >
          <div className="flex items-center justify-between text-xs opacity-75">
            <span>Tanya seputar armada cabang atau teknis ORION</span>
            <span className="num">{input.length}/600</span>
          </div>
          <div className="flex gap-2">
            <input
              type="text"
              aria-label="Pertanyaan untuk Asisten AI"
              maxLength={600}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Ketik pertanyaan..."
              className={cn(
                "h-10 flex-1 rounded-[2px] border px-3 text-xs",
                isGcui
                  ? "border-[var(--gc-control-border)] bg-[var(--gc-surface)] text-[var(--gc-ink)]"
                  : "border-input bg-background text-foreground",
              )}
            />
            <button
              type="submit"
              disabled={sending || input.trim().length < 2}
              className={cn(
                "inline-flex h-10 cursor-pointer items-center gap-1.5 rounded-[2px] px-3 text-xs font-medium disabled:opacity-50",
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
