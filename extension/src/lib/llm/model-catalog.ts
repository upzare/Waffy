import type { ModelConfig, ProviderId, ReasoningEffort } from "@/types";
import { isCloudProvider, PROVIDERS, type CloudProviderId } from "./providers";

const CATALOG_URL = "https://models.dev/api.json";
const CACHE_KEY = "modelsDevCatalog";
const REFRESH_INTERVAL = 24 * 60 * 60 * 1000;
const RETRY_INTERVAL = 60 * 1000;

export type Modality = "text" | "image" | "pdf" | "audio" | "video";

interface ReasoningBudget {
  min?: number;
  max?: number;
}

export interface ModelCapabilities {
  reasoning: boolean;
  efforts: ReasoningEffort[];
  toggle: boolean;
  budget?: ReasoningBudget;
  input: Modality[];
  output: Modality[];
  limit?: { context: number; input?: number; output: number };
  toolCall: boolean;
  structuredOutput: boolean;
}

export interface CatalogModel extends ModelCapabilities {
  id: string;
  name: string;
}

export type ModelCatalog = Partial<Record<CloudProviderId, CatalogModel[]>>;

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
    | ({ type: "budget_tokens" } & ReasoningBudget)
    | { type: "toggle" }
  >;
  modalities?: { input: Modality[]; output: Modality[] };
  limit?: ModelCapabilities["limit"];
  tool_call?: boolean;
  structured_output?: boolean;
}

const MODALITIES: readonly Modality[] = ["text", "image", "pdf", "audio", "video"];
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
const BROWSER_MODEL: ModelCapabilities = {
  reasoning: false,
  efforts: [],
  toggle: false,
  input: ["text", "image"],
  output: ["text"],
  toolCall: true,
  structuredOutput: false,
};

export function parseModelCatalog(data: unknown): ModelCatalog {
  const providers = data as Partial<
    Record<CloudProviderId, { models?: Record<string, CatalogEntry> }>
  >;
  const catalog: ModelCatalog = {};
  for (const { id: provider } of PROVIDERS) {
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

let current: CatalogSnapshot | undefined;
let loading: Promise<CatalogState> | undefined;

async function refreshCatalog(): Promise<CatalogSnapshot> {
  const storage = chrome.storage.local;
  const saved = await storage.get(CACHE_KEY).catch(() => undefined);
  const stored = saved?.[CACHE_KEY] as CatalogCache | undefined;
  const cached =
    current?.fetchedAt !== undefined && current.fetchedAt >= (stored?.fetchedAt ?? 0)
      ? { catalog: current.catalog, fetchedAt: current.fetchedAt }
      : stored;
  if (cached && Date.now() < cached.fetchedAt + REFRESH_INTERVAL) {
    return { ...cached, status: "ready", refreshAt: cached.fetchedAt + REFRESH_INTERVAL };
  }

  try {
    const response = await fetch(CATALOG_URL, {
      credentials: "omit",
      signal: AbortSignal.timeout(8_000),
    });
    if (!response.ok) throw new Error(`Model catalog returned ${response.status}.`);
    const catalog = parseModelCatalog(await response.json());
    if (!Object.keys(catalog).length) throw new Error("The model catalog is empty.");
    const fetchedAt = Date.now();
    await storage.set({ [CACHE_KEY]: { catalog, fetchedAt } }).catch(() => undefined);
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

export function loadModelCatalog(): Promise<CatalogState> {
  if (current && Date.now() < current.refreshAt) return Promise.resolve(current);
  // Only one extension page needs to download the public catalog at a time.
  loading ??= navigator.locks
    .request(CACHE_KEY, refreshCatalog)
    .then((state) => (current = state))
    .finally(() => {
      loading = undefined;
    });
  return loading;
}

export function getCatalogModels(catalog: ModelCatalog, provider: ProviderId) {
  return isCloudProvider(provider) ? (catalog[provider] ?? []) : [];
}

export function getModelCapabilities(
  catalog: ModelCatalog,
  config: ModelConfig
): ModelCapabilities | undefined {
  if (config.provider === "browser-ai") return BROWSER_MODEL;
  const modelId = config.model.trim();
  return getCatalogModels(catalog, config.provider).find(({ id }) => id === modelId);
}

export async function loadModelCapabilities(
  config: ModelConfig
): Promise<ModelCapabilities | undefined> {
  if (!isCloudProvider(config.provider)) return;
  const { catalog } = await loadModelCatalog();
  return getModelCapabilities(catalog, config);
}
