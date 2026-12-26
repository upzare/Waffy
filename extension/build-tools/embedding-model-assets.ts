import { mkdir, rename, rm } from "node:fs/promises";
import { basename } from "node:path";
import assets from "../src/lib/embeddings/model-assets.json";

// Keep existing builds' verified MiniLM downloads.
const cache = new URL(`../.cache/memory-model/${assets.revision}/`, import.meta.url);
const source = `https://huggingface.co/${assets.id}/resolve/${assets.revision}/`;

async function prepareModelFile(file: string, sha256: string): Promise<string> {
  const cached = new URL(file, cache);
  const path = Bun.fileURLToPath(cached);
  const existing = Bun.file(cached);
  if (
    (await existing.exists()) &&
    Bun.CryptoHasher.hash("sha256", await existing.arrayBuffer(), "hex") === sha256
  ) {
    return path;
  }

  const url = source + file;
  const temporary = new URL(`${cached.href}.${crypto.randomUUID()}`);
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(180_000) });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const contents = await response.arrayBuffer();
    if (Bun.CryptoHasher.hash("sha256", contents, "hex") !== sha256) {
      throw new Error("Model file verification failed.");
    }
    await mkdir(new URL(".", cached), { recursive: true });
    await Bun.write(temporary, contents);
    await rename(temporary, cached);
    return path;
  } catch (error) {
    throw new Error(`Could not package ${file} from ${url}. Expected a verified file at ${path}.`, {
      cause: error,
    });
  } finally {
    await rm(temporary, { force: true });
  }
}

export async function prepareEmbeddingModelAssets() {
  const files = await Promise.all(
    Object.entries(assets.files).map(async ([file, sha256]) => ({
      from: await prepareModelFile(file, sha256),
      to: `${assets.directory}${assets.id}/${file}`,
    }))
  );
  for (const to of Object.values(assets.runtime)) {
    const from = Bun.fileURLToPath(import.meta.resolve(`onnxruntime-web/${basename(to)}`));
    files.push({ from, to });
  }
  return files;
}
