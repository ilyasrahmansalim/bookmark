import type { APIRoute } from 'astro';
import { getEnv } from '@/lib/env';
import { fetchAutomeCollection } from '@/lib/github';

export const prerender = false;

export const GET: APIRoute = async ({ request, locals }) => {
  const env = getEnv(locals);
  const url = new URL(request.url);
  const forceRefresh = url.searchParams.get('refresh') === '1';

  const data = await fetchAutomeCollection(env, forceRefresh);

  return new Response(JSON.stringify(data), {
    status: 200,
    headers: {
      'Content-Type': 'application/json',
      'Cache-Control': forceRefresh
        ? 'no-store'
        : 'public, max-age=180, s-maxage=300, stale-while-revalidate=600',
    },
  });
};
