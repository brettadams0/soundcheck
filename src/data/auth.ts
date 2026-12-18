import type { AuthState } from '../types/domain';

const SPOTIFY_AUTHORIZE_URL = 'https://accounts.spotify.com/authorize';
const SPOTIFY_TOKEN_URL = 'https://accounts.spotify.com/api/token';

const KEY_CLIENT_ID = 'soundcheck_byo_client_id';
const KEY_PKCE_VERIFIER = 'soundcheck_pkce_verifier';
const KEY_PKCE_STATE = 'soundcheck_pkce_state';
const KEY_TOKEN_BUNDLE = 'soundcheck_token_bundle';

export interface StoredTokenBundle {
  accessToken: string;
  refreshToken?: string;
  expiresAt: number;
  clientId?: string;
}

export const SPOTIFY_SCOPES = [
  'user-read-private',
  'user-read-recently-played',
  'user-read-playback-position',
  'user-top-read',
  'user-library-read',
  'user-library-modify',
  'user-follow-read',
  'user-follow-modify',
  'playlist-read-private',
  'playlist-read-collaborative',
  'playlist-modify-private',
  'playlist-modify-public',
  'ugc-image-upload',
  'user-read-playback-state',
] as const;

export function getCanonicalRedirectUri(): string {
  if (typeof window === 'undefined') {
    return 'https://brettadams.ca/soundcheck/';
  }
  const { protocol, hostname, port, pathname } = window.location;
  // Spotify 2025/2026 policy forbids `localhost`; always normalize loopback to 127.0.0.1
  if (hostname === 'localhost' || hostname === '127.0.0.1') {
    const base = pathname.startsWith('/soundcheck') ? '/soundcheck/' : '/';
    return `http://127.0.0.1:${port || '5173'}${base}`;
  }
  const base = pathname.startsWith('/soundcheck') ? '/soundcheck/' : '/';
  return `${protocol}//${hostname}${port ? `:${port}` : ''}${base}`;
}

export function getEnvClientId(): string {
  return ((import.meta.env?.VITE_SPOTIFY_CLIENT_ID as string | undefined) ?? '').trim();
}

export function getByoClientId(): string {
  try {
    return localStorage.getItem(KEY_CLIENT_ID)?.trim() ?? '';
  } catch {
    return '';
  }
}

export function getSavedClientId(): string {
  return getByoClientId() || getEnvClientId();
}

export function saveClientId(clientId: string): void {
  try {
    const clean = clientId.trim();
    const envId = getEnvClientId();
    if (clean && clean !== envId) {
      localStorage.setItem(KEY_CLIENT_ID, clean);
    } else {
      localStorage.removeItem(KEY_CLIENT_ID);
    }
  } catch {
    // ignore storage failures
  }
}

export function saveTokenBundle(bundle: StoredTokenBundle): void {
  try {
    const serialized = JSON.stringify(bundle);
    localStorage.setItem(KEY_TOKEN_BUNDLE, serialized);
    sessionStorage.setItem(KEY_TOKEN_BUNDLE, serialized);
  } catch {
    // ignore storage failures
  }
}

export function needsTokenRefresh(auth: AuthState, bufferMs = 60_000): boolean {
  if (auth.status !== 'connected' || !auth.expiresAt) return false;
  return auth.expiresAt <= Date.now() + bufferMs;
}

function base64UrlEncode(bytes: Uint8Array): string {
  let binary = '';
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function generateCodeVerifier(length = 64): string {
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  return base64UrlEncode(bytes).slice(0, 96);
}

export async function generateCodeChallengeS256(verifier: string): Promise<string> {
  const data = new TextEncoder().encode(verifier);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return base64UrlEncode(new Uint8Array(digest));
}

export async function buildPkceAuthorizeUrl(clientId: string): Promise<{
  url: string;
  state: string;
  verifier: string;
}> {
  const verifier = generateCodeVerifier();
  const challenge = await generateCodeChallengeS256(verifier);
  const state = generateCodeVerifier(24);
  const redirectUri = getCanonicalRedirectUri();

  try {
    sessionStorage.setItem(KEY_PKCE_VERIFIER, verifier);
    sessionStorage.setItem(KEY_PKCE_STATE, state);
    localStorage.setItem(KEY_PKCE_VERIFIER, verifier);
    localStorage.setItem(KEY_PKCE_STATE, state);
  } catch {
    // ignore
  }

  const params = new URLSearchParams({
    response_type: 'code',
    client_id: clientId,
    scope: SPOTIFY_SCOPES.join(' '),
    redirect_uri: redirectUri,
    state,
    code_challenge_method: 'S256',
    code_challenge: challenge,
  });

  return {
    url: `${SPOTIFY_AUTHORIZE_URL}?${params.toString()}`,
    state,
    verifier,
  };
}

export async function startPkceLogin(clientId: string): Promise<void> {
  const clean = clientId.trim();
  if (!clean) throw new Error('Enter a valid Spotify Client ID first.');
  saveClientId(clean);
  const { url } = await buildPkceAuthorizeUrl(clean);
  window.location.assign(url);
}

export function loadStoredAuth(): AuthState {
  const savedClientId = getSavedClientId();
  try {
    const raw = localStorage.getItem(KEY_TOKEN_BUNDLE) ?? sessionStorage.getItem(KEY_TOKEN_BUNDLE);
    if (raw) {
      const parsed = JSON.parse(raw) as StoredTokenBundle;
      const clientId = parsed.clientId || savedClientId;
      const isFresh = Boolean(parsed.accessToken && parsed.expiresAt > Date.now() + 15_000);
      const canRefresh = Boolean(parsed.refreshToken && clientId);
      if (isFresh || canRefresh) {
        return {
          status: 'connected',
          clientId,
          accessToken: parsed.accessToken,
          refreshToken: parsed.refreshToken,
          expiresAt: parsed.expiresAt,
        };
      }
    }
  } catch {
    // ignore
  }
  return { status: 'disconnected', clientId: savedClientId };
}

export function clearStoredAuth(): void {
  try {
    localStorage.removeItem(KEY_TOKEN_BUNDLE);
    localStorage.removeItem(KEY_PKCE_VERIFIER);
    localStorage.removeItem(KEY_PKCE_STATE);
    sessionStorage.removeItem(KEY_TOKEN_BUNDLE);
    sessionStorage.removeItem(KEY_PKCE_VERIFIER);
    sessionStorage.removeItem(KEY_PKCE_STATE);
  } catch {
    // ignore
  }
}

/**
 * Exchanges a stored PKCE refresh_token for a fresh access_token (rotating refresh_token when Spotify sends one).
 */
export class ExpiredGrantError extends Error {}

export async function refreshAccessToken(
  refreshToken: string,
  clientId: string,
  fetchImpl?: typeof fetch,
): Promise<StoredTokenBundle> {
  const cleanRefresh = refreshToken.trim();
  const cleanClient = clientId.trim();
  if (!cleanRefresh || !cleanClient) {
    throw new Error('Missing refresh token or Spotify Client ID.');
  }

  const body = new URLSearchParams({
    client_id: cleanClient,
    grant_type: 'refresh_token',
    refresh_token: cleanRefresh,
  });

  const doFetch = fetchImpl ?? ((input: RequestInfo | URL, init?: RequestInit) => globalThis.fetch(input, init));
  const resp = await doFetch(SPOTIFY_TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
  });

  if (!resp.ok) {
    if (resp.status === 400 || resp.status === 401) {
      throw new ExpiredGrantError('Your Spotify session expired. Sign in again.');
    }
    throw new Error(`Spotify could not renew your session (HTTP ${resp.status}). Retry when connected.`);
  }

  const json = (await resp.json()) as {
    access_token: string;
    refresh_token?: string;
    expires_in: number;
  };

  const bundle: StoredTokenBundle = {
    accessToken: json.access_token,
    refreshToken: json.refresh_token || cleanRefresh,
    expiresAt: Date.now() + (json.expires_in || 3600) * 1000,
    clientId: cleanClient,
  };
  return bundle;
}

/**
 * Intercepts `?code=&state=` returned at app root (`https://brettadams.ca/soundcheck/` or `http://127.0.0.1:5173/`).
 * Exchanges the authorization code via PKCE and cleans the URL without reloading.
 */
export async function handleOAuthCallbackIfPresent(
  fetchImpl?: typeof fetch,
): Promise<AuthState | null> {
  if (typeof window === 'undefined') return null;
  const params = new URLSearchParams(window.location.search);
  const code = params.get('code');
  const state = params.get('state');
  const error = params.get('error');

  if (!code && !error) return null;

  // Clean query params from browser URL immediately
  const cleanUrl = `${window.location.pathname}${window.location.hash || '#/'}`;
  window.history.replaceState({}, document.title, cleanUrl);

  const clientId = getSavedClientId();
  if (error) {
    return {
      status: 'error',
      clientId,
      errorMessage:
        error === 'access_denied'
          ? 'Spotify sign-in was cancelled.'
          : 'Spotify did not complete authorization. Try again.',
    };
  }

  let expectedState: string | null = null;
  let verifier: string | null = null;
  try {
    expectedState = sessionStorage.getItem(KEY_PKCE_STATE) ?? localStorage.getItem(KEY_PKCE_STATE);
    verifier = sessionStorage.getItem(KEY_PKCE_VERIFIER) ?? localStorage.getItem(KEY_PKCE_VERIFIER);
    sessionStorage.removeItem(KEY_PKCE_STATE);
    sessionStorage.removeItem(KEY_PKCE_VERIFIER);
    localStorage.removeItem(KEY_PKCE_STATE);
    localStorage.removeItem(KEY_PKCE_VERIFIER);
  } catch {
    // ignore
  }

  if (!expectedState || state !== expectedState || !verifier) {
    return {
      status: 'error',
      clientId,
      errorMessage: 'Sign-in verification expired. Try signing in with Spotify again.',
    };
  }

  try {
    const body = new URLSearchParams({
      client_id: clientId,
      grant_type: 'authorization_code',
      code: code!,
      redirect_uri: getCanonicalRedirectUri(),
      code_verifier: verifier,
    });

    const doFetch = fetchImpl ?? ((input: RequestInfo | URL, init?: RequestInit) => globalThis.fetch(input, init));
    const resp = await doFetch(SPOTIFY_TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
    });

    if (!resp.ok) {
      return {
        status: 'error',
        clientId,
        errorMessage: `Spotify sign-in failed (HTTP ${resp.status}). Try again.`,
      };
    }

    const json = (await resp.json()) as {
      access_token: string;
      refresh_token?: string;
      expires_in: number;
    };

    const bundle: StoredTokenBundle = {
      accessToken: json.access_token,
      refreshToken: json.refresh_token,
      expiresAt: Date.now() + (json.expires_in || 3600) * 1000,
      clientId,
    };
    saveTokenBundle(bundle);

    return {
      status: 'connected',
      clientId,
      accessToken: bundle.accessToken,
      refreshToken: bundle.refreshToken,
      expiresAt: bundle.expiresAt,
    };
  } catch (err) {
    return {
      status: 'error',
      clientId,
      errorMessage: err instanceof Error ? err.message : 'Network error during token exchange.',
    };
  }
}
