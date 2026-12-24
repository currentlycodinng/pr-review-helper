import { useEffect, useMemo, useRef, useState } from "react";
import { Overlay } from "@pr-review-helper/ui/review/Overlay";
import { ReviewHostProvider } from "@pr-review-helper/ui/review/host";
import { restoreSession, useReviewStore } from "@pr-review-helper/ui/review/store";
import type { InitMessage } from "../protocol";
import { onHostMessage, post } from "./bridge";
import { createVsCodeReviewHost, routeLinksToHost } from "./host";

export function App() {
  const [loadError, setLoadError] = useState<string | null>(null);
  const assetBase = useRef("");
  const cancelRef = useRef<(() => void) | undefined>(undefined);
  const providerReady = useRef(false);
  const startPlanRef = useRef<() => void>(() => {});

  const host = useMemo(
    () =>
      createVsCodeReviewHost({
        assetBase: () => assetBase.current,
        onGeneratePlan: () => startPlanRef.current(),
      }),
    [],
  );

  function startPlan() {
    const { diff, prContext } = useReviewStore.getState();
    if (!diff?.files.length || !prContext) return;
    if (!providerReady.current) {
      host.connectProvider();
      return;
    }
    cancelRef.current?.();
    const generation = useReviewStore.getState().beginRetry();
    useReviewStore.getState().setBuildPhase("sent_to_provider", generation);
    const { cancel } = host.streamPlan(diff, prContext, {
      onUsage: (usage) => useReviewStore.getState().setTokenUsage(usage, generation),
      onStatus: (phase) => useReviewStore.getState().setBuildPhase(phase, generation),
      onUnit: (unit) => useReviewStore.getState().appendUnit(unit, generation),
      onBrief: (brief) => useReviewStore.getState().setBrief(brief, generation),
      onDone: (plan) => useReviewStore.getState().setReady(diff, plan, generation),
      onError: (error) => useReviewStore.getState().setError(error, generation),
    });
    cancelRef.current = cancel;
  }
  startPlanRef.current = startPlan;

  useEffect(() => {
    routeLinksToHost();
    async function init(message: InitMessage) {
      assetBase.current = message.assetBase;
      providerReady.current = message.providerReady;
      const store = useReviewStore.getState();
      store.open();
      store.setPRContext(message.context);
      const generation = store.startLoading(message.sessionKey);
      store.setProviderReady(message.providerReady);
      store.setProviderLabel(message.providerLabel);
      if (await restoreSession(message.sessionKey)) return;
      useReviewStore.getState().setFileReady(message.diff, generation);
      startPlanRef.current();
    }
    const stop = onHostMessage((message) => {
      if (message.type === "init")
        void init(message).catch((error: unknown) => {
          setLoadError(error instanceof Error ? error.message : "Could not open the review.");
        });
      if (message.type === "loadError") setLoadError(message.message);
    });
    post({ type: "ready" });
    return () => {
      stop();
      cancelRef.current?.();
    };
  }, []);

  if (loadError) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background p-8 text-foreground">
        <p>{loadError}</p>
      </div>
    );
  }

  return (
    <ReviewHostProvider host={host}>
      <Overlay allowExit={false} onRetry={startPlan} />
    </ReviewHostProvider>
  );
}
