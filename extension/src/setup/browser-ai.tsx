import { useState } from "react";
import { errorMessage } from "@/lib/errors";
import {
  ensureBrowserAIModelReady,
  getBrowserAIModelLabel,
  getBrowserAIStatus,
  type BrowserAIStatus,
} from "@/lib/llm/browser-ai";
import { pillSecondary, SetupStep, type StepNavigation } from "./layout";

type Status = BrowserAIStatus | "checking";

const STATUS_LABELS: Record<Status, string> = {
  checking: "Checking",
  unsupported: "Unsupported",
  unavailable: "Unavailable",
  downloadable: "Ready to download",
  downloading: "Downloading",
  available: "Ready",
};

function readStatus(): Promise<BrowserAIStatus> {
  return getBrowserAIStatus().catch(() => "unsupported");
}

export function useBrowserAISetup() {
  const [status, setStatus] = useState<Status>();
  const [percent, setPercent] = useState(0);
  const [error, setError] = useState("");

  async function download() {
    setError("");
    setPercent(0);
    setStatus("downloading");
    let message = "";
    try {
      await ensureBrowserAIModelReady((progress) => setPercent(Math.round(progress * 100)));
    } catch (error) {
      message = errorMessage(error, "Failed to download Browser AI.");
    }
    setStatus(await readStatus());
    setError(message);
  }

  async function prepare() {
    // Keep a running download or a failed attempt when navigating back to Connect.
    if (status === "checking" || status === "downloading" || error) return;
    setStatus("checking");
    const availability = await readStatus();
    if (availability === "downloadable" || availability === "downloading") {
      await download();
    } else {
      setStatus(availability);
    }
  }

  return { status: status ?? "checking", percent, error, prepare, download };
}

export function BrowserAIConnect({
  navigation,
  browserAI,
}: {
  navigation: StepNavigation;
  browserAI: ReturnType<typeof useBrowserAISetup>;
}) {
  const { status, percent, error, download } = browserAI;

  const label = getBrowserAIModelLabel();
  const unavailable = status === "unsupported" || status === "unavailable";
  const downloading = status === "downloadable" || status === "downloading";
  let heading = "Checking whether this browser can run a built-in model.";
  if (unavailable) heading = "This device cannot run the built-in model right now.";
  if (status === "available") heading = `${label} is already on this device.`;
  if (downloading) heading = "You can move on. The model will be downloaded in the background.";

  return (
    <SetupStep
      navigation={navigation}
      title="Use the model in this browser."
      body={heading}
      canContinue={status === "available" || downloading}
    >
      <div className="mt-8 rounded-2xl border border-white/12 bg-white/6 px-5 py-5 backdrop-blur-[18px]">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-base font-bold">Browser AI</p>
            <p className="mt-1 text-sm text-white/45">
              {unavailable ? heading : `Detected model: ${label}`}
            </p>
          </div>
          <span className="rounded-full border border-[#00ff00]/40 px-2 py-0.5 font-mono text-[10px] uppercase tracking-[0.16em] text-[#00ff00]">
            {STATUS_LABELS[status]}
          </span>
        </div>

        {status === "unsupported" && (
          <p className="mt-4 text-sm leading-relaxed text-white/50">
            Browser AI requires the Prompt API. In Edge, enable <strong>Prompt API</strong> in{" "}
            <code>edge://flags</code> and restart Edge. You can also pick a different provider.
          </p>
        )}
        {status === "unavailable" && (
          <p className="mt-4 text-sm leading-relaxed text-white/50">
            Browser AI is supported, but the on-device model is unavailable. Check storage and
            system requirements, or pick another provider.
          </p>
        )}
        {status === "available" && (
          <p className="mt-4 text-sm leading-relaxed text-white/50">
            {label} is ready. Use it as much as you want. It is free and stays on this machine.
          </p>
        )}
        {error && (
          <>
            <p className="mt-4 text-sm text-red">{error}</p>
            <button type="button" className={`${pillSecondary} mt-5`} onClick={download}>
              Try again
            </button>
          </>
        )}

        {downloading && !error && (
          <div className="mt-4">
            <ModelDownloadProgress percent={percent} />
          </div>
        )}

        {unavailable && (
          <button type="button" className={`${pillSecondary} mt-5`} onClick={navigation.onBack}>
            Choose another provider
          </button>
        )}
      </div>
    </SetupStep>
  );
}

const ModelDownloadProgress = ({ percent }: { percent: number }) => {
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
