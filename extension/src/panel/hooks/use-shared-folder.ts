import { useCallback, useEffect, useRef, useState } from "react";
import toast from "react-hot-toast";
import { connectComputer, type ComputerConnection } from "@/lib/computer/connection";
import { errorMessage } from "@/lib/errors";

const folderAccess = { mode: "readwrite" } as const;

interface LocalDirectory extends FileSystemDirectoryHandle {
  queryPermission(options: typeof folderAccess): Promise<PermissionState>;
}

declare global {
  interface Window {
    showDirectoryPicker?: (options: typeof folderAccess) => Promise<LocalDirectory>;
  }
}

interface Session {
  connection?: ComputerConnection;
  mounted?: boolean;
}

export function useSharedFolder() {
  const current = useRef<Session | null>(null);
  const [folder, setFolder] = useState<{ name: string; mounted: boolean }>();
  const disconnect = useCallback(() => {
    const session = current.current;
    current.current = null;
    session?.connection?.close();
    setFolder(undefined);
  }, []);

  useEffect(() => {
    const onClosed = async (info: chrome.sidePanel.PanelClosedInfo) => {
      const session = current.current;
      if (!session) return;
      const { id } = await chrome.windows.getCurrent();
      if (info.windowId === id && current.current === session) disconnect();
    };
    chrome.sidePanel.onClosed?.addListener(onClosed);
    window.addEventListener("pagehide", disconnect);
    return () => {
      chrome.sidePanel.onClosed?.removeListener(onClosed);
      window.removeEventListener("pagehide", disconnect);
      disconnect();
    };
  }, [disconnect]);

  async function share() {
    if (current.current) return;
    if (!window.showDirectoryPicker) {
      toast.error("This browser doesn't support sharing local folders.");
      return;
    }
    const session: Session = {};
    current.current = session;
    try {
      const directory = await window.showDirectoryPicker(folderAccess);
      if (current.current !== session) return;
      setFolder({ name: directory.name, mounted: false });
      if ((await directory.queryPermission(folderAccess)) !== "granted") {
        throw new Error("Sharing a folder requires read and write access.");
      }
      if (current.current !== session) return;
      const ended = () => {
        if (current.current === session) disconnect();
      };
      const connection = await connectComputer((event) => {
        if (event.type === "folder-closed") ended();
      }, ended);
      if (current.current !== session) {
        connection.close();
        return;
      }
      session.connection = connection;
      await connection.request({ type: "computer-mount-folder", directory });
      if (current.current === session) {
        session.mounted = true;
        setFolder({ name: directory.name, mounted: true });
      }
    } catch (error) {
      if (current.current !== session) return;
      disconnect();
      if (error instanceof DOMException && error.name === "AbortError") return;
      toast.error(errorMessage(error, "Couldn't share the folder."));
    }
  }

  return { folder, share, disconnect, isMounted: () => !!current.current?.mounted };
}
