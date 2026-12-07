import type { TailscaleControlState, UsbDeviceKey } from "unkernel/web";
import { withSettingsLock } from "@/lib/settings-lock";
import { equalJson } from "@/lib/utils";

export const computerKey = "waffyComputer";
export const gibibyte = 1024 ** 3;
export const freeWispUrl = "wss://wisp.freewisp.org/";

export const networkModes = {
  offline: "Offline",
  freewisp: "FreeWisp",
  wisp: "Custom Wisp",
  tailscale: "Tailscale",
} as const;

export interface ComputerSettings {
  compute: {
    cores: number;
    ramMiB: number;
    fallback: boolean;
    jit: boolean;
    verbose: boolean;
    commandLine: string;
  };
  boot: { mode: "normal" | "safe"; openConsole: boolean };
  storage: { persistent: boolean; capacityGiB: number };
  network: {
    mode: keyof typeof networkModes;
    relays: string;
    alsoUseTailscale: boolean;
    hostname: string;
    exitNode: string;
    acceptRoutes: boolean;
    controlUrl: string;
    controlKey: string;
    authKey: string;
  };
  screen: {
    enabled: boolean;
    resolution: string;
    gpu: boolean;
    gl: boolean;
    vk: boolean;
    va: boolean;
  };
  media: { playback: boolean; muted: boolean; microphone: boolean; camera: boolean };
  devices: {
    usbPorts: number;
    serialPorts: number;
    reconnectUsb: boolean;
    reconnectSerial: boolean;
    bluetooth: boolean;
    services: string;
  };
}

export type SerialKey = {
  usbVendorId?: number;
  usbProductId?: number;
  bluetoothServiceClassId?: number | string;
};

export type DeviceBinding =
  | { kind: "usb"; slot: number; key: UsbDeviceKey }
  | { kind: "serial"; slot: number; key: SerialKey };

export interface ComputerRecord {
  disk: string;
  settings: ComputerSettings;
  identity?: TailscaleControlState;
  bindings?: DeviceBinding[];
}

const defaultComputerSettings: ComputerSettings = {
  compute: { cores: 2, ramMiB: 1024, fallback: true, jit: true, verbose: false, commandLine: "" },
  boot: { mode: "normal", openConsole: false },
  storage: { persistent: true, capacityGiB: 4 },
  network: {
    mode: "offline",
    relays: "",
    alsoUseTailscale: false,
    hostname: "waffy",
    exitNode: "",
    acceptRoutes: false,
    controlUrl: "",
    controlKey: "",
    authKey: "",
  },
  screen: { enabled: true, resolution: "1024x768", gpu: false, gl: false, vk: false, va: false },
  media: { playback: false, muted: false, microphone: false, camera: false },
  devices: {
    usbPorts: 0,
    serialPorts: 0,
    reconnectUsb: false,
    reconnectSerial: false,
    bluetooth: false,
    services: "",
  },
};

async function readOrInitialize(): Promise<ComputerRecord> {
  const storage = chrome.storage.local;
  const { [computerKey]: current } = await storage.get<Record<string, ComputerRecord>>(computerKey);
  if (current) return current;

  const limits = await computerLimits();
  const { compute } = defaultComputerSettings;
  const record: ComputerRecord = {
    disk: "waffy-computer",
    settings: {
      ...defaultComputerSettings,
      compute: {
        ...compute,
        cores: Math.min(compute.cores, limits.cores),
        ramMiB: Math.min(compute.ramMiB, limits.ramMiB),
      },
    },
  };
  await storage.set({ [computerKey]: record });
  return record;
}

export function loadComputer() {
  return withSettingsLock(readOrInitialize);
}

function updateComputer(edit: (record: ComputerRecord) => ComputerRecord) {
  return withSettingsLock(async () => {
    const current = await readOrInitialize();
    const updated = edit(current);
    if (updated !== current) await chrome.storage.local.set({ [computerKey]: updated });
    return updated;
  });
}

export interface ComputerSettingsChange {
  original: ComputerSettings;
  draft: ComputerSettings;
}

export function stageComputerChange<K extends keyof ComputerSettings>(
  saved: ComputerSettings,
  change: ComputerSettingsChange | undefined,
  section: K,
  patch: Partial<ComputerSettings[K]>
): ComputerSettingsChange | undefined {
  const original = change?.original ?? saved;
  const current = change?.draft ?? original;
  const draft = { ...current, [section]: { ...current[section], ...patch } };
  return equalJson(original, draft) ? undefined : { original, draft };
}

export function applyComputerSettings(
  record: ComputerRecord,
  { original, draft }: ComputerSettingsChange
): ComputerRecord {
  // The runtime may have consumed the saved Tailscale key while the settings were open.
  const settings =
    draft.network.authKey === original.network.authKey
      ? { ...draft, network: { ...draft.network, authKey: record.settings.network.authKey } }
      : draft;
  if (equalJson(settings, record.settings)) return record;
  if (!equalJson(withoutAuthKey(original), withoutAuthKey(record.settings))) {
    throw new Error(
      "Computer settings changed in another window. Reload your settings before saving."
    );
  }
  return { ...record, settings };
}

export function saveComputerIdentity(identity: TailscaleControlState, usedKey: string) {
  return updateComputer((record) => ({
    ...record,
    settings:
      identity.authorized && record.settings.network.authKey === usedKey
        ? withoutAuthKey(record.settings)
        : record.settings,
    identity,
  }));
}

export function saveDeviceBinding(binding: DeviceBinding | Pick<DeviceBinding, "kind" | "slot">) {
  return updateComputer((record) => {
    const bindings = (record.bindings ?? []).filter(
      (entry) => entry.kind !== binding.kind || entry.slot !== binding.slot
    );
    if ("key" in binding) bindings.push(binding);
    return { ...record, bindings };
  });
}

function withoutAuthKey(settings: ComputerSettings): ComputerSettings {
  return { ...settings, network: { ...settings.network, authKey: "" } };
}

export const words = (text: string) => text.split(/[\s,]+/).filter(Boolean);
export const usesTailscale = (network: ComputerSettings["network"]) =>
  network.mode === "tailscale" || (network.mode === "wisp" && network.alsoUseTailscale);

export async function computerLimits() {
  try {
    const [cpu, ram] = await Promise.all([
      chrome.system.cpu.getInfo(),
      chrome.system.memory.getInfo(),
    ]);
    if (cpu.numOfProcessors > 0 && ram.capacity >= 64 * 1024 ** 2) {
      return {
        cores: Math.min(cpu.numOfProcessors, 16),
        ramMiB: Math.min(Math.floor(ram.capacity / 1024 ** 2), 16_384),
      };
    }
  } catch {
    // System information is optional on Chromium variants. The SDK also validates boot allocations.
  }
  return { cores: Math.min(navigator.hardwareConcurrency || 1, 16), ramMiB: 16_384 };
}

export type ComputerLimits = Awaited<ReturnType<typeof computerLimits>>;

export function validateComputer(settings: ComputerSettings, limits: ComputerLimits) {
  const n = settings.network;
  const whole = (value: number, min: number, max: number) =>
    Number.isSafeInteger(value) && value >= min && value <= max;
  if (!whole(settings.compute.cores, 1, limits.cores))
    throw new Error(`Choose between 1 and ${limits.cores} virtual CPUs.`);
  if (!whole(settings.compute.ramMiB, 64, limits.ramMiB))
    throw new Error(`Choose between 64 and ${limits.ramMiB} MiB of memory.`);
  if (settings.compute.commandLine.split(/\s+/).includes("kw.root=base"))
    throw new Error("Remove kw.root=base from Kernel arguments to boot Debian.");
  if (!whole(settings.storage.capacityGiB * 4, 16, 4096)) {
    throw new Error("Choose a disk size from 4 to 1024 GiB in increments of 0.25 GiB.");
  }
  const resolution = /^(\d{1,4})x(\d{1,4})$/.exec(settings.screen.resolution);
  if (
    !resolution ||
    !whole(Number(resolution[1]), 1, 4096) ||
    !whole(Number(resolution[2]), 1, 4096)
  ) {
    throw new Error("Choose a valid display resolution.");
  }
  const relays = words(n.relays);
  if (
    n.mode === "wisp" &&
    (!relays.length ||
      relays.some((relay) => {
        const url = URL.parse(relay);
        return url?.protocol !== "wss:" || url.username || url.password || url.hash;
      }))
  )
    throw new Error("Enter a secure Wisp URL beginning with wss://.");
  const hostname = n.hostname.trim().toLowerCase();
  const control = n.controlUrl.trim().replace(/\/+$/, "");
  if (usesTailscale(n)) {
    if (!/^[a-z\d](?:[a-z\d-]{0,61}[a-z\d])?$/.test(hostname))
      throw new Error("Enter a valid Tailscale device name.");
    if (control) {
      const url = URL.parse(control);
      if (url?.protocol !== "https:" || url.username || url.password || url.hash || url.search) {
        throw new Error("Enter an HTTPS address for the Tailscale control server.");
      }
    }
    if (n.controlKey.trim() && !/^mkey:[\da-f]{64}$/i.test(n.controlKey.trim()))
      throw new Error("Enter a Tailscale public Noise key beginning with mkey:.");
  }
  if (!whole(settings.devices.serialPorts, 0, 4) || !whole(settings.devices.usbPorts, 0, 8)) {
    throw new Error("Choose up to four serial ports and eight USB ports.");
  }
  const services = words(settings.devices.services);
  if (
    services.some(
      (id) => !/^(?:[\da-f]{4}|[\da-f]{8}|[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12})$/i.test(id)
    )
  ) {
    throw new Error("Enter Bluetooth service UUIDs separated by commas.");
  }
  return {
    ...settings,
    devices: { ...settings.devices, services: services.join(", ") },
    network: {
      ...n,
      relays: relays.join(", "),
      hostname,
      controlUrl: control,
      controlKey: n.controlKey.trim(),
      exitNode: n.exitNode.trim(),
      authKey: n.authKey.trim(),
    },
  };
}
