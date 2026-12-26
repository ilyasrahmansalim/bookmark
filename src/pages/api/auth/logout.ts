import type { APIRoute } from 'astro';
import { clearSessionCookie } from '@/lib/auth';

export const prerender = false;

export const POST: APIRoute = async ({ cookies, request }) => {
  clearSessionCookie(cookies, request);
  return new Response(JSON.stringify({ ok: true }), {
    status: 200,
    headers: {
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store',
    },
  });
};

export const GET: APIRoute = async ({ cookies, request, redirect }) => {
  clearSessionCookie(cookies, request);
  return redirect('/');
};
