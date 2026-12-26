import type { APIRoute } from 'astro';
import { getEnv } from '@/lib/env';
import { getSessionUser, isOAuthConfigured } from '@/lib/auth';

export const prerender = false;

export const GET: APIRoute = async ({ cookies, locals }) => {
  const env = getEnv(locals);
  const user = await getSessionUser(cookies, env);

  return new Response(
    JSON.stringify({
      authenticated: Boolean(user),
      user,
      configured: isOAuthConfigured(env),
    }),
    {
      status: 200,
      headers: {
        'Content-Type': 'application/json',
        'Cache-Control': 'no-store',
      },
    }
  );
};
