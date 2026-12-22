import React, { useState, useRef, useEffect, useEffectEvent } from "react";
import ReactDOM from "react-dom/client";
import { v4 as uuid4 } from "uuid";
import toast, { Toaster } from "react-hot-toast";
import Browser from "webextension-polyfill";
import { APICallError, UnsupportedFunctionalityError, type ModelMessage } from "ai";
import { ErrorReportingProvider, useErrorReporting } from "@/components/notices";
import { RunningCommands } from "./components/commands-container";
import { ComputerMenu } from "./components/computer-menu";
import { SharedFolder } from "./components/shared-folder";
import { ErrorContainer } from "./components/error-container";
import Header from "./components/header";
import ChatContainer from "./components/chat-container";
import InputContainer from "./components/input-container";
import {
  findSlashCommand,
  NO_SLASH_COMMAND,
  storedCommandOffset,
  storedReplyMode,
} from "./utils/slash-commands";
import {
  displayToMarkup,
  fetchPageContent,
  readComposerText,
  parsePageMentionsFromMarkup,
  parsePageSources,
  selectedCommandOffset,
  selectedSkillMentions,
  rebindStoredPages,
  toWindowPages,
} from "./utils/page-mentions";
import { findTypedSkill } from "./utils/skill-mentions";
import { encodeLiteralText, maskLiteralControls } from "./utils/literal-text";
import { registerWritingMessages } from "./utils/writing";
import {
  attachmentError,
  fileHandler,
  fileFormatsToFiles,
  getPromptFileTypes,
} from "./utils/file-handler";
import {
  ACTIONS,
  base64ToBytes,
  getActiveTab,
  getCurrentWindowTabs,
  type RuntimeMessage,
  type CapturePayload,
} from "@/lib/helper";
import { getAppSettings, DEFAULT_PINNED_PROMPTS } from "@/lib/client";
import { useComputerRecord } from "@/lib/computer/hooks";
import { useSharedFolder } from "./hooks/use-shared-folder";
import { computerCommandsPath } from "@/lib/computer/protocol";
import {
  ASK_SELECTION_ACTION,
  listenForPanelActions,
  type PanelAction,
} from "@/lib/panel-actions";
import { DEFAULT_FEATURES, getFeatureFlags, isModeEnabled, MODE_LABELS } from "@/lib/features";
import {
  observeConversations,
  createConversation,
  getConversation,
  updateConversationMessages,
  updateConversationTitle,
  deleteConversation,
} from "@/lib/db";
import { findSkillByName, observeSkills, readSelectedSkill } from "@/lib/skills/storage";
import { loadBrowserAIInfo } from "@/lib/llm/browser-ai";
import { getStageConfig } from "@/lib/llm/model";
import { loadModelCatalog } from "@/lib/llm/model-catalog";
import { modelNotices } from "@/lib/llm/model-notices";
import { generateTitle } from "@/lib/llm/generate";
import {
  buildConversationMessages,
  buildExecutionMessages,
  buildTaskOutputMessages,
  buildUserMessagePrompt,
} from "@/lib/llm/messages";
import { extractAutomationPlan } from "@/lib/llm/prompts";
import { streamResponse } from "@/lib/llm/stream";
import type { StreamMode } from "@/lib/llm/modes";
import type { TaskStatus } from "@/lib/llm/tools/automate";
import { errorMessage, USER_INTERRUPTED_MESSAGE } from "@/lib/errors";
import { initAnalytics } from "@/lib/posthog";
import { useAppNotices } from "@/lib/use-app-notices";
import { readProfile } from "@/lib/auth";
import HistorySidebar from "./components/history-sidebar";
import WorkingDialog from "./components/working-dialog";
import Hero from "./components/hero";
import Particles from "./components/particles";
import Loader from "./components/loader";
import type {
  Message,
  MessageMode,
  Conversation,
  AppSettings,
  StreamingState,
  FileFormat,
  PageSource,
  SkillMention,
  SkillSummary,
  StageId,
  StoredSkill,
} from "../types";
import "@/stylesheets/globals.css";

type PanelView = "loading" | "home" | "chat";
type MessageText = NonNullable<Message["content"]["text"]>;
type DraftSelection = { text: string };

const RESPONSE_DISPLAY = { status: "GENERATING", stream: "response" } as const;
const STAGE_DISPLAY = {
  chat: RESPONSE_DISPLAY,
  computer: RESPONSE_DISPLAY,
  t1: RESPONSE_DISPLAY,
  t2: { status: "EXECUTING", stream: "execution" },
  t3: { status: "FINALIZING", stream: "output" },
} satisfies Record<StreamMode, { status: string; stream: StreamingState }>;

const modelStagesForMode = (mode: MessageMode): readonly StageId[] =>
  mode === "automate" ? ["t1", "t2", "t3"] : [mode];

function readPromptControls(markup: string, history: readonly Message[]) {
  const { text: displayPrompt, literalOffsets } = readComposerText(markup);
  const promptControlsText = maskLiteralControls(displayPrompt, literalOffsets);
  const command = findSlashCommand(promptControlsText, selectedCommandOffset(markup));
  const mode = command?.value ?? storedReplyMode(history);
  return { displayPrompt, literalOffsets, promptControlsText, command, mode };
}

const App = () => {
  const { errors, reportErrors } = useErrorReporting();
  const [messages, renderMessages] = useState<Message[]>([]);
  const messagesRef = useRef(messages);
  const [panelView, setPanelView] = useState<PanelView>("loading");
  const [showWorkingDialog, setShowWorkingDialog] = useState(false);
  const [statusText, setStatusText] = useState("");
  const [toolActivityText, setToolActivityText] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  const [draftSelections, setDraftSelections] = useState<DraftSelection[]>([]);
  const [files, setFiles] = useState<File[]>([]);
  const [streaming, setStreaming] = useState<StreamingState | null>(null);
  const [streamingMessageId, setStreamingMessageId] = useState<string | null>(null);
  const isGenerating = streamingMessageId !== null;
  const [appSettings, setAppSettings] = useState<AppSettings>();
  const hasSettings = appSettings !== undefined;
  const computerRecord = useComputerRecord();
  const sharedFolder = useSharedFolder();
  const composerMode = readPromptControls(message, messages).mode;
  const { notices, computer, catalogState, browserAI, setBrowserAI } = useAppNotices(
    appSettings,
    computerRecord,
    { stages: modelStagesForMode(composerMode) }
  );
  const [skills, setSkills] = useState<SkillSummary[]>([]);

  const features = appSettings ? getFeatureFlags(appSettings.settings) : DEFAULT_FEATURES;
  const pinnedPrompts = appSettings?.settings.pinnedPrompts ?? DEFAULT_PINNED_PROMPTS;
  const acceptedFileTypes = getPromptFileTypes(
    composerMode,
    appSettings?.settings,
    catalogState.catalog,
    browserAI?.capabilities
  );

  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [currentTitle, setCurrentTitle] = useState("New Chat");
  const [inputResetKey, setInputResetKey] = useState(0);

  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const abortControllerRef = useRef<AbortController>(null);
  const generationLockRef = useRef(false);
  const conversationIdRef = useRef<string>(null);
  const assistantIdRef = useRef<string>(null);

  const handlePanelAction = useEffectEvent(async (action: PanelAction) => {
    if (action.type === ASK_SELECTION_ACTION) {
      const selection = { text: action.text };
      setDraftSelections((current) => [...current, selection]);
      return;
    }

    await handleSummarizePage(action.tabId).catch(() => {
      toast.error("Couldn't read the page to summarize.");
    });
  });

  const attachCapture = useEffectEvent((payload: CapturePayload) => {
    const file = new File([base64ToBytes(payload.content)], payload.name || "page-capture.jpg", {
      type: payload.mimeType,
    });
    const error = attachmentError(file, acceptedFileTypes);
    if (error) toast.error(error);
    else setFiles((current) => [...current, file]);
  });

  useEffect(() => {
    const conversationSubscription = observeConversations().subscribe({
      next: setConversations,
      error: () => toast.error("Couldn't load your conversations."),
    });
    const skillSubscription = observeSkills().subscribe({
      next: (storedSkills) => {
        setSkills(
          storedSkills
            .filter((skill) => skill.enabled)
            .map(({ instructions, originalFile, ...summary }) => summary)
        );
        reportErrors("skills-load");
      },
      error: () => {
        setSkills([]);
        reportErrors("skills-load", ["Couldn't load your skills."]);
      },
    });

    let settingsRevision = 0;
    const loadSettings = async () => {
      const request = ++settingsRevision;
      try {
        const saved = await getAppSettings();
        if (request !== settingsRevision) return;
        setAppSettings(saved);
        reportErrors("settings-load");
      } catch {
        if (request !== settingsRevision) return;
        reportErrors("settings-load", ["Couldn't load extension settings."]);
        setPanelView((current) => (current === "loading" ? "home" : current));
      }
    };
    const onSettingsChange = (changes: Record<string, chrome.storage.StorageChange>) => {
      if (changes.settings || changes.apiKeys) void loadSettings();
    };
    chrome.storage.local.onChanged.addListener(onSettingsChange);
    void loadSettings();

    const onCapture = (request: unknown) => {
      const { action, windowId, payload } = (request ?? {}) as RuntimeMessage<CapturePayload>;
      if (action !== ACTIONS.attachCapture || windowId == null || !payload?.content || !payload.mimeType) {
        return;
      }
      void Browser.windows
        .getCurrent()
        .then(({ id }) => {
          if (id === windowId) attachCapture(payload);
        })
        .catch(() => toast.error("Couldn't attach the screenshot."));
    };
    Browser.runtime.onMessage.addListener(onCapture);
    const stopWritingMessages = registerWritingMessages((text) => {
      const captured = encodeLiteralText(text.replace(/\r\n?/g, "\n"));
      setMessage((current) => (current ? `${current}\n\n${captured}` : captured));
      setInputResetKey((key) => key + 1);
    });

    return () => {
      settingsRevision++;
      chrome.storage.local.onChanged.removeListener(onSettingsChange);
      abortControllerRef.current?.abort();
      conversationSubscription.unsubscribe();
      skillSubscription.unsubscribe();
      Browser.runtime.onMessage.removeListener(onCapture);
      stopWritingMessages();
    };
  }, [reportErrors]);

  useEffect(() => {
    void initAnalytics();
  }, []);

  useEffect(() => {
    if (!hasSettings) return;
    setPanelView((current) => (current === "loading" ? "home" : current));
    return listenForPanelActions(
      (action) => handlePanelAction(action),
      () => toast.error("Couldn't load the pending Waffy action.")
    );
  }, [hasSettings]);

  const replaceMessages = (next: Message[]) => {
    messagesRef.current = next;
    renderMessages(next);
  };

  const generateConversationTitle = async (id: string, prompt: string, settings: AppSettings) => {
    const title = await generateTitle(prompt, settings);
    await updateConversationTitle(id, title);
    if (conversationIdRef.current === id) setCurrentTitle(title);
  };

  const persistMessages = async () => {
    const id = conversationIdRef.current;
    if (id) await updateConversationMessages(id, messagesRef.current);
  };

  const updateAssistantMessage = (patch: (msg: Message) => Message, persist = false) => {
    const current = messagesRef.current;
    const index = current.findLastIndex(({ id }) => id === assistantIdRef.current);
    if (index < 0) return;
    replaceMessages(current.with(index, patch(current[index])));
    if (persist) return persistMessages();
  };

  const updateAssistantText = (patch: (text: MessageText) => Partial<MessageText>, persist = false) =>
    updateAssistantMessage((msg) => {
      const text = msg.content.text ?? {};
      return { ...msg, content: { ...msg.content, text: { ...text, ...patch(text) } } };
    }, persist);

  const assertNotAborted = () => abortControllerRef.current?.signal.throwIfAborted();

  const showError = (error: unknown) => reportErrors("chat-response", [error]);

  const generateResponse = async (
    mode: StreamMode,
    messages: ModelMessage[],
    settings: AppSettings,
    options?: { toolsContext?: Record<string, object>; skill?: StoredSkill }
  ) => {
    const abortSignal = abortControllerRef.current!.signal;
    abortSignal.throwIfAborted();
    const conversationId = conversationIdRef.current;
    const assistantId = assistantIdRef.current;
    const { status, stream } = STAGE_DISPLAY[mode];
    setStatusText(status);
    setStreaming(stream);

    let text = "";
    try {
      for await (const event of streamResponse({
        mode,
        messages,
        settings,
        abortSignal,
        ...options,
        onReasoning: (block) =>
          updateAssistantText(({ reasoning = [] }) => ({ reasoning: [...reasoning, block] }), true),
        onToolActivity: setToolActivityText,
        onMcpUnavailable: (message) => toast.error(message),
        isFolderShared: sharedFolder.isMounted,
        computerCommandTracker:
          mode === "computer" && conversationId && assistantId
            ? {
              target: { conversationId, messageId: assistantId },
              onCommand(command) {
                updateAssistantMessage((msg) => ({
                  ...msg,
                  content: { ...msg.content, computer: [...(msg.content.computer ?? []), command] },
                }));
              },
            }
            : undefined,
      })) {
        switch (event.type) {
          case "text.stream":
            if (stream === "execution") break;
            text += event.text;
            updateAssistantText(() => ({ [stream]: text }));
            break;
          case "execution.step":
            await updateAssistantText(
              ({ execution = [] }) => ({ execution: [...execution, event.label] }),
              true
            );
            break;
          case "response.completed":
            if (text) await persistMessages();
            abortSignal.throwIfAborted();
            return event.finalText;
        }
      }
      abortSignal.throwIfAborted();
      throw new Error("The model finished without a response.");
    } finally {
      setToolActivityText(null);
      setStreaming((current) => (current === "interrupted" ? current : null));
    }
  };

  const executeBrowserTask = async (
    tabId: number,
    task: string,
    promptFiles: FileFormat[],
    conversationMessages: Message[],
    settings: AppSettings,
    skill?: StoredSkill
  ) =>
    navigator.locks.request("waffy-browser-automation", { ifAvailable: true }, async (lock) => {
      if (!lock) throw new Error("Another Waffy window is running browser automation.");
      assertNotAborted();
      setStatusText("EXECUTING");
      try {
        const session = (await Browser.runtime.sendMessage({
          action: ACTIONS.startSession,
          tabId,
        })) as { status: string; value?: string };
        if (session?.status !== "success")
          throw new Error(session?.value ?? "Could not start browser automation.");
        assertNotAborted();
        return await generateResponse(
          "t2",
          buildExecutionMessages(task, promptFiles, conversationMessages),
          settings,
          { skill }
        );
      } finally {
        await Browser.runtime.sendMessage({ action: ACTIONS.stopSession });
      }
    });

  const automateRequest = async (
    promptText: string,
    promptFiles: FileFormat[],
    conversationMessages: Message[],
    settings: AppSettings,
    skill?: StoredSkill
  ) => {
    assertNotAborted();
    setStatusText("GENERATING");

    const tab = await getActiveTab();
    const finalText = await generateResponse(
      "t1",
      buildConversationMessages(promptText, promptFiles, conversationMessages),
      settings,
      { skill }
    );
    const task = extractAutomationPlan(finalText);
    if (!task) return;
    if (tab?.id == null) throw new Error("No active tab found for automation.");
    await updateAssistantMessage((msg) => ({ ...msg, content: { ...msg.content, task } }), true);
    assertNotAborted();

    const executionResponse = await executeBrowserTask(
      tab.id,
      task,
      promptFiles,
      conversationMessages,
      settings,
      skill
    );
    await generateResponse("t3", buildTaskOutputMessages(task, executionResponse), settings, {
      skill,
      toolsContext: {
        reportStatus: {
          onTaskStatus: (taskStatus: TaskStatus) => {
            updateAssistantMessage((msg) => ({
              ...msg,
              content: { ...msg.content, taskStatus },
            }));
          },
        },
      },
    });
  };

  const sendMessage = async ({
    promptText,
    mode,
    userMessage,
    assistantId,
    retryIndex,
    onSaved,
  }: {
    promptText: string;
    mode: MessageMode;
    userMessage: Message;
    assistantId: string;
    retryIndex?: number;
    onSaved?: () => void;
  }) => {
    const { files: promptFiles = [], skill } = userMessage.content;
    let activeSkill: StoredSkill | undefined;
    if (skill) {
      try {
        activeSkill = await readSelectedSkill(skill);
      } catch (error) {
        toast.error(errorMessage(error));
        return;
      }
    }

    const settings = await getAppSettings();
    if (!isModeEnabled(mode, getFeatureFlags(settings.settings))) {
      toast.error(`Enable ${MODE_LABELS[mode] ?? mode} in extension settings.`);
      return;
    }
    const stages = modelStagesForMode(mode);
    const { models } = settings.settings;
    const providers = stages.map((stage) => getStageConfig(models, stage).provider);
    const signedIn = !providers.includes("waffy") || !!(await readProfile());
    const [latestBrowserAI, latestCatalog] = await Promise.all([
      providers.includes("browser-ai") ? loadBrowserAIInfo() : undefined,
      loadModelCatalog(signedIn ? providers : providers.filter((id) => id !== "waffy")),
    ]);
    if (latestBrowserAI) setBrowserAI(latestBrowserAI);
    const [issue] = modelNotices(settings, latestBrowserAI, {
      stages,
      catalog: latestCatalog,
      signedIn,
    });
    if (issue) {
      toast.error(issue.message);
      return;
    }

    if (promptFiles.length) {
      const types = getPromptFileTypes(
        mode,
        settings.settings,
        latestCatalog,
        latestBrowserAI?.capabilities
      );
      const errors = promptFiles.flatMap(({ payload }) => {
        const error = attachmentError(payload, types);
        return error ? [error] : [];
      });
      if (errors.length) {
        for (const error of errors) toast.error(error);
        return;
      }
    }

    const existingId = conversationIdRef.current;
    const conversationId = existingId ?? uuid4();
    await navigator.locks.request(
      `waffy-conversation-${conversationId}`,
      { ifAvailable: true },
      async (lock) => {
        if (!lock) {
          toast.error("This conversation is already running in another Waffy window.");
          return;
        }
        let currentMessages = messagesRef.current;
        if (existingId) {
          const saved = await getConversation(existingId);
          if (!saved) throw new Error("This conversation has been deleted.");
          const changed =
            saved.messages.length !== currentMessages.length ||
            saved.messages.some((entry, index) => {
              const previous = currentMessages[index];
              return entry.id !== previous.id || !!entry.aborted !== !!previous.aborted;
            });
          if (changed) {
            replaceMessages(saved.messages);
            toast.error(
              "This conversation changed in another Waffy window. Try again with the latest messages."
            );
            return;
          }
          currentMessages = saved.messages;
        }

        const retrying = retryIndex !== undefined;
        const history = retrying ? currentMessages.slice(0, retryIndex - 1) : currentMessages;
        // A reply left unfinished when the panel closes appears as interrupted when reopened.
        const assistant: Message = {
          id: assistantId,
          startedAt: Date.now(),
          mode,
          aborted: true,
          content: retrying && mode === "computer" ? { computer: [] } : {},
        };
        const controller = new AbortController();
        let interruptedAt: number | undefined;
        const saveInterruption = () => {
          const endedAt = (interruptedAt ??= Date.now());
          return updateAssistantMessage((msg) => ({ ...msg, aborted: true, endedAt }), true)?.catch(
            (error) => reportErrors("chat-response", [error], { append: true })
          );
        };
        const onAbort = () => void saveInterruption();
        controller.signal.addEventListener("abort", onAbort, { once: true });
        abortControllerRef.current = controller;
        assistantIdRef.current = assistantId;
        setStreamingMessageId(assistantId);
        setStatusText("INITIALIZING");
        reportErrors("chat-response");

        try {
          if (!existingId) {
            await createConversation(conversationId);
            conversationIdRef.current = conversationId;
          }
          replaceMessages(
            retrying
              ? currentMessages.with(retryIndex, assistant)
              : [...currentMessages, userMessage, assistant]
          );
          await persistMessages();
          setPanelView("chat");
          if (!currentMessages.length) {
            const { text, selectedText } = userMessage.content;
            const titlePrompt = text?.prompt?.trim() || selectedText || "";
            void generateConversationTitle(conversationId, titlePrompt, settings).catch(() => undefined);
          }
          assertNotAborted();
          onSaved?.();

          if (mode === "automate") {
            await automateRequest(promptText, promptFiles, history, settings, activeSkill);
          } else {
            await generateResponse(
              mode,
              buildConversationMessages(promptText, promptFiles, history),
              settings,
              { skill: activeSkill }
            );
          }
          assertNotAborted();
          const endedAt = Date.now();
          await updateAssistantMessage((msg) => ({ ...msg, aborted: false, endedAt }), true);
          assertNotAborted();
        } catch (error) {
          const saved = saveInterruption();
          if (controller.signal.aborted) {
            showError(USER_INTERRUPTED_MESSAGE);
          } else if (
            (APICallError.isInstance(error) || UnsupportedFunctionalityError.isInstance(error)) &&
            (promptFiles.length > 0 || history.some(({ content }) => content.files?.length))
          ) {
            toast.error(errorMessage(error));
          } else {
            showError(error);
          }
          await saved;
        } finally {
          controller.signal.removeEventListener("abort", onAbort);
          setStreaming(null);
          setStreamingMessageId(null);
          setStatusText("");
          setToolActivityText(null);
          if (!onSaved) textareaRef.current?.focus();
          assistantIdRef.current = null;
          abortControllerRef.current = null;
        }
      }
    );
  };

  const sendUserPrompt = async ({
    text,
    promptFilesInput,
    selections = [],
  }: {
    text: string;
    promptFilesInput: File[];
    selections?: DraftSelection[];
  }) => {
    if (generationLockRef.current) return;

    generationLockRef.current = true;
    try {
      const { displayPrompt, literalOffsets, promptControlsText, command, mode } =
        readPromptControls(text, messagesRef.current);
      const pageMentions = parsePageMentionsFromMarkup(text);
      // An inherited mode must never turn a literal command in the prompt into a control.
      const commandOffset = command?.start ?? NO_SLASH_COMMAND;
      const selectedText = selections.map((selection) => selection.text).join("\n\n");

      if (!displayPrompt.trim() && !selectedText && promptFilesInput.length === 0) return;

      const selectedSkills = selectedSkillMentions(text);
      if (selectedSkills.length > 1) {
        toast.error("Select one skill per message.");
        return;
      }
      let skill: SkillMention | undefined = selectedSkills[0];
      if (!skill) {
        const typedSkill = findTypedSkill(promptControlsText, command);
        if (typedSkill) {
          const found = await findSkillByName(typedSkill.name);
          if (found) skill = { ...typedSkill, id: found.id, revision: found.revision };
        }
      }

      const muted = pageMentions.filter((page) => page.muted || page.tabId == null);
      if (muted.length) {
        for (const page of muted) toast.error(`${page.label} is no longer open`);
        return;
      }

      let pageSources: PageSource[] = [];
      if (pageMentions.length > 0) {
        const openPages = toWindowPages(await getCurrentWindowTabs());
        const missing = pageMentions.filter(
          (page) => page.tabId == null || !openPages.some((open) => open.tabId === page.tabId)
        );
        if (missing.length) {
          for (const page of missing) toast.error(`${page.label} is no longer open`);
          setMessage(
            displayToMarkup(
              displayPrompt,
              rebindStoredPages(
                pageMentions.map((page) => ({
                  mention: page.mention,
                  title: page.label,
                  url: page.url ?? "",
                  tabId: page.tabId ?? -1,
                  content: "",
                })),
                openPages
              ),
              commandOffset,
              skill,
              literalOffsets
            )
          );
          setInputResetKey((key) => key + 1);
          return;
        }

        const unique: typeof pageMentions = [];
        const seen = new Set<number>();
        for (const page of pageMentions) {
          if (page.tabId == null || seen.has(page.tabId)) continue;
          seen.add(page.tabId);
          unique.push(page);
        }

        const fetched = await Promise.all(
          unique.map(async (page) => {
            const result = await fetchPageContent(page.tabId as number);
            return { page, result };
          })
        );

        const failed = fetched.filter(({ result }) => !result.ok);
        if (failed.length) {
          for (const { page } of failed) toast.error(`Couldn't read ${page.label}`);
          return;
        }

        pageSources = fetched.flatMap(({ page, result }) => {
          if (!result.ok || page.tabId == null) return [];
          const open = openPages.find((item) => item.tabId === page.tabId);
          return [
            {
              mention: page.mention,
              title: page.label,
              url: open?.url ?? page.url ?? "",
              tabId: page.tabId,
              content: result.content,
            },
          ];
        });
      }

      const promptFiles = await fileHandler(promptFilesInput);
      const messageId = uuid4();
      const userMessage: Message = {
        id: `user-${messageId}`,
        content: {
          text: { prompt: displayPrompt },
          files: promptFiles,
          ...(selectedText && { selectedText }),
          commandOffset,
          ...(literalOffsets.length > 0 && { literalOffsets }),
          ...(skill && { skill }),
          ...(pageSources.length > 0 && { pageSources: JSON.stringify(pageSources) }),
        },
      };
      const modelPrompt = buildUserMessagePrompt(userMessage);
      if (!modelPrompt.trim() && promptFiles.length === 0) {
        const promptControls = [skill && `$${skill.name}`, command && `/${command.value}`];
        const promptControl = promptControls.find(Boolean);
        toast.error(promptControl ? `Add a message after ${promptControl}` : "Message cannot be empty");
        return;
      }

      await sendMessage({
        promptText: modelPrompt,
        mode,
        assistantId: `assistant-${messageId}`,
        userMessage,
        onSaved: () => {
          setMessage((current) => {
            if (current === text) return "";
            // Draft & Rewrite can append more text before the send has saved.
            const sentPrefix = `${text}\n\n`;
            return text && current.startsWith(sentPrefix) ? current.slice(sentPrefix.length) : current;
          });
          setFiles([]);
          if (selections.length) {
            setDraftSelections((current) =>
              current.filter((selection) => !selections.includes(selection))
            );
          }
          setInputResetKey((key) => key + 1);
        },
      });
    } catch (error) {
      showError(error);
    } finally {
      generationLockRef.current = false;
    }
  };

  const handleSendMessage = async () => {
    await sendUserPrompt({
      text: message,
      promptFilesInput: files,
      selections: draftSelections,
    });
  };

  const handlePromptClick = (prompt: string) => {
    setMessage(prompt);
    void sendUserPrompt({
      text: prompt,
      promptFilesInput: [],
      selections: draftSelections,
    });
  };

  const handleRetryMessage = async (assistantMessageId: string) => {
    if (generationLockRef.current || !assistantMessageId.startsWith("assistant-")) return;

    const history = messagesRef.current;
    const assistantIndex = history.findIndex((msg) => msg.id === assistantMessageId);
    if (assistantIndex < 1) return;

    const userMsg = history[assistantIndex - 1];
    const assistantMsg = history[assistantIndex];
    if (!userMsg?.id.startsWith("user-") || !assistantMsg) return;

    const promptText = userMsg.content.text?.prompt ?? "";
    const promptFiles = userMsg.content.files ?? [];
    if (!promptText && !userMsg.content.selectedText && promptFiles.length === 0) {
      toast.error("Cannot retry an empty message");
      return;
    }

    generationLockRef.current = true;
    try {
      await sendMessage({
        promptText: buildUserMessagePrompt(userMsg, assistantMsg),
        mode: storedReplyMode(history, assistantIndex),
        userMessage: userMsg,
        assistantId: assistantMessageId,
        retryIndex: assistantIndex,
      });
    } catch (error) {
      showError(error);
    } finally {
      generationLockRef.current = false;
    }
  };

  const handleRevertMessage = async (userMessageId: string) => {
    if (generationLockRef.current || !userMessageId.startsWith("user-")) return;

    const history = messagesRef.current;
    const userIndex = history.findIndex((msg) => msg.id === userMessageId);
    if (userIndex < 0) return;

    const userMsg = history[userIndex];
    const conversationId = conversationIdRef.current;
    const promptText = userMsg.content.text?.prompt ?? "";
    const promptFiles = userMsg.content.files ?? [];
    const storedPages = parsePageSources(userMsg.content.pageSources);
    try {
      const tabs = storedPages.length ? await getCurrentWindowTabs() : [];
      const current = messagesRef.current;
      if (
        generationLockRef.current ||
        conversationIdRef.current !== conversationId ||
        current[userIndex] !== userMsg
      ) return;
      const rebound = rebindStoredPages(storedPages, toWindowPages(tabs));
      const restoredFiles = fileFormatsToFiles(promptFiles);
      replaceMessages(current.slice(0, userIndex));
      setMessage(
        displayToMarkup(
          promptText,
          rebound,
          storedCommandOffset(userMsg, history[userIndex + 1]),
          userMsg.content.skill,
          userMsg.content.literalOffsets
        )
      );
      const { selectedText } = userMsg.content;
      setDraftSelections(selectedText ? [{ text: selectedText }] : []);
      setFiles(restoredFiles);
      reportErrors("chat-response");
      setInputResetKey((key) => key + 1);
      textareaRef.current?.focus();
      await persistMessages();
    } catch (error) {
      showError(error);
    }
  };

  const handleStopGeneration = () => {
    if (!abortControllerRef.current) return;
    abortControllerRef.current.abort();

    setStreaming("interrupted");
    setToolActivityText(null);
    showError(USER_INTERRUPTED_MESSAGE);
  };

  const resetDraft = () => {
    sharedFolder.disconnect();
    setMessage("");
    setDraftSelections([]);
    setFiles([]);
    setInputResetKey((key) => key + 1);
  };

  const resetConversation = () => {
    replaceMessages([]);
    conversationIdRef.current = null;
    setCurrentTitle("New Chat");
    setStatusText("");
    setToolActivityText(null);
    reportErrors("chat-response");
    resetDraft();
  };

  const handleNewChat = () => {
    if (generationLockRef.current) {
      setShowWorkingDialog(true);
      return;
    }
    resetConversation();
    setPanelView("home");
  };

  const handleSelectConversation = (id: string) => {
    if (id === conversationIdRef.current) return;
    if (generationLockRef.current) {
      setShowWorkingDialog(true);
      return;
    }
    const conversation = conversations.find((c) => c.id === id);
    if (conversation) {
      replaceMessages(conversation.messages);
      conversationIdRef.current = id;
      resetDraft();
      reportErrors("chat-response");
      setCurrentTitle(conversation.title);
      setPanelView("chat");
    }
  };

  const handleItemRemove = async (id: string) => {
    if (conversationIdRef.current === id && generationLockRef.current) {
      setShowWorkingDialog(true);
      return;
    }
    const conversation = conversations.find((c) => c.id === id);
    if (conversation) {
      try {
        await deleteConversation(id);
      } catch {
        toast.error("Couldn't delete the conversation.");
        return;
      }
      if (conversationIdRef.current === id) {
        handleNewChat();
      }
      toast.success("Deleted Successfully", { duration: 1500 });
      textareaRef.current?.focus();
    }
  };

  const handleSummarizePage = async (tabId: number) => {
    const page = toWindowPages(await getCurrentWindowTabs()).find((item) => item.tabId === tabId);
    if (generationLockRef.current) {
      setShowWorkingDialog(true);
      return;
    }
    if (!page) {
      toast.error("This page can't be summarized");
      return;
    }
    resetConversation();
    setPanelView("home");
    void sendUserPrompt({
      text: `Summarize this page @[${page.label}](tab:${tabId})`,
      promptFilesInput: [],
    });
  };

  if (panelView === "loading") {
    return <Loader />;
  }

  const chatErrors = errors.filter(({ source }) => source === "chat-response");
  const hasSettingsNotice = notices.length > 0 || errors.some(({ source }) => source !== "chat-response");
  const selectedText = draftSelections.map((selection) => selection.text).join("\n\n");
  const sharedFolderPending = sharedFolder.folder?.mounted === false;
  const canSend = hasSettings && notices.length === 0 && !sharedFolderPending && (!!message.trim() || !!selectedText || files.length > 0);
  const conversationId = conversationIdRef.current;
  const streamingMessage = streamingMessageId ? messages.findLast(({ id }) => id === streamingMessageId) : undefined;

  return (
    <>
      <Toaster position="top-center" reverseOrder={false} />
      <Particles quantity={100} />
      <WorkingDialog open={showWorkingDialog} onClose={() => setShowWorkingDialog(false)} />
      <HistorySidebar
        currentConversationId={conversationId}
        conversations={conversations}
        onSelectConversation={handleSelectConversation}
        onRemoveConversation={handleItemRemove}
        locked={showWorkingDialog}
      />
      <div className="w-full h-screen flex flex-col relative overflow-hidden">
        <Header
          currentConversationId={conversationId}
          currentTitle={currentTitle}
          onNewChat={handleNewChat}
        />
        <ErrorContainer hasSettingsNotice={hasSettingsNotice} errors={chatErrors} />
        <Hero
          hidden={panelView !== "home"}
          pinnedPrompts={pinnedPrompts}
          onPromptClick={handlePromptClick}
        />
        <ChatContainer
          hidden={panelView !== "chat"}
          conversationId={conversationId}
          messages={messages}
          streaming={streaming}
          streamingMessageId={streamingMessageId}
          isGenerating={isGenerating}
          statusText={statusText}
          toolActivityText={toolActivityText}
          onRetryMessage={handleRetryMessage}
          onRevertMessage={handleRevertMessage}
        />
        {sharedFolder.folder && (
          <SharedFolder {...sharedFolder.folder} onDisconnect={sharedFolder.disconnect} isGenerating={isGenerating} />
        )}
        {panelView === "chat" &&
          conversationId &&
          streaming !== "interrupted" &&
          streamingMessage?.mode === "computer" &&
          Boolean(streamingMessage.content.computer?.length) && (
            <RunningCommands url={computerCommandsPath(conversationId, streamingMessage.id)} />
          )}
        <InputContainer
          canSend={canSend}
          isGenerating={isGenerating}
          textareaRef={textareaRef}
          fileInputRef={fileInputRef}
          message={message}
          selectedText={selectedText}
          files={files}
          acceptedFileTypes={acceptedFileTypes}
          computerMenu={
            <ComputerMenu
              anchor={textareaRef}
              connection={computer.connection}
              phase={computer.state?.phase}
              onShareFolder={isGenerating || sharedFolder.folder ? undefined : sharedFolder.share}
            />
          }
          inputResetKey={inputResetKey}
          features={features}
          skills={skills}
          setMessage={setMessage}
          setFiles={setFiles}
          onDiscardSelection={() => setDraftSelections([])}
          onSendMessage={handleSendMessage}
          onStopGeneration={handleStopGeneration}
        />
      </div>
    </>
  );
};

ReactDOM.createRoot(document.getElementById("_app")!).render(
  <React.StrictMode>
    <ErrorReportingProvider>
      <App />
    </ErrorReportingProvider>
  </React.StrictMode>
);
