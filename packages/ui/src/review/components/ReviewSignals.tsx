import type { AttentionLevel, ReviewBrief, ReviewFlag } from "@pr-review-helper/ui/review/types";
import { cn } from "@pr-review-helper/ui";

const ATTENTION_LABEL: Record<AttentionLevel, string | null> = {
  high: "Look closely",
  normal: null,
  low: "Skim",
};

export function AttentionBadge({
  attention,
  flagCount = 0,
  className,
}: {
  attention?: AttentionLevel;
  flagCount?: number;
  className?: string;
}) {
  const label = attention ? ATTENTION_LABEL[attention] : null;
  if (!label && flagCount === 0) return null;
  return (
    <span className={cn("inline-flex flex-wrap items-center gap-1.5", className)}>
      {label && (
        <span
          className={cn(
            "rounded border px-1.5 py-px text-[0.6875rem] font-medium leading-4",
            attention === "high"
              ? "border-warning/40 bg-warning/10 text-warning"
              : "border-border text-faint",
          )}
          data-testid={`attention-${attention}`}
        >
          {label}
        </span>
      )}
      {flagCount > 0 && (
        <span
          className="rounded border border-danger/40 bg-danger-muted px-1.5 py-px text-[0.6875rem] font-medium leading-4 text-danger"
          data-testid="flag-count"
        >
          {flagCount} odd {flagCount === 1 ? "spot" : "spots"}
        </span>
      )}
    </span>
  );
}

export function ReviewBriefCard({ brief }: { brief: ReviewBrief }) {
  return (
    <section
      className="mb-6 rounded-lg border border-primary/30 bg-primary-muted px-4 py-3"
      aria-label="What this change is for"
      data-testid="review-brief"
    >
      <h3 className="m-0 text-xs font-semibold uppercase tracking-wide text-primary">Goal</h3>
      <p className="mb-0 mt-1 text-[0.9375rem] leading-relaxed text-foreground">{brief.goal}</p>
      {brief.scopeNotes && (
        <>
          <h3 className="mb-0 mt-3 text-xs font-semibold uppercase tracking-wide text-warning">
            Not in the description
          </h3>
          <p
            className="mb-0 mt-1 text-[0.9375rem] leading-relaxed text-foreground"
            data-testid="review-brief-scope"
          >
            {brief.scopeNotes}
          </p>
        </>
      )}
    </section>
  );
}

export function UnitFocus({ focus, flags }: { focus?: string; flags?: ReviewFlag[] }) {
  if (!focus && !flags?.length) return null;
  return (
    <div className="mt-4 flex flex-col gap-3">
      {focus && (
        <div data-testid="unit-focus">
          <h3 className="m-0 text-xs font-semibold uppercase tracking-wide text-warning">
            Focus on
          </h3>
          <p className="mb-0 mt-1 text-sm leading-relaxed text-foreground">{focus}</p>
        </div>
      )}
      {flags && flags.length > 0 && (
        <div data-testid="unit-flags">
          <h3 className="m-0 text-xs font-semibold uppercase tracking-wide text-danger">
            Looks odd
          </h3>
          <ul className="mb-0 mt-1 flex list-none flex-col gap-2 p-0">
            {flags.map((flag) => (
              <li key={`${flag.hunkId}:${flag.note}`} className="text-sm leading-relaxed">
                <span className="block font-mono text-xs text-muted">
                  {flagLocation(flag.hunkId)}
                </span>
                {flag.note}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

/** Callout rendered above the flagged hunk in the diff. */
export function HunkFlags({ notes }: { notes: string[] }) {
  return (
    <div
      className="border-y border-danger/40 bg-danger-muted px-3 py-2 text-sm leading-relaxed text-foreground"
      role="note"
      data-testid="hunk-flag"
    >
      {notes.map((note) => (
        <p key={note} className="m-0">
          <span className="mr-1.5 font-semibold text-danger">Looks odd:</span>
          {note}
        </p>
      ))}
    </div>
  );
}

function flagLocation(hunkId: string): string {
  const hash = hunkId.lastIndexOf("#");
  if (hash < 0) return hunkId;
  const path = hunkId.slice(0, hash);
  const file = path.slice(path.lastIndexOf("/") + 1);
  return `${file}, change ${Number(hunkId.slice(hash + 1)) + 1}`;
}
