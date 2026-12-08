import type { ReactNode } from "react";
import { Monitor } from "lucide-react";
import { computerSettingsUrl } from "@/lib/computer/protocol";
import { secondaryButton } from "@/settings/styles";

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
        <div className="flex min-w-0 items-start gap-3">
          <Monitor size={20} className="mt-0.5 shrink-0 text-[#00ff00]" aria-hidden />
          <div className="flex min-w-0 flex-wrap items-baseline gap-x-3">
            <h1 className="text-base font-bold wrap-anywhere tracking-tight">{title}</h1>
            {status && (
              <span className="text-sm wrap-anywhere text-white/55" role="status">
                {status}
              </span>
            )}
          </div>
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
