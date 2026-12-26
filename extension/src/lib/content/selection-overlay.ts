import logo from "../../../public/assets/logo.svg?raw";
import { ASK_SELECTION_ACTION, type AskSelectionRequest } from "../panel-actions";
import { focusedElement } from "./writing-selection";

const LABEL = "Ask in Waffy";
const GAP = 8;
const STYLES = `
  :host {
    all: initial !important;
    display: block !important;
    position: fixed !important;
    inset: 0 !important;
    pointer-events: none !important;
    z-index: 2147483647 !important;
  }

  :host([hidden]) {
    display: none !important;
  }

  button {
    position: absolute;
    display: flex;
    align-items: center;
    gap: 7px;
    max-width: calc(100vw - 16px);
    padding: 6px 13px;
    overflow: hidden;
    border: 1px solid #444;
    border-radius: 7px;
    background: #171717;
    color: #fff;
    box-shadow: 0 2px 4px #0002, 0 6px 16px #0003;
    font: 600 13px/18px system-ui, sans-serif;
    transition: background-color 150ms, border-color 150ms;
    pointer-events: auto;
    user-select: none;
    cursor: pointer;
  }

  .logo { display: flex; flex: none; width: 18px; }
  .logo svg { display: block; width: 100%; height: auto; }
  .label { overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }

  button:hover:not(:disabled) {
    background: #262626;
    border-color: #555;
  }

  button:focus-visible {
    outline: 2px solid #fff;
    outline-offset: 2px;
    box-shadow: 0 0 0 5px #171717;
  }

  button:disabled { cursor: wait; }

  @media (prefers-reduced-motion: no-preference) {
    button:hover:not(:disabled) .logo {
      animation: logo-shake 420ms ease-in-out;
    }
  }

  @keyframes logo-shake {
    20% { transform: rotate(-14deg); }
    40% { transform: rotate(10deg); }
    60% { transform: rotate(-6deg); }
    80% { transform: rotate(3deg); }
  }
`;

function readSelection() {
  const active = focusedElement();
  if (active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement) {
    if (active.type === "password") return;
    const { selectionStart: start, selectionEnd: end } = active;
    if (start != null && end != null && start < end) {
      return { text: active.value.slice(start, end), rects: [active.getBoundingClientRect()] };
    }
  }

  const selection = document.getSelection();
  if (!selection?.rangeCount || selection.isCollapsed) return;

  const text = selection.toString();
  let range = selection.getRangeAt(0);
  if (range.collapsed) {
    // The document range can collapse to a shadow host even when its text is selected.
    const bounds = selection.getComposedRanges?.()[0];
    if (!bounds || bounds.collapsed) return;
    range = document.createRange();
    range.setStart(bounds.startContainer, bounds.startOffset);
    range.setEnd(bounds.endContainer, bounds.endOffset);
  }
  return { text, rects: Array.from(range.getClientRects()) };
}

function createSelectionButton(onClick: (event: MouseEvent) => void) {
  const host = document.createElement("div");
  host.id = "waffy-selection-overlay";
  host.hidden = true;
  const root = host.attachShadow({ mode: "closed" });
  const style = new CSSStyleSheet();
  style.replaceSync(STYLES);
  root.adoptedStyleSheets = [style];
  const button = document.createElement("button");
  button.type = "button";
  const icon = document.createElement("span");
  icon.className = "logo";
  icon.setAttribute("aria-hidden", "true");
  icon.innerHTML = logo;
  const label = document.createElement("span");
  label.className = "label";
  label.textContent = LABEL;
  button.append(icon, label);
  button.addEventListener("pointerdown", (event) => {
    // Keep the selection in place as the user presses the button.
    event.preventDefault();
    event.stopPropagation();
  });
  button.addEventListener("click", onClick);
  root.append(button);
  document.documentElement.append(host);
  return { host, button, label };
}

export function initSelectionOverlay() {
  let ui: ReturnType<typeof createSelectionButton> | undefined;
  let selectedText = "";
  let selecting = false;
  let frame = 0;

  const hide = () => {
    cancelAnimationFrame(frame);
    frame = 0;
    selectedText = "";
    if (ui) ui.host.hidden = true;
  };

  const askInWaffy = async (event: MouseEvent) => {
    event.stopPropagation();
    if (!event.isTrusted || !selectedText || !ui) return;
    const text = selectedText;
    const { button, label } = ui;
    button.disabled = true;
    let opened = false;
    try {
      opened = await chrome.runtime.sendMessage<AskSelectionRequest, boolean>({
        action: ASK_SELECTION_ACTION,
        text,
      });
    } catch { }
    button.disabled = false;
    if (text !== selectedText) return;
    if (opened) hide();
    else label.textContent = "Try again";
  };

  const scheduleUpdate = () => {
    if (selecting || frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      if (!document.hasFocus() || document.activeElement === ui?.host) return;
      const selection = readSelection();
      if (!selection?.text.trim()) {
        hide();
        return;
      }

      const { clientWidth, clientHeight } = document.documentElement;
      const rects = selection.rects.filter(
        (rect) =>
          rect.width > 0 &&
          rect.height > 0 &&
          rect.right > 0 &&
          rect.left < clientWidth &&
          rect.bottom > 0 &&
          rect.top < clientHeight
      );
      if (!rects.length) {
        hide();
        return;
      }

      ui ??= createSelectionButton(askInWaffy);
      selectedText = selection.text;
      const { host, button, label } = ui;
      label.textContent = LABEL;
      host.hidden = false;

      const { offsetWidth: buttonWidth, offsetHeight: buttonHeight } = button;
      const first = rects[0];
      const above = first.top - buttonHeight - GAP;
      const anchor = above >= GAP ? first : rects[rects.length - 1];
      const top = above >= GAP ? above : anchor.bottom + GAP;
      const center = (Math.max(0, anchor.left) + Math.min(clientWidth, anchor.right)) / 2;
      const left = center - buttonWidth / 2;
      button.style.left = `${Math.max(GAP, Math.min(left, clientWidth - buttonWidth - GAP))}px`;
      button.style.top = `${Math.max(GAP, Math.min(top, clientHeight - buttonHeight - GAP))}px`;
    });
  };

  const dismiss = () => {
    selecting = false;
    hide();
  };

  document.addEventListener("selectionchange", scheduleUpdate);
  document.addEventListener("select", scheduleUpdate, true);
  window.addEventListener(
    "pointerdown",
    (event) => {
      if (event.target === ui?.host) return;
      selecting = event.isPrimary && event.button === 0;
      hide();
    },
    true
  );
  window.addEventListener(
    "pointerup",
    (event) => {
      if (!event.isPrimary || event.button !== 0 || event.target === ui?.host) return;
      selecting = false;
      scheduleUpdate();
    },
    true
  );
  window.addEventListener("pointercancel", dismiss, true);
  window.addEventListener(
    "keydown",
    (event) => {
      if (event.key === "Escape") hide();
    },
    true
  );
  window.addEventListener("scroll", hide, { capture: true, passive: true });
  window.addEventListener("resize", hide);
  window.addEventListener("blur", dismiss);
  window.addEventListener("pagehide", dismiss);
}
