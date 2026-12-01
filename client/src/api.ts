export interface User {
  id: string;
  name: string;
  email: string;
  role: "SUPER_ADMIN" | "ORGANISER" | "PARTICIPANT";
  mustChangePassword: boolean;
  tokenVersion: number;
}

export interface EventItem {
  id: number;
  title: string;
  description: string;
  venue: string;
  starts_at: string;
  ends_at: string;
  capacity: number;
  seats_available: number;
  status: "DRAFT" | "PUBLISHED" | "CANCELLED" | "COMPLETED";
}

let accessToken: string | null = null;
export const setAccessToken = (token: string | null) => { accessToken = token; };

async function refreshAccessToken() {
  const response = await fetch("/api/auth/refresh", { method: "POST", credentials: "include" });
  if (!response.ok) return false;
  const body = await response.json() as { accessToken: string };
  accessToken = body.accessToken;
  return true;
}

export async function api<T>(path: string, init: RequestInit = {}, retry = true): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body && !headers.has("content-type")) headers.set("content-type", "application/json");
  if (accessToken) headers.set("authorization", `Bearer ${accessToken}`);
  const response = await fetch(path, { ...init, headers, credentials: "include" });
  if (response.status === 401 && retry && path !== "/api/auth/refresh" && await refreshAccessToken()) {
    return api<T>(path, init, false);
  }
  if (!response.ok) {
    const body = await response.json().catch(() => null) as { error?: { message?: string } } | null;
    throw new Error(body?.error?.message ?? `Request failed (${response.status})`);
  }
  if (response.status === 204) return undefined as T;
  return response.json() as Promise<T>;
}

export async function downloadCsv(path: string) {
  const request = () => fetch(path, {
    credentials: "include",
    headers: accessToken ? { authorization: `Bearer ${accessToken}` } : undefined
  });
  let response = await request();
  if (response.status === 401 && await refreshAccessToken()) response = await request();
  if (!response.ok) {
    const body = await response.json().catch(() => null) as { error?: { message?: string } } | null;
    throw new Error(body?.error?.message ?? `Request failed (${response.status})`);
  }
  const blob = await response.blob();
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = response.headers.get("content-disposition")?.match(/filename="([^"]+)"/)?.[1] ?? "report.csv";
  link.click();
  URL.revokeObjectURL(url);
}
