import type { StoredSettings } from ".";

export function renameBaseStage(settings: StoredSettings): StoredSettings {
  if (!settings.models || !Object.hasOwn(settings.models, "base")) return settings;

  const { base, ...models } = settings.models;
  if (base) models.chat ??= base;
  return { ...settings, models };
}
