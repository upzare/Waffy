import { getFeatureFlags, isStageEnabled } from "@/lib/features";
import { DEFAULT_MODELS, getStageConfig } from "@/lib/llm/model";
import type { BrowserAIStatus } from "@/lib/llm/browser-ai";
import type { AppSettings, StageId } from "@/types";
import { MODEL_STAGE_LABELS } from "./components/models";
import type { SettingsNotice } from "./notices";
import { getProviderMeta, hasApiKey } from "./providers";

const stages = Object.keys(DEFAULT_MODELS) as StageId[];
const stageList = new Intl.ListFormat("en", { style: "long", type: "conjunction" });

export function modelNotices(
  saved: AppSettings | undefined,
  browserAIStatus: BrowserAIStatus | undefined
): SettingsNotice[] {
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
      if (!hasApiKey(saved.apiKeys, provider))
        reasons.push(`${getProviderMeta(provider).label} needs an API key`);
      if (!model.trim()) reasons.push("A model ID is required");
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
    action: { label: "Configure models", href: "#models" },
  }));
}
