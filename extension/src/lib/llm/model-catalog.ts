import {
  MODALITIES,
  type CatalogModel,
  type Modality,
  type ModelCapabilities,
  type ModelConfig,
  type ProviderId,
  type ReasoningEffort,
} from "@/types";
import { fetchWaffyCatalog } from "../auth";
import { isValidTokenLimit } from "./custom-api";
import { isCloudProvider, PROVIDERS, WAFFY_PROVIDER, type CloudProviderId } from "./providers";
import { WAFFY_MODELS } from "./waffy";

const CATALOG_URL = "https://models.dev/api.json";
const REFRESH_INTERVAL = 24 * 60 * 60 * 1000;
const RETRY_INTERVAL = 60 * 1000;

type CatalogProvider = CloudProviderId | "waffy";
export type ModelCatalog = Partial<Record<CatalogProvider, CatalogModel[]>>;

interface ModelCapabilitySources {
  catalog?: ModelCatalog;
  customModel?: CatalogModel;
  browserModel?: ModelCapabilities;
}

interface CatalogCache {
  catalog: ModelCatalog;
  fetchedAt: number;
}

export interface CatalogState {
  catalog: ModelCatalog;
  status: "loading" | "ready" | "cached" | "unavailable";
}

type CatalogSnapshot = CatalogState & { fetchedAt?: number; refreshAt: number };

interface CatalogEntry {
  name?: string;
  type?: string;
  status?: string;
  release_date?: string;
  last_updated?: string;
  reasoning?: boolean;
  reasoning_options?: Array<
    | { type: "effort"; values: (ReasoningEffort | null)[] }
    | { type: "budget_tokens"; min?: number; max?: number }
    | { type: "toggle" }
  >;
  modalities?: { input: Modality[]; output: Modality[] };
  limit?: ModelCapabilities["limit"];
  tool_call?: boolean;
  structured_output?: boolean;
}

const EFFORTS: readonly ReasoningEffort[] = [
  "none",
  "minimal",
  "low",
  "medium",
  "high",
  "xhigh",
  "max",
  "default",
];

function parseModelCatalog(
  data: unknown,
  sources: readonly { id: CatalogProvider }[] = PROVIDERS
): ModelCatalog {
  const providers = data as Partial<
    Record<CatalogProvider, { models?: Record<string, CatalogEntry> }>
  >;
  const catalog: ModelCatalog = {};
  for (const { id: provider } of sources) {
    const entries = Object.entries(providers?.[provider]?.models ?? {});
    const models = entries.flatMap(([id, entry]) => {
      if (entry?.type && entry.type !== "chat") return [];
      const input = entry?.modalities?.input;
      const output = entry?.modalities?.output;
      if (
        !Array.isArray(input) ||
        !input.includes("text") ||
        !Array.isArray(output) ||
        !output.includes("text")
      ) {
        return [];
      }

      const reasoning = entry.reasoning === true;
      const options =
        reasoning && Array.isArray(entry.reasoning_options) ? entry.reasoning_options : [];
      const efforts = new Set<ReasoningEffort>();
      for (const option of options) {
        if (option?.type !== "effort" || !Array.isArray(option.values)) continue;
        for (const value of option.values) {
          const effort = value ?? "default";
          if (EFFORTS.includes(effort)) efforts.add(effort);
        }
      }
      const budget = options.find((option) => option?.type === "budget_tokens");
      return [
        {
          model: {
            id,
            name: entry.name || id,
            reasoning,
            efforts: [...efforts],
            toggle: options.some((option) => option?.type === "toggle"),
            budget: budget && { min: budget.min, max: budget.max },
            input: input.filter((value) => MODALITIES.includes(value)),
            output: output.filter((value) => MODALITIES.includes(value)),
            limit: entry.limit,
            toolCall: entry.tool_call === true,
            structuredOutput: entry.structured_output === true,
          } satisfies CatalogModel,
          deprecated: entry.status === "deprecated",
          updated: entry.last_updated ?? entry.release_date ?? "",
        },
      ];
    });
    if (models.length) {
      models.sort(
        (a, b) =>
          Number(a.deprecated) - Number(b.deprecated) ||
          b.updated.localeCompare(a.updated) ||
          a.model.name.localeCompare(b.model.name)
      );
      catalog[provider] = models.map(({ model }) => model);
    }
  }
  return catalog;
}

function createCatalogLoader(key: string, download: () => Promise<ModelCatalog>) {
  let current: CatalogSnapshot | undefined;
  let loading: Promise<CatalogState> | undefined;

  async function refreshCatalog(): Promise<CatalogSnapshot> {
    const storage = chrome.storage.local;
    const saved = await storage.get(key).catch(() => undefined);
    const stored = saved?.[key] as CatalogCache | undefined;
    const cached =
      current?.fetchedAt !== undefined && current.fetchedAt >= (stored?.fetchedAt ?? 0)
        ? { catalog: current.catalog, fetchedAt: current.fetchedAt }
        : stored;
    if (cached && Date.now() < cached.fetchedAt + REFRESH_INTERVAL) {
      return { ...cached, status: "ready", refreshAt: cached.fetchedAt + REFRESH_INTERVAL };
    }

    try {
      const catalog = await download();
      if (!Object.keys(catalog).length) throw new Error("The model catalog is empty.");
      const fetchedAt = Date.now();
      await storage.set({ [key]: { catalog, fetchedAt } }).catch(() => undefined);
      return { catalog, fetchedAt, status: "ready", refreshAt: fetchedAt + REFRESH_INTERVAL };
    } catch {
      return {
        catalog: cached?.catalog ?? {},
        fetchedAt: cached?.fetchedAt,
        status: cached ? "cached" : "unavailable",
        refreshAt: Date.now() + RETRY_INTERVAL,
      };
    }
  }

  return function load(): Promise<CatalogState> {
    if (current && Date.now() < current.refreshAt) return Promise.resolve(current);
    // Share each download across setup, settings and the side panel.
    loading ??= navigator.locks
      .request(key, refreshCatalog)
      .then((state) => (current = state))
      .finally(() => {
        loading = undefined;
      });
    return loading;
  };
}

export const loadModelsDevCatalog = createCatalogLoader("modelsDevCatalog", async () => {
  const response = await fetch(CATALOG_URL, {
    credentials: "omit",
    signal: AbortSignal.timeout(8_000),
  });
  if (!response.ok) throw new Error(`Model catalog returned ${response.status}.`);
  return parseModelCatalog(await response.json());
});

export const loadWaffyCatalog = createCatalogLoader("waffyCatalog", async () => {
  const catalog = parseModelCatalog(await fetchWaffyCatalog(), [WAFFY_PROVIDER]);
  // A partial response must not replace a working catalog for the other stages.
  for (const { model } of Object.values(WAFFY_MODELS)) {
    const limit = catalog.waffy?.find(({ id }) => id === model)?.limit;
    if (!limit || ![limit.context, limit.input, limit.output].every(isValidTokenLimit)) {
      throw new Error("Incomplete Waffy model catalog.");
    }
  }
  return catalog;
});

export async function loadModelCatalog(providers: readonly ProviderId[]): Promise<ModelCatalog> {
  const [cloud, waffy] = await Promise.all([
    providers.some(isCloudProvider) ? loadModelsDevCatalog() : undefined,
    providers.includes("waffy") ? loadWaffyCatalog() : undefined,
  ]);
  return { ...cloud?.catalog, ...waffy?.catalog };
}

export function getCatalogModels(catalog: ModelCatalog | undefined, provider: ProviderId) {
  return provider === "browser-ai" || provider === "custom" ? [] : (catalog?.[provider] ?? []);
}

export function getModelCapabilities(
  { provider, model }: ModelConfig,
  { catalog, customModel, browserModel }: ModelCapabilitySources
): ModelCapabilities | undefined {
  if (provider === "browser-ai") return browserModel;
  if (provider === "custom") return customModel;
  return getCatalogModels(catalog, provider).find(({ id }) => id === model.trim());
}

export function canCallTools(capabilities: ModelCapabilities | undefined): boolean {
  // Allow tools when the catalog cannot confirm the model's capabilities.
  return capabilities?.toolCall !== false;
}
