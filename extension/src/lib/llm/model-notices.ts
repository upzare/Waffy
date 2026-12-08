import { getFeatureFlags, isStageEnabled } from "@/lib/features";
import type { Notice, NoticeAction } from "@/components/notices";
import { DEFAULT_MODELS, getStageConfig, MODEL_STAGE_LABELS } from "./model";
import type { BrowserAIStatus } from "./browser-ai";
import type { AppSettings, StageId } from "@/types";
import { hasApiKey, PROVIDERS } from "./providers";

const modelStages = Object.keys(DEFAULT_MODELS) as StageId[];
const stageList = new Intl.ListFormat("en", { style: "long", type: "conjunction" });

export function modelNotices(
  saved: AppSettings | undefined,
  browserAIStatus: BrowserAIStatus | undefined,
  { action, stages = modelStages }: { action?: NoticeAction; stages?: readonly StageId[] } = {}
): Notice[] {
  if (!saved) return [];
  const { models, customApi } = saved.settings;
  const flags = getFeatureFlags(saved.settings);
  const issues = new Map<string, StageId[]>();

  for (const stage of stages) {
    if (!isStageEnabled(stage, flags)) continue;
    const { provider, model } = getStageConfig(models, stage);
    const reasons: string[] = [];
    if (provider === "browser-ai") {
      if (browserAIStatus && browserAIStatus !== "available")
        reasons.push("Browser AI is not ready");
    } else if (provider === "custom") {
      if (!customApi?.baseUrl?.trim()) reasons.push("Custom API needs a base URL");
      if (!customApi?.model?.trim()) reasons.push("Custom API needs a model ID");
    } else {
      const providerLabel = PROVIDERS.find(({ id }) => id === provider)?.label;
      if (!providerLabel) reasons.push("Select a supported provider");
      else if (!hasApiKey(saved.apiKeys, provider))
        reasons.push(`${providerLabel} needs an API key`);
      if (typeof model !== "string" || !model.trim()) reasons.push("A model ID is required");
    }
    for (const reason of reasons) {
      const affected = issues.get(reason);
      if (affected) affected.push(stage);
      else issues.set(reason, [stage]);
    }
  }

  return [...issues].map(([reason, affected], index) => ({
    id: `models-${reason}`,
    kind: "warning",
    message: `${index === 0 ? "Models not configured correctly. " : ""}${reason} for ${stageList.format(affected.map((stage) => MODEL_STAGE_LABELS[stage]))}.`,
    action,
  }));
}
