import { FolderSymlink, Loader2, X } from "lucide-react";

export function SharedFolder({
  name,
  mounted,
  onDisconnect,
  isGenerating,
}: {
  name: string;
  mounted: boolean;
  onDisconnect: () => void;
  isGenerating: boolean;
}) {
  return (
    <div className="z-10 shrink-0 border-t border-white/8 bg-black px-4 py-2">
      <div className="flex items-center gap-2 rounded-lg border border-white/9 bg-white/4 p-2 text-xs text-white/90">
        {mounted ? (
          <FolderSymlink size={16} className="shrink-0" aria-hidden />
        ) : (
          <Loader2 size={16} className="shrink-0 motion-safe:animate-spin" aria-hidden />
        )}
        <span
          role="status"
          className="min-w-0 flex-1 truncate"
          title={mounted ? `${name} is shared with Waffy's Computer` : "Sharing folder..."}
        >
          {mounted ? `${name} is shared with Waffy's Computer` : "Sharing folder..."}
        </span>
        {!isGenerating && (
          <button
            type="button"
            className="shrink-0 rounded transition-colors duration-200 text-white/70 hover:text-white focus-visible:outline-2"
            title={mounted ? "Disconnect folder" : "Cancel sharing"}
            aria-label={mounted ? "Disconnect folder" : "Cancel sharing"}
            onClick={onDisconnect}
          >
            <X size={16} aria-hidden />
          </button>
        )}
      </div>
    </div>
  );
}
