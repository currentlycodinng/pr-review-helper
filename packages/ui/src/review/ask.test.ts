import { beforeEach, describe, expect, it, vi } from "vitest";
import { askAboutSelection, useAskStore, writeCommentForSelection } from "./ask";
import { createMemoryReviewHost, setActiveReviewHost, type AskRequest } from "./host";
import { useReviewStore } from "./store";
import type { SelectableLine } from "./commentTypes";

const lines: SelectableLine[] = [10, 11, 12].map((n, i) => ({
  id: `a.ts#0:${i}:RIGHT`,
  filePath: "a.ts",
  hunkId: "a.ts#0",
  lineIndex: i,
  side: "RIGHT",
  newLine: n,
  type: i === 1 ? "add" : "context",
  content: `line ${n}`,
}));

const context = { title: "T", description: "", baseRef: "main", headRef: "x" };

describe("ask about selected lines", () => {
  beforeEach(() => {
    useReviewStore.setState(useReviewStore.getInitialState());
    useAskStore.setState({ open: false, scope: null, turns: [], cancel: null });
    useReviewStore.setState({ selectableLines: lines, prContext: context });
  });

  it("click selects a line and shift-click extends from the anchor", () => {
    useReviewStore.getState().clickLine(lines[0].id, false);
    expect(useReviewStore.getState().uiMode).toBe("comment");
    useReviewStore.getState().clickLine(lines[2].id, true);
    expect(useReviewStore.getState().lineSelection).toEqual({ anchorIndex: 0, focusIndex: 2 });
  });

  it("sends the selected code with line numbers and streams the answer", () => {
    const requests: AskRequest[] = [];
    setActiveReviewHost(
      createMemoryReviewHost({
        ask: (request, handlers) => {
          requests.push(request);
          handlers.onText("Because ");
          handlers.onText("reasons.");
          handlers.onDone();
          return { cancel: vi.fn() };
        },
      }),
    );
    useReviewStore.getState().clickLine(lines[0].id, false);
    useReviewStore.getState().clickLine(lines[1].id, true);

    expect(askAboutSelection("Why?")).toBe(true);

    expect(requests[0].scopeLabel).toBe("a.ts:L10–L11");
    expect(requests[0].code).toContain("   11 + line 11");
    expect(requests[0].code).not.toContain("line 12");
    expect(useAskStore.getState().turns[0]).toMatchObject({
      question: "Why?",
      answer: "Because reasons.",
      status: "done",
    });

    useAskStore.getState().send("And then?");
    expect(requests[1].history).toEqual([{ question: "Why?", answer: "Because reasons." }]);
  });

  it("sends notes for a comment with the selection and earlier answers", () => {
    const requests: AskRequest[] = [];
    setActiveReviewHost(
      createMemoryReviewHost({
        ask: (request, handlers) => {
          requests.push(request);
          handlers.onDone();
          return { cancel: vi.fn() };
        },
      }),
    );
    useAskStore.setState({
      turns: [{ question: "Why?", answer: "It retries.", status: "done" }],
    });
    useReviewStore.getState().clickLine(lines[1].id, false);

    const handlers = { onText: vi.fn(), onDone: vi.fn(), onError: vi.fn() };
    expect(writeCommentForSelection("  retry is unbounded ", undefined, handlers)).not.toBeNull();
    expect(requests[0]).toMatchObject({
      purpose: "comment",
      question: "retry is unbounded",
      scopeLabel: "a.ts:L11",
      history: [{ question: "Why?", answer: "It retries." }],
    });
    expect(handlers.onDone).toHaveBeenCalled();
    expect(writeCommentForSelection("   ", undefined, handlers)).toBeNull();
  });
});
