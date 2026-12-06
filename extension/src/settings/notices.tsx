import { createContext, useContext } from "react";
import { CircleAlert, TriangleAlert, X } from "lucide-react";
import { alertError, secondaryButton } from "./styles";

export interface SettingsNotice {
  id: string;
  kind: "error" | "warning";
  message: string;
  action?: { label: string; href: string; external?: boolean };
  dismiss?: () => void;
}

export const SettingsErrorReporter = createContext<(source: string, errors?: string[]) => void>(
  () => {}
);

export const useSettingsErrors = () => useContext(SettingsErrorReporter);

export function SettingsNotices({ notices }: { notices: SettingsNotice[] }) {
  if (!notices.length) return null;
  return (
    <div aria-label="Settings notices" role="region" className="mb-4 grid gap-2">
      {notices.map(({ id, kind, message, action, dismiss }) => {
        const Icon = kind === "error" ? CircleAlert : TriangleAlert;
        return (
          <div
            key={id}
            role={kind === "error" ? "alert" : "status"}
            className={`min-w-0 flex-wrap sm:flex-nowrap ${kind === "error" ? alertError : "flex items-center gap-2 rounded-2xl border border-amber-400/25 bg-amber-400/8 px-4 py-3 text-sm text-amber-300"}`}
          >
            <Icon size={16} className="shrink-0" aria-hidden />
            <p className="min-w-0 flex-1 wrap-anywhere">{message}</p>
            {action && (
              <a
                className={`${secondaryButton} ml-auto shrink-0 px-3 py-1.5 text-xs`}
                href={action.href}
                target={action.external ? "_blank" : undefined}
                rel={action.external ? "noreferrer" : undefined}
              >
                {action.label}
              </a>
            )}
            {dismiss && (
              <button
                type="button"
                className="ml-auto shrink-0 rounded-md p-1 hover:bg-white/10"
                aria-label={`Dismiss ${message}`}
                onClick={dismiss}
              >
                <X size={15} aria-hidden />
              </button>
            )}
          </div>
        );
      })}
    </div>
  );
}
