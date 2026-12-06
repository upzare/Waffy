import { tool } from "ai";
import { z } from "zod";
import { connectComputer, type ComputerConnection } from "./connection";
import { createComputerCommandLog, type ComputerCommandLog } from "./command-log";
import {
  computerConsolePage,
  computerDisplayPage,
  powerActions,
  type ComputerCommand,
  type ComputerCommandTarget,
  type RunCommand,
} from "./protocol";
import { errorMessage, toolError } from "@/lib/errors";
import { BASE_TOOLS } from "@/lib/llm/tools/base";
import { browserToolHandlers, type BrowserToolResult } from "@/lib/llm/tools/handlers/common";

const jobId = z.uuid().describe("The job ID returned by computerRun or computerJobs.");

export const COMPUTER_TOOLS = {
  computerStatus: tool({
    description: "Check the guest's power, network, hardware, or startup error when needed.",
    inputSchema: z.object({}),
  }),
  computerControl: tool({
    description:
      "Start, stop, or reboot the guest. Use reboot to apply saved hardware and network changes. computerRun starts the guest automatically.",
    inputSchema: z.object({ action: z.enum(powerActions) }),
  }),
  computerRun: tool({
    description:
      "Queue a shell command in the Linux guest as its default user. Returns a job ID immediately, even if the guest needs to boot. Run independent jobs while other jobs continue. Check progress with computerRead.",
    inputSchema: z.object({
      command: z
        .string()
        .min(1)
        .max(60_000)
        .describe("Shell script for /bin/sh -c. Use a separate command for each independent job."),
      cwd: z
        .string()
        .min(1)
        .max(4_096)
        .optional()
        .describe(
          "Absolute working directory in the guest. Defaults to the guest user's home directory."
        ),
      pty: z
        .boolean()
        .optional()
        .describe(
          "Use a terminal for interactive or full-screen programs such as htop. Output is combined. Defaults to separate stdout and stderr pipes."
        ),
      keepStdinOpen: z
        .boolean()
        .optional()
        .describe("Keep stdin open on a piped job if you need to send input later."),
    }),
  }),
  computerJobs: tool({
    description:
      "Recover job IDs and statuses for active and recent commands, including jobs started in earlier turns.",
    inputSchema: z.object({}),
  }),
  computerRead: tool({
    description:
      "Read a page of a job's stdout and stderr and get its status and exit code. Pass each nextOffset on the next read. When caught up, optionally wait for new output or a state change.",
    inputSchema: z.object({
      id: jobId,
      stdoutOffset: z.number().int().nonnegative().optional(),
      stderrOffset: z.number().int().nonnegative().optional(),
      waitMs: z.number().int().min(0).max(5_000).optional(),
    }),
  }),
  computerInput: tool({
    description:
      "Write input to an interactive terminal or to a piped job started with keepStdinOpen. Include a newline to submit a command. With eof, close a pipe or type Ctrl+D into a terminal.",
    inputSchema: z.object({
      id: jobId,
      data: z.string().max(16_384).optional(),
      eof: z.boolean().optional(),
    }),
  }),
  computerSignal: tool({
    description:
      "Cancel a queued job or send a signal to a running program. Check the job afterwards to verify it exited.",
    inputSchema: z.object({ id: jobId, signal: z.enum(["SIGINT", "SIGTERM", "SIGKILL"]) }),
  }),
  computerConsole: tool({
    description:
      "Read recent output from the system console to diagnose boot and guest errors. Use computerRead for a job's output.",
    inputSchema: z.object({}),
  }),
  computerOpenConsole: tool({
    description:
      "Open the guest's interactive console in a browser tab when the user asks to open the console or terminal.",
    inputSchema: z.object({}),
  }),
  computerOpenDisplay: tool({
    description:
      "Open the guest's virtual display in a browser tab when the user asks to open the display or desktop.",
    inputSchema: z.object({}),
  }),
  computerFetch: tool({
    description:
      "Check an HTTP server running inside the guest. Returns the status, a short response body, and a link to the guest preview.",
    inputSchema: z.object({
      port: z.number().int().min(1).max(65_535),
      path: z.string().max(4_096).describe("Path on the guest server, such as / or /health."),
    }),
  }),
  webSearch: BASE_TOOLS.webSearch,
  webFetch: BASE_TOOLS.webFetch,
};

export interface ComputerCommandTracker {
  target: ComputerCommandTarget;
  onCommand(command: ComputerCommandLog): void;
}

export function createComputerToolSession(signal: AbortSignal, tracker?: ComputerCommandTracker) {
  let connection: Promise<ComputerConnection> | undefined;
  let closed = false;
  async function request<Command extends ComputerCommand>(command: Command) {
    signal.throwIfAborted();
    connection ??= connectComputer(
      () => {},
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
      const url = chrome.runtime.getURL(page);
      await chrome.tabs.create({ url });
      return { url };
    });
  }

  return {
    handlers: {
      webSearch: browserToolHandlers.webSearch,
      webFetch: browserToolHandlers.webFetch,
      computerStatus: vmTool("computer-status"),
      computerControl: vmTool("power"),
      computerRun: runCommand,
      computerJobs: vmTool("computer-jobs"),
      computerRead: vmTool("computer-read"),
      computerInput: vmTool("computer-input"),
      computerSignal: vmTool("computer-signal"),
      computerConsole: vmTool("computer-console"),
      computerOpenConsole: () => openView(computerConsolePage),
      computerOpenDisplay: () => openView(computerDisplayPage),
      computerFetch: vmTool("computer-fetch"),
    },
    close() {
      closed = true;
      void connection?.then((vm) => vm.close()).catch(() => {});
    },
  };
}
