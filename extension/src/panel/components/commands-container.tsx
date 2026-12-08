import { ExternalLink, Loader2, Terminal } from "lucide-react";
import toast from "react-hot-toast";
import { openComputerTab } from "@/lib/computer/tabs";

function openCommands(url: string) {
  void openComputerTab(url).catch(() => toast.error("Couldn't open commands."));
}

export function RunningCommands({ url }: { url: string }) {
  return (
    <div className="z-10 shrink-0 bg-black px-4 py-2 border-t border-white/8">
      <button
        type="button"
        onClick={() => openCommands(url)}
        title="View command output"
        className="flex w-full cursor-pointer items-center justify-between gap-2 rounded-lg border border-white/9 bg-white/4 p-2 text-left text-xs text-white/90 transition-colors duration-200 hover:bg-white/6 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-white/60"
      >
        <span className="flex min-w-0 items-center gap-2" aria-live="polite">
          <Terminal size={16} className="shrink-0" aria-hidden />
          Running Commands
        </span>
        <Loader2 size={16} className="shrink-0 motion-safe:animate-spin" aria-hidden />
      </button>
    </div>
  );
}

export function ViewCommandsButton({ url }: { url: string }) {
  return (
    <button
      type="button"
      onClick={() => openCommands(url)}
      className="mt-3 flex w-full cursor-pointer items-center justify-between gap-2 rounded-lg border border-border bg-black/60 p-3 text-left text-xs text-white transition-colors duration-300 hover:bg-black/70 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-white/60"
    >
      <span className="flex min-w-0 items-center gap-2">
        <Terminal size={16} className="shrink-0" aria-hidden />
        View Commands
      </span>
      <ExternalLink size={16} className="shrink-0" aria-hidden />
    </button>
  );
}
