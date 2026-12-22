import { useEffect, useState, type FormEvent } from "react";
import { createRoot } from "react-dom/client";
import { ComputerMessage, ComputerView } from "../components/computer-view";
import type { ComputerConnection } from "@/lib/computer/connection";
import { useComputerConnection } from "@/lib/computer/hooks";
import { previewPath, type GuestRequest } from "@/lib/computer/protocol";
import { errorMessage } from "@/lib/errors";
import { cn } from "@/lib/utils";
import { fieldLabel, primaryButton, textInput } from "@/settings/styles";
import "@/stylesheets/globals.css";

document.title = "Preview · Waffy Computer";

const query = new URLSearchParams(location.search);
const initialPath = query.get("path") || "/";
const portParam = query.get("port") ?? "";
const initialPort = /^\d+$/.test(portParam) ? Number(portParam) : 0;
const initialRequest =
  initialPort > 0 && initialPort <= 65_535 ? { port: initialPort, path: initialPath } : undefined;

const protection =
  "<meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none'; style-src 'unsafe-inline'; img-src blob: data:; font-src blob: data:; form-action 'none'\">";
const baseStyle =
  "<style>body{color-scheme:light;margin:20px}img{max-width:100%}pre{white-space:pre-wrap;overflow-wrap:anywhere}</style>";

async function previewDocument(
  connection: ComputerConnection,
  { port, path: requested }: GuestRequest,
  objects: Set<string>,
  signal: AbortSignal
) {
  const origin = new URL(`http://127.0.0.1:${port}/`);
  function relativePath(path: string, base = "/") {
    const url = URL.parse(path, new URL(base, origin));
    if (url?.origin !== origin.origin || url.username || url.password) return;
    const pathPrefix = url.pathname.startsWith("//") ? "/." : "";
    return pathPrefix + url.pathname + url.search;
  }

  let path = relativePath(requested);
  if (!path) throw new Error("Enter a path on the guest web server.");
  const load = (path: string) => connection.request({ type: "preview-fetch", port, path }, signal);
  let response = await load(path);
  for (
    let redirects = 0;
    response.location && response.status >= 300 && response.status < 400;
    redirects++
  ) {
    if (redirects >= 4) throw new Error("Too many redirects from the guest.");
    const destination = relativePath(response.location, path);
    if (!destination) throw new Error("The guest redirected to an external site.");
    path = destination;
    response = await load(path);
  }
  const template = document.createElement("template");
  const object = (body: Blob) => {
    signal.throwIfAborted();
    const url = URL.createObjectURL(body);
    objects.add(url);
    return url;
  };
  const mime = response.contentType.toLowerCase();
  if (mime.startsWith("text/html")) {
    template.innerHTML = await response.body.text();
    const content = template.content;
    content
      .querySelectorAll(
        "script, iframe, frame, object, embed, meta, base, form, audio, video, source, svg, math"
      )
      .forEach((element) => element.remove());
    for (const element of content.querySelectorAll("*")) {
      for (const attr of [...element.attributes]) {
        if (
          /^on/i.test(attr.name) ||
          ["srcset", "ping", "target", "download", "data-guest-link"].includes(attr.name)
        ) {
          element.removeAttribute(attr.name);
        }
      }
    }
    for (const anchor of content.querySelectorAll("a[href]")) {
      const href = anchor.getAttribute("href") ?? "";
      if (href.startsWith("#")) continue;
      const target = relativePath(href, path);
      if (target) {
        anchor.setAttribute("data-guest-link", target);
        anchor.setAttribute("href", "#");
      } else anchor.removeAttribute("href");
    }
    const resources = [...content.querySelectorAll("img, link")];
    resources.slice(24).forEach((node) => node.remove());
    await Promise.all(
      resources.slice(0, 24).map(async (node) => {
        const image = node.tagName === "IMG";
        if (!image && node.getAttribute("rel")?.toLowerCase() !== "stylesheet") {
          node.remove();
          return;
        }
        const source = node.getAttribute(image ? "src" : "href");
        const asset = source && relativePath(source, path);
        if (!asset) {
          node.remove();
          return;
        }
        try {
          const file = await load(asset);
          if (file.status === 200 && image && file.contentType.toLowerCase().startsWith("image/")) {
            node.setAttribute("src", object(file.body));
            return;
          }
          if (
            file.status === 200 &&
            !image &&
            file.contentType.toLowerCase().startsWith("text/css")
          ) {
            const css = document.createElement("style");
            css.textContent = (await file.body.text()).replace(/<\/style/gi, "");
            node.replaceWith(css);
            return;
          }
        } catch {
          // An unavailable asset doesn't prevent displaying the rest of the page.
        }
        node.remove();
      })
    );
  } else if (mime.startsWith("image/")) {
    const image = document.createElement("img");
    image.src = object(response.body);
    image.alt = "Guest server response";
    template.content.append(image);
  } else {
    const text = document.createElement("pre");
    text.textContent = await response.body.text();
    template.content.append(text);
  }
  return {
    path,
    status: response.status,
    html: "<!doctype html>" + protection + baseStyle + template.innerHTML,
  };
}

function Preview() {
  const [port, setPort] = useState(initialRequest?.port.toString() ?? "");
  const [path, setPath] = useState(initialPath);
  const [request, setRequest] = useState<GuestRequest | undefined>(initialRequest);
  const [result, setResult] = useState("");
  const [status, setStatus] = useState("");
  const { connection, state, error } = useComputerConnection();
  const bootId = state?.phase === "running" ? state.bootId : undefined;
  const running = bootId !== undefined;

  useEffect(() => {
    if (bootId === undefined || !connection || !request) return;
    const controller = new AbortController();
    const blobs = new Set<string>();
    setResult("");
    setStatus("Loading…");
    void previewDocument(connection, request, blobs, controller.signal).then(
      (page) => {
        if (controller.signal.aborted) return;
        setResult(page.html);
        setPath((current) => (current === request.path ? page.path : current));
        setStatus(`HTTP ${page.status}`);
      },
      (error) => {
        if (controller.signal.aborted) return;
        setResult("");
        setStatus(errorMessage(error));
      }
    );
    return () => {
      controller.abort();
      for (const url of blobs) URL.revokeObjectURL(url);
    };
  }, [connection, request, bootId]);

  function navigate(port: number, path: string) {
    history.replaceState(null, "", previewPath(port, path));
    setPort(String(port));
    setPath(path);
    setRequest({ port, path });
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    if (running && connection) navigate(Number(port), path || "/");
  }

  return (
    <ComputerView
      title={request ? `Preview · ${request.port}` : "Preview"}
      status={running && result ? status : undefined}
    >
      <form
        className="grid grid-cols-[6.5rem_minmax(0,1fr)_auto] items-end gap-2 border-b border-white/10 px-4 py-3 sm:gap-3"
        onSubmit={submit}
      >
        <label className={`grid min-w-0 gap-1.5 ${fieldLabel}`}>
          Port
          <input
            type="number"
            inputMode="numeric"
            min={1}
            max={65535}
            required
            autoFocus={!initialRequest}
            placeholder="8000"
            value={port}
            onChange={(event) => setPort(event.target.value)}
            className={`${textInput} min-w-0`}
          />
        </label>
        <label className={`grid min-w-0 gap-1.5 ${fieldLabel}`}>
          URL path
          <input
            value={path}
            placeholder="/"
            onChange={(event) => setPath(event.target.value)}
            className={`${textInput} min-w-0`}
          />
        </label>
        <button
          type="submit"
          className={cn(primaryButton, "py-3 disabled:cursor-not-allowed disabled:opacity-40")}
          disabled={!running || !connection}
        >
          Load
        </button>
      </form>
      {running && request && result ? (
        <iframe
          title="Guest website"
          sandbox="allow-same-origin"
          srcDoc={result}
          className="min-h-0 flex-1 bg-white"
          onLoad={(event) => {
            event.currentTarget.contentDocument?.addEventListener("click", (event) => {
              const link = (event.target as Element | null)?.closest?.("a[data-guest-link]");
              const destination = link?.getAttribute("data-guest-link");
              if (!destination) return;
              event.preventDefault();
              navigate(request.port, destination);
            });
          }}
        />
      ) : (
        <ComputerMessage state={state} error={error}>
          {running
            ? status || "Enter the port of a web server running on Waffy's Computer."
            : "Start the computer to load a preview."}
        </ComputerMessage>
      )}
    </ComputerView>
  );
}

createRoot(document.getElementById("root")!).render(<Preview />);
