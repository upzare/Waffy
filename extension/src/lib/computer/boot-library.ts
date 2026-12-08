import assets from "./boot-assets.json";

export const kernelVersion = assets.release;
export const debian = assets.debian;

export const sdkPath = "/linux/unkernel/";
export const kernelPath = sdkPath + "unkernel.wasm";
export const unkernelReleaseUrl = (version: string) =>
  `https://github.com/pithings/unkernel/releases/tag/v${encodeURIComponent(version)}`;

export function bootFiles() {
  return {
    kernel: new URL(kernelPath, location.href).href,
    image: {
      url: new URL(`${sdkPath}${kernelVersion}/${debian.file}`, location.href).href,
      size: debian.size,
    },
  };
}
