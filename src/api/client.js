const API_BASE = import.meta.env.VITE_API_URL || '/api';

export const ACCESS_TOKEN_KEY = 'nutriforge_access_token';
export const REFRESH_TOKEN_KEY = 'nutriforge_refresh_token';

let refreshPromise = null;
let authFailureHandler = null;

export function setAuthFailureHandler(handler) {
  authFailureHandler = handler;
}

export function getAccessToken() {
  return localStorage.getItem(ACCESS_TOKEN_KEY);
}

export function getRefreshToken() {
  return localStorage.getItem(REFRESH_TOKEN_KEY);
}

export function setTokens(accessToken, refreshToken) {
  if (accessToken) localStorage.setItem(ACCESS_TOKEN_KEY, accessToken);
  if (refreshToken) localStorage.setItem(REFRESH_TOKEN_KEY, refreshToken);
}

export function clearAllBrowserSessionData() {
  try {
    localStorage.clear();
  } catch (e) {}
  try {
    sessionStorage.clear();
  } catch (e) {}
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

async function refreshAccessToken() {
  const rt = getRefreshToken();
  if (!rt) {
    throw new ApiError('No refresh token available', 401);
  }

  const res = await fetch(`${API_BASE}/auth/refresh`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ refresh_token: rt }),
  });

  if (!res.ok) {
    throw await parseErrorResponse(res);
  }

  const data = await res.json();
  if (!data?.access_token) {
    throw new ApiError('Malformed refresh response', 401);
  }
  setTokens(data.access_token, data.refresh_token || rt);
  return data.access_token;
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
    const token = getAccessToken();
    if (token) {
      reqHeaders['Authorization'] = `Bearer ${token}`;
    }
  }

  const res = await fetch(url, {
    method,
    headers: reqHeaders,
    body: body !== undefined && typeof body !== 'string' ? JSON.stringify(body) : body,
  });

  // Intercept 401 for protected routes and transparently refresh once
  if (res.status === 401 && !skipAuth && !_retried) {
    const rt = getRefreshToken();
    if (rt) {
      try {
        if (!refreshPromise) {
          refreshPromise = refreshAccessToken().finally(() => {
            refreshPromise = null;
          });
        }
        await refreshPromise;
        return apiRequest(path, { ...options, _retried: true });
      } catch (refreshErr) {
        clearAllBrowserSessionData();
        if (authFailureHandler) {
          authFailureHandler();
        }
        throw refreshErr;
      }
    } else {
      clearAllBrowserSessionData();
      if (authFailureHandler) {
        authFailureHandler();
      }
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
