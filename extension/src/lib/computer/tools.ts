import { tool } from "ai";
import { z } from "zod";
import { connectComputer, type ComputerConnection } from "./connection";
import { createComputerCommandLog, type ComputerCommandLog } from "./command-log";
import { startFileDownload } from "./file-download";
import { openComputerTab } from "./tabs";
import {
  computerConsolePage,
  computerDisplayPage,
  maxExportPathLength,
  powerActions,
  previewPath,
  type ComputerCommand,
  type ComputerCommandTarget,
  type ComputerJob,
  type GuestRequest,
  type ReadJob,
  type RunCommand,
} from "./protocol";
import { errorMessage, toolError } from "@/lib/errors";
import type { BrowserToolResult, ToolHandlers } from "@/lib/llm/tools/handlers/common";

const jobId = z.uuid().describe("Job UUID returned by runCommand.");
const guestPage = z.object({
  port: z.number().int().min(1).max(65_535),
  path: z.string().max(4_096).describe("HTTP path including any query, e.g. / or /docs?page=2."),
});

export const COMPUTER_TOOLS = {
  status: tool({
    description: "Check guest power, hardware, network and startup errors.",
    inputSchema: z.object({}),
  }),
  power: tool({
    description:
      "Change guest power. Reboot to apply saved hardware or network changes.",
    inputSchema: z.object({ action: z.enum(powerActions) }),
  }),
  runCommand: tool({
    description:
      "Run a fresh shell job in the guest home. Waits up to 5 seconds for output and exit status. If still running, use the returned ID with readJob.",
    inputSchema: z.object({
      command: z.string().min(1).max(60_000).describe("Guest /bin/sh script."),
      background: z
        .boolean()
        .optional()
        .describe("Return the job ID immediately. Use for independent work running in background."),
      keepStdinOpen: z
        .boolean()
        .optional()
        .describe("Return immediately and keep stdin open for interactive input via writeJob."),
    }),
  }),
  readJob: tool({
    description:
      "Read output, phase and exit code. For builds and installs, pass only the job ID. Waits increase automatically and end early on exit.",
    inputSchema: z.object({
      id: jobId,
      offset: z
        .number()
        .int()
        .nonnegative()
        .optional()
        .describe(
          "Omit to resume this turn. For earlier output, start at 0 and continue at output.nextOffset."
        ),
      waitMs: z
        .number()
        .int()
        .min(0)
        .max(5_000)
        .optional()
        .describe(
          "Interactive reads return immediately unless you request a wait of 1–5000 ms. Use 0 to read any job now. This only limits the wait for output."
        ),
    }),
  }),
  writeJob: tool({
    description:
      "Write to a running job started with keepStdinOpen. Include a newline to submit a line.",
    inputSchema: z.object({
      id: jobId,
      data: z.string().max(16_384).optional(),
      eof: z.boolean().optional().describe("Send Ctrl+D after writing any supplied data."),
    }),
  }),
  signalJob: tool({
    description: "Cancel a queued job or signal a running job. Verify exit with readJob.",
    inputSchema: z.object({ id: jobId, signal: z.enum(["SIGINT", "SIGTERM", "SIGKILL"]) }),
  }),
  readConsole: tool({
    description: "Read shared terminal output. Pass nextOffset as offset to resume.",
    inputSchema: z.object({
      offset: z.number().int().nonnegative().optional(),
      waitMs: z
        .number()
        .int()
        .min(0)
        .max(5_000)
        .optional()
        .describe("Maximum wait in milliseconds for new output while in control."),
    }),
  }),
  controlConsole: tool({
    description:
      "Take or release the shared terminal. Taking control boots the guest if needed, pauses user input and returns recent output.",
    inputSchema: z.object({ action: z.enum(["take", "release"]) }),
  }),
  writeConsole: tool({
    description:
      "Type in the shared terminal after taking control. Include a newline to submit.",
    inputSchema: z.object({ text: z.string().min(1).max(16_384) }),
  }),
  openConsole: tool({
    description: "Show the shared terminal in a tab.",
    inputSchema: z.object({}),
  }),
  openDisplay: tool({
    description: "Show the guest desktop in a tab.",
    inputSchema: z.object({}),
  }),
  openPreview: tool({
    description: "Open the guest web page at the specified port and path in a Preview tab.",
    inputSchema: guestPage,
  }),
  fetchLocal: tool({
    description:
      "Check a guest HTTP server without opening a tab. Returns status, previewUrl and available text.",
    inputSchema: guestPage,
  }),
  shareFiles: tool({
    description: "Download requested guest files in Chrome. Check each file for errors.",
    inputSchema: z.object({
      paths: z
        .array(z.string().startsWith("/").max(maxExportPathLength))
        .min(1)
        .max(32)
        .describe("Absolute file paths inside the guest."),
    }),
  }),
};

export interface ComputerCommandTracker {
  target: ComputerCommandTarget;
  onCommand(command: ComputerCommandLog): void;
}

export function createComputerToolSession(signal: AbortSignal, tracker?: ComputerCommandTracker) {
  const offsets = new Map<string, number>();
  let connection: Promise<ComputerConnection> | undefined;
  let closed = false;
  function close() {
    if (closed) return;
    closed = true;
    signal.removeEventListener("abort", close);
    void connection?.then((vm) => vm.close()).catch(() => { });
  }
  signal.addEventListener("abort", close, { once: true });

  async function request<Command extends ComputerCommand>(command: Command) {
    signal.throwIfAborted();
    connection ??= connectComputer(
      () => { },
      () => {
        connection = undefined;
      }
    ).catch((error) => {
      connection = undefined;
      throw error;
    });
    const vm = await connection;
    if (closed) throw new Error("The computer turn has ended.");
    return vm.request(command, signal);
  }

  async function execute(run: () => Promise<unknown>): Promise<BrowserToolResult> {
    try {
      const value = await run();
      return {
        status: "success",
        message: typeof value === "string" ? value : JSON.stringify(value ?? { ok: true }),
      };
    } catch (error) {
      signal.throwIfAborted();
      return { status: "error", message: toolError(error) };
    }
  }

  function vmTool<Type extends ComputerCommand["type"]>(type: Type) {
    type Args = Omit<Extract<ComputerCommand, { type: Type }>, "type">;
    return (input: Args) => execute(() => request({ ...input, type } as ComputerCommand));
  }

  function jobStatus({ id, phase, exitCode, signal, error }: ComputerJob) {
    return { id, phase, exitCode, signal, error };
  }

  async function readJob({ id, offset, waitMs }: ReadJob) {
    const cursor = offsets.get(id);
    // Reading earlier output should neither wait for the job nor rewind automatic reads.
    const replay = offset !== undefined && cursor !== undefined && offset < cursor;
    const { job, output } = await request({
      type: "computer-read",
      id,
      offset,
      cursor,
      waitMs: replay ? 0 : waitMs,
    });
    offsets.set(id, Math.max(offsets.get(id) ?? 0, output.nextOffset));
    return { ...jobStatus(job), output };
  }

  function runCommand({ background, ...input }: RunCommand & { background?: boolean }) {
    return execute(async () => {
      const job = await request({ ...input, type: "computer-run", target: tracker?.target }).catch(
        (error) => {
          signal.throwIfAborted();
          tracker?.onCommand(
            createComputerCommandLog(input.command, {
              id: crypto.randomUUID(),
              command: input.command,
              phase: "failed",
              startedAt: Date.now(),
              error: errorMessage(error),
            })
          );
          throw error;
        }
      );
      tracker?.onCommand(createComputerCommandLog(input.command, job));
      if (background || input.keepStdinOpen) return jobStatus(job);

      // Keep the command visible while waiting locally, without a model turn just to read it.
      try {
        return await readJob({ id: job.id });
      } catch (error) {
        signal.throwIfAborted();
        // The launch succeeded. Preserve the ID so the agent can recover without rerunning it.
        return { id: job.id, readError: errorMessage(error) };
      }
    });
  }

  function openView(page: string) {
    return execute(async () => {
      signal.throwIfAborted();
      if (closed) throw new Error("The computer turn has ended.");
      const url = await openComputerTab(page, signal);
      return { url };
    });
  }

  async function shareFiles({ paths }: { paths: string[] }): Promise<BrowserToolResult> {
    const downloads: { id: number; filename: string }[] = [];
    const errors: { path: string; error: string }[] = [];
    for (const path of new Set(paths)) {
      try {
        const file = await request({ type: "computer-export-file", path });
        downloads.push(await startFileDownload(file, signal));
      } catch (error) {
        signal.throwIfAborted();
        errors.push({ path, error: errorMessage(error) });
      }
    }
    return {
      status: downloads.length ? "success" : "error",
      message: JSON.stringify({ downloads, ...(errors.length > 0 && { errors }) }),
    };
  }

  return {
    handlers: {
      status: vmTool("computer-status"),
      power: vmTool("power"),
      runCommand,
      readJob: (input: ReadJob) => execute(() => readJob(input)),
      writeJob: vmTool("computer-input"),
      signalJob: vmTool("computer-signal"),
      readConsole: vmTool("computer-console-read"),
      controlConsole: vmTool("computer-console-control"),
      writeConsole: vmTool("computer-console-input"),
      openConsole: () => openView(computerConsolePage),
      openDisplay: () => openView(computerDisplayPage),
      openPreview: ({ port, path }: GuestRequest) => openView(previewPath(port, path)),
      fetchLocal: vmTool("computer-fetch"),
      shareFiles,
    } satisfies Record<keyof typeof COMPUTER_TOOLS, ToolHandlers[string]>,
    close,
  };
}
