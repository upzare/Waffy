import React, { useState } from "react";
import { ChevronDown, Info } from "lucide-react";
import {
  getStageConfig,
  missingModelSupport,
  MODEL_STAGE_LABELS,
  supportsModelStage,
} from "@/lib/llm/model";
import { getCatalogModels, getModelCapabilities, type CatalogState } from "@/lib/llm/model-catalog";
import type { ModelCatalogState } from "@/lib/llm/use-model-catalog";
import { getReasoningSelection } from "@/lib/llm/model-reasoning";
import { WAFFY_MODELS } from "@/lib/llm/waffy";
import { isCustomApiReady, MODEL_LIMIT_FIELDS } from "@/lib/llm/custom-api";
import { getFeatureFlags, isStageEnabled } from "@/lib/features";
import { getBrowserAIModelLabel, type BrowserAIInfo } from "@/lib/llm/browser-ai";
import {
  BROWSER_AI_PROVIDER,
  CUSTOM_PROVIDER,
  hasApiKey,
  isCloudProvider,
  PROVIDERS,
  WAFFY_PROVIDER,
} from "@/lib/llm/providers";
import BrowserAISection from "./browser-ai";
import type {
  ApiKeys,
  ModelCapabilities,
  ModelConfig,
  ReasoningEffort,
  Settings,
  StageId,
} from "@/types";
import { alertInfo, fieldLabel, monoInput, selectInput } from "../styles";

interface ModelsSectionProps {
  signedIn: boolean;
  settings: Settings;
  setSettings: React.Dispatch<React.SetStateAction<Settings>>;
  apiKeys: ApiKeys;
  catalogState: ModelCatalogState;
  browserAI?: BrowserAIInfo;
  setBrowserAI: (info: BrowserAIInfo) => void;
}

interface StageConfig {
  id: StageId;
  description: string;
  recommendation?: React.ReactNode;
}

interface StageGroup {
  title: string;
  subtitle: string;
  stages: StageConfig[];
}

const MODEL_PROVIDERS = [WAFFY_PROVIDER, BROWSER_AI_PROVIDER, ...PROVIDERS, CUSTOM_PROVIDER];

const STAGE_GROUPS: StageGroup[] = [
  {
    title: "General",
    subtitle: "Use browser models for free and cloud models for more advanced tasks.",
    stages: [
      {
        id: "chat",
        description: "Powers chat, page summaries, web search and writing tools.",
        recommendation:
          "Choose Browser AI or local models for free. For advanced reasoning, use cloud models.",
      },
      {
        id: "computer",
        description: "Uses Waffy's computer to carry out your requests.",
        recommendation: "Choose a model that has good reasoning capabilities and context window.",
      },
    ],
  },
  {
    title: "Automation",
    subtitle: "Choose the models Waffy uses for browser automation.",
    stages: [
      {
        id: "t1",
        description: "Analyzes prompts and generates a plan for the automation task.",
        recommendation: "Choose a model with strong reasoning and instruction following.",
      },
      {
        id: "t2",
        description: "Performs the automation task based on the generated plan.",
        recommendation: "Choose a model that accepts screenshots and supports tool calling.",
      },
      {
        id: "t3",
        description: "Verifies the task completion and summarizes the result.",
        recommendation: "Choose a lightweight model with tool calling capabilities.",
      },
      {
        id: "step",
        description: "Creates short labels for each execution step.",
        recommendation: "Choose a fast, non-reasoning model to keep progress updates responsive.",
      },
    ],
  },
];

function ReasoningField({
  stage,
  model,
  selection,
  onChange,
}: {
  stage: StageId;
  model?: ModelCapabilities;
  selection?: ModelConfig["reasoning"];
  onChange: (reasoning: ModelConfig["reasoning"]) => void;
}) {
  const value = getReasoningSelection(model, selection);
  const budget = model?.budget;
  const efforts = model?.efforts ?? [];
  const disabled = !model?.reasoning || !(efforts.length || model.toggle || budget);
  let description: string | undefined;
  if (model?.reasoning) {
    if (disabled) description = "This model manages its reasoning level automatically.";
    else if (value === "none" || value === 0) {
      description = "Turn on reasoning to get better result.";
    }
  } else if (stage === "computer" || stage === "t2") {
    description = "Choose a reasoning model to get better result.";
  }
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <label htmlFor={`${stage}-reasoning`} className={fieldLabel}>
        Reasoning
      </label>
      <div className="relative">
        <select
          id={`${stage}-reasoning`}
          className={`${selectInput} disabled:cursor-not-allowed disabled:opacity-60`}
          value={typeof value === "number" ? "budget" : (value ?? "")}
          disabled={disabled}
          aria-describedby={description ? `${stage}-reasoning-help` : undefined}
          onChange={(event) => {
            const next = event.target.value;
            if (next === "budget" && budget) {
              onChange(Math.max(budget.min ?? 1, Math.min(1024, budget.max ?? 1024)));
            } else {
              onChange(next === "" ? undefined : (next as ReasoningEffort | "enabled"));
            }
          }}
        >
          <option value="">
            {model?.reasoning ? "Automatic" : model ? "Unavailable" : "Unknown"}
          </option>
          {model?.toggle && !efforts.includes("none") && <option value="none">Off</option>}
          {model?.toggle && <option value="enabled">On</option>}
          {efforts.map((effort) => (
            <option key={effort} value={effort}>
              {effort === "none"
                ? "Off"
                : effort === "xhigh"
                  ? "Extra high"
                  : effort[0].toUpperCase() + effort.slice(1)}
            </option>
          ))}
          {budget && <option value="budget">Token budget</option>}
        </select>
        <ChevronDown
          size={16}
          className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-text-muted"
        />
      </div>
      {typeof value === "number" && budget && (
        <label className="flex flex-col gap-2">
          <span className={fieldLabel}>Reasoning tokens</span>
          <input
            className={monoInput}
            type="number"
            required
            min={budget.min ?? 1}
            max={budget.max}
            defaultValue={value}
            onChange={({ currentTarget: input }) => {
              if (input.validity.valid) onChange(input.valueAsNumber);
            }}
            onBlur={({ currentTarget: input }) => {
              if (!input.validity.valid) input.value = String(value);
            }}
          />
        </label>
      )}
      {description && (
        <p id={`${stage}-reasoning-help`} className="text-xs text-text-muted">
          {description}
        </p>
      )}
    </div>
  );
}

function ModelDetails({ model, units }: { model: ModelCapabilities; units: string }) {
  return (
    <dl className="grid grid-cols-2 gap-3 text-xs sm:grid-cols-3">
      {MODEL_LIMIT_FIELDS.map(({ key, label }) => {
        const count = model.limit?.[key];
        if (count === undefined) return null;
        return (
          <div key={key}>
            <dt className="text-text-muted">{label}</dt>
            <dd>
              {count.toLocaleString()} {units}
            </dd>
          </div>
        );
      })}
      <div>
        <dt className="text-text-muted">Input types</dt>
        <dd className="capitalize">{model.input.join(", ")}</dd>
      </div>
      <div>
        <dt className="text-text-muted">Output types</dt>
        <dd className="capitalize">{model.output.join(", ")}</dd>
      </div>
      <div>
        <dt className="text-text-muted">Tools and structured output</dt>
        <dd>{model.toolCall ? "Tool calling available" : "Tool calling unavailable"}</dd>
        <dd>
          {model.structuredOutput ? "Structured output available" : "Structured output unavailable"}
        </dd>
      </div>
    </dl>
  );
}

function CatalogNotice({ name, status }: { name: string; status: CatalogState["status"] }) {
  if (status === "ready") return null;
  return (
    <p className="mb-4 text-xs text-text-muted" role="status">
      {status === "loading"
        ? `Loading the ${name} model catalog…`
        : status === "cached"
          ? `Using the saved ${name} model catalog.`
          : `The ${name} model catalog is unavailable. Try again later.`}
    </p>
  );
}

const ModelsSection: React.FC<ModelsSectionProps> = ({
  signedIn,
  settings,
  setSettings,
  apiKeys,
  catalogState: { catalog, modelsDevStatus, waffyStatus },
  browserAI,
  setBrowserAI,
}) => {
  const [expandedStages, setExpandedStages] = useState<Partial<Record<StageId, boolean>>>({});
  const browserAIStatus = browserAI?.status;
  const configuredProviders = MODEL_PROVIDERS.filter(({ id }) => {
    if (id === "waffy") return signedIn;
    if (id === "browser-ai") {
      return browserAIStatus === "available";
    }
    if (id === "custom") {
      return isCustomApiReady(settings.customApi);
    }
    return hasApiKey(apiKeys, id);
  });
  const hasProviders = configuredProviders.length > 0;
  const providerPlaceholder = hasProviders ? "Select a provider" : "No providers configured";
  const customModel = settings.customApi.model;
  const sources = { catalog, customModel, browserModel: browserAI?.capabilities };

  const providerOptions = (stage: StageId) =>
    configuredProviders.map((provider) => {
      const { id, label } = provider;
      if (isCloudProvider(id)) {
        const models = getCatalogModels(catalog, id);
        const modelId = models.find((model) => supportsModelStage(stage, model))?.id;
        const required = stage === "t2" ? "image input and tool calling" : "tool calling";
        return { id, label, modelId, missing: models.length && !modelId ? required : undefined };
      }

      const modelId =
        id === "waffy" ? provider.model : id === "custom" ? customModel.id.trim() : "default";
      const config = id === "waffy" ? WAFFY_MODELS[stage] : { provider: id, model: modelId };
      const model = getModelCapabilities(config, sources);
      const missing = id === "waffy" && !model ? undefined : missingModelSupport(stage, model);
      return { id, label, modelId: missing ? undefined : modelId, missing };
    });

  const updateStage = (stage: StageId, patch: Partial<ModelConfig>) => {
    setSettings((prev) => {
      const current = getStageConfig(prev.models, stage);
      const next = { ...current, ...patch };
      if (next.provider !== current.provider || next.model !== current.model) delete next.reasoning;
      return { ...prev, models: { ...prev.models, [stage]: next } };
    });
  };

  const toggleStage = (stage: StageId) => {
    setExpandedStages((prev) => ({ ...prev, [stage]: !prev[stage] }));
  };

  const renderStageCard = ({ id, description, recommendation }: StageConfig) => {
    const config = getStageConfig(settings.models, id);
    const isWaffy = config.provider === "waffy";
    const isExpanded = expandedStages[id] ?? false;
    const providers = isExpanded ? providerOptions(id) : [];
    const provider = configuredProviders.find(({ id }) => id === config.provider);
    const cloudProvider = provider && isCloudProvider(provider.id);
    const ready = isExpanded && provider && (!cloudProvider || modelsDevStatus !== "loading");
    const models = ready && cloudProvider ? getCatalogModels(catalog, provider.id) : [];
    const model = ready ? getModelCapabilities(config, sources) : undefined;
    const missing = ready && (!isWaffy || model) && missingModelSupport(id, model);
    const errorId = missing ? `${id}-model-error` : undefined;
    const modelId = config.model.trim();
    let modelPreview = modelId;
    if (isWaffy) modelPreview = WAFFY_PROVIDER.model;
    if (provider?.id === "browser-ai") modelPreview = getBrowserAIModelLabel();
    if (provider?.id === "custom") modelPreview = customModel.id.trim();

    return (
      <div
        className="overflow-hidden rounded-2xl border border-white/12 bg-white/6 backdrop-blur-[18px] transition-colors duration-150 hover:border-white/25"
        key={id}
      >
        <button
          type="button"
          className="flex w-full flex-col items-start gap-2 px-4 py-4 text-left transition-colors duration-150 hover:bg-white/2 sm:flex-row sm:items-center sm:justify-between sm:gap-4 sm:px-5"
          onClick={() => toggleStage(id)}
          aria-expanded={isExpanded}
        >
          <div className="min-w-0 flex-1">
            <span className="text-sm font-bold tracking-[-0.02em]">{MODEL_STAGE_LABELS[id]}</span>
            <p className="mt-0.5 text-xs leading-snug text-text-muted">{description}</p>
          </div>
          <div className="flex w-full items-center gap-2 sm:w-auto sm:shrink-0">
            <span className="min-w-0 flex-1 truncate font-mono text-xs text-text-muted sm:max-w-55 sm:flex-none">
              {provider
                ? `${provider.shortLabel} / ${modelPreview || "—"}`
                : isWaffy
                  ? "Waffy / Sign in required"
                  : providerPlaceholder}
            </span>
            <ChevronDown
              size={16}
              className={`shrink-0 text-text-muted transition-transform duration-200 ${isExpanded ? "rotate-180" : ""}`}
            />
          </div>
        </button>

        {isExpanded && (
          <div className="flex animate-fade-in flex-col gap-4 border-t border-white/10 px-4 py-4 sm:px-5 sm:pb-5">
            {!isWaffy && recommendation && (
              <div className={alertInfo}>
                <Info size={15} />
                <span>{recommendation}</span>
              </div>
            )}

            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <div className="flex min-w-0 flex-col gap-2">
                <label htmlFor={`${id}-provider`} className={fieldLabel}>
                  Provider
                </label>
                <div className="relative">
                  <select
                    id={`${id}-provider`}
                    className={`${selectInput} disabled:cursor-not-allowed`}
                    value={provider?.id ?? ""}
                    disabled={!providers.some(({ modelId }) => modelId)}
                    aria-invalid={!cloudProvider && Boolean(missing)}
                    aria-describedby={cloudProvider ? undefined : errorId}
                    onChange={(event) => {
                      const selected = providers.find(({ id }) => id === event.target.value);
                      if (selected?.modelId) {
                        updateStage(id, { provider: selected.id, model: selected.modelId });
                      }
                    }}
                  >
                    {!provider && (
                      <option value="" disabled>
                        {isWaffy ? "Waffy (sign in required)" : providerPlaceholder}
                      </option>
                    )}
                    {providers.map(({ id, label, modelId, missing }) => (
                      <option key={id} value={id} disabled={!modelId}>
                        {label}
                        {missing ? ` (${missing} required)` : ""}
                      </option>
                    ))}
                  </select>
                  <ChevronDown
                    size={16}
                    className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-text-muted"
                  />
                </div>
              </div>

              {cloudProvider && (
                <div className="flex min-w-0 flex-col gap-2">
                  <label htmlFor={`${id}-model`} className={fieldLabel}>
                    Model
                  </label>
                  <div className="relative">
                    <select
                      id={`${id}-model`}
                      className={`${selectInput} disabled:cursor-not-allowed`}
                      value={model ? modelId : ""}
                      disabled={models.length === 0}
                      aria-invalid={Boolean(missing)}
                      aria-describedby={errorId}
                      onChange={(event) => updateStage(id, { model: event.target.value })}
                    >
                      {!model && (
                        <option value="" disabled>
                          Select a model
                        </option>
                      )}
                      {models.map((model) => {
                        const missing = missingModelSupport(id, model);
                        return (
                          <option key={model.id} value={model.id} disabled={Boolean(missing)}>
                            {model.name === model.id ? model.id : `${model.name} (${model.id})`}
                            {missing ? ` (${missing} required)` : ""}
                          </option>
                        );
                      })}
                    </select>
                    <ChevronDown
                      size={16}
                      className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-text-muted"
                    />
                  </div>
                </div>
              )}

              {(provider || isWaffy) && !cloudProvider && (
                <div className="flex min-w-0 flex-col gap-2">
                  <span className={fieldLabel}>Model</span>
                  <p className={monoInput}>{modelPreview}</p>
                </div>
              )}
            </div>

            {missing && (
              <p id={errorId} role="alert" className="text-xs text-red">
                Choose a model with {missing} support for this stage.
              </p>
            )}
            {isWaffy ? (
              <div className="flex flex-col gap-2">
                <span className={fieldLabel}>Reasoning</span>
                <p className={monoInput}>Automatic</p>
              </div>
            ) : (
              <ReasoningField
                key={`${config.provider}/${modelPreview}`}
                stage={id}
                model={model}
                selection={config.reasoning}
                onChange={(reasoning) => updateStage(id, { reasoning })}
              />
            )}
            {model && (
              <ModelDetails
                model={model}
                units={config.provider === "browser-ai" ? "context units" : "tokens"}
              />
            )}
          </div>
        )}
      </div>
    );
  };

  const flags = getFeatureFlags(settings);
  const visibleGroups = STAGE_GROUPS.map((group) => ({
    ...group,
    stages: group.stages.filter((stage) => isStageEnabled(stage.id, flags)),
  })).filter((group) => group.stages.length > 0);

  return (
    <>
      <BrowserAISection status={browserAIStatus} setBrowserAI={setBrowserAI} />
      <CatalogNotice name="models.dev" status={modelsDevStatus} />
      <CatalogNotice name="Waffy" status={waffyStatus} />
      {!hasProviders && browserAIStatus && (
        <p className={`${alertInfo} mb-6`}>
          <Info size={15} />
          <span>
            <a className="underline" href="#account">
              Sign in to Waffy
            </a>
            , add an API key or configure a Custom API to choose a model.
          </span>
        </p>
      )}
      {visibleGroups.map((group) => (
        <div className="mb-7" key={group.title}>
          <div className="mb-3">
            <h3 className="mb-0.5 text-sm font-bold tracking-[-0.02em]">{group.title}</h3>
            <p className="text-sm leading-relaxed text-white/45">{group.subtitle}</p>
          </div>
          <div className="flex flex-col gap-2.5">
            {group.stages.map((stage) => renderStageCard(stage))}
          </div>
        </div>
      ))}
    </>
  );
};

export default ModelsSection;
