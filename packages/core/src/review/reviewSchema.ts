import { ATTENTION_LEVELS, FILE_ROLES, UNIT_KINDS } from "../types";

/**
 * JSON schema for the structured `ReviewPlan` output. Shared by every
 * provider so behavior is consistent regardless of which model produced it.
 *
 * Every field is listed in `required` (including ones that are conceptually
 * optional, like `hunkId`) with a nullable type where needed — this matches
 * both Anthropic's `output_config.format` and OpenAI-style "strict" JSON
 * schema mode, which both want every property declared as required.
 */
export const REVIEW_PLAN_JSON_SCHEMA = {
  type: "object",
  properties: {
    brief: {
      type: "object",
      description: "Orientation for the reviewer before the walkthrough. Emit first.",
      properties: {
        goal: {
          type: "string",
          description:
            "What this change is trying to achieve, in 1-2 plain sentences, inferred from the title, description and diff.",
        },
        scopeNotes: {
          type: "string",
          description:
            "Where the diff does more, less or something different from what the title/description claims (unmentioned behavior changes, missing pieces). Empty string when it matches.",
        },
      },
      required: ["goal", "scopeNotes"],
      additionalProperties: false,
    },
    units: {
      type: "array",
      description:
        "Review units in walk order. For each feature: change unit(s) first, then the matching tests unit. Never mix production and test files in one unit.",
      items: {
        type: "object",
        properties: {
          id: {
            type: "string",
            description:
              "Unique kebab-case slug (e.g. 'add-retry-policy'). Tests units end with '-tests'.",
          },
          kind: {
            type: "string",
            enum: UNIT_KINDS,
            description:
              "'change' = production and optional config only. 'tests' = test files only. Never mix.",
          },
          title: {
            type: "string",
            description: "Short human title for this review unit.",
          },
          context: {
            type: "string",
            description:
              "Why this change was made (intent from PR description and diff). Not a verify/check list. 2-5 sentences.",
          },
          attention: {
            type: "string",
            enum: ATTENTION_LEVELS,
            description:
              "'high' = changes behavior, data, auth/security, money, concurrency or a public API; 'low' = mechanical (renames, formatting, generated, config bumps, straightforward tests); otherwise 'normal'.",
          },
          focus: {
            type: "string",
            description:
              "One or two sentences naming the specific thing in this unit a reviewer should look at hardest and why. Empty string for low-attention units.",
          },
          flags: {
            type: "array",
            description:
              "Things in this unit's hunks that look odd. Empty array when nothing does. Never pad.",
            items: {
              type: "object",
              properties: {
                hunkId: {
                  type: "string",
                  description: "Hunk id ('path#index') from this unit where the issue is.",
                },
                note: {
                  type: "string",
                  description: "One or two sentences: what looks off and why it matters.",
                },
              },
              required: ["hunkId", "note"],
              additionalProperties: false,
            },
          },
          files: {
            type: "array",
            description: "Files for this unit only.",
            items: {
              type: "object",
              properties: {
                fileId: {
                  type: "string",
                  description: "The file path exactly as it appears in the diff.",
                },
                hunkIds: {
                  type: "array",
                  items: { type: "string" },
                  description:
                    "Hunk ids for this unit ('path#index'). Empty array = whole file (only when every hunk belongs here).",
                },
                role: {
                  type: "string",
                  enum: FILE_ROLES,
                  description:
                    "schema_or_model | core_logic | consumer_or_call_site | test | config_or_generated",
                },
              },
              required: ["fileId", "hunkIds", "role"],
              additionalProperties: false,
            },
          },
        },
        required: ["id", "kind", "title", "context", "attention", "focus", "flags", "files"],
        additionalProperties: false,
      },
    },
  },
  required: ["brief", "units"],
  additionalProperties: false,
} as const;
