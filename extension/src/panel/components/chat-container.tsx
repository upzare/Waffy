import { useEffect, useState } from "react";
import toast from "react-hot-toast";
import { useVirtualizer } from "@tanstack/react-virtual";
import { ArrowDown, Copy, File, Repeat, Undo2 } from "lucide-react";
import RenderResponse from "./render-response";
import { SelectionPreview } from "./selection-preview";
import TaggedPrompt from "./tagged-prompt";
import { storedCommandOffset } from "../utils/slash-commands";
import { useStickyScroll } from "../hooks/use-sticky-scroll";
import { computerCommandsPath } from "@/lib/computer/protocol";
import type { ChatContainerProps, FileFormat, Message } from "../../types";

const MESSAGE_ESTIMATE_PX = 140;
const MESSAGE_GAP_PX = 16;
const VIRTUAL_OVERSCAN = 4;
const SCROLL_PADDING_PX = 16;

const VirtualPadding = () => (
  <div className="w-full shrink-0" style={{ height: SCROLL_PADDING_PX }} aria-hidden />
);

const actionButtonClass =
  "flex items-center justify-center w-6.5 h-6.5 rounded bg-transparent border-none text-[rgba(255,255,255,0.7)] cursor-pointer transition-all duration-200 ease-in-out hover:bg-[rgba(0,200,83,0.15)] hover:text-[rgba(0,200,83,1)] active:scale-95 disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-transparent disabled:hover:text-[rgba(255,255,255,0.7)] disabled:active:scale-100";

const getMessageMarkdown = (msg: Message) =>
  [msg.content.text?.response, msg.content.text?.output]
    .filter((part): part is string => Boolean(part?.trim()))
    .join("\n\n");

const MessageFiles = ({
  files,
  onFileClick,
}: {
  files: FileFormat[];
  onFileClick: (file: FileFormat) => void;
}) => (
  <>
    {files.map((file, fileIndex) => (
      <div
        key={`${file.payload.name}-${fileIndex}`}
        className="py-2 px-4 mt-2 mr-4 mb-0.5 ml-0 rounded-md flex items-center gap-1.5 bg-border cursor-pointer transition-all duration-200 ease-in-out hover:bg-[rgba(255,255,255,0.15)]"
        onClick={() => onFileClick(file)}
      >
        {file.payload.mimeType.startsWith("image/") ? (
          <img
            src={`data:${file.payload.mimeType};base64,${file.payload.content}`}
            className="w-4 h-4 object-contain"
            alt={file.payload.name}
          />
        ) : (
          <File className="h-4 w-4 stroke-white" />
        )}
        <span
          className="flex-1 text-xs overflow-hidden text-ellipsis whitespace-nowrap"
          title={file.payload.name}
        >
          {file.payload.name}
        </span>
      </div>
    ))}
  </>
);

const MessageActions = ({
  isUser,
  disabled,
  onRevert,
  onRetry,
  onCopy,
}: {
  isUser: boolean;
  disabled: boolean;
  onRevert: () => void;
  onRetry: () => void;
  onCopy: () => void;
}) => (
  <div className="absolute -top-2.5 right-1 z-5 opacity-0 translate-y-1 transition-[opacity,transform] duration-200 ease-in-out pointer-events-none group-hover:opacity-100 group-hover:translate-y-0 group-hover:pointer-events-auto">
    <div className="flex gap-1 bg-[rgba(15,15,15,0.8)] backdrop-blur-sm p-0.5 rounded-md border border-border">
      {isUser ? (
        <button
          className={actionButtonClass}
          title="Edit message"
          disabled={disabled}
          onClick={onRevert}
        >
          <Undo2 size={16} />
        </button>
      ) : (
        <>
          <button className={actionButtonClass} title="Retry" disabled={disabled} onClick={onRetry}>
            <Repeat size={16} />
          </button>
          <button
            className={actionButtonClass}
            title="Copy to clipboard"
            disabled={disabled}
            onClick={onCopy}
          >
            <Copy size={16} />
          </button>
        </>
      )}
    </div>
  </div>
);

const ChatContainer: React.FC<ChatContainerProps> = ({
  hidden,
  conversationId,
  messages,
  streaming,
  streamingMessageId,
  isGenerating,
  statusText,
  toolActivityText,
  onRetryMessage,
  onRevertMessage,
}) => {
  const interrupted = streaming === "interrupted";
  const [today, setToday] = useState(() => new Date().toDateString());
  const sticky = useStickyScroll({
    conversationId,
    messages,
    streaming,
    toolActivityText,
    isGenerating,
    hidden,
  });

  const virtualizer = useVirtualizer({
    count: hidden ? 0 : messages.length,
    getScrollElement: () => sticky.containerRef.current,
    estimateSize: () => MESSAGE_ESTIMATE_PX,
    overscan: VIRTUAL_OVERSCAN,
    gap: MESSAGE_GAP_PX,
    getItemKey: (index) => messages[index]?.id ?? index,
  });

  useEffect(() => {
    let timer: number;
    const refreshDate = () => {
      const now = new Date();
      setToday(now.toDateString());
      const midnight = new Date(now);
      midnight.setHours(24, 0, 0, 0);
      timer = window.setTimeout(refreshDate, midnight.getTime() - now.getTime());
    };
    refreshDate();
    return () => window.clearTimeout(timer);
  }, []);

  const handleFileClick = async (file: FileFormat) => {
    try {
      const response = await fetch(`data:${file.payload.mimeType};base64,${file.payload.content}`);
      const url = URL.createObjectURL(await response.blob());
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
      if (!window.open(url)) toast.error(`Couldn't open ${file.payload.name}.`);
    } catch {
      toast.error(`Couldn't open ${file.payload.name}.`);
    }
  };

  const handleCopyMessage = async (msg: Message) => {
    const markdown = getMessageMarkdown(msg);
    if (!markdown) {
      toast.error("Nothing to copy");
      return;
    }
    try {
      await navigator.clipboard.writeText(markdown);
      toast.success("Copied to clipboard", { duration: 1500 });
    } catch {
      toast.error("Failed to copy");
    }
  };

  return (
    <div
      className={
        hidden
          ? "relative max-h-0 max-w-0 overflow-hidden opacity-0 m-0 p-0"
          : "relative flex min-h-0 flex-1 flex-col overflow-hidden"
      }
    >
      {isGenerating && !interrupted && !hidden && (
        <div className="flex justify-center items-center p-1 gap-1 bg-[#ffffff10] shadow-[0_10px_25px_0_#000000b0] backdrop-brightness-[0.1] z-10">
          <div className="w-5 h-5 inline-block relative before:content-[''] after:content-[''] before:box-border after:box-border before:w-5 before:h-5 after:w-5 after:h-5 before:rounded-full after:rounded-full before:bg-green-400 after:bg-green-400 before:absolute after:absolute before:left-0 after:left-0 before:top-0 after:top-0 before:animate-iconloader after:animate-iconloader after:[animation-delay:1s] after:opacity-0" />
          <span className="text-[0.6rem] text-white">{statusText}</span>
        </div>
      )}
      <div
        ref={sticky.containerRef}
        className="z-1 min-h-0 flex-1 overflow-y-auto"
        onWheel={sticky.onWheel}
        onTouchStart={sticky.onTouchStart}
        onTouchMove={sticky.onTouchMove}
        onPointerDown={sticky.onPointerDown}
        onPointerUp={sticky.onPointerUp}
        onPointerCancel={sticky.onPointerUp}
        onScroll={sticky.onScroll}
      >
        <div ref={sticky.contentRef} className="w-full h-full">
          {hidden ? null : messages.length === 0 ? (
            <div className="flex h-full items-center justify-center px-6 text-sm text-white/70">
              Type a message to get started
            </div>
          ) : (
            <>
              <VirtualPadding />
              <div
                className="relative w-full"
                style={{ height: virtualizer.getTotalSize() }}
              >
                {virtualizer.getVirtualItems().map((virtualRow) => {
                  const msg = messages[virtualRow.index];
                  if (!msg) return null;

                  const isUser = msg.id.startsWith("user-");
                  const isStreamingMessage = msg.id === streamingMessageId;
                  const files = msg.content.files ?? [];

                  return (
                    <div
                      key={msg.id}
                      data-index={virtualRow.index}
                      ref={virtualizer.measureElement}
                      className="absolute top-0 left-0 w-full flex justify-center"
                      style={{ transform: `translateY(${virtualRow.start}px)` }}
                    >
                      <div
                        className={`group relative flex gap-4 text-sm py-4 px-6 rounded-lg animate-fade-in-message w-[95%] transition-all duration-200 ease-out${isUser
                          ? " bg-[rgba(0,255,70,0.03)] border border-[rgba(0,255,70,0.08)] backdrop-blur-[2px] hover:shadow-[0_0px_10px_1px_#ffffff20] hover:backdrop-blur-[3px]"
                          : " bg-[rgba(255,255,255,0.05)] border border-border backdrop-blur-xs hover:shadow-[0_0px_10px_1px_#ffffff2b] hover:backdrop-blur-[5px]"
                          }`}
                      >
                        <MessageActions
                          isUser={isUser}
                          disabled={isGenerating}
                          onRevert={() => onRevertMessage(msg.id)}
                          onRetry={() => onRetryMessage(msg.id)}
                          onCopy={() => handleCopyMessage(msg)}
                        />
                        <div className="flex-1 whitespace-normal wrap-break-word overflow-hidden">
                          {isUser && msg.content.selectedText && (
                            <SelectionPreview text={msg.content.selectedText} />
                          )}
                          {isUser ? (
                            <TaggedPrompt
                              prompt={msg.content.text?.prompt ?? ""}
                              pageSources={msg.content.pageSources}
                              commandOffset={storedCommandOffset(msg, messages[virtualRow.index + 1])}
                              skill={msg.content.skill}
                              literalOffsets={msg.content.literalOffsets}
                            />
                          ) : (
                            <RenderResponse
                              content={msg.content.text}
                              computerCommandsUrl={
                                conversationId &&
                                  (!isStreamingMessage || interrupted) &&
                                  msg.content.computer?.length
                                  ? computerCommandsPath(conversationId, msg.id)
                                  : undefined
                              }
                              isInitial={isStreamingMessage && streaming === "response"}
                              isExecuting={isStreamingMessage && streaming === "execution"}
                              isOutput={isStreamingMessage && streaming === "output"}
                              taskStatus={msg.content.taskStatus}
                              aborted={isStreamingMessage && msg.endedAt === undefined ? interrupted : msg.aborted}
                              startedAt={msg.startedAt}
                              endedAt={msg.endedAt}
                              today={today}
                              toolActivityText={
                                isStreamingMessage && !interrupted ? toolActivityText : null
                              }
                            />
                          )}
                          {files.length > 0 && (
                            <MessageFiles files={files} onFileClick={handleFileClick} />
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
              <VirtualPadding />
            </>
          )}
        </div>
      </div>
      {!hidden && !sticky.atBottom && (
        <div className="pointer-events-none absolute inset-x-0 bottom-2 z-10 flex justify-center">
          <button
            type="button"
            className="pointer-events-auto flex h-8 w-8 items-center justify-center rounded-full border border-white/10 bg-black/80 text-white/80 shadow-sm backdrop-blur-sm transition-colors hover:bg-white/10 hover:text-white"
            title="Scroll to bottom"
            aria-label="Scroll to bottom"
            onClick={sticky.jumpToBottom}
          >
            <ArrowDown className="h-4 w-4" />
          </button>
        </div>
      )}
    </div>
  );
};

export default ChatContainer;
