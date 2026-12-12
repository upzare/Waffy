import type { DisplayFrame, PtySize, TailscaleStatus, UsbDeviceKey } from "unkernel/web";
import type { ComputerSettings, SerialKey } from "./config";
import type { SharedFolderHandle } from "./shared-folder";

export const computerHost = "vm-host.html";
export const computerPort = "waffy-computer:";
export const computerSettingsUrl = "/settings.html#computer";
export const computerCommandsPage = "/commands.html";
export const computerConsolePage = "/console.html";
export const computerDisplayPage = "/display.html";
export const computerPreviewPage = "/preview.html";
export const sharedFolderPath = "/mnt/waffy";

export const powerActions = ["start", "stop", "reboot"] as const;
export type PowerAction = (typeof powerActions)[number];
type Phase = "stopped" | "starting" | "running" | "stopping" | "failed";

export interface ComputerState {
  phase: Phase;
  bootId?: number;
  consoleLocked?: boolean;
  hardware?: {
    cpus: number;
    memoryMiB: number;
    transport: string;
    display: boolean;
  };
  network?: ComputerSettings["network"]["mode"];
  needsReboot?: boolean;
  error?: string;
  diskNotice?: string;
  sharedFolderMounted?: boolean;
  sharedFolderError?: string;
  tailnet?: Pick<TailscaleStatus, "state" | "authURL" | "exitNode" | "exitNodes" | "error">;
}

export type ComputerStatus = Omit<ComputerState, "tailnet" | "sharedFolderError">;

export interface RunCommand {
  command: string;
  cwd?: string;
  pty?: boolean;
  keepStdinOpen?: boolean;
}

export interface ComputerCommandTarget {
  conversationId: string;
  messageId: string;
}

export interface ComputerJob {
  id: string;
  command: string;
  phase: "queued" | "running" | "exited" | "interrupted" | "failed";
  startedAt: number;
  exitCode?: number;
  signal?: number;
  error?: string;
  terminalSize?: PtySize;
}

export type ResizeComputerTerminal = (jobId: string, size: PtySize) => void;

export interface JobOutput {
  text: string;
  nextOffset: number;
  availableThrough: number;
  truncated: boolean;
}

export interface ReadJob {
  id: string;
  stdoutOffset?: number;
  stderrOffset?: number;
  waitMs?: number;
}

export interface ReadConsole {
  offset?: number;
  waitMs?: number;
}

export type JobResult = { job: ComputerJob; stdout: JobOutput; stderr: JobOutput };
export type JobSignal = "SIGINT" | "SIGTERM" | "SIGKILL";

export type DiskStatus = {
  exists: boolean;
  size?: number;
  bytes?: number;
  quota?: number;
  usage?: number;
  attached: boolean;
};
export type GuestResponse = { status: number; contentType: string; body: Blob; location?: string };
export type DeviceSlot = { slot: number; label: string; attached: boolean; error?: string };
export type DeviceStatus = { usb: DeviceSlot[]; serial: DeviceSlot[]; bluetooth: boolean };

export type ScreenInput =
  | { action: "key"; code: string; down: boolean }
  | { action: "button"; button: number; down: boolean }
  | { action: "move"; x: number; y: number; dx: number; dy: number }
  | { action: "wheel"; clicks: number }
  | { action: "release" };

interface Commands {
  power: [{ action: PowerAction }, ComputerStatus];
  diagnostics: [object, { log: string; cmdline?: string }];
  "disk-status": [object, DiskStatus];
  "disk-export": [object, Blob];
  "disk-import": [{ file: Blob }, void];
  "disk-reset": [object, void];
  "disk-sync": [object, void];
  "shared-folder-set": [{ directory?: SharedFolderHandle }, void];
  "shared-folder-reconnect": [object, void];
  "tailnet-logout": [object, void];
  "retry-media": [object, void];
  "device-status": [object, DeviceStatus];
  "usb-attach": [{ key: UsbDeviceKey }, number];
  "serial-attach": [{ key: SerialKey }, number];
  "device-detach": [{ kind: "usb" | "serial"; slot: number }, void];
  "bluetooth-connect": [object, void];
  "console-open": [object, string];
  "console-reclaim": [object, void];
  "display-frame": [{ since?: string }, { revision: string; frame?: DisplayFrame | null }];
  "preview-fetch": [{ path: string }, GuestResponse];
  "computer-status": [object, ComputerStatus];
  "computer-run": [RunCommand & { target?: ComputerCommandTarget }, ComputerJob];
  "computer-jobs": [object, ComputerJob[]];
  "computer-read": [ReadJob, JobResult];
  "computer-input": [{ id: string; data?: string; eof?: boolean }, void];
  "computer-signal": [{ id: string; signal: JobSignal }, ComputerJob];
  "computer-console-read": [ReadConsole, JobOutput];
  "computer-console-control": [{ action: "take" | "release" }, JobOutput | void];
  "computer-console-input": [{ text: string }, void];
  "computer-fetch": [
    { port: number; path: string },
    { status: number; contentType: string; text?: string; truncated: boolean; previewUrl: string },
  ];
}

export type ComputerCommand = {
  [K in keyof Commands]: { type: K } & Commands[K][0];
}[keyof Commands];
export type CommandResult<T extends ComputerCommand = ComputerCommand> = Commands[T["type"]][1];

export type ComputerInput =
  | { type: "console-input"; text: string }
  | { type: "console-size"; cols: number; rows: number }
  | ({ type: "job-size"; jobId: string } & PtySize)
  | { type: "screen-input"; input: ScreenInput };

export type HostRequest = { id: number; command: ComputerCommand } | ComputerInput;
export type HostEvent =
  | { type: "state"; state: ComputerState }
  | { type: "console"; text: string }
  | { type: "reply"; id: number; value?: CommandResult; error?: string };

export function previewPath(port: number, path = "/") {
  return computerPreviewPage + "?" + new URLSearchParams({ port: String(port), path });
}

export function computerCommandsPath(conversation: string, message: string) {
  return computerCommandsPage + "?" + new URLSearchParams({ conversation, message });
}
