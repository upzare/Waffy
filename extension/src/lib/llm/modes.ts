import type { ToolSet } from "ai";
import type { FeatureFlags, StageId } from "@/types";
import { COMPUTER_TOOLS } from "@/lib/computer/tools";
import { CHAT_TOOLS } from "./tools/chat";
import { reportStatus, T2_TOOLS } from "./tools/automate";
import { automationToolHandlers } from "./tools/handlers/automate";
import { browserToolHandlers, type ToolHandlers } from "./tools/handlers/common";

export type StreamMode = Exclude<StageId, "step">;

interface ModeConfig {
  tools: ToolSet;
  handlers?: ToolHandlers;
  mcp?: boolean;
  memory?: boolean;
}

const chat = {
  tools: CHAT_TOOLS,
  handlers: browserToolHandlers,
  mcp: true,
  memory: true,
};

export const MODES: Record<StreamMode, ModeConfig> = {
  chat,
  computer: { ...chat, tools: { ...CHAT_TOOLS, ...COMPUTER_TOOLS } },
  t1: chat,
  t2: { tools: T2_TOOLS, handlers: automationToolHandlers, mcp: true, memory: true },
  t3: { tools: { reportStatus } },
};

export function resolveBuiltInTools(
  { tools }: ModeConfig,
  { featureSearch }: FeatureFlags,
  imageInput: boolean
): ToolSet {
  if (featureSearch && imageInput) return tools;

  const enabled = { ...tools };
  if (!featureSearch) {
    delete enabled.webSearch;
    delete enabled.webFetch;
  }
  if (!imageInput) delete enabled.captureScreenshot;
  return enabled;
}
