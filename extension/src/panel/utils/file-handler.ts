import { base64ToBytes, bytesToBase64 } from "@/lib/helper";
import { getStageConfig } from "@/lib/llm/model";
import { getModelCapabilities, type ModelCatalog } from "@/lib/llm/model-catalog";
import type {
  FileFormat,
  MessageMode,
  Modality,
  ModelCapabilities,
  Settings,
  StageId,
} from "@/types";

const MAX_UPLOAD_SIZE = 5 * 1024 * 1024;
const DEFAULT_MODALITIES: Modality[] = ["text", "image"];
const MIME_TYPES = {
  text: ["text/plain", "text/markdown", "text/csv", "application/json"],
  image: ["image/jpeg", "image/png", "image/gif", "image/webp"],
  pdf: ["application/pdf"],
  audio: ["audio/mpeg", "audio/wav"],
  video: ["video/mp4", "video/webm", "video/quicktime", "video/mpeg"],
} satisfies Record<Modality, string[]>;

const MIME_BY_EXTENSION: Record<string, string> = {
  txt: "text/plain",
  md: "text/markdown",
  csv: "text/csv",
  json: "application/json",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  gif: "image/gif",
  webp: "image/webp",
  pdf: "application/pdf",
  mp3: "audio/mpeg",
  wav: "audio/wav",
  mp4: "video/mp4",
  webm: "video/webm",
  mov: "video/quicktime",
  mpeg: "video/mpeg",
};

export function getPromptFileTypes(
  mode: MessageMode,
  settings: Settings | undefined,
  catalog: ModelCatalog | undefined,
  browserModel?: ModelCapabilities
): string[] {
  const sources = { catalog, customModel: settings?.customApi.model, browserModel };
  const fileTypes = (stage: StageId) => {
    const config = getStageConfig(settings?.models, stage);
    const model = getModelCapabilities(config, sources);
    const input = model?.input ?? (config.provider === "browser-ai" ? [] : DEFAULT_MODALITIES);
    return input.flatMap((modality) => MIME_TYPES[modality]);
  };
  if (mode !== "automate") return fileTypes(mode);

  // Planning and execution both receive the original attachments.
  const executionTypes = fileTypes("t2");
  return fileTypes("t1").filter((type) => executionTypes.includes(type));
}

function attachmentMimeType(type: string, name: string): string {
  if (type === "audio/mp3") return "audio/mpeg";
  if (type === "audio/x-wav") return "audio/wav";
  if (type && type !== "application/octet-stream") return type;
  const dot = name.lastIndexOf(".");
  const extension = dot === -1 ? "" : name.slice(dot + 1).toLowerCase();
  return Object.hasOwn(MIME_BY_EXTENSION, extension) ? MIME_BY_EXTENSION[extension] : type;
}

type AttachmentInfo =
  Pick<File, "name" | "size" | "type"> | Pick<FileFormat["payload"], "name" | "size" | "mimeType">;

export function attachmentError(file: AttachmentInfo, acceptedFileTypes: readonly string[]) {
  const type = "mimeType" in file ? file.mimeType : file.type;
  if (!acceptedFileTypes.includes(attachmentMimeType(type, file.name))) {
    return `${file.name} isn’t supported by the selected model.`;
  }
  if (file.size > MAX_UPLOAD_SIZE) return `${file.name} exceeds the 5 MB upload limit.`;
}

export const fileHandler = async (fileList: File[]): Promise<FileFormat[]> => {
  const files: FileFormat[] = [];
  for (const file of fileList) {
    files.push({
      type: "file",
      payload: {
        name: file.name,
        size: file.size,
        mimeType: attachmentMimeType(file.type, file.name),
        content: bytesToBase64(new Uint8Array(await file.arrayBuffer())),
      },
    });
  }
  return files;
};

export const fileFormatsToFiles = (fileFormats: FileFormat[]): File[] =>
  fileFormats.map(
    (file) =>
      new File([base64ToBytes(file.payload.content)], file.payload.name, {
        type: file.payload.mimeType,
      })
  );
