import type { WorkerKernel } from "unkernel/web";
import { unkernel } from "./sdk";
import type { DiskOperation } from "./disk-worker";

function missing(error: unknown) {
  return error instanceof DOMException && error.name === "NotFoundError";
}

async function readFile(name: string) {
  const folder = await navigator.storage.getDirectory();
  try {
    return await (await folder.getFileHandle(name)).getFile();
  } catch (error) {
    if (!missing(error)) throw error;
  }
}

async function writeFile(name: string, contents: string) {
  const folder = await navigator.storage.getDirectory();
  const file = await folder.getFileHandle(name, { create: true });
  const writer = await file.createWritable();
  try {
    await writer.write(contents);
    await writer.close();
  } catch (error) {
    await writer.abort().catch(() => {});
    throw error;
  }
}

function diskTask(operation: DiskOperation): Promise<Blob | undefined> {
  const worker = new Worker(new URL("./disk-worker.ts", import.meta.url), { type: "module" });
  return new Promise<Blob | undefined>((resolve, reject) => {
    worker.onmessage = ({ data }) => {
      if (data.error) reject(new Error(data.error));
      else resolve(data.value);
    };
    worker.onerror = (error) => reject(new Error(error.message || "Disk worker did not start."));
    worker.onmessageerror = () =>
      reject(new Error("The disk worker returned an unreadable result."));
    worker.postMessage(operation);
  }).finally(() => worker.terminate());
}

export class ComputerStorage {
  constructor(readonly disk: string) {}

  async activeDisk() {
    const saved = await readFile(this.disk + "-active-disk");
    const alternate = this.disk + "-import";
    return (await saved?.text()) === alternate ? alternate : this.disk;
  }

  async diskInfo(vm?: WorkerKernel) {
    const sdk = await unkernel();
    const [name, estimate] = await Promise.all([this.activeDisk(), navigator.storage.estimate()]);
    const info = await sdk.dataDiskInfo({ name, backend: "opfs", bytes: true });
    const attached = vm?.disks[0];
    return {
      exists: info.exists,
      bytes: info.bytes,
      size: attached?.size ?? info.size,
      usage: estimate.usage,
      quota: estimate.quota,
      attached: Boolean(attached),
    };
  }

  async export(vm?: WorkerKernel) {
    if (vm?.disks[0]) {
      if (!(await vm.sync({ timeout: 10_000 })))
        throw new Error("The guest did not confirm its disk was synced.");
      return (await unkernel()).gzipBlob((await vm.exportDisk(0)).parts);
    }
    return (await diskTask({ type: "export", disk: await this.activeDisk() }))!;
  }

  async import(file: Blob) {
    const sdk = await unkernel();
    const old = await this.activeDisk();
    const disk = old === this.disk ? this.disk + "-import" : this.disk;
    await sdk.resetDataDisk({ backend: "opfs", name: disk });
    await diskTask({ type: "import", disk, file });
    await writeFile(this.disk + "-active-disk", disk);
    await sdk.resetDataDisk({ backend: "opfs", name: old }).catch(() => {});
  }

  async reset() {
    const sdk = await unkernel();
    await sdk.resetDataDisk({ backend: "opfs", name: await this.activeDisk() });
  }
}
