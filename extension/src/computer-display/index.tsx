import { useEffect, useRef, useState, type MouseEvent as ReactMouseEvent } from "react";
import { createRoot } from "react-dom/client";
import { ComputerMessage, ComputerView } from "../components/computer-view";
import { useComputerConnection } from "@/lib/computer/hooks";
import type { ScreenInput } from "@/lib/computer/protocol";
import { errorMessage } from "@/lib/errors";
import "@/stylesheets/globals.css";

document.title = "Display · Waffy Computer";

function Display() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const buttons = useRef(new Set<number>());
  const { connection, state, error } = useComputerConnection();
  const [frameError, setFrameError] = useState("");
  const [hasFrame, setHasFrame] = useState(false);
  const bootId = state?.phase === "running" && state.hardware?.display ? state.bootId : undefined;
  const running = bootId !== undefined;
  const send = (input: ScreenInput) => connection?.input({ type: "screen-input", input });

  useEffect(() => {
    setFrameError("");
    setHasFrame(false);
    const output = canvas.current;
    const context = output?.getContext("2d");
    if (!connection || bootId === undefined || !output || !context) return;
    const controller = new AbortController();
    let frame = 0;
    let since: string | undefined;
    const readFrame = async () => {
      try {
        const result = await connection.request(
          { type: "display-frame", since },
          controller.signal
        );
        if (controller.signal.aborted) return;
        since = result.revision;
        if (result.frame) {
          const { width, height, data } = result.frame;
          if (output.width !== width) output.width = width;
          if (output.height !== height) output.height = height;
          const pixels =
            data.buffer instanceof ArrayBuffer
              ? new Uint8ClampedArray(data.buffer, data.byteOffset, data.length)
              : new Uint8ClampedArray(data);
          context.putImageData(new ImageData(pixels, width, height), 0, 0);
          setHasFrame(true);
        } else if (result.frame === null) {
          context.clearRect(0, 0, output.width, output.height);
          setHasFrame(false);
        }
        frame = requestAnimationFrame(() => void readFrame());
      } catch (error) {
        if (!controller.signal.aborted) setFrameError(errorMessage(error));
      }
    };
    void readFrame();
    return () => {
      controller.abort();
      cancelAnimationFrame(frame);
    };
  }, [connection, bootId]);

  useEffect(() => {
    if (!running || !connection) return;
    const pressed = buttons.current;
    function releaseButton(event: MouseEvent) {
      if (pressed.delete(event.button)) {
        connection?.input({
          type: "screen-input",
          input: { action: "button", button: event.button, down: false },
        });
      }
    }
    window.addEventListener("mouseup", releaseButton);
    return () => {
      window.removeEventListener("mouseup", releaseButton);
      pressed.clear();
    };
  }, [connection, running]);

  function pointer(event: ReactMouseEvent<HTMLCanvasElement>) {
    const bounds = event.currentTarget.getBoundingClientRect();
    const range = (offset: number, length: number) =>
      Math.max(0, Math.min(32767, Math.round((32767 * offset) / length)));
    send({
      action: "move",
      x: range(event.clientX - bounds.left, bounds.width),
      y: range(event.clientY - bounds.top, bounds.height),
      dx: event.movementX,
      dy: event.movementY,
    });
  }
  const showDisplay = running && hasFrame && !frameError;
  return (
    <ComputerView title="Display" status={showDisplay ? state?.error : undefined}>
      {!showDisplay && (
        <ComputerMessage state={state} error={error || frameError}>
          {running
            ? "Waiting for a graphical app."
            : state?.phase === "running"
              ? "Enable the virtual display and reboot the computer."
              : "Start the computer to use the display."}
        </ComputerMessage>
      )}
      <div
        className={
          showDisplay
            ? "grid min-h-0 flex-1 grid-cols-1 grid-rows-1 place-items-center overflow-hidden p-4"
            : "hidden"
        }
      >
        {running && (
          <canvas
            ref={canvas}
            width={640}
            height={480}
            tabIndex={0}
            aria-label="Linux display"
            className="max-h-full max-w-full border border-white/10 object-contain focus-visible:outline-green"
            onMouseMove={pointer}
            onContextMenu={(event) => event.preventDefault()}
            onMouseDown={(event) => {
              event.currentTarget.focus();
              buttons.current.add(event.button);
              send({ action: "button", button: event.button, down: true });
            }}
            onWheel={(event) => send({ action: "wheel", clicks: -Math.sign(event.deltaY) })}
            onKeyDown={(event) => {
              if (event.key === "Tab") return;
              event.preventDefault();
              send({ action: "key", code: event.code, down: true });
            }}
            onKeyUp={(event) => {
              if (event.key === "Tab") return;
              event.preventDefault();
              send({ action: "key", code: event.code, down: false });
            }}
            onBlur={() => {
              buttons.current.clear();
              send({ action: "release" });
            }}
          />
        )}
      </div>
    </ComputerView>
  );
}

createRoot(document.getElementById("root")!).render(<Display />);
