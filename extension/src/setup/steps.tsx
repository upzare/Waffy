import React from "react";
import toast from "react-hot-toast";
import Browser from "webextension-polyfill";
import { SignInButton, useWaffySignIn } from "@/components/sign-in-button";
import { Switch } from "@/components/ui/switch";
import { PRIVACY_URL, TERMS_URL } from "@/config";
import { computerSettingsUrl } from "@/lib/computer/protocol";
import { getBrowserAIModelLabel } from "@/lib/llm/browser-ai";
import { getProviderMeta } from "@/lib/llm/providers";
import type { FeatureFlags, ProviderId } from "@/types";
import FeatureStory from "./feature-story";
import {
  pillPrimary,
  pillSecondary,
  SetupStep,
  StepContent,
  StepProgress,
  type StepNavigation,
} from "./layout";

interface WelcomeStepProps {
  steps: readonly string[];
  name?: string;
  analytics: boolean;
  onAnalytics: (value: boolean) => void;
  onSignIn: () => void;
  onManual: () => void;
}

export function WelcomeStep({
  steps,
  name,
  analytics,
  onAnalytics,
  onSignIn,
  onManual,
}: WelcomeStepProps) {
  const login = useWaffySignIn(onSignIn);

  return (
    <>
      <StepContent>
        <StepProgress steps={steps} index={0} />
        <div>
          <div className="lg:hidden">
            <FeatureStory />
          </div>
          <div className="hidden lg:block">
            <p className="font-mono text-[11px] font-medium uppercase tracking-[0.3em] text-[#00ff00]">
              01 · Welcome
            </p>
            <h2 className="mt-4 text-[clamp(2.25rem,4vw,3.5rem)] font-bold leading-[0.92] tracking-[-0.05em]">
              Get started with Waffy.
            </h2>
            <p className="mt-5 text-base leading-relaxed text-white/55">
              Sign in to use Waffy’s free plan, or bring your own model and provider.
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
      </StepContent>
      <footer className="setup-inset flex shrink-0 flex-col gap-3 border-t border-white/10 bg-[#070807] px-5 py-4 min-[480px]:flex-row min-[480px]:items-center min-[480px]:justify-end sm:px-8">
        <button
          type="button"
          className={`${pillSecondary} shrink-0`}
          disabled={login.busy}
          onClick={() => {
            toast.dismiss("waffy-sign-in");
            onManual();
          }}
        >
          Configure Manually
        </button>
        <SignInButton className={pillPrimary} name={name} {...login} />
      </footer>
    </>
  );
}

const FEATURE_TOGGLES: {
  key: keyof FeatureFlags;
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

interface FinishStepProps {
  navigation: StepNavigation;
  provider: ProviderId;
  model: string;
  flags: FeatureFlags;
  onFlag: (key: keyof FeatureFlags, value: boolean) => void;
  canContinue: boolean;
  saving: boolean;
  error: string;
}

export function FinishStep({
  navigation,
  provider,
  model,
  flags,
  onFlag,
  canContinue,
  saving,
  error,
}: FinishStepProps) {
  const meta = getProviderMeta(provider);
  const modelLabel = provider === "browser-ai" ? getBrowserAIModelLabel() : model;

  return (
    <SetupStep
      navigation={navigation}
      title="Turn on what you need."
      body="Pick the features you want Waffy to use. You can change them anytime in settings."
      canContinue={canContinue}
      saving={saving}
      error={error}
    >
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
    </SetupStep>
  );
}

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

async function openWaffy() {
  try {
    const { id } = await Browser.windows.getCurrent();
    if (id !== undefined) await chrome.sidePanel.open({ windowId: id });
  } catch (error) {
    console.error("Failed to open side panel:", error);
  }
}

export function DoneStep({ launchError }: { launchError: string }) {
  return (
    <StepContent>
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
            Open the side panel with <Shortcut keys={["Ctrl", "I"]} /> or{" "}
            <Shortcut keys={["⌘", "I"]} />.
          </li>
          <li>You can change models anytime in settings.</li>
        </ul>
        {launchError && (
          <div className="mt-5 grid gap-2">
            <p role="alert" className="text-sm text-red">
              {launchError}
            </p>
            <a href={computerSettingsUrl} className="text-sm text-[#00ff00] underline">
              Computer Settings
            </a>
          </div>
        )}
        <div className="mt-8 flex flex-wrap gap-3">
          <button type="button" className={pillSecondary} onClick={() => window.close()}>
            Close
          </button>
          <button type="button" className={pillPrimary} onClick={openWaffy}>
            Open Waffy
          </button>
        </div>
      </div>
    </StepContent>
  );
}
