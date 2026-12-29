import { m, t } from "./i18n";
import { tidy } from "./input";

// Calls to the backend. The app never holds the AI key.

const BASE = process.env.NEXT_PUBLIC_API_BASE_URL || "http://localhost:8787";

/** Pictures sent with a notification. */
export const pictureUrl = (id: string) => `${BASE}/media/${id}.jpg`;

export class ApiError extends Error {
  constructor(message: string, readonly code: string, readonly status = 0, readonly extra: Record<string, unknown> = {}) { super(t(message)); }
}

let token: string | null = null;
let onExpired: () => void = () => {};
export const setToken = (t: string | null) => { token = t; };
let device: Record<string, string> = {};
export const setDevice = (h: Record<string, string>) => { device = h; };
let onTerms: () => void = () => {};
export const whenTerms = (fn: () => void) => { onTerms = fn; };
export const whenExpired = (fn: () => void) => { onExpired = fn; };

const offline = () => new ApiError(m("You seem to be offline. Check your connection and try again."), "offline");

async function send(path: string, method: string, body?: unknown, signal?: AbortSignal) {
  const res = await fetch(BASE + path, {
    method, signal, cache: "no-store",
    headers: { ...device, ...(body ? { "Content-Type": "application/json" } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(tidy(body)) : undefined,
  }).catch((e) => { throw e?.name === "AbortError" ? e : offline(); });
  if (res.ok) return res;
  const { error, code, ...extra } = await res.json().catch(() => ({}));
  if (res.status === 401 && code === "signin" && token) onExpired();
  if (code === "terms") onTerms();
  throw new ApiError(error || m("Something went wrong. Try again."), code || "server", res.status, extra);
}

export async function api<T = any>(path: string, method: "GET" | "POST" | "PATCH" | "DELETE" = "GET", body?: unknown): Promise<T> {
  return (await send(path, method, body)).json();
}

/** Reads a streamed reply. Resolves with the final event. */
export async function streamApi<T>(path: string, body: unknown, onText: (chunk: string) => void): Promise<T> {
  const res = await send(path, "POST", body);
  const reader = res.body!.pipeThrough(new TextDecoderStream() as any).getReader() as ReadableStreamDefaultReader<string>;
  let buffer = "";
  for (;;) {
    const { value, done } = await reader.read().catch(() => { throw offline(); });
    if (done) throw new ApiError(m("The connection dropped. Your message was saved. Try again."), "dropped");
    buffer += value;
    let cut: number;
    while ((cut = buffer.indexOf("\n\n")) >= 0) {
      const block = buffer.slice(0, cut);
      buffer = buffer.slice(cut + 2);
      const m = /^event: (\w+)\ndata: ([\s\S]*)$/.exec(block);
      if (!m) continue;
      const data = JSON.parse(m[2]);
      if (m[1] === "delta") onText(data.text);
      else if (m[1] === "done") return data;
      else if (m[1] === "error") { const { error, code, ...extra } = data; if (code === "terms") onTerms(); throw new ApiError(error, code, 200, extra); }
    }
  }
}
