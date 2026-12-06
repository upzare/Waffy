import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Monitor, Power, Terminal, Play, RotateCw } from "lucide-react";
import { debian, kernelVersion, unkernelReleaseUrl } from "@/lib/computer/boot-library";
import {
  networkModes,
  saveComputer,
  validateComputer,
  type ComputerRecord,
  type ComputerSettings,
} from "@/lib/computer/config";
import type { ComputerConnection } from "@/lib/computer/connection";
import { useComputerLimits } from "@/lib/computer/hooks";
import { useSettingsErrors } from "../notices";
import {
  computerConsolePage,
  computerDisplayPage,
  previewPath,
  type ComputerState,
  type PowerAction,
} from "@/lib/computer/protocol";
import { errorMessage } from "@/lib/errors";
import { equalJson } from "@/lib/utils";
import {
  badgeOff,
  badgeOn,
  fieldLabel,
  panel,
  panelSubtitle,
  panelTitle,
  primaryButton,
  secondaryButton,
  textInput,
} from "../styles";
import {
  AdvancedComputerSettings,
  ComputeFields,
  ComputerCard,
  ComputerField,
  ComputerToggle,
  NetworkFields,
  NumberControl,
  computerSelect,
} from "./computer-fields";

import { Action, DeviceControls, DiskControls, disabledStyle, type Run } from "./computer-controls";

const phaseLabels = {
  stopped: "Powered off",
  starting: "Starting",
  running: "Running",
  stopping: "Powering off",
  failed: "Startup failed",
} satisfies Record<ComputerState["phase"], string>;

function UtilityLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a className={`${secondaryButton} gap-2`} href={href} target="_blank" rel="noreferrer">
      {children}
    </a>
  );
}

export default function ComputerSection({
  record,
  recordError,
  connection,
  state,
}: {
  record?: ComputerRecord;
  recordError: string;
  connection?: ComputerConnection;
  state?: ComputerState;
}) {
  const reportErrors = useSettingsErrors();
  const { limits, error: limitsError } = useComputerLimits();
  const [draft, setDraft] = useState<{ original: ComputerSettings; settings: ComputerSettings }>();
  const [pending, setPending] = useState(false);
  const lock = useRef(false);
  const [feedback, setFeedback] = useState<string>();
  const [port, setPort] = useState(8000);
  const [diagnostics, setDiagnostics] = useState<{ log: string; cmdline?: string }>();
  const settings = draft?.settings ?? record?.settings;
  const dirty = !!draft;
  const phase = state?.phase;
  const running = phase === "running";
  const busy = phase === "starting" || phase === "stopping" || pending;

  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  useEffect(() => {
    reportErrors("computer-limits", limitsError ? [limitsError] : undefined);
  }, [limitsError, reportErrors]);

  function change<K extends keyof ComputerSettings>(
    section: K,
    patch: Partial<ComputerSettings[K]>
  ) {
    if (!record) return;
    setDraft((current) => {
      const original = current?.original ?? record.settings;
      const previous = current?.settings ?? original;
      const settings = { ...previous, [section]: { ...previous[section], ...patch } };
      return equalJson(original, settings) ? undefined : { original, settings };
    });
    setFeedback(undefined);
  }

  const run: Run = async (action, success) => {
    if (lock.current) return;
    lock.current = true;
    setPending(true);
    setFeedback(undefined);
    reportErrors("computer-action");
    try {
      await action();
      setFeedback(success);
    } catch (error) {
      reportErrors("computer-action", [errorMessage(error)]);
    } finally {
      lock.current = false;
      setPending(false);
    }
  };

  function power(action: PowerAction) {
    if (connection) run(() => connection.request({ type: "power", action }));
  }

  function save(event: FormEvent) {
    event.preventDefault();
    if (!draft || !limits) return;
    run(async () => {
      await saveComputer(validateComputer(draft.settings, limits), draft.original);
      setDraft(undefined);
    }, "Computer settings saved.");
  }

  if (!settings) {
    return (
      !recordError && (
        <p className={panelSubtitle} role="status">
          Loading computer settings…
        </p>
      )
    );
  }
  const { compute, boot, storage, network, screen, media, devices } = settings;

  function allowMedia(kind: "microphone" | "camera") {
    run(async () => {
      const stream = await navigator.mediaDevices.getUserMedia({
        [kind === "camera" ? "video" : "audio"]: true,
      });
      for (const track of stream.getTracks()) track.stop();
      if (running) await connection?.request({ type: "retry-media" });
    });
  }

  return (
    <>
      <section className={panel} aria-label="Power and computer views">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className={panelTitle}>Waffy Computer</h3>
            <p className={panelSubtitle}>
              {debian.name} · ARM64
              {state?.hardware &&
                ` · ${state.hardware.cpus} vCPU · ${state.hardware.memoryMiB} MiB`}
            </p>
          </div>
          <span role="status" className={running ? badgeOn : badgeOff}>
            {phase ? phaseLabels[phase] : "Connecting"}
          </span>
        </div>
        <div className="mt-4 flex flex-wrap gap-2">
          {(phase === "stopped" || phase === "failed") && (
            <Action variant="primary" disabled={!connection || busy} click={() => power("start")}>
              <Play size={15} aria-hidden />
              Start
            </Action>
          )}
          {phase === "starting" && (
            <Action disabled={!connection || pending} click={() => power("stop")}>
              Cancel startup
            </Action>
          )}
          {running && (
            <>
              <Action disabled={busy} click={() => power("reboot")}>
                <RotateCw size={15} aria-hidden />
                Reboot
              </Action>
              <Action variant="danger" disabled={busy} click={() => power("stop")}>
                <Power size={15} aria-hidden />
                Power off
              </Action>
            </>
          )}
          <UtilityLink href={computerConsolePage}>
            <Terminal size={15} aria-hidden />
            Console
          </UtilityLink>
          {(state?.hardware?.display ??
            (record?.settings.screen.enabled || record?.settings.screen.gpu)) && (
            <UtilityLink href={computerDisplayPage}>
              <Monitor size={15} aria-hidden />
              Display
            </UtilityLink>
          )}
        </div>
        {feedback && (
          <p role="status" className="mt-3 text-sm text-green">
            {feedback}
          </p>
        )}
      </section>
      <form noValidate onSubmit={save}>
        <fieldset className="contents" disabled={pending}>
          <ComputerCard title="Compute">
            <ComputeFields
              value={compute}
              change={(delta) => change("compute", delta)}
              limits={limits}
            />
          </ComputerCard>
          <ComputerCard title="Networking">
            <NetworkFields
              value={network}
              change={(delta) => change("network", delta)}
              exitNodes={state?.tailnet?.exitNodes}
            />
            {state?.tailnet &&
              state.tailnet.state !== "needs-login" &&
              state.tailnet.state !== "needs-machine-auth" && (
                <div className="flex flex-wrap items-center gap-2">
                  <span className={fieldLabel}>
                    Tailscale {state.tailnet.state.replaceAll("-", " ")}
                  </span>
                  {state.tailnet.exitNode?.peer?.name && (
                    <span className={panelSubtitle}>{state.tailnet.exitNode.peer.name}</span>
                  )}
                  {state.tailnet.state === "running" && (
                    <Action
                      disabled={busy}
                      click={() => run(() => connection!.request({ type: "tailnet-logout" }))}
                    >
                      Sign out
                    </Action>
                  )}
                </div>
              )}
            {running && (
              <div className="flex flex-wrap items-end gap-2 border-t border-white/10 pt-3">
                <div className="w-40">
                  <ComputerField label="Guest web server port">
                    <NumberControl min={1} max={65535} value={port} change={setPort} />
                  </ComputerField>
                </div>
                {Number.isInteger(port) && port >= 1 && port <= 65535 && (
                  <UtilityLink href={previewPath(port)}>Open preview</UtilityLink>
                )}
              </div>
            )}
            {running && state?.network && (
              <p className={panelSubtitle}>Active network is {networkModes[state.network]}.</p>
            )}
          </ComputerCard>
          <ComputerCard title="Boot" summary={`Bundled Unkernel ${kernelVersion}`}>
            <ComputerField
              label="Boot mode"
              hint="Safe mode starts Debian without applying saved changes to its system files."
            >
              <select
                className={computerSelect}
                value={boot.mode}
                onChange={(event) =>
                  change("boot", { mode: event.target.value as typeof boot.mode })
                }
              >
                <option value="normal">Normal</option>
                <option value="safe">Safe mode</option>
              </select>
            </ComputerField>
            <ComputerToggle
              label="Open console on boot"
              checked={boot.openConsole}
              change={(openConsole) => change("boot", { openConsole })}
            />
          </ComputerCard>
          <ComputerCard title="Storage">
            <ComputerToggle
              label="Persistent data disk"
              hint="Keep guest files after power off."
              checked={storage.persistent}
              change={(persistent) => change("storage", { persistent })}
            />
            {storage.persistent && (
              <ComputerField
                label="Disk capacity (GiB)"
                hint="Applies when creating or growing the disk."
              >
                <NumberControl
                  min={4}
                  max={1024}
                  step={0.25}
                  value={storage.capacityGiB}
                  change={(capacityGiB) => change("storage", { capacityGiB })}
                />
              </ComputerField>
            )}
            <DiskControls connection={connection} phase={phase} run={run} busy={busy} />
          </ComputerCard>
          <ComputerCard title="Display">
            <ComputerToggle
              label="Virtual display"
              hint="Show graphical Linux apps in the Display window."
              checked={screen.enabled}
              change={(enabled) => change("screen", { enabled })}
            />
            {screen.enabled && (
              <ComputerField label="Display resolution">
                <select
                  className={computerSelect}
                  value={screen.resolution}
                  onChange={(event) => change("screen", { resolution: event.target.value })}
                >
                  {["640x480", "800x600", "1024x768", "1280x720", "1600x900", "1920x1080"].map(
                    (size) => (
                      <option key={size} value={size}>
                        {size.replace("x", " × ")}
                      </option>
                    )
                  )}
                </select>
              </ComputerField>
            )}
            <AdvancedComputerSettings label="Advanced graphics">
              <div className="grid gap-3 sm:grid-cols-2">
                {(
                  [
                    ["gpu", "Virtio GPU"],
                    ["gl", "OpenGL"],
                    ["vk", "Vulkan"],
                    ["va", "VA-API"],
                  ] as const
                ).map(([key, label]) => (
                  <ComputerToggle
                    key={key}
                    label={label}
                    checked={screen[key]}
                    change={(value) => change("screen", { [key]: value })}
                  />
                ))}
              </div>
            </AdvancedComputerSettings>
          </ComputerCard>
          <ComputerCard title="Sound">
            <div className="grid gap-3 sm:grid-cols-2">
              {(
                [
                  ["playback", "Audio playback"],
                  ["muted", "Mute playback"],
                  ["microphone", "Guest microphone"],
                ] as const
              ).map(([key, label]) => (
                <ComputerToggle
                  key={key}
                  label={label}
                  checked={media[key]}
                  change={(value) => change("media", { [key]: value })}
                />
              ))}
            </div>
            <div className="flex flex-wrap gap-2">
              <Action
                disabled={busy || !navigator.mediaDevices}
                click={() => allowMedia("microphone")}
              >
                Allow microphone
              </Action>
              <Action
                disabled={busy || !running}
                click={() => run(() => connection!.request({ type: "retry-media" }))}
              >
                Resume audio
              </Action>
            </div>
          </ComputerCard>
          <ComputerCard title="Peripherals">
            <div className="grid gap-3 sm:grid-cols-2">
              <ComputerToggle
                label="Guest camera"
                checked={media.camera}
                change={(camera) => change("media", { camera })}
              />
              <div className="flex items-center">
                <Action
                  disabled={busy || !navigator.mediaDevices}
                  click={() => allowMedia("camera")}
                >
                  Allow camera
                </Action>
              </div>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <ComputerField label="USB ports">
                <NumberControl
                  min={0}
                  max={8}
                  value={devices.usbPorts}
                  change={(usbPorts) => change("devices", { usbPorts })}
                />
              </ComputerField>
              <ComputerField label="Serial ports">
                <NumberControl
                  min={0}
                  max={4}
                  value={devices.serialPorts}
                  change={(serialPorts) => change("devices", { serialPorts })}
                />
              </ComputerField>
              <ComputerToggle
                label="Reconnect USB on boot"
                checked={devices.reconnectUsb}
                change={(reconnectUsb) => change("devices", { reconnectUsb })}
              />
              <ComputerToggle
                label="Reconnect serial on boot"
                checked={devices.reconnectSerial}
                change={(reconnectSerial) => change("devices", { reconnectSerial })}
              />
            </div>
            <ComputerToggle
              label="Bluetooth LE"
              hint="Keep this settings section open while the guest uses a paired device."
              checked={devices.bluetooth}
              change={(bluetooth) => change("devices", { bluetooth })}
            />
            {devices.bluetooth && (
              <ComputerField label="Additional Bluetooth service UUIDs">
                <input
                  className={textInput}
                  value={devices.services}
                  onChange={(event) => change("devices", { services: event.target.value })}
                />
              </ComputerField>
            )}
            <DeviceControls
              connection={connection}
              state={state}
              settings={record?.settings ?? settings}
              run={run}
              busy={busy}
            />
          </ComputerCard>
          <ComputerCard title="Diagnostics">
            <div className="flex flex-wrap gap-2">
              <Action
                disabled={!connection || busy}
                click={() =>
                  run(async () =>
                    setDiagnostics(await connection!.request({ type: "diagnostics" }))
                  )
                }
              >
                Read kernel log
              </Action>
              {diagnostics && (
                <Action
                  click={() =>
                    run(() => navigator.clipboard.writeText(diagnostics.log), "Log copied.")
                  }
                >
                  Copy log
                </Action>
              )}
              <UtilityLink href={unkernelReleaseUrl(kernelVersion)}>Unkernel release</UtilityLink>
            </div>
            {diagnostics && (
              <pre className="max-h-80 overflow-auto rounded-xl bg-black/50 p-3 text-xs whitespace-pre-wrap text-white/70">
                {diagnostics.cmdline ? diagnostics.cmdline + "\n\n" : ""}
                {diagnostics.log.trim() || "The kernel has no log yet."}
              </pre>
            )}
          </ComputerCard>
          {(dirty || pending) && (
            <div className="sticky bottom-0 z-10 flex flex-wrap items-center justify-end gap-2 rounded-2xl border border-white/15 bg-[#151715]/95 p-3 shadow-xl">
              <Action
                disabled={pending}
                click={() => {
                  setDraft(undefined);
                  setFeedback(undefined);
                }}
              >
                Discard changes
              </Action>
              <button
                type="submit"
                disabled={!dirty || !limits || pending}
                className={`${primaryButton} ${disabledStyle}`}
              >
                Save Computer Settings
              </button>
            </div>
          )}
        </fieldset>
      </form>
    </>
  );
}
