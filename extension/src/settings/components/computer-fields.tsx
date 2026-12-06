import { useId, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import type { TailscaleExitNodeStatus } from "unkernel/web";
import { Switch } from "@/components/ui/switch";
import {
  freeWispUrl,
  networkModes,
  usesTailscale,
  type ComputerLimits,
  type ComputerSettings,
} from "@/lib/computer/config";
import { fieldLabel, panel, panelSubtitle, panelTitle, textInput } from "../styles";

export function ComputerCard({
  title,
  children,
  summary,
}: {
  title: string;
  children: ReactNode;
  summary?: string;
}) {
  return (
    <section className={panel}>
      <h3 className={panelTitle}>{title}</h3>
      {summary && <p className={panelSubtitle}>{summary}</p>}
      <div className="mt-4 grid gap-4">{children}</div>
    </section>
  );
}

export function ComputerField({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <label className="grid content-start gap-2">
      <span className={fieldLabel}>{label}</span>
      {children}
      {hint && <span className={panelSubtitle}>{hint}</span>}
    </label>
  );
}

export function ComputerToggle({
  label,
  hint,
  checked,
  change,
}: {
  label: string;
  hint?: string;
  checked: boolean;
  change(value: boolean): void;
}) {
  const id = useId();
  return (
    <div className="flex items-center justify-between gap-4 rounded-xl border border-white/10 px-3 py-3">
      <div className="min-w-0">
        <label htmlFor={id} className={fieldLabel}>
          {label}
        </label>
        {hint && (
          <p id={id + "-hint"} className={panelSubtitle}>
            {hint}
          </p>
        )}
      </div>
      <Switch
        id={id}
        aria-describedby={hint ? id + "-hint" : undefined}
        checked={checked}
        onCheckedChange={change}
      />
    </div>
  );
}

export function NumberControl({
  value,
  change,
  min,
  max,
  step = 1,
}: {
  value: number;
  change(value: number): void;
  min: number;
  max: number;
  step?: number;
}) {
  return (
    <input
      className={textInput}
      type="number"
      required
      value={Number.isNaN(value) ? "" : value}
      min={min}
      max={max}
      step={step}
      onChange={(event) => change(event.target.valueAsNumber)}
    />
  );
}

export function AdvancedComputerSettings({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <details className="group rounded-xl border border-white/10 p-3">
      <summary className="flex cursor-pointer list-none items-center justify-between text-sm font-medium text-white/80">
        {label} <ChevronDown size={16} aria-hidden className="group-open:rotate-180" />
      </summary>
      <div className="mt-3 grid gap-3">{children}</div>
    </details>
  );
}

export const computerSelect = `${textInput} cursor-pointer [color-scheme:dark]`;

type Fields<T> = { value: T; change(patch: Partial<T>): void };

export function ComputeFields({
  value,
  change,
  limits,
  advanced = true,
}: Fields<ComputerSettings["compute"]> & { limits?: ComputerLimits; advanced?: boolean }) {
  return (
    <>
      <div className="grid gap-4 sm:grid-cols-2">
        <ComputerField
          label="Virtual CPUs"
          hint={limits ? `Up to ${limits.cores} on this device.` : undefined}
        >
          <NumberControl
            value={value.cores}
            min={1}
            max={limits?.cores ?? 16}
            change={(cores) => change({ cores })}
          />
        </ComputerField>
        <ComputerField label="Memory (MiB)" hint="512 MiB works for basic shell tasks.">
          <NumberControl
            value={value.ramMiB}
            min={64}
            max={limits?.ramMiB ?? 16_384}
            change={(ramMiB) => change({ ramMiB })}
          />
        </ComputerField>
      </div>
      {advanced && (
        <AdvancedComputerSettings label="Advanced compute">
          <ComputerToggle
            label="Allow a smaller memory allocation"
            checked={value.fallback}
            change={(fallback) => change({ fallback })}
          />
          <ComputerToggle
            label="Enable JIT"
            checked={value.jit}
            change={(jit) => change({ jit })}
          />
          <ComputerToggle
            label="Verbose boot log"
            checked={value.verbose}
            change={(verbose) => change({ verbose })}
          />
          <ComputerField label="Kernel arguments">
            <input
              className={textInput}
              value={value.commandLine}
              placeholder="console=hvc0 rdinit=/init"
              onChange={(event) => change({ commandLine: event.target.value })}
            />
          </ComputerField>
        </AdvancedComputerSettings>
      )}
    </>
  );
}

export function NetworkFields({
  value,
  change,
  exitNodes,
}: Fields<ComputerSettings["network"]> & { exitNodes?: TailscaleExitNodeStatus[] }) {
  const tailscale = usesTailscale(value);
  const exitNodeList = useId();
  return (
    <>
      <ComputerField
        label="Network"
        hint={
          value.mode === "offline"
            ? "Guest commands run locally. Enable a network to clone repositories or install packages."
            : value.mode === "freewisp"
              ? `Guest internet traffic goes through the public relay at ${freeWispUrl}.`
              : undefined
        }
      >
        <select
          className={computerSelect}
          value={value.mode}
          onChange={(event) => change({ mode: event.target.value as typeof value.mode })}
        >
          {Object.entries(networkModes).map(([mode, label]) => (
            <option value={mode} key={mode}>
              {label}
            </option>
          ))}
        </select>
      </ComputerField>
      {value.mode === "wisp" && (
        <>
          <ComputerField label="Wisp relay URLs" hint="Separate multiple wss:// URLs with commas.">
            <input
              className={textInput}
              value={value.relays}
              placeholder="wss://relay.example/"
              onChange={(event) => change({ relays: event.target.value })}
              required
            />
          </ComputerField>
          <ComputerToggle
            label="Also join Tailscale"
            checked={value.alsoUseTailscale}
            change={(alsoUseTailscale) => change({ alsoUseTailscale })}
          />
        </>
      )}
      {tailscale && (
        <>
          <div className="grid gap-4 sm:grid-cols-2">
            <ComputerField label="Tailscale device name">
              <input
                className={textInput}
                value={value.hostname}
                onChange={(event) => change({ hostname: event.target.value })}
                required
              />
            </ComputerField>
            <ComputerField
              label="Tailscale exit node"
              hint="Use a device name, MagicDNS name, or Tailscale IP."
            >
              <input
                className={textInput}
                list={exitNodes?.length ? exitNodeList : undefined}
                value={value.exitNode}
                onChange={(event) => change({ exitNode: event.target.value })}
              />
              {exitNodes && (
                <datalist id={exitNodeList}>
                  {exitNodes.map((node) => (
                    <option key={node.id} value={node.name || node.address}>
                      {node.hostname}
                    </option>
                  ))}
                </datalist>
              )}
            </ComputerField>
          </div>
          <ComputerToggle
            label="Accept subnet routes"
            checked={value.acceptRoutes}
            change={(acceptRoutes) => change({ acceptRoutes })}
          />
          <details className="rounded-xl border border-white/10 p-3">
            <summary className="cursor-pointer text-sm font-medium text-white/80">
              Tailscale authentication
            </summary>
            <div className="mt-3 grid gap-3">
              <ComputerField label="Custom control server">
                <input
                  className={textInput}
                  value={value.controlUrl}
                  placeholder="https://control.example"
                  onChange={(event) => change({ controlUrl: event.target.value })}
                />
              </ComputerField>
              <ComputerField label="Public Noise key">
                <input
                  className={textInput}
                  value={value.controlKey}
                  placeholder="mkey:…"
                  onChange={(event) => change({ controlKey: event.target.value })}
                />
              </ComputerField>
              <ComputerField label="Authentication key">
                <input
                  type="password"
                  className={textInput}
                  value={value.authKey}
                  autoComplete="off"
                  onChange={(event) => change({ authKey: event.target.value })}
                />
              </ComputerField>
            </div>
          </details>
        </>
      )}
    </>
  );
}
