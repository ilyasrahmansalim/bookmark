import type { APIRoute } from 'astro';
import { getAllowedAdminEmails, getEnv } from '@/lib/env';
import {
  isOAuthConfigured,
  isSecureCookieContext,
  OAUTH_NEXT_COOKIE_NAME,
  OAUTH_STATE_COOKIE_NAME,
  sanitizeNextPath,
  setSessionCookie,
  signSessionToken,
} from '@/lib/auth';

export const prerender = false;

interface GoogleTokenResponse {
  access_token?: string;
  id_token?: string;
  error?: string;
}

interface GoogleUserInfo {
  email?: string;
  email_verified?: boolean;
  name?: string;
  picture?: string;
}

export const GET: APIRoute = async ({ request, cookies, locals, redirect }) => {
  const env = getEnv(locals);

  if (!isOAuthConfigured(env)) {
    return redirect('/?auth_error=not_configured');
  }

  const url = new URL(request.url);
  const code = url.searchParams.get('code');
  const state = url.searchParams.get('state');
  const oauthError = url.searchParams.get('error');

  const storedState = cookies.get(OAUTH_STATE_COOKIE_NAME)?.value;
  const nextPath = sanitizeNextPath(cookies.get(OAUTH_NEXT_COOKIE_NAME)?.value);
  const secure = isSecureCookieContext(request);

  cookies.delete(OAUTH_STATE_COOKIE_NAME, {
    httpOnly: true,
    secure,
    sameSite: 'lax',
    path: '/',
  });
  cookies.delete(OAUTH_NEXT_COOKIE_NAME, {
    httpOnly: true,
    secure,
    sameSite: 'lax',
    path: '/',
  });

  if (oauthError) {
    return redirect('/?auth_error=cancelled');
  }

  if (!code || !state || !storedState || state !== storedState) {
    return redirect('/?auth_error=invalid_state');
  }

  try {
    const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code,
        client_id: env.GOOGLE_CLIENT_ID,
        client_secret: env.GOOGLE_CLIENT_SECRET,
        redirect_uri: env.GOOGLE_REDIRECT_URI,
        grant_type: 'authorization_code',
      }),
    });

    if (!tokenRes.ok) {
      return redirect('/?auth_error=token_exchange_failed');
    }

    const tokenData = (await tokenRes.json()) as GoogleTokenResponse;
    if (!tokenData.access_token) {
      return redirect('/?auth_error=token_exchange_failed');
    }

    const userRes = await fetch('https://openidconnect.googleapis.com/v1/userinfo', {
      headers: { Authorization: `Bearer ${tokenData.access_token}` },
    });

    if (!userRes.ok) {
      return redirect('/?auth_error=userinfo_failed');
    }

    const userInfo = (await userRes.json()) as GoogleUserInfo;
    const email = userInfo.email?.trim().toLowerCase();

    if (!email || !userInfo.email_verified) {
      return redirect('/?auth_error=unverified_email');
    }

    const allowedEmails = getAllowedAdminEmails(env);
    if (!allowedEmails.includes(email)) {
      return redirect('/?auth_error=unauthorized');
    }

    const sessionToken = await signSessionToken(
      {
        email,
        name: userInfo.name?.trim() || email,
        picture: userInfo.picture,
      },
      env.SESSION_SECRET
    );

    setSessionCookie(cookies, sessionToken, request);
    return redirect(nextPath);
  } catch {
    return redirect('/?auth_error=unexpected');
  }
};
