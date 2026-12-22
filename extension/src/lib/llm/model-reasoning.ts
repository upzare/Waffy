import type { streamText } from "ai";
import type { ModelCapabilities, ModelConfig } from "@/types";

type ReasoningOptions = Pick<Parameters<typeof streamText>[0], "reasoning" | "providerOptions">;

export function getReasoningSelection(
  model: ModelCapabilities | undefined,
  selection: ModelConfig["reasoning"]
): ModelConfig["reasoning"] {
  if (!model?.reasoning || selection === undefined) return;
  if (typeof selection === "number") {
    const { budget } = model;
    if (
      budget &&
      Number.isSafeInteger(selection) &&
      selection >= (budget.min ?? 1) &&
      selection <= (budget.max ?? Infinity)
    ) {
      return selection;
    }
    return;
  }
  if (model.toggle && (selection === "none" || selection === "enabled")) return selection;
  if (selection !== "enabled" && model.efforts.includes(selection)) return selection;
}

export function modelReasoningOptions(
  config: ModelConfig,
  model: ModelCapabilities | undefined
): ReasoningOptions {
  if (!model?.reasoning) {
    if (config.provider === "waffy") return { providerOptions: { openai: { store: false } } };
    return {};
  }
  const selection = getReasoningSelection(model, config.reasoning);
  const budget = typeof selection === "number" ? selection : undefined;
  const effort =
    typeof selection === "string" && selection !== "enabled" && selection !== "default"
      ? selection
      : undefined;

  switch (config.provider) {
    case "custom":
      return effort ? { providerOptions: { custom: { reasoningEffort: effort } } } : {};
    case "waffy":
      // WAFFY_MODELS sets the effort for each stage. The catalog only reports support.
      return {
        providerOptions: {
          openai: {
            store: false,
            forceReasoning: true,
            reasoningEffort: config.reasoning,
            reasoningSummary: config.reasoning === "none" ? undefined : "auto",
          },
        },
      };
    case "openai":
      return {
        providerOptions: {
          openai: {
            forceReasoning: true,
            reasoningEffort: effort,
            reasoningSummary: effort === "none" ? undefined : "auto",
          },
        },
      };
    case "anthropic": {
      if (budget !== undefined) {
        return {
          providerOptions: { anthropic: { thinking: { type: "enabled", budgetTokens: budget } } },
        };
      }
      if (effort === "none") {
        return { providerOptions: { anthropic: { thinking: { type: "disabled" } } } };
      }
      // The portable SDK setting enables thinking and requests readable summaries on adaptive models.
      const automatic = model.efforts.includes("medium")
        ? "medium"
        : model.efforts.find((value) => value !== "none" && value !== "default");
      return { reasoning: effort ?? automatic ?? (model.budget ? "low" : undefined) };
    }
    case "google": {
      const off = effort === "none";
      let thinkingLevel = effort === "max" ? undefined : effort;
      if (off) thinkingLevel = model.budget ? undefined : "minimal";
      return {
        reasoning: effort === "max" ? effort : undefined,
        providerOptions: {
          google: {
            thinkingConfig: {
              thinkingLevel,
              thinkingBudget: off && model.budget ? 0 : budget,
              includeThoughts: !off && budget !== 0,
            },
          },
        },
      };
    }
    case "groq":
      // The provider adapter's built-in model list can lag the catalog (for example for new Qwen models).
      return {
        providerOptions: {
          groq: { reasoningEffort: effort ?? (selection === "default" ? selection : undefined) },
        },
      };
    case "xai":
      return effort ? { providerOptions: { xai: { reasoningEffort: effort } } } : {};
    case "openrouter": {
      // The OpenRouter adapter does not consume the SDK's top-level reasoning option.
      if (!model.toggle && !model.efforts.length && !model.budget) return {};
      const reasoning =
        budget !== undefined
          ? { max_tokens: budget }
          : effort !== undefined
            ? { effort }
            : { enabled: true };
      return { providerOptions: { openrouter: { reasoning } } };
    }
    default:
      return {};
  }
}
