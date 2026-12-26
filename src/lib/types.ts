export interface BookmarkItem {
  id: string;
  title: string;
  url: string;
  tags: string[];
  note: string;
  favicon?: string;
  thumbnail?: string;
  addedAt: string;
  updatedAt?: string;
}

export interface BookmarkInput {
  id?: string;
  title: string;
  url: string;
  tags: string[];
  note: string;
  favicon?: string;
  thumbnail?: string;
}

export interface AutomeItem {
  id: string;
  name: string;
  path: string;
  type: 'workflow' | 'script' | 'doc' | 'folder' | 'config';
  category: string;
  description: string;
  status?: string;
  htmlUrl: string;
  fileCount?: number;
  updatedAt?: string;
}

export interface AutomeResponse {
  repo: string;
  repoUrl: string;
  repoDescription: string;
  defaultBranch: string;
  items: AutomeItem[];
  source: 'github' | 'unconfigured' | 'error';
  message?: string;
  fetchedAt: string;
}

export interface SessionUser {
  email: string;
  name: string;
  picture?: string;
}

export interface SessionPayload {
  user: SessionUser;
  exp: number;
  iat: number;
}
