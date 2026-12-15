import type { AuthState } from '../types/domain';

const SPOTIFY_AUTHORIZE_URL = 'https://accounts.spotify.com/authorize';
const SPOTIFY_TOKEN_URL = 'https://accounts.spotify.com/api/token';

const KEY_CLIENT_ID = 'soundcheck_byo_client_id';
const KEY_PKCE_VERIFIER = 'soundcheck_pkce_verifier';
const KEY_PKCE_STATE = 'soundcheck_pkce_state';
const KEY_TOKEN_BUNDLE = 'soundcheck_token_bundle';

export const SPOTIFY_SCOPES = [
  'user-read-private',
  'user-read-recently-played',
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

export function getSavedClientId(): string {
  try {
    const stored = localStorage.getItem(KEY_CLIENT_ID)?.trim();
    if (stored) return stored;
  } catch {
    // ignore storage failures
  }
  const envId = (import.meta.env?.VITE_SPOTIFY_CLIENT_ID as string | undefined)?.trim();
  return envId || '';
}

export function saveClientId(clientId: string): void {
  try {
    const clean = clientId.trim();
    if (clean) localStorage.setItem(KEY_CLIENT_ID, clean);
    else localStorage.removeItem(KEY_CLIENT_ID);
  } catch {
    // ignore
  }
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
  const clientId = getSavedClientId();
  try {
    const raw = sessionStorage.getItem(KEY_TOKEN_BUNDLE);
    if (raw) {
      const parsed = JSON.parse(raw) as {
        accessToken: string;
        refreshToken?: string;
        expiresAt: number;
      };
      if (parsed.accessToken && parsed.expiresAt > Date.now() + 15_000) {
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
  return { status: 'disconnected', clientId };
}

export function clearStoredAuth(): void {
  try {
    sessionStorage.removeItem(KEY_TOKEN_BUNDLE);
    sessionStorage.removeItem(KEY_PKCE_VERIFIER);
    sessionStorage.removeItem(KEY_PKCE_STATE);
  } catch {
    // ignore
  }
}

/**
 * Intercepts `?code=&state=` returned at app root (`https://brettadams.ca/soundcheck/` or `http://127.0.0.1:5173/`).
 * Exchanges the authorization code via PKCE and cleans the URL without reloading.
 */
export async function handleOAuthCallbackIfPresent(): Promise<AuthState | null> {
  if (typeof window === 'undefined') return null;
  const params = new URLSearchParams(window.location.search);
  const code = params.get('code');
  const state = params.get('state');
  const error = params.get('error');

  if (!code && !error) return null;

  // Clean query params from browser URL immediately
  const cleanUrl = `${window.location.pathname}${window.location.hash || '#/data'}`;
  window.history.replaceState({}, document.title, cleanUrl);

  const clientId = getSavedClientId();
  if (error) {
    return {
      status: 'error',
      clientId,
      errorMessage: `Spotify authorization returned: ${error}`,
    };
  }

  const expectedState = sessionStorage.getItem(KEY_PKCE_STATE);
  const verifier = sessionStorage.getItem(KEY_PKCE_VERIFIER);
  if (!expectedState || state !== expectedState || !verifier) {
    return {
      status: 'error',
      clientId,
      errorMessage: 'OAuth state verification failed. Please retry connecting from the Data Hub.',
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

    const resp = await fetch(SPOTIFY_TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
    });

    if (!resp.ok) {
      const txt = await resp.text();
      return {
        status: 'error',
        clientId,
        errorMessage: `Token exchange failed (HTTP ${resp.status}): ${txt.slice(0, 140)}`,
      };
    }

    const json = (await resp.json()) as {
      access_token: string;
      refresh_token?: string;
      expires_in: number;
    };

    const bundle = {
      accessToken: json.access_token,
      refreshToken: json.refresh_token,
      expiresAt: Date.now() + json.expires_in * 1000,
    };
    sessionStorage.setItem(KEY_TOKEN_BUNDLE, JSON.stringify(bundle));

    return {
      status: 'connected',
      clientId,
      ...bundle,
    };
  } catch (err) {
    return {
      status: 'error',
      clientId,
      errorMessage: err instanceof Error ? err.message : 'Network error during token exchange.',
    };
  }
}
