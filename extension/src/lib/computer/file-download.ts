import type { GuestFile } from "./protocol";

async function requestDownload(url: string, filename: string, signal: AbortSignal) {
  const started = Promise.withResolvers<number>();
  const onCreated = (item: chrome.downloads.DownloadItem) => {
    if (item.url === url) started.resolve(item.id);
  };
  const onAbort = () => started.reject(signal.reason);
  const timer = setTimeout(
    () => started.reject(new Error("Chrome did not start the download.")),
    15_000
  );
  try {
    chrome.downloads.onCreated.addListener(onCreated);
    signal.addEventListener("abort", onAbort, { once: true });
    // Supply the filename on the request so Chrome can use it with a download override.
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    link.click();
    return await started.promise;
  } finally {
    clearTimeout(timer);
    chrome.downloads.onCreated.removeListener(onCreated);
    signal.removeEventListener("abort", onAbort);
  }
}

export async function startFileDownload(file: GuestFile, signal: AbortSignal) {
  signal.throwIfAborted();
  const filename =
    file.filename.replace(/[\\<>:"|?*\x00-\x1f\x7f]/g, "_").replace(/[. ]+$/, "") || "download";
  const url = URL.createObjectURL(file.blob);
  let id: number;
  try {
    id = await requestDownload(url, filename, signal);
  } catch (error) {
    URL.revokeObjectURL(url);
    throw error;
  }

  function release() {
    chrome.downloads.onChanged.removeListener(onChanged);
    chrome.downloads.onErased.removeListener(onErased);
    URL.revokeObjectURL(url);
  }
  function onChanged(event: chrome.downloads.DownloadDelta) {
    if (
      event.id === id &&
      (event.state?.current === "complete" || event.state?.current === "interrupted")
    ) {
      release();
    }
  }
  function onErased(erased: number) {
    if (erased === id) release();
  }
  chrome.downloads.onChanged.addListener(onChanged);
  chrome.downloads.onErased.addListener(onErased);

  // A small download can finish before the completion listeners are attached.
  const [download] = await chrome.downloads.search({ id });
  if (download?.state !== "in_progress") release();
  if (download?.state === "interrupted") {
    throw new Error(download.error || "Chrome interrupted the download.");
  }
  return { id, filename: download?.filename.split(/[/\\]/).pop() || filename };
}
