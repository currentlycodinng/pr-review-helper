import type { AnnotateReviewStreamEvent } from "@pr-review-helper/core";
import type { ReviewHost } from "@pr-review-helper/ui/review/host";
import type { SubmitReviewResponse } from "@pr-review-helper/ui/review/types";
import { DEFAULT_DIFF_VIEW_MODE, type DiffViewMode } from "@pr-review-helper/ui/review/diffView";
import { OPEN_LINE_SCHEME } from "../protocol";
import { onHostMessage, post, rpc } from "./bridge";

let nextStreamId = 1;
let nextAskId = 1;

export function createVsCodeReviewHost(options: {
  assetBase: () => string;
  onGeneratePlan: () => void;
}): ReviewHost {
  return {
    kind: "github",
    generatePlan: options.onGeneratePlan,
    assetUrl: (path) => `${options.assetBase()}/${path.replace(/^\/+/, "")}`,
    persistSession: (key, data) => rpc("persistSession", key, data),
    restoreSession: (key) => rpc("restoreSession", key),
    clearSession: (key) => rpc("clearSession", key),
    persistDiffViewMode: (mode) => rpc("persistDiffViewMode", mode),
    readDiffViewMode: async () => {
      const mode = await rpc<DiffViewMode | null>("readDiffViewMode");
      return mode === "unified" || mode === "split" ? mode : DEFAULT_DIFF_VIEW_MODE;
    },
    streamPlan: (diff, context, handlers) => {
      const streamId = nextStreamId++;
      let settled = false;
      const stop = onHostMessage((message) => {
        if (message.type !== "planEvent" || message.streamId !== streamId || settled) return;
        const event: AnnotateReviewStreamEvent = message.event;
        switch (event.type) {
          case "USAGE":
            handlers.onUsage?.(event.usage);
            return;
          case "STATUS":
            handlers.onStatus?.(event.phase);
            return;
          case "UNIT":
            handlers.onUnit(event.unit);
            return;
          case "BRIEF":
            handlers.onBrief?.(event.brief);
            return;
          case "DONE":
            settled = true;
            stop();
            handlers.onDone(event.plan);
            return;
          case "ERROR":
            settled = true;
            stop();
            handlers.onError(event.error);
            return;
        }
      });
      post({ type: "startPlan", streamId, diff, context });
      return {
        cancel: () => {
          if (settled) return;
          settled = true;
          stop();
          post({ type: "cancelPlan", streamId });
        },
      };
    },
    connectProvider: () => post({ type: "connectProvider" }),
    fileLineUrl: async (filePath, line) =>
      `${OPEN_LINE_SCHEME}${encodeURIComponent(`${filePath}#${line}`)}`,
    fileDiffUrl: async (filePath, context) =>
      context.url ? `${context.url}/files#diff-${encodeURIComponent(filePath)}` : null,
    exportNotes: () => {},
    submit: {
      getAuthStatus: async () => ({
        ok: true,
        auth: await rpc<{ login: string } | null>("githubAccount"),
      }),
      submitReview: (_pr, body, event, comments) =>
        rpc<SubmitReviewResponse>("submitReview", body, event, comments),
      afterSubmit: () => void rpc("closePanel"),
    },
    ask: (request, handlers) => {
      const askId = nextAskId++;
      let settled = false;
      const stop = onHostMessage((message) => {
        if (message.type !== "askEvent" || message.askId !== askId || settled) return;
        const event = message.event;
        if (event.type === "text") {
          handlers.onText(event.text);
          return;
        }
        settled = true;
        stop();
        if (event.type === "done") handlers.onDone();
        else handlers.onError(event.message);
      });
      post({ type: "ask", askId, request });
      return {
        cancel: () => {
          if (settled) return;
          settled = true;
          stop();
          post({ type: "cancelAsk", askId });
        },
      };
    },
  };
}

/** Webviews cannot navigate: hand every link to the extension instead. */
export function routeLinksToHost(): void {
  document.addEventListener(
    "click",
    (event) => {
      const anchor = (event.target as Element | null)?.closest?.("a[href]");
      if (!anchor) return;
      const href = anchor.getAttribute("href") ?? "";
      if (!href || href.startsWith("#")) return;
      event.preventDefault();
      void rpc("openLink", href);
    },
    true,
  );
}
