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
  type ComputerCommand,
  type ComputerCommandTarget,
  type RunCommand,
} from "./protocol";
import { errorMessage, toolError } from "@/lib/errors";
import type { BrowserToolResult, ToolHandlers } from "@/lib/llm/tools/handlers/common";

const jobId = z.uuid().describe("Job ID from runCommand or listJobs.");

export const COMPUTER_TOOLS = {
  status: tool({
    description: "Get the guest's power state, hardware, network, and startup errors.",
    inputSchema: z.object({}),
  }),
  power: tool({
    description:
      "Start, stop, or reboot the guest. Reboot to apply saved hardware or network settings.",
    inputSchema: z.object({ action: z.enum(powerActions) }),
  }),
  runCommand: tool({
    description:
      "Queue a command in a fresh shell as the guest user. Returns a job ID immediately and starts the guest if needed. Check the result with readJob.",
    inputSchema: z.object({
      command: z.string().min(1).max(60_000).describe("Command or script for /bin/sh -c."),
      cwd: z
        .string()
        .min(1)
        .max(4_096)
        .optional()
        .describe("Absolute working directory. Defaults to the guest user's home directory."),
      pty: z
        .boolean()
        .optional()
        .describe("Use a terminal for interactive programs and combine stdout and stderr."),
      keepStdinOpen: z
        .boolean()
        .optional()
        .describe("Keep the job's input pipe open for writeJob."),
    }),
  }),
  listJobs: tool({
    description: "List active and recent jobs with their IDs and statuses.",
    inputSchema: z.object({}),
  }),
  readJob: tool({
    description:
      "Read a job's output, status, and exit code. Pass each stream's nextOffset as stdoutOffset or stderrOffset. Set waitMs to wait for output or a status change.",
    inputSchema: z.object({
      id: jobId,
      stdoutOffset: z.number().int().nonnegative().optional(),
      stderrOffset: z.number().int().nonnegative().optional(),
      waitMs: z.number().int().min(0).max(5_000).optional(),
    }),
  }),
  writeJob: tool({
    description:
      "Send input to a job's terminal or open input pipe. Include a newline to submit a line. Set eof to close the pipe or send Ctrl+D to the terminal.",
    inputSchema: z.object({
      id: jobId,
      data: z.string().max(16_384).optional(),
      eof: z.boolean().optional(),
    }),
  }),
  signalJob: tool({
    description:
      "Cancel a queued job or send a signal to a running job. Check whether it exited with readJob.",
    inputSchema: z.object({ id: jobId, signal: z.enum(["SIGINT", "SIGTERM", "SIGKILL"]) }),
  }),
  readConsole: tool({
    description:
      "Read recent output from the shared console. Pass the returned nextOffset as offset to read new output.",
    inputSchema: z.object({
      offset: z.number().int().nonnegative().optional(),
      waitMs: z
        .number()
        .int()
        .min(0)
        .max(5_000)
        .optional()
        .describe("Wait for new output if you control the console."),
    }),
  }),
  controlConsole: tool({
    description:
      "Take control of the shared console or release it to the user. Taking control starts the guest if needed, pauses user input, and returns recent output.",
    inputSchema: z.object({ action: z.enum(["take", "release"]) }),
  }),
  writeConsole: tool({
    description:
      "Send text or keystrokes to the shared console after taking control. Include a newline to submit a command.",
    inputSchema: z.object({ text: z.string().min(1).max(16_384) }),
  }),
  openConsole: tool({
    description: "Open the shared console in a browser tab.",
    inputSchema: z.object({}),
  }),
  openDisplay: tool({
    description: "Open the guest's display in a browser tab.",
    inputSchema: z.object({}),
  }),
  fetchLocal: tool({
    description:
      "Fetch a path from an HTTP server inside the guest. Returns the HTTP status, preview link, and a short text response when available.",
    inputSchema: z.object({
      port: z.number().int().min(1).max(65_535),
      path: z.string().max(4_096).describe("Path such as / or /health."),
    }),
  }),
  shareFiles: tool({
    description:
      "Start normal Chrome downloads for requested guest files. Returns the downloads started and any errors.",
    inputSchema: z.object({
      paths: z
        .array(z.string().startsWith("/").max(maxExportPathLength))
        .min(1)
        .max(32)
        .describe("Absolute paths to files in the guest."),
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
            createComputerCommandLog(input, {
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
      tracker?.onCommand(createComputerCommandLog(input, job));
      return job;
    });
  }

  function openView(page: typeof computerConsolePage | typeof computerDisplayPage) {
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
      fetchLocal: vmTool("computer-fetch"),
      shareFiles,
    } satisfies Record<keyof typeof COMPUTER_TOOLS, ToolHandlers[string]>,
    close,
  };
}
