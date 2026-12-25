import { execFile } from "node:child_process";
import { promisify } from "node:util";
import * as vscode from "vscode";
import {
  codebaseFileCandidates,
  MAX_FILE_CHARS,
  RULES_FILE_PATHS,
  type CodebaseContext,
  type CodebaseFile,
  type ParsedDiff,
  type ReviewContext,
} from "@pr-review-helper/core";
import type {
  ReviewCommentInput,
  ReviewEvent,
  SubmitReviewResponse,
} from "@pr-review-helper/ui/review/types";

const run = promisify(execFile);
const API = "https://api.github.com";
const CONCURRENCY = 6;

export interface PullRequestRef {
  owner: string;
  repo: string;
  number: number;
}

export interface PullRequest extends PullRequestRef {
  context: ReviewContext;
  diffText: string;
  headSha: string;
  htmlUrl: string;
}

export async function git(cwd: string, ...args: string[]): Promise<string> {
  const { stdout } = await run("git", args, { cwd, maxBuffer: 64 * 1024 * 1024 });
  return stdout.trim();
}

async function token(): Promise<string> {
  const session = await vscode.authentication.getSession("github", ["repo"], {
    createIfNone: true,
  });
  return session.accessToken;
}

export interface PullRequestSummary {
  url: string;
  title: string;
  repo: string;
  number: number;
}

/** Null when VS Code has no GitHub session yet; never prompts. */
export async function searchPullRequests(query: string): Promise<PullRequestSummary[] | null> {
  const session = await vscode.authentication.getSession("github", ["repo"], { silent: true });
  if (!session) return null;
  const response = await fetch(
    `${API}/search/issues?per_page=30&q=${encodeURIComponent(`is:pr is:open archived:false ${query}`)}`,
    {
      headers: {
        authorization: `Bearer ${session.accessToken}`,
        accept: "application/vnd.github+json",
        "x-github-api-version": "2022-11-28",
      },
    },
  );
  if (!response.ok) throw new Error(`GitHub ${response.status}: ${response.statusText}`);
  const body = (await response.json()) as {
    items: { html_url: string; title: string; number: number; repository_url: string }[];
  };
  return body.items.map((item) => ({
    url: item.html_url,
    title: item.title,
    number: item.number,
    repo: item.repository_url.replace(`${API}/repos/`, ""),
  }));
}

export async function githubAccount(): Promise<{ login: string } | null> {
  const session = await vscode.authentication.getSession("github", ["repo"], {
    createIfNone: true,
  });
  return session ? { login: session.account.label } : null;
}

/** One POST creates and submits the review, pinned to the head the overlay showed. */
export async function submitReview(
  pr: PullRequestRef,
  headSha: string,
  body: string,
  event: ReviewEvent,
  comments: ReviewCommentInput[],
): Promise<SubmitReviewResponse> {
  const payload: Record<string, unknown> = {
    event,
    commit_id: headSha,
    comments: comments.map((comment) => ({
      path: comment.path,
      body: comment.body,
      line: comment.line,
      side: comment.side,
      // GitHub rejects start_line on a one-line range.
      ...(comment.startLine !== undefined && comment.startLine !== comment.line
        ? { start_line: comment.startLine, start_side: comment.startSide ?? comment.side }
        : {}),
    })),
  };
  if (body.trim()) payload.body = body.trim();
  let response: Response;
  try {
    response = await fetch(`${API}/repos/${pr.owner}/${pr.repo}/pulls/${pr.number}/reviews`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${await token()}`,
        accept: "application/vnd.github+json",
        "content-type": "application/json",
        "x-github-api-version": "2022-11-28",
      },
      body: JSON.stringify(payload),
    });
  } catch (error) {
    return { ok: false, code: "network", error: `Network error: ${String(error)}` };
  }
  const result = (await response.json().catch(() => null)) as {
    id?: number;
    html_url?: string;
    message?: string;
    errors?: unknown[];
  } | null;
  if (!response.ok || typeof result?.id !== "number" || !result.html_url) {
    const detail = [result?.message, ...(result?.errors ?? []).map((e) => JSON.stringify(e))]
      .filter(Boolean)
      .join("; ");
    const code =
      response.status === 401
        ? "not_authenticated"
        : response.status === 403
          ? "forbidden"
          : response.status === 404
            ? "not_found"
            : response.status === 422
              ? "validation"
              : "unknown";
    return {
      ok: false,
      code,
      error: `GitHub ${response.status}: ${detail || response.statusText}`,
    };
  }
  return { ok: true, reviewId: result.id, htmlUrl: result.html_url };
}

async function api(path: string, accept: string): Promise<Response> {
  const response = await fetch(`${API}${path}`, {
    headers: {
      authorization: `Bearer ${await token()}`,
      accept,
      "x-github-api-version": "2022-11-28",
    },
  });
  if (!response.ok) {
    const body = (await response.json().catch(() => ({}))) as { message?: string };
    throw new Error(`GitHub ${response.status}: ${body.message ?? response.statusText}`);
  }
  return response;
}

/** github.com/owner/repo/pull/123, owner/repo#123, or a bare number for `fallbackRepo`. */
export function parsePullRequestInput(
  input: string,
  fallbackRepo?: { owner: string; repo: string },
): PullRequestRef | null {
  const text = input.trim();
  const url = text.match(/github\.com\/([^/\s]+)\/([^/\s]+)\/pull\/(\d+)/);
  if (url) return { owner: url[1], repo: url[2], number: Number(url[3]) };
  const short = text.match(/^([\w.-]+)\/([\w.-]+)#(\d+)$/);
  if (short) return { owner: short[1], repo: short[2], number: Number(short[3]) };
  const bare = text.match(/^#?(\d+)$/);
  if (bare && fallbackRepo) return { ...fallbackRepo, number: Number(bare[1]) };
  return null;
}

function repoFromRemoteUrl(url: string): { owner: string; repo: string } | null {
  const match = url.match(/github\.com[:/]([^/\s]+)\/([^/\s]+?)(?:\.git)?\/?$/);
  return match ? { owner: match[1], repo: match[2] } : null;
}

export async function workspaceRepo(cwd: string): Promise<{ owner: string; repo: string } | null> {
  try {
    return repoFromRemoteUrl(await git(cwd, "remote", "get-url", "origin"));
  } catch {
    return null;
  }
}

/**
 * The PR for the checked-out branch: the GitHub Pull Requests extension records
 * it in git config on checkout; otherwise look the branch up on GitHub.
 */
export async function pullRequestForCurrentBranch(cwd: string): Promise<PullRequestRef | null> {
  let branch: string;
  try {
    branch = await git(cwd, "rev-parse", "--abbrev-ref", "HEAD");
  } catch {
    return null;
  }
  if (!branch || branch === "HEAD") return null;
  try {
    const recorded = await git(cwd, "config", "--get", `branch.${branch}.github-pr-owner-number`);
    const [owner, repo, number] = recorded.split("#");
    if (owner && repo && Number(number)) return { owner, repo, number: Number(number) };
  } catch {
    // not checked out through the GitHub Pull Requests extension
  }
  const repo = await workspaceRepo(cwd);
  if (!repo) return null;
  const response = await api(
    `/repos/${repo.owner}/${repo.repo}/pulls?state=open&head=${encodeURIComponent(`${repo.owner}:${branch}`)}`,
    "application/vnd.github+json",
  );
  const pulls = (await response.json()) as { number: number }[];
  return pulls[0] ? { ...repo, number: pulls[0].number } : null;
}

export async function loadPullRequest(ref: PullRequestRef): Promise<PullRequest> {
  const base = `/repos/${ref.owner}/${ref.repo}/pulls/${ref.number}`;
  const [metaResponse, diffResponse] = await Promise.all([
    api(base, "application/vnd.github.full+json"),
    api(base, "application/vnd.github.diff"),
  ]);
  const meta = (await metaResponse.json()) as {
    title: string;
    body: string | null;
    body_html?: string;
    html_url: string;
    user?: { login?: string };
    base: { ref: string };
    head: { ref: string; sha: string };
  };
  return {
    ...ref,
    headSha: meta.head.sha,
    htmlUrl: meta.html_url,
    diffText: await diffResponse.text(),
    context: {
      title: meta.title,
      description: meta.body ?? "",
      descriptionHtml: meta.body_html || undefined,
      baseRef: meta.base.ref,
      headRef: meta.head.ref,
      source: "github",
      owner: ref.owner,
      repo: ref.repo,
      number: ref.number,
      url: meta.html_url,
      author: meta.user?.login,
    },
  };
}

export async function fileAt(
  pr: PullRequestRef,
  ref: string,
  path: string,
): Promise<CodebaseFile | null> {
  if (path.split("/").some((part) => part === ".." || part === "")) return null;
  try {
    const encoded = path.split("/").map(encodeURIComponent).join("/");
    const response = await api(
      `/repos/${pr.owner}/${pr.repo}/contents/${encoded}?ref=${encodeURIComponent(ref)}`,
      "application/vnd.github.raw+json",
    );
    const content = await response.text();
    if (content.length > MAX_FILE_CHARS * 4 || content.includes("\u0000")) return null;
    return { path, content };
  } catch {
    return null;
  }
}

async function filesAt(pr: PullRequestRef, ref: string, paths: string[]): Promise<CodebaseFile[]> {
  const results: (CodebaseFile | null)[] = new Array(paths.length).fill(null);
  let next = 0;
  const worker = async () => {
    while (next < paths.length) {
      const index = next++;
      results[index] = await fileAt(pr, ref, paths[index]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, paths.length) }, worker));
  return results.filter((file): file is CodebaseFile => file !== null);
}

/** Rules files from the base branch and the PR-head text of changed files. Never throws. */
export async function fetchCodebaseContext(
  pr: PullRequest,
  diff: ParsedDiff,
): Promise<CodebaseContext> {
  const [rules, files] = await Promise.all([
    filesAt(pr, pr.context.baseRef || "HEAD", [...RULES_FILE_PATHS]),
    filesAt(pr, pr.headSha, codebaseFileCandidates(diff)),
  ]);
  return { rules, files };
}
