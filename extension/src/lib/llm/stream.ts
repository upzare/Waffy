import {
  pruneMessages,
  RetryError,
  stepCountIs,
  streamText,
  type ModelMessage,
  type PrepareStepFunction,
  type StopCondition,
  type ToolSet,
} from "ai";
import { createBrowserAISessionHooks } from "./browser-ai";
import { generateStepLabel } from "./generate";
import { loadStageModel, prepareModelAttachments, supportsModelStage } from "./model";
import { canCallTools } from "./model-catalog";
import { MODES, resolveBuiltInTools, STAGE_TOOL_ACCESS, type StreamMode } from "./modes";
import {
  MCP_INSTRUCTIONS,
  MEMORY_INSTRUCTIONS,
  EXECUTION_MEMORY_INSTRUCTIONS,
  SKILL_INSTRUCTIONS,
  withSharedFolderInstructions,
} from "./prompts";
import { withSkillInstructions } from "./messages";
import { createToolExecutor } from "./tools/execute";
import { MEMORY_TOOLS } from "./tools/memory";
import { createComputerToolSession, type ComputerCommandTracker } from "@/lib/computer/tools";
import { getFeatureFlags } from "@/lib/features";
import { getMcpProviders, openMcpTurn } from "@/lib/mcp/turn";
import { aiObservability } from "@/lib/posthog";
import type { AppSettings, StoredSkill } from "@/types";

interface StreamResponseOptions {
  mode: StreamMode;
  messages: ModelMessage[];
  settings: AppSettings;
  abortSignal: AbortSignal;
  skill?: StoredSkill;
  toolsContext?: Record<string, object>;
  onReasoning?: (reasoning: string) => void | Promise<void>;
  onToolActivity?: (label: string | null) => void;
  onMcpUnavailable?: (message: string) => void;
  computerCommandTracker?: ComputerCommandTracker;
  isFolderShared?: () => boolean;
}

type StageEvent =
  | { type: "text.stream"; text: string }
  | { type: "execution.step"; label: string }
  | { type: "response.completed"; finalText: string };

const MAX_SDK_TOOL_STEPS = 10;
const hasResponseText: StopCondition<ToolSet> = ({ steps }) => Boolean(steps.at(-1)?.text.trim());
const CONTEXT_LIMIT_ERRORS = [
  /\b(?:model_)?context_(?:length|window)_exceeded\b/i,
  /\bmax(?:imum)? context (?:length|window|size)\b/i,
  /\bcontext (?:length|window|size|limit)(?: limit)? (?:(?:is|was|has been) )?(?:exceeded|reached)\b/i,
  /\bcontext (?:window )?overflow\b/i,
  /\bexceed(?:s|ed)? (?:the )?(?:(?:maximum|available) )?context (?:length|window|size|limit)\b/i,
  /\bprompt (?:is )?too long\b/i,
  /\binput token count\b.*\b(?:exceeds the maximum|model only supports up to)\b/i,
];

function isContextLimitError(error: unknown, seen = new Set<object>()): boolean {
  if (typeof error === "string") return CONTEXT_LIMIT_ERRORS.some((pattern) => pattern.test(error));
  if (typeof error !== "object" || error === null || seen.has(error)) return false;
  // The Prompt API reports context overflow as a DOM quota exception.
  if (error instanceof DOMException && error.name === "QuotaExceededError") return true;
  seen.add(error);

  if (RetryError.isInstance(error)) {
    return error.reason !== "abort" && isContextLimitError(error.lastError, seen);
  }
  const details = error as Record<string, unknown>;
  return ["message", "code", "type", "data", "responseBody", "error", "response", "cause"].some(
    (key) => isContextLimitError(details[key], seen)
  );
}

export async function* streamResponse({
  mode,
  messages,
  settings,
  abortSignal,
  skill,
  toolsContext,
  onReasoning,
  onToolActivity,
  onMcpUnavailable,
  computerCommandTracker,
  isFolderShared,
}: StreamResponseOptions): AsyncGenerator<StageEvent> {
  const config = MODES[mode];
  const access = STAGE_TOOL_ACCESS[mode];
  const flags = getFeatureFlags(settings.settings);
  const { provider, capabilities, options } = await loadStageModel(mode, settings, abortSignal);
  if (!supportsModelStage(mode, capabilities)) {
    throw new Error("This model stage requires tool calling support.");
  }
  const toolCalling = canCallTools(capabilities);
  const imageInput = capabilities?.input.includes("image") !== false;
  const builtInTools = toolCalling ? resolveBuiltInTools(config, flags, imageInput) : {};
  const memoryEnabled = toolCalling && access.memory && flags.featureMemory;
  const mcp =
    toolCalling && access.mcp
      ? await openMcpTurn(abortSignal, {
        onUnavailable: onMcpUnavailable,
        onToolStart: onToolActivity,
      })
      : undefined;
  const computer =
    mode === "computer"
      ? createComputerToolSession(abortSignal, computerCommandTracker)
      : undefined;
  const automation = mode === "t2";

  try {
    const memoryInstructions = automation ? EXECUTION_MEMORY_INSTRUCTIONS : MEMORY_INSTRUCTIONS;
    const baseInstructions = [
      config.prompt(flags, Boolean(mcp), imageInput),
      ...(skill ? [SKILL_INSTRUCTIONS] : []),
      ...(mcp ? [MCP_INSTRUCTIONS] : []),
      ...(memoryEnabled ? [memoryInstructions] : []),
      ...(automation && !imageInput
        ? ["This model accepts text but cannot see screenshots. Use page text and tools that do not require visual grounding.",]
        : []),
    ].join("\n\n");
    const tools: ToolSet = {
      ...builtInTools,
      ...(memoryEnabled && MEMORY_TOOLS),
      ...(mcp && { get_mcp_providers: getMcpProviders, ...mcp.tools }),
    };
    const toolStepLimit = mcp || memoryEnabled ? MAX_SDK_TOOL_STEPS : 1;
    const executeTools = createToolExecutor({
      handlers: { ...config.handlers, ...computer?.handlers },
      automation,
      imageInput,
      screenshotsAsUserMessages: provider === "browser-ai" || provider === "custom",
      mcp,
      abortSignal,
      onToolActivity,
    });
    const prepared = await prepareModelAttachments(
      provider,
      settings.apiKeys,
      messages,
      abortSignal
    );
    const transcript = skill ? withSkillInstructions(prepared, skill) : [...prepared];
    let previousReasoning = "";
    let hasStreamedText = false;
    let completedStepCount = 0;

    while (true) {
      abortSignal.throwIfAborted();
      const stepLimit = stepCountIs(toolStepLimit + 1 - completedStepCount);
      const controller = new AbortController();
      const streamSignal = AbortSignal.any([abortSignal, controller.signal]);
      const browserSessions = provider === "browser-ai" ? createBrowserAISessionHooks() : undefined;
      const instructions = computer && isFolderShared?.()
        ? withSharedFolderInstructions(baseInstructions)
        : baseInstructions;
      let checkpoint: Parameters<PrepareStepFunction<ToolSet>>[0] | undefined;
      const result = streamText({
        ...options,
        instructions,
        tools: Object.keys(tools).length ? tools : undefined,
        stopWhen: mcp || memoryEnabled ? stepLimit : [hasResponseText, stepLimit],
        messages: transcript,
        abortSignal: streamSignal,
        prepareStep: (step) => {
          streamSignal.throwIfAborted();
          checkpoint = step;
          return {
            ...browserSessions?.prepareStep(),
            toolsContext,
            // Let the model answer from the last SDK tool result at the step limit.
            activeTools: completedStepCount + step.stepNumber === toolStepLimit ? [] : undefined,
          };
        },
        onStepEnd: browserSessions?.close,
      });

      let stepHasOutput = false;
      let firstDelta = true;
      try {
        for await (const part of result.stream) {
          if (part.type === "error") throw part.error;
          if (part.type === "start-step") firstDelta = true;
          if (part.type === "finish-step") stepHasOutput = false;
          if (part.type === "tool-call" || part.type === "tool-result") stepHasOutput = true;
          if (part.type !== "text-delta" || !part.text) continue;
          stepHasOutput = true;
          if (firstDelta) onToolActivity?.(null);
          if (!automation) {
            yield {
              type: "text.stream",
              text: firstDelta && hasStreamedText ? "\n\n" + part.text : part.text,
            };
            hasStreamedText = true;
          }
          firstDelta = false;
        }
      } catch (error) {
        abortSignal.throwIfAborted();
        if (stepHasOutput || !isContextLimitError(error)) throw error;

        const context = [...transcript, ...(checkpoint?.responseMessages ?? [])];
        const prunedMessages = pruneMessages({
          messages: context,
          toolCalls: "before-last-2-messages",
          emptyMessages: "remove",
        });
        const didPrune =
          prunedMessages.length < context.length ||
          prunedMessages.some(
            ({ content }, index) => content.length < context[index].content.length
          );
        if (!didPrune || !prunedMessages.length) throw error;

        transcript.splice(0, transcript.length, ...prunedMessages);
        if (checkpoint) {
          completedStepCount += checkpoint.stepNumber;
          for (const step of checkpoint.steps.slice(0, checkpoint.stepNumber)) {
            mcp?.rememberDiscoveredTools(step.toolResults);
          }
        }
        continue;
      } finally {
        controller.abort();
        browserSessions?.close();
      }
      abortSignal.throwIfAborted();

      const finalStep = await result.finalStep;
      const currentReasoning = finalStep.reasoningText?.trim();
      if (currentReasoning) await onReasoning?.(currentReasoning);
      void aiObservability({
        modelId: finalStep.model.modelId,
        provider: finalStep.model.provider,
        usage: await result.usage,
      });
      if (finalStep.finishReason === "length")
        throw new Error("The model reached its output limit before finishing the response.");
      if (finalStep.finishReason === "content-filter")
        throw new Error("The provider stopped the response with its content filter.");

      // The SDK handles tools with an execute function. Dispatch the remaining valid calls here.
      const pendingCalls = finalStep.toolCalls.filter(
        (call) =>
          !call.invalid &&
          !call.providerExecuted &&
          Object.hasOwn(tools, call.toolName) &&
          !tools[call.toolName].execute
      );
      if (!pendingCalls.length) {
        if (!finalStep.text.trim()) throw new Error("The model finished without a response.");
        yield { type: "response.completed", finalText: finalStep.text };
        return;
      }

      if (automation && currentReasoning) {
        const browserCalls = pendingCalls.filter(({ toolName }) =>
          Object.hasOwn(builtInTools, toolName)
        );
        if (browserCalls.length) {
          const label = await generateStepLabel(
            previousReasoning,
            currentReasoning,
            browserCalls,
            settings,
            abortSignal
          ).catch(() => undefined);
          abortSignal.throwIfAborted();
          previousReasoning = currentReasoning;
          if (label) yield { type: "execution.step", label };
        }
      }
      abortSignal.throwIfAborted();

      if (mcp?.tools) mcp.rememberDiscoveredTools(await result.toolResults);
      transcript.push(...(await result.responseMessages));
      await executeTools(pendingCalls, transcript);
      completedStepCount = 0;
    }
  } finally {
    computer?.close();
    await mcp?.close();
  }
}
