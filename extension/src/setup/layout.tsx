import type { ReactNode } from "react";

export const pillPrimary =
  "inline-flex items-center justify-center rounded-full border border-[#00ff00] bg-[#00ff00] px-6 py-2.5 text-sm font-bold text-black transition-colors duration-300 hover:border-white hover:bg-white disabled:cursor-not-allowed disabled:border-white/15 disabled:bg-white/10 disabled:text-white/35";

export const pillSecondary =
  "inline-flex items-center justify-center rounded-full border border-white/15 bg-white/6 px-5 py-2.5 text-sm font-bold text-white backdrop-blur-[18px] transition-colors duration-300 hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-40";

export interface StepNavigation {
  steps: readonly string[];
  index: number;
  onBack: () => void;
  onNext: () => void;
}

export function StepContent({ children }: { children: ReactNode }) {
  return (
    <div className="setup-inset flex min-h-0 flex-1 flex-col overflow-y-auto px-5 py-8 sm:px-8 lg:py-12">
      <div className="flex min-h-full flex-1 flex-col">{children}</div>
    </div>
  );
}

export function StepProgress({ steps, index }: { steps: readonly string[]; index: number }) {
  return (
    <>
      <div className="mb-8 flex gap-1.5" aria-hidden="true">
        {steps.map((label, position) => (
          <span
            key={label}
            className={`h-1 flex-1 rounded-full ${position <= index ? "bg-[#00ff00]" : "bg-white/10"}`}
          />
        ))}
      </div>
      <p className="sr-only">
        Step {index + 1} of {steps.length}: {steps[index]}
      </p>
    </>
  );
}

interface SetupStepProps {
  navigation: StepNavigation;
  title: string;
  body: string;
  canContinue: boolean;
  saving?: boolean;
  error?: string;
  children?: ReactNode;
}

export function SetupStep({
  navigation,
  title,
  body,
  canContinue,
  saving,
  error,
  children,
}: SetupStepProps) {
  const { steps, index, onBack, onNext } = navigation;
  const last = index === steps.length - 1;
  return (
    <>
      <StepContent>
        <StepProgress steps={steps} index={index} />
        <div>
          <p className="mt-3 font-mono text-[11px] font-medium uppercase tracking-[0.28em] text-[#00ff00] lg:mt-0">
            0{index + 1} · {steps[index]}
          </p>
          <h2 className="mt-3 text-[clamp(2rem,4vw,3.25rem)] font-bold leading-[0.95] tracking-[-0.05em]">
            {title}
          </h2>
          <p className="mt-4 text-base leading-relaxed text-white/50">{body}</p>
          {children}
        </div>
      </StepContent>
      <footer className="setup-inset flex shrink-0 items-center justify-between gap-3 border-t border-white/10 bg-[#070807] px-5 py-4 sm:px-8">
        <button type="button" className={pillSecondary} disabled={saving} onClick={onBack}>
          Back
        </button>
        <div className="flex flex-col items-end gap-2">
          {error && (
            <p role="alert" className="text-xs text-[#ff5c5c]">
              {error}
            </p>
          )}
          <button
            type="button"
            className={pillPrimary}
            disabled={!canContinue || saving}
            onClick={onNext}
          >
            {saving ? "Saving…" : last ? "Finish setup" : "Continue"}
          </button>
        </div>
      </footer>
    </>
  );
}
