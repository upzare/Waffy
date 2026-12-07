import type { Notice, NoticeAction } from "@/components/notices";
import type { ComputerRecord } from "./config";
import type { ComputerState } from "./protocol";

export function computerNotices(
  state: ComputerState | undefined,
  record: ComputerRecord | undefined,
  recordError: string,
  connectionError: string,
  computerLink?: NoticeAction
): Notice[] {
  const notices: Notice[] = [];
  const { tailnet } = state ?? {};
  for (const [id, message] of [
    ["computer-settings", recordError],
    ["computer-connection", connectionError],
    ["computer-runtime", state?.error],
    ["tailscale-error", tailnet?.error],
  ] as const) {
    if (message) notices.push({ id, kind: "error", message });
  }

  if (state?.diskNotice) {
    notices.push({ id: "computer-disk", kind: "warning", message: state.diskNotice });
  }
  if (state?.needsReboot) {
    notices.push({
      id: "computer-reboot",
      kind: "warning",
      message: "Reboot to apply saved hardware and network changes.",
      action: computerLink,
    });
  }
  const login = URL.parse(tailnet?.authURL ?? "");
  const controlOrigin = URL.parse(record?.settings.network.controlUrl ?? "")?.origin;
  const safeLogin =
    login?.protocol === "https:" &&
    !login.username &&
    !login.password &&
    (login.origin === "https://login.tailscale.com" || login.origin === controlOrigin);
  if (tailnet?.state === "needs-login" || (tailnet?.state === "logged-out" && safeLogin)) {
    notices.push({
      id: "tailscale-login",
      kind: "warning",
      message: "Tailscale needs login.",
      action: safeLogin
        ? { label: "Sign in to Tailscale", href: login.href, newTab: true }
        : undefined,
    });
  }
  if (tailnet?.state === "needs-machine-auth") {
    notices.push({
      id: "tailscale-approval",
      kind: "warning",
      message: "Tailscale is waiting for device approval.",
    });
  }
  return notices;
}
