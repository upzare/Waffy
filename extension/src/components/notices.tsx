import { createContext, useCallback, useContext, useState, type ReactNode } from "react";
import { CircleAlert, TriangleAlert, X } from "lucide-react";
import { errorMessage } from "@/lib/errors";
import { cn, equalJson } from "@/lib/utils";

export interface NoticeAction {
  label: string;
  href: string;
  newTab?: boolean;
}

export interface Notice {
  id: string;
  kind: "error" | "warning";
  message: string;
  action?: NoticeAction;
  dismiss?: () => void;
}

export type ReportErrors = (
  source: string,
  errors?: readonly unknown[],
  options?: { append?: boolean }
) => void;
type ReportedNotice = Notice & { source: string };

const ErrorReporting = createContext<{
  errors: ReportedNotice[];
  reportErrors: ReportErrors;
} | null>(null);

export function ErrorReportingProvider({ children }: { children: ReactNode }) {
  const [reports, setReports] = useState(() => new Map<string, string[]>());
  const reportErrors = useCallback<ReportErrors>((source, errors = [], { append = false } = {}) => {
    const incoming = errors.map((error) => errorMessage(error));
    setReports((current) => {
      const previous = current.get(source) ?? [];
      const messages = [...new Set(append ? [...previous, ...incoming] : incoming)];
      if (equalJson(previous, messages)) return current;
      const next = new Map(current);
      if (messages.length) next.set(source, messages);
      else next.delete(source);
      return next;
    });
  }, []);

  const errors = [...reports].flatMap(([source, messages]) =>
    messages.map<ReportedNotice>((message) => ({
      id: JSON.stringify([source, message]),
      source,
      kind: "error",
      message,
      dismiss: () => {
        setReports((current) => {
          const messages = current.get(source);
          if (!messages?.includes(message)) return current;
          const next = new Map(current);
          if (messages.length === 1) next.delete(source);
          else
            next.set(
              source,
              messages.filter((item) => item !== message)
            );
          return next;
        });
      },
    }))
  );

  return (
    <ErrorReporting.Provider value={{ errors, reportErrors }}>{children}</ErrorReporting.Provider>
  );
}

export function useErrorReporting() {
  const reporting = useContext(ErrorReporting);
  if (!reporting) throw new Error("ErrorReportingProvider is missing.");
  return reporting;
}

export function NoticeList({
  notices,
  label = "Errors and warnings",
  className,
}: {
  notices: readonly Notice[];
  label?: string;
  className?: string;
}) {
  if (!notices.length) return null;

  return (
    <div
      aria-label={label}
      role="region"
      className={cn("grid min-w-0 content-start gap-2", className)}
    >
      {notices.map(({ id, kind, message, action, dismiss }) => {
        const Icon = kind === "error" ? CircleAlert : TriangleAlert;
        return (
          <div
            key={id}
            role={kind === "error" ? "alert" : "status"}
            className={cn(
              "flex min-w-0 flex-wrap items-start gap-2 rounded-xl border px-3 py-2.5 text-sm",
              kind === "error"
                ? "border-red-border bg-red-dim text-red"
                : "border-amber-400/25 bg-amber-400/8 text-amber-300"
            )}
          >
            <Icon size={16} className="mt-0.5 shrink-0" aria-hidden />
            <p className={cn("min-w-0 wrap-anywhere", action ? "flex-[1_1_10rem]" : "flex-1")}>
              {message}
            </p>
            {action && (
              <a
                className="ml-auto shrink-0 rounded-full border border-white/15 bg-white/6 px-2.5 py-1 text-xs font-semibold text-white transition-colors hover:bg-white/10 focus-visible:outline-2"
                href={action.href}
                target={action.newTab ? "_blank" : undefined}
                rel={action.newTab ? "noreferrer" : undefined}
              >
                {action.label}
              </a>
            )}
            {dismiss && (
              <button
                type="button"
                className="ml-auto shrink-0 rounded-md p-0.5 hover:bg-white/10 focus-visible:outline-2"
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
