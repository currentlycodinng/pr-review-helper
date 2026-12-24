import {
  codebaseFileCandidates,
  MAX_FILE_CHARS,
  RULES_FILE_PATHS,
  type CodebaseContext,
  type CodebaseFile,
  type ParsedDiff,
} from "@pr-review-helper/core";
import { buildRawFileUrl, isSafeGitHubPath, isSafeGitHubRef, pullHeadRef } from "./prUrls";

const CONCURRENCY = 6;

export interface CodebasePR {
  owner: string;
  repo: string;
  number: number;
  baseRef: string;
}

/**
 * Rules files from the base branch (what the maintainers merged, not what the
 * PR author proposes) plus the PR-head text of changed files, through the
 * github.com cookie session so private repos work. Missing files are skipped;
 * this never throws, because a review without context still beats no review.
 */
export async function fetchCodebaseContext(
  pr: CodebasePR,
  diff: ParsedDiff,
  signal?: AbortSignal,
): Promise<CodebaseContext> {
  const headRef = pullHeadRef(pr.number);
  // When the page did not expose the base branch, the default branch is the usual base.
  const rulesRef = pr.baseRef || "HEAD";
  const [rules, files] = await Promise.all([
    isSafeGitHubRef(rulesRef)
      ? fetchAll(pr, rulesRef, [...RULES_FILE_PATHS], signal)
      : Promise.resolve([]),
    fetchAll(pr, headRef, codebaseFileCandidates(diff), signal),
  ]);
  return { rules, files };
}

async function fetchAll(
  pr: CodebasePR,
  ref: string,
  paths: string[],
  signal?: AbortSignal,
): Promise<CodebaseFile[]> {
  const results: (CodebaseFile | null)[] = new Array(paths.length).fill(null);
  let next = 0;
  const worker = async () => {
    while (next < paths.length && !signal?.aborted) {
      const index = next++;
      results[index] = await fetchRawText(pr, ref, paths[index], signal);
    }
  };
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, paths.length) }, worker));
  return results.filter((file): file is CodebaseFile => file !== null);
}

async function fetchRawText(
  pr: CodebasePR,
  ref: string,
  path: string,
  signal?: AbortSignal,
): Promise<CodebaseFile | null> {
  if (!isSafeGitHubPath(path)) return null;
  try {
    const response = await fetch(buildRawFileUrl(pr, ref, path), {
      credentials: "include",
      signal,
    });
    if (!response.ok) return null;
    // A login wall or error page comes back as HTML with status 200.
    if (response.headers.get("content-type")?.toLowerCase().startsWith("text/html")) return null;
    const length = Number(response.headers.get("content-length"));
    if (Number.isFinite(length) && length > MAX_FILE_CHARS * 4) return null;
    const content = await response.text();
    if (content.includes("\u0000")) return null;
    return { path, content };
  } catch {
    return null;
  }
}
