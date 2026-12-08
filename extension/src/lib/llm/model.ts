import { createOpenAI } from "@ai-sdk/openai";
import { createAnthropic } from "@ai-sdk/anthropic";
import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { createXai } from "@ai-sdk/xai";
import { createGroq } from "@ai-sdk/groq";
import { createOpenRouter } from "@openrouter/ai-sdk-provider";
import type { LanguageModel, ModelMessage, UserModelMessage } from "ai";
import type { ApiKeys, CustomApiConfig, ModelConfig, StageId } from "@/types";
import { stripBase64Prefix } from "@/lib/helper";
import { createBrowserAIModel, ensureBrowserAIModelReady } from "./browser-ai";

export const DEFAULT_MODELS: Record<StageId, ModelConfig> = {
  base: { provider: "browser-ai", model: "default" },
  search: { provider: "browser-ai", model: "default" },
  research: { provider: "browser-ai", model: "default" },
  computer: { provider: "browser-ai", model: "default" },
  t1: { provider: "google", model: "gemini-flash-latest" },
  t2: { provider: "google", model: "gemini-3.6-flash" },
  t3: { provider: "openai", model: "gpt-5.6-luna" },
  step: { provider: "browser-ai", model: "default" },
};

export const MODEL_STAGE_LABELS: Record<StageId, string> = {
  base: "Base Model",
  search: "Search Model",
  research: "Research Model",
  computer: "Computer Model",
  t1: "Planning Model",
  t2: "Execution Model",
  t3: "Output Model",
  step: "Step Model",
};

export function getStageConfig(
  models: Partial<Record<StageId, ModelConfig>> | undefined,
  stage: StageId
): ModelConfig {
  return models?.[stage] ?? DEFAULT_MODELS[stage];
}

export async function resolveModel(
  config: ModelConfig,
  apiKeys: ApiKeys,
  customApi?: CustomApiConfig
): Promise<LanguageModel> {
  if (config.provider === "browser-ai") {
    await ensureBrowserAIModelReady();
    return createBrowserAIModel();
  }

  if (config.provider === "custom") {
    const baseURL = customApi?.baseUrl?.trim();
    const model = customApi?.model?.trim();
    if (!baseURL) {
      throw new Error("No custom API URL configured. Add it in extension settings.");
    }
    if (!model) {
      throw new Error("No custom API model configured. Add it in extension settings.");
    }
    return createOpenAI({
      apiKey: apiKeys.custom?.trim() || "not-needed",
      baseURL: baseURL.replace(/\/+$/, ""),
      name: "custom",
    }).chat(model);
  }

  const key = apiKeys[config.provider];
  if (!key) {
    throw new Error(`No API key configured for ${config.provider}. Add it in extension settings.`);
  }
  const model = config.model.trim();

  switch (config.provider) {
    case "openai":
      return createOpenAI({ apiKey: key })(model);
    case "anthropic":
      return createAnthropic({
        apiKey: key,
        headers: { "anthropic-dangerous-direct-browser-access": "true" },
      })(model);
    case "google":
      return createGoogleGenerativeAI({ apiKey: key })(model);
    case "xai":
      return createXai({ apiKey: key })(model);
    case "groq":
      return createGroq({ apiKey: key })(model);
    case "openrouter":
      return createOpenRouter({ apiKey: key, appName: "Waffy" })(model);
    default:
      throw new Error(`Unsupported provider: ${config.provider}`);
  }
}

export async function prepareModelAttachments(
  config: ModelConfig,
  apiKeys: ApiKeys,
  messages: ModelMessage[],
  abortSignal: AbortSignal
): Promise<ModelMessage[]> {
  if (config.provider !== "xai" || !apiKeys.xai) return messages;

  // xAI accepts non-image attachments as file references. Keep uploads short-lived.
  const files = createXai({ apiKey: apiKeys.xai }).files();
  const prepared: ModelMessage[] = [];
  for (const message of messages) {
    if (message.role !== "user" || typeof message.content === "string") {
      prepared.push(message);
      continue;
    }
    const content: Exclude<UserModelMessage["content"], string> = [];
    for (const part of message.content) {
      if (
        part.type !== "file" ||
        part.mediaType.startsWith("image/") ||
        typeof part.data !== "string" ||
        !part.data.startsWith("data:")
      ) {
        content.push(part);
        continue;
      }
      const { providerReference } = await files.uploadFile({
        data: { type: "data", data: stripBase64Prefix(part.data) },
        filename: part.filename,
        mediaType: part.mediaType,
        providerOptions: { xai: { expiresAfter: 3600 } },
        abortSignal,
      });
      content.push({ ...part, data: { type: "reference", reference: providerReference } });
    }
    prepared.push({ ...message, content });
  }
  return prepared;
}
