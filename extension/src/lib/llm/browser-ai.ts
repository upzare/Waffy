import {
  BrowserAIChatLanguageModel,
  doesBrowserSupportBrowserAI,
  type BrowserAIChatSettings,
} from "@browser-ai/core";
import { wrapLanguageModel } from "ai";
import type { ModelCapabilities } from "@/types";

export type BrowserAIStatus =
  "unsupported" | "unavailable" | "downloadable" | "downloading" | "available";

export interface BrowserAIInfo {
  status: BrowserAIStatus;
  capabilities?: ModelCapabilities;
}

type BrowserAIInput = NonNullable<BrowserAIChatSettings["expectedInputs"]>[number]["type"];

const SUPPORTED_LANGUAGES = ["de", "en", "es", "fr", "ja"] as const;
const CAPABILITIES_REFRESH_INTERVAL = 5 * 60 * 1000;

let downloadPromise: Promise<void> | undefined;
let loadingInfo: Promise<BrowserAIInfo> | undefined;
let cachedCapabilities: { capabilities: ModelCapabilities; expiresAt: number } | undefined;
const downloadProgressListeners = new Set<(progress: number) => void>();

function emitDownloadProgress(progress: number) {
  for (const listener of downloadProgressListeners) {
    listener(progress);
  }
}

function getBrowserAILanguage(): (typeof SUPPORTED_LANGUAGES)[number] {
  const primary = navigator.language.split("-")[0]?.toLowerCase() ?? "en";
  return (SUPPORTED_LANGUAGES as readonly string[]).includes(primary)
    ? (primary as (typeof SUPPORTED_LANGUAGES)[number])
    : "en";
}

export function createBrowserAIModel(
  signal?: AbortSignal,
  inputs: readonly BrowserAIInput[] = ["text"]
) {
  const language = getBrowserAILanguage();
  // The combined provider also bundles MediaPipe's remote embedding loader.
  return new BrowserAIChatLanguageModel("text", {
    expectedInputs: inputs.map((type) =>
      type === "text" ? { type, languages: [language] } : { type }
    ),
    expectedOutputs: [{ type: "text", languages: [language] }],
    signal,
  });
}

// One AI SDK stream can discover tools between model calls.
// The Browser AI adapter keeps the tool list from the start of each session.
export function createBrowserAISessionHooks() {
  let lifetime: AbortController | undefined;
  const close = () => {
    lifetime?.abort();
    lifetime = undefined;
  };

  return {
    prepareStep() {
      close();
      const controller = new AbortController();
      lifetime = controller;
      return {
        model: wrapLanguageModel({
          model: createBrowserAIModel(),
          middleware: {
            specificationVersion: "v4",
            transformParams: async ({ params }) => ({
              ...params,
              abortSignal: params.abortSignal
                ? AbortSignal.any([params.abortSignal, controller.signal])
                : controller.signal,
            }),
          },
        }),
      };
    },
    close,
  };
}

export function getBrowserAIModelLabel(): string {
  const ua = navigator.userAgent;
  if (/Edg\//.test(ua)) return "Aion Instruct";
  if (/Chrome\//.test(ua)) return "Gemini Nano";
  return "Built-in model";
}

export async function getBrowserAIStatus(
  model?: ReturnType<typeof createBrowserAIModel>
): Promise<BrowserAIStatus> {
  if (!doesBrowserSupportBrowserAI()) {
    return "unsupported";
  }

  try {
    return await (model ?? createBrowserAIModel()).availability();
  } catch {
    return "unavailable";
  }
}

async function detectBrowserAICapabilities(): Promise<ModelCapabilities> {
  const input: BrowserAIInput[] = ["text"];
  for (const modality of ["image", "audio"] as const) {
    const model = createBrowserAIModel(undefined, [...input, modality]);
    if ((await getBrowserAIStatus(model)) === "available") input.push(modality);
  }

  let context: number | undefined;
  const controller = new AbortController();
  try {
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(5_000)]);
    const model = createBrowserAIModel(signal, input);
    await model.createSessionWithProgress();
    const size = model.getContextWindow();
    if (size !== undefined && Number.isFinite(size) && size > 0) context = size;
  } catch {
    // Keep the detected modalities when the browser cannot report a context limit.
  } finally {
    controller.abort();
  }

  return {
    input,
    output: ["text"],
    limit: context === undefined ? undefined : { context },
    reasoning: false,
    efforts: [],
    toggle: false,
    toolCall: true,
    structuredOutput: false,
  };
}

async function readBrowserAIInfo(): Promise<BrowserAIInfo> {
  const status = await getBrowserAIStatus();
  if (status !== "available") {
    cachedCapabilities = undefined;
    return { status };
  }

  if (!cachedCapabilities || Date.now() >= cachedCapabilities.expiresAt) {
    const capabilities = await detectBrowserAICapabilities();
    cachedCapabilities = { capabilities, expiresAt: Date.now() + CAPABILITIES_REFRESH_INTERVAL };
  }
  return { status, capabilities: cachedCapabilities.capabilities };
}

export function loadBrowserAIInfo(): Promise<BrowserAIInfo> {
  loadingInfo ??= readBrowserAIInfo().finally(() => {
    loadingInfo = undefined;
  });
  return loadingInfo;
}

async function downloadBrowserAIModel(): Promise<void> {
  const controller = new AbortController();
  const instance = createBrowserAIModel(controller.signal);
  const status = await getBrowserAIStatus(instance);

  if (status === "available") return;

  if (status === "downloadable" || status === "downloading") {
    try {
      await instance.createSessionWithProgress(emitDownloadProgress);
    } finally {
      controller.abort();
    }
    return;
  }

  if (status === "unavailable") {
    throw new Error("Browser AI model is unavailable on this device.");
  }

  throw new Error("Browser AI is not ready. Download it in extension settings.");
}

export async function ensureBrowserAIModelReady(
  onProgress?: (progress: number) => void
): Promise<void> {
  if (!doesBrowserSupportBrowserAI()) {
    throw new Error("Browser AI is not supported in this browser.");
  }

  if (onProgress) downloadProgressListeners.add(onProgress);

  try {
    downloadPromise ??= downloadBrowserAIModel().finally(() => {
      downloadPromise = undefined;
    });
    await downloadPromise;
  } finally {
    if (onProgress) downloadProgressListeners.delete(onProgress);
  }
}
