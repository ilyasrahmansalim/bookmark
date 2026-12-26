/// <reference path="../.astro/types.d.ts" />

interface CloudflareRuntimeEnv {
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  GOOGLE_REDIRECT_URI?: string;
  ADMIN_EMAIL?: string;
  GITHUB_TOKEN?: string;
  GITHUB_REPO_BOOKMARKS?: string;
  GITHUB_REPO_AUTOME?: string;
  GITHUB_BOOKMARKS_BRANCH?: string;
  GITHUB_BOOKMARKS_PATH?: string;
  SESSION_SECRET?: string;
}

declare namespace App {
  interface Locals {
    runtime?: {
      env?: CloudflareRuntimeEnv;
    };
  }
}
