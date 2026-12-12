import { db } from "@/lib/db";

export const sharedFolderPermission = { mode: "readwrite" } as const;

type FolderPermission = typeof sharedFolderPermission;

export interface SharedFolderHandle extends FileSystemDirectoryHandle {
  queryPermission(descriptor: FolderPermission): Promise<PermissionState>;
  requestPermission(descriptor: FolderPermission): Promise<PermissionState>;
}

export interface DirectoryPickerWindow extends Window {
  showDirectoryPicker?(options: {
    id: string;
    mode: FolderPermission["mode"];
    startIn: "documents" | FileSystemDirectoryHandle;
  }): Promise<SharedFolderHandle>;
}

export async function loadSharedFolder() {
  return (await db.sharedFolders.get("computer"))?.directory;
}

export async function saveSharedFolder(directory?: SharedFolderHandle) {
  if (directory) await db.sharedFolders.put({ id: "computer", directory });
  else await db.sharedFolders.delete("computer");
}

export async function verifySharedFolder(directory: SharedFolderHandle) {
  if ((await directory.queryPermission(sharedFolderPermission)) !== "granted") {
    throw new Error("Allow access to the shared folder in Computer settings.");
  }
  try {
    await directory.keys().next();
  } catch (error) {
    if (error instanceof DOMException && error.name === "NotFoundError") {
      throw new Error(
        "The shared folder could not be found. Choose it again in Computer settings."
      );
    }
    throw error;
  }
}
