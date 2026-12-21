import { useState } from "react";
import { Eye, EyeOff, Info } from "lucide-react";
import Browser from "webextension-polyfill";
import { getBrowserAIModelLabel } from "@/lib/llm/browser-ai";
import { customApiUrlError } from "@/lib/llm/custom-api";
import {
  BROWSER_AI_PROVIDER,
  CUSTOM_PROVIDER,
  PROVIDERS,
  getProviderMeta,
} from "@/lib/llm/providers";
import { CustomApiModelFields } from "@/settings/components/custom-api";
import { textInput } from "@/settings/styles";
import type { ProviderId } from "@/types";
import { BrowserAIConnect } from "./browser-ai";
import { SetupStep, type StepNavigation } from "./layout";
import type { ModelSetup } from "./use-model-setup";

const PROVIDER_CHOICES: { id: ProviderId; label: string; description: string; badge?: string }[] = [
  {
    id: BROWSER_AI_PROVIDER.id,
    label: BROWSER_AI_PROVIDER.label,
    description: "Gemini Nano in Chrome, Aion Instruct in Edge, and other built-in models.",
    badge: "On-device",
  },
  ...PROVIDERS,
  {
    id: CUSTOM_PROVIDER.id,
    label: CUSTOM_PROVIDER.label,
    description: "An OpenAI-compatible endpoint.",
  },
];

interface ModelStepProps {
  navigation: StepNavigation;
  setup: ModelSetup;
}

export function ProviderStep({ navigation, setup }: ModelStepProps) {
  const { provider, chooseProvider } = setup;

  return (
    <SetupStep
      navigation={navigation}
      title="Choose who thinks."
      body="On-device models never need a key. Cloud keys stay in this browser."
      canContinue={provider !== null}
    >
      <div className="mt-8 grid gap-3 sm:grid-cols-2" role="listbox" aria-label="Model provider">
        {PROVIDER_CHOICES.map((choice) => {
          const selected = provider === choice.id;
          return (
            <button
              key={choice.id}
              type="button"
              role="option"
              aria-selected={selected}
              onClick={() => chooseProvider(choice.id)}
              className={`rounded-2xl border px-4 py-4 text-left backdrop-blur-[18px] transition-colors ${
                choice.id === "browser-ai" ? "sm:col-span-2" : ""
              } ${
                selected
                  ? "border-[#00ff00] bg-[#00ff00]/15 shadow-[0_0_32px_rgba(0,255,0,0.12)]"
                  : "border-white/12 bg-white/6 hover:border-white/25 hover:bg-white/10"
              }`}
            >
              <span className="flex items-center justify-between gap-3">
                <span className="text-base font-bold tracking-[-0.02em]">{choice.label}</span>
                {choice.badge && (
                  <span className="rounded-full border border-[#00ff00]/40 px-2 py-0.5 font-mono text-[10px] font-medium uppercase tracking-[0.16em] text-[#00ff00]">
                    {choice.badge}
                  </span>
                )}
              </span>
              <span className="mt-1.5 block text-sm leading-snug text-white/45">
                {choice.description}
              </span>
            </button>
          );
        })}
      </div>
    </SetupStep>
  );
}

function extensionOrigin(): string {
  try {
    return Browser.runtime.id;
  } catch {
    return "*";
  }
}

export function ConnectStep({ navigation, setup }: ModelStepProps) {
  const { provider, apiKey, setApiKey, customApi, setCustomApi } = setup;
  if (!provider) return null;
  const meta = getProviderMeta(provider);
  if (meta.id === "waffy") return null;
  if (meta.id === "browser-ai") {
    return <BrowserAIConnect navigation={navigation} browserAI={setup.browserAI} />;
  }

  if (meta.id === "custom") {
    const urlError = customApiUrlError(customApi.baseUrl);
    return (
      <SetupStep
        navigation={navigation}
        title="Point at your server."
        body="Any OpenAI-compatible endpoint. The API key is optional for local servers."
        canContinue={Boolean(customApi.baseUrl.trim()) && !urlError}
      >
        <div className="mt-6 flex gap-3 rounded-2xl border border-white/10 bg-white/5 px-4 py-3 text-sm leading-relaxed text-white/60">
          <Info size={16} className="mt-0.5 shrink-0 text-[#00ff00]" />
          <p>
            Local servers like Ollama block extension requests unless you allow this origin. Set{" "}
            <strong className="font-semibold text-white">OLLAMA_ORIGINS</strong> to{" "}
            <code className="font-mono text-white">chrome-extension://*</code> or{" "}
            <code className="font-mono text-white">chrome-extension://{extensionOrigin()}</code>{" "}
            then restart the server.
          </p>
        </div>
        <label className="mt-6 flex flex-col gap-2">
          <span className="text-sm font-medium text-white/70">Base URL</span>
          <input
            className={`${textInput} font-mono`}
            type="url"
            placeholder="http://localhost:11434/v1"
            value={customApi.baseUrl}
            onChange={({ currentTarget: { value } }) =>
              setCustomApi((current) => ({ ...current, baseUrl: value }))
            }
            autoComplete="off"
            spellCheck={false}
            aria-invalid={Boolean(urlError)}
            aria-describedby={urlError ? "setup-url-error" : undefined}
          />
          {urlError && (
            <span id="setup-url-error" className="text-sm text-red">
              {urlError}
            </span>
          )}
        </label>
        <label className="mt-4 flex flex-col gap-2">
          <span className="text-sm font-medium text-white/70">
            API key <span className="font-normal text-white/35">(optional)</span>
          </span>
          <KeyField value={apiKey} placeholder={meta.placeholder} onChange={setApiKey} />
        </label>
      </SetupStep>
    );
  }

  return (
    <SetupStep
      navigation={navigation}
      title={`Add your ${meta.shortLabel} key.`}
      body="The key stays in extension storage on this device."
      canContinue={Boolean(apiKey.trim())}
    >
      <label className="mt-8 flex flex-col gap-2">
        <span className="flex items-center justify-between gap-3 text-sm font-medium text-white/70">
          API key
          <a
            href={meta.docsUrl}
            target="_blank"
            rel="noreferrer"
            className="font-mono text-[11px] font-medium uppercase tracking-[0.16em] text-[#00ff00] hover:text-white"
          >
            Get a key
          </a>
        </span>
        <KeyField value={apiKey} placeholder={meta.placeholder} onChange={setApiKey} />
      </label>
    </SetupStep>
  );
}

function KeyField({
  value,
  placeholder,
  onChange,
}: {
  value: string;
  placeholder: string;
  onChange: (value: string) => void;
}) {
  const [visible, setVisible] = useState(false);
  return (
    <div className="relative">
      <input
        className={`${textInput} pr-12 font-mono`}
        type={visible ? "text" : "password"}
        placeholder={placeholder}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        autoComplete="off"
        spellCheck={false}
      />
      <button
        type="button"
        className="absolute top-1/2 right-2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full text-white/45 hover:bg-white/10 hover:text-white"
        onClick={() => setVisible((value) => !value)}
        aria-label={visible ? "Hide API key" : "Show API key"}
      >
        {visible ? <EyeOff size={16} /> : <Eye size={16} />}
      </button>
    </div>
  );
}

export function ModelStep({ navigation, setup }: ModelStepProps) {
  const { provider, modelId, models, selectModel, catalogStatus, ready } = setup;

  if (provider === "browser-ai") {
    return (
      <SetupStep
        navigation={navigation}
        title={getBrowserAIModelLabel()}
        body="Setup will continue with this model."
        canContinue={ready}
      />
    );
  }

  if (provider === "custom") {
    return (
      <SetupStep
        navigation={navigation}
        title="Configure the model."
        body="Enter the model ID your server expects."
        canContinue={ready}
      >
        <div className="mt-8">
          <CustomApiModelFields customApi={setup.customApi} setCustomApi={setup.setCustomApi} />
        </div>
      </SetupStep>
    );
  }

  return (
    <SetupStep
      navigation={navigation}
      title="Pick the model."
      body="Waffy uses this model for all stages, so it must support tool calling."
      canContinue={ready}
    >
      {models.length > 0 ? (
        <label className="mt-8 flex flex-col gap-2">
          <span className="text-sm font-medium text-white/70">Model</span>
          <select
            className={`${textInput} font-mono`}
            value={modelId}
            onChange={(event) => selectModel(event.target.value)}
          >
            {models.map(({ id, name }) => (
              <option key={id} value={id}>
                {name === id ? id : `${name} (${id})`}
              </option>
            ))}
          </select>
        </label>
      ) : (
        <p className="mt-6 text-sm text-white/60" role="status">
          {catalogStatus === "loading"
            ? "Loading the model catalog…"
            : catalogStatus === "unavailable"
              ? "The model catalog is unavailable. Try again later or choose another provider."
              : "This provider has no listed models with tool calling. Choose another provider to continue."}
        </p>
      )}
    </SetupStep>
  );
}
