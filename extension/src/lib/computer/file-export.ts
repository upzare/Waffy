import type { WorkerKernel } from "unkernel/web";
import { maxExportPathLength, type GuestFile } from "./protocol";

export async function readGuestFile(
  vm: WorkerKernel,
  path: string,
  signal: AbortSignal
): Promise<GuestFile> {
  if (
    typeof path !== "string" ||
    !path.startsWith("/") ||
    path.length > maxExportPathLength ||
    path.includes("\0")
  ) {
    throw new Error("Use absolute guest file paths.");
  }
  const filename = path.slice(path.lastIndexOf("/") + 1);
  if (!filename || filename === "." || filename === "..") {
    throw new Error("Choose individual files to share.");
  }

  signal.throwIfAborted();
  const process = await vm.spawn(
    "/bin/sh",
    ["-c", '[ -f "$1" ] && exec /bin/cat -- "$1"', "waffy-export", path],
    { pty: false, signal }
  );
  let closing: Promise<void> | undefined;
  const close = () => (closing ??= process.close().catch(() => {}));
  signal.addEventListener("abort", close, { once: true });
  if (signal.aborted) void close();
  try {
    const [blob, end] = await Promise.all([
      new Response(process.stdout, {
        headers: { "Content-Type": "application/octet-stream" },
      }).blob(),
      process.ended,
      process.stderr.cancel(),
    ]);
    signal.throwIfAborted();
    if (end.type !== "exit" || end.code !== 0) throw new Error("Could not read the guest file.");
    return { filename, blob };
  } finally {
    signal.removeEventListener("abort", close);
    await close();
  }
}
