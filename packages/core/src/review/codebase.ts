import type { CodebaseContext, CodebaseFile, ParsedDiff } from "../types";
import { isTestPath } from "./reviewPlan";

/** Conventions files read from the base branch, in this order. */
export const RULES_FILE_PATHS = [
  "AGENTS.md",
  "CLAUDE.md",
  "CONTRIBUTING.md",
  ".github/CONTRIBUTING.md",
  ".github/copilot-instructions.md",
] as const;

/** ~1500 lines of typical code; bigger files are reviewed from the diff alone. */
export const MAX_FILE_CHARS = 60_000;
export const MAX_RULES_CHARS = 20_000;
/** ~60k tokens of full files per review, on top of the diff. */
export const MAX_TOTAL_FILE_CHARS = 240_000;

const SKIP_PATH =
  /(^|\/)(package-lock\.json|yarn\.lock|pnpm-lock\.yaml|go\.sum|Cargo\.lock|poetry\.lock|uv\.lock)$|\.min\.(js|css)$|\.(map|snap|svg|png|jpe?g|gif|webp|ico|pdf|woff2?)$/i;

/**
 * Changed files worth reading in full, production code first, then tests.
 * Removed, binary and generated files are skipped: the diff covers them.
 */
export function codebaseFileCandidates(diff: ParsedDiff): string[] {
  const paths = diff.files
    .filter((file) => file.status !== "removed" && !file.isBinaryOrElided)
    .map((file) => file.path)
    .filter((path) => !SKIP_PATH.test(path));
  return [...paths.filter((p) => !isTestPath(p)), ...paths.filter((p) => isTestPath(p))];
}

/** Apply the size caps to whatever the host fetched, keeping candidate order. */
export function capCodebaseContext(context: CodebaseContext): CodebaseContext {
  const rules = context.rules.filter(
    (file) => file.content.trim() && file.content.length <= MAX_RULES_CHARS,
  );
  const files: CodebaseFile[] = [];
  let total = 0;
  for (const file of context.files) {
    if (!file.content.trim() || file.content.length > MAX_FILE_CHARS) continue;
    if (total + file.content.length > MAX_TOTAL_FILE_CHARS) continue;
    total += file.content.length;
    files.push(file);
  }
  return { rules, files };
}

export function isEmptyCodebase(context: CodebaseContext | undefined): boolean {
  return !context || (context.rules.length === 0 && context.files.length === 0);
}
