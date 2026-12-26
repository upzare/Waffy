import { env } from "@huggingface/transformers";
import Browser from "webextension-polyfill";
import { loadEmbeddingModel } from "./model";
import assets from "./model-assets.json";

let modelPromise: ReturnType<typeof loadEmbeddingModel> | undefined;

function configureRuntime(): void {
  const onnx = env.backends.onnx as {
    wasm?: { numThreads?: number; proxy?: boolean; wasmPaths?: { mjs: string; wasm: string } };
  };
  const wasm = onnx.wasm;
  if (!wasm) {
    throw new Error("Local embedding runtime is unavailable in this page.");
  }
  env.allowLocalModels = true;
  env.allowRemoteModels = false;
  env.localModelPath = Browser.runtime.getURL(assets.directory);
  env.useBrowserCache = false;
  wasm.numThreads = 1;
  wasm.proxy = false;
  wasm.wasmPaths = {
    mjs: Browser.runtime.getURL(assets.runtime.mjs),
    wasm: Browser.runtime.getURL(assets.runtime.wasm),
  };
}

export async function embedText(text: string): Promise<number[]> {
  if (!modelPromise) {
    configureRuntime();
    modelPromise = loadEmbeddingModel(assets.id, "wasm").catch((error) => {
      modelPromise = undefined;
      throw error;
    });
  }
  const model = await modelPromise;
  const [embedding] = await model.embed([text]);
  return embedding;
}
