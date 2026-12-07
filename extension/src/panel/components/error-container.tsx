import { ChevronRight, X } from "lucide-react";
import type { Notice } from "@/components/notices";

const bannerClass =
  "flex items-center justify-between px-4 py-2 text-xs shadow-[0_10px_25px_0_#000000b0] backdrop-blur-sm";

export function ErrorContainer({
  hasSettingsNotice,
  errors,
}: {
  hasSettingsNotice: boolean;
  errors: readonly Notice[];
}) {
  if (errors.length) {
    return (
      <div className="z-10 max-h-[25dvh] shrink-0 overflow-y-auto">
        {errors.map(({ id, message, dismiss }) => (
          <div
            key={id}
            role="alert"
            className={`${bannerClass} bg-[rgba(255,50,50,0.15)] text-[#ffcccc]`}
          >
            <span className="min-w-0 flex-1 wrap-anywhere">{message}</span>
            {dismiss && (
              <button
                type="button"
                className="ml-2 flex shrink-0 cursor-pointer items-center justify-center border-none bg-transparent p-0 transition-colors duration-200 hover:text-white"
                onClick={dismiss}
                title="Dismiss"
              >
                <X size={16} aria-hidden />
              </button>
            )}
          </div>
        ))}
      </div>
    );
  }
  if (!hasSettingsNotice) return null;

  return (
    <div role="status" className="z-10 shrink-0">
      <a
        href="/settings.html"
        target="_blank"
        rel="noreferrer"
        className={`${bannerClass} gap-2 bg-amber-400/15 text-amber-300 transition-colors hover:bg-amber-400/20 focus-visible:outline-2 focus-visible:-outline-offset-2`}
      >
        Settings is not configured properly.
        <ChevronRight size={16} className="shrink-0" aria-hidden />
      </a>
    </div>
  );
}
