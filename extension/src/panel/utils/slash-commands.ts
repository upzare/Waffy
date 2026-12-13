import type { FeatureFlags, Message, MessageMode } from "@/types";
import { isModeEnabled } from "@/lib/features";

export const NO_SLASH_COMMAND = -1;
export const SLASH_MARKUP = "/[__display__](__id__)";
type PromptCommand = { value: MessageMode; start: number; end: number };

const SLASH_COMMANDS: { value: MessageMode; description: string }[] = [
  { value: "chat", description: "Ask Questions and Chat" },
  { value: "automate", description: "Run Browser Automation" },
  { value: "computer", description: "Work in Waffy's Computer" },
];

const COMMAND_NAMES = SLASH_COMMANDS.map(({ value }) => value).join("|");
const COMMAND_PATTERN = new RegExp(`^/(${COMMAND_NAMES})`, "i");
export const SLASH_MARKUP_PATTERN = new RegExp(`/\\[(${COMMAND_NAMES})\\]\\(\\1\\)`, "gi");

export const getSlashCommands = (flags: FeatureFlags) =>
  SLASH_COMMANDS.filter(({ value }) => isModeEnabled(value, flags));

export function findSlashCommand(prompt: string, offset?: number): PromptCommand | undefined {
  const start = offset ?? prompt.length - prompt.trimStart().length;
  if (!Number.isInteger(start) || start < 0 || start >= prompt.length) return;
  const match = COMMAND_PATTERN.exec(prompt.slice(start));
  if (!match) return;
  const end = start + match[0].length;
  if (offset === undefined && end < prompt.length && !/\s/.test(prompt[end])) return;
  return { value: match[1].toLowerCase() as MessageMode, start, end };
}

export function storedReplyMode(
  messages: readonly Message[],
  index = messages.findLastIndex(({ id }) => id.startsWith("assistant-"))
): MessageMode {
  const reply = messages[index];
  if (!reply) return "chat";
  if (reply.mode) {
    return SLASH_COMMANDS.find(({ value }) => value === reply.mode)?.value ?? "chat";
  }
  const prompt = messages[index - 1]?.content;
  return findSlashCommand(prompt?.text?.prompt ?? "", prompt?.commandOffset)?.value ?? "chat";
}

export function storedCommandOffset(message: Message, reply?: Message): number | undefined {
  const { commandOffset, text } = message.content;
  if (commandOffset !== undefined || !reply?.mode) return commandOffset;

  // Older conversations only stored the selected mode on the assistant reply.
  const command = `/${reply.mode}`;
  for (const token of (text?.prompt ?? "").matchAll(/\S+/g)) {
    if (token[0].toLowerCase() === command) return token.index;
  }
  return NO_SLASH_COMMAND;
}
