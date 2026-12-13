import { createOpenAI } from "@ai-sdk/openai";
import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import { createAnthropic } from "@ai-sdk/anthropic";
import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { createXai } from "@ai-sdk/xai";
import { createGroq } from "@ai-sdk/groq";
import { createOpenRouter } from "@openrouter/ai-sdk-provider";
import {
  defaultSettingsMiddleware,
  wrapLanguageModel,
  type LanguageModel,
  type ModelMessage,
  type UserModelMessage,
} from "ai";
import type {
  ApiKeys,
  AppSettings,
  ModelCapabilities,
  ModelConfig,
  ProviderId,
  StageId,
} from "@/types";
import { base64ToBytes, stripBase64Prefix } from "@/lib/helper";
import { createBrowserAIModel, ensureBrowserAIModelReady, loadBrowserAIInfo } from "./browser-ai";
import { customApiUrlError, parseCustomProviderOptions } from "./custom-api";
import { canCallTools, getModelCapabilities, loadModelCatalog } from "./model-catalog";
import { modelReasoningOptions } from "./model-reasoning";
import { isCloudProvider } from "./providers";

export const DEFAULT_MODELS: Record<StageId, ModelConfig> = {
  chat: { provider: "browser-ai", model: "default" },
  computer: { provider: "browser-ai", model: "default" },
  t1: { provider: "google", model: "gemini-flash-latest" },
  t2: { provider: "google", model: "gemini-3.6-flash" },
  t3: { provider: "openai", model: "gpt-5.6-luna" },
  step: { provider: "browser-ai", model: "default" },
};

export const MODEL_STAGE_LABELS: Record<StageId, string> = {
  chat: "Chat Model",
  computer: "Computer Model",
  t1: "Planning Model",
  t2: "Execution Model",
  t3: "Output Model",
  step: "Step Model",
};

const STAGES_REQUIRING_TOOLS: readonly StageId[] = ["chat", "computer", "t1", "t2", "t3"];

export function missingModelSupport(stage: StageId, capabilities?: ModelCapabilities) {
  const needsTools = STAGES_REQUIRING_TOOLS.includes(stage) && !canCallTools(capabilities);
  const needsImage = stage === "t2" && !capabilities?.input.includes("image");
  if (needsImage && needsTools) return "image input and tool calling";
  if (needsImage) return capabilities ? "image input" : "verified image input";
  if (needsTools) return "tool calling";
}

export function supportsModelStage(stage: StageId, capabilities?: ModelCapabilities): boolean {
  return !missingModelSupport(stage, capabilities);
}

export function getStageConfig(
  models: Partial<Record<StageId, ModelConfig>> | undefined,
  stage: StageId
): ModelConfig {
  return models?.[stage] ?? DEFAULT_MODELS[stage];
}

function createModel(
  config: ModelConfig,
  { settings: { customApi }, apiKeys }: AppSettings
): LanguageModel {
  if (config.provider === "browser-ai") return createBrowserAIModel();

  if (config.provider === "custom") {
    const baseURL = customApi.baseUrl.trim();
    const modelId = customApi.model.id.trim();
    if (!baseURL) {
      throw new Error("No custom API URL configured. Add it in extension settings.");
    }
    const urlError = customApiUrlError(baseURL);
    if (urlError) throw new Error(urlError);
    if (!modelId) {
      throw new Error("No custom API model configured. Add it in extension settings.");
    }
    const { options, error } = parseCustomProviderOptions(customApi.providerOptions);
    if (error !== undefined) throw new Error(error);

    const provider = createOpenAICompatible({
      name: "custom",
      apiKey: apiKeys.custom?.trim() || undefined,
      baseURL,
      includeUsage: true,
      supportsStructuredOutputs: customApi.model.structuredOutput,
    });
    return wrapLanguageModel({
      model: provider.chatModel(modelId),
      middleware: defaultSettingsMiddleware({
        settings: {
          maxOutputTokens: customApi.model.limit?.output,
          providerOptions: { custom: options },
        },
      }),
    });
  }

  const key = apiKeys[config.provider]?.trim();
  if (!key) {
    throw new Error(`No API key configured for ${config.provider}. Add it in extension settings.`);
  }
  const model = config.model.trim();
  if (!model) throw new Error("Choose a model in extension settings.");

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

export async function loadStageModel(
  stage: StageId,
  appSettings: AppSettings,
  signal?: AbortSignal
) {
  signal?.throwIfAborted();
  const { models, customApi } = appSettings.settings;
  const config = getStageConfig(models, stage);
  const { provider } = config;
  const model = createModel(config, appSettings);
  let browserAI = provider === "browser-ai" ? await loadBrowserAIInfo() : undefined;
  if (browserAI && browserAI.status !== "available") {
    signal?.throwIfAborted();
    await ensureBrowserAIModelReady();
    browserAI = await loadBrowserAIInfo();
  }
  const catalog = isCloudProvider(provider) ? (await loadModelCatalog()).catalog : undefined;
  signal?.throwIfAborted();
  const capabilities = getModelCapabilities(config, {
    catalog,
    customModel: customApi.model,
    browserModel: browserAI?.capabilities,
  });
  return {
    provider,
    capabilities,
    options: { model, ...modelReasoningOptions(config, capabilities) },
  };
}

export async function prepareModelAttachments(
  provider: ProviderId,
  apiKeys: ApiKeys,
  messages: ModelMessage[],
  abortSignal: AbortSignal
): Promise<ModelMessage[]> {
  if (provider === "custom" || provider === "browser-ai") {
    const decoder = new TextDecoder();
    return messages.map((message) => {
      if (message.role !== "user" || typeof message.content === "string") return message;
      return {
        ...message,
        content: message.content.map((part) => {
          if (
            part.type === "file" &&
            (part.mediaType === "application/json" ||
              (provider === "browser-ai" && part.mediaType.startsWith("text/"))) &&
            typeof part.data === "string" &&
            part.data.startsWith("data:")
          ) {
            // Send these attachments as text content for the provider adapter.
            return { type: "text", text: decoder.decode(base64ToBytes(part.data)) };
          }
          return part;
        }),
      };
    });
  }
  if (provider !== "xai" || !apiKeys.xai) return messages;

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
