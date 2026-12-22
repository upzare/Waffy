import { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { Terminal } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import { ComputerMessage, ComputerView } from "../components/computer-view";
import { useComputerConnection } from "@/lib/computer/hooks";
import { errorMessage } from "@/lib/errors";
import { secondaryButton } from "@/settings/styles";
import "@xterm/xterm/css/xterm.css";
import "@/stylesheets/globals.css";

document.title = "Console · Waffy Computer";

function Console() {
  const area = useRef<HTMLDivElement>(null);
  const terminal = useRef<Terminal>(null);
  const [error, setError] = useState("");
  const {
    connection,
    state,
    error: connectionError,
  } = useComputerConnection({
    onEvent(event) {
      if (event.type === "console") terminal.current?.write(event.text);
    },
  });
  const bootId = state?.phase === "running" ? state.bootId : undefined;
  const locked = Boolean(state?.consoleLocked);

  useEffect(() => {
    setError("");
    if (!connection || !area.current || bootId === undefined) return;
    const container = area.current;
    const screen = new Terminal({
      cursorBlink: true,
      fontFamily: "ui-monospace, Menlo, monospace",
      fontSize: 13,
      convertEol: false,
      scrollback: 4000,
      theme: { background: "#070807", foreground: "#efefef", cursor: "#00ff00" },
    });
    const fitter = new FitAddon();
    terminal.current = screen;
    screen.loadAddon(fitter);
    screen.open(container);
    const controller = new AbortController();
    const input = screen.onData((text) => connection.input({ type: "console-input", text }));
    const size = screen.onResize(({ cols, rows }) =>
      connection.input({ type: "console-size", cols, rows })
    );
    const observer = new ResizeObserver(() => fitter.fit());
    observer.observe(container);
    void connection
      .request({ type: "console-open" }, controller.signal)
      .then((history) => {
        if (controller.signal.aborted) return;
        screen.write(history);
        fitter.fit();
        connection.input({ type: "console-size", cols: screen.cols, rows: screen.rows });
        screen.focus();
      })
      .catch((error) => {
        if (!controller.signal.aborted) setError(errorMessage(error));
      });
    return () => {
      controller.abort();
      observer.disconnect();
      input.dispose();
      size.dispose();
      screen.dispose();
      terminal.current = null;
    };
  }, [connection, bootId]);

  useEffect(() => {
    if (terminal.current) terminal.current.options.disableStdin = locked;
  }, [connection, bootId, locked]);

  function reclaimConsole() {
    if (!connection) return;
    setError("");
    void connection.request({ type: "console-reclaim" }).then(
      () => terminal.current?.focus(),
      (error) => setError(errorMessage(error))
    );
  }

  const status = error || state?.error || (locked ? "Agent is controlling the console." : "");
  return (
    <ComputerView
      title="Console"
      status={bootId !== undefined ? status : undefined}
      actions={
        locked &&
        connection &&
        bootId !== undefined && (
          <button type="button" className={secondaryButton} onClick={reclaimConsole}>
            Take control
          </button>
        )
      }
    >
      {bootId === undefined ? (
        <ComputerMessage state={state} error={connectionError}>
          Start the computer to use the console.
        </ComputerMessage>
      ) : (
        <div
          className="min-h-0 flex-1 overflow-hidden bg-[#070807] p-3"
          aria-label="Linux terminal"
        >
          <div ref={area} className="h-full" />
        </div>
      )}
    </ComputerView>
  );
}

createRoot(document.getElementById("root")!).render(<Console />);
