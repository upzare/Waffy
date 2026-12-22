import { Menu } from "@base-ui/react/menu";
import {
  AppWindow,
  EllipsisVertical,
  FolderSymlink,
  Monitor,
  Play,
  Power,
  RotateCw,
  Terminal,
} from "lucide-react";
import { useState } from "react";
import toast from "react-hot-toast";
import type { ComputerConnection } from "@/lib/computer/connection";
import {
  computerConsolePage,
  computerDisplayPage,
  computerPreviewPage,
  type ComputerState,
  type PowerAction,
} from "@/lib/computer/protocol";
import { openComputerTab } from "@/lib/computer/tabs";
import { errorMessage } from "@/lib/errors";

const menuItem =
  "flex items-center gap-2.5 rounded-md px-2.5 py-2 text-sm text-white/90 outline-none select-none data-disabled:opacity-40 data-highlighted:bg-white/10 data-highlighted:text-white";

function openView(page: string) {
  void openComputerTab(page).catch(() => toast.error("Couldn't open the computer view."));
}

export function ComputerMenu({
  anchor,
  connection,
  phase,
  onShareFolder,
}: {
  anchor: React.RefObject<HTMLElement | null>;
  connection?: ComputerConnection;
  phase?: ComputerState["phase"];
  onShareFolder?: () => void;
}) {
  const [pending, setPending] = useState(false);
  const busy = !connection || !phase || pending || phase === "starting" || phase === "stopping";

  async function power(action: PowerAction) {
    if (busy) return;
    setPending(true);
    try {
      await connection.request({ type: "power", action });
    } catch (error) {
      toast.error(errorMessage(error, "Couldn't change the computer's power state."));
    } finally {
      setPending(false);
    }
  }

  return (
    <Menu.Root modal={false}>
      <Menu.Trigger
        aria-label="Computer options"
        title="Computer options"
        className="absolute top-2 left-2 z-10 grid size-8 place-items-center rounded-md text-white/70 transition-colors hover:bg-white/10 hover:text-white focus-visible:outline-2 data-popup-open:bg-white/10 data-popup-open:text-white"
      >
        <EllipsisVertical size={18} aria-hidden />
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Positioner anchor={anchor} side="top" align="start" sideOffset={8} className="z-50">
          <Menu.Popup className="max-h-(--available-height) min-w-40 overflow-y-auto rounded-lg border border-border bg-surface-2 p-1 shadow-lg outline-none">
            {phase === "running" ? (
              <>
                <Menu.Item className={menuItem} disabled={busy} onClick={() => power("reboot")}>
                  <RotateCw size={16} aria-hidden />
                  Reboot
                </Menu.Item>
                <Menu.Item className={menuItem} disabled={busy} onClick={() => power("stop")}>
                  <Power size={16} aria-hidden />
                  Power off
                </Menu.Item>
              </>
            ) : (
              <Menu.Item className={menuItem} disabled={busy} onClick={() => power("start")}>
                <Play size={16} aria-hidden />
                {phase === "starting"
                  ? "Starting…"
                  : phase === "stopping"
                    ? "Powering off…"
                    : "Start"}
              </Menu.Item>
            )}
            <Menu.Separator className="my-1 h-px bg-border" />
            <Menu.Item className={menuItem} onClick={() => openView(computerConsolePage)}>
              <Terminal size={16} aria-hidden />
              Console
            </Menu.Item>
            <Menu.Item className={menuItem} onClick={() => openView(computerDisplayPage)}>
              <Monitor size={16} aria-hidden />
              Display
            </Menu.Item>
            <Menu.Item className={menuItem} onClick={() => openView(computerPreviewPage)}>
              <AppWindow size={16} aria-hidden />
              Preview
            </Menu.Item>
            {onShareFolder && (
              <>
                <Menu.Separator className="my-1 h-px bg-border" />
                <Menu.Item className={menuItem} onClick={onShareFolder}>
                  <FolderSymlink size={16} aria-hidden />
                  Share Folder
                </Menu.Item>
              </>
            )}
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  );
}
