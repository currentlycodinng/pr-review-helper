import { spawn } from "node:child_process";
import { existsSync, mkdirSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  buildCodebasePrompt,
  buildUserPrompt,
  ProviderError,
  REVIEW_PLAN_JSON_SCHEMA,
  SYSTEM_PROMPT,
} from "@pr-review-helper/core";
import type { AnnotateStreamEvent, ProviderClient } from "@pr-review-helper/core";

const WORK_DIR = path.join(os.tmpdir(), "pr-review-helper-vscode");

// VS Code started from the Dock does not inherit the shell PATH.
const CANDIDATES = [
  "/opt/homebrew/bin/claude",
  "/usr/local/bin/claude",
  path.join(os.homedir(), ".local/bin/claude"),
  path.join(os.homedir(), ".claude/local/claude"),
];

export function findClaude(configured: string): string | null {
  if (configured) return existsSync(configured) ? configured : null;
  for (const dir of (process.env.PATH ?? "").split(path.delimiter)) {
    const candidate = path.join(dir, "claude");
    if (dir && existsSync(candidate)) return candidate;
  }
  return CANDIDATES.find((candidate) => existsSync(candidate)) ?? null;
}

function childEnv(): NodeJS.ProcessEnv {
  const env = { ...process.env };
  // Run on the Claude login, never on an API key that happens to be set.
  delete env.ANTHROPIC_API_KEY;
  delete env.ANTHROPIC_AUTH_TOKEN;
  delete env.CLAUDECODE;
  return env;
}

interface StreamJsonMessage {
  type?: string;
  event?: {
    type?: string;
    index?: number;
    content_block?: { type?: string; name?: string };
    delta?: { type?: string; text?: string; partial_json?: string };
  };
  subtype?: string;
  is_error?: boolean;
  result?: unknown;
  structured_output?: unknown;
  usage?: {
    input_tokens?: number;
    output_tokens?: number;
    cache_creation_input_tokens?: number;
    cache_read_input_tokens?: number;
  };
}

/**
 * Runs the unmodified `claude -p` under the user's own Claude login: no tools,
 * no user settings, hooks or MCP servers. The JSON answer arrives as the input
 * of Claude Code's StructuredOutput tool, which is streamed through as text.
 */
export function createClaudeCodeClient(claudePath: string): ProviderClient {
  return {
    async *annotateReviewStream({ diff, context, settings, codebase }, options) {
      mkdirSync(WORK_DIR, { recursive: true });
      const args = [
        "-p",
        "--safe-mode",
        "--tools",
        "",
        "--no-session-persistence",
        "--output-format",
        "stream-json",
        "--verbose",
        "--include-partial-messages",
        "--model",
        settings.model,
        "--effort",
        "medium",
        "--json-schema",
        JSON.stringify(REVIEW_PLAN_JSON_SCHEMA),
        "--system-prompt",
        SYSTEM_PROMPT,
      ];
      const codebasePrompt = buildCodebasePrompt(codebase);
      const prompt = [codebasePrompt, buildUserPrompt(diff, context)].filter(Boolean).join("\n\n");

      const child = spawn(claudePath, args, { cwd: WORK_DIR, env: childEnv() });
      const kill = () => child.kill("SIGTERM");
      options?.signal?.addEventListener("abort", kill, { once: true });

      const queue: AnnotateStreamEvent[] = [];
      let wake: (() => void) | null = null;
      let finished = false;
      let failure: Error | null = null;
      const push = (event: AnnotateStreamEvent) => {
        queue.push(event);
        wake?.();
      };
      const finish = (error: Error | null) => {
        finished = true;
        failure = error;
        wake?.();
      };

      const blocks = new Map<number, { type?: string; name?: string }>();
      let schemaBlocks = 0;
      let streamedIndex: number | null = null;
      let streamed = "";
      let result: StreamJsonMessage | null = null;
      let stderr = "";
      let buffer = "";

      const handle = (msg: StreamJsonMessage) => {
        if (msg.type === "result") {
          result = msg;
          return;
        }
        const ev = msg.event;
        if (msg.type !== "stream_event" || !ev) return;
        if (ev.type === "message_start") blocks.clear();
        if (ev.type === "content_block_start" && ev.index !== undefined) {
          const block = ev.content_block ?? {};
          blocks.set(ev.index, block);
          if (block.type === "tool_use" && block.name === "StructuredOutput") {
            schemaBlocks += 1;
            if (schemaBlocks === 1) streamedIndex = ev.index;
          }
          return;
        }
        if (
          ev.type === "content_block_delta" &&
          ev.delta?.type === "input_json_delta" &&
          ev.delta.partial_json &&
          schemaBlocks === 1 &&
          ev.index === streamedIndex &&
          blocks.get(ev.index)?.name === "StructuredOutput"
        ) {
          streamed += ev.delta.partial_json;
          push({ type: "text_delta", text: ev.delta.partial_json });
        }
      };

      child.stdout.on("data", (chunk: Buffer) => {
        buffer += chunk.toString("utf8");
        const lines = buffer.split("\n");
        buffer = lines.pop() ?? "";
        for (const line of lines) {
          if (!line.trim()) continue;
          try {
            handle(JSON.parse(line) as StreamJsonMessage);
          } catch {
            // not JSON
          }
        }
      });
      child.stderr.on("data", (chunk: Buffer) => {
        stderr += chunk.toString("utf8");
      });
      child.on("error", (error) =>
        finish(new ProviderError(`Could not start Claude Code: ${error.message}`)),
      );
      child.on("close", (code) => {
        options?.signal?.removeEventListener("abort", kill);
        if (buffer.trim()) {
          try {
            handle(JSON.parse(buffer) as StreamJsonMessage);
          } catch {
            // not JSON
          }
        }
        const final = result as StreamJsonMessage | null;
        if (!final || final.is_error || final.subtype !== "success") {
          const detail =
            (typeof final?.result === "string" && final.result) ||
            stderr.trim().split("\n").slice(-3).join(" ") ||
            `claude exited with code ${code}`;
          return finish(new ProviderError(`Claude Code: ${detail}`));
        }
        if (final.structured_output === undefined) {
          return finish(new ProviderError("Claude Code returned no structured answer."));
        }
        if (schemaBlocks > 1 && streamed) {
          return finish(
            new ProviderError("Claude Code retried its answer mid-stream. Run the review again."),
          );
        }
        if (!streamed) push({ type: "text_delta", text: JSON.stringify(final.structured_output) });
        const usage = final.usage ?? {};
        push({
          type: "usage",
          inputTokens:
            (usage.input_tokens ?? 0) +
            (usage.cache_creation_input_tokens ?? 0) +
            (usage.cache_read_input_tokens ?? 0),
          outputTokens: usage.output_tokens,
        });
        finish(null);
      });

      child.stdin.end(prompt);

      while (true) {
        if (queue.length) {
          yield queue.shift()!;
          continue;
        }
        if (finished) break;
        await new Promise<void>((resolve) => {
          wake = resolve;
        });
        wake = null;
      }
      if (options?.signal?.aborted) return;
      if (failure) throw failure;
      yield { type: "done" };
    },

    async testConnection() {},
  };
}

/** Plain-text answer from `claude -p`, streamed through onText. */
export function askClaude(
  claudePath: string,
  input: { model: string; system: string; prompt: string },
  onText: (text: string) => void,
  signal: AbortSignal,
): Promise<void> {
  return new Promise((resolve, reject) => {
    mkdirSync(WORK_DIR, { recursive: true });
    const child = spawn(
      claudePath,
      [
        "-p",
        "--safe-mode",
        "--tools",
        "",
        "--no-session-persistence",
        "--output-format",
        "stream-json",
        "--verbose",
        "--include-partial-messages",
        "--model",
        input.model,
        "--effort",
        "low",
        "--system-prompt",
        input.system,
      ],
      { cwd: WORK_DIR, env: childEnv() },
    );
    const kill = () => child.kill("SIGTERM");
    signal.addEventListener("abort", kill, { once: true });
    let streamed = false;
    let result: StreamJsonMessage | null = null;
    let stderr = "";
    let buffer = "";
    const handle = (msg: StreamJsonMessage) => {
      if (msg.type === "result") {
        result = msg;
        return;
      }
      const ev = msg.event;
      if (
        msg.type === "stream_event" &&
        ev?.type === "content_block_delta" &&
        ev.delta?.type === "text_delta" &&
        ev.delta.text
      ) {
        streamed = true;
        onText(ev.delta.text);
      }
    };
    child.stdout.on("data", (chunk: Buffer) => {
      buffer += chunk.toString("utf8");
      const lines = buffer.split("\n");
      buffer = lines.pop() ?? "";
      for (const line of lines) {
        if (!line.trim()) continue;
        try {
          handle(JSON.parse(line) as StreamJsonMessage);
        } catch {
          // not JSON
        }
      }
    });
    child.stderr.on("data", (chunk: Buffer) => {
      stderr += chunk.toString("utf8");
    });
    child.on("error", (error) =>
      reject(new Error(`Could not start Claude Code: ${error.message}`)),
    );
    child.on("close", (code) => {
      signal.removeEventListener("abort", kill);
      if (buffer.trim()) {
        try {
          handle(JSON.parse(buffer) as StreamJsonMessage);
        } catch {
          // not JSON
        }
      }
      if (signal.aborted) return resolve();
      const final = result as StreamJsonMessage | null;
      if (!final || final.is_error || final.subtype !== "success") {
        const detail =
          (typeof final?.result === "string" && final.result) ||
          stderr.trim().split("\n").slice(-3).join(" ") ||
          `claude exited with code ${code}`;
        return reject(new Error(`Claude Code: ${detail}`));
      }
      if (!streamed && typeof final.result === "string") onText(final.result);
      resolve();
    });
    child.stdin.end(input.prompt);
  });
}
