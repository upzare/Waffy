import React, { useEffect, useRef, useState } from "react";
import ReactDOM from "react-dom/client";
import { Eye, EyeOff, Info } from "lucide-react";
import Browser from "webextension-polyfill";
import "@fontsource/space-grotesk/latin-400.css";
import "@fontsource/space-grotesk/latin-500.css";
import "@fontsource/space-grotesk/latin-700.css";
import "@fontsource/jetbrains-mono/latin-500.css";
import "@/stylesheets/globals.css";
import "./setup.css";
import { PRIVACY_URL, TERMS_URL } from "@/config";
import { updateAppSettings } from "@/lib/client";
import { DEFAULT_FEATURES } from "@/lib/features";
import {
  ensureBrowserAIModelReady,
  getBrowserAIModelLabel,
  getBrowserAIStatus,
  type BrowserAIStatus,
} from "@/lib/llm/browser-ai";
import { customApiModelError, customApiUrlError, DEFAULT_CUSTOM_API } from "@/lib/llm/custom-api";
import { DEFAULT_MODELS, supportsModelStage } from "@/lib/llm/model";
import { getCatalogModels, type CatalogState } from "@/lib/llm/model-catalog";
import { useModelCatalog } from "@/lib/llm/use-model-catalog";
import {
  BROWSER_AI_PROVIDER,
  CUSTOM_PROVIDER,
  PROVIDERS,
  getProviderMeta,
  isCloudProvider,
} from "@/lib/llm/providers";
import { Switch } from "@/components/ui/switch";
import { connectComputer } from "@/lib/computer/connection";
import {
  stageComputerChange,
  validateComputer,
  type ComputerLimits,
  type ComputerSettings,
  type ComputerSettingsChange,
} from "@/lib/computer/config";
import { useComputerConnection, useComputerLimits, useComputerRecord } from "@/lib/computer/hooks";
import { computerSettingsUrl } from "@/lib/computer/protocol";
import { errorMessage } from "@/lib/errors";
import { ComputeFields, ComputerCard, NetworkFields } from "@/settings/components/computer-fields";
import { CustomApiModelFields } from "@/settings/components/custom-api";
import { SharedFolderSettings } from "@/settings/components/shared-folder";
import type {
  ApiKeys,
  CatalogModel,
  CustomApiConfig,
  ModelConfig,
  ProviderId,
  Settings,
  StageId,
} from "@/types";
import FeatureStory from "./feature-story";
import { initAnalytics } from "@/lib/posthog";

const STEPS = ["Welcome", "Provider", "Connect", "Model", "Computer", "Shared folder", "Finish"] as const;
const modelStep = STEPS.indexOf("Model");
const computerStep = STEPS.indexOf("Computer");
const sharedFolderStep = STEPS.indexOf("Shared folder");
const finishStep = STEPS.indexOf("Finish");

const BROWSER_AI_STATUS_LABELS: Record<BrowserAIStatus, string> = {
  unsupported: "Unsupported",
  unavailable: "Unavailable",
  downloadable: "Ready to download",
  downloading: "Downloading",
  available: "Ready",
};

const PROVIDER_CHOICES: { id: ProviderId; label: string; description: string; badge?: string }[] = [
  {
    id: BROWSER_AI_PROVIDER.id,
    label: BROWSER_AI_PROVIDER.label,
    description: "Gemini Nano in Chrome, Aion Instruct in Edge, and other built-in models.",
    badge: "On-device",
  },
  ...PROVIDERS.map((provider) => ({
    id: provider.id,
    label: provider.label,
    description: provider.description,
  })),
  {
    id: CUSTOM_PROVIDER.id,
    label: CUSTOM_PROVIDER.label,
    description: "An OpenAI-compatible endpoint.",
  },
];

const FEATURE_TOGGLES: {
  key: keyof typeof DEFAULT_FEATURES;
  label: string;
  description: string;
}[] = [
    {
      key: "featureSearch",
      label: "Web Search",
      description: "Find and read public web pages using your browser.",
    },
    {
      key: "featureAutomation",
      label: "Browser Automation",
      description: "Give a task. It clicks, types, and scrolls until the task is done.",
    },
    {
      key: "featureMemory",
      label: "Personalized Memory",
      description: "Remember useful facts from chats and use them in later conversations.",
    },
  ];

const pillPrimary =
  "inline-flex items-center justify-center rounded-full border border-[#00ff00] bg-[#00ff00] px-6 py-2.5 text-sm font-bold text-black transition-colors duration-300 hover:border-white hover:bg-white disabled:cursor-not-allowed disabled:border-white/15 disabled:bg-white/10 disabled:text-white/35";

const pillSecondary =
  "inline-flex items-center justify-center rounded-full border border-white/15 bg-white/6 px-5 py-2.5 text-sm font-bold text-white backdrop-blur-[18px] transition-colors duration-300 hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-40";

const fieldClass =
  "w-full rounded-2xl border border-white/15 bg-black/50 px-4 py-3 text-sm text-white outline-none transition-[border-color,box-shadow] placeholder:text-white/30 focus:border-[#00ff00]/70 focus:shadow-[0_0_0_3px_rgba(0,255,0,0.12)]";

function extensionOrigin(): string {
  try {
    return Browser.runtime.id;
  } catch {
    return "*";
  }
}

function assignStages(provider: ProviderId, model: string): Record<StageId, ModelConfig> {
  const stages = Object.keys(DEFAULT_MODELS) as StageId[];
  return Object.fromEntries(stages.map((stage) => [stage, { provider, model }])) as Record<
    StageId,
    ModelConfig
  >;
}

const Onboarding = () => {
  const [step, setStep] = useState(0);
  const [done, setDone] = useState(false);
  const [provider, setProvider] = useState<ProviderId | null>(null);
  const [apiKey, setApiKey] = useState("");
  const [keyVisible, setKeyVisible] = useState(false);
  const [customApi, setCustomApi] = useState(DEFAULT_CUSTOM_API);
  const [customKey, setCustomKey] = useState("");
  const [customKeyVisible, setCustomKeyVisible] = useState(false);
  const [selectedModelId, setSelectedModelId] = useState<string>();
  const { catalog, status: catalogStatus } = useModelCatalog(
    provider !== null && isCloudProvider(provider)
  );
  const models = provider
    ? getCatalogModels(catalog, provider).filter((model) => supportsModelStage("base", model))
    : [];
  let model = models.find(({ id }) => id === selectedModelId)?.id ?? models[0]?.id ?? "";
  if (provider === "custom") model = customApi.model.id;
  if (provider === "browser-ai") model = "default";
  const urlError = customApiUrlError(customApi.baseUrl);
  const modelReady =
    Boolean(model.trim()) &&
    (provider !== "custom" ||
      (supportsModelStage("base", customApi.model) && !customApiModelError(customApi)));
  const [featureSearch, setFeatureSearch] = useState(DEFAULT_FEATURES.featureSearch);
  const [featureAutomation, setFeatureAutomation] = useState(DEFAULT_FEATURES.featureAutomation);
  const [featureMemory, setFeatureMemory] = useState(DEFAULT_FEATURES.featureMemory);
  const [analytics, setAnalytics] = useState(true);
  const [browserStatus, setBrowserStatus] = useState<BrowserAIStatus | null>(null);
  const [downloadProgress, setDownloadProgress] = useState(0);
  const [downloading, setDownloading] = useState(false);
  const [downloadError, setDownloadError] = useState<string | null>(null);
  const [sharingFolder, setSharingFolder] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [launchError, setLaunchError] = useState("");
  const { record, error: computerError } = useComputerRecord();
  const { limits, error: limitsError } = useComputerLimits();
  const [computerChange, setComputerChange] = useState<ComputerSettingsChange>();
  const computer = computerChange?.draft ?? record?.settings;

  function changeComputer<K extends "compute" | "network">(
    key: K,
    patch: Partial<ComputerSettings[K]>
  ) {
    if (!record || saving) return;
    setComputerChange((current) => stageComputerChange(record.settings, current, key, patch));
    setSaveError(null);
  }

  useEffect(() => {
    void initAnalytics();
  }, []);

  useEffect(() => {
    if (provider !== "browser-ai") return;
    let cancelled = false;
    getBrowserAIStatus()
      .then((status) => {
        if (!cancelled) setBrowserStatus(status);
      })
      .catch(() => {
        if (!cancelled) setBrowserStatus("unsupported");
      });
    return () => {
      cancelled = true;
    };
  }, [provider]);

  const chooseProvider = (id: ProviderId) => {
    if (provider !== id) {
      setApiKey("");
      setSelectedModelId(undefined);
    }
    setProvider(id);
    setKeyVisible(false);
  };

  const refreshBrowserStatus = async () => {
    try {
      const status = await getBrowserAIStatus();
      setBrowserStatus(status);
      return status;
    } catch {
      setBrowserStatus("unsupported");
      return "unsupported" as const;
    }
  };

  const downloadBrowserModel = async () => {
    setDownloading(true);
    setDownloadError(null);
    setDownloadProgress(0);
    setBrowserStatus("downloading");
    try {
      await ensureBrowserAIModelReady((progress) => {
        setDownloadProgress(progress);
        setBrowserStatus("downloading");
      });
      await refreshBrowserStatus();
    } catch (error) {
      setDownloadError(error instanceof Error ? error.message : "Failed to download Browser AI.");
      await refreshBrowserStatus();
    } finally {
      setDownloading(false);
    }
  };

  const backgroundDownloadStarted = useRef(false);

  useEffect(() => {
    if (provider !== "browser-ai" || step !== 2) return;
    if (browserStatus !== "downloadable" && browserStatus !== "downloading") return;
    if (backgroundDownloadStarted.current) return;
    backgroundDownloadStarted.current = true;
    void downloadBrowserModel();
  }, [provider, step, browserStatus, downloadBrowserModel]);

  const canContinue = (() => {
    if (step === 0) return true;
    if (step === 1) return provider !== null;
    if (!provider) return false;
    if (step === 2) {
      if (provider === "browser-ai") {
        return (
          browserStatus === "available" ||
          browserStatus === "downloadable" ||
          browserStatus === "downloading"
        );
      }
      if (provider === "custom") return Boolean(customApi.baseUrl.trim() && !urlError);
      return apiKey.trim().length > 0;
    }
    if (step === modelStep) return modelReady;
    return Boolean(modelReady && computer && limits && record);
  })();

  const finish = async () => {
    if (!provider || !canContinue || !computer || !limits || !record || saving) return;
    setSaving(true);
    setSaveError(null);
    try {
      const specification = validateComputer(computer, limits);
      const modelId = model.trim();
      await updateAppSettings(
        ({ settings, apiKeys }) => {
          const nextSettings: Settings = {
            ...settings,
            featureSearch,
            featureAutomation,
            featureMemory,
            analytics,
            models: assignStages(provider, modelId),
            customApi:
              provider === "custom"
                ? {
                  ...customApi,
                  baseUrl: customApi.baseUrl.trim(),
                  model: {
                    ...customApi.model,
                    id: modelId,
                    name: modelId,
                  },
                }
                : settings.customApi,
          };
          const nextKeys: ApiKeys = { ...apiKeys };
          if (provider === "custom") {
            const key = customKey.trim();
            if (key) nextKeys.custom = key;
            else delete nextKeys.custom;
          } else if (isCloudProvider(provider)) {
            nextKeys[provider] = apiKey.trim();
          }
          return { settings: nextSettings, apiKeys: nextKeys };
        },
        { original: computerChange?.original ?? record.settings, draft: specification }
      );
      try {
        const connection = await connectComputer(() => { });
        try {
          await connection.request({ type: "power", action: "start" });
        } finally {
          connection.close();
        }
      } catch (error) {
        setLaunchError(errorMessage(error, "The computer could not start."));
      }
      setDone(true);
    } catch (error) {
      setSaveError(errorMessage(error, "Could not save setup."));
    } finally {
      setSaving(false);
    }
  };

  const goNext = () => {
    if (!canContinue || sharingFolder) return;
    if (step === computerStep && computer && limits) {
      try {
        validateComputer(computer, limits);
        setSaveError(null);
      } catch (error) {
        setSaveError(errorMessage(error, "Could not validate the computer settings."));
        return;
      }
    }
    if (step === finishStep) {
      void finish();
      return;
    }
    setStep((current) => current + 1);
  };

  const flags = { featureSearch, featureAutomation, featureMemory };
  const setFlag = (key: keyof typeof flags, value: boolean) => {
    if (key === "featureSearch") setFeatureSearch(value);
    if (key === "featureAutomation") setFeatureAutomation(value);
    if (key === "featureMemory") setFeatureMemory(value);
  };

  return (
    <div className="setup-root relative">
      <div className="relative mx-auto grid min-h-dvh max-w-[1500px] lg:grid-cols-[minmax(0,0.92fr)_minmax(0,1.08fr)]">
        <aside className="hidden h-dvh min-h-0 overflow-y-auto border-white/10 bg-[#070807] lg:block lg:border-r">
          <FeatureStory />
        </aside>

        <section className="flex h-dvh min-h-0 flex-col bg-black">
          <div className="flex min-h-0 flex-1 flex-col overflow-y-auto px-5 py-8 sm:px-8 lg:px-12 lg:py-12">
            <div className="flex min-h-full flex-1 flex-col">
              {done ? (
                <DoneStep launchError={launchError} />
              ) : (
                <>
                  <div className="mb-8 flex gap-1.5" aria-hidden="true">
                    {STEPS.map((label, index) => (
                      <span
                        key={label}
                        className={`h-1 flex-1 rounded-full ${index <= step ? "bg-[#00ff00]" : "bg-white/10"}`}
                      />
                    ))}
                  </div>
                  <p className="sr-only">
                    Step {step + 1} of {STEPS.length}: {STEPS[step]}
                  </p>

                  {step === 0 ? (
                    <WelcomeStep analytics={analytics} onAnalytics={setAnalytics} />
                  ) : null}
                  {step === 1 ? (
                    <ProviderStep provider={provider} onChoose={chooseProvider} />
                  ) : null}
                  {step === 2 && provider ? (
                    <ConnectStep
                      provider={provider}
                      apiKey={apiKey}
                      keyVisible={keyVisible}
                      onKey={setApiKey}
                      onToggleKey={() => setKeyVisible((value) => !value)}
                      customBaseUrl={customApi.baseUrl}
                      urlError={urlError}
                      customKey={customKey}
                      customKeyVisible={customKeyVisible}
                      onBaseUrl={(baseUrl) => setCustomApi((config) => ({ ...config, baseUrl }))}
                      onCustomKey={setCustomKey}
                      onToggleCustomKey={() => setCustomKeyVisible((value) => !value)}
                      browserStatus={browserStatus}
                      downloading={downloading}
                      downloadProgress={downloadProgress}
                      downloadError={downloadError}
                      onDownload={() => void downloadBrowserModel()}
                      onChooseOther={() => setStep(1)}
                    />
                  ) : null}
                  {step === modelStep && provider ? (
                    <ModelStep
                      provider={provider}
                      model={model}
                      models={models}
                      catalogStatus={catalogStatus}
                      onModel={setSelectedModelId}
                      customApi={customApi}
                      setCustomApi={setCustomApi}
                    />
                  ) : null}
                  {step === computerStep && provider ? (
                    <ComputerStep
                      computer={computer}
                      limits={limits}
                      computerError={computerError}
                      limitsError={limitsError}
                      changeComputer={changeComputer}
                    />
                  ) : null}
                  {step === sharedFolderStep && (
                    <SharedFolderStep pending={sharingFolder} setPending={setSharingFolder} />
                  )}
                  {step === finishStep && provider ? (
                    <FinishStep
                      provider={provider}
                      model={model}
                      flags={flags}
                      onFlag={setFlag}
                    />
                  ) : null}
                </>
              )}
            </div>
          </div>

          {!done ? (
            <footer className="flex shrink-0 items-center justify-between gap-3 border-t border-white/10 bg-[#070807] px-5 py-4 sm:px-8 lg:px-12">
              {step > 0 ? (
                <button
                  type="button"
                  className={pillSecondary}
                  disabled={saving || sharingFolder}
                  onClick={() => {
                    setSaveError(null);
                    setStep((current) => current - 1);
                  }}
                >
                  Back
                </button>
              ) : (
                <span />
              )}
              <div className="flex flex-col items-end gap-2">
                {saveError && (
                  <p role="alert" className="text-xs text-[#ff5c5c]">
                    {saveError}
                  </p>
                )}
                <button
                  type="button"
                  className={pillPrimary}
                  disabled={!canContinue || saving || sharingFolder}
                  onClick={goNext}
                >
                  {saving
                    ? "Saving…"
                    : step === 0
                      ? "Set up your model"
                      : step === finishStep
                        ? "Finish setup"
                        : "Continue"}
                </button>
              </div>
            </footer>
          ) : null}
        </section>
      </div>
    </div>
  );
};

const WelcomeStep = ({
  analytics,
  onAnalytics,
}: {
  analytics: boolean;
  onAnalytics: (value: boolean) => void;
}) => (
  <div>
    <div className="lg:hidden">
      <FeatureStory />
    </div>
    <div className="hidden lg:block">
      <p className="font-mono text-[11px] font-medium uppercase tracking-[0.3em] text-[#00ff00]">
        01 · Welcome
      </p>
      <h2 className="mt-4 text-[clamp(2.25rem,4vw,3.5rem)] font-bold leading-[0.92] tracking-[-0.05em]">
        Bring a model.
      </h2>
      <p className="mt-5 text-base leading-relaxed text-white/55">
        Start with the model already in your browser, or connect one you already pay for. Keys stay
        on this device. You can change any of this later.
      </p>
    </div>
    <label className="mt-8 flex cursor-pointer items-start justify-between gap-4 rounded-2xl border border-white/12 bg-white/6 px-4 py-4">
      <span>
        <span className="block text-sm leading-snug text-white/70">
          Help us improve Waffy by sending anonymous usage data.
        </span>
        <span className="mt-2 block text-sm text-white/45">
          <a
            href={PRIVACY_URL}
            target="_blank"
            rel="noreferrer"
            className="text-[#00ff00] hover:text-white"
            onClick={(event) => event.stopPropagation()}
          >
            Privacy
          </a>
          <span className="px-1.5 text-white/25">·</span>
          <a
            href={TERMS_URL}
            target="_blank"
            rel="noreferrer"
            className="text-[#00ff00] hover:text-white"
            onClick={(event) => event.stopPropagation()}
          >
            Terms
          </a>
        </span>
      </span>
      <Switch
        checked={analytics}
        onCheckedChange={onAnalytics}
        className="mt-0.5 data-checked:bg-[#00ff00]"
      />
    </label>
  </div>
);

const ProviderStep = ({
  provider,
  onChoose,
}: {
  provider: ProviderId | null;
  onChoose: (id: ProviderId) => void;
}) => (
  <div>
    <StepHeading
      eyebrow="02 · Provider"
      title="Choose who thinks."
      body="On-device models never need a key. Cloud keys stay in this browser."
    />
    <div className="mt-8 grid gap-3 sm:grid-cols-2" role="listbox" aria-label="Model provider">
      {PROVIDER_CHOICES.map((choice) => {
        const selected = provider === choice.id;
        return (
          <button
            key={choice.id}
            type="button"
            role="option"
            aria-selected={selected}
            onClick={() => onChoose(choice.id)}
            className={`rounded-2xl border px-4 py-4 text-left backdrop-blur-[18px] transition-colors ${choice.id === "browser-ai" ? "sm:col-span-2" : ""
              } ${selected
                ? "border-[#00ff00] bg-[#00ff00]/15 shadow-[0_0_32px_rgba(0,255,0,0.12)]"
                : "border-white/12 bg-white/6 hover:border-white/25 hover:bg-white/10"
              }`}
          >
            <span className="flex items-center justify-between gap-3">
              <span className="text-base font-bold tracking-[-0.02em]">{choice.label}</span>
              {choice.badge ? (
                <span className="rounded-full border border-[#00ff00]/40 px-2 py-0.5 font-mono text-[10px] font-medium uppercase tracking-[0.16em] text-[#00ff00]">
                  {choice.badge}
                </span>
              ) : null}
            </span>
            <span className="mt-1.5 block text-sm leading-snug text-white/45">
              {choice.description}
            </span>
          </button>
        );
      })}
    </div>
  </div>
);

const ConnectStep = ({
  provider,
  apiKey,
  keyVisible,
  onKey,
  onToggleKey,
  customBaseUrl,
  urlError,
  customKey,
  customKeyVisible,
  onBaseUrl,
  onCustomKey,
  onToggleCustomKey,
  browserStatus,
  downloading,
  downloadProgress,
  downloadError,
  onDownload,
  onChooseOther,
}: {
  provider: ProviderId;
  apiKey: string;
  keyVisible: boolean;
  onKey: (value: string) => void;
  onToggleKey: () => void;
  customBaseUrl: string;
  urlError?: string;
  customKey: string;
  customKeyVisible: boolean;
  onBaseUrl: (value: string) => void;
  onCustomKey: (value: string) => void;
  onToggleCustomKey: () => void;
  browserStatus: BrowserAIStatus | null;
  downloading: boolean;
  downloadProgress: number;
  downloadError: string | null;
  onDownload: () => void;
  onChooseOther: () => void;
}) => {
  if (provider === "browser-ai") {
    return (
      <BrowserAiConnect
        status={browserStatus}
        downloading={downloading}
        progress={downloadProgress}
        error={downloadError}
        onDownload={onDownload}
        onChooseOther={onChooseOther}
      />
    );
  }

  if (provider === "custom") {
    return (
      <div>
        <StepHeading
          eyebrow="03 · Connect"
          title="Point at your server."
          body="Any OpenAI-compatible endpoint. The API key is optional for local servers."
        />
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
            className={`${fieldClass} font-mono`}
            type="url"
            placeholder="http://localhost:11434/v1"
            value={customBaseUrl}
            onChange={(event) => onBaseUrl(event.target.value)}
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
          <KeyField
            value={customKey}
            visible={customKeyVisible}
            placeholder={CUSTOM_PROVIDER.placeholder}
            onChange={onCustomKey}
            onToggle={onToggleCustomKey}
          />
        </label>
      </div>
    );
  }

  const meta = getProviderMeta(provider);
  return (
    <div>
      <StepHeading
        eyebrow="03 · Connect"
        title={`Add your ${meta.shortLabel} key.`}
        body="The key stays in extension storage on this device."
      />
      <label className="mt-8 flex flex-col gap-2">
        <span className="flex items-center justify-between gap-3 text-sm font-medium text-white/70">
          API key
          {meta.docsUrl ? (
            <a
              href={meta.docsUrl}
              target="_blank"
              rel="noreferrer"
              className="font-mono text-[11px] font-medium uppercase tracking-[0.16em] text-[#00ff00] hover:text-white"
            >
              Get a key
            </a>
          ) : null}
        </span>
        <KeyField
          value={apiKey}
          visible={keyVisible}
          placeholder={meta.placeholder}
          onChange={onKey}
          onToggle={onToggleKey}
        />
      </label>
    </div>
  );
};

const ModelDownloadProgress = ({ progress }: { progress: number }) => {
  const percent = Math.round(progress * 100);

  return (
    <div>
      <div
        role="progressbar"
        aria-valuenow={percent}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label="Model download progress"
        className="h-1.5 overflow-hidden rounded-full bg-white/10"
      >
        <div
          className="h-full rounded-full bg-[#00ff00] transition-[width] duration-200"
          style={{ width: `${percent}%` }}
        />
      </div>
      <p className="mt-2 font-mono text-[11px] text-white/40">{percent}% complete</p>
    </div>
  );
};

const BrowserAiConnect = ({
  status,
  downloading,
  progress,
  error,
  onDownload,
  onChooseOther,
}: {
  status: BrowserAIStatus | null;
  downloading: boolean;
  progress: number;
  error: string | null;
  onDownload: () => void;
  onChooseOther: () => void;
}) => {
  const label = getBrowserAIModelLabel();
  const backgroundDownload =
    !error && (status === "downloadable" || status === "downloading" || downloading);
  const badge =
    downloading || status === "downloading"
      ? BROWSER_AI_STATUS_LABELS.downloading
      : status === null
        ? "Checking"
        : BROWSER_AI_STATUS_LABELS[status];
  const heading =
    status === "available"
      ? `${label} is already on this device.`
      : status === "unsupported" || status === "unavailable"
        ? "This device cannot run the built-in model right now."
        : status === null
          ? "Checking whether this browser can run a built-in model."
          : "You can move on. The model will be downloaded in the background.";

  return (
    <div>
      <StepHeading eyebrow="03 · Connect" title="Use the model in this browser." body={heading} />
      <div className="mt-8 rounded-2xl border border-white/12 bg-white/6 px-5 py-5 backdrop-blur-[18px]">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-base font-bold">Browser AI</p>
            <p className="mt-1 text-sm text-white/45">
              {status === "unsupported" || status === "unavailable"
                ? "This device cannot run the built-in model right now."
                : `Detected model: ${label}`}
            </p>
          </div>
          <span className="rounded-full border border-[#00ff00]/40 px-2 py-0.5 font-mono text-[10px] uppercase tracking-[0.16em] text-[#00ff00]">
            {badge}
          </span>
        </div>

        {status === "unsupported" ? (
          <p className="mt-4 text-sm leading-relaxed text-white/50">
            Browser AI requires the Prompt API. In Edge, enable <strong>Prompt API</strong> in{" "}
            <code>edge://flags</code> and restart Edge. You can also pick a different provider.
          </p>
        ) : null}
        {status === "unavailable" ? (
          <p className="mt-4 text-sm leading-relaxed text-white/50">
            Browser AI is supported, but the on-device model is unavailable. Check storage and
            system requirements, or pick another provider.
          </p>
        ) : null}
        {status === "available" ? (
          <p className="mt-4 text-sm leading-relaxed text-white/50">
            {label} is ready. Use it as much as you want. It is free and stays on this machine.
          </p>
        ) : null}
        {error ? <p className="mt-4 text-sm text-red">{error}</p> : null}

        {error ? (
          <button type="button" className={`${pillSecondary} mt-5`} onClick={onDownload}>
            Try again
          </button>
        ) : null}

        {backgroundDownload ? (
          <div className="mt-4">
            <ModelDownloadProgress progress={progress} />
          </div>
        ) : null}

        {status === "unsupported" || status === "unavailable" ? (
          <button type="button" className={`${pillSecondary} mt-5`} onClick={onChooseOther}>
            Choose another provider
          </button>
        ) : null}
      </div>
    </div>
  );
};

const ModelStep = ({
  provider,
  model,
  models,
  catalogStatus,
  onModel,
  customApi,
  setCustomApi,
}: {
  provider: ProviderId;
  model: string;
  models: CatalogModel[];
  catalogStatus: CatalogState["status"];
  onModel: (value: string) => void;
  customApi: CustomApiConfig;
  setCustomApi: React.Dispatch<React.SetStateAction<CustomApiConfig>>;
}) => {
  if (provider === "browser-ai") {
    return (
      <div>
        <StepHeading
          eyebrow="04 · Model"
          title={getBrowserAIModelLabel()}
          body="Setup will continue with this model."
        />
      </div>
    );
  }

  const custom = provider === "custom";
  return (
    <div>
      <StepHeading
        eyebrow="04 · Model"
        title={custom ? "Configure the model." : "Pick the model."}
        body={
          custom
            ? "Enter the model ID your server expects."
            : "Waffy uses this model for all stages, so it must support tool calling."
        }
      />
      {custom ? (
        <div className="mt-8">
          <CustomApiModelFields
            customApi={customApi}
            setCustomApi={setCustomApi}
          />
        </div>
      ) : models.length > 0 ? (
        <label className="mt-8 flex flex-col gap-2">
          <span className="text-sm font-medium text-white/70">Model</span>
          <select
            className={`${fieldClass} font-mono`}
            value={model}
            onChange={(event) => onModel(event.target.value)}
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
    </div>
  );
};

const ComputerStep = ({
  computer,
  limits,
  computerError,
  limitsError,
  changeComputer,
}: {
  computer?: ComputerSettings;
  limits?: ComputerLimits;
  computerError: string;
  limitsError: string;
  changeComputer: <K extends "compute" | "network">(
    key: K,
    patch: Partial<ComputerSettings[K]>
  ) => void;
}) => {
  return (
    <div>
      <StepHeading
        eyebrow="05 · Computer"
        title="Configure Waffy's Computer"
        body="Choose its virtual CPUs, memory, and network settings."
      />
      <div className="mt-8">
        {computer ? (
          <>
            <ComputerCard title="Compute">
              <ComputeFields
                value={computer.compute}
                limits={limits}
                advanced={false}
                change={(patch) => changeComputer("compute", patch)}
              />
            </ComputerCard>
            <ComputerCard title="Connectivity">
              <NetworkFields
                value={computer.network}
                change={(patch) => changeComputer("network", patch)}
              />
            </ComputerCard>
          </>
        ) : (
          !computerError && (
            <p role="status" className="text-sm text-white/55">
              Loading computer settings…
            </p>
          )
        )}
        {computerError && (
          <p role="alert" className="text-sm text-red">
            {computerError}
          </p>
        )}
        {limitsError && (
          <p role="alert" className="text-sm text-red">
            {limitsError}
          </p>
        )}
      </div>
    </div>
  );
};

function SharedFolderStep({
  pending,
  setPending,
}: {
  pending: boolean;
  setPending: (pending: boolean) => void;
}) {
  const { connection, state, error: connectionError } = useComputerConnection();
  const [actionError, setActionError] = useState("");
  const busy = pending || state?.phase === "starting" || state?.phase === "stopping";

  async function run(action: () => Promise<unknown>) {
    if (busy) return;
    setPending(true);
    setActionError("");
    try {
      await action();
    } catch (error) {
      setActionError(errorMessage(error, "Could not update the shared folder."));
    } finally {
      setPending(false);
    }
  }

  return (
    <div>
      <StepHeading
        eyebrow="Optional"
        title="Configure Shared Folder"
        body="Choose a folder to share with Waffy's Computer."
      />
      <div className="mt-8">
        <SharedFolderSettings connection={connection} state={state} run={run} busy={busy} />
        {(actionError || connectionError) && (
          <p role="alert" className="text-sm text-red">
            {actionError || connectionError}
          </p>
        )}
      </div>
    </div>
  );
}

const FinishStep = ({
  provider,
  model,
  flags,
  onFlag,
}: {
  provider: ProviderId;
  model: string;
  flags: typeof DEFAULT_FEATURES;
  onFlag: (key: keyof typeof DEFAULT_FEATURES, value: boolean) => void;
}) => {
  const meta = getProviderMeta(provider);
  const modelLabel = provider === "browser-ai" ? getBrowserAIModelLabel() : model;

  return (
    <div>
      <StepHeading
        eyebrow="07 · Finish"
        title="Turn on what you need."
        body="Pick the features you want Waffy to use. You can change them anytime in settings."
      />
      <div className="mt-8 flex flex-col divide-y divide-white/10 rounded-2xl border border-white/12 bg-white/6">
        {FEATURE_TOGGLES.map((toggle) => (
          <label
            key={toggle.key}
            className="flex cursor-pointer items-center justify-between gap-4 px-4 py-4"
          >
            <span>
              <span className="block text-sm font-bold">{toggle.label}</span>
              <span className="mt-1 block text-sm leading-snug text-white/45">
                {toggle.description}
              </span>
            </span>
            <Switch
              checked={flags[toggle.key]}
              onCheckedChange={(checked) => onFlag(toggle.key, checked)}
              className="data-checked:bg-[#00ff00]"
            />
          </label>
        ))}
      </div>
      <p className="mt-6 font-mono text-[11px] uppercase tracking-[0.18em] text-[#00ff00]">
        {meta.label} · {modelLabel}
      </p>
    </div>
  );
};

const Keycap = ({ children }: { children: React.ReactNode }) => (
  <kbd className="mx-0.5 inline-flex h-6 min-w-6 items-center justify-center rounded-md border border-white/15 bg-white/8 px-1.5 align-middle font-mono text-[11px] font-semibold text-white">
    {children}
  </kbd>
);

const Shortcut = ({ keys }: { keys: string[] }) => (
  <span className="inline-flex items-center gap-1 align-middle">
    {keys.map((key, index) => (
      <React.Fragment key={`${key}-${index}`}>
        {index > 0 ? <span className="text-xs text-white/30">+</span> : null}
        <Keycap>{key}</Keycap>
      </React.Fragment>
    ))}
  </span>
);

const DoneStep = ({ launchError }: { launchError: string }) => (
  <div className="flex flex-1 flex-col justify-center">
    <p className="font-mono text-[11px] font-medium uppercase tracking-[0.3em] text-[#00ff00]">
      You’re set
    </p>
    <h2 className="mt-4 text-[clamp(2.75rem,6vw,4.5rem)] font-bold leading-[0.9] tracking-[-0.06em]">
      SETUP IS
      <br />
      <span className="bg-linear-to-tr from-[#00ff00] to-white bg-clip-text text-transparent">
        COMPLETE.
      </span>
    </h2>
    <ul className="mt-5 max-w-md list-disc space-y-2.5 pl-5 text-base leading-relaxed text-white/55 marker:text-[#00ff00]">
      <li>Pin the Waffy extension to the toolbar.</li>
      <li>
        Open the side panel with <Shortcut keys={["Ctrl", "I"]} /> or <Shortcut keys={["⌘", "I"]} />
        .
      </li>
      <li>You can change models anytime in settings.</li>
    </ul>
    {launchError && (
      <div className="mt-5 grid gap-2">
        <p role="alert" className="text-sm text-red">{launchError}</p>
        <a href={computerSettingsUrl} className="text-sm text-[#00ff00] underline">Computer Settings</a>
      </div>
    )}
    <div className="mt-8 flex flex-wrap gap-3">
      <button type="button" className={pillSecondary} onClick={() => window.close()}>
        Close
      </button>
      <button
        type="button"
        className={pillPrimary}
        onClick={() => {
          void Browser.windows
            .getCurrent()
            .then((current) => {
              if (current.id === undefined) return;
              return chrome.sidePanel.open({ windowId: current.id });
            })
            .catch((error) => {
              console.error("Failed to open side panel:", error);
            });
        }}
      >
        Open Waffy
      </button>
    </div>
  </div>
);

const StepHeading = ({
  eyebrow,
  title,
  body,
}: {
  eyebrow: string;
  title: string;
  body: string;
}) => (
  <div>
    <p className="mt-3 font-mono text-[11px] font-medium uppercase tracking-[0.28em] text-[#00ff00] lg:mt-0">
      {eyebrow}
    </p>
    <h2 className="mt-3 text-[clamp(2rem,4vw,3.25rem)] font-bold leading-[0.95] tracking-[-0.05em]">
      {title}
    </h2>
    <p className="mt-4 text-base leading-relaxed text-white/50">{body}</p>
  </div>
);

const KeyField = ({
  value,
  visible,
  placeholder,
  onChange,
  onToggle,
}: {
  value: string;
  visible: boolean;
  placeholder: string;
  onChange: (value: string) => void;
  onToggle: () => void;
}) => (
  <div className="relative">
    <input
      className={`${fieldClass} pr-12 font-mono`}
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
      onClick={onToggle}
      aria-label={visible ? "Hide API key" : "Show API key"}
    >
      {visible ? <EyeOff size={16} /> : <Eye size={16} />}
    </button>
  </div>
);

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <Onboarding />
  </React.StrictMode>
);
