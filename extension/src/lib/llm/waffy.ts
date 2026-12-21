import type { ReasoningEffort, StageId } from "@/types";

// Settings select Waffy. The extension chooses the alias and effort for each request.
export const WAFFY_MODELS = {
  chat: { provider: "waffy", model: "waffy-chat", reasoning: "low" },
  computer: { provider: "waffy", model: "waffy-computer", reasoning: "medium" },
  t1: { provider: "waffy", model: "waffy-t1", reasoning: "high" },
  t2: { provider: "waffy", model: "waffy-t2", reasoning: "medium" },
  t3: { provider: "waffy", model: "waffy-t3", reasoning: "low" },
  step: { provider: "waffy", model: "waffy-step", reasoning: "none" },
} satisfies Record<
  StageId,
  { provider: "waffy"; model: string; reasoning: Exclude<ReasoningEffort, "default"> }
>;
