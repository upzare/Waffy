import { liveQuery } from "dexie";
import { useEffect, useState } from "react";
import type { ComputerConnection } from "@/lib/computer/connection";
import { sharedFolderPath, type ComputerState } from "@/lib/computer/protocol";
import {
  loadSharedFolder,
  sharedFolderPermission,
  type DirectoryPickerWindow,
  type SharedFolderHandle,
} from "@/lib/computer/shared-folder";
import { errorMessage } from "@/lib/errors";
import { fieldLabel, panelSubtitle } from "../styles";
import { Action, type Run } from "./computer-controls";
import { ComputerCard } from "./computer-fields";

export function SharedFolderSettings({
  connection,
  state,
  run,
  busy,
}: {
  connection?: ComputerConnection;
  state?: ComputerState;
  run: Run;
  busy: boolean;
}) {
  const [folder, setFolder] = useState<SharedFolderHandle | null>();
  const [loadError, setLoadError] = useState<string>();
  const [access, setAccess] = useState<{
    folder: SharedFolderHandle;
    permission: PermissionState;
  }>();
  const picker = window as DirectoryPickerWindow;
  const supported = typeof picker.showDirectoryPicker === "function";
  const needsAccess = access && access.folder === folder && access.permission !== "granted";
  const running = state?.phase === "running";
  const disabled = !connection || busy || folder === undefined;

  useEffect(() => {
    const subscription = liveQuery(loadSharedFolder).subscribe({
      next: (directory) => setFolder(directory ?? null),
      error: (error) => setLoadError(errorMessage(error, "Could not load the shared folder.")),
    });
    return () => subscription.unsubscribe();
  }, []);

  useEffect(() => {
    if (!folder) return;
    const directory = folder;
    let active = true;
    const refresh = async () => {
      const permission = await directory
        .queryPermission(sharedFolderPermission)
        .catch(() => "prompt" as const);
      if (active) setAccess({ folder: directory, permission });
    };
    void refresh();
    window.addEventListener("focus", refresh);
    return () => {
      active = false;
      window.removeEventListener("focus", refresh);
    };
  }, [folder]);

  function choose() {
    const showDirectoryPicker = picker.showDirectoryPicker;
    if (!connection || !showDirectoryPicker) return;
    run(async () => {
      let directory;
      try {
        directory = await showDirectoryPicker.call(picker, {
          ...sharedFolderPermission,
          id: "waffy-shared-folder",
          startIn: folder ?? "documents",
        });
      } catch (error) {
        if (error instanceof DOMException && error.name === "AbortError") return;
        throw error;
      }
      await connection.request({ type: "shared-folder-set", directory });
    });
  }

  function reconnect() {
    if (!folder || !connection) return;
    const directory = folder;
    run(async () => {
      const permission = await directory.requestPermission(sharedFolderPermission);
      setAccess({ folder: directory, permission });
      if (permission !== "granted")
        throw new Error("Allow access or choose the shared folder again.");
      await connection.request({ type: "shared-folder-reconnect" });
    });
  }

  return (
    <ComputerCard title="Shared folder">
      <p className={panelSubtitle}>
        Waffy's Computer can read and write files in this folder at <code>{sharedFolderPath}</code>.
      </p>
      {folder && (
        <div role="status">
          <p className={`${fieldLabel} wrap-anywhere`}>{folder.name}</p>
          <p className={panelSubtitle}>
            {needsAccess
              ? "Folder access is required."
              : state?.sharedFolderMounted
                ? "Mounted"
                : running
                  ? "Disconnected"
                  : "Mounts when the computer starts."}
          </p>
        </div>
      )}
      {!supported && (
        <p className={panelSubtitle}>Folder sharing requires a browser with a directory picker.</p>
      )}
      {(loadError || state?.sharedFolderError) && (
        <p role="alert" className="text-sm text-red">
          {loadError ?? state?.sharedFolderError}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        {supported && (
          <Action disabled={disabled} click={choose}>
            {folder ? "Change folder" : "Choose folder"}
          </Action>
        )}
        {folder && (needsAccess || (running && !state.sharedFolderMounted)) && (
          <Action disabled={disabled} click={reconnect}>
            Reconnect
          </Action>
        )}
        {folder && connection && (
          <Action
            disabled={disabled}
            click={() => run(() => connection.request({ type: "shared-folder-set" }))}
          >
            Stop sharing
          </Action>
        )}
      </div>
    </ComputerCard>
  );
}
