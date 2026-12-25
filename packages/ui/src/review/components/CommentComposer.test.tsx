import { useReviewStore } from "@pr-review-helper/ui/review/store";
import { act, fireEvent, render, screen } from "@testing-library/react";
import type { AskHandlers } from "@pr-review-helper/ui/review/host";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { CommentComposer } from "./CommentComposer";

describe("CommentComposer", () => {
  beforeEach(() => useReviewStore.setState(useReviewStore.getInitialState()));
  it("renders the line range label and autofocuses the textarea", () => {
    render(
      <CommentComposer
        filePath="src/foo.ts"
        startLine={12}
        endLine={15}
        onSave={vi.fn()}
        onCancel={vi.fn()}
      />,
    );

    expect(screen.getByTestId("comment-composer")).toHaveTextContent("src/foo.ts:L12–L15");
    const input = screen.getByTestId("comment-composer-input");
    expect(input).toHaveFocus();
    expect(input.className).toMatch(/font-sans/);
    expect(input.className).toMatch(/\btext-base\b/);
  });

  it("saves with Ctrl+Enter when body is non-empty", () => {
    const onSave = vi.fn();
    render(
      <CommentComposer
        filePath="a.ts"
        startLine={1}
        endLine={1}
        onSave={onSave}
        onCancel={vi.fn()}
      />,
    );

    const input = screen.getByTestId("comment-composer-input");
    fireEvent.change(input, { target: { value: "needs tests" } });
    fireEvent.keyDown(input, { key: "Enter", ctrlKey: true });
    expect(onSave).toHaveBeenCalledWith("needs tests");
  });

  it("does not save empty body on Ctrl+Enter", () => {
    const onSave = vi.fn();
    render(
      <CommentComposer
        filePath="a.ts"
        startLine={1}
        endLine={1}
        onSave={onSave}
        onCancel={vi.fn()}
      />,
    );

    fireEvent.keyDown(screen.getByTestId("comment-composer-input"), {
      key: "Enter",
      ctrlKey: true,
    });
    expect(onSave).not.toHaveBeenCalled();
  });

  it("cancels on Escape", () => {
    const onCancel = vi.fn();
    render(
      <CommentComposer
        filePath="a.ts"
        startLine={1}
        endLine={1}
        onSave={vi.fn()}
        onCancel={onCancel}
      />,
    );

    fireEvent.keyDown(screen.getByTestId("comment-composer-input"), {
      key: "Escape",
    });
    expect(onCancel).toHaveBeenCalled();
  });

  it("Enter alone does not save (allows newlines)", () => {
    const onSave = vi.fn();
    render(
      <CommentComposer
        filePath="a.ts"
        startLine={1}
        endLine={1}
        onSave={onSave}
        onCancel={vi.fn()}
      />,
    );

    const input = screen.getByTestId("comment-composer-input");
    fireEvent.change(input, { target: { value: "line" } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(onSave).not.toHaveBeenCalled();
  });

  it("rewrites notes into a comment with Mod+J and can go back to the notes", () => {
    let handlers: AskHandlers | undefined;
    const onWrite = vi.fn((_notes: string, h: AskHandlers) => {
      handlers = h;
      return { cancel: vi.fn() };
    });
    render(
      <CommentComposer
        filePath="a.ts"
        startLine={1}
        endLine={2}
        onSave={vi.fn()}
        onCancel={vi.fn()}
        onWrite={onWrite}
      />,
    );

    const input = screen.getByTestId("comment-composer-input");
    fireEvent.change(input, { target: { value: "this swallows the error i think" } });
    fireEvent.keyDown(input, { key: "j", metaKey: true });
    expect(onWrite).toHaveBeenCalledWith("this swallows the error i think", expect.anything());
    expect(screen.getByTestId("comment-composer-save")).toBeDisabled();

    act(() => {
      handlers?.onText("This catch ");
      handlers?.onText("swallows the error.");
      handlers?.onDone();
    });
    expect(input).toHaveValue("This catch swallows the error.");
    expect(screen.getByTestId("comment-composer-save")).toBeEnabled();

    fireEvent.click(screen.getByTestId("comment-composer-restore"));
    expect(input).toHaveValue("this swallows the error i think");
  });

  it("keeps the notes and shows the error when writing fails", () => {
    render(
      <CommentComposer
        filePath="a.ts"
        startLine={1}
        endLine={1}
        onSave={vi.fn()}
        onCancel={vi.fn()}
        onWrite={(_notes, h) => {
          h.onError("Claude is busy");
          return { cancel: vi.fn() };
        }}
      />,
    );
    const input = screen.getByTestId("comment-composer-input");
    fireEvent.change(input, { target: { value: "rough" } });
    fireEvent.click(screen.getByTestId("comment-composer-write"));
    expect(input).toHaveValue("rough");
    expect(screen.getByRole("alert")).toHaveTextContent("Claude is busy");
  });
});
