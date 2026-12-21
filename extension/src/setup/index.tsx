import React, { useEffect, useState } from "react";
import ReactDOM from "react-dom/client";
import toast, { Toaster } from "react-hot-toast";
import "@fontsource/space-grotesk/latin-400.css";
import "@fontsource/space-grotesk/latin-500.css";
import "@fontsource/space-grotesk/latin-700.css";
import "@fontsource/jetbrains-mono/latin-500.css";
import "@/stylesheets/globals.css";
import "./setup.css";
import { updateAppSettings } from "@/lib/client";
import { errorMessage } from "@/lib/errors";
import { DEFAULT_FEATURES } from "@/lib/features";
import { initAnalytics } from "@/lib/posthog";
import { useAccount } from "@/lib/use-account";
import { ComputerStep, startComputer, useComputerSetup } from "./computer-step";
import FeatureStory from "./feature-story";
import type { StepNavigation } from "./layout";
import { ConnectStep, ModelStep, ProviderStep } from "./model-steps";
import { DoneStep, FinishStep, WelcomeStep } from "./steps";
import { applyModelSetup, useModelSetup } from "./use-model-setup";

const MANUAL_STEPS = ["Welcome", "Provider", "Connect", "Model", "Computer", "Finish"] as const;
const WAFFY_STEPS = ["Welcome", "Computer", "Finish"] as const;

function Onboarding() {
  const [index, setIndex] = useState(0);
  const [analytics, setAnalytics] = useState(true);
  const [flags, setFlags] = useState(DEFAULT_FEATURES);
  const [status, setStatus] = useState<"editing" | "saving" | "done">("editing");
  const [error, setError] = useState("");
  const profile = useAccount();
  const model = useModelSetup();
  const computer = useComputerSetup();

  const usingWaffy = model.provider === "waffy";
  const steps = usingWaffy ? WAFFY_STEPS : MANUAL_STEPS;
  const step = steps[index];
  const modelReady = model.ready && (!usingWaffy || !!profile);
  const needsSignIn = usingWaffy && profile === null && step !== "Welcome" && status !== "done";

  useEffect(() => {
    void initAnalytics();
  }, []);

  useEffect(() => {
    if (!needsSignIn) return;
    const id = toast.error("Go back to Welcome to sign in again.", { duration: Infinity });
    return () => toast.remove(id);
  }, [needsSignIn]);

  async function finish() {
    if (!modelReady || !computer.ready || status !== "editing") return;
    setStatus("saving");
    setError("");

    try {
      const change = computer.validate();
      await updateAppSettings((current) => {
        const { settings, apiKeys } = applyModelSetup(current, model);
        return { settings: { ...settings, ...flags, analytics }, apiKeys };
      }, change);
    } catch (error) {
      setError(errorMessage(error, "Could not save setup."));
      setStatus("editing");
      return;
    }

    // Settings are already saved. A startup failure belongs on the completion screen.
    try {
      await startComputer();
    } catch (error) {
      setError(errorMessage(error, "The computer could not start."));
    }
    setStatus("done");
  }

  if (status === "done") return <DoneStep launchError={error} />;

  function goBack() {
    setError("");
    setIndex(index - 1);
  }

  function goNext() {
    if (step === "Finish") return void finish();
    if (step === "Provider" && model.provider === "browser-ai") void model.browserAI.prepare();
    setIndex(index + 1);
  }

  const navigation: StepNavigation = { steps, index, onBack: goBack, onNext: goNext };

  switch (step) {
    case "Welcome":
      return (
        <WelcomeStep
          steps={steps}
          name={profile?.user.name}
          analytics={analytics}
          onAnalytics={setAnalytics}
          onSignIn={() => {
            model.chooseProvider("waffy");
            goNext();
          }}
          onManual={() => {
            if (usingWaffy) model.chooseProvider(null);
            goNext();
          }}
        />
      );
    case "Provider":
      return <ProviderStep navigation={navigation} setup={model} />;
    case "Connect":
      return <ConnectStep navigation={navigation} setup={model} />;
    case "Model":
      return <ModelStep navigation={navigation} setup={model} />;
    case "Computer":
      return <ComputerStep navigation={navigation} setup={computer} modelReady={modelReady} />;
    case "Finish":
      if (!model.provider) return null;
      return (
        <FinishStep
          navigation={navigation}
          provider={model.provider}
          model={model.modelId}
          flags={flags}
          onFlag={(key, value) => setFlags((current) => ({ ...current, [key]: value }))}
          canContinue={modelReady && computer.ready}
          saving={status === "saving"}
          error={error}
        />
      );
  }
}

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <div className="setup-root relative">
      <Toaster position="top-center" />
      <div className="setup-layout relative grid min-h-dvh w-full">
        <aside className="hidden h-dvh min-h-0 overflow-y-auto border-white/10 bg-[#070807] lg:block lg:border-r">
          <FeatureStory />
        </aside>

        <section className="flex h-dvh min-h-0 flex-col bg-black">
          <Onboarding />
        </section>
      </div>
    </div>
  </React.StrictMode>
);
