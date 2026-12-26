import type { APIRoute } from 'astro';
import { getEnv } from '@/lib/env';
import {
  generateRandomState,
  isOAuthConfigured,
  isSecureCookieContext,
  OAUTH_NEXT_COOKIE_NAME,
  OAUTH_STATE_COOKIE_NAME,
  sanitizeNextPath,
} from '@/lib/auth';

export const prerender = false;

export const GET: APIRoute = async ({ request, cookies, locals, redirect }) => {
  const env = getEnv(locals);

  if (!isOAuthConfigured(env)) {
    return redirect('/?auth_error=not_configured');
  }

  const url = new URL(request.url);
  const nextPath = sanitizeNextPath(url.searchParams.get('next'));
  const state = generateRandomState();
  const secure = isSecureCookieContext(request);

  cookies.set(OAUTH_STATE_COOKIE_NAME, state, {
    httpOnly: true,
    secure,
    sameSite: 'lax',
    path: '/',
    maxAge: 60 * 10,
  });

  cookies.set(OAUTH_NEXT_COOKIE_NAME, nextPath, {
    httpOnly: true,
    secure,
    sameSite: 'lax',
    path: '/',
    maxAge: 60 * 10,
  });

  const googleAuthUrl = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  googleAuthUrl.searchParams.set('client_id', env.GOOGLE_CLIENT_ID);
  googleAuthUrl.searchParams.set('redirect_uri', env.GOOGLE_REDIRECT_URI);
  googleAuthUrl.searchParams.set('response_type', 'code');
  googleAuthUrl.searchParams.set('scope', 'openid email profile');
  googleAuthUrl.searchParams.set('state', state);
  googleAuthUrl.searchParams.set('prompt', 'select_account');

  return redirect(googleAuthUrl.toString());
};
