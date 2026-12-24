import { describe, expect, it } from "vitest";
import type { DiffFile } from "../types";
import {
  capCodebaseContext,
  codebaseFileCandidates,
  MAX_FILE_CHARS,
  MAX_TOTAL_FILE_CHARS,
} from "./codebase";

function file(path: string, overrides: Partial<DiffFile> = {}): DiffFile {
  return { path, status: "modified", isBinaryOrElided: false, hunks: [], ...overrides };
}

describe("codebase context", () => {
  it("reads production files before tests and skips what the diff already covers", () => {
    const paths = codebaseFileCandidates({
      files: [
        file("src/job.test.ts"),
        file("src/job.ts"),
        file("src/old.ts", { status: "removed" }),
        file("logo.png", { isBinaryOrElided: true }),
        file("pnpm-lock.yaml"),
        file("dist/app.min.js"),
      ],
    });
    expect(paths).toEqual(["src/job.ts", "src/job.test.ts"]);
  });

  it("skips files over the per-file cap and stops at the total budget", () => {
    const big = "x".repeat(MAX_FILE_CHARS);
    const names = ["f0", "f1", "f2", "small", "f3", "f4"];
    const files = [
      { path: "huge.ts", content: big + "x" },
      ...names.map((name) => ({ path: `${name}.ts`, content: name === "small" ? "a" : big })),
    ];
    expect(MAX_TOTAL_FILE_CHARS).toBe(4 * MAX_FILE_CHARS);
    const capped = capCodebaseContext({ rules: [], files });
    expect(capped.files.map((f) => f.path)).toEqual(["f0.ts", "f1.ts", "f2.ts", "small.ts"]);
  });
});
