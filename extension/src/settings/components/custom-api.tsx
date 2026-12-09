import React, { useState } from "react";
import { Eye, EyeOff, Info } from "lucide-react";
import Browser from "webextension-polyfill";
import { Switch } from "@/components/ui/switch";
import {
  customApiUrlError,
  customReasoningCapabilities,
  isCustomApiReady,
  isValidTokenLimit,
  MODEL_LIMIT_FIELDS,
  parseCustomProviderOptions,
} from "@/lib/llm/custom-api";
import {
  MODALITIES,
  type ApiKeys,
  type CatalogModel,
  type CustomApiConfig,
  type Modality,
  type Settings,
} from "@/types";
import {
  alertInfo,
  badgeOff,
  badgeOn,
  fieldLabel,
  monoInput,
  panel,
  panelSubtitle,
  panelTitle,
  revealButton,
} from "../styles";

interface CustomApiSectionProps {
  settings: Settings;
  setSettings: React.Dispatch<React.SetStateAction<Settings>>;
  apiKeys: ApiKeys;
  setApiKeys: React.Dispatch<React.SetStateAction<ApiKeys>>;
}

const MODALITY_LABELS: Record<Modality, string> = {
  text: "Text",
  image: "Image",
  pdf: "PDF",
  audio: "Audio",
  video: "Video",
};

const FEATURES = [
  { key: "toolCall", label: "Tool calling support" },
  { key: "reasoning", label: "Reasoning support" },
  { key: "structuredOutput", label: "Structured output support" },
] as const;

function ModalityField({
  label,
  value,
  onChange,
}: {
  label: string;
  value: Modality[];
  onChange: (value: Modality[]) => void;
}) {
  return (
    <fieldset className="min-w-0">
      <legend className={fieldLabel}>{label}</legend>
      <div className="mt-2 flex flex-wrap gap-2">
        {MODALITIES.map((modality) => (
          <label
            key={modality}
            className="inline-flex items-center gap-2 rounded-lg border border-white/10 bg-black/40 px-3 py-2 text-sm has-enabled:cursor-pointer"
          >
            <input
              type="checkbox"
              className="accent-[#00ff00]"
              checked={value.includes(modality)}
              disabled={modality === "text"}
              onChange={({ currentTarget: { checked } }) =>
                onChange(
                  MODALITIES.filter((type) => (type === modality ? checked : value.includes(type)))
                )
              }
            />
            {MODALITY_LABELS[modality]}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

const CustomApiSection: React.FC<CustomApiSectionProps> = ({
  settings,
  setSettings,
  apiKeys,
  setApiKeys,
}) => {
  const [keyVisible, setKeyVisible] = useState(false);
  const customApi = settings.customApi;
  const { baseUrl } = customApi;
  const apiKey = apiKeys.custom ?? "";
  const isConfigured = isCustomApiReady(customApi);
  const urlError = customApiUrlError(baseUrl);

  const setCustomApi = (edit: (config: CustomApiConfig) => CustomApiConfig) => {
    setSettings((prev) => ({
      ...prev,
      customApi: edit(prev.customApi),
    }));
  };

  return (
    <div className={panel}>
      <div className="mb-4 flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className={panelTitle}>OpenAI-compatible endpoint</h3>
          <p className={panelSubtitle}>
            Connect any server that implements the OpenAI Chat Completions API, including local
            runtimes like Ollama and LM Studio.
          </p>
        </div>
        <span className={isConfigured ? badgeOn : badgeOff}>
          {isConfigured ? "Available" : "N / A"}
        </span>
      </div>

      <div className={`${alertInfo} mb-4`}>
        <Info size={15} />
        <span>
          Local servers like Ollama block extension requests unless you allow this origin. Set{" "}
          <strong>OLLAMA_ORIGINS</strong> to{" "}
          <code className="font-mono text-text-primary">chrome-extension://*</code> or{" "}
          <code className="font-mono text-text-primary">
            chrome-extension://{Browser.runtime.id}
          </code>
          , then restart the server.
        </span>
      </div>

      <div className="flex flex-col gap-4">
        <div className="flex min-w-0 flex-col gap-2">
          <label htmlFor="custom-api-url" className={fieldLabel}>
            Base URL
          </label>
          <input
            id="custom-api-url"
            className={monoInput}
            type="url"
            placeholder="https://api.example.com/v1"
            value={baseUrl}
            onChange={({ currentTarget: { value } }) =>
              setCustomApi((config) => ({ ...config, baseUrl: value }))
            }
            autoComplete="off"
            spellCheck={false}
            aria-invalid={Boolean(urlError)}
            aria-describedby={urlError ? "custom-api-url-error" : undefined}
          />
          {urlError && (
            <p id="custom-api-url-error" className="text-xs text-red">
              {urlError}
            </p>
          )}
        </div>

        <div className="flex min-w-0 flex-col gap-2">
          <label htmlFor="custom-api-key" className={fieldLabel}>
            API key <span className="font-normal text-text-muted">(optional)</span>
          </label>
          <div className="relative flex items-center">
            <input
              id="custom-api-key"
              className={`${monoInput} pr-10`}
              type={keyVisible ? "text" : "password"}
              placeholder="sk-..."
              value={apiKey}
              onChange={(e) => setApiKeys((prev) => ({ ...prev, custom: e.target.value }))}
              autoComplete="off"
              spellCheck={false}
            />
            <button
              type="button"
              className={revealButton}
              onClick={() => setKeyVisible((prev) => !prev)}
              aria-label={keyVisible ? "Hide API key" : "Show API key"}
            >
              {keyVisible ? <EyeOff size={15} /> : <Eye size={15} />}
            </button>
          </div>
        </div>
      </div>

      <div className="mt-6 border-t border-white/10 pt-5">
        <CustomApiModelFields customApi={customApi} setCustomApi={setCustomApi} />
      </div>
    </div>
  );
};

export function CustomApiModelFields({
  customApi: { model, providerOptions },
  setCustomApi,
}: {
  customApi: CustomApiConfig;
  setCustomApi: (edit: (config: CustomApiConfig) => CustomApiConfig) => void;
}) {
  const { error: providerOptionsError } = parseCustomProviderOptions(providerOptions);
  const updateModel = (edit: (model: CatalogModel) => CatalogModel) => {
    setCustomApi((config) => ({ ...config, model: edit(config.model) }));
  };

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <div className="flex min-w-0 flex-col gap-2">
        <label htmlFor="custom-api-model" className={fieldLabel}>
          Model ID
        </label>
        <input
          id="custom-api-model"
          className={monoInput}
          type="text"
          placeholder="llama3.1"
          value={model.id}
          onChange={({ currentTarget: { value } }) =>
            updateModel((model) => ({ ...model, id: value, name: value }))
          }
          autoComplete="off"
          spellCheck={false}
        />
      </div>

      <section className="mt-2 flex min-w-0 flex-col gap-4">
        <div>
          <h3 className={panelTitle}>Model capabilities</h3>
          <p className={panelSubtitle}>
            Check the model card for supported input and output types, token limits, and features.
          </p>
        </div>

        <ModalityField
          label="Input types"
          value={model.input}
          onChange={(input) => updateModel((model) => ({ ...model, input }))}
        />
        <ModalityField
          label="Output types"
          value={model.output}
          onChange={(output) => updateModel((model) => ({ ...model, output }))}
        />

        <fieldset className="min-w-0">
          <legend className={fieldLabel}>Token limits</legend>
          <div className="mt-2 grid gap-3 sm:grid-cols-3">
            {MODEL_LIMIT_FIELDS.map(({ key, label }) => {
              const value = model.limit?.[key];
              const invalid = value !== undefined && !isValidTokenLimit(value);
              const id = `custom-api-limit-${key}`;
              return (
                <div key={key} className="flex min-w-0 flex-col gap-2 text-xs text-text-muted">
                  <label htmlFor={id}>{label}</label>
                  <input
                    id={id}
                    className={monoInput}
                    type="number"
                    min={1}
                    max={Number.MAX_SAFE_INTEGER}
                    value={value ?? ""}
                    placeholder="Optional"
                    aria-invalid={invalid || undefined}
                    aria-describedby={invalid ? `${id}-error` : undefined}
                    onChange={({ currentTarget: input }) => {
                      const count = input.value ? input.valueAsNumber : undefined;
                      updateModel(({ limit, ...model }) => {
                        const next = { ...limit };
                        if (count === undefined) delete next[key];
                        else next[key] = count;
                        return Object.keys(next).length ? { ...model, limit: next } : model;
                      });
                    }}
                  />
                  {invalid && (
                    <p id={`${id}-error`} className="text-xs text-red">
                      Enter a positive whole number.
                    </p>
                  )}
                </div>
              );
            })}
          </div>
          <p className="mt-2 text-xs text-text-muted">
            Set a maximum input if your model has a separate input token limit. Maximum output caps
            each response.
          </p>
        </fieldset>

        <div className="divide-y divide-white/10 rounded-xl border border-white/10 bg-black/40">
          {FEATURES.map(({ key, label }) => (
            <label
              key={key}
              className="flex cursor-pointer items-center justify-between gap-3 px-4 py-3"
            >
              <span className={fieldLabel}>{label}</span>
              <Switch
                checked={model[key]}
                onCheckedChange={(checked) =>
                  updateModel((model) => ({
                    ...model,
                    ...(key === "reasoning"
                      ? customReasoningCapabilities(checked)
                      : { [key]: checked }),
                  }))
                }
              />
            </label>
          ))}
        </div>
      </section>

      <div className="mt-2 flex min-w-0 flex-col gap-2 border-t border-white/10 pt-5">
        <label htmlFor="custom-api-options" className={fieldLabel}>
          Provider options (JSON)
        </label>
        <p id="custom-api-options-help" className="text-xs text-text-muted">
          Enter a JSON object with the options your endpoint accepts.
        </p>
        <textarea
          id="custom-api-options"
          className={`${monoInput} resize-y`}
          rows={5}
          value={providerOptions}
          placeholder={'{\n  "top_k": 40\n}'}
          onChange={({ currentTarget: { value } }) =>
            setCustomApi((config) => ({ ...config, providerOptions: value }))
          }
          spellCheck={false}
          autoComplete="off"
          aria-invalid={Boolean(providerOptionsError)}
          aria-describedby={
            providerOptionsError
              ? "custom-api-options-help custom-api-options-error"
              : "custom-api-options-help"
          }
        />
        {providerOptionsError && (
          <p id="custom-api-options-error" role="alert" className="text-xs text-red">
            {providerOptionsError}
          </p>
        )}
      </div>
    </div>
  );
}

export default CustomApiSection;
