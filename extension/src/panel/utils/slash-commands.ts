import type { FeatureFlags, Message, MessageMode } from "@/types";
import { isModeEnabled } from "@/lib/features";

export type SlashCommand = Exclude<MessageMode, "base">;
export const NO_SLASH_COMMAND = -1;
export const SLASH_MARKUP = "/[__display__](__id__)";
type PromptCommand = { value: SlashCommand; start: number; end: number };

const SLASH_COMMANDS: { value: SlashCommand; description: string }[] = [
  { value: "search", description: "Search the web and answer" },
  { value: "research", description: "Deep research from the page" },
  { value: "automate", description: "Run browser automation" },
  { value: "computer", description: "Work in Waffy's computer" },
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
  return { value: match[1].toLowerCase() as SlashCommand, start, end };
}

export function storedCommandOffset(message: Message, reply?: Message): number | undefined {
  const { commandOffset, text } = message.content;
  if (commandOffset !== undefined || !reply?.mode || reply.mode === "base") return commandOffset;
  // Older conversations only stored the selected mode on the assistant reply.
  for (const token of (text?.prompt ?? "").matchAll(/\S+/g)) {
    if (token[0].toLowerCase() === `/${reply.mode}`) return token.index;
  }
}

export function normalizeStoredComputerCommand(message: Message): Message {
  const { text, commandOffset, literalOffsets, skill } = message.content;
  if (!message.id.startsWith("user-") || !text?.prompt) return message;

  // The old composer saved selected /computer chips as raw markup.
  const replacements: { start: number; removed: number }[] = [];
  const prompt = text.prompt.replace(
    SLASH_MARKUP_PATTERN,
    (markup, name: string, start: number) => {
      if (name.toLowerCase() !== "computer" || literalOffsets?.includes(start)) return markup;
      const command = `/${name}`;
      replacements.push({ start, removed: markup.length - command.length });
      return command;
    }
  );
  if (!replacements.length) return message;

  const displayOffset = (offset: number) =>
    offset -
    replacements.reduce((total, { start, removed }) => total + (start < offset ? removed : 0), 0);
  return {
    ...message,
    content: {
      ...message.content,
      text: { ...text, prompt },
      commandOffset:
        commandOffset === undefined || commandOffset === NO_SLASH_COMMAND
          ? replacements[0].start
          : displayOffset(commandOffset),
      ...(literalOffsets && { literalOffsets: literalOffsets.map(displayOffset) }),
      ...(skill && { skill: { ...skill, offset: displayOffset(skill.offset) } }),
    },
  };
}
