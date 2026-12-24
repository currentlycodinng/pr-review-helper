import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { Button, Kbd, Spinner, Textarea } from "@pr-review-helper/ui";
import { askAboutSelection, useAskStore } from "@pr-review-helper/ui/review/ask";
import { useReviewStore } from "@pr-review-helper/ui/review/store";
import {
  displayLineNumber,
  formatLineRangeLabel,
  linesInSelection,
} from "@pr-review-helper/ui/review/commentTypes";
import { ModEnterChord } from "./ShortcutKeys";

/**
 * Side panel for questions about the PR, one part, or selected lines.
 * `data-review-own-keys` keeps the overlay's global shortcuts out of it.
 */
export function AskPanel() {
  const open = useAskStore((s) => s.open);
  const scope = useAskStore((s) => s.scope);
  const turns = useAskStore((s) => s.turns);
  const send = useAskStore((s) => s.send);
  const close = useAskStore((s) => s.close);
  const [draft, setDraft] = useState("");
  const [showCode, setShowCode] = useState(false);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const busy = turns.some((turn) => turn.status === "streaming");
  const lastAnswer = turns[turns.length - 1]?.answer;

  useEffect(() => {
    if (open) inputRef.current?.focus();
  }, [open, scope]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" });
  }, [turns.length, lastAnswer]);

  if (!open || !scope) return null;

  function submit() {
    if (!draft.trim() || busy) return;
    send(draft);
    setDraft("");
  }

  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Escape") {
      event.preventDefault();
      close();
      return;
    }
    if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
      event.preventDefault();
      submit();
    }
  }

  return (
    <aside
      data-review-own-keys
      data-testid="ask-panel"
      aria-label="Ask about this code"
      className="fixed inset-y-0 right-0 z-[2147483000] flex w-[min(30rem,100vw)] flex-col border-l border-border-strong bg-background text-foreground shadow-2xl"
    >
      <header className="flex items-start gap-3 border-b border-border px-4 py-3">
        <div className="min-w-0 flex-1">
          <p className="m-0 text-sm text-muted">Ask about</p>
          <p className="m-0 truncate font-mono text-sm" title={scope.label}>
            {scope.label}
          </p>
          <button
            type="button"
            className="mt-1 cursor-pointer border-0 bg-transparent p-0 text-sm text-muted underline"
            onClick={() => setShowCode((value) => !value)}
          >
            {showCode ? "Hide code" : "Show code"}
          </button>
        </div>
        <Button variant="secondary" size="sm" onClick={close} aria-label="Close">
          Close
          <Kbd>Esc</Kbd>
        </Button>
      </header>
      {showCode && (
        <pre className="m-0 max-h-56 overflow-auto border-b border-border bg-surface-raised px-4 py-2 font-mono text-xs leading-5">
          {scope.code}
        </pre>
      )}
      <div className="flex-1 space-y-5 overflow-y-auto px-4 py-4" aria-live="polite">
        {turns.length === 0 && (
          <p className="m-0 text-sm text-muted">
            Ask what this code does, why it changed, or whether something is safe. The answer uses
            the PR, its goal and this code.
          </p>
        )}
        {turns.map((turn, index) => (
          <div key={index} className="space-y-2">
            <p className="m-0 whitespace-pre-wrap border-l-2 border-primary pl-3 text-base">
              {turn.question}
            </p>
            {turn.answer && (
              <div className="whitespace-pre-wrap text-base leading-[1.65]">{turn.answer}</div>
            )}
            {turn.status === "streaming" && !turn.answer && <Spinner size={14} label="Thinking" />}
            {turn.status === "error" && (
              <p className="m-0 text-sm text-warning" role="alert">
                {turn.error}
              </p>
            )}
          </div>
        ))}
        <div ref={endRef} />
      </div>
      <div className="border-t border-border px-4 py-3">
        <Textarea
          ref={inputRef}
          value={draft}
          placeholder={turns.length ? "Ask a follow-up…" : "Ask a question…"}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={onKeyDown}
          aria-label="Question"
          data-testid="ask-input"
        />
        <div className="mt-2 flex justify-end">
          <Button
            size="sm"
            disabled={!draft.trim() || busy}
            onClick={submit}
            data-testid="ask-send"
          >
            {busy ? "Answering…" : "Ask"}
            <ModEnterChord />
          </Button>
        </div>
      </div>
    </aside>
  );
}

/** Shown while lines are selected: ask about them or start a comment. */
export function SelectionAskBar({ unitId }: { unitId?: string }) {
  const uiMode = useReviewStore((s) => s.uiMode);
  const lineSelection = useReviewStore((s) => s.lineSelection);
  const selectableLines = useReviewStore((s) => s.selectableLines);
  const composerOpen = useReviewStore((s) => s.composerOpen);
  const askOpen = useAskStore((s) => s.open);
  if (uiMode !== "comment" || !lineSelection || composerOpen || askOpen) return null;
  const lines = linesInSelection(selectableLines, lineSelection);
  const first = lines[0];
  const last = lines[lines.length - 1];
  const start = first ? displayLineNumber(first) : undefined;
  const end = last ? displayLineNumber(last) : undefined;
  if (!first || start === undefined || end === undefined) return null;
  return (
    <div
      data-testid="selection-ask-bar"
      className="fixed bottom-4 left-1/2 z-[2147482000] flex -translate-x-1/2 items-center gap-3 border border-border-strong bg-background px-3 py-2 text-sm text-foreground shadow-xl"
    >
      <span className="font-mono text-muted">
        {formatLineRangeLabel(first.filePath, Math.min(start, end), Math.max(start, end))}
      </span>
      <Button size="sm" onClick={() => askAboutSelection("", unitId)} data-testid="selection-ask">
        Ask
        <Kbd>A</Kbd>
      </Button>
      <Button
        variant="secondary"
        size="sm"
        onClick={() => useReviewStore.getState().openComposer()}
      >
        Comment
        <Kbd>Enter</Kbd>
      </Button>
    </div>
  );
}
