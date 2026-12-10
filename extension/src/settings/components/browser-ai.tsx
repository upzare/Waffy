import React, { useState } from "react";
import {
  ensureBrowserAIModelReady,
  getBrowserAIModelLabel,
  loadBrowserAIInfo,
  type BrowserAIInfo,
  type BrowserAIStatus,
} from "@/lib/llm/browser-ai";
import { secondaryButton } from "../styles";
import { BROWSER_AI_PROVIDER } from "@/lib/llm/providers";
import { errorMessage } from "@/lib/errors";
import { useErrorReporting } from "@/components/notices";

interface BrowserAISectionProps {
  status?: BrowserAIStatus;
  setBrowserAI: (info: BrowserAIInfo) => void;
}

const STATUS_LABELS: Record<BrowserAIStatus, string> = {
  unsupported: "Unsupported",
  unavailable: "Unavailable",
  downloadable: "Ready to download",
  downloading: "Downloading",
  available: "Ready",
};

function getStatusBadgeClass(status?: BrowserAIStatus): string {
  const base =
    "w-fit shrink-0 self-start rounded-full border px-2 py-0.5 font-mono text-[10px] font-medium uppercase tracking-[0.16em]";
  if (status === "available") {
    return `${base} border-[#00ff00]/40 text-[#00ff00]`;
  }
  if (status === "unsupported" || status === "unavailable") {
    return `${base} border-[rgba(248,113,113,0.35)] bg-[rgba(248,113,113,0.08)] text-[#f87171]`;
  }
  return `${base} border-[rgba(245,166,35,0.35)] bg-[rgba(245,166,35,0.08)] text-[#f5a623]`;
}

const BrowserAISection: React.FC<BrowserAISectionProps> = ({ status, setBrowserAI }) => {
  const { reportErrors } = useErrorReporting();
  const [downloadProgress, setDownloadProgress] = useState(0);
  const [isDownloading, setIsDownloading] = useState(false);
  const handleDownload = async () => {
    setIsDownloading(true);
    reportErrors("browser-ai-download");
    reportErrors("browser-ai-status");
    setDownloadProgress(0);

    try {
      await ensureBrowserAIModelReady(setDownloadProgress);
    } catch (downloadError) {
      reportErrors("browser-ai-download", [
        errorMessage(downloadError, "Failed to download Browser AI."),
      ]);
    }
    await loadBrowserAIInfo()
      .then(setBrowserAI)
      .catch((error) =>
        reportErrors("browser-ai-status", [
          errorMessage(error, "Could not check Browser AI status."),
        ])
      )
      .finally(() => setIsDownloading(false));
  };

  const currentStatus = isDownloading ? "downloading" : status;
  const showProgress = currentStatus === "downloading";
  const progressPercent = Math.round(downloadProgress * 100);

  return (
    <div className="mb-6 flex flex-col gap-3 rounded-2xl border border-white/12 bg-white/6 px-4 py-4 backdrop-blur-[18px] sm:px-5">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between sm:gap-3">
        <div className="min-w-0">
          <h3 className="text-sm font-bold leading-tight tracking-[-0.02em]">
            {BROWSER_AI_PROVIDER.label}
          </h3>
          <p className="mt-0.5 text-xs leading-snug text-text-muted">
            {BROWSER_AI_PROVIDER.description}
          </p>
        </div>
        <span className={getStatusBadgeClass(currentStatus)}>
          {currentStatus ? STATUS_LABELS[currentStatus] : "Checking…"}
        </span>
      </div>

      <div className="flex flex-col gap-3">
        {status && status !== "unsupported" && status !== "unavailable" && (
          <p className="text-sm leading-snug text-text-secondary [&_strong]:font-semibold [&_strong]:text-text-primary">
            Detected model: <strong>{getBrowserAIModelLabel()}</strong>
          </p>
        )}

        {status === "unsupported" && (
          <p className="text-xs leading-snug text-text-muted">
            Your browser does not support the built-in Prompt API. Use a Chromium browser with
            on-device AI (Chrome with Gemini Nano, Edge with the Prompt API flag, or Brave when
            supported).
          </p>
        )}

        {status === "unavailable" && (
          <p className="text-xs leading-snug text-text-muted">
            Browser AI is supported but the on-device model is unavailable on this device. Check
            available storage and system requirements, then try again.
          </p>
        )}

        {status === "available" && (
          <p className="text-xs leading-snug text-text-muted">
            The local model is ready. Use it as much as you want, it's free.
          </p>
        )}

        {(status === "downloadable" || status === "downloading") && (
          <button
            type="button"
            className={`${secondaryButton} self-start disabled:cursor-not-allowed disabled:opacity-40`}
            onClick={handleDownload}
            disabled={isDownloading}
          >
            {isDownloading ? "Downloading…" : "Download model"}
          </button>
        )}

        {showProgress && (
          <div className="flex flex-col gap-1.5">
            <div
              role="progressbar"
              aria-valuenow={progressPercent}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-label="Model download progress"
              className="h-1.5 w-full overflow-hidden rounded-full bg-white/10"
            >
              <div
                className="h-full rounded-full bg-[#00ff00] transition-[width] duration-200"
                style={{ width: `${progressPercent}%` }}
              />
            </div>
            <p className="font-mono text-[11px] text-white/40">{progressPercent}% complete</p>
          </div>
        )}
      </div>
    </div>
  );
};

export default BrowserAISection;
