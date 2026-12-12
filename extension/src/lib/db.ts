import Dexie, { liveQuery, type EntityTable } from "dexie";
import type { Conversation, Message, StoredSkill } from "@/types";
import { interruptComputerCommandLog, type ComputerCommandLog } from "./computer/command-log";
import type { ComputerCommandTarget } from "./computer/protocol";
import type { SharedFolderHandle } from "./computer/shared-folder";

export interface StoredMemory {
  id: string;
  content: string;
  embedding: number[];
  createdAt: Date;
  updatedAt: Date;
}

class WaffyDB extends Dexie {
  conversations!: EntityTable<Conversation, "id">;
  memories!: EntityTable<StoredMemory, "id">;
  skills!: EntityTable<StoredSkill, "id">;
  sharedFolders!: EntityTable<{ id: string; directory: SharedFolderHandle }, "id">;

  constructor() {
    super("WaffyDB");
    this.version(1).stores({
      conversations: "id, timestamp",
    });
    this.version(2).stores({
      memories: "id",
    });
    this.version(3).stores({
      skills: "id, &name",
    });
    this.version(4).stores({
      sharedFolders: "id",
    });
  }
}

export const db = new WaffyDB();

export function listConversations(): Promise<Conversation[]> {
  return db.conversations.orderBy("timestamp").reverse().toArray();
}

export function getConversation(id: string): Promise<Conversation | undefined> {
  return db.conversations.get(id);
}

export function createConversation(id: string): Promise<string> {
  return db.conversations.add({
    id,
    title: "New Chat",
    timestamp: new Date(),
    messages: [],
  });
}

export function updateConversationMessages(id: string, messages: Message[]): Promise<number> {
  const timestamp = new Date();
  if (!messages.some(({ mode, content }) => mode === "computer" || content.computer?.length)) {
    return db.conversations.update(id, { messages, timestamp });
  }

  return db.conversations
    .where("id")
    .equals(id)
    .modify((conversation) => {
      // The VM host writes command output independently of the streaming reply.
      const stored = new Map(
        conversation.messages.map(({ id, content }) => [id, content.computer])
      );
      conversation.messages = messages.map((message) => {
        const saved = stored.get(message.id);
        const pending = message.content.computer;
        // An explicit empty array clears the commands when the user retries a reply.
        if (!saved?.length || pending?.length === 0) return message;
        const ids = new Set(saved.map(({ job }) => job.id));
        return {
          ...message,
          content: {
            ...message.content,
            computer: [...saved, ...(pending ?? []).filter(({ job }) => !ids.has(job.id))],
          },
        };
      });
      conversation.timestamp = timestamp;
    });
}

export function saveComputerCommandLog(
  { conversationId, messageId }: ComputerCommandTarget,
  command: ComputerCommandLog,
  append = false
): Promise<number> {
  return db.conversations
    .where("id")
    .equals(conversationId)
    .modify(({ messages }) => {
      const content = messages.find(({ id }) => id === messageId)?.content;
      if (!content) return false;
      const commands = content.computer ?? [];
      const index = commands.findIndex(({ job }) => job.id === command.job.id);
      if (append) {
        if (index < 0) content.computer = [...commands, command];
      } else {
        if (index < 0) return false;
        commands[index] = command;
      }
    });
}

export function interruptSavedComputerCommands() {
  return db.conversations.toCollection().modify(({ messages }) => {
    let changed = false;
    for (const { content } of messages) {
      for (const command of content.computer ?? []) {
        if (interruptComputerCommandLog(command)) changed = true;
      }
    }
    if (!changed) return false;
  });
}

export function updateConversationTitle(id: string, title: string): Promise<number> {
  return db.conversations.update(id, { title });
}

export function deleteConversation(id: string): Promise<void> {
  return db.conversations.delete(id);
}

export function observeConversations() {
  return liveQuery(() => listConversations());
}
