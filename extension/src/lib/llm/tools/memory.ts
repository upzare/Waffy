import { tool, type ToolSet } from "ai";
import { z } from "zod";
import { recallMemories, rememberFact } from "@/lib/memory/engine";

export const MEMORY_TOOLS = {
  rememberFact: tool({
    description: "Save one lasting fact the user shared about their identity, work, location, language or preferences.",
    inputSchema: z.object({
      fact: z
        .string()
        .trim()
        .min(1)
        .describe('One sentence starting with "The user".'),
    }),
    execute: ({ fact }) => rememberFact(fact),
  }),
  recallMemories: tool({
    description: "Find saved user facts needed for personalization or memory questions.",
    inputSchema: z.object({
      query: z
        .string()
        .trim()
        .min(1)
        .describe('2 to 6 topic words, e.g. "current project".'),
    }),
    execute: ({ query }) => recallMemories(query),
  }),
} as ToolSet;