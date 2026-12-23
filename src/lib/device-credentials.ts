export interface DeviceCredentialRecord {
  id: number;
  unit_id: string;
  branch_id: number;
  label: string | null;
  is_active: boolean;
  token_fingerprint: string;
  last_used_at: string | null;
  revoked_at: string | null;
  created_at: string | null;
  vehicle?: {
    unit_id: string;
    bay: string;
    model: string;
    trim: string;
  } | null;
  branch?: {
    id: number;
    code: string;
    name: string;
  } | null;
}

export interface IssueDeviceCredentialResult {
  credential: DeviceCredentialRecord;
  plain_token: string;
  shown_once: boolean;
}

export async function fetchDeviceCredentials(
  apiBase: string,
  headers: Record<string, string>,
): Promise<DeviceCredentialRecord[]> {
  const res = await fetch(`${apiBase.replace(/\/+$/, "")}/devices/credentials`, {
    method: "GET",
    headers: { Accept: "application/json", ...headers },
    cache: "no-store",
  });
  if (!res.ok) return [];
  const json = (await res.json()) as { credentials?: DeviceCredentialRecord[] };
  return Array.isArray(json.credentials) ? json.credentials : [];
}

export async function issueDeviceCredential(
  apiBase: string,
  headers: Record<string, string>,
  unitId: string,
  label?: string,
): Promise<{ ok: true; data: IssueDeviceCredentialResult } | { ok: false; message: string }> {
  const res = await fetch(`${apiBase.replace(/\/+$/, "")}/devices/credentials/issue`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json", ...headers },
    body: JSON.stringify({
      unit_id: unitId,
      ...(label && label.trim() ? { label: label.trim() } : {}),
    }),
  });
  const body = (await res.json().catch(() => ({}))) as Partial<IssueDeviceCredentialResult> & {
    message?: string;
  };
  if (!res.ok || !body.credential || !body.plain_token) {
    return {
      ok: false,
      message: body.message ?? `Gagal menerbitkan token (HTTP ${res.status}).`,
    };
  }
  return {
    ok: true,
    data: {
      credential: body.credential,
      plain_token: body.plain_token,
      shown_once: Boolean(body.shown_once),
    },
  };
}

export async function revokeDeviceCredential(
  apiBase: string,
  headers: Record<string, string>,
  id: number,
): Promise<{ ok: boolean; message: string }> {
  const res = await fetch(`${apiBase.replace(/\/+$/, "")}/devices/credentials/${id}/revoke`, {
    method: "POST",
    headers: { Accept: "application/json", ...headers },
  });
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { message?: string };
    return { ok: false, message: body.message ?? `Gagal mencabut token (HTTP ${res.status}).` };
  }
  return { ok: true, message: "Token perangkat dicabut." };
}
