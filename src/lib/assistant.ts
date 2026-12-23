export interface AssistantMessage {
  role: "user" | "assistant";
  text: string;
  provider?: string | undefined;
  tools_used?: string[] | undefined;
  generated_at?: string | undefined;
}

export interface AssistantStatus {
  enabled: boolean;
  provider_configured: "gemini" | "groq" | "none";
  model: string;
  suggested_prompts: string[];
}

export interface AssistantReply {
  answer: string;
  provider: string;
  tools_used: string[];
  branch_scope: string;
  generated_at: string;
}

export const DEFAULT_ASSISTANT_PROMPTS: ReadonlyArray<string> = [
  "Mobil mana saja yang sedang di luar yard?",
  "Urutkan aki terendah saat ini",
  "Bagaimana hasil uji OBD-II Mitsubishi Xpander?",
  "Apa aturan keselamatan H8 saat pasang ORION?",
];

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
    return (await res.json()) as AssistantStatus;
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

    if (!res.ok) {
      let msg = `Gagal menghubungi Asisten AI (HTTP ${res.status}).`;
      if (res.status === 429) {
        msg = "Terlalu banyak pertanyaan dalam 1 menit. Tunggu sebentar lalu coba lagi.";
      } else if (res.status === 401) {
        msg = "Sesi login telah berakhir. Silakan masuk kembali.";
      } else {
        const body = (await res.json().catch(() => ({}))) as { message?: string };
        if (body.message) msg = body.message;
      }
      return {
        ok: false,
        status: res.status,
        unauthorized: res.status === 401,
        message: msg,
      };
    }

    const data = (await res.json()) as AssistantReply;
    return { ok: true, data };
  } catch (err) {
    return {
      ok: false,
      status: 0,
      unauthorized: false,
      message: err instanceof Error ? `Koneksi terputus: ${err.message}` : "Koneksi terputus.",
    };
  }
}
