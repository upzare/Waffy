import { useEffect, useState, type ReactNode } from "react";
import { defaultRehypePlugins, Streamdown } from "streamdown";
import { code } from "@streamdown/code";
import toast from "react-hot-toast";
import { DropdownSteps } from "../components/dropdown-steps";
import {
  ChevronDown,
  Loader2,
  CheckCircle2,
  CircleX,
  CirclePause,
  ExternalLink,
  Terminal,
  type LucideIcon,
} from "lucide-react";

import {
  computerCommandsPage,
  computerConsolePage,
  computerDisplayPage,
  computerPreviewPage,
} from "@/lib/computer/protocol";
import { openComputerTab } from "@/lib/computer/tabs";
import type { Message } from "@/types";

interface RenderResponseProps {
  content?: Message["content"]["text"];
  computerCommandsUrl?: string;
  taskStatus?: string;
  aborted?: boolean;
  isInitial?: boolean;
  isExecuting?: boolean;
  isOutput?: boolean;
  toolActivityText?: string | null;
}

type StatusInfo = {
  icon: LucideIcon;
  label: string;
  spinning?: boolean;
};

const ACTIVITY_SCROLL_MS = 250;

type RehypeNode = {
  tagName?: string;
  properties?: { href?: unknown };
  children?: (RehypeNode | null | undefined)[];
};

const computerPages = new Set<string>([
  computerCommandsPage,
  computerConsolePage,
  computerDisplayPage,
  computerPreviewPage,
]);

function rehypeComputerLinks() {
  const extensionRoot = chrome.runtime.getURL("/");

  return function normalize(node: RehypeNode | null | undefined) {
    if (node?.tagName === "a" && typeof node.properties?.href === "string") {
      const href = node.properties.href;
      const url = href.startsWith(extensionRoot) ? URL.parse(href) : null;
      if (url && computerPages.has(url.pathname)) {
        node.properties.href = url.pathname + url.search + url.hash;
      }
    }
    node?.children?.forEach(normalize);
  };
}

const streamdownPlugins = { code };
const streamdownRehypePlugins = [
  defaultRehypePlugins.raw,
  rehypeComputerLinks,
  defaultRehypePlugins.sanitize,
  defaultRehypePlugins.harden,
];
const streamdownControls = {
  code: { copy: true, download: false },
  table: false,
  mermaid: false,
} as const;

const getExecutionStatus = (isExecuting: boolean, outcome?: StatusInfo): StatusInfo =>
  isExecuting
    ? { icon: Loader2, label: "Executing Actions", spinning: true }
    : (outcome ?? { icon: CheckCircle2, label: "Actions Executed" });

const getTaskOutcome = (taskStatus: string): StatusInfo | undefined => {
  if (taskStatus === "success") return { icon: CheckCircle2, label: "Task Completed" };
  if (taskStatus === "suspended") return { icon: CirclePause, label: "Task Suspended" };
  if (taskStatus === "failed") return { icon: CircleX, label: "Task Failed" };
};

const MarkdownContent = ({
  children,
  isAnimating = false,
}: {
  children?: string;
  isAnimating?: boolean;
}) => (
  <Streamdown
    className="wrap-break-word w-full leading-[1.75] text-text-primary"
    plugins={streamdownPlugins}
    rehypePlugins={streamdownRehypePlugins}
    mode={isAnimating ? "streaming" : "static"}
    isAnimating={isAnimating}
    animated={{ animation: "blurIn", stagger: 0, sep: "char" }}
    shikiTheme={["github-dark", "github-dark"]}
    lineNumbers={false}
    controls={streamdownControls}
    linkSafety={{ enabled: false }}
  >
    {children ?? ""}
  </Streamdown>
);

const StatusPanel = ({
  expanded,
  onToggle,
  status,
  children,
}: {
  expanded: boolean;
  onToggle: () => void;
  status: StatusInfo;
  children?: ReactNode;
}) => {
  const Icon = status.icon;

  return (
    <div className="mt-4 mb-2 rounded-lg border border-border bg-[rgba(0,0,0,0.3)] overflow-hidden">
      <button
        type="button"
        className="w-full flex justify-between items-center p-3 bg-[rgba(0,0,0,0.4)] cursor-pointer transition-[background] duration-300 ease-in-out hover:bg-[rgba(0,0,0,0.5)] border-none text-white"
        onClick={onToggle}
        aria-expanded={expanded}
      >
        <div className="flex items-center gap-2">
          <Icon
            size={16}
            className={
              status.spinning ? "animate-[spin_1.5s_linear_infinite] text-white" : "text-white"
            }
          />
          <span className="font-normal text-xs">{status.label}</span>
        </div>
        <ChevronDown
          size={16}
          className={`text-white transition-transform duration-300 ease-in-out ${expanded ? "rotate-180" : "rotate-0"
            }`}
        />
      </button>
      <div
        className={`grid transition-[grid-template-rows] duration-300 ease-in-out ${expanded ? "grid-rows-[1fr]" : "grid-rows-[0fr]"
          }`}
      >
        <div className="min-h-0 overflow-hidden" aria-hidden={!expanded}>
          <div
            className={`transition-opacity duration-300 ease-in-out ${expanded ? "opacity-100" : "opacity-0"
              }`}
          >
            {children}
          </div>
        </div>
      </div>
    </div>
  );
};

const StreamingLoader = () => (
  <div className="relative inline-block m-1 h-6 w-6 animate-spin-loader">
    <div className="absolute h-full w-[30%] bottom-[5%] left-0 rotate-60 origin-[50%_85%] after:content-[''] after:absolute after:h-0 after:w-full after:pb-[100%] after:bg-[rgb(0,200,83)] after:rounded-full after:bottom-0 after:left-0 after:animate-wobble1 after:[animation-delay:calc(0.95s*-0.3)]" />
    <div className="absolute h-full w-[30%] bottom-[5%] right-0 rotate-[-60deg] origin-[50%_85%] after:content-[''] after:absolute after:h-0 after:w-full after:pb-[100%] after:bg-[rgb(0,200,83)] after:rounded-full after:bottom-0 after:left-0 after:animate-wobble1 after:[animation-delay:calc(0.95s*-0.15)]" />
    <div className="absolute h-full w-[30%] bottom-[-5%] left-0 translate-x-[116.666%] after:content-[''] after:absolute after:h-0 after:w-full after:pb-[100%] after:bg-[rgb(0,200,83)] after:rounded-full after:top-0 after:left-0 after:animate-wobble2" />
  </div>
);

const ToolActivityLabel = ({
  text,
  onPresenceChange,
}: {
  text: string | null;
  onPresenceChange?: (present: boolean) => void;
}) => {
  const [displayed, setDisplayed] = useState<string | null>(null);
  const [phase, setPhase] = useState<"enter" | "idle" | "exit">("idle");

  useEffect(() => {
    onPresenceChange?.(!!displayed);
  }, [displayed, onPresenceChange]);

  useEffect(() => {
    if (text === displayed) return;

    if (displayed) {
      setPhase("exit");
      const timer = window.setTimeout(() => {
        setDisplayed(text);
        setPhase(text ? "enter" : "idle");
      }, ACTIVITY_SCROLL_MS);
      return () => window.clearTimeout(timer);
    }

    if (text) {
      setDisplayed(text);
      setPhase("enter");
    }
  }, [text, displayed]);

  useEffect(() => {
    if (phase !== "enter") return;
    const timer = window.setTimeout(() => setPhase("idle"), ACTIVITY_SCROLL_MS);
    return () => window.clearTimeout(timer);
  }, [phase, displayed]);

  if (!displayed) return null;

  return (
    <div className="tool-activity-slot relative h-5 min-w-0 flex-1 overflow-hidden">
      <span
        key={displayed}
        className={`tool-activity-shimmer absolute inset-y-0 left-0 flex items-center text-xs whitespace-nowrap ${phase === "enter" ? "tool-activity-enter" : phase === "exit" ? "tool-activity-exit" : ""
          }`}
      >
        {displayed}
      </span>
    </div>
  );
};

const RenderResponse = ({
  content,
  computerCommandsUrl,
  taskStatus = "",
  aborted = false,
  isInitial = false,
  isExecuting = false,
  isOutput = false,
  toolActivityText = null,
}: RenderResponseProps) => {
  const [isExecutingExpanded, setIsExecutingExpanded] = useState(false);
  const [activityPresent, setActivityPresent] = useState(false);
  const outcome = aborted
    ? { icon: CirclePause, label: "Task Interrupted" }
    : getTaskOutcome(taskStatus);

  return (
    <div className="w-full">
      {computerCommandsUrl && (
        <button
          type="button"
          onClick={() => {
            void openComputerTab(computerCommandsUrl).catch(() =>
              toast.error("Couldn't open commands.")
            );
          }}
          className="mb-3 flex w-full cursor-pointer items-center justify-between gap-2 rounded-lg border border-border bg-black/60 p-3 text-left text-xs text-white transition-colors duration-300 hover:bg-black/70 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-white/60"
        >
          <span className="flex min-w-0 items-center gap-2">
            <Terminal size={16} className="shrink-0" aria-hidden />
            View Commands
          </span>
          <ExternalLink size={16} className="shrink-0" aria-hidden />
        </button>
      )}
      <MarkdownContent isAnimating={isInitial}>{content?.response}</MarkdownContent>

      {aborted && !content?.execution?.length && !isExecuting && (
        <p className="mt-2 text-xs text-text-muted">Task Interrupted</p>
      )}

      {(Boolean(content?.execution?.length) || isExecuting) && (
        <StatusPanel
          expanded={isExecutingExpanded}
          onToggle={() => setIsExecutingExpanded((open) => !open)}
          status={getExecutionStatus(isExecuting && !aborted, outcome)}
        >
          <DropdownSteps steps={content?.execution || []} isExecuting={isExecuting} />
        </StatusPanel>
      )}

      {(content?.output || isOutput) && (
        <MarkdownContent isAnimating={isOutput}>{content?.output}</MarkdownContent>
      )}

      {!aborted && (isInitial || isOutput || toolActivityText || activityPresent) && (
        <div className="flex items-center gap-2 mt-1">
          <StreamingLoader />
          <ToolActivityLabel text={toolActivityText} onPresenceChange={setActivityPresent} />
        </div>
      )}
    </div>
  );
};

export default RenderResponse;
