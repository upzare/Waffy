import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { liveQuery } from "dexie";
import { CircleCheck, CirclePause, CircleX, Loader2 } from "lucide-react";
import {
  isComputerCommandActive,
  shouldFollowComputerCommand,
  type ComputerCommandLog,
} from "@/lib/computer/command-log";
import { useComputerConnection } from "@/lib/computer/hooks";
import type { ResizeComputerTerminal } from "@/lib/computer/protocol";
import { db } from "@/lib/db";
import { errorMessage } from "@/lib/errors";
import type { Message } from "@/types";
import { OutputTerminal } from "./output-terminal";
import "@/stylesheets/globals.css";

const params = new URLSearchParams(location.search);
const conversationId = params.get("conversation");
const messageId = params.get("message");

const phaseLabels = {
  queued: "Queued",
  running: "Running",
  exited: "Completed",
  interrupted: "Interrupted",
  failed: "Failed",
};

function CommandStatus({ log }: { log: ComputerCommandLog }) {
  const { job, captureError } = log;
  const active = isComputerCommandActive(log);
  const failed = Boolean(captureError || job.exitCode) || job.phase === "failed";
  const interrupted = job.phase === "interrupted";
  const Icon = failed ? CircleX : active ? Loader2 : interrupted ? CirclePause : CircleCheck;
  const label = captureError
    ? "Output unavailable"
    : job.exitCode
      ? `Exit code ${job.exitCode}`
      : phaseLabels[job.phase];

  return (
    <span
      role="status"
      title={label}
      className={`mt-1 shrink-0 ${
        failed ? "text-red" : active || interrupted ? "text-text-secondary" : "text-green"
      }`}
    >
      <Icon size={16} className={active ? "motion-safe:animate-spin" : undefined} aria-hidden />
      <span className="sr-only">{label}</span>
    </span>
  );
}

function TerminalLog({
  log,
  onResize,
}: {
  log: ComputerCommandLog;
  onResize?: ResizeComputerTerminal;
}) {
  const { job, cwd, pty, stdout, stderr, captureError } = log;
  const liveTerminal = pty && isComputerCommandActive(log);
  const error = captureError || job.error;

  return (
    <li className="min-w-0">
      <div className="flex min-w-0 items-start gap-2 rounded-md bg-surface-2 px-3 py-2">
        <CommandStatus log={log} />
        <pre className="min-w-0 flex-1 font-mono text-sm leading-6 wrap-anywhere whitespace-pre-wrap">
          <span className="text-text-secondary">{cwd ?? "~"} </span>
          <span aria-hidden className="text-green">
            ${" "}
          </span>
          <code>{job.command}</code>
        </pre>
      </div>
      <div className="mt-1 space-y-1 pr-3 pl-9">
        {(stdout.truncated || stderr.truncated) && (
          <p className="font-mono text-xs text-text-secondary">Earlier output was truncated.</p>
        )}
        {(stdout.text || liveTerminal) && (
          <OutputTerminal
            output={stdout}
            pty={pty}
            onResize={liveTerminal && onResize ? (size) => onResize(job.id, size) : undefined}
          />
        )}
        {stderr.text && <OutputTerminal output={stderr} stderr />}
        {error && (
          <p role="alert" className="font-mono text-sm wrap-anywhere text-red">
            {error}
          </p>
        )}
      </div>
    </li>
  );
}

function ComputerCommands() {
  const [message, setMessage] = useState<Message | null>();
  const [loadError, setLoadError] = useState("");

  useEffect(() => {
    if (!conversationId || !messageId) return;
    const subscription = liveQuery(async () => {
      const conversation = await db.conversations.get(conversationId);
      return conversation?.messages.find(({ id }) => id === messageId) ?? null;
    }).subscribe({
      next: setMessage,
      error: (error) => setLoadError(errorMessage(error)),
    });
    return () => subscription.unsubscribe();
  }, []);

  const commands = message?.content.computer ?? [];
  const { connection, error: connectionError } = useComputerConnection({
    enabled: commands.some(shouldFollowComputerCommand),
  });
  const resize: ResizeComputerTerminal | undefined = connection
    ? (jobId, size) => connection.input({ type: "job-size", jobId, ...size })
    : undefined;
  const emptyMessage =
    !conversationId || !messageId
      ? "Use View Commands from a Waffy chat reply."
      : loadError ||
        (message === undefined
          ? "Loading commands…"
          : message
            ? "No commands were recorded for this reply."
            : "These commands are no longer available.");

  return (
    <main
      className="min-h-dvh bg-[#080908] px-3 py-3 text-text-primary sm:px-5"
      aria-label="Commands"
    >
      {connectionError && (
        <p role="alert" className="mb-3 font-mono text-sm wrap-anywhere text-red">
          {connectionError}
        </p>
      )}
      {commands.length ? (
        <ol className="space-y-3">
          {commands.map((log) => (
            <TerminalLog key={log.job.id} log={log} onResize={resize} />
          ))}
        </ol>
      ) : (
        <p
          role={loadError ? "alert" : "status"}
          className="font-mono text-sm wrap-anywhere text-text-secondary"
        >
          {emptyMessage}
        </p>
      )}
    </main>
  );
}

createRoot(document.getElementById("root")!).render(<ComputerCommands />);
