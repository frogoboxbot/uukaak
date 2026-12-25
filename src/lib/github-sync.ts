import "server-only";

export type StorageBackendMode = "github" | "local";

export interface StorageConfig {
  mode: StorageBackendMode;
  owner: string;
  repo: string;
  branch: string;
  hasToken: boolean;
  isVercel: boolean;
  configuredMode: "auto" | "github" | "local";
}

export interface RepoFileSnapshot {
  content: string;
  sha: string;
  path: string;
}

export interface CommitStatus {
  success: boolean;
  mode: StorageBackendMode;
  pushed: boolean;
  commitHash: string;
  commitUrl?: string;
  timestamp: string;
  message: string;
  author: string;
  error?: string;
}

interface GitHubContentResponse {
  content?: string;
  encoding?: string;
  sha?: string;
  path?: string;
  message?: string;
}

interface GitHubPutResponse {
  content?: {
    sha?: string;
    path?: string;
  };
  commit?: {
    sha?: string;
    html_url?: string;
    message?: string;
    author?: {
      name?: string;
      email?: string;
      date?: string;
    };
  };
  message?: string;
}

interface GitHubTreeResponse {
  tree?: Array<{
    path?: string;
    type?: string;
  }>;
  truncated?: boolean;
  message?: string;
}

const DEFAULT_REPO_FULL = "frogoboxbot/uukaak";
const DEFAULT_BRANCH = "master";

function parseOwnerAndRepo(rawRepo: string | undefined): { owner: string; repo: string } {
  const value = (rawRepo || DEFAULT_REPO_FULL).trim().replace(/^\/+|\/+$/g, "");
  const parts = value.split("/");
  if (parts.length === 2 && parts[0] && parts[1]) {
    return { owner: parts[0], repo: parts[1] };
  }
  return { owner: "frogoboxbot", repo: "uukaak" };
}

function getGitHubToken(): string | null {
  const token = process.env.GITHUB_TOKEN?.trim();
  return token && token.length > 0 ? token : null;
}

/**
 * Returns safe storage runtime metadata (never exposes secrets or tokens).
 */
export function getStorageConfig(): StorageConfig {
  const { owner, repo } = parseOwnerAndRepo(process.env.GITHUB_REPO);
  const branch = process.env.GITHUB_BRANCH?.trim() || DEFAULT_BRANCH;
  const hasToken = getGitHubToken() !== null;
  const isVercel = process.env.VERCEL === "1";

  const rawMode = (process.env.CMS_STORAGE_MODE || "auto").trim().toLowerCase();
  const configuredMode: "auto" | "github" | "local" =
    rawMode === "github" || rawMode === "local" ? rawMode : "auto";

  const mode: StorageBackendMode =
    configuredMode === "github"
      ? "github"
      : configuredMode === "local"
        ? "local"
        : hasToken
          ? "github"
          : "local";

  return {
    mode,
    owner,
    repo,
    branch,
    hasToken,
    isVercel,
    configuredMode,
  };
}

function encodeRepoPath(repoPath: string): string {
  return repoPath
    .replace(/\\/g, "/")
    .replace(/^\/+/, "")
    .split("/")
    .map((segment) => encodeURIComponent(segment))
    .join("/");
}

function buildHeaders(token: string): Record<string, string> {
  return {
    Authorization: `Bearer ${token}`,
    Accept: "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28",
    "User-Agent": "uukaak-json-cms",
  };
}

/**
 * Reads a file directly from the configured GitHub repository via Contents API.
 */
export async function getRepoFileContent(repoPath: string): Promise<RepoFileSnapshot | null> {
  const token = getGitHubToken();
  const { owner, repo, branch } = getStorageConfig();
  if (!token) {
    throw new Error("GITHUB_TOKEN belum dikonfigurasi di environment server.");
  }

  const cleanPath = repoPath.replace(/\\/g, "/").replace(/^\/+/, "");
  const url = `https://api.github.com/repos/${owner}/${repo}/contents/${encodeRepoPath(cleanPath)}?ref=${encodeURIComponent(branch)}`;

  const response = await fetch(url, {
    method: "GET",
    headers: buildHeaders(token),
    cache: "no-store",
  });

  if (response.status === 404) {
    return null;
  }

  const payload = (await response.json()) as GitHubContentResponse;
  if (!response.ok) {
    throw new Error(`GitHub GET gagal (${response.status}): ${payload.message || response.statusText}`);
  }

  if (typeof payload.content !== "string" || typeof payload.sha !== "string") {
    throw new Error(`Respons GitHub Contents tidak valid untuk path: ${cleanPath}`);
  }

  const decoded = Buffer.from(payload.content.replace(/\n/g, ""), "base64").toString("utf-8");
  return {
    content: decoded,
    sha: payload.sha,
    path: payload.path || cleanPath,
  };
}

/**
 * Lists matching JSON file paths in the repository using the Git Trees API.
 */
export async function listRepoFilesUnder(prefix: string): Promise<string[]> {
  const token = getGitHubToken();
  const { owner, repo, branch } = getStorageConfig();
  if (!token) {
    throw new Error("GITHUB_TOKEN belum dikonfigurasi di environment server.");
  }

  const cleanPrefix = prefix.replace(/\\/g, "/").replace(/^\/+|\/+$/g, "") + "/";
  const url = `https://api.github.com/repos/${owner}/${repo}/git/trees/${encodeURIComponent(branch)}?recursive=1`;

  const response = await fetch(url, {
    method: "GET",
    headers: buildHeaders(token),
    cache: "no-store",
  });

  const payload = (await response.json()) as GitHubTreeResponse;
  if (!response.ok) {
    throw new Error(`GitHub Tree API gagal (${response.status}): ${payload.message || response.statusText}`);
  }

  if (!Array.isArray(payload.tree)) {
    return [];
  }

  return payload.tree
    .filter((entry) => entry.type === "blob" && typeof entry.path === "string" && entry.path.startsWith(cleanPrefix))
    .map((entry) => entry.path as string);
}

/**
 * Commits a single file directly to GitHub via Contents API (PUT).
 * Supports optimistic concurrency check via `expectedSha`.
 */
export async function putRepoFileContent(params: {
  repoPath: string;
  content: string;
  message: string;
  expectedSha?: string;
}): Promise<CommitStatus> {
  const timestamp = new Date().toISOString();
  const token = getGitHubToken();
  const { owner, repo, branch } = getStorageConfig();

  if (!token) {
    return {
      success: false,
      mode: "github",
      pushed: false,
      commitHash: "",
      timestamp,
      message: params.message,
      author: "",
      error: "GITHUB_TOKEN belum dikonfigurasi di environment server.",
    };
  }

  const cleanPath = params.repoPath.replace(/\\/g, "/").replace(/^\/+/, "");
  let sha = params.expectedSha;

  if (!sha) {
    const existing = await getRepoFileContent(cleanPath);
    sha = existing?.sha;
  }

  const url = `https://api.github.com/repos/${owner}/${repo}/contents/${encodeRepoPath(cleanPath)}`;
  const body: Record<string, string> = {
    message: params.message,
    content: Buffer.from(params.content, "utf-8").toString("base64"),
    branch,
  };
  if (sha) {
    body.sha = sha;
  }

  const response = await fetch(url, {
    method: "PUT",
    headers: {
      ...buildHeaders(token),
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
    cache: "no-store",
  });

  const payload = (await response.json()) as GitHubPutResponse;
  if (!response.ok) {
    const conflictHint =
      response.status === 409
        ? " Konflik versi terdeteksi — muat ulang halaman dan ulangi preview diff."
        : "";
    return {
      success: false,
      mode: "github",
      pushed: false,
      commitHash: "",
      timestamp,
      message: params.message,
      author: "",
      error: `GitHub PUT gagal (${response.status}): ${payload.message || response.statusText}.${conflictHint}`,
    };
  }

  const commitSha = payload.commit?.sha || payload.content?.sha || "";
  return {
    success: true,
    mode: "github",
    pushed: true,
    commitHash: commitSha.slice(0, 7) || commitSha,
    commitUrl: payload.commit?.html_url,
    timestamp: payload.commit?.author?.date || timestamp,
    message: payload.commit?.message || params.message,
    author: payload.commit?.author?.name || `${owner}/${repo}`,
  };
}

/**
 * High-level helper that pushes JSON content to GitHub Contents API using real commit metadata.
 */
export async function pushJsonCommit(params: {
  repoPath: string;
  content: string;
  actionType: "CREATE" | "UPDATE" | "DELETE";
  itemTitle: string;
  customMessage?: string;
  expectedSha?: string;
}): Promise<CommitStatus> {
  const fileName = params.repoPath.split("/").pop() || params.repoPath;
  const message =
    params.customMessage?.trim() ||
    `cms(${fileName}): ${params.actionType} '${params.itemTitle}'`;

  return putRepoFileContent({
    repoPath: params.repoPath,
    content: params.content,
    message,
    expectedSha: params.expectedSha,
  });
}
