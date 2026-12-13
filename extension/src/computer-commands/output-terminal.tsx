import { useEffect, useEffectEvent, useRef } from "react";
import { FitAddon } from "@xterm/addon-fit";
import { Terminal } from "@xterm/xterm";
import type { JobOutput } from "@/lib/computer/protocol";
import type { PtySize } from "unkernel/web";
import "@xterm/xterm/css/xterm.css";

export function OutputTerminal({
  output,
  active,
  onResize,
}: {
  output: JobOutput;
  active: boolean;
  onResize?: (size: PtySize) => void;
}) {
  const area = useRef<HTMLDivElement>(null);
  const view = useRef<{ terminal: Terminal; nextOffset?: number }>(null);
  const { text, nextOffset } = output;
  const canResize = Boolean(onResize);
  const reportSize = useEffectEvent(({ cols, rows }: PtySize) => {
    if (!document.hidden) onResize?.({ cols, rows });
  });
  const logRows = Math.min(
    16,
    Math.max(2, text.split("\n", 16).length, Math.ceil(text.length / 80))
  );

  useEffect(() => {
    const container = area.current;
    if (!container) return;

    const background = "#080908";
    const terminal = new Terminal({
      disableStdin: true,
      altClickMovesCursor: false,
      convertEol: false,
      cursorInactiveStyle: "none",
      fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace",
      fontSize: 13,
      reflowCursorLine: true,
      scrollback: 4_000,
      theme: { background, foreground: "#ddd", cursor: background },
    });
    const fit = new FitAddon();
    terminal.loadAddon(fit);
    terminal.open(container);
    fit.fit();
    view.current = { terminal };

    const size = terminal.onResize((dimensions) => reportSize(dimensions));
    const resize = new ResizeObserver(() => {
      if (container.clientWidth && container.clientHeight) fit.fit();
    });
    resize.observe(container);
    function letPageScroll(event: WheelEvent) {
      const { baseY, viewportY } = terminal.buffer.active;
      if ((event.deltaY < 0 && viewportY === 0) || (event.deltaY > 0 && viewportY === baseY)) {
        // The read-only terminal has reached its scrollback boundary. Let the page scroll.
        event.stopPropagation();
      }
    }
    container.addEventListener("wheel", letPageScroll, { capture: true, passive: true });
    return () => {
      resize.disconnect();
      size.dispose();
      container.removeEventListener("wheel", letPageScroll, true);
      view.current = null;
      terminal.dispose();
    };
  }, []);

  useEffect(() => {
    if (!canResize) return;
    function reportVisibleSize() {
      if (view.current && area.current?.clientWidth && area.current.clientHeight) {
        reportSize(view.current.terminal);
      }
    }
    reportVisibleSize();
    document.addEventListener("visibilitychange", reportVisibleSize);
    return () => document.removeEventListener("visibilitychange", reportVisibleSize);
  }, [canResize]);

  useEffect(() => {
    const current = view.current;
    if (!current) return;
    const previous = current.nextOffset;
    const startOffset = nextOffset - text.length;
    current.nextOffset = nextOffset;
    if (previous === undefined) {
      current.terminal.write(text);
    } else if (previous < startOffset || previous > nextOffset) {
      // Queue the reset after any pending writes before replaying the retained output.
      current.terminal.write("\x18\x1bc" + text);
    } else if (previous < nextOffset) {
      current.terminal.write(text.slice(previous - startOffset));
    }
  }, [text, nextOffset]);

  return (
    <div
      ref={area}
      role="region"
      aria-label="Terminal output"
      className={`min-w-0 overflow-hidden ${active ? "h-[min(36rem,60dvh)]" : ""}`}
      style={active ? undefined : { height: `${logRows}rem` }}
    />
  );
}
