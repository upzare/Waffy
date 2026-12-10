import { getFeatureFlags, isStageEnabled } from "@/lib/features";
import type { Notice, NoticeAction } from "@/components/notices";
import { DEFAULT_MODELS, getStageConfig, MODEL_STAGE_LABELS, supportsModelStage } from "./model";
import { getModelCapabilities, type ModelCatalog } from "./model-catalog";
import type { BrowserAIInfo } from "./browser-ai";
import { customApiUrlError } from "./custom-api";
import type { AppSettings, StageId } from "@/types";
import { hasApiKey, PROVIDERS } from "./providers";

const modelStages = Object.keys(DEFAULT_MODELS) as StageId[];
const stageList = new Intl.ListFormat("en", { style: "long", type: "conjunction" });

export function modelNotices(
  saved: AppSettings | undefined,
  browserAI: BrowserAIInfo | undefined,
  {
    action,
    stages = modelStages,
    catalog,
  }: { action?: NoticeAction; stages?: readonly StageId[]; catalog?: ModelCatalog } = {}
): Notice[] {
  if (!saved) return [];
  const { models, customApi } = saved.settings;
  const sources = { catalog, customModel: customApi.model, browserModel: browserAI?.capabilities };
  const flags = getFeatureFlags(saved.settings);
  const issues = new Map<string, StageId[]>();

  for (const stage of stages) {
    if (!isStageEnabled(stage, flags)) continue;
    const config = getStageConfig(models, stage);
    const { provider, model } = config;
    const reasons: string[] = [];
    if (provider === "browser-ai") {
      if (browserAI && browserAI.status !== "available") reasons.push("Browser AI is not ready");
    } else if (provider === "custom") {
      if (!customApi.baseUrl.trim() || customApiUrlError(customApi.baseUrl))
        reasons.push("Custom API needs a valid base URL");
      if (!customApi.model.id.trim()) reasons.push("Custom API needs a model ID");
    } else {
      const providerLabel = PROVIDERS.find(({ id }) => id === provider)?.label;
      if (!providerLabel) reasons.push("Select a supported provider");
      else if (!hasApiKey(saved.apiKeys, provider))
        reasons.push(`${providerLabel} needs an API key`);
      if (typeof model !== "string" || !model.trim()) reasons.push("A model ID is required");
    }
    if (reasons.length === 0 && !supportsModelStage(stage, getModelCapabilities(config, sources))) {
      reasons.push("A model with tool calling support is required");
    }
    for (const reason of reasons) {
      const affected = issues.get(reason);
      if (affected) affected.push(stage);
      else issues.set(reason, [stage]);
    }
  }

  return [...issues].map(([reason, affected]) => ({
    id: `models-${reason}`,
    kind: "warning",
    message: `${reason} for ${stageList.format(affected.map((stage) => MODEL_STAGE_LABELS[stage]))}.`,
    action,
  }));
}
