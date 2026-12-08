const TRANSFORMERS_CACHE = "transformers-cache";
const DOWNLOADED_MODEL_PREFIX = "https://huggingface.co/Xenova/all-MiniLM-L6-v2/resolve/";

export async function removeDownloadedMemoryModel(): Promise<void> {
  if (!(await caches.has(TRANSFORMERS_CACHE))) return;

  const cache = await caches.open(TRANSFORMERS_CACHE);
  const requests = await cache.keys();
  await Promise.all(
    requests
      .filter(({ url }) => url.startsWith(DOWNLOADED_MODEL_PREFIX))
      .map((request) => cache.delete(request))
  );
}
