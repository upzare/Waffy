import { DEFAULT_CUSTOM_API } from "../llm/custom-api";
import type { StoredSettings } from ".";

export function migrateCustomApiModel(settings: StoredSettings): StoredSettings {
  const { customApi } = settings;
  if (typeof customApi?.model !== "string") return settings;
  const { baseUrl, model: id } = customApi;
  return {
    ...settings,
    customApi: {
      ...DEFAULT_CUSTOM_API,
      baseUrl,
      model: { ...DEFAULT_CUSTOM_API.model, id, name: id },
    },
  };
}
