import path from "node:path";
import { detectIfInstalled, parseJson, stringField } from "./parse";
import type { AgentAuth, AgentIo, CodingAgentAdapter } from "./types";
import { unusableAuth } from "./types";

const DISPLAY_NAME = "Claude Code";
const NO_KEY_REASON =
  "Claude Code has no Anthropic API key set. A Claude subscription login cannot be used by other apps, so PR Review Helper never reads it. Set ANTHROPIC_API_KEY or add a key in Settings.";
const SUBSCRIPTION_TOKEN_REASON =
  "ANTHROPIC_API_KEY holds a Claude subscription token, not a Console API key. Create an API key at console.anthropic.com.";

function claudeHome(io: AgentIo): string {
  return io.env("CLAUDE_CONFIG_DIR") ?? path.join(io.homedir(), ".claude");
}

function apiKeyAuth(secret: string, model?: string): AgentAuth {
  if (secret.startsWith("sk-ant-oat")) {
    return unusableAuth("anthropic", SUBSCRIPTION_TOKEN_REASON, { model });
  }
  return { provider: "anthropic", model, secret, kind: "api_key", usableForReview: true };
}

async function readSettings(io: AgentIo): Promise<{ model?: string; envKey?: string }> {
  const raw = await io.readFile(path.join(claudeHome(io), "settings.json"));
  const json = parseJson(raw);
  if (!json || typeof json !== "object") return {};
  const settings = json as Record<string, unknown>;
  const env = settings.env;
  return {
    model: stringField(settings.model),
    envKey:
      env && typeof env === "object"
        ? stringField((env as Record<string, unknown>).ANTHROPIC_API_KEY)
        : undefined,
  };
}

async function installed(io: AgentIo): Promise<boolean> {
  if (await io.which("claude")) return true;
  if (await io.fileExists(path.join(io.homedir(), ".claude.json"))) return true;
  const home = claudeHome(io);
  return await io.fileExists(path.join(home, "settings.json"));
}

export const claudeCodeAdapter: CodingAgentAdapter = {
  id: "claude-code",
  displayName: DISPLAY_NAME,
  provider: "anthropic",

  async detect(io) {
    return detectIfInstalled(this, io, installed);
  },

  /** API keys only: the Claude Code login itself is never read. */
  async resolveAuth(io) {
    const { model, envKey: settingsKey } = await readSettings(io);
    const envKey = io.env("ANTHROPIC_API_KEY")?.trim();
    if (envKey) return apiKeyAuth(envKey, model);
    if (settingsKey) return apiKeyAuth(settingsKey, model);
    return unusableAuth("anthropic", NO_KEY_REASON, { model });
  },
};
