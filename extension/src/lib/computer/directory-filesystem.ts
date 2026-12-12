import type { Fs, FsAttr, FsDirEntry, FsFile, FsOpenFlags, FsSetAttr } from "unkernel/web";

// Unkernel accepts errors with POSIX names in `code` from a filesystem handler.
function fsError(code: string, message = code) {
  return Object.assign(new Error(message), { code });
}

const browserErrors: Record<string, string> = {
  NotAllowedError: "EACCES",
  SecurityError: "EACCES",
  NotFoundError: "ENOENT",
  NoModificationAllowedError: "EBUSY",
  QuotaExceededError: "ENOSPC",
  TypeError: "EINVAL",
};

async function fileOperation<T>(operation: () => Promise<T>, mismatch = "ENOTDIR"): Promise<T> {
  try {
    return await operation();
  } catch (error) {
    if (error instanceof DOMException || error instanceof TypeError) {
      const code = error.name === "TypeMismatchError" ? mismatch : browserErrors[error.name];
      throw fsError(code ?? "EIO", error.message);
    }
    throw error;
  }
}

function fileAttributes(size: number, mtimeMs: number): FsAttr {
  return { type: "file", size, mtimeMs };
}

function truncateSize(attr: FsSetAttr) {
  // Linux includes timestamp changes with truncation. The host sets the
  // modification time when the writable stream commits.
  if (attr.size === undefined) throw fsError("EOPNOTSUPP");
  return attr.size;
}

// A native writable stream stages changes on disk and publishes them on close.
async function openFile(
  handle: FileSystemFileHandle,
  flags: Pick<FsOpenFlags, "write" | "truncate" | "append">
) {
  const getFile = () => fileOperation(() => handle.getFile());
  const read = async (offset: number, length: number) => {
    const file = await getFile();
    const bytes = await fileOperation(() => file.slice(offset, offset + length).arrayBuffer());
    return new Uint8Array(bytes);
  };
  if (!flags.write && !flags.truncate) {
    return {
      read,
      async getattr() {
        const file = await getFile();
        return fileAttributes(file.size, file.lastModified);
      },
    } satisfies FsFile;
  }

  async function startEdit(keepExistingData: boolean) {
    const baseline = await getFile();
    const options: FileSystemCreateWritableOptions & { mode: "exclusive" } = {
      keepExistingData,
      mode: "exclusive",
    };
    const stream = await fileOperation(() => handle.createWritable(options));
    return { stream, baseline, size: keepExistingData ? baseline.size : 0, mtimeMs: Date.now() };
  }

  let edit: Awaited<ReturnType<typeof startEdit>> | undefined;
  let failure: unknown;
  let queue = Promise.resolve();

  function serialize<T>(operation: () => Promise<T>) {
    const next = queue.then(operation);
    queue = next.then(
      () => undefined,
      () => undefined
    );
    return next;
  }

  async function editFile(
    operation: (stream: FileSystemWritableFileStream, size: number) => Promise<number>
  ) {
    if (failure) throw failure;
    const current = (edit ??= await startEdit(true));
    try {
      current.size = await fileOperation(() => operation(current.stream, current.size));
      current.mtimeMs = Date.now();
    } catch (error) {
      failure = error;
      await current.stream.abort().catch(() => undefined);
      edit = undefined;
      throw error;
    }
  }

  async function commit() {
    if (failure) throw failure;
    if (!edit) return;
    const { stream, baseline } = edit;
    edit = undefined;
    try {
      const current = await getFile();
      if (current.size !== baseline.size || current.lastModified !== baseline.lastModified) {
        throw fsError("EBUSY", "The file changed on the host while the guest was writing it.");
      }
      await fileOperation(() => stream.close());
    } catch (error) {
      failure = error;
      await stream.abort().catch(() => undefined);
      throw error;
    }
  }

  if (flags.truncate) edit = await startEdit(false);

  return {
    read: (offset, length) =>
      serialize(async () => {
        await commit();
        return read(offset, length);
      }),
    getattr: () =>
      serialize(async () => {
        if (edit) return fileAttributes(edit.size, edit.mtimeMs);
        const file = await getFile();
        return fileAttributes(file.size, file.lastModified);
      }),
    write: flags.write
      ? (offset, data) =>
          serialize(async () => {
            await editFile(async (stream, size) => {
              const position = flags.append ? size : offset;
              await stream.write({ type: "write", position, data: data.slice() });
              return Math.max(size, position + data.byteLength);
            });
            return data.byteLength;
          })
      : undefined,
    setattr: (attr) =>
      serialize(async () => {
        const size = truncateSize(attr);
        await editFile(async (stream) => {
          await stream.truncate(size);
          return size;
        });
      }),
    fsync: () => serialize(commit),
    close: () => serialize(commit),
  } satisfies FsFile;
}

export function directoryFilesystem(root: FileSystemDirectoryHandle): Fs {
  async function directory(parts: string[]) {
    let handle = root;
    for (const part of parts) {
      const parent = handle;
      handle = await fileOperation(() => parent.getDirectoryHandle(part));
    }
    return handle;
  }

  function partsOf(path: string) {
    if (path === "/") return [];
    const parts = path.slice(1).split("/");
    if (!path.startsWith("/") || parts.some((part) => !part || part === "." || part === "..")) {
      throw fsError("EINVAL");
    }
    return parts;
  }

  async function parentOf(path: string) {
    const parts = partsOf(path);
    const name = parts.pop();
    if (!name) throw fsError("EBUSY");
    return { parent: await directory(parts), name };
  }

  async function child(parent: FileSystemDirectoryHandle, name: string) {
    try {
      return await parent.getFileHandle(name);
    } catch (error) {
      if (error instanceof DOMException && error.name === "TypeMismatchError") {
        return parent.getDirectoryHandle(name);
      }
      throw error;
    }
  }

  async function requireNewEntry(parent: FileSystemDirectoryHandle, name: string) {
    try {
      await child(parent, name);
    } catch (error) {
      if (error instanceof DOMException && error.name === "NotFoundError") return;
      throw error;
    }
    throw fsError("EEXIST");
  }

  // The browser's create option also opens existing entries. Keep the guest's
  // existence check and its creation together relative to other guest changes.
  let changes = Promise.resolve();
  function change<T>(operation: () => Promise<T>) {
    const task = changes.then(() => fileOperation(operation));
    changes = task.then(
      () => undefined,
      () => undefined
    );
    return task;
  }

  async function file(path: string) {
    const { parent, name } = await parentOf(path);
    return fileOperation(() => parent.getFileHandle(name), "EISDIR");
  }

  return {
    async getattr(path) {
      if (path === "/") return { type: "dir" };
      const { parent, name } = await parentOf(path);
      const handle = await fileOperation(() => child(parent, name));
      if (handle.kind === "directory") return { type: "dir" };
      const entry = await fileOperation(() => handle.getFile());
      return fileAttributes(entry.size, entry.lastModified);
    },
    async readdir(path) {
      const handle = await directory(partsOf(path));
      return fileOperation(async () => {
        const entries: FsDirEntry[] = [];
        for await (const entry of handle.values()) {
          entries.push({ name: entry.name, type: entry.kind === "directory" ? "dir" : "file" });
        }
        return entries;
      });
    },
    async open(path, flags) {
      return openFile(await file(path), flags);
    },
    create(path) {
      return change(async () => {
        const { parent, name } = await parentOf(path);
        await requireNewEntry(parent, name);
        const handle = await parent.getFileHandle(name, { create: true });
        return openFile(handle, { write: true, truncate: false, append: false });
      });
    },
    mkdir(path) {
      return change(async () => {
        const { parent, name } = await parentOf(path);
        await requireNewEntry(parent, name);
        await parent.getDirectoryHandle(name, { create: true });
      });
    },
    remove(path, dir) {
      return change(async () => {
        const { parent, name } = await parentOf(path);
        const handle = await child(parent, name);
        if ((handle.kind === "directory") !== dir) throw fsError(dir ? "ENOTDIR" : "EISDIR");
        try {
          await parent.removeEntry(name);
        } catch (error) {
          if (error instanceof DOMException && error.name === "InvalidModificationError" && dir) {
            throw fsError("ENOTEMPTY");
          }
          throw error;
        }
      });
    },
    rename() {
      // Native handles lack portable atomic rename. Let mv use its copy/unlink fallback.
      throw fsError("EXDEV");
    },
    async setattr(path, attr) {
      const size = truncateSize(attr);
      const opened = await openFile(await file(path), {
        write: true,
        truncate: false,
        append: false,
      });
      await opened.setattr?.({ size });
      await opened.close?.();
    },
  };
}
