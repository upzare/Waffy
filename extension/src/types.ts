import type { ComputerCommandLog } from "@/lib/computer/command-log";

export interface Conversation {
  id: string;
  title: string;
  timestamp: Date;
  messages: Message[];
}

export interface HeaderProps {
  currentConversationId: string | null;
  currentTitle: string;
  onNewChat: () => void;
}

export interface HeroProps {
  hidden: boolean;
  pinnedPrompts: string[];
  onPromptClick: (prompt: string) => void;
}

export interface PinnedPromptProps {
  text: string;
  onClick?: () => void;
}

export type StreamingState = "response" | "execution" | "output" | "interrupted";

export interface ChatContainerProps {
  hidden: boolean;
  conversationId: string | null;
  messages: Message[];
  streaming: StreamingState | null;
  streamingMessageId: string | null;
  isGenerating: boolean;
  statusText: string;
  toolActivityText: string | null;
  onRetryMessage: (assistantMessageId: string) => Promise<void>;
  onRevertMessage: (userMessageId: string) => Promise<void>;
}

export interface InputContainerProps {
  canSend: boolean;
  isGenerating: boolean;
  textareaRef: React.RefObject<HTMLTextAreaElement | null>;
  fileInputRef: React.RefObject<HTMLInputElement | null>;
  message: string;
  selectedText: string;
  files: File[];
  acceptedFileTypes: readonly string[];
  onShareFolder: () => void;
  sharingFolder: boolean;
  inputResetKey: number;
  features: FeatureFlags;
  skills: SkillSummary[];
  setMessage: React.Dispatch<React.SetStateAction<string>>;
  setFiles: React.Dispatch<React.SetStateAction<File[]>>;
  onDiscardSelection: () => void;
  onSendMessage: () => Promise<void>;
  onStopGeneration: () => void;
}

export interface HistorySidebarProps {
  currentConversationId: string | null;
  conversations: Conversation[];
  onSelectConversation: (id: string) => void;
  onRemoveConversation: (id: string) => void;
  locked?: boolean;
}

export type MessageMode = "chat" | "automate" | "computer";

export interface PageSource {
  mention: string;
  title: string;
  url: string;
  tabId: number;
  content: string;
}

export interface SkillSummary {
  id: string;
  revision: string;
  name: string;
  description: string;
  enabled: boolean;
}

export interface StoredSkill extends SkillSummary {
  instructions: string;
  originalFile: { name: string; base64: string };
}

export interface SkillMention extends Pick<SkillSummary, "id" | "revision" | "name"> {
  offset: number;
}

export interface Message {
  id: string;
  startedAt?: number;
  endedAt?: number;
  content: {
    text?: {
      prompt?: string;
      response?: string;
      execution?: string[];
      reasoning?: string[];
      output?: string;
    };
    selectedText?: string;
    pageSources?: string;
    commandOffset?: number;
    literalOffsets?: number[];
    skill?: SkillMention;
    files?: FileFormat[];
    task?: string;
    taskStatus?: string;
    computer?: ComputerCommandLog[];
  };
  mode?: MessageMode | "base"; // Older replies stored Chat as "base".
  aborted?: boolean;
}

export interface FileFormat {
  type: string;
  payload: { name: string; size: number; mimeType: string; content: string };
}

export interface DomMessage {
  type: string;
  name?: string;
  args?: Record<string, any>;
  dom?: string;
}

export type ToolsOverlayState = { visible: false } | { visible: true; side: "left" | "right" };

export interface ParticlesProps {
  quantity?: number;
  staticity?: number;
  ease?: number;
  refresh?: boolean;
}

export const MODALITIES = ["text", "image", "pdf", "audio", "video"] as const;
export type Modality = (typeof MODALITIES)[number];

export interface ModelCapabilities {
  input: Modality[];
  output: Modality[];
  limit?: { context?: number; input?: number; output?: number };
  reasoning: boolean;
  efforts: ReasoningEffort[];
  toggle: boolean;
  budget?: { min?: number; max?: number };
  toolCall: boolean;
  structuredOutput: boolean;
}

export interface CatalogModel extends ModelCapabilities {
  id: string;
  name: string;
}

export interface CustomApiConfig {
  baseUrl: string;
  model: CatalogModel;
  providerOptions: string;
}

export interface Settings {
  featureSearch: boolean;
  featureAutomation: boolean;
  featureMemory: boolean;
  analytics: boolean;
  pinnedPrompts: string[];
  models: Partial<Record<StageId, ModelConfig>>;
  customApi: CustomApiConfig;
}

export type FeatureFlags = Pick<Settings, "featureSearch" | "featureAutomation" | "featureMemory">;

export type ProviderId =
  "openai" | "anthropic" | "google" | "xai" | "groq" | "openrouter" | "browser-ai" | "custom" | "waffy";

export type StageId = "chat" | "computer" | "t1" | "t2" | "t3" | "step";

export type ReasoningEffort =
  "none" | "minimal" | "low" | "medium" | "high" | "xhigh" | "max" | "default";

export interface ModelConfig {
  provider: ProviderId;
  model: string;
  reasoning?: ReasoningEffort | "enabled" | number;
}

export interface ApiKeys {
  openai?: string;
  anthropic?: string;
  google?: string;
  xai?: string;
  groq?: string;
  openrouter?: string;
  custom?: string;
}

export interface AppSettings {
  settings: Settings;
  apiKeys: ApiKeys;
}
