import { Quote, X } from "lucide-react";

export function SelectionPreview({ text, onDiscard }: { text: string; onDiscard?: () => void }) {
  return (
    <div
      role="group"
      aria-label="Selected text"
      className="mb-2 flex items-start gap-2 rounded-lg border border-white/10 bg-white/5 px-2.5 py-2"
    >
      <Quote aria-hidden="true" className="mt-1 size-3.5 shrink-0 text-green-300/80" />
      <p className="line-clamp-2 min-w-0 flex-1 whitespace-pre-wrap wrap-anywhere text-xs leading-5 text-white/75">
        {text}
      </p>
      {onDiscard && (
        <button
          type="button"
          aria-label="Discard selected text"
          title="Discard selected text"
          className="shrink-0 rounded p-1 text-white/60 hover:bg-white/10 hover:text-white focus-visible:outline-2 focus-visible:outline-green-300"
          onClick={onDiscard}
        >
          <X aria-hidden="true" className="size-3.5" />
        </button>
      )}
    </div>
  );
}
