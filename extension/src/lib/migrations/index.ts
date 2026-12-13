import type { CustomApiConfig, ModelConfig, Settings } from "@/types";
import { migrateCustomApiModel } from "./migrate-custom-api-model";
import { removeSearchAndResearchSettings } from "./remove-search-and-research-settings";
import { removeTitleAndMemoryModels } from "./remove-title-and-memory-models";
import { renameBaseStage } from "./rename-base-stage";
import { renameOutputStage } from "./rename-output-stage";

export type StoredSettings = Partial<Omit<Settings, "models" | "customApi">> & {
  models?: Record<string, ModelConfig | undefined>;
  customApi?: CustomApiConfig | { baseUrl: string; model: string };
};

// A migration returns its input when the stored settings are already current.
const settingsMigrations: readonly ((settings: StoredSettings) => StoredSettings)[] = [
  renameOutputStage,
  removeTitleAndMemoryModels,
  removeSearchAndResearchSettings,
  migrateCustomApiModel,
  renameBaseStage,
];

export function applySettingsMigrations(settings: StoredSettings): StoredSettings {
  return settingsMigrations.reduce((current, migrate) => migrate(current), settings);
}
