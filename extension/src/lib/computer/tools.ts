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
  type GuestRequest,
  type RunCommand,
} from "./protocol";
import { errorMessage, toolError } from "@/lib/errors";
import type { BrowserToolResult, ToolHandlers } from "@/lib/llm/tools/handlers/common";

const jobId = z.uuid().describe("Job ID from runCommand or listJobs.");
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
      "Start a fresh shell job in the guest home, booting if needed. Returns a job ID for readJob.",
    inputSchema: z.object({
      command: z.string().min(1).max(60_000).describe("Guest /bin/sh script."),
      keepStdinOpen: z
        .boolean()
        .optional()
        .describe("Enable writeJob for interactive input."),
    }),
  }),
  listJobs: tool({
    description: "Find IDs and states of recent or active jobs.",
    inputSchema: z.object({}),
  }),
  readJob: tool({
    description: "Read output, status and exit code. Resume at output.nextOffset.",
    inputSchema: z.object({
      id: jobId,
      offset: z.number().int().nonnegative().optional(),
      waitMs: z
        .number()
        .int()
        .min(0)
        .max(5_000)
        .optional()
        .describe(
          "Wait up to this many milliseconds for changes, e.g. 1000 for quick jobs or 5000 for builds. Does not stop the job."
        ),
    }),
  }),
  writeJob: tool({
    description:
      "Write to a job with open stdin. Newline submits a line. eof sends Ctrl+D.",
    inputSchema: z.object({
      id: jobId,
      data: z.string().max(16_384).optional(),
      eof: z.boolean().optional(),
    }),
  }),
  signalJob: tool({
    description:
      "Cancel a queued job or signal a running job. Verify exit with readJob.",
    inputSchema: z.object({ id: jobId, signal: z.enum(["SIGINT", "SIGTERM", "SIGKILL"]) }),
  }),
  readConsole: tool({
    description:
      "Read shared console output. Resume at nextOffset.",
    inputSchema: z.object({
      offset: z.number().int().nonnegative().optional(),
      waitMs: z
        .number()
        .int()
        .min(0)
        .max(5_000)
        .optional()
        .describe("Wait for output while in control."),
    }),
  }),
  controlConsole: tool({
    description:
      "Take or release the shared shell. Taking control boots if needed, pauses user input and returns recent output.",
    inputSchema: z.object({ action: z.enum(["take", "release"]) }),
  }),
  writeConsole: tool({
    description:
      "Type in the shared shell after taking control. Include a newline to submit.",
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
    description: "Check a guest HTTP server. Returns status, previewUrl and available text.",
    inputSchema: guestPage,
  }),
  shareFiles: tool({
    description:
      "Download requested guest files in Chrome. Check per-file errors.",
    inputSchema: z.object({
      paths: z
        .array(z.string().startsWith("/").max(maxExportPathLength))
        .min(1)
        .max(32)
        .describe("Absolute guest file paths."),
    }),
  }),
};

export interface ComputerCommandTracker {
  target: ComputerCommandTarget;
  onCommand(command: ComputerCommandLog): void;
}

export function createComputerToolSession(signal: AbortSignal, tracker?: ComputerCommandTracker) {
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

  function runCommand(input: RunCommand) {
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
      return job;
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
      listJobs: vmTool("computer-jobs"),
      readJob: vmTool("computer-read"),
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
