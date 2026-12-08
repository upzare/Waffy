import type { UsbDeviceKey, WorkerKernel } from "unkernel/web";
import { type ComputerSettings, type DeviceBinding, type SerialKey } from "./config";
import { unkernel } from "./sdk";

export class Devices {
  constructor(
    private vm: WorkerKernel,
    private settings: ComputerSettings
  ) {}

  status() {
    return {
      usb:
        this.vm.usb?.states.map(({ slot, info, attached, error }) => ({
          slot,
          label: info?.label ?? `USB port ${slot + 1}`,
          attached,
          error,
        })) ?? [],
      serial:
        this.vm.serial?.states.map(({ slot, info, device, attached, error }) => ({
          slot,
          label: info?.label ?? device,
          attached,
          error,
        })) ?? [],
      bluetooth: Boolean(this.vm.bluetooth),
    };
  }

  async usb(key: UsbDeviceKey, slot?: number) {
    const ports = this.vm.usb;
    if (!ports) throw new Error("Enable USB ports and reboot the computer first.");
    const sdk = await unkernel();
    const backend = await sdk.openWebUsbByKey(key);
    if (!backend)
      throw new Error("Chrome could not find a unique USB device with that permission.");
    const assigned = await ports.attach(backend, { slot });
    return assigned;
  }

  async serial(key: SerialKey, slot?: number) {
    const ports = this.vm.serial;
    if (!ports) throw new Error("Enable serial ports and reboot the computer first.");
    const sdk = await unkernel();
    const available = (await sdk.webSerial()?.getPorts()) ?? [];
    const matches = available.filter((port) => {
      const info = port.getInfo();
      return (
        info.usbVendorId === key.usbVendorId &&
        info.usbProductId === key.usbProductId &&
        info.bluetoothServiceClassId === key.bluetoothServiceClassId &&
        !ports.states.some(({ slot }) => {
          const attached = ports.backend(slot);
          return attached instanceof sdk.WebSerialBackend && attached.port === port;
        })
      );
    });
    if (matches.length !== 1)
      throw new Error("Chrome could not find a unique available serial port.");
    return ports.attach(sdk.webSerialBackend(matches[0]), slot);
  }

  async restore(bindings: DeviceBinding[], onError: (error: unknown) => void) {
    for (const entry of bindings) {
      try {
        if (entry.kind === "usb" && this.settings.devices.reconnectUsb)
          await this.usb(entry.key, entry.slot);
        if (entry.kind === "serial" && this.settings.devices.reconnectSerial)
          await this.serial(entry.key, entry.slot);
      } catch (error) {
        onError(error);
      }
    }
  }

  async detach(kind: "usb" | "serial", slot: number) {
    await this.vm[kind]?.detach(slot);
  }
}
