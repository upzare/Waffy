import { useMemo, useState } from "react";
import { customApiModelError, DEFAULT_CUSTOM_API } from "@/lib/llm/custom-api";
import { assignStages, supportsModelStage } from "@/lib/llm/model";
import { getCatalogModels } from "@/lib/llm/model-catalog";
import { isCloudProvider, WAFFY_PROVIDER } from "@/lib/llm/providers";
import { useModelCatalog } from "@/lib/llm/use-model-catalog";
import type { AppSettings, ProviderId } from "@/types";
import { useBrowserAISetup } from "./browser-ai";

export type ModelSetup = ReturnType<typeof useModelSetup>;

export function useModelSetup() {
  const [provider, setProvider] = useState<ProviderId | null>(null);
  const [cloudKey, setCloudKey] = useState("");
  const [customApi, setCustomApi] = useState(DEFAULT_CUSTOM_API);
  const [customKey, setCustomKey] = useState("");
  const [selectedId, setSelectedId] = useState<string>();
  const browserAI = useBrowserAISetup();

  const cloud = provider && isCloudProvider(provider) ? provider : null;
  const { catalog, status } = useModelCatalog(!!cloud);
  const models = useMemo(() => {
    if (!cloud) return [];
    return getCatalogModels(catalog, cloud).filter((model) => supportsModelStage("chat", model));
  }, [catalog, cloud]);

  function chooseProvider(id: ProviderId | null) {
    if (provider === id) return;
    setCloudKey("");
    setSelectedId(undefined);
    setProvider(id);
  }

  function getModelId() {
    switch (provider) {
      case "waffy":
        return WAFFY_PROVIDER.model;
      case "browser-ai":
        return "default";
      case "custom":
        return customApi.model.id;
      default:
        if (selectedId && models.some(({ id }) => id === selectedId)) return selectedId;
        return models[0]?.id ?? "";
    }
  }

  const modelId = getModelId();
  const ready =
    Boolean(modelId.trim()) &&
    (provider !== "custom" ||
      (supportsModelStage("chat", customApi.model) && !customApiModelError(customApi)));

  return {
    provider,
    chooseProvider,
    browserAI,
    apiKey: provider === "custom" ? customKey : cloudKey,
    setApiKey: provider === "custom" ? setCustomKey : setCloudKey,
    customApi,
    setCustomApi,
    models,
    catalogStatus: status,
    modelId,
    selectModel: setSelectedId,
    ready,
  };
}

export function applyModelSetup(current: AppSettings, setup: ModelSetup): AppSettings {
  const { provider, modelId, customApi, apiKey } = setup;
  if (!provider || !setup.ready) throw new Error("Choose a model to continue.");

  const model = modelId.trim();
  const settings = { ...current.settings, models: assignStages(provider, model) };
  const apiKeys = { ...current.apiKeys };
  if (provider === "custom") {
    settings.customApi = {
      ...customApi,
      baseUrl: customApi.baseUrl.trim(),
      model: { ...customApi.model, id: model, name: model },
    };
    const key = apiKey.trim();
    if (key) apiKeys.custom = key;
    else delete apiKeys.custom;
  } else if (isCloudProvider(provider)) {
    apiKeys[provider] = apiKey.trim();
  }
  return { settings, apiKeys };
}
