import type { TailscaleEvent, WorkerKernel } from "unkernel/web";
import { equalJson } from "@/lib/utils";
import { errorMessage } from "@/lib/errors";
import { interruptSavedComputerCommands, saveComputerCommandLog } from "@/lib/db";
import { receiveBluetooth } from "./bluetooth";
import { createComputerCommandLog, followComputerCommand } from "./command-log";
import {
  validateComputer,
  type ComputerLimits,
  type ComputerRecord,
  type ComputerSettings,
  type DeviceBinding,
} from "./config";
import {
  powerActions,
  previewPath,
  sharedFolderPath,
  type CommandResult,
  type ComputerCommand,
  type ComputerInput,
  type ComputerState,
  type HostEvent,
  type PowerAction,
  type ReadConsole,
  type ScreenInput,
} from "./protocol";
import { unkernel } from "./sdk";
import { Devices } from "./devices";
import { directoryFilesystem } from "./directory-filesystem";
import { ComputerJobs } from "./jobs";
import { bootComputer } from "./kernel";
import { loadSharedFolder, saveSharedFolder, verifySharedFolder } from "./shared-folder";
import { ComputerStorage } from "./storage";
import { TerminalOutput, waitForOutputChange } from "./terminal-output";

export type ViewRole =
  "settings" | "setup" | "agent" | "command-output" | "console" | "display" | "preview";

export interface Client {
  role: ViewRole;
  port?: number;
  channelName: string;
  send(event: HostEvent): void;
  consoleBoot?: number;
  consoleReclaimed?: boolean;
}

type Running = Awaited<ReturnType<typeof bootComputer>> & {
  settings: ComputerSettings;
  devices: Devices;
};

async function hostRequest<T>(message: object) {
  const result = await chrome.runtime.sendMessage(message);
  if (result?.error) throw new Error(result.error);
  return result as T;
}

function bootSettings() {
  return hostRequest<{ record: ComputerRecord; limits: ComputerLimits }>({
    type: "computer:boot-settings",
  });
}

function appliedConfiguration({
  compute,
  boot,
  storage,
  network,
  screen,
  media,
  devices,
}: ComputerSettings) {
  const { authKey, ...routing } = network;
  const { muted, ...capture } = media;
  return { compute, bootMode: boot.mode, storage, routing, screen, capture, devices };
}

async function guestPage(vm: WorkerKernel, port: number, path: string) {
  if (!Number.isInteger(port) || port < 1 || port > 65_535)
    throw new Error("Enter a guest port from 1 to 65535.");
  const origin = `http://127.0.0.1:${port}/`;
  const url = new URL(path, origin);
  if (url.origin !== new URL(origin).origin || url.username || url.password)
    throw new Error("The path must belong to this guest server.");
  const response = await vm.fetch(url, {
    redirect: "manual",
    signal: AbortSignal.timeout(12_000),
    headers: { "Accept-Encoding": "identity" },
  });
  const maxBytes = 8 * 1024 ** 2;
  let length = 0;
  const parts: BlobPart[] = [];
  await response.body?.pipeTo(
    new WritableStream<Uint8Array>({
      write(chunk) {
        length += chunk.byteLength;
        if (length > maxBytes) throw new Error("The guest response exceeds 8 MiB.");
        parts.push(new Uint8Array(chunk));
      },
    })
  );
  const contentType = response.headers.get("Content-Type") ?? "text/plain";
  return {
    status: response.status,
    contentType,
    body: new Blob(parts, { type: contentType }),
    location: response.headers.get("Location") ?? undefined,
  };
}

async function mountSavedSharedFolder(vm: WorkerKernel, timeout?: number) {
  let sharedFolderError: string | undefined;
  try {
    const directory = await loadSharedFolder();
    if (directory) {
      await verifySharedFolder(directory);
      if (!vm.mounts.get(sharedFolderPath)?.mounted) {
        await vm.mount(sharedFolderPath, directoryFilesystem(directory), { timeout });
      }
    }
  } catch (error) {
    sharedFolderError = errorMessage(error, "Could not mount the shared folder.");
  }
  return { sharedFolderMounted: Boolean(vm.mounts.get(sharedFolderPath)?.mounted), sharedFolderError };
}

export class ComputerRuntime {
  #state: ComputerState = { phase: "stopped" };
  #clients = new Set<Client>();
  #current?: ComputerRecord;
  #storage?: ComputerStorage;
  #initializing?: Promise<void>;
  #queue = Promise.resolve();
  #running?: Running;
  #pendingBoot?: { controller: AbortController; kernel: Promise<WorkerKernel> };
  #bootSerial = 0;
  #terminal = new TerminalOutput();
  #consoleOwner?: Client;
  #consoleChanged = new Set<() => void>();
  #log = "";
  #identityWrites = Promise.resolve();
  #bridge?: { owner: Client; close: () => void };
  #jobs = new ComputerJobs();

  async #initialize() {
    this.#initializing ??= (async () => {
      const [{ record }] = await Promise.all([
        bootSettings(),
        interruptSavedComputerCommands().catch((error) => {
          console.error("Could not recover previous computer command logs.", error);
        }),
      ]);
      this.#current ??= record;
      this.#storage = new ComputerStorage(record.disk);
      this.#publish({
        phase: "stopped",
        network: this.#current.settings.network.mode,
        error: undefined,
      });
    })().catch((error) => {
      this.#initializing = undefined;
      this.#publish({ phase: "failed", error: errorMessage(error) });
      throw error;
    });
    await this.#initializing;
  }

  connect(client: Client) {
    this.#clients.add(client);
    client.send({ type: "state", state: this.#state });
    void this.#initialize().catch(() => { });
    return () => {
      this.#clients.delete(client);
      if (this.#consoleOwner === client) this.#setConsoleOwner();
      if (client.role === "display") this.#running?.vm.evdev?.releaseAll();
      if (this.#bridge?.owner === client) {
        const bluetooth = this.#running?.vm.bluetooth;
        this.#bridge.close();
        this.#bridge = undefined;
        void this.#serialize(async () => {
          if (!this.#bridge && bluetooth === this.#running?.vm.bluetooth) {
            await bluetooth?.detach();
          }
        }).catch((error) =>
          console.error("Could not disconnect the guest Bluetooth controller.", error)
        );
      }
    };
  }

  configurationChanged(record: ComputerRecord) {
    this.#current = record;
    const live = this.#running;
    if (!live) {
      if (this.#state.phase !== "starting")
        this.#publish({ network: record.settings.network.mode });
      return;
    }
    if (live.playback) live.playback.muted = record.settings.media.muted;
    this.#publish({
      needsReboot:
        !equalJson(appliedConfiguration(live.settings), appliedConfiguration(record.settings)) ||
        Boolean(
          record.settings.network.authKey &&
          record.settings.network.authKey !== live.settings.network.authKey
        ),
    });
  }

  #publish(patch: Partial<ComputerState>) {
    this.#state = { ...this.#state, ...patch };
    for (const client of this.#clients) client.send({ type: "state", state: this.#state });
  }

  #publicStatus() {
    const { tailnet, sharedFolderError, ...rest } = this.#state;
    return {
      ...rest,
      sharedFolderMounted: Boolean(this.#running?.vm.mounts.get(sharedFolderPath)?.mounted),
    };
  }

  #serialize<T>(work: () => Promise<T>) {
    const task = this.#queue.then(work);
    this.#queue = task.then(
      () => { },
      () => { }
    );
    return task;
  }

  #beginBoot() {
    if (this.#running) return Promise.resolve(this.#running.vm);
    if (this.#pendingBoot) return this.#pendingBoot.kernel;
    const controller = new AbortController();
    const sequence = ++this.#bootSerial;
    this.#publish({
      phase: "starting",
      error: undefined,
      diskNotice: undefined,
      tailnet: undefined,
      needsReboot: false,
      hardware: undefined,
      sharedFolderMounted: false,
      sharedFolderError: undefined,
    });
    const kernel = this.#start(controller.signal)
      .catch((error) => {
        this.#publish({
          phase: controller.signal.aborted ? "stopped" : "failed",
          error: controller.signal.aborted ? undefined : errorMessage(error),
        });
        throw error;
      })
      .finally(() => {
        if (this.#bootSerial === sequence) this.#pendingBoot = undefined;
      });
    this.#pendingBoot = { controller, kernel };
    // Power controls acknowledge that boot was scheduled. Commands can wait for the same boot.
    void kernel.catch(() => { });
    return kernel;
  }

  async #runningKernel(signal?: AbortSignal) {
    // Keep the power queue available while the guest boots.
    const { kernel } = await this.#serialize(async () => {
      signal?.throwIfAborted();
      return { kernel: this.#beginBoot() };
    });
    return kernel;
  }

  async #start(signal: AbortSignal) {
    this.#log = "";
    const terminal = new TerminalOutput();
    this.#terminal = terminal;
    const { record, limits } = await bootSettings();
    this.#current = record;
    const storage = this.#storage!;
    const settings = validateComputer(record.settings, limits);
    const decoder = new TextDecoder();
    this.#publish({ network: settings.network.mode });
    const runtime = await bootComputer({
      settings,
      signal,
      disk: await storage.activeDisk(),
      identity: record.identity,
      onLog: (text) => {
        this.#log = (this.#log + text + "\n").slice(-80_000);
      },
      onDiskError: () => this.#publish({ diskNotice: "The guest reported a disk write error." }),
      onTailnet: (event) => this.#tailnet(event, settings.network.authKey),
      onOutput: (bytes) => {
        const text = decoder.decode(bytes, { stream: true });
        if (!text || this.#terminal !== terminal) return;
        terminal.append(text);
        for (const notify of this.#consoleChanged) notify();
        for (const client of this.#clients)
          if (client.consoleBoot === this.#bootSerial) client.send({ type: "console", text });
      },
    });
    const { vm } = runtime;
    let sharedFolder;
    try {
      signal.throwIfAborted();
      if (settings.storage.persistent && !vm.disks[0]?.persistent) {
        throw new Error(
          vm.disks[0]?.notice ?? "The computer could not attach its persistent storage."
        );
      }
      const cancelled = Promise.withResolvers<never>();
      const cancel = () => cancelled.reject(signal.reason);
      signal.addEventListener("abort", cancel, { once: true });
      try {
        sharedFolder = await Promise.race([mountSavedSharedFolder(vm, 60_000), cancelled.promise]);
        signal.throwIfAborted();
      } finally {
        signal.removeEventListener("abort", cancel);
      }
    } catch (error) {
      await vm.stop();
      throw error;
    }
    const running = { ...runtime, settings, devices: new Devices(vm, settings) };
    this.#running = running;
    void vm.exited.then(
      ({ kind, reason }) =>
        this.#didExit(
          running,
          kind === "halt" || kind === "stopped" ? undefined : reason || `Guest exited with ${kind}.`
        ),
      (error) => this.#didExit(running, errorMessage(error))
    );
    this.#publish({
      phase: "running",
      bootId: this.#bootSerial,
      ...sharedFolder,
      hardware: {
        cpus: vm.stats().cpus,
        memoryMiB: vm.memoryMiB,
        display: Boolean(vm.display),
        transport: vm.transport,
      },
    });
    this.configurationChanged(this.#current ?? record);
    void running.devices.restore(record.bindings ?? [], (error) => {
      this.#log = (this.#log + "\n" + errorMessage(error)).slice(-80_000);
    });
    if (settings.boot.openConsole && ![...this.#clients].some(({ role }) => role === "console")) {
      void chrome.runtime.sendMessage({ type: "computer:open-console" }).catch(() => { });
    }
    return vm;
  }

  #tailnet(event: TailscaleEvent, authKey: string) {
    if (event.type === "status") {
      const { state, authURL, exitNode, exitNodes, error } = event.status;
      this.#publish({ tailnet: { state, authURL, exitNode, exitNodes, error } });
    }
    if (event.type === "state") {
      this.#identityWrites = this.#identityWrites
        .then(async () => {
          await hostRequest({ type: "computer:identity", identity: event.state, authKey });
        })
        .catch((error) => {
          this.#publish({ error: `Could not save the Tailscale identity. ${errorMessage(error)}` });
        });
    }
  }

  #didExit(running: Running, error?: string) {
    if (this.#running !== running) return;
    this.#bridge?.close();
    this.#bridge = undefined;
    this.#running = undefined;
    this.#setConsoleOwner();
    this.#publish({
      phase: error ? "failed" : "stopped",
      error,
      hardware: undefined,
      tailnet: undefined,
      needsReboot: false,
      sharedFolderMounted: false,
      sharedFolderError: undefined,
    });
  }

  #power(action: PowerAction) {
    if (!powerActions.includes(action)) throw new Error("Unknown power action.");
    return this.#serialize(async () => {
      if (action !== "start") await this.#stop();
      if (action !== "stop") void this.#beginBoot();
      return this.#publicStatus();
    });
  }

  async #stop() {
    this.#jobs.interruptQueued();
    const pending = this.#pendingBoot;
    if (pending && !this.#running) {
      this.#publish({ phase: "stopping" });
      pending.controller.abort();
      await pending.kernel.catch(() => { });
    }
    const running = this.#running;
    if (!running) return;
    this.#publish({ phase: "stopping" });
    this.#setConsoleOwner();
    if (!(await running.vm.sync({ timeout: 5_000 }).catch(() => false))) {
      this.#publish({ diskNotice: "The guest did not confirm that all disk writes finished." });
    }
    await running.vm.stop();
    await running.vm.exited;
    await this.#identityWrites;
    this.#didExit(running);
  }

  async input(client: Client, event: ComputerInput) {
    if (client.role === "command-output" && event.type === "job-size") {
      this.#jobs.resize(event.jobId, event.cols, event.rows);
      return;
    }
    const vm = this.#running?.vm;
    if (!vm) return;
    if (
      client.role === "console" &&
      client.consoleBoot === this.#bootSerial &&
      this.#state.phase === "running"
    ) {
      if (event.type === "console-input" && !this.#consoleOwner) vm.write(event.text);
      if (event.type === "console-size") vm.resize(event.cols, event.rows);
    }
    if (client.role === "display" && event.type === "screen-input")
      await this.#screenInput(vm, event.input);
  }

  async #screenInput(vm: WorkerKernel, input: ScreenInput) {
    const io = vm.evdev;
    if (!io) return;
    const sdk = await unkernel();
    switch (input.action) {
      case "key": {
        const code = sdk.domCodeToLinux(input.code);
        if (code) io.key(code, input.down);
        break;
      }
      case "button": {
        const code = sdk.domButtonToLinux(input.button);
        if (code && io.tabletOpen) io.tabletButton(code, input.down);
        else if (code) io.button(code, input.down);
        break;
      }
      case "move":
        if (io.tabletOpen) io.moveTo(input.x, input.y);
        else io.move(input.dx, input.dy);
        break;
      case "wheel":
        if (io.tabletOpen) io.tabletWheel(input.clicks);
        else io.wheel(input.clicks);
        break;
      case "release":
        io.releaseAll();
        break;
    }
  }

  async request(client: Client, command: ComputerCommand): Promise<CommandResult> {
    await this.#initialize();
    if (client.role === "agent") return this.#agent(client, command);
    if (
      (client.role === "settings" || client.role === "setup") &&
      (command.type === "shared-folder-set" || command.type === "shared-folder-reconnect")
    ) {
      return this.#configureSharedFolder(command);
    }
    if (client.role === "settings") return this.#settings(client, command);
    if (client.role === "setup" && command.type === "power" && command.action === "start") {
      await this.#runningKernel();
      return this.#publicStatus();
    }
    const vm = this.#running?.vm;
    if (client.role === "console" && this.#state.phase === "running") {
      if (command.type === "console-open") {
        client.consoleBoot = this.#bootSerial;
        return this.#terminal.text;
      }
      if (command.type === "console-reclaim" && client.consoleBoot === this.#bootSerial) {
        if (this.#consoleOwner) this.#consoleOwner.consoleReclaimed = true;
        this.#setConsoleOwner();
        return;
      }
    }
    if (client.role === "display" && command.type === "display-frame" && vm) {
      const gpu = vm.gl?.gpu?.scanout;
      if (!gpu && !vm.display?.mode) {
        vm.requestFrame();
        const revision = `${this.#bootSerial}:blank`;
        return { revision, frame: command.since === revision ? undefined : null };
      }
      const revision = gpu
        ? `${this.#bootSerial}:gpu:${gpu.resource}:${gpu.seq}`
        : `${this.#bootSerial}:fb:${vm.frameSeq}`;
      if (revision !== command.since) return { revision, frame: vm.frame() ?? undefined };
      if (!gpu) vm.requestFrame();
      return { revision };
    }
    if (client.role === "preview" && command.type === "preview-fetch" && vm) {
      return guestPage(vm, client.port ?? 0, command.path);
    }
    throw new Error("This action is unavailable in this computer view.");
  }

  async #agent(client: Client, command: ComputerCommand): Promise<CommandResult> {
    switch (command.type) {
      case "computer-status":
        return this.#publicStatus();
      case "power":
        return this.#power(command.action);
      case "computer-jobs":
        return this.#jobs.list();
      case "computer-read":
        return this.#jobs.read(command);
      case "computer-input":
        return this.#jobs.write(command.id, command.data, command.eof);
      case "computer-signal":
        return this.#jobs.signal(command.id, command.signal);
      case "computer-console-read":
        return this.#readConsole(client, command);
      case "computer-console-control":
        if (command.action === "take") return this.#takeConsole(client);
        if (this.#consoleOwner === client) this.#setConsoleOwner();
        return;
      case "computer-console-input":
        this.#requireConsoleOwner(client).vm.write(command.text);
        return;
      case "computer-run": {
        const job = this.#jobs.start(command, (signal) => this.#runningKernel(signal));
        if (command.target) {
          const target = command.target;
          const initial = createComputerCommandLog(command, job);
          void saveComputerCommandLog(target, initial, true)
            .then((count) => {
              if (!count) return;
              return followComputerCommand(
                initial,
                (options) => this.#jobs.read(options),
                (log) => saveComputerCommandLog(target, log)
              );
            })
            .catch((error) => console.error("Could not save computer command output.", error));
        }
        return job;
      }
      case "computer-fetch": {
        const response = await guestPage(this.#requireRunning().vm, command.port, command.path);
        const text = /^(text\/|application\/(json|xml|javascript))/i.test(response.contentType);
        return {
          status: response.status,
          contentType: response.contentType,
          text: text ? await response.body.slice(0, 12_000).text() : undefined,
          truncated: text && response.body.size > 12_000,
          previewUrl: previewPath(command.port, command.path),
        };
      }
      default:
        throw new Error("This action is unavailable to the computer agent.");
    }
  }

  #setConsoleOwner(owner?: Client) {
    if (this.#consoleOwner === owner) return;
    this.#consoleOwner = owner;
    this.#publish({ consoleLocked: Boolean(owner) });
    for (const notify of this.#consoleChanged) notify();
  }

  #checkConsoleAccess(client: Client) {
    if (!this.#clients.has(client)) throw new Error("The computer connection closed.");
    if (client.consoleReclaimed) throw new Error("The user took back control of the console.");
    if (this.#consoleOwner && this.#consoleOwner !== client)
      throw new Error("Another computer turn has control of the console.");
  }

  #requireConsoleOwner(client: Client) {
    this.#checkConsoleAccess(client);
    if (this.#consoleOwner !== client) throw new Error("Take control of the console first.");
    return this.#requireRunning();
  }

  async #takeConsole(client: Client) {
    this.#checkConsoleAccess(client);
    const vm = await this.#runningKernel();
    this.#checkConsoleAccess(client);
    if (this.#requireRunning().vm !== vm) throw new Error("The computer restarted.");
    this.#setConsoleOwner(client);
    return this.#terminal.recent();
  }

  async #readConsole(client: Client, { offset, waitMs }: ReadConsole) {
    this.#checkConsoleAccess(client);
    const page = offset === undefined ? this.#terminal.recent() : this.#terminal.read(offset);
    if (!waitMs || page.text || this.#consoleOwner !== client) return page;
    await waitForOutputChange(this.#consoleChanged, waitMs);
    this.#requireConsoleOwner(client);
    return this.#terminal.read(page.nextOffset);
  }

  #requireRunning() {
    if (!this.#running || this.#state.phase !== "running")
      throw new Error("Start the computer first.");
    return this.#running;
  }

  async #connectBluetooth(client: Client) {
    const running = this.#requireRunning();
    const { bluetooth } = running.vm;
    if (!bluetooth) throw new Error("Enable Bluetooth and reboot first.");
    const sdk = await unkernel();
    const link = await receiveBluetooth(new BroadcastChannel(client.channelName + ":bluetooth"));
    try {
      await this.#serialize(async () => {
        if (this.#running !== running || !this.#clients.has(client)) {
          throw new Error("The computer or Bluetooth picker closed.");
        }
        this.#bridge?.close();
        this.#bridge = undefined;
        await bluetooth.detach();
        await bluetooth.attach(new sdk.VirtualLeController({ central: link.central }));
        if (!this.#clients.has(client)) {
          await bluetooth.detach();
          throw new Error("The Bluetooth picker closed.");
        }
        this.#bridge = { owner: client, close: link.close };
      });
    } catch (error) {
      link.close();
      throw error;
    }
  }

  #configureSharedFolder(command: Extract<ComputerCommand, { type: "shared-folder-set" | "shared-folder-reconnect" }>) {
    return this.#serialize(async () => {
      if (this.#state.phase === "starting" || this.#state.phase === "stopping") {
        throw new Error("Wait for the computer to finish starting or stopping.");
      }
      const vm = this.#running?.vm;
      if (command.type === "shared-folder-set") {
        const { directory } = command;
        if (directory !== undefined) {
          if (!(directory instanceof FileSystemDirectoryHandle)) {
            throw new Error("Choose a folder to share.");
          }
          await verifySharedFolder(directory);
        }
        const mount = vm?.mounts.get(sharedFolderPath);
        const previous = mount?.mounted ? await loadSharedFolder() : undefined;
        const unmount = mount?.mounted && !(directory && previous && await directory.isSameEntry(previous));
        if (unmount) {
          try {
            await mount.unmount();
          } catch (error) {
            if (typeof error === "object" && error && "code" in error && error.code === "EBUSY") {
              throw new Error("Close guest files and terminals using the shared folder, then try again.");
            }
            throw error;
          }
        }
        try {
          await saveSharedFolder(directory);
        } catch (error) {
          if (vm && unmount && this.#running?.vm === vm) {
            const status = await mountSavedSharedFolder(vm);
            if (this.#running?.vm === vm) this.#publish(status);
          }
          throw error;
        }
      }

      if (vm && this.#running?.vm === vm) {
        const status = await mountSavedSharedFolder(vm);
        if (this.#running?.vm === vm) this.#publish(status);
      }
    });
  }

  async #settings(client: Client, command: ComputerCommand): Promise<CommandResult> {
    const storage = this.#storage!;
    switch (command.type) {
      case "power":
        return this.#power(command.action);
      case "diagnostics":
        return { log: this.#log + "\n" + this.#terminal.text, cmdline: this.#running?.vm.cmdline };
      case "disk-status":
        return storage.diskInfo(this.#running?.vm);
      case "disk-export":
        return this.#serialize(() => storage.export(this.#running?.vm));
      case "disk-import":
      case "disk-reset":
        return this.#serialize(async () => {
          if (this.#running || this.#pendingBoot) {
            throw new Error("Power off the computer first.");
          }
          if (command.type === "disk-import") await storage.import(command.file);
          else await storage.reset();
        });
      case "disk-sync":
        return this.#serialize(async () => {
          if (!(await this.#requireRunning().vm.sync({ timeout: 10_000 })))
            throw new Error("The guest did not confirm its disk was synced.");
        });
      case "tailnet-logout":
        return this.#requireRunning().vm.tailscale?.logout();
      case "retry-media": {
        const { playback, microphone, camera } = this.#requireRunning();
        playback?.resume();
        microphone?.retry();
        camera?.retry();
        return;
      }
      case "device-status":
        return this.#running?.devices.status() ?? { bluetooth: false, serial: [], usb: [] };
      case "usb-attach":
      case "serial-attach":
        return this.#serialize(async () => {
          const { devices } = this.#requireRunning();
          const binding: DeviceBinding =
            command.type === "usb-attach"
              ? { kind: "usb", key: command.key, slot: await devices.usb(command.key) }
              : { kind: "serial", key: command.key, slot: await devices.serial(command.key) };
          await hostRequest({ type: "computer:device", binding });
          return binding.slot;
        });
      case "device-detach":
        return this.#serialize(async () => {
          await this.#requireRunning().devices.detach(command.kind, command.slot);
          await hostRequest({
            type: "computer:device",
            binding: { kind: command.kind, slot: command.slot },
          });
        });
      case "bluetooth-connect":
        return this.#connectBluetooth(client);
      default:
        throw new Error("This action is unavailable in computer settings.");
    }
  }
}
