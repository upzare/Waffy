import type { ToolSet } from "ai";
import { COMPUTER_TOOLS } from "@/lib/computer/tools";
import { PROMPTS, type PromptBuilder } from "./prompts";
import { CHAT_TOOLS } from "@/lib/llm/tools/chat";
import { reportStatus, T2_TOOLS } from "@/lib/llm/tools/automate";
import { automationToolHandlers } from "./tools/handlers/automate";
import { browserToolHandlers, type ToolHandlers } from "./tools/handlers/common";
import type { FeatureFlags, StageId } from "@/types";

export type StreamMode = Exclude<StageId, "step">;

export const STAGE_TOOL_ACCESS = {
  chat: { mcp: true, memory: true },
  computer: { mcp: true, memory: true },
  t1: { mcp: true, memory: true },
  t2: { mcp: true, memory: true },
  t3: { mcp: false, memory: false },
  step: { mcp: false, memory: false },
} satisfies Record<StageId, { mcp: boolean; memory: boolean }>;

interface ModeConfig {
  tools: ToolSet;
  handlers?: ToolHandlers;
  prompt: PromptBuilder;
  toolFeatures?: Partial<Record<string, keyof FeatureFlags>>;
}

const chatToolConfig = {
  tools: CHAT_TOOLS,
  handlers: browserToolHandlers,
  toolFeatures: {
    webSearch: "featureSearch",
    webFetch: "featureSearch",
  },
} satisfies Omit<ModeConfig, "prompt">;

export const MODES: Record<StreamMode, ModeConfig> = {
  chat: {
    ...chatToolConfig,
    prompt: PROMPTS.chat,
  },
  computer: {
    ...chatToolConfig,
    tools: { ...CHAT_TOOLS, ...COMPUTER_TOOLS },
    prompt: PROMPTS.computer,
  },
  t1: {
    tools: {},
    prompt: PROMPTS.t1,
  },
  t2: {
    tools: T2_TOOLS,
    handlers: automationToolHandlers,
    prompt: PROMPTS.t2,
  },
  t3: {
    tools: { reportStatus },
    prompt: PROMPTS.t3,
  },
};

export function resolveBuiltInTools(
  { tools, toolFeatures }: ModeConfig,
  flags: FeatureFlags,
  imageInput: boolean
): ToolSet {
  if (!toolFeatures && imageInput) return tools;

  return Object.fromEntries(
    Object.entries(tools).filter(([name]) => {
      if (!imageInput && name === "captureScreenshot") return false;
      const flag = toolFeatures?.[name];
      return !flag || flags[flag];
    })
  );
}
