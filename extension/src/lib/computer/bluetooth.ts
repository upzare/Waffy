import type {
  GattCentral,
  GattConnection,
  GattDeviceInfo,
  GattErrorKind,
  GattPath,
  WebBluetoothCentral,
} from "unkernel/web";
import { errorMessage } from "@/lib/errors";
import { unkernel } from "./sdk";

type Operation =
  | { type: "catalog" }
  | { type: "scan"; on: boolean }
  | { type: "connect" | "disconnect" | "discover"; device: string }
  | { type: "read"; device: string; path: GattPath }
  | { type: "write"; device: string; path: GattPath; bytes: Uint8Array; response: boolean }
  | { type: "subscribe"; device: string; path: GattPath; on: boolean };

type BluetoothEvent =
  | { type: "device"; info: GattDeviceInfo }
  | { type: "remove" | "lost"; device: string }
  | { type: "notify"; device: string; path: GattPath; bytes: Uint8Array }
  | { type: "reply"; id: number; value?: unknown; error?: string; kind?: GattErrorKind };

export function exposeBluetooth(channel: BroadcastChannel, central: WebBluetoothCentral) {
  const active = new Map<string, GattConnection>();
  let closed = false;
  const send = (event: BluetoothEvent) => {
    if (!closed) channel.postMessage(event);
  };
  const remove = central.onRemove((device) => send({ type: "remove", device }));
  const added = central.onDevice((info) => send({ type: "device", info }));

  async function operate(op: Operation) {
    if (op.type === "catalog") return central.devices();
    if (op.type === "scan") return central.scan(op.on);
    if (op.type === "connect") {
      const link = await central.connect(op.device);
      if (closed) {
        link.disconnect();
        return;
      }
      active.get(op.device)?.disconnect();
      active.set(op.device, link);
      link.onNotify((path, bytes) => send({ type: "notify", device: op.device, path, bytes }));
      link.onDisconnect(() => {
        if (active.get(op.device) !== link) return;
        active.delete(op.device);
        send({ type: "lost", device: op.device });
      });
      return;
    }
    const link = active.get(op.device);
    if (!link) throw new Error("The Bluetooth connection is closed.");
    switch (op.type) {
      case "disconnect":
        active.delete(op.device);
        return link.disconnect();
      case "discover":
        return link.discover();
      case "read":
        return link.read(op.path);
      case "write":
        return link.write(op.path, op.bytes, op.response);
      case "subscribe":
        return link.subscribe(op.path, op.on);
    }
  }

  channel.onmessage = ({ data }: MessageEvent<{ id: number; op: Operation }>) => {
    if (!data.op) return;
    void operate(data.op).then(
      (value) => send({ type: "reply", id: data.id, value }),
      (error) => send({ type: "reply", id: data.id, error: errorMessage(error), kind: error?.kind })
    );
  };

  return () => {
    closed = true;
    remove();
    added();
    central.scan(false);
    for (const link of active.values()) link.disconnect();
    active.clear();
    channel.close();
  };
}

export async function receiveBluetooth(channel: BroadcastChannel) {
  const sdk = await unkernel();
  const devices = new Map<string, GattDeviceInfo>();
  const addHandlers = new Set<(info: GattDeviceInfo) => void>();
  const removeHandlers = new Set<(id: string) => void>();
  const receiver = new Map<string, (event: BluetoothEvent) => void>();
  type Reply = Extract<BluetoothEvent, { type: "reply" }>;
  const requests = new Map<number, (reply: Reply) => void>();
  let next = 0;
  let closed = false;

  async function request<T>(op: Operation): Promise<T> {
    if (closed) throw new sdk.GattError("disconnected");
    const id = ++next;
    const pending = Promise.withResolvers<Reply>();
    requests.set(id, pending.resolve);
    const timeout = setTimeout(
      () => pending.reject(new sdk.GattError("failed", "Bluetooth device request timed out.")),
      20_000
    );
    try {
      channel.postMessage({ id, op });
      const reply = await pending.promise;
      if (reply.error) throw new sdk.GattError(reply.kind ?? "failed", reply.error);
      return reply.value as T;
    } finally {
      requests.delete(id);
      clearTimeout(timeout);
    }
  }

  channel.onmessage = ({ data }: MessageEvent<BluetoothEvent>) => {
    if (data.type === "reply") requests.get(data.id)?.(data);
    else if (data.type === "device") {
      devices.set(data.info.id, data.info);
      for (const listener of addHandlers) listener(data.info);
    } else if (data.type === "remove") {
      devices.delete(data.device);
      for (const listener of removeHandlers) listener(data.device);
    } else receiver.get(data.device)?.(data);
  };
  function close() {
    if (closed) return;
    closed = true;
    for (const [device, emit] of receiver) emit({ type: "lost", device });
    receiver.clear();
    for (const [id, settle] of requests)
      settle({ type: "reply", id, kind: "disconnected", error: "Bluetooth settings closed." });
    channel.close();
  }

  try {
    for (const info of await request<GattDeviceInfo[]>({ type: "catalog" }))
      devices.set(info.id, info);
  } catch (error) {
    close();
    throw error;
  }

  const central: GattCentral = {
    devices: () => [...devices.values()],
    onDevice(listener) {
      addHandlers.add(listener);
      return () => addHandlers.delete(listener);
    },
    onRemove(listener) {
      removeHandlers.add(listener);
      return () => removeHandlers.delete(listener);
    },
    scan(on) {
      void request({ type: "scan", on }).catch(() => {});
    },
    async connect(device) {
      const notify = new Set<(path: GattPath, data: Uint8Array) => void>();
      const lost = new Set<() => void>();
      receiver.set(device, (event) => {
        if (event.type === "notify")
          for (const listener of notify) listener(event.path, event.bytes);
        if (event.type === "lost") {
          receiver.delete(device);
          for (const listener of lost) listener();
        }
      });
      try {
        await request({ type: "connect", device });
      } catch (error) {
        receiver.delete(device);
        throw error;
      }
      return {
        discover: () => request({ type: "discover", device }),
        read: (path) => request({ type: "read", device, path }),
        write: (path, bytes, response) => request({ type: "write", device, path, bytes, response }),
        subscribe: (path, on) => request({ type: "subscribe", device, path, on }),
        onNotify(listener) {
          notify.add(listener);
          return () => notify.delete(listener);
        },
        onDisconnect(listener) {
          lost.add(listener);
          return () => lost.delete(listener);
        },
        disconnect() {
          receiver.delete(device);
          void request({ type: "disconnect", device }).catch(() => {});
        },
      };
    },
  };
  return { central, close };
}
