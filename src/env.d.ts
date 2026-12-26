/// <reference path="../.astro/types.d.ts" />

interface CloudflareRuntimeEnv {
  GITHUB_TOKEN?: string;
  GITHUB_REPO_BOOKMARKS?: string;
  GITHUB_REPO_AUTOME?: string;
  GITHUB_BOOKMARKS_BRANCH?: string;
  GITHUB_BOOKMARKS_PATH?: string;
}

declare namespace App {
  interface Locals {
    runtime?: {
      env?: CloudflareRuntimeEnv;
    };
  }
}
