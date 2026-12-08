import Browser from "webextension-polyfill";
import {
  applyComputerSettings,
  computerKey,
  type ComputerRecord,
  type ComputerSettingsChange,
} from "./computer/config";
import { DEFAULT_MODELS } from "./llm/model";
import { DEFAULT_FEATURES } from "./features";
import { applySettingsMigrations, type StoredSettings } from "./migrations";
import { withSettingsLock } from "./settings-lock";
import type { ApiKeys, AppSettings, CustomApiConfig, Settings, StageId } from "@/types";

export const POSTHOG_DISTINCT_ID_KEY = "ph_distinctId";

export const initClient = async () => {
  const localStorage = await Browser.storage.local.get("client");
  if (!localStorage.client) {
    const manifest = Browser.runtime.getManifest() as { version: string; version_name?: string };
    await Browser.storage.local.set({
      client: JSON.stringify({
        client_id: crypto.randomUUID(),
        package: manifest.version_name ?? manifest.version,
        version: manifest.version,
        os: navigator.platform,
        browser: navigator.userAgent,
      }),
    });
  }
};

export const DEFAULT_PINNED_PROMPTS = [
  "What is in my screen",
  "Fill out this form for me",
  "Look for latest news on AI",
  "Summarize this page contents",
];

export const DEFAULT_CUSTOM_API: CustomApiConfig = {
  baseUrl: "",
  model: "",
};

export const DEFAULT_SETTINGS: Settings = {
  ...DEFAULT_FEATURES,
  analytics: true,
  pinnedPrompts: [...DEFAULT_PINNED_PROMPTS],
  models: { ...DEFAULT_MODELS },
  customApi: { ...DEFAULT_CUSTOM_API },
};

const defaultApiKeys: ApiKeys = {};

export const initSettings = () =>
  withSettingsLock(async () => {
    const localStorage = await Browser.storage.local.get(["settings", "apiKeys"]);
    const updates: Record<string, string> = {};
    if (!localStorage.settings || localStorage.settings === "undefined") {
      updates.settings = JSON.stringify(DEFAULT_SETTINGS);
    }
    if (!localStorage.apiKeys || localStorage.apiKeys === "undefined") {
      updates.apiKeys = JSON.stringify(defaultApiKeys);
    }
    if (Object.keys(updates).length > 0) await Browser.storage.local.set(updates);
  });

const parseStoredJson = <T>(value: unknown): T | undefined => {
  if (typeof value !== "string") return undefined;
  try {
    return JSON.parse(value) as T;
  } catch {
    return undefined;
  }
};

export function parseAppSettings(storage: Record<string, unknown>): AppSettings {
  const storedSettings = applySettingsMigrations(
    parseStoredJson<StoredSettings>(storage.settings) ?? {}
  );
  const models = { ...DEFAULT_MODELS };
  for (const stage of Object.keys(models) as StageId[]) {
    models[stage] = storedSettings.models?.[stage] ?? models[stage];
  }
  const settings: Settings = {
    ...DEFAULT_SETTINGS,
    ...storedSettings,
    pinnedPrompts: Array.isArray(storedSettings.pinnedPrompts)
      ? storedSettings.pinnedPrompts
      : DEFAULT_SETTINGS.pinnedPrompts,
    models,
    customApi: {
      ...DEFAULT_CUSTOM_API,
      ...(storedSettings.customApi ?? {}),
    },
  };
  return {
    settings,
    apiKeys: parseStoredJson<ApiKeys>(storage.apiKeys) ?? {},
  };
}

export const getAppSettings = async () =>
  parseAppSettings(await Browser.storage.local.get(["settings", "apiKeys"]));

export const migrateAppSettings = () =>
  withSettingsLock(async () => {
    const { settings } = await Browser.storage.local.get("settings");
    const storedSettings = parseStoredJson<StoredSettings>(settings);
    if (!storedSettings) return;

    const migrated = applySettingsMigrations(storedSettings);
    if (migrated !== storedSettings) {
      await Browser.storage.local.set({ settings: JSON.stringify(migrated) });
    }
  });

export const updateAppSettings = (
  update: (current: AppSettings) => Partial<AppSettings>,
  computerChange?: ComputerSettingsChange
) =>
  withSettingsLock(async () => {
    const storage = Browser.storage.local;
    const keys = computerChange ? ["settings", "apiKeys", computerKey] : ["settings", "apiKeys"];
    const records = await storage.get(keys);
    const current = parseAppSettings(records);
    const updates = update(current);
    const values: Record<string, string | ComputerRecord> = Object.fromEntries(
      Object.entries(updates).map(([key, value]) => [key, JSON.stringify(value)])
    );
    let computer: ComputerRecord | undefined;
    if (computerChange) {
      const previous = records[computerKey] as ComputerRecord | undefined;
      if (!previous) throw new Error("Could not find the saved computer settings.");
      computer = applyComputerSettings(previous, computerChange);
      if (computer !== previous) values[computerKey] = computer;
    }
    if (Object.keys(values).length > 0) await storage.set(values);
    return { app: { ...current, ...updates }, computer };
  });
