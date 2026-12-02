const API_BASE = import.meta.env.VITE_API_URL || '/api';

export const ACCESS_TOKEN_KEY = 'nutriforge_access_token';
export const REFRESH_TOKEN_KEY = 'nutriforge_refresh_token';
export const REMEMBER_ME_KEY = 'nutriforge_remember_me';

let refreshPromise = null;
let authFailureHandler = null;

export function setAuthFailureHandler(handler) {
  authFailureHandler = handler;
}

export function getAccessToken() {
  return localStorage.getItem(ACCESS_TOKEN_KEY) || sessionStorage.getItem(ACCESS_TOKEN_KEY);
}

export function getRefreshToken() {
  return localStorage.getItem(REFRESH_TOKEN_KEY) || sessionStorage.getItem(REFRESH_TOKEN_KEY);
}

export function getRememberMePreference() {
  const raw = localStorage.getItem(REMEMBER_ME_KEY);
  return raw === null ? true : raw === '1';
}

export function setTokens(accessToken, refreshToken, rememberMe = null) {
  const persist = rememberMe !== null ? Boolean(rememberMe) : getRememberMePreference();
  const primary = persist ? localStorage : sessionStorage;
  const secondary = persist ? sessionStorage : localStorage;

  localStorage.setItem(REMEMBER_ME_KEY, persist ? '1' : '0');

  // Clear opposite store so stale tokens never linger across storage tiers
  secondary.removeItem(ACCESS_TOKEN_KEY);
  secondary.removeItem(REFRESH_TOKEN_KEY);

  if (accessToken) primary.setItem(ACCESS_TOKEN_KEY, accessToken);
  if (refreshToken) primary.setItem(REFRESH_TOKEN_KEY, refreshToken);
}

export function clearAllBrowserSessionData() {
  try {
    localStorage.clear();
  } catch (e) {}
  try {
    sessionStorage.clear();
  } catch (e) {}
}

/** Decode JWT payload `exp` timestamp (ms) for proactive refresh scheduling only. */
export function getJwtExpiryMs(token) {
  if (!token || typeof token !== 'string') return null;
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
    const payload = JSON.parse(atob(padded));
    return typeof payload?.exp === 'number' ? payload.exp * 1000 : null;
  } catch {
    return null;
  }
}

export class ApiError extends Error {
  constructor(message, status, data = null) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.data = data;
    this.code = data?.code || null;
  }
}

async function parseErrorResponse(res) {
  const contentType = res.headers.get('content-type') || '';
  if (contentType.includes('application/json')) {
    try {
      const data = await res.json();
      const msg =
        typeof data?.detail === 'string'
          ? data.detail
          : data?.detail?.detail || data?.message || `Request failed (${res.status})`;
      return new ApiError(msg, res.status, data);
    } catch {
      return new ApiError(`Request failed (${res.status})`, res.status);
    }
  }
  return new ApiError(`Unexpected non-JSON response (${res.status})`, res.status);
}

export async function refreshAccessToken() {
  if (refreshPromise) {
    return refreshPromise;
  }

  refreshPromise = (async () => {
    const rt = getRefreshToken();
    const res = await fetch(`${API_BASE}/auth/refresh`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify(rt ? { refresh_token: rt } : {}),
    });

    if (!res.ok) {
      throw await parseErrorResponse(res);
    }

    const data = await res.json();
    if (!data?.access_token) {
      throw new ApiError('Malformed refresh response', 401);
    }
    setTokens(
      data.access_token,
      data.refresh_token || rt,
      typeof data.remember_me === 'boolean' ? data.remember_me : null
    );
    return data.access_token;
  })().finally(() => {
    refreshPromise = null;
  });

  return refreshPromise;
}

export async function apiRequest(path, options = {}) {
  const {
    method = 'GET',
    body,
    headers = {},
    skipAuth = false,
    _retried = false,
  } = options;

  const url = path.startsWith('http') ? path : `${API_BASE}${path}`;
  const reqHeaders = { ...headers };

  if (body !== undefined && !(body instanceof FormData)) {
    reqHeaders['Content-Type'] = reqHeaders['Content-Type'] || 'application/json';
  }

  if (!skipAuth) {
    let token = getAccessToken();
    const expMs = getJwtExpiryMs(token);
    const hasRefresh = Boolean(getRefreshToken());
    // Proactively refresh if token is missing or within 60s of expiry while refresh token exists
    if ((!token || (expMs && Date.now() >= expMs - 60_000)) && hasRefresh && !_retried) {
      try {
        token = await refreshAccessToken();
      } catch (err) {
        if (err?.status === 401 || err?.status === 403) {
          clearAllBrowserSessionData();
          if (authFailureHandler) authFailureHandler();
          throw err;
        }
      }
    }
    if (token) {
      reqHeaders['Authorization'] = `Bearer ${token}`;
    }
  }

  const res = await fetch(url, {
    method,
    headers: reqHeaders,
    credentials: 'include',
    body: body !== undefined && typeof body !== 'string' ? JSON.stringify(body) : body,
  });

  // Intercept 401 for protected routes and transparently refresh once
  if (res.status === 401 && !skipAuth && !_retried) {
    try {
      await refreshAccessToken();
      return apiRequest(path, { ...options, _retried: true });
    } catch (refreshErr) {
      // Only wipe tokens on definitive auth rejection; preserve tokens during transient server/network failures
      if (refreshErr?.status === 401 || refreshErr?.status === 403) {
        clearAllBrowserSessionData();
        if (authFailureHandler) {
          authFailureHandler();
        }
      }
      throw refreshErr;
    }
  }

  if (!res.ok) {
    throw await parseErrorResponse(res);
  }

  const contentType = res.headers.get('content-type') || '';
  if (!contentType.includes('application/json')) {
    throw new ApiError('Received non-JSON response from backend', res.status);
  }

  return res.json();
}

export { API_BASE };
