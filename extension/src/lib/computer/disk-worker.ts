import { errorMessage } from "@/lib/errors";
import { kernelPath } from "./boot-library";
import { unkernel } from "./sdk";

export type DiskOperation = { disk: string } & (
  { type: "export" } | { type: "import"; file: Blob }
);

async function execute(operation: DiskOperation) {
  const sdk = await unkernel();
  const disk = { backend: "opfs", name: operation.disk } as const;
  if (operation.type === "import") {
    await sdk.importDataDisk(await operation.file.arrayBuffer(), disk);
    return;
  }
  const info = await sdk.dataDiskInfo(disk);
  if (!info.complete) throw new Error("Start the computer once to create a data disk.");
  const module = await sdk.loadKernelModule(new URL(kernelPath, self.location.href).href);
  const template = sdk.bundledBoot(module).datadisk;
  if (!template) throw new Error("The packaged kernel has no disk template.");
  const opened = await sdk.openDataDisk({ ...disk, template });
  try {
    return await sdk.gzipBlob((await opened.exportParts()).parts);
  } finally {
    opened.close();
  }
}

self.addEventListener("message", ({ data }: MessageEvent<DiskOperation>) => {
  void execute(data).then(
    (value) => self.postMessage({ value }),
    (error) => self.postMessage({ error: errorMessage(error) })
  );
});
