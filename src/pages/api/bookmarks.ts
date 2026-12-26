import type { APIRoute } from 'astro';
import localBookmarks from '@/data/bookmarks.json';
import { getEnv } from '@/lib/env';
import { getSessionUser } from '@/lib/auth';
import { fetchBookmarksFromGitHub, saveBookmarksToGitHub } from '@/lib/github';
import type { BookmarkInput, BookmarkItem } from '@/lib/types';

export const prerender = false;

function jsonResponse(body: unknown, status = 200, cacheControl = 'no-store'): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json',
      'Cache-Control': cacheControl,
    },
  });
}

function slugifyId(title: string): string {
  const base = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 42);
  const suffix = Math.random().toString(36).slice(2, 6);
  return `${base || 'bookmark'}-${suffix}`;
}

function validateBookmarkInput(input: unknown): {
  valid: true;
  data: BookmarkInput;
} | {
  valid: false;
  error: string;
} {
  if (!input || typeof input !== 'object') {
    return { valid: false, error: 'Payload tidak valid.' };
  }

  const raw = input as Record<string, unknown>;
  const title = typeof raw.title === 'string' ? raw.title.trim() : '';
  const urlStr = typeof raw.url === 'string' ? raw.url.trim() : '';
  const note = typeof raw.note === 'string' ? raw.note.trim() : '';
  const thumbnail = typeof raw.thumbnail === 'string' ? raw.thumbnail.trim() : '';

  if (!title || title.length > 120) {
    return { valid: false, error: 'Judul wajib diisi (maksimal 120 karakter).' };
  }

  let normalizedUrl: string;
  try {
    const parsed = new URL(urlStr);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return { valid: false, error: 'URL harus diawali http:// atau https://.' };
    }
    normalizedUrl = parsed.toString();
  } catch {
    return { valid: false, error: 'Format URL tidak valid.' };
  }

  if (!note || note.length > 500) {
    return { valid: false, error: 'Catatan singkat wajib diisi (maksimal 500 karakter).' };
  }

  const tagsRaw = Array.isArray(raw.tags)
    ? raw.tags
    : typeof raw.tags === 'string'
      ? raw.tags.split(',')
      : [];

  const tags = Array.from(
    new Set(
      tagsRaw
        .map((t) => (typeof t === 'string' ? t.trim() : ''))
        .filter((t) => t.length > 0 && t.length <= 28)
    )
  ).slice(0, 6);

  if (tags.length === 0) {
    return { valid: false, error: 'Minimal satu kategori/tag harus diisi.' };
  }

  let normalizedThumbnail: string | undefined;
  if (thumbnail) {
    try {
      const parsedThumb = new URL(thumbnail);
      if (parsedThumb.protocol === 'http:' || parsedThumb.protocol === 'https:') {
        normalizedThumbnail = parsedThumb.toString();
      }
    } catch {
      return { valid: false, error: 'URL thumbnail tidak valid.' };
    }
  }

  return {
    valid: true,
    data: {
      id: typeof raw.id === 'string' ? raw.id.trim() : undefined,
      title,
      url: normalizedUrl,
      tags,
      note,
      thumbnail: normalizedThumbnail,
    },
  };
}

export const GET: APIRoute = async ({ locals }) => {
  const env = getEnv(locals);

  try {
    const remote = await fetchBookmarksFromGitHub(env);
    if (remote) {
      return jsonResponse(
        {
          items: remote.items,
          source: 'github',
        },
        200,
        'public, max-age=30, stale-while-revalidate=120'
      );
    }
  } catch {
    // Fallback to bundled static bookmarks.json
  }

  return jsonResponse(
    {
      items: localBookmarks as BookmarkItem[],
      source: 'local',
    },
    200,
    'public, max-age=60'
  );
};

export const POST: APIRoute = async ({ request, cookies, locals }) => {
  const env = getEnv(locals);
  const user = await getSessionUser(cookies, env);
  if (!user) {
    return jsonResponse({ error: 'Unauthorized. Silakan login sebagai admin.' }, 401);
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ error: 'Body JSON tidak valid.' }, 400);
  }

  const check = validateBookmarkInput(body);
  if (!check.valid) {
    return jsonResponse({ error: check.error }, 400);
  }

  try {
    const remote = await fetchBookmarksFromGitHub(env);
    const currentItems = remote?.items ?? (localBookmarks as BookmarkItem[]);

    const newBookmark: BookmarkItem = {
      id: slugifyId(check.data.title),
      title: check.data.title,
      url: check.data.url,
      tags: check.data.tags,
      note: check.data.note,
      ...(check.data.thumbnail ? { thumbnail: check.data.thumbnail } : {}),
      addedAt: new Date().toISOString(),
    };

    const updatedItems = [newBookmark, ...currentItems];
    const result = await saveBookmarksToGitHub(
      env,
      updatedItems,
      `bookmark: add "${newBookmark.title}"`,
      remote?.sha
    );

    return jsonResponse({
      ok: true,
      bookmark: newBookmark,
      items: updatedItems,
      commitUrl: result.commitUrl,
    }, 201);
  } catch (error) {
    return jsonResponse(
      {
        error:
          error instanceof Error
            ? error.message
            : 'Gagal menyimpan bookmark ke GitHub.',
      },
      500
    );
  }
};

export const PUT: APIRoute = async ({ request, cookies, locals }) => {
  const env = getEnv(locals);
  const user = await getSessionUser(cookies, env);
  if (!user) {
    return jsonResponse({ error: 'Unauthorized. Silakan login sebagai admin.' }, 401);
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ error: 'Body JSON tidak valid.' }, 400);
  }

  const check = validateBookmarkInput(body);
  if (!check.valid || !check.data.id) {
    return jsonResponse(
      { error: !check.valid ? check.error : 'ID bookmark wajib disertakan.' },
      400
    );
  }

  try {
    const remote = await fetchBookmarksFromGitHub(env);
    const currentItems = remote?.items ?? (localBookmarks as BookmarkItem[]);
    const index = currentItems.findIndex((item) => item.id === check.data.id);

    if (index === -1) {
      return jsonResponse({ error: 'Bookmark tidak ditemukan.' }, 404);
    }

    const updatedBookmark: BookmarkItem = {
      ...currentItems[index],
      title: check.data.title,
      url: check.data.url,
      tags: check.data.tags,
      note: check.data.note,
      thumbnail: check.data.thumbnail || undefined,
      updatedAt: new Date().toISOString(),
    };

    const updatedItems = [...currentItems];
    updatedItems[index] = updatedBookmark;

    const result = await saveBookmarksToGitHub(
      env,
      updatedItems,
      `bookmark: update "${updatedBookmark.title}"`,
      remote?.sha
    );

    return jsonResponse({
      ok: true,
      bookmark: updatedBookmark,
      items: updatedItems,
      commitUrl: result.commitUrl,
    });
  } catch (error) {
    return jsonResponse(
      {
        error:
          error instanceof Error
            ? error.message
            : 'Gagal memperbarui bookmark di GitHub.',
      },
      500
    );
  }
};

export const DELETE: APIRoute = async ({ request, cookies, locals }) => {
  const env = getEnv(locals);
  const user = await getSessionUser(cookies, env);
  if (!user) {
    return jsonResponse({ error: 'Unauthorized. Silakan login sebagai admin.' }, 401);
  }

  const url = new URL(request.url);
  let id = url.searchParams.get('id')?.trim() ?? '';

  if (!id) {
    try {
      const body = (await request.json()) as { id?: string };
      id = typeof body.id === 'string' ? body.id.trim() : '';
    } catch {
      // ignore
    }
  }

  if (!id) {
    return jsonResponse({ error: 'ID bookmark wajib disertakan.' }, 400);
  }

  try {
    const remote = await fetchBookmarksFromGitHub(env);
    const currentItems = remote?.items ?? (localBookmarks as BookmarkItem[]);
    const target = currentItems.find((item) => item.id === id);

    if (!target) {
      return jsonResponse({ error: 'Bookmark tidak ditemukan.' }, 404);
    }

    const updatedItems = currentItems.filter((item) => item.id !== id);
    const result = await saveBookmarksToGitHub(
      env,
      updatedItems,
      `bookmark: remove "${target.title}"`,
      remote?.sha
    );

    return jsonResponse({
      ok: true,
      deletedId: id,
      items: updatedItems,
      commitUrl: result.commitUrl,
    });
  } catch (error) {
    return jsonResponse(
      {
        error:
          error instanceof Error
            ? error.message
            : 'Gagal menghapus bookmark di GitHub.',
      },
      500
    );
  }
};
