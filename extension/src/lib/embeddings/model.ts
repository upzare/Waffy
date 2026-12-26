import { pipeline } from "@huggingface/transformers";

const DIMENSIONS = 384;

export async function loadEmbeddingModel(path: string, device: "cpu" | "wasm") {
  const extract = await pipeline("feature-extraction", path, {
    device,
    dtype: "q8",
    local_files_only: true,
  });

  async function embed(texts: string[]): Promise<number[][]> {
    const output = await extract(texts, { pooling: "mean", normalize: true });
    if (output.dims[0] !== texts.length || output.dims[1] !== DIMENSIONS) {
      throw new Error(
        `Expected ${texts.length} × ${DIMENSIONS} embeddings, got ${output.dims.join(" × ")}.`
      );
    }
    return output.tolist();
  }

  return { embed, dispose: () => extract.dispose() };
}
