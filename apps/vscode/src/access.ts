import * as vscode from "vscode";
import { postProviderJson, readSseJsonStream } from "@pr-review-helper/core";
import { findClaude } from "./claudeCode";

/** How the extension reaches Claude: the user's own Claude Code CLI, or their API key. */
export type ClaudeAccess =
  { kind: "claudeCode"; claudePath: string } | { kind: "apiKey"; apiKey: string };

const CHOICE_KEY = "prReviewHelper.access";
const API_KEY_SECRET = "prReviewHelper.anthropicApiKey";

function claudePath(): string | null {
  const configured = vscode.workspace.getConfiguration("prReviewHelper").get<string>("claudePath");
  return findClaude(configured ?? "");
}

/** Asks how to connect and stores the answer. Returns null when the user backs out. */
export async function chooseAccess(context: vscode.ExtensionContext): Promise<ClaudeAccess | null> {
  const found = claudePath();
  const picked = await vscode.window.showQuickPick(
    [
      {
        label: "Claude Code",
        access: "claudeCode" as const,
        description: found ? "Uses your Claude Code sign-in and plan" : "claude CLI not found",
        detail: found
          ? `Runs ${found} on this machine. The extension never sees your Claude login.`
          : "Install Claude Code and sign in by running claude once, or set prReviewHelper.claudePath.",
      },
      {
        label: "Anthropic API key",
        access: "apiKey" as const,
        description: "Billed per request to your Anthropic account",
        detail: "Stored in VS Code's secret storage on this machine.",
      },
    ],
    { title: "PR Review Helper: Connect to Claude", ignoreFocusOut: true },
  );
  if (!picked) return null;

  if (picked.access === "claudeCode") {
    if (!found) {
      void vscode.window.showErrorMessage(
        "PR Review Helper: the claude CLI was not found. Install Claude Code and run claude once to sign in.",
      );
      return null;
    }
    await context.globalState.update(CHOICE_KEY, "claudeCode");
    return { kind: "claudeCode", claudePath: found };
  }

  const apiKey = await vscode.window.showInputBox({
    title: "Anthropic API key",
    prompt: "Create one at console.anthropic.com under API keys.",
    password: true,
    ignoreFocusOut: true,
    validateInput: (text) => (text.trim() ? null : "Paste an API key."),
  });
  if (!apiKey) return null;
  await context.secrets.store(API_KEY_SECRET, apiKey.trim());
  await context.globalState.update(CHOICE_KEY, "apiKey");
  return { kind: "apiKey", apiKey: apiKey.trim() };
}

/** The stored choice, or the picker on first use or when the stored choice stopped working. */
export async function resolveAccess(
  context: vscode.ExtensionContext,
): Promise<ClaudeAccess | null> {
  const choice = context.globalState.get<string>(CHOICE_KEY);
  // With nothing chosen yet, an installed Claude Code is used without asking.
  if (choice === "claudeCode" || choice === undefined) {
    const found = claudePath();
    if (found) {
      if (choice === undefined) await context.globalState.update(CHOICE_KEY, "claudeCode");
      return { kind: "claudeCode", claudePath: found };
    }
  }
  if (choice === "apiKey") {
    const apiKey = await context.secrets.get(API_KEY_SECRET);
    if (apiKey) return { kind: "apiKey", apiKey };
  }
  return chooseAccess(context);
}

export async function forgetAccess(context: vscode.ExtensionContext): Promise<void> {
  await context.secrets.delete(API_KEY_SECRET);
  await context.globalState.update(CHOICE_KEY, undefined);
}

/** Plain-text answer streamed from the Messages API. */
export async function askWithApiKey(
  apiKey: string,
  input: { model: string; system: string; prompt: string },
  onText: (text: string) => void,
  signal: AbortSignal,
): Promise<void> {
  const response = await postProviderJson(
    "https://api.anthropic.com/v1/messages",
    { "x-api-key": apiKey, "anthropic-version": "2023-06-01" },
    {
      model: input.model,
      max_tokens: 8000,
      stream: true,
      system: input.system,
      output_config: { effort: "low" },
      messages: [{ role: "user", content: input.prompt }],
    },
    "Claude",
    signal,
  );
  if (!response.body) throw new Error("Claude returned an empty stream.");
  for await (const event of readSseJsonStream(response.body, { signal })) {
    const ev = event as {
      type?: string;
      delta?: { type?: string; text?: string; stop_reason?: string };
      error?: { message?: string };
    };
    if (ev.type === "error") throw new Error(ev.error?.message ?? "Claude stream error.");
    if (ev.type === "content_block_delta" && ev.delta?.type === "text_delta" && ev.delta.text) {
      onText(ev.delta.text);
    }
    if (ev.type === "message_delta" && ev.delta?.stop_reason === "refusal") {
      throw new Error("Claude declined to answer this question.");
    }
  }
}
