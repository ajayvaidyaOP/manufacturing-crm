// Thin fetch wrapper. The API uses bearer tokens (not cookies), so there is no CSRF surface.
const TOKEN_KEY = 'cdi-crm.token';

// Preview iframes can block or partition localStorage, so fall back to
// sessionStorage (survives reloads in the same tab) and finally to memory.
const storage = {
  get: (): string | null => {
    try {
      return localStorage.getItem(TOKEN_KEY);
    } catch {
      try {
        return sessionStorage.getItem(TOKEN_KEY);
      } catch {
        return null;
      }
    }
  },
  set: (value: string | null) => {
    try {
      if (value) localStorage.setItem(TOKEN_KEY, value);
      else {
        localStorage.removeItem(TOKEN_KEY);
        try { sessionStorage.removeItem(TOKEN_KEY); } catch { /* ignore */ }
      }
    } catch {
      try {
        if (value) sessionStorage.setItem(TOKEN_KEY, value);
        else sessionStorage.removeItem(TOKEN_KEY);
      } catch {
        /* storage fully blocked: memory-only session */
      }
    }
  },
};

let token = storage.get();

export const getToken = () => token;
export function setToken(value: string | null) {
  token = value;
  storage.set(value);
}

export class ApiError extends Error {
  status: number;
  details: Record<string, string>;
  constructor(status: number, message: string, details: Record<string, string> = {}) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

export type Params = Record<string, string | number | boolean | null | undefined>;

export function withParams(path: string, params?: Params) {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params ?? {})) {
    if (value !== undefined && value !== null && value !== '') search.set(key, String(value));
  }
  const query = search.toString();
  return query ? `${path}${path.includes('?') ? '&' : '?'}${query}` : path;
}

async function send(path: string, init: RequestInit) {
  const tokenAtSend = token;
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      ...init,
      credentials: 'same-origin',
      // Send the token via Authorization AND X-Auth-Token (plus the crm_token
      // cookie set at login): some cloud preview proxies strip Authorization
      // headers, which silently broke every authenticated call from the preview.
      headers: { ...(tokenAtSend && !path.startsWith('/auth/login') ? { Authorization: `Bearer ${tokenAtSend}`, 'X-Auth-Token': tokenAtSend } : {}), ...init.headers },
    });
  } catch {
    throw new ApiError(0, 'Cannot reach the server. Check your connection.');
  }
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    // Only expire the session when the token this request used is still current.
    // A request started before a fresh sign-in (e.g. /auth/me with a previous,
    // invalidated token) may resolve 401 after login — it must not wipe the
    // brand-new session.
    if (res.status === 401 && tokenAtSend && token === tokenAtSend && !path.startsWith('/auth/login')) {
      setToken(null);
      window.dispatchEvent(new Event('auth:expired'));
    }
    throw new ApiError(res.status, body.error ?? `Request failed (${res.status})`, body.details);
  }
  return res;
}

export async function api<T = any>(path: string, options: { method?: string; body?: unknown; params?: Params } = {}): Promise<T> {
  const res = await send(withParams(path, options.params), {
    method: options.method ?? 'GET',
    headers: options.body === undefined ? {} : { 'Content-Type': 'application/json' },
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  });
  return (res.status === 204 ? undefined : await res.json()) as T;
}

/** Downloads need the Authorization header, so fetch first and then hand the blob to the browser. */
export async function download(path: string, fallbackName: string) {
  const res = await send(path, {});
  const name = /filename="([^"]+)"/.exec(res.headers.get('content-disposition') ?? '')?.[1] ?? fallbackName;
  const url = URL.createObjectURL(await res.blob());
  const link = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5_000);
}

/** Opens a generated PDF in a new tab. Fetched with the auth header — a plain link would not carry it. */
export async function viewPdf(path: string) {
  const res = await send(path, {});
  const url = URL.createObjectURL(await res.blob());
  window.open(url, '_blank');
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}
