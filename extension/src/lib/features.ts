import type { FeatureFlags, MessageMode, Settings, StageId } from "@/types";

export const DEFAULT_FEATURES: FeatureFlags = {
  featureSearch: true,
  featureAutomation: true,
  featureMemory: true,
};

/** Model stages owned by an optional feature. Stages left out are always active. */
const FEATURE_STAGES: Partial<Record<keyof FeatureFlags, StageId[]>> = {
  featureAutomation: ["t1", "t2", "t3", "step"],
};

/** Message modes that require a feature flag. `base` is always available. */
const MODE_FLAGS: Partial<Record<MessageMode, keyof FeatureFlags>> = {
  automate: "featureAutomation",
};

export const MODE_LABELS: Partial<Record<MessageMode, string>> = {
  automate: "Automation",
  computer: "Computer",
};

export const getFeatureFlags = (settings: Settings): FeatureFlags => ({
  featureSearch: settings.featureSearch ?? DEFAULT_FEATURES.featureSearch,
  featureAutomation: settings.featureAutomation ?? DEFAULT_FEATURES.featureAutomation,
  featureMemory: settings.featureMemory ?? DEFAULT_FEATURES.featureMemory,
});

export function isStageEnabled(stage: StageId, flags: FeatureFlags): boolean {
  const entries = Object.entries(FEATURE_STAGES) as [keyof FeatureFlags, StageId[]][];
  return entries.every(([flag, stages]) => flags[flag] || !stages.includes(stage));
}

export function isModeEnabled(mode: MessageMode, flags: FeatureFlags): boolean {
  const flag = MODE_FLAGS[mode];
  return !flag || Boolean(flags[flag]);
}
