import React, { useState } from "react";
import { ChevronDown, Info } from "lucide-react";
import { getStageConfig, MODEL_STAGE_LABELS } from "@/lib/llm/model";
import {
  getCatalogModels,
  getModelCapabilities,
  type ModelCapabilities,
} from "@/lib/llm/model-catalog";
import { getReasoningSelection } from "@/lib/llm/model-reasoning";
import { useModelCatalog } from "@/lib/llm/use-model-catalog";
import { getFeatureFlags, isStageEnabled } from "@/lib/features";
import { getBrowserAIModelLabel, type BrowserAIStatus } from "@/lib/llm/browser-ai";
import {
  BROWSER_AI_PROVIDER,
  CUSTOM_PROVIDER,
  hasApiKey,
  isCloudProvider,
  isCustomApiReady,
  PROVIDERS,
} from "@/lib/llm/providers";
import BrowserAISection from "./browser-ai";
import type { ApiKeys, ModelConfig, ReasoningEffort, Settings, StageId } from "@/types";
import { alertInfo, fieldLabel, monoInput, selectInput } from "../styles";

interface ModelsSectionProps {
  settings: Settings;
  setSettings: React.Dispatch<React.SetStateAction<Settings>>;
  apiKeys: ApiKeys;
  browserAIStatus: BrowserAIStatus;
  setBrowserAIStatus: (status: BrowserAIStatus) => void;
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

const MODEL_PROVIDERS = [BROWSER_AI_PROVIDER, ...PROVIDERS, CUSTOM_PROVIDER];
const CUSTOM_MODEL_OPTION = "__custom__";

const STAGE_GROUPS: StageGroup[] = [
  {
    title: "General",
    subtitle: "Use browser models for free and cloud models for more advanced reasoning.",
    stages: [
      {
        id: "base",
        description: "The default model for chat and everything else.",
        recommendation: (
          <>
            Use the Browser AI model for free. For more advanced reasoning and querying, switch to a
            cloud model.
          </>
        ),
      },
      {
        id: "search",
        description: "Searches the web and answers the user's query.",
        recommendation: (
          <>Browser models is fine here, or use a fast cloud model for better quality.</>
        ),
      },
      {
        id: "research",
        description: "Deep research and synthesis using the current page as source.",
        recommendation: (
          <>
            Prefer a capable cloud model for thorough analysis and synthesis. Browser models works
            for lighter page summaries.
          </>
        ),
      },
      {
        id: "computer",
        description: "Runs the /computer agent.",
      },
    ],
  },
  {
    title: "Automation",
    subtitle: "Cloud models recommended for multi-step browser tasks.",
    stages: [
      {
        id: "t1",
        description: "Analyzes prompts and generates a plan for the automation task.",
      },
      {
        id: "t2",
        description: "Performs the automation task based on the generated plan.",
        recommendation: (
          <>
            Choose a model with image input and tool calling so it can locate elements in
            screenshots and interact with them.
          </>
        ),
      },
      {
        id: "t3",
        description: "Verifies the task completion and summarizes the result.",
      },
      {
        id: "step",
        description: "Creates short labels for each execution step.",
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

function ModelDetails({ model }: { model: ModelCapabilities }) {
  const limits = [
    ["Context", model.limit?.context],
    ["Max input", model.limit?.input],
    ["Max output", model.limit?.output],
  ] as const;
  return (
    <dl className="grid grid-cols-2 gap-3 text-xs sm:grid-cols-3">
      {limits.map(
        ([label, count]) =>
          count !== undefined && (
            <div key={label}>
              <dt className="text-text-muted">{label}</dt>
              <dd>{count.toLocaleString()} tokens</dd>
            </div>
          )
      )}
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

const ModelsSection: React.FC<ModelsSectionProps> = ({
  settings,
  setSettings,
  apiKeys,
  browserAIStatus,
  setBrowserAIStatus,
}) => {
  const [expandedStages, setExpandedStages] = useState<Partial<Record<StageId, boolean>>>({});
  const [manualStages, setManualStages] = useState<Partial<Record<StageId, boolean>>>({});
  const configuredProviders = MODEL_PROVIDERS.filter(({ id }) => {
    if (id === "browser-ai") {
      return browserAIStatus === "available";
    }
    if (id === "custom") {
      return isCustomApiReady(settings.customApi);
    }
    return hasApiKey(apiKeys, id);
  });
  const hasCloudProvider = configuredProviders.some(({ id }) => isCloudProvider(id));
  const { catalog, status: catalogStatus } = useModelCatalog(hasCloudProvider);
  const hasProviders = configuredProviders.length > 0;
  const providerPlaceholder = hasProviders ? "Select a provider" : "No providers configured";
  const customApiModel = settings.customApi.model.trim();
  const browserAIModel = getBrowserAIModelLabel();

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

  const changeProvider = (stage: StageId, providerId: string) => {
    const provider = configuredProviders.find(({ id }) => id === providerId)?.id;
    if (!provider) return;

    let model = getCatalogModels(catalog, provider)[0]?.id ?? "";
    if (provider === "browser-ai") model = "default";
    if (provider === "custom") model = customApiModel;
    setManualStages((prev) => ({ ...prev, [stage]: false }));
    updateStage(stage, { provider, model });
  };

  const renderStageCard = ({ id, description, recommendation }: StageConfig) => {
    const config = getStageConfig(settings.models, id);
    const provider = configuredProviders.find(({ id }) => id === config.provider);
    const cloudProvider = provider && isCloudProvider(provider.id);
    const models = getCatalogModels(catalog, config.provider);
    const model = provider && getModelCapabilities(catalog, config);
    const manualModel =
      cloudProvider && (manualStages[id] || !models.some(({ id }) => id === config.model));
    const isExpanded = expandedStages[id] ?? false;
    let modelPreview = config.model;
    if (provider?.id === "browser-ai") modelPreview = browserAIModel;
    if (provider?.id === "custom") modelPreview = customApiModel;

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
              {provider ? `${provider.shortLabel} / ${modelPreview || "—"}` : providerPlaceholder}
            </span>
            <ChevronDown
              size={16}
              className={`shrink-0 text-text-muted transition-transform duration-200 ${isExpanded ? "rotate-180" : ""}`}
            />
          </div>
        </button>

        {isExpanded && (
          <div className="flex animate-fade-in flex-col gap-4 border-t border-white/10 px-4 py-4 sm:px-5 sm:pb-5">
            {recommendation && (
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
                    disabled={!hasProviders}
                    onChange={(event) => changeProvider(id, event.target.value)}
                  >
                    {!provider && (
                      <option value="" disabled>
                        {providerPlaceholder}
                      </option>
                    )}
                    {configuredProviders.map((provider) => (
                      <option key={provider.id} value={provider.id}>
                        {provider.label}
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
                      className={selectInput}
                      value={manualModel ? CUSTOM_MODEL_OPTION : config.model}
                      onChange={(e) => {
                        const value = e.target.value;
                        const manual = value === CUSTOM_MODEL_OPTION;
                        setManualStages((prev) => ({ ...prev, [id]: manual }));
                        if (!manual) updateStage(id, { model: value });
                      }}
                    >
                      {models.map(({ id, name }) => (
                        <option key={id} value={id}>
                          {name === id ? id : `${name} (${id})`}
                        </option>
                      ))}
                      <option value={CUSTOM_MODEL_OPTION}>Custom model ID…</option>
                    </select>
                    <ChevronDown
                      size={16}
                      className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-text-muted"
                    />
                  </div>
                </div>
              )}

              {provider && !cloudProvider && (
                <div className="flex min-w-0 flex-col gap-2">
                  <span className={fieldLabel}>Model</span>
                  <input
                    className={monoInput}
                    type="text"
                    value={modelPreview}
                    disabled
                  />
                </div>
              )}
            </div>

            {manualModel && (
              <div className="flex min-w-0 flex-col gap-2">
                <label htmlFor={`${id}-custom`} className={fieldLabel}>
                  Custom model ID
                </label>
                <input
                  id={`${id}-custom`}
                  className={monoInput}
                  type="text"
                  placeholder="e.g. my-provider/my-model"
                  value={config.model}
                  onChange={(e) => updateStage(id, { model: e.target.value })}
                />
              </div>
            )}

            <ReasoningField
              key={`${config.provider}/${config.model}`}
              stage={id}
              model={model}
              selection={config.reasoning}
              onChange={(reasoning) => updateStage(id, { reasoning })}
            />
            {model && <ModelDetails model={model} />}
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
      <BrowserAISection status={browserAIStatus} setStatus={setBrowserAIStatus} />
      {hasCloudProvider && catalogStatus !== "ready" && (
        <p className="mb-4 text-xs text-text-muted" role="status">
          {catalogStatus === "loading"
            ? "Loading the model catalog…"
            : catalogStatus === "cached"
              ? "Using the saved model catalog."
              : "The model catalog is unavailable. You can enter a model ID manually."}
        </p>
      )}
      {!hasProviders && (
        <p className={`${alertInfo} mb-6`}>
          <Info size={15} />
          <span>Add an API key or configure a Custom API to choose a model.</span>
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
