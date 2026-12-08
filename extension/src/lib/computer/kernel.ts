import type { CreateKernelOptions, NetSpec, TailscaleEvent, WorkerOption } from "unkernel/web";
import { bootFiles } from "./boot-library";
import {
  freeWispUrl,
  gibibyte,
  usesTailscale,
  words,
  type ComputerRecord,
  type ComputerSettings,
} from "./config";
import { unkernel } from "./sdk";

function networking(
  { network: n }: ComputerSettings,
  identity: ComputerRecord["identity"]
): NetSpec | undefined {
  if (n.mode === "offline") return;
  const backend = {
    kind: "wisp" as const,
    servers: n.mode === "freewisp" ? [freeWispUrl] : n.mode === "wisp" ? words(n.relays) : [],
  };
  return {
    kind: "net",
    backend,
    tailscale: usesTailscale(n)
      ? {
          hostname: n.hostname,
          exitNode: n.exitNode || undefined,
          acceptRoutes: n.acceptRoutes,
          controlURL: n.controlUrl || undefined,
          controlPublicKey: n.controlKey || undefined,
          authKey: n.authKey || undefined,
          state: identity,
        }
      : undefined,
  };
}

interface BootRequest {
  settings: ComputerSettings;
  identity?: ComputerRecord["identity"];
  disk: string;
  signal: AbortSignal;
  onOutput(bytes: Uint8Array): void;
  onLog(text: string): void;
  onDiskError(): void;
  onTailnet(event: TailscaleEvent): void;
}

export async function bootComputer({
  settings,
  identity,
  disk,
  signal,
  onOutput,
  onLog,
  onDiskError,
  onTailnet,
}: BootRequest) {
  const sdk = await unkernel();
  const { compute, storage, screen, media, devices, boot } = settings;
  const { kernel, image } = bootFiles();
  const block = sdk.webCpuBlocker({ worker: true });
  if (compute.cores > 1 && block) throw new Error(block);
  signal.throwIfAborted();
  let distro: string | undefined;
  const playback = media.playback
    ? sdk.createAudioOut({ muted: media.muted, log: onLog })
    : undefined;
  const microphone = media.microphone ? sdk.createAudioIn({ log: onLog }) : undefined;
  const camera = media.camera ? sdk.createCamera({ log: onLog }) : undefined;
  async function dispose() {
    if (distro) URL.revokeObjectURL(distro);
    await Promise.allSettled([playback?.close(), microphone?.close(), camera?.close()]);
  }

  try {
    // Packaged extension responses lack ranges. The local blob supplies the
    // byte ranges needed by the SDK's read-only EROFS block device.
    const response = await fetch(image.url, { signal });
    if (!response.ok) throw new Error("Cannot read the bundled Debian image.");
    const file = await response.blob();
    if (file.size !== image.size) throw new Error("The bundled Debian image is incomplete.");
    distro = URL.createObjectURL(file);
    const [width, height] = screen.resolution.split("x").map(Number);
    const cmdline = [
      compute.commandLine.trim() || "console=hvc0 rdinit=/init",
      boot.mode === "safe" && "kw.root=initramfs",
      compute.verbose && "ignore_loglevel",
      screen.gl && "kw.gl=1",
    ]
      .filter(Boolean)
      .join(" ");
    const options: CreateKernelOptions & WorkerOption & { worker: true } = {
      worker: true,
      signal,
      kernel,
      distro,
      cpus: compute.cores,
      memoryMiB: compute.ramMiB,
      cmdline,
      memoryFallbackMiB: compute.fallback ? undefined : [],
      jit: compute.jit,
      disks: storage.persistent
        ? [
            {
              kind: "data",
              backend: "opfs",
              template: "bundled",
              name: disk,
              size: Math.floor(storage.capacityGiB * gibibyte),
            },
          ]
        : [],
      net: networking(settings, identity),
      display: screen.enabled || screen.gpu ? { width, height } : false,
      gpu: screen.gpu,
      gl: screen.gl,
      vk: screen.vk,
      va: screen.va,
      sound: playback,
      soundIn: microphone,
      camera,
      usb: devices.usbPorts,
      serial: devices.serialPorts,
      bluetooth: devices.bluetooth,
      onOutput,
      onDiskError,
      onTailscale: onTailnet,
      log: onLog,
    };
    const vm = await sdk.createKernel(options);
    void vm.exited.then(dispose, dispose);
    return { vm, playback, microphone, camera };
  } catch (error) {
    await dispose();
    throw error;
  }
}
