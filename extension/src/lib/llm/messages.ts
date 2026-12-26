import type { FilePart, ModelMessage, TextPart } from "ai";
import type { FileFormat, Message, StoredSkill } from "@/types";
import { escapeXml } from "@/lib/utils";
import { parsePageSources } from "@/panel/utils/page-mentions";
import { skillMentionSpan } from "@/panel/utils/skill-mentions";
import { findSlashCommand, storedCommandOffset } from "@/panel/utils/slash-commands";

export function buildUserMessagePrompt(message: Message, reply?: Message) {
  const { text, selectedText, pageSources, skill } = message.content;
  const prompt = text?.prompt ?? "";
  const commandOffset = storedCommandOffset(message, reply);
  const controls = [findSlashCommand(prompt, commandOffset), skillMentionSpan(prompt, skill)]
    .filter((span) => span !== undefined)
    .sort((a, b) => b.start - a.start);

  let userMessage = prompt;
  for (const { start, end } of controls) {
    const before = userMessage.slice(0, start);
    const after = userMessage.slice(end);
    userMessage = before.trim()
      ? before + after.replace(/^ /, "")
      : after.replace(/^(?:\r?\n| )/, "");
  }

  const context: string[] = [];
  if (selectedText) context.push(`<selected_text>\n${escapeXml(selectedText)}\n</selected_text>`);

  const sources: string[] = [];
  const seen = new Set<number>();
  for (const page of parsePageSources(pageSources)) {
    if (seen.has(page.tabId)) continue;
    seen.add(page.tabId);
    sources.push(
      `<page mention="${escapeXml(page.mention)}" title="${escapeXml(page.title)}" url="${escapeXml(page.url)}">\n${escapeXml(page.content)}\n</page>`
    );
  }
  if (sources.length) context.push(`<page_sources>\n${sources.join("\n")}\n</page_sources>`);

  return context.length
    ? [`<user_message>\n${escapeXml(userMessage)}\n</user_message>`, ...context].join("\n")
    : userMessage;
}

function messageContent(text: string, files?: FileFormat[]): (TextPart | FilePart)[] {
  const content: (TextPart | FilePart)[] = [];
  if (text) content.push({ type: "text", text });
  for (const { payload } of files ?? []) {
    if (!payload) continue;
    content.push({
      type: "file",
      data: `data:${payload.mimeType};base64,${payload.content}`,
      mediaType: payload.mimeType,
      filename: payload.name,
    });
  }
  return content;
}

function assistantHistory(text: Message["content"]["text"]): string {
  const response = text?.response;
  const reasoning = text?.reasoning?.join("\n");
  const output = text?.output;
  // Readable reasoning travels as assistant text so history also works after switching providers.
  return [
    response && `<|MODEL_RESPONSE|>\n${response}`,
    reasoning && `<|MODEL_REASONING|>\n${reasoning}`,
    output && `<|TASK_OUTPUT|>\n${output}`,
  ]
    .filter(Boolean)
    .join("\n\n");
}

export function withSkillInstructions(
  messages: ModelMessage[],
  { name, instructions }: Pick<StoredSkill, "name" | "instructions">
): ModelMessage[] {
  const userMessage = messages.at(-1);
  if (userMessage?.role !== "user") throw new Error("A skill requires a user message.");
  const content =
    typeof userMessage.content === "string"
      ? messageContent(userMessage.content)
      : userMessage.content;
  return [
    ...messages.slice(0, -1),
    {
      role: "user",
      content: [...content, { type: "text", text: `Selected skill ($${name})\n\n${instructions}` }],
    },
  ];
}

export function buildConversationMessages(
  prompt: string,
  files: FileFormat[],
  conversation: Message[]
): ModelMessage[] {
  const messages: ModelMessage[] = [];
  for (const [index, message] of conversation.entries()) {
    const { text, files } = message.content;
    if (message.id.startsWith("user-")) {
      const content = messageContent(
        buildUserMessagePrompt(message, conversation[index + 1]),
        files
      );
      if (content.length) messages.push({ role: "user", content });
    } else if (message.id.startsWith("assistant-")) {
      const content = messageContent(assistantHistory(text), files);
      if (content.length) messages.push({ role: "assistant", content });
    }
  }
  messages.push({ role: "user", content: messageContent(prompt, files) });
  return messages;
}

export function buildExecutionMessages(
  prompt: string,
  files: FileFormat[],
  conversation: Message[]
): ModelMessage[] {
  const messages: ModelMessage[] = [];
  let pendingFiles: FileFormat[] = [];
  for (const message of conversation) {
    const { text, files, task } = message.content;
    if (message.id.startsWith("user-")) {
      pendingFiles = files ?? [];
    } else if (message.id.startsWith("assistant-")) {
      if (task) {
        const history = assistantHistory(text);
        if (history) {
          messages.push(
            { role: "user", content: messageContent(task, pendingFiles) },
            { role: "assistant", content: messageContent(history, files) }
          );
        }
      }
      pendingFiles = [];
    }
  }
  messages.push({ role: "user", content: messageContent(prompt, files) });
  return messages;
}

export function buildTaskOutputMessages(task: string, executionReport: string): ModelMessage[] {
  return [
    {
      role: "user",
      content: [{ type: "text", text: `**Task:**\n${task}\n\n**Output:**\n${executionReport}` }],
    },
  ];
}
