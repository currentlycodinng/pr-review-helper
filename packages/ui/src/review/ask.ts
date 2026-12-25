import { create } from "zustand";
import type { DiffHunk, ParsedDiff, ReviewUnit } from "@pr-review-helper/ui/review/types";
import { getActiveReviewHost, type AskHandlers } from "./host";
import { useReviewStore } from "./store";
import {
  displayLineNumber,
  formatLineRangeLabel,
  linesInSelection,
  type SelectableLine,
} from "./commentTypes";

export interface AskTurn {
  question: string;
  answer: string;
  status: "streaming" | "done" | "error";
  error?: string;
}

interface AskScope {
  label: string;
  code: string;
  filePath?: string;
  unitId?: string;
}

interface AskState {
  open: boolean;
  scope: AskScope | null;
  turns: AskTurn[];
  cancel: (() => void) | null;
  start: (scope: AskScope, question?: string) => void;
  send: (question: string) => void;
  close: () => void;
}

const MARK = { add: "+", del: "-", context: " " } as const;

function hunkText(hunk: DiffHunk): string {
  const rows = hunk.lines.map((line) => {
    const number = line.type === "del" ? line.oldLine : line.newLine;
    return `${String(number ?? "").padStart(5)} ${MARK[line.type]} ${line.content}`;
  });
  return [hunk.header, ...rows].join("\n");
}

function selectionCode(lines: SelectableLine[]): string {
  return lines
    .map(
      (line) =>
        `${String(displayLineNumber(line) ?? "").padStart(5)} ${MARK[line.type]} ${line.content}`,
    )
    .join("\n");
}

export function unitCode(diff: ParsedDiff, unit: ReviewUnit): string {
  return unit.files
    .map((ref) => {
      const file = diff.files.find((f) => f.path === ref.fileId);
      if (!file) return "";
      const hunks = ref.hunkIds.length
        ? file.hunks.filter((hunk) => ref.hunkIds.includes(hunk.id))
        : file.hunks;
      return [`--- ${file.path}`, ...hunks.map(hunkText)].join("\n");
    })
    .filter(Boolean)
    .join("\n\n");
}

export const useAskStore = create<AskState>((set, get) => ({
  open: false,
  scope: null,
  turns: [],
  cancel: null,

  start: (scope, question) => {
    get().cancel?.();
    set({ open: true, scope, turns: [], cancel: null });
    if (question?.trim()) get().send(question);
  },

  send: (raw) => {
    const question = raw.trim();
    const { scope, turns } = get();
    const host = getActiveReviewHost();
    if (!question || !scope || !host?.ask) return;
    if (turns.some((turn) => turn.status === "streaming")) return;

    const review = useReviewStore.getState();
    if (!review.prContext) return;
    const unit = scope.unitId
      ? review.plan?.units.find((candidate) => candidate.id === scope.unitId)
      : undefined;
    const index = turns.length;
    const update = (patch: Partial<AskTurn>) =>
      set((state) => ({
        turns: state.turns.map((turn, i) => (i === index ? { ...turn, ...patch } : turn)),
      }));

    set({ turns: [...turns, { question, answer: "", status: "streaming" }] });
    const { cancel } = host.ask(
      {
        question,
        history: turns
          .filter((turn) => turn.status === "done")
          .map(({ question: q, answer }) => ({ question: q, answer })),
        context: review.prContext,
        brief: review.plan?.brief,
        unit: unit ? { title: unit.title, context: unit.context } : undefined,
        scopeLabel: scope.label,
        code: scope.code,
        filePath: scope.filePath,
      },
      {
        onText: (text) =>
          set((state) => ({
            turns: state.turns.map((turn, i) =>
              i === index ? { ...turn, answer: turn.answer + text } : turn,
            ),
          })),
        onDone: () => {
          update({ status: "done" });
          set({ cancel: null });
        },
        onError: (message) => {
          update({ status: "error", error: message });
          set({ cancel: null });
        },
      },
    );
    set({ cancel });
  },

  close: () => {
    get().cancel?.();
    set({ open: false, cancel: null });
  },
}));

function selectionScope(unitId?: string): AskScope | null {
  const { selectableLines, lineSelection } = useReviewStore.getState();
  if (!lineSelection) return null;
  const lines = linesInSelection(selectableLines, lineSelection);
  const first = lines[0];
  const last = lines[lines.length - 1];
  const start = first ? displayLineNumber(first) : undefined;
  const end = last ? displayLineNumber(last) : undefined;
  if (!first || start === undefined || end === undefined) return null;
  return {
    label: formatLineRangeLabel(first.filePath, Math.min(start, end), Math.max(start, end)),
    code: `--- ${first.filePath}\n${selectionCode(lines)}`,
    filePath: first.filePath,
    unitId,
  };
}

/** Ask about the lines selected in comment mode. Returns false when nothing is selected. */
export function askAboutSelection(question: string, unitId?: string): boolean {
  const scope = selectionScope(unitId);
  if (!scope) return false;
  useReviewStore.getState().closeComposer();
  useAskStore.getState().start(scope, question);
  return true;
}

/**
 * Turn rough notes about the selected lines into a review comment, streamed through
 * `handlers`. Answers from the Ask panel go along as context. Null when it cannot run.
 */
export function writeCommentForSelection(
  notes: string,
  unitId: string | undefined,
  handlers: AskHandlers,
): { cancel(): void } | null {
  const host = getActiveReviewHost();
  const scope = selectionScope(unitId);
  const review = useReviewStore.getState();
  if (!host?.ask || !scope || !review.prContext || !notes.trim()) return null;
  const unit = unitId ? review.plan?.units.find((candidate) => candidate.id === unitId) : undefined;
  return host.ask(
    {
      purpose: "comment",
      question: notes.trim(),
      history: useAskStore
        .getState()
        .turns.filter((turn) => turn.status === "done")
        .map(({ question, answer }) => ({ question, answer })),
      context: review.prContext,
      brief: review.plan?.brief,
      unit: unit ? { title: unit.title, context: unit.context } : undefined,
      scopeLabel: scope.label,
      code: scope.code,
      filePath: scope.filePath,
    },
    handlers,
  );
}

export function askAboutUnit(unit: ReviewUnit): void {
  const { diff } = useReviewStore.getState();
  if (!diff) return;
  useAskStore.getState().start({
    label: unit.title,
    code: unitCode(diff, unit),
    filePath: unit.files.length === 1 ? unit.files[0].fileId : undefined,
    unitId: unit.id,
  });
}
