import type { AnnotateReviewStreamEvent, ParsedDiff, ReviewContext } from "@pr-review-helper/core";
import type { AskRequest } from "@pr-review-helper/ui/review/host";

export interface InitMessage {
  type: "init";
  sessionKey: string;
  context: ReviewContext;
  diff: ParsedDiff;
  assetBase: string;
  providerReady: boolean;
  providerLabel: string;
}

export type HostToWebview =
  | InitMessage
  | { type: "loadError"; message: string }
  | { type: "planEvent"; streamId: number; event: AnnotateReviewStreamEvent }
  | { type: "askEvent"; askId: number; event: AskEvent }
  | { type: "rpcResult"; id: number; ok: true; value: unknown }
  | { type: "rpcResult"; id: number; ok: false; error: string };

export type AskEvent =
  { type: "text"; text: string } | { type: "done" } | { type: "error"; message: string };

export type RpcMethod =
  | "restoreSession"
  | "persistSession"
  | "clearSession"
  | "readDiffViewMode"
  | "persistDiffViewMode"
  | "openLink"
  | "githubAccount"
  | "submitReview"
  | "closePanel";

export type WebviewToHost =
  | { type: "ready" }
  | { type: "startPlan"; streamId: number; diff: ParsedDiff; context: ReviewContext }
  | { type: "cancelPlan"; streamId: number }
  | { type: "ask"; askId: number; request: AskRequest }
  | { type: "cancelAsk"; askId: number }
  | { type: "connectProvider" }
  | { type: "rpc"; id: number; method: RpcMethod; args: unknown[] };

/** Links the overlay renders for collapsed lines; the host opens them in the editor. */
export const OPEN_LINE_SCHEME = "pr-review-helper-open:";
