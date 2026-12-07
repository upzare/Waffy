import { useEffect, useRef, useState, type ReactNode } from "react";
import type { WebBluetoothCentral } from "unkernel/web";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { exposeBluetooth } from "@/lib/computer/bluetooth";
import { gibibyte, words, type ComputerSettings } from "@/lib/computer/config";
import type { ComputerConnection } from "@/lib/computer/connection";
import type { ComputerState, DeviceStatus, DiskStatus } from "@/lib/computer/protocol";
import { unkernel } from "@/lib/computer/sdk";
import { errorMessage } from "@/lib/errors";
import { useErrorReporting } from "@/components/notices";
import { dangerButton, panelSubtitle, primaryButton, secondaryButton } from "../styles";

const disabledStyle = "disabled:cursor-not-allowed disabled:opacity-40";
export type Run = (action: () => Promise<unknown>, success?: string) => void;

export function Action({
  children,
  click,
  disabled,
  variant = "secondary",
}: {
  children: ReactNode;
  click(): void;
  disabled?: boolean;
  variant?: "primary" | "secondary" | "danger";
}) {
  const style =
    variant === "primary" ? primaryButton : variant === "danger" ? dangerButton : secondaryButton;
  return (
    <button
      type="button"
      className={`${style} ${disabledStyle} gap-2`}
      onClick={click}
      disabled={disabled}
    >
      {children}
    </button>
  );
}

function Confirm({
  title,
  description,
  action,
  close,
}: {
  title: string;
  description: string;
  action(): void;
  close(): void;
}) {
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <DialogClose render={<button type="button" className={secondaryButton} />}>
            Cancel
          </DialogClose>
          <button
            type="button"
            className={dangerButton}
            onClick={() => {
              close();
              action();
            }}
          >
            Confirm
          </button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function saveBackup(file: Blob) {
  const url = URL.createObjectURL(file);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = "waffy-computer-disk.kwsparse.gz";
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

function humanBytes(bytes: number) {
  return bytes >= gibibyte
    ? `${(bytes / gibibyte).toFixed(1)} GiB`
    : `${(bytes / 1024 ** 2).toFixed(1)} MiB`;
}

export function DiskControls({
  connection,
  phase,
  run,
  busy,
}: {
  connection?: ComputerConnection;
  phase?: ComputerState["phase"];
  run: Run;
  busy: boolean;
}) {
  const file = useRef<HTMLInputElement>(null);
  const { reportErrors } = useErrorReporting();
  const [status, setStatus] = useState<DiskStatus>();
  const [confirmation, setConfirmation] = useState<{ file: File } | "reset">();
  const stopped = phase === "stopped" || phase === "failed";
  const running = phase === "running";
  const unavailable = busy || !connection;
  async function refresh(client: ComputerConnection) {
    setStatus(await client.request({ type: "disk-status" }));
    reportErrors("computer-disk-status");
  }
  useEffect(() => {
    if (!connection) return;
    let active = true;
    void connection
      .request({ type: "disk-status" })
      .then((value) => {
        if (!active) return;
        setStatus(value);
        reportErrors("computer-disk-status");
      })
      .catch((error) => {
        if (active) reportErrors("computer-disk-status", [errorMessage(error)]);
      });
    return () => {
      active = false;
    };
  }, [connection, phase, reportErrors]);

  return (
    <div className="grid gap-3 border-t border-white/10 pt-4">
      {status && (
        <p className={panelSubtitle}>
          {status.exists
            ? `Disk usage ${humanBytes(status.bytes ?? 0)} / ${humanBytes(status.size ?? 0)}.`
            : "The data disk is created at first boot."}
          {status.quota !== undefined &&
            ` Chrome storage ${humanBytes(status.usage ?? 0)} / ${humanBytes(status.quota)}.`}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Action
          disabled={unavailable || !running || !status?.attached}
          click={() =>
            run(async () => {
              await connection!.request({ type: "disk-sync" });
              await refresh(connection!);
            }, "Disk synced.")
          }
        >
          Sync disk
        </Action>
        <Action
          disabled={unavailable || !(running || stopped) || !status?.exists}
          click={() =>
            run(
              async () => saveBackup(await connection!.request({ type: "disk-export" })),
              "Backup downloaded."
            )
          }
        >
          Export backup
        </Action>
        <Action disabled={unavailable || !stopped} click={() => file.current?.click()}>
          Import backup
        </Action>
        <Action
          variant="danger"
          disabled={unavailable || !stopped || !status?.exists}
          click={() => setConfirmation("reset")}
        >
          Reset disk
        </Action>
      </div>
      <input
        ref={file}
        type="file"
        className="hidden"
        accept=".kwsparse,.gz"
        aria-label="Disk backup file"
        onChange={(event) => {
          const picked = event.target.files?.[0];
          if (picked) setConfirmation({ file: picked });
          event.target.value = "";
        }}
      />
      {confirmation && (
        <Confirm
          title={confirmation === "reset" ? "Reset the data disk?" : "Replace the data disk?"}
          description="This permanently replaces files stored on the current disk."
          close={() => setConfirmation(undefined)}
          action={() =>
            run(
              async () => {
                if (confirmation === "reset") await connection!.request({ type: "disk-reset" });
                else await connection!.request({ type: "disk-import", file: confirmation.file });
                await refresh(connection!);
              },
              confirmation === "reset" ? "Disk reset." : "Backup imported."
            )
          }
        />
      )}
    </div>
  );
}

export function DeviceControls({
  connection,
  state,
  settings,
  run,
  busy,
}: {
  connection?: ComputerConnection;
  state?: ComputerState;
  settings: ComputerSettings;
  run: Run;
  busy: boolean;
}) {
  const [sdk, setSdk] = useState<Awaited<ReturnType<typeof unkernel>>>();
  const [ports, setPorts] = useState<DeviceStatus>();
  const { reportErrors } = useErrorReporting();
  const [bluetooth, setBluetooth] = useState<WebBluetoothCentral>();
  const [known, setKnown] = useState<{ id: string; name?: string }[]>([]);
  const paired = useRef<(() => void) | undefined>(undefined);
  const running = state?.phase === "running";
  const bootId = running ? state.bootId : undefined;
  const hasDevices = Boolean(ports?.usb.length || ports?.serial.length || ports?.bluetooth);
  useEffect(() => {
    if (!hasDevices) return;
    let active = true;
    void unkernel().then(
      (sdk) => {
        if (!active) return;
        setSdk(sdk);
        reportErrors("computer-device-sdk");
      },
      (error) => {
        if (active) reportErrors("computer-device-sdk", [errorMessage(error)]);
      }
    );
    return () => {
      active = false;
    };
  }, [hasDevices, reportErrors]);
  useEffect(() => {
    if (!sdk || !ports?.bluetooth || !sdk.webBluetooth()) return;
    const central = new sdk.WebBluetoothCentral({ services: words(settings.devices.services) });
    setBluetooth(central);
    const refresh = () => setKnown(central.devices());
    const add = central.onDevice(refresh);
    const remove = central.onRemove(refresh);
    let active = true;
    void central.init().then(
      () => {
        if (!active) return;
        refresh();
        reportErrors("computer-bluetooth");
      },
      (error) => {
        if (active) reportErrors("computer-bluetooth", [errorMessage(error)]);
      }
    );
    return () => {
      active = false;
      reportErrors("computer-bluetooth");
      add();
      remove();
      setBluetooth(undefined);
      setKnown([]);
    };
  }, [sdk, ports?.bluetooth, settings.devices.services, reportErrors]);
  useEffect(() => {
    setPorts(undefined);
    if (!connection || bootId === undefined) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    async function refresh(client: ComputerConnection) {
      try {
        const value = await client.request({ type: "device-status" }, controller.signal);
        if (controller.signal.aborted) return;
        setPorts(value);
        reportErrors("computer-device-status");
        reportErrors(
          "computer-ports",
          [...value.usb, ...value.serial].flatMap(({ label, error }) =>
            error ? [`${label} — ${error}`] : []
          )
        );
        if (!value.bluetooth && !value.usb.length && !value.serial.length) return;
      } catch (error) {
        if (controller.signal.aborted) return;
        reportErrors("computer-device-status", [errorMessage(error)]);
      }
      timer = setTimeout(() => void refresh(client), 2_000);
    }
    void refresh(connection);
    return () => {
      controller.abort();
      clearTimeout(timer);
      reportErrors("computer-device-status");
      reportErrors("computer-ports");
    };
  }, [connection, bootId, reportErrors]);
  useEffect(
    () => () => {
      paired.current?.();
      paired.current = undefined;
    },
    [connection, bluetooth, bootId]
  );

  async function openBluetooth() {
    if (!connection || !bluetooth || paired.current) return;
    const close = exposeBluetooth(connection.bluetoothChannel(), bluetooth);
    paired.current = close;
    try {
      await connection.request({ type: "bluetooth-connect" });
    } catch (error) {
      if (paired.current === close) {
        paired.current = undefined;
        close();
      }
      throw error;
    }
  }

  const attachUsb = () =>
    run(async () => {
      const api = sdk?.webUsb();
      if (!api || !sdk || !connection) throw new Error("WebUSB is unavailable.");
      const device = await api.requestDevice({ filters: [] });
      await connection.request({ type: "usb-attach", key: sdk.webUsbKey(device) });
    });
  const attachSerial = () =>
    run(async () => {
      const api = sdk?.webSerial();
      if (!api || !connection) throw new Error("Web Serial is unavailable.");
      const port = await api.requestPort();
      await connection.request({ type: "serial-attach", key: port.getInfo() });
    });

  if (!running || !ports || !hasDevices) return null;
  return (
    <div className="grid gap-3 border-t border-white/10 pt-4">
      <div className="flex flex-wrap gap-2">
        {ports.usb.length > 0 && (
          <Action disabled={busy || !sdk?.webUsb()} click={attachUsb}>
            Attach USB device
          </Action>
        )}
        {ports.serial.length > 0 && (
          <Action disabled={busy || !sdk?.webSerial()} click={attachSerial}>
            Attach serial device
          </Action>
        )}
        {ports.bluetooth && (
          <Action
            disabled={busy || !bluetooth}
            click={() =>
              run(async () => {
                await bluetooth!.requestDevice();
                await openBluetooth();
              }, "Bluetooth device available to the guest.")
            }
          >
            Pair Bluetooth device
          </Action>
        )}
        {ports.bluetooth && known.length > 0 && (
          <Action disabled={busy || !bluetooth} click={() => run(openBluetooth)}>
            Connect paired devices
          </Action>
        )}
      </div>
      {ports.bluetooth &&
        known.map(({ id, name }) => (
          <div key={id} className="flex flex-wrap items-center justify-between gap-2 text-sm">
            <span>{name || "Bluetooth device"}</span>
            <Action disabled={busy} click={() => run(() => bluetooth!.forget(id))}>
              Forget
            </Action>
          </div>
        ))}
      {(["usb", "serial"] as const).flatMap((kind) =>
        ports[kind].map((slot) => (
          <div
            key={kind + slot.slot}
            className="flex flex-wrap items-center justify-between gap-2 text-sm"
          >
            <span>
              {slot.label}
              {slot.attached ? " · Attached" : " · Available"}
            </span>
            {slot.attached && (
              <Action
                disabled={busy}
                click={() =>
                  run(() => connection!.request({ type: "device-detach", kind, slot: slot.slot }))
                }
              >
                Detach
              </Action>
            )}
          </div>
        ))
      )}
    </div>
  );
}
