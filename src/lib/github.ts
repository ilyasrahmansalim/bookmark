import type { AppEnv } from './env';
import type { AutomeItem, AutomeResponse, BookmarkItem } from './types';

const GITHUB_API_BASE = 'https://api.github.com';
const AUTOME_CACHE_TTL_MS = 5 * 60 * 1000;

interface CachedAutome {
  key: string;
  expiresAt: number;
  data: AutomeResponse;
}

let automeCache: CachedAutome | null = null;

export function encodeUtf8ToBase64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

export function decodeBase64ToUtf8(base64: string): string {
  const clean = base64.replace(/\s+/g, '');
  const binary = atob(clean);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder().decode(bytes);
}

export function parseRepoSlug(slug: string): { owner: string; repo: string } | null {
  const trimmed = slug.trim().replace(/^https?:\/\/github\.com\//i, '').replace(/\.git$/i, '');
  const parts = trimmed.split('/').filter(Boolean);
  if (parts.length !== 2) return null;
  return { owner: parts[0], repo: parts[1] };
}

async function githubFetch(
  path: string,
  token?: string,
  init: RequestInit = {}
): Promise<Response> {
  const headers = new Headers(init.headers);
  headers.set('Accept', 'application/vnd.github+json');
  headers.set('X-GitHub-Api-Version', '2022-11-28');
  headers.set('User-Agent', 'wonderweb-bookmark-app');
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  if (init.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  return fetch(`${GITHUB_API_BASE}${path}`, {
    ...init,
    headers,
  });
}

interface GitHubContentFile {
  name: string;
  path: string;
  sha: string;
  type: 'file' | 'dir' | 'symlink' | 'submodule';
  html_url: string;
  content?: string;
  encoding?: string;
}

export async function fetchBookmarksFromGitHub(
  env: AppEnv
): Promise<{ items: BookmarkItem[]; sha: string } | null> {
  const parsed = parseRepoSlug(env.GITHUB_REPO_BOOKMARKS);
  if (!parsed) return null;

  const encodedPath = env.GITHUB_BOOKMARKS_PATH.split('/')
    .map(encodeURIComponent)
    .join('/');
  const branch = encodeURIComponent(env.GITHUB_BOOKMARKS_BRANCH);

  const res = await githubFetch(
    `/repos/${parsed.owner}/${parsed.repo}/contents/${encodedPath}?ref=${branch}`,
    env.GITHUB_TOKEN || undefined
  );

  if (!res.ok) {
    return null;
  }

  const data = (await res.json()) as GitHubContentFile;
  if (!data.content) return null;

  const raw = decodeBase64ToUtf8(data.content);
  const items = JSON.parse(raw) as BookmarkItem[];
  return {
    items: Array.isArray(items) ? items : [],
    sha: data.sha,
  };
}

export async function saveBookmarksToGitHub(
  env: AppEnv,
  items: BookmarkItem[],
  commitMessage: string,
  existingSha?: string
): Promise<{ commitUrl?: string; sha?: string }> {
  const parsed = parseRepoSlug(env.GITHUB_REPO_BOOKMARKS);
  if (!parsed || !env.GITHUB_TOKEN) {
    throw new Error(
      'GITHUB_REPO_BOOKMARKS atau GITHUB_TOKEN belum dikonfigurasi di environment variables.'
    );
  }

  let sha = existingSha;
  if (!sha) {
    const current = await fetchBookmarksFromGitHub(env);
    sha = current?.sha;
  }

  const encodedPath = env.GITHUB_BOOKMARKS_PATH.split('/')
    .map(encodeURIComponent)
    .join('/');

  const payload: Record<string, string> = {
    message: commitMessage,
    content: encodeUtf8ToBase64(`${JSON.stringify(items, null, 2)}\n`),
    branch: env.GITHUB_BOOKMARKS_BRANCH,
  };

  if (sha) {
    payload.sha = sha;
  }

  const res = await githubFetch(
    `/repos/${parsed.owner}/${parsed.repo}/contents/${encodedPath}`,
    env.GITHUB_TOKEN,
    {
      method: 'PUT',
      body: JSON.stringify(payload),
    }
  );

  if (!res.ok) {
    const errBody = await res.text();
    throw new Error(`GitHub API gagal menyimpan perubahan (${res.status}): ${errBody.slice(0, 200)}`);
  }

  const result = (await res.json()) as {
    commit?: { html_url?: string; sha?: string };
  };

  return {
    commitUrl: result.commit?.html_url,
    sha: result.commit?.sha,
  };
}

const IGNORED_ROOT_ENTRIES = new Set([
  '.github',
  '.gitignore',
  '.gitattributes',
  '.editorconfig',
  '.env',
  '.env.example',
  'license',
  'license.md',
  'package-lock.json',
  'pnpm-lock.yaml',
  'yarn.lock',
  'node_modules',
  '.ds_store',
]);

function humanizeName(raw: string): string {
  const base = raw.replace(/\.[^.]+$/, '');
  return base
    .replace(/[-_]+/g, ' ')
    .replace(/\b\w/g, (char) => char.toUpperCase());
}

function classifyEntry(
  name: string,
  entryType: string
): { type: AutomeItem['type']; category: string } {
  const lower = name.toLowerCase();
  if (entryType === 'dir') {
    if (lower.includes('workflow') || lower.includes('n8n') || lower.includes('flow')) {
      return { type: 'workflow', category: 'Workflow' };
    }
    if (lower.includes('script') || lower.includes('cli') || lower.includes('bot')) {
      return { type: 'script', category: 'Script' };
    }
    if (lower.includes('doc') || lower.includes('guide')) {
      return { type: 'doc', category: 'Dokumentasi' };
    }
    return { type: 'folder', category: 'Modul Otomasi' };
  }

  if (lower.endsWith('.json') || lower.endsWith('.yml') || lower.endsWith('.yaml')) {
    return { type: 'workflow', category: 'Workflow / Config' };
  }
  if (
    lower.endsWith('.sh') ||
    lower.endsWith('.py') ||
    lower.endsWith('.ts') ||
    lower.endsWith('.js') ||
    lower.endsWith('.mjs')
  ) {
    return { type: 'script', category: 'Script' };
  }
  if (lower.endsWith('.md')) {
    return { type: 'doc', category: 'Dokumentasi' };
  }
  return { type: 'config', category: 'Konfigurasi' };
}

function extractFirstParagraphFromMarkdown(md: string): string {
  const lines = md
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.startsWith('#') && !line.startsWith('![') && !line.startsWith('[![') && !line.startsWith('---'));

  const first = lines.find((line) => !line.startsWith('```') && !line.startsWith('>'));
  if (!first) return '';
  return first
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/[*_`]/g, '')
    .slice(0, 180);
}

function parseReadmeBulletDescriptions(md: string): Map<string, string> {
  const map = new Map<string, string>();
  const lines = md.split('\n');
  const bulletRegex = /^[-*]\s+(?:\[([^\]]+)\]\(([^)]+)\)|`([^`]+)`|\*\*([^*]+)\*\*)\s*[:—-]\s*(.+)$/;

  for (const line of lines) {
    const match = line.trim().match(bulletRegex);
    if (!match) continue;
    const rawKey = (match[2] || match[1] || match[3] || match[4] || '')
      .replace(/^\.?\//, '')
      .replace(/\/$/, '')
      .toLowerCase();
    const desc = match[5]?.trim();
    if (rawKey && desc) {
      map.set(rawKey, desc.replace(/[*_`]/g, '').slice(0, 180));
    }
  }
  return map;
}

export async function fetchAutomeCollection(
  env: AppEnv,
  forceRefresh = false
): Promise<AutomeResponse> {
  const slug = env.GITHUB_REPO_AUTOME.trim();
  const now = Date.now();

  if (!slug) {
    return {
      repo: '',
      repoUrl: '',
      repoDescription: '',
      defaultBranch: 'main',
      items: [],
      source: 'unconfigured',
      message: 'Set variabel GITHUB_REPO_AUTOME (misal: username/autome) di .env untuk memuat koleksi otomasi secara otomatis.',
      fetchedAt: new Date(now).toISOString(),
    };
  }

  const parsed = parseRepoSlug(slug);
  if (!parsed) {
    return {
      repo: slug,
      repoUrl: '',
      repoDescription: '',
      defaultBranch: 'main',
      items: [],
      source: 'error',
      message: 'Format GITHUB_REPO_AUTOME harus berupa "owner/repo".',
      fetchedAt: new Date(now).toISOString(),
    };
  }

  const cacheKey = `${parsed.owner}/${parsed.repo}`;
  if (!forceRefresh && automeCache && automeCache.key === cacheKey && automeCache.expiresAt > now) {
    return automeCache.data;
  }

  const repoUrl = `https://github.com/${parsed.owner}/${parsed.repo}`;

  try {
    const [repoRes, contentsRes] = await Promise.all([
      githubFetch(`/repos/${parsed.owner}/${parsed.repo}`, env.GITHUB_TOKEN || undefined),
      githubFetch(`/repos/${parsed.owner}/${parsed.repo}/contents`, env.GITHUB_TOKEN || undefined),
    ]);

    if (!repoRes.ok || !contentsRes.ok) {
      const status = !repoRes.ok ? repoRes.status : contentsRes.status;
      return {
        repo: cacheKey,
        repoUrl,
        repoDescription: '',
        defaultBranch: 'main',
        items: [],
        source: 'error',
        message:
          status === 404
            ? 'Repositori tidak ditemukan atau bersifat private. Pastikan GITHUB_TOKEN memiliki izin Contents: Read-only.'
            : `Gagal memuat repositori dari GitHub API (HTTP ${status}).`,
        fetchedAt: new Date(now).toISOString(),
      };
    }

    const repoMeta = (await repoRes.json()) as {
      description?: string;
      default_branch?: string;
      pushed_at?: string;
    };
    const rootEntries = (await contentsRes.json()) as GitHubContentFile[];

    const readmeEntry = rootEntries.find(
      (entry) => entry.type === 'file' && entry.name.toLowerCase() === 'readme.md'
    );

    let readmeDescriptions = new Map<string, string>();
    if (readmeEntry) {
      const readmeRes = await githubFetch(
        `/repos/${parsed.owner}/${parsed.repo}/contents/${encodeURIComponent(readmeEntry.path)}`,
        env.GITHUB_TOKEN || undefined
      );
      if (readmeRes.ok) {
        const readmeFile = (await readmeRes.json()) as GitHubContentFile;
        if (readmeFile.content) {
          readmeDescriptions = parseReadmeBulletDescriptions(
            decodeBase64ToUtf8(readmeFile.content)
          );
        }
      }
    }

    const filteredEntries = rootEntries
      .filter((entry) => {
        const lower = entry.name.toLowerCase();
        if (lower === 'readme.md') return false;
        if (IGNORED_ROOT_ENTRIES.has(lower)) return false;
        if (lower.startsWith('.')) return false;
        return true;
      })
      .slice(0, 24);

    const items: AutomeItem[] = await Promise.all(
      filteredEntries.map(async (entry): Promise<AutomeItem> => {
        const { type, category } = classifyEntry(entry.name, entry.type);
        let description =
          readmeDescriptions.get(entry.path.toLowerCase()) ||
          readmeDescriptions.get(entry.name.toLowerCase()) ||
          '';
        let status: string | undefined;
        let fileCount: number | undefined;

        if (entry.type === 'dir') {
          try {
            const dirRes = await githubFetch(
              `/repos/${parsed.owner}/${parsed.repo}/contents/${entry.path
                .split('/')
                .map(encodeURIComponent)
                .join('/')}`,
              env.GITHUB_TOKEN || undefined
            );
            if (dirRes.ok) {
              const children = (await dirRes.json()) as GitHubContentFile[];
              if (Array.isArray(children)) {
                fileCount = children.length;
                const childReadme = children.find(
                  (c) => c.type === 'file' && c.name.toLowerCase() === 'readme.md'
                );
                const childMeta = children.find(
                  (c) =>
                    c.type === 'file' &&
                    (c.name.toLowerCase() === 'meta.json' || c.name.toLowerCase() === 'autome.json')
                );

                if (childMeta) {
                  const metaRes = await githubFetch(
                    `/repos/${parsed.owner}/${parsed.repo}/contents/${childMeta.path
                      .split('/')
                      .map(encodeURIComponent)
                      .join('/')}`,
                    env.GITHUB_TOKEN || undefined
                  );
                  if (metaRes.ok) {
                    const metaFile = (await metaRes.json()) as GitHubContentFile;
                    if (metaFile.content) {
                      const parsedMeta = JSON.parse(
                        decodeBase64ToUtf8(metaFile.content)
                      ) as { description?: string; status?: string };
                      if (parsedMeta.description) description = parsedMeta.description;
                      if (parsedMeta.status) status = parsedMeta.status;
                    }
                  }
                } else if (childReadme && !description) {
                  const mdRes = await githubFetch(
                    `/repos/${parsed.owner}/${parsed.repo}/contents/${childReadme.path
                      .split('/')
                      .map(encodeURIComponent)
                      .join('/')}`,
                    env.GITHUB_TOKEN || undefined
                  );
                  if (mdRes.ok) {
                    const mdFile = (await mdRes.json()) as GitHubContentFile;
                    if (mdFile.content) {
                      description = extractFirstParagraphFromMarkdown(
                        decodeBase64ToUtf8(mdFile.content)
                      );
                    }
                  }
                }
              }
            }
          } catch {
            // Keep graceful fallback metadata
          }
        }

        if (!description) {
          description =
            entry.type === 'dir'
              ? `Direktori otomasi ${entry.name}${fileCount ? ` (${fileCount} file)` : ''} di repositori ${parsed.repo}.`
              : `Berkas ${category.toLowerCase()} di jalur /${entry.path}.`;
        }

        return {
          id: entry.sha || entry.path,
          name: humanizeName(entry.name),
          path: entry.path,
          type,
          category,
          description,
          status: status || (entry.type === 'dir' ? 'Aktif' : 'Tersedia'),
          htmlUrl: entry.html_url,
          fileCount,
          updatedAt: repoMeta.pushed_at,
        };
      })
    );

    const response: AutomeResponse = {
      repo: cacheKey,
      repoUrl,
      repoDescription:
        repoMeta.description ||
        'Koleksi workflow, skrip, dan dokumentasi otomasi personal.',
      defaultBranch: repoMeta.default_branch || 'main',
      items,
      source: 'github',
      fetchedAt: new Date(now).toISOString(),
    };

    automeCache = {
      key: cacheKey,
      expiresAt: now + AUTOME_CACHE_TTL_MS,
      data: response,
    };

    return response;
  } catch (error) {
    return {
      repo: cacheKey,
      repoUrl,
      repoDescription: '',
      defaultBranch: 'main',
      items: [],
      source: 'error',
      message:
        error instanceof Error
          ? error.message
          : 'Terjadi kesalahan saat menghubungi GitHub API.',
      fetchedAt: new Date(now).toISOString(),
    };
  }
}
