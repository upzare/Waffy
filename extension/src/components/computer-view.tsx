import type { ReactNode } from "react";
import { computerSettingsUrl, type ComputerState } from "@/lib/computer/protocol";
import { secondaryButton } from "@/settings/styles";

export function ComputerMessage({
  state,
  error,
  children,
}: {
  state?: ComputerState;
  error?: string;
  children: string;
}) {
  let message = children;
  if (!state) message = "Connecting…";
  else if (state.phase === "starting") message = "Starting…";
  else if (state.phase === "stopping") message = "Powering off…";

  return (
    <div
      role="status"
      className="flex min-h-0 flex-1 items-center justify-center p-6 text-center text-sm wrap-anywhere text-white/60"
    >
      {error || state?.error || message}
    </div>
  );
}

export function ComputerView({
  title,
  status,
  actions,
  children,
}: {
  title: string;
  status?: string;
  actions?: ReactNode;
  children: ReactNode;
}) {
  return (
    <main className="flex h-dvh flex-col overflow-hidden bg-black text-white">
      <header className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-white/10 bg-[#070807] px-4 py-2">
        <div className="flex min-w-0 flex-wrap items-baseline gap-x-3">
          <h1 className="text-base font-bold wrap-anywhere tracking-tight">{title}</h1>
          {status && (
            <span className="text-sm wrap-anywhere text-white/55" role="status">
              {status}
            </span>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          {actions}
          <a className={secondaryButton} href={computerSettingsUrl}>
            Computer Settings
          </a>
        </div>
      </header>
      {children}
    </main>
  );
}
