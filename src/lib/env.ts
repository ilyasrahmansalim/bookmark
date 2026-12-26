export interface AppEnv {
  GOOGLE_CLIENT_ID: string;
  GOOGLE_CLIENT_SECRET: string;
  GOOGLE_REDIRECT_URI: string;
  ADMIN_EMAIL: string;
  GITHUB_TOKEN: string;
  GITHUB_REPO_BOOKMARKS: string;
  GITHUB_REPO_AUTOME: string;
  GITHUB_BOOKMARKS_BRANCH: string;
  GITHUB_BOOKMARKS_PATH: string;
  SESSION_SECRET: string;
}

type EnvKey = keyof AppEnv;

function readKey(locals: App.Locals | undefined, key: EnvKey): string {
  const cfEnv = locals?.runtime?.env;
  if (cfEnv && typeof cfEnv[key] === 'string' && cfEnv[key].length > 0) {
    return cfEnv[key];
  }

  const metaEnv = import.meta.env as Record<string, string | undefined>;
  if (typeof metaEnv?.[key] === 'string' && metaEnv[key].length > 0) {
    return metaEnv[key];
  }

  const nodeProcess = (
    globalThis as { process?: { env?: Record<string, string | undefined> } }
  ).process;
  if (typeof nodeProcess?.env?.[key] === 'string') {
    return nodeProcess.env[key] ?? '';
  }

  return '';
}

export function getEnv(locals?: App.Locals): AppEnv {
  return {
    GOOGLE_CLIENT_ID: readKey(locals, 'GOOGLE_CLIENT_ID'),
    GOOGLE_CLIENT_SECRET: readKey(locals, 'GOOGLE_CLIENT_SECRET'),
    GOOGLE_REDIRECT_URI: readKey(locals, 'GOOGLE_REDIRECT_URI'),
    ADMIN_EMAIL: readKey(locals, 'ADMIN_EMAIL'),
    GITHUB_TOKEN: readKey(locals, 'GITHUB_TOKEN'),
    GITHUB_REPO_BOOKMARKS: readKey(locals, 'GITHUB_REPO_BOOKMARKS'),
    GITHUB_REPO_AUTOME: readKey(locals, 'GITHUB_REPO_AUTOME'),
    GITHUB_BOOKMARKS_BRANCH: readKey(locals, 'GITHUB_BOOKMARKS_BRANCH') || 'main',
    GITHUB_BOOKMARKS_PATH: readKey(locals, 'GITHUB_BOOKMARKS_PATH') || 'src/data/bookmarks.json',
    SESSION_SECRET: readKey(locals, 'SESSION_SECRET'),
  };
}

export function getAllowedAdminEmails(env: AppEnv): string[] {
  return env.ADMIN_EMAIL.split(',')
    .map((email) => email.trim().toLowerCase())
    .filter(Boolean);
}
