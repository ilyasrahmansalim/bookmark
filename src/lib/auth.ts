import type { AstroCookies } from 'astro';
import { getAllowedAdminEmails, type AppEnv } from './env';
import type { SessionPayload, SessionUser } from './types';

export const SESSION_COOKIE_NAME = 'ww_session';
export const OAUTH_STATE_COOKIE_NAME = 'ww_oauth_state';
export const OAUTH_NEXT_COOKIE_NAME = 'ww_oauth_next';

const SESSION_TTL_SECONDS = 60 * 60 * 24 * 7; // 7 days

const encoder = new TextEncoder();
const decoder = new TextDecoder();

function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(input: string): Uint8Array {
  const normalized = input.replace(/-/g, '+').replace(/_/g, '/');
  const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

async function importHmacKey(secret: string): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign', 'verify']
  );
}

export function generateRandomState(byteLength = 24): string {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  return toBase64Url(bytes);
}

export async function signSessionToken(
  user: SessionUser,
  secret: string
): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  const payload: SessionPayload = {
    user,
    iat: now,
    exp: now + SESSION_TTL_SECONDS,
  };
  const payloadB64 = toBase64Url(encoder.encode(JSON.stringify(payload)));
  const key = await importHmacKey(secret);
  const sigBuffer = await crypto.subtle.sign('HMAC', key, encoder.encode(payloadB64));
  const sigB64 = toBase64Url(new Uint8Array(sigBuffer));
  return `${payloadB64}.${sigB64}`;
}

export async function verifySessionToken(
  token: string,
  secret: string
): Promise<SessionPayload | null> {
  if (!token || !secret) return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;

  const [payloadB64, sigB64] = parts;
  if (!payloadB64 || !sigB64) return null;

  try {
    const key = await importHmacKey(secret);
    const sigBytes = fromBase64Url(sigB64);
    const valid = await crypto.subtle.verify(
      'HMAC',
      key,
      sigBytes.buffer as ArrayBuffer,
      encoder.encode(payloadB64)
    );
    if (!valid) return null;

    const payload = JSON.parse(
      decoder.decode(fromBase64Url(payloadB64))
    ) as SessionPayload;

    const now = Math.floor(Date.now() / 1000);
    if (!payload.exp || payload.exp < now || !payload.user?.email) {
      return null;
    }

    return payload;
  } catch {
    return null;
  }
}

export function isSecureCookieContext(request: Request): boolean {
  const url = new URL(request.url);
  const isLocalHttp =
    url.protocol === 'http:' &&
    (url.hostname === 'localhost' || url.hostname === '127.0.0.1');
  return !isLocalHttp;
}

export function setSessionCookie(
  cookies: AstroCookies,
  token: string,
  request: Request
): void {
  cookies.set(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    secure: isSecureCookieContext(request),
    sameSite: 'lax',
    path: '/',
    maxAge: SESSION_TTL_SECONDS,
  });
}

export function clearSessionCookie(cookies: AstroCookies, request: Request): void {
  cookies.delete(SESSION_COOKIE_NAME, {
    httpOnly: true,
    secure: isSecureCookieContext(request),
    sameSite: 'lax',
    path: '/',
  });
}

export async function getSessionUser(
  cookies: AstroCookies,
  env: AppEnv
): Promise<SessionUser | null> {
  if (!env.SESSION_SECRET) return null;
  const token = cookies.get(SESSION_COOKIE_NAME)?.value;
  if (!token) return null;

  const payload = await verifySessionToken(token, env.SESSION_SECRET);
  if (!payload) return null;

  const allowedEmails = getAllowedAdminEmails(env);
  if (
    allowedEmails.length > 0 &&
    !allowedEmails.includes(payload.user.email.toLowerCase())
  ) {
    return null;
  }

  return payload.user;
}

export function isOAuthConfigured(env: AppEnv): boolean {
  return Boolean(
    env.GOOGLE_CLIENT_ID &&
      env.GOOGLE_CLIENT_SECRET &&
      env.GOOGLE_REDIRECT_URI &&
      env.SESSION_SECRET &&
      env.ADMIN_EMAIL
  );
}

export function sanitizeNextPath(raw: string | null | undefined): string {
  if (!raw) return '/#bookmarks';
  if (raw.startsWith('/') && !raw.startsWith('//')) {
    return raw;
  }
  return '/#bookmarks';
}
