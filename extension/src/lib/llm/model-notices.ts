import { getFeatureFlags, isStageEnabled } from "@/lib/features";
import type { Notice, NoticeAction } from "@/components/notices";
import { getStageConfig, missingModelSupport, MODEL_STAGES, MODEL_STAGE_LABELS } from "./model";
import { getModelCapabilities, type ModelCatalog } from "./model-catalog";
import type { BrowserAIInfo } from "./browser-ai";
import { customApiUrlError } from "./custom-api";
import type { AppSettings, StageId } from "@/types";
import { hasApiKey, PROVIDERS } from "./providers";

const accountRequired = "Sign in to Waffy or choose another provider";
const stageList = new Intl.ListFormat("en", { style: "long", type: "conjunction" });

export function modelNotices(
  saved: AppSettings | undefined,
  browserAI: BrowserAIInfo | undefined,
  {
    action,
    signedIn,
    stages = MODEL_STAGES,
    catalog,
    modelsDevLoading,
    waffyLoading,
  }: {
    action?: NoticeAction;
    signedIn?: boolean;
    stages?: readonly StageId[];
    catalog?: ModelCatalog;
    modelsDevLoading?: boolean;
    waffyLoading?: boolean;
  } = {}
): Notice[] {
  if (!saved) return [];
  const { models, customApi } = saved.settings;
  const sources = { catalog, customModel: customApi.model, browserModel: browserAI?.capabilities };
  const flags = getFeatureFlags(saved.settings);
  const issues = new Map<string, { stages: StageId[]; kind: Notice["kind"] }>();

  for (const stage of stages) {
    if (!isStageEnabled(stage, flags)) continue;
    const config = getStageConfig(models, stage);
    const { provider, model } = config;
    const reasons: string[] = [];
    if (provider === "waffy") {
      if (signedIn === false) reasons.push(accountRequired);
      else if (signedIn === undefined || waffyLoading) continue;
      else if (!catalog?.waffy) reasons.push("The Waffy model catalog is unavailable");
    } else if (provider === "browser-ai") {
      if (!browserAI) continue;
      if (browserAI.status !== "available") reasons.push("Browser AI is not ready");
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
      if ((!catalog || modelsDevLoading) && !reasons.length) continue;
    }

    const missing =
      !reasons.length && missingModelSupport(stage, getModelCapabilities(config, sources));
    if (missing) reasons.push(`A model with ${missing} support is required`);
    for (const reason of reasons) {
      const issue = issues.get(reason) ?? { stages: [], kind: "warning" };
      issue.stages.push(stage);
      if (missing && stage === "t2") issue.kind = "error";
      issues.set(reason, issue);
    }
  }

  return [...issues].map(([reason, { stages, kind }]) => ({
    id: `models-${reason}`,
    kind,
    message: `${reason} for ${stageList.format(stages.map((stage) => MODEL_STAGE_LABELS[stage]))}.`,
    action:
      reason === accountRequired && action
        ? { label: "Account settings", href: "#account" }
        : action,
  }));
}
