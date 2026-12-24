export interface AssistantMessage {
  role: "user" | "assistant";
  text: string;
  provider?: string | undefined;
  model?: string | undefined;
  mode?: "live" | "fallback" | undefined;
  is_fallback?: boolean | undefined;
  fallback_reason?: string | null | undefined;
  tools_used?: string[] | undefined;
  generated_at?: string | undefined;
}

export interface AssistantStatus {
  enabled: boolean;
  provider_configured: "gemini" | "groq" | "none";
  fallback_provider_configured?: "groq" | "none" | undefined;
  model: string;
  fallback_model?: string | undefined;
  config_reason?: string | null | undefined;
  suggested_prompts: string[];
}

export interface AssistantReply {
  answer: string;
  provider: string;
  model?: string | undefined;
  mode?: "live" | "fallback" | undefined;
  is_fallback?: boolean | undefined;
  fallback_reason?: string | null | undefined;
  tools_used: string[];
  branch_scope: string;
  generated_at: string;
}

export interface AssistantSourceBadge {
  label: string;
  tone: "live" | "fallback" | "error";
}

export const DEFAULT_ASSISTANT_PROMPTS: ReadonlyArray<string> = [
  "Ringkas kondisi armada cabang saat ini",
  "Analisis DTC aktif dan data freeze-frame terbaru",
  "Prioritaskan unit dengan tegangan aki rendah",
];

export function formatAssistantSourceBadge(
  message: Pick<AssistantMessage, "provider" | "mode" | "is_fallback">,
): AssistantSourceBadge {
  if (message.provider === "gemini" && message.mode !== "fallback") {
    return { label: "Gemini Live", tone: "live" };
  }
  if (message.provider === "groq" && message.mode !== "fallback") {
    return { label: "Groq Live", tone: "live" };
  }
  if (message.provider === "simulator") {
    return { label: "Mode Simulator", tone: "fallback" };
  }
  if (message.provider === "error") {
    return { label: "Gangguan Koneksi", tone: "error" };
  }
  return { label: "Fallback Lokal", tone: "fallback" };
}

function parseJsonSafe(rawText: string): unknown | null {
  if (!rawText) return null;
  try {
    return JSON.parse(rawText) as unknown;
  } catch {
    return null;
  }
}

export async function fetchAssistantStatus(
  apiBase: string,
  headers: Record<string, string>,
): Promise<AssistantStatus | null> {
  try {
    const res = await fetch(`${apiBase.replace(/\/+$/, "")}/assistant/status`, {
      method: "GET",
      headers: { Accept: "application/json", ...headers },
      cache: "no-store",
    });
    if (!res.ok) return null;

    const parsed = parseJsonSafe(await res.text());
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return null;
    }

    const data = parsed as Record<string, unknown>;
    const rawProvider = data["provider_configured"];
    const providerConfigured: "gemini" | "groq" | "none" =
      rawProvider === "gemini" || rawProvider === "groq" ? rawProvider : "none";
    const prompts = Array.isArray(data["suggested_prompts"])
      ? data["suggested_prompts"].filter((item): item is string => typeof item === "string")
      : [];

    return {
      enabled: Boolean(data["enabled"]),
      provider_configured: providerConfigured,
      fallback_provider_configured:
        data["fallback_provider_configured"] === "groq" ? "groq" : "none",
      model: typeof data["model"] === "string" ? data["model"] : "",
      fallback_model: typeof data["fallback_model"] === "string" ? data["fallback_model"] : "",
      config_reason:
        typeof data["config_reason"] === "string" && data["config_reason"].trim()
          ? data["config_reason"].trim()
          : null,
      suggested_prompts: prompts.length > 0 ? prompts : [...DEFAULT_ASSISTANT_PROMPTS],
    };
  } catch {
    return null;
  }
}

export async function sendAssistantMessage(
  apiBase: string,
  headers: Record<string, string>,
  message: string,
  history: ReadonlyArray<AssistantMessage>,
): Promise<
  | { ok: true; data: AssistantReply }
  | { ok: false; status: number; unauthorized: boolean; message: string }
> {
  try {
    const cleanHistory = history.slice(-6).map((m) => ({
      role: m.role,
      text: m.text.slice(0, 600),
    }));

    const res = await fetch(`${apiBase.replace(/\/+$/, "")}/assistant/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json", ...headers },
      body: JSON.stringify({
        message: message.trim().slice(0, 600),
        history: cleanHistory,
      }),
    });

    const rawText = await res.text();
    const parsed = parseJsonSafe(rawText);

    if (!res.ok) {
      let msg = `Gagal menghubungi Asisten AI (HTTP ${res.status}).`;
      if (res.status === 429) {
        msg = "Terlalu banyak pertanyaan dalam 1 menit. Tunggu sebentar lalu coba lagi.";
      } else if (res.status === 401) {
        msg = "Sesi login telah berakhir. Silakan masuk kembali.";
      } else if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        const body = parsed as { message?: unknown };
        if (typeof body.message === "string" && body.message.trim()) {
          msg = body.message.trim();
        }
      }
      return {
        ok: false,
        status: res.status,
        unauthorized: res.status === 401,
        message: msg,
      };
    }

    if (
      !parsed ||
      typeof parsed !== "object" ||
      Array.isArray(parsed) ||
      typeof (parsed as Record<string, unknown>)["answer"] !== "string"
    ) {
      return {
        ok: false,
        status: res.status,
        unauthorized: false,
        message: "Respons server Asisten AI tidak berformat JSON yang valid.",
      };
    }

    const body = parsed as Record<string, unknown>;
    const rawMode = body["mode"];
    const provider = typeof body["provider"] === "string" ? body["provider"] : "disabled";
    const mode: "live" | "fallback" =
      rawMode === "live" || rawMode === "fallback"
        ? rawMode
        : provider === "gemini" || provider === "groq"
          ? "live"
          : "fallback";

    return {
      ok: true,
      data: {
        answer: String(body["answer"]),
        provider,
        model: typeof body["model"] === "string" ? body["model"] : "",
        mode,
        is_fallback:
          typeof body["is_fallback"] === "boolean" ? body["is_fallback"] : mode === "fallback",
        fallback_reason:
          typeof body["fallback_reason"] === "string" && body["fallback_reason"].trim()
            ? body["fallback_reason"].trim()
            : null,
        tools_used: Array.isArray(body["tools_used"])
          ? body["tools_used"].filter((t): t is string => typeof t === "string")
          : [],
        branch_scope: typeof body["branch_scope"] === "string" ? body["branch_scope"] : "",
        generated_at: typeof body["generated_at"] === "string" ? body["generated_at"] : "",
      },
    };
  } catch (err) {
    return {
      ok: false,
      status: 0,
      unauthorized: false,
      message: err instanceof Error ? `Koneksi terputus: ${err.message}` : "Koneksi terputus.",
    };
  }
}
