import type { StoredSettings } from ".";

export function removeSearchAndResearchSettings(
  settings: StoredSettings & { featureResearch?: boolean }
): StoredSettings {
  const { models } = settings;
  const hasRetiredModels =
    models && (Object.hasOwn(models, "search") || Object.hasOwn(models, "research"));
  if (!hasRetiredModels && !Object.hasOwn(settings, "featureResearch")) return settings;

  const { featureResearch, ...remainingSettings } = settings;
  if (!hasRetiredModels) return remainingSettings;

  const { search, research, ...remainingModels } = models;
  return { ...remainingSettings, models: remainingModels };
}
