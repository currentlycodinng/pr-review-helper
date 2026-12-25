/**
 * Host adapter for the review overlay. GitHub and the local CLI implement
 * this; the marketing preview simulates either host without importing app code.
 */

import {
  createContext,
  createElement,
  useContext,
  type ReactNode,
  type ComponentType,
  type RefObject,
} from "react";
import type {
  ParsedDiff,
  ReviewContext,
  ReviewBrief,
  ReviewErrorInfo,
  ReviewPlan,
  ReviewUnit,
  ReviewTokenUsage,
  SubmitReviewResponse,
} from "@pr-review-helper/ui/review/types";
import type { ReviewCommentInput, ReviewEvent } from "@pr-review-helper/ui/review/types";
import { DEFAULT_DIFF_VIEW_MODE, type DiffViewMode } from "./diffView";
import type { DraftComment } from "./commentTypes";

export interface StreamPlanHandlers {
  onUnit: (unit: ReviewUnit) => void;
  onBrief?: (brief: ReviewBrief) => void;
  onDone: (plan: ReviewPlan) => void;
  onError: (error: ReviewErrorInfo) => void;
  onStatus?: (phase: "waiting_for_tokens" | "tokens_streaming") => void;
  onUsage?: (usage: ReviewTokenUsage) => void;
}

export interface ReviewSubmitAuth {
  login: string;
  avatarUrl?: string;
  name?: string;
}

export interface ReviewHostSubmit {
  ConnectionDialog?: ComponentType<ReviewConnectionProps>;
  getAuthStatus(): Promise<{ ok: true; auth: ReviewSubmitAuth | null }>;
  submitReview(
    pr: { owner: string; repo: string; number: number },
    body: string,
    event: ReviewEvent,
    comments: ReviewCommentInput[],
  ): Promise<SubmitReviewResponse>;
  afterSubmit?(context: ReviewContext): void;
}

export interface ReviewConnectionProps {
  open: boolean;
  onClose: () => void;
  onAuthenticated: () => void;
  connectActionRef?: RefObject<(() => void) | null>;
}

export type FilePreviewSide = "old" | "new";

export interface FilePreviewRequest {
  path: string;
  previousPath?: string;
  side: FilePreviewSide;
  context: ReviewContext;
}

/** One question about the PR, a part of it, or selected lines. */
export interface AskRequest {
  /** "comment" turns `question` (the reviewer's rough notes) into a review comment. */
  purpose?: "answer" | "comment";
  question: string;
  /** Earlier turns of this conversation, oldest first. */
  history: { question: string; answer: string }[];
  context: ReviewContext;
  brief?: ReviewBrief;
  unit?: { title: string; context: string };
  /** What the question is about, e.g. "src/a.ts:L10–L14". */
  scopeLabel: string;
  /** Diff-style code with line numbers: the selection or the part's hunks. */
  code: string;
  /** File whose current text the host may add for context. */
  filePath?: string;
}

export interface AskHandlers {
  onText: (text: string) => void;
  onDone: () => void;
  onError: (message: string) => void;
}

export interface ReviewHost {
  kind: "github" | "local";
  /** Marketing demo controls. The underlying kind still drives the real host UI. */
  preview?: {
    mode: "cli" | "chrome";
    onModeChange(mode: "cli" | "chrome"): void;
  };
  assetUrl(path: string): string;
  persistSession(key: string, data: unknown): Promise<void>;
  clearSession?(key: string): Promise<void>;
  restoreSession(key: string): Promise<unknown | null>;
  streamPlan(
    diff: ParsedDiff,
    context: ReviewContext,
    handlers: StreamPlanHandlers,
  ): { cancel(): void };
  connectProvider(): void;
  /** Explicit user action; readiness is independent of any saved plan. */
  generatePlan?(): void;
  persistDiffViewMode?(mode: DiffViewMode): Promise<void>;
  readDiffViewMode?(): Promise<DiffViewMode>;
  fileDiffUrl?(filePath: string, context: ReviewContext): Promise<string | null>;
  fileLineUrl?(filePath: string, line: number, context: ReviewContext): Promise<string | null>;
  /**
   * URL the overlay can put in `<img src>` for one side of an image file.
   * GitHub returns a `data:` URL (CSP + private repos); the CLI returns `/api/file`.
   */
  filePreviewUrl?(request: FilePreviewRequest): Promise<string | null>;
  submit?: ReviewHostSubmit;
  /**
   * Enables Generate Prompt. With submit it is a secondary action;
   * otherwise it is primary. Overlay owns formatting and copying.
   */
  exportNotes?: (drafts: DraftComment[]) => void | Promise<void>;
  /** Enables Ask: questions about the PR answered by the host's model. */
  ask?(request: AskRequest, handlers: AskHandlers): { cancel(): void };
}

const ReviewHostContext = createContext<ReviewHost | null>(null);

let activeHost: ReviewHost | null = null;

export function setActiveReviewHost(host: ReviewHost | null): void {
  activeHost = host;
}

export function getActiveReviewHost(): ReviewHost | null {
  return activeHost;
}

export function ReviewHostProvider({ host, children }: { host: ReviewHost; children: ReactNode }) {
  setActiveReviewHost(host);
  return createElement(ReviewHostContext.Provider, { value: host }, children);
}

export function useReviewHost(): ReviewHost {
  const fromContext = useContext(ReviewHostContext);
  const host = fromContext ?? activeHost;
  if (!host) {
    throw new Error("ReviewHost is not set. Wrap the overlay in ReviewHostProvider.");
  }
  return host;
}

/** In-memory host for unit tests. */
export function createMemoryReviewHost(overrides: Partial<ReviewHost> = {}): ReviewHost {
  const sessions = new Map<string, unknown>();
  let diffViewMode: DiffViewMode = DEFAULT_DIFF_VIEW_MODE;
  return {
    kind: "github",
    assetUrl: (path) => path,
    persistSession: async (key, data) => {
      sessions.set(key, data);
    },
    restoreSession: async (key) => sessions.get(key) ?? null,
    streamPlan: () => ({ cancel() {} }),
    connectProvider: () => {},
    persistDiffViewMode: async (mode) => {
      diffViewMode = mode;
    },
    readDiffViewMode: async () => diffViewMode,
    ...overrides,
  };
}
