import type { Fs, FsAttr, FsDirEntry, FsFile, Mount, WorkerKernel } from "unkernel/web";
import { sharedFolderPath } from "./protocol";

// Unkernel accepts errors with POSIX codes from filesystem handlers.
const fileErrors: Record<string, string> = {
  NotFoundError: "ENOENT",
  NotAllowedError: "EACCES",
  SecurityError: "EACCES",
  TypeMismatchError: "ENOTDIR",
  InvalidModificationError: "ENOTEMPTY",
  NoModificationAllowedError: "EBUSY",
  QuotaExceededError: "ENOSPC",
};

function fsError(code: string) {
  return Object.assign(new Error(code), { code });
}

export function sharedFolderFs(
  root: FileSystemDirectoryHandle,
  signal: AbortSignal,
  onClose: () => void
): Fs {
  // Chrome commits a writable stream on close. Reuse it across 9P chunks and
  // flush before reads, metadata lookups, fsync and close.
  const writers = new Map<string, FileSystemWritableFileStream>();
  const openFiles = new Set<{ path: string; handle: FileSystemFileHandle }>();
  let queue = Promise.resolve();
  let closed = false;

  function checkAccess() {
    if (closed || signal.aborted) throw fsError("ESTALE");
  }

  function run<T>(operation: () => Promise<T>): Promise<T> {
    const result = queue.then(async () => {
      checkAccess();
      try {
        const value = await operation();
        checkAccess();
        return value;
      } catch (error) {
        if (error instanceof DOMException) throw fsError(fileErrors[error.name] ?? "EIO");
        throw error;
      }
    });
    queue = result.then(
      () => {},
      () => {}
    );
    return result;
  }

  async function flush(path: string) {
    const writer = writers.get(path);
    if (!writer) return;
    writers.delete(path);
    await writer.close();
  }

  function close() {
    if (closed) return queue;
    closed = true;
    openFiles.clear();
    onClose();
    queue = queue.then(async () => {
      for (const path of writers.keys()) {
        await flush(path).catch((error) => console.error("Couldn't save a shared file.", error));
      }
    });
    return queue;
  }

  async function directory(path: string) {
    let current = root;
    if (path === "/") return current;
    for (const name of path.slice(1).split("/")) {
      current = await current.getDirectoryHandle(name);
    }
    return current;
  }

  async function entry(path: string) {
    const split = path.lastIndexOf("/");
    const parent = await directory(path.slice(0, split) || "/");
    const name = path.slice(split + 1);
    try {
      return { parent, name, handle: await parent.getFileHandle(name) };
    } catch (error) {
      if (!(error instanceof DOMException)) throw error;
      if (error.name === "NotFoundError") return { parent, name, handle: undefined };
      if (error.name !== "TypeMismatchError") throw error;
      return { parent, name, handle: await parent.getDirectoryHandle(name) };
    }
  }

  async function getFile(path: string) {
    const { handle } = await entry(path);
    if (!handle) throw fsError("ENOENT");
    if (handle.kind === "directory") throw fsError("EISDIR");
    return handle;
  }

  async function change(
    path: string,
    handle: FileSystemFileHandle,
    update: (writer: FileSystemWritableFileStream) => Promise<void>,
    keepExistingData = true
  ) {
    checkAccess();
    const options = { keepExistingData, mode: "exclusive" };
    const writer = writers.get(path) ?? (await handle.createWritable(options));
    writers.set(path, writer);
    try {
      checkAccess();
      await update(writer);
    } catch (error) {
      writers.delete(path);
      await writer.abort().catch(() => {});
      throw error;
    }
  }

  async function truncate(path: string, handle: FileSystemFileHandle, size: number) {
    await change(path, handle, (writer) => writer.truncate(size), size !== 0);
    await flush(path);
  }

  function openFile(path: string, handle: FileSystemFileHandle): FsFile {
    const file = { path, handle };
    openFiles.add(file);
    function useFile<T>(operation: () => Promise<T>) {
      return run(() => {
        if (!openFiles.has(file)) throw fsError("ESTALE");
        return operation();
      });
    }
    return {
      read: (offset, length) =>
        useFile(async () => {
          await flush(file.path);
          const contents = await file.handle.getFile();
          return new Uint8Array(await contents.slice(offset, offset + length).arrayBuffer());
        }),
      write: (offset, data) =>
        useFile(async () => {
          await change(file.path, file.handle, (writer) =>
            writer.write({ type: "write", position: offset, data: new Uint8Array(data) })
          );
          return data.byteLength;
        }),
      fsync: () => useFile(() => flush(file.path)),
      close: () =>
        run(async () => {
          if (openFiles.delete(file)) await flush(file.path);
        }),
    };
  }

  // Browser handles can resolve to a new file after a path is reused.
  function invalidate(path: string) {
    for (const file of openFiles) {
      if (file.path === path) openFiles.delete(file);
    }
  }

  return {
    getattr: (path) =>
      run(async (): Promise<FsAttr> => {
        if (path === "/") return { type: "dir" };
        await flush(path);
        const { handle } = await entry(path);
        if (!handle) throw fsError("ENOENT");
        if (handle.kind === "directory") return { type: "dir" };
        const file = await handle.getFile();
        return { type: "file", size: file.size, mtimeMs: file.lastModified };
      }),
    readdir: (path) =>
      run(async () => {
        const items: FsDirEntry[] = [];
        for await (const child of (await directory(path)).values()) {
          checkAccess();
          items.push({ name: child.name, type: child.kind === "directory" ? "dir" : "file" });
        }
        return items;
      }),
    open: (path, flags) =>
      run(async () => {
        const handle = await getFile(path);
        if (flags.truncate) await truncate(path, handle, 0);
        return openFile(path, handle);
      }),
    create: (path) =>
      run(async () => {
        const { parent, name, handle } = await entry(path);
        if (handle) throw fsError("EEXIST");
        checkAccess();
        return openFile(path, await parent.getFileHandle(name, { create: true }));
      }),
    mkdir: (path) =>
      run(async () => {
        const { parent, name, handle } = await entry(path);
        if (handle) throw fsError("EEXIST");
        checkAccess();
        await parent.getDirectoryHandle(name, { create: true });
      }),
    setattr: (path, { size }) =>
      run(async () => {
        if (size !== undefined) await truncate(path, await getFile(path), size);
      }),
    remove: (path, isDirectory) =>
      run(async () => {
        await flush(path);
        const { parent, name, handle } = await entry(path);
        if (!handle) throw fsError("ENOENT");
        if ((handle.kind === "directory") !== isDirectory) {
          throw fsError(isDirectory ? "ENOTDIR" : "EISDIR");
        }
        checkAccess();
        await parent.removeEntry(name);
        invalidate(path);
      }),
    rename: (from, to) =>
      run(async () => {
        await flush(from);
        await flush(to);
        const source = await entry(from);
        const target = await entry(to);
        if (!source.handle) throw fsError("ENOENT");
        if (target.handle && (await source.handle.isSameEntry(target.handle))) return;
        // Native directory handles lack a portable move operation. Let mv
        // handle trees, and support editors replacing a file via a temp file.
        if (source.handle.kind === "directory") throw fsError("EXDEV");
        if (target.handle?.kind === "directory") throw fsError("EISDIR");
        const file = await source.handle.getFile();
        checkAccess();
        const dest =
          target.handle ?? (await target.parent.getFileHandle(target.name, { create: true }));
        await change(to, dest, (writer) => writer.write(file), false);
        await flush(to);
        invalidate(to);
        const latest = await source.handle.getFile();
        if (latest.size !== file.size || latest.lastModified !== file.lastModified) {
          throw fsError("EBUSY");
        }
        checkAccess();
        await source.parent.removeEntry(source.name);
        for (const open of openFiles) {
          if (open.path === from) {
            open.path = to;
            open.handle = dest;
          }
        }
      }),
    close,
  };
}

export async function unmountSharedFolder(vm: WorkerKernel, mount: Mount) {
  try {
    await mount.unmount();
  } catch (error) {
    if (!(error instanceof Error && "code" in error && error.code === "EBUSY")) throw error;
    // A background job can keep its working directory open. Detach the
    // mount from the namespace even then, after cutting off host access.
    const result = await vm.exec("/bin/umount", ["-l", sharedFolderPath], { user: "root" });
    if (result.exitCode !== 0) throw error;
    if (mount.mounted) await mount.unmount();
  }
}
