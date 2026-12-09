import { z } from "zod";
import { MODALITIES, type CatalogModel, type CustomApiConfig } from "@/types";

const providerOptionsSchema = z.record(z.string(), z.json());

export const MODEL_LIMIT_FIELDS = [
  { key: "context", label: "Context length" },
  { key: "input", label: "Maximum input" },
  { key: "output", label: "Maximum output" },
] as const satisfies readonly {
  key: keyof NonNullable<CatalogModel["limit"]>;
  label: string;
}[];

export const DEFAULT_CUSTOM_API: CustomApiConfig = {
  baseUrl: "",
  model: {
    id: "",
    name: "",
    input: ["text"],
    output: ["text"],
    reasoning: false,
    efforts: [],
    toggle: false,
    toolCall: true,
    structuredOutput: false,
  },
  providerOptions: "",
};

export function customReasoningCapabilities(
  reasoning: boolean
): Pick<CatalogModel, "reasoning" | "efforts"> {
  return { reasoning, efforts: reasoning ? ["none", "low", "medium", "high"] : [] };
}

export function isValidTokenLimit(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0;
}

export function readCustomApi(value: unknown): CustomApiConfig {
  const config = value as Partial<CustomApiConfig> | undefined;
  const model = config?.model;
  if (!config || typeof model?.id !== "string") return DEFAULT_CUSTOM_API;

  const readModalities = (value: unknown) =>
    MODALITIES.filter((type) => type === "text" || (Array.isArray(value) && value.includes(type)));
  const limit: NonNullable<CatalogModel["limit"]> = {};
  for (const { key } of MODEL_LIMIT_FIELDS) {
    const count = model.limit?.[key];
    if (isValidTokenLimit(count)) limit[key] = count;
  }

  return {
    baseUrl: typeof config.baseUrl === "string" ? config.baseUrl : "",
    providerOptions: typeof config.providerOptions === "string" ? config.providerOptions : "",
    model: {
      id: model.id,
      name: typeof model.name === "string" ? model.name : model.id,
      input: readModalities(model.input),
      output: readModalities(model.output),
      ...customReasoningCapabilities(model.reasoning === true),
      toggle: false,
      toolCall:
        typeof model.toolCall === "boolean" ? model.toolCall : DEFAULT_CUSTOM_API.model.toolCall,
      structuredOutput: model.structuredOutput === true,
      ...(Object.keys(limit).length > 0 && { limit }),
    },
  };
}

export function customApiUrlError(baseUrl: string): string | undefined {
  const value = baseUrl.trim();
  if (!value) return;
  try {
    const { protocol, username, password } = new URL(value);
    if (
      (protocol === "https:" || protocol === "http:") &&
      !username &&
      !password &&
      !/[?#]/.test(value)
    )
      return;
  } catch {
    // Report malformed URLs with the same requirements.
  }
  return "Enter an HTTP or HTTPS base URL without credentials, query parameters, or a fragment.";
}

export function isCustomApiReady({ baseUrl, model }: CustomApiConfig): boolean {
  return Boolean(baseUrl.trim() && model.id.trim() && !customApiUrlError(baseUrl));
}

export function parseCustomProviderOptions(value: string) {
  if (!value.trim()) return { options: {} };

  try {
    const result = providerOptionsSchema.safeParse(JSON.parse(value));
    return result.success
      ? { options: result.data }
      : { error: "Provider options must be a JSON object containing valid JSON values." };
  } catch {
    return { error: "Provider options must be valid JSON." };
  }
}

export function customApiModelError({
  model,
  providerOptions,
}: CustomApiConfig): string | undefined {
  const { error } = parseCustomProviderOptions(providerOptions);
  if (error) return error;

  for (const { key, label } of MODEL_LIMIT_FIELDS) {
    const value = model.limit?.[key];
    if (value !== undefined && !isValidTokenLimit(value)) {
      return `${label} in Custom API must be a positive whole number.`;
    }
  }
}
