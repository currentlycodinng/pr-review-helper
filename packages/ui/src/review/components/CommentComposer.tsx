import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import type { AskHandlers } from "@pr-review-helper/ui/review/host";
import { formatLineRangeLabel } from "@pr-review-helper/ui/review/commentTypes";
import { Button, Kbd, Textarea } from "@pr-review-helper/ui";
import { useReviewStore } from "@pr-review-helper/ui/review/store";
import { ModEnterChord, ShortcutKeys } from "./ShortcutKeys";

interface CommentComposerProps {
  filePath: string;
  startLine: number;
  endLine: number;
  onSave: (body: string) => void;
  onCancel: () => void;
  /** Ask the model about the selected lines instead of saving a draft. */
  onAsk?: (question: string) => void;
  /** Rewrite rough notes into a review comment, streamed into the box. */
  onWrite?: (notes: string, handlers: AskHandlers) => { cancel(): void } | null;
}

/**
 * Inline markdown draft composer. Enter inserts a newline;
 * ⌘/Ctrl+Enter saves; Esc cancels.
 */
export function CommentComposer({
  filePath,
  startLine,
  endLine,
  onSave,
  onCancel,
  onAsk,
  onWrite,
}: CommentComposerProps) {
  const body = useReviewStore((s) => s.composerText);
  const setBody = useReviewStore((s) => s.setComposerText);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const writeRef = useRef<{ cancel(): void } | null>(null);
  const [writing, setWriting] = useState(false);
  const [notes, setNotes] = useState<string | null>(null);
  const [writeError, setWriteError] = useState<string | null>(null);

  useEffect(() => {
    if (useReviewStore.getState().composerAutoFocus) textareaRef.current?.focus();
    return () => writeRef.current?.cancel();
  }, []);

  const canSave = body.trim().length > 0 && !writing;
  const canWrite = Boolean(onWrite) && body.trim().length > 0 && !writing;

  function write(): void {
    if (!onWrite || !canWrite) return;
    const rough = body;
    setWriteError(null);
    setNotes(rough);
    setBody("");
    setWriting(true);
    const append = (text: string) => setBody(useReviewStore.getState().composerText + text);
    writeRef.current = onWrite(rough, {
      onText: append,
      onDone: () => {
        writeRef.current = null;
        setWriting(false);
        textareaRef.current?.focus();
      },
      onError: (message) => {
        writeRef.current = null;
        setWriting(false);
        setBody(rough);
        setNotes(null);
        setWriteError(message);
      },
    });
    if (!writeRef.current) {
      setWriting(false);
      setBody(rough);
      setNotes(null);
    }
  }

  function restoreNotes(): void {
    if (notes === null) return;
    writeRef.current?.cancel();
    writeRef.current = null;
    setWriting(false);
    setBody(notes);
    setNotes(null);
    textareaRef.current?.focus();
  }

  function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>): void {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      if (writing) restoreNotes();
      else onCancel();
      return;
    }
    if (event.key.toLowerCase() === "j" && (event.metaKey || event.ctrlKey)) {
      event.preventDefault();
      event.stopPropagation();
      write();
      return;
    }
    if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
      event.preventDefault();
      event.stopPropagation();
      if (canSave) onSave(body);
    }
  }

  return (
    <div
      className="border border-border bg-background px-3 py-3"
      data-testid="comment-composer"
      role="form"
      aria-label="Draft review comment"
    >
      <div className="mb-2 font-mono text-sm text-muted">
        {formatLineRangeLabel(filePath, startLine, endLine)}
      </div>
      <Textarea
        ref={textareaRef}
        placeholder={
          onWrite
            ? "Line comment, or rough notes for Write Comment (markdown supported)…"
            : "Line comment (markdown supported)…"
        }
        value={body}
        readOnly={writing}
        onChange={(e) => setBody(e.target.value)}
        onKeyDown={handleKeyDown}
        aria-label="Comment body"
        data-testid="comment-composer-input"
      />
      {writeError && (
        <p className="mt-2 m-0 text-sm text-danger" role="alert">
          {writeError}
        </p>
      )}
      <div className="mt-2 flex flex-wrap items-center justify-end gap-2">
        {notes !== null && (
          <Button
            variant="secondary"
            size="sm"
            onClick={restoreNotes}
            data-testid="comment-composer-restore"
          >
            Back to My Notes
          </Button>
        )}
        <Button variant="secondary" size="sm" onClick={onCancel}>
          Cancel
          <Kbd>Esc</Kbd>
        </Button>
        {onAsk && (
          <Button
            variant="secondary"
            size="sm"
            onClick={() => onAsk(body)}
            data-testid="comment-composer-ask"
          >
            Ask About These Lines
          </Button>
        )}
        {onWrite && (
          <Button
            variant="secondary"
            size="sm"
            disabled={!canWrite}
            onClick={write}
            data-testid="comment-composer-write"
            className="disabled:opacity-40"
          >
            {writing ? "Writing…" : "Write Comment"}
            <ShortcutKeys keys={["mod", "J"]} join="chord" />
          </Button>
        )}
        <Button
          size="sm"
          disabled={!canSave}
          onClick={() => {
            if (canSave) onSave(body);
          }}
          data-testid="comment-composer-save"
          className="disabled:opacity-40"
        >
          Save Draft
          <ModEnterChord />
        </Button>
      </div>
    </div>
  );
}
