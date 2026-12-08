import { useEffect, useEffectEvent, useRef } from "react";
import { FitAddon } from "@xterm/addon-fit";
import { Terminal } from "@xterm/xterm";
import type { JobOutput } from "@/lib/computer/protocol";
import type { PtySize } from "unkernel/web";
import "@xterm/xterm/css/xterm.css";

export function OutputTerminal({
  output,
  pty = false,
  stderr = false,
  onResize,
}: {
  output: JobOutput;
  pty?: boolean;
  stderr?: boolean;
  onResize?: (size: PtySize) => void;
}) {
  const area = useRef<HTMLDivElement>(null);
  const view = useRef<{ terminal: Terminal; nextOffset?: number }>(null);
  const { text, nextOffset } = output;
  const canResize = Boolean(onResize);
  const reportSize = useEffectEvent((size: PtySize) => onResize?.(size));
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
      convertEol: !pty,
      cursorInactiveStyle: "none",
      fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace",
      fontSize: 13,
      reflowCursorLine: true,
      scrollback: 4_000,
      theme: { background, foreground: stderr ? "#ff9292" : "#ddd", cursor: background },
    });
    const fit = new FitAddon();
    terminal.loadAddon(fit);
    terminal.open(container);
    fit.fit();
    view.current = { terminal };

    let reported: PtySize | undefined;
    const resizeTerminal = () => {
      if (!container.clientWidth || !container.clientHeight) {
        reported = undefined;
        return;
      }
      fit.fit();
      const { cols, rows } = terminal;
      if (!pty || document.hidden || (reported?.cols === cols && reported.rows === rows)) return;
      reported = { cols, rows };
      reportSize(reported);
    };
    function onVisibilityChange() {
      reported = undefined;
      resizeTerminal();
    }
    const resize = new ResizeObserver(resizeTerminal);
    resize.observe(container);
    function letPageScroll(event: WheelEvent) {
      const { baseY, viewportY } = terminal.buffer.active;
      if ((event.deltaY < 0 && viewportY === 0) || (event.deltaY > 0 && viewportY === baseY)) {
        // The read-only terminal has reached its scrollback boundary. Let the page scroll.
        event.stopPropagation();
      }
    }
    container.addEventListener("wheel", letPageScroll, { capture: true, passive: true });
    if (pty) document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      resize.disconnect();
      container.removeEventListener("wheel", letPageScroll, true);
      if (pty) document.removeEventListener("visibilitychange", onVisibilityChange);
      view.current = null;
      terminal.dispose();
    };
  }, [pty, stderr]);

  useEffect(() => {
    if (!canResize || document.hidden || !view.current) return;
    const { cols, rows } = view.current.terminal;
    reportSize({ cols, rows });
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
  }, [text, nextOffset, pty, stderr]);

  return (
    <div
      ref={area}
      role="region"
      aria-label={pty ? "Terminal output" : stderr ? "Standard error" : "Standard output"}
      className={`min-w-0 overflow-hidden ${pty ? "h-[min(36rem,60dvh)]" : ""}`}
      style={pty ? undefined : { height: `${logRows}rem` }}
    />
  );
}
