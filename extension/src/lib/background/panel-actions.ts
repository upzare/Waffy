import Browser, { type Runtime } from "webextension-polyfill";
import {
  ASK_SELECTION_ACTION,
  SUMMARIZE_PAGE_ACTION,
  clearPendingPanelActions,
  openPanelForAction,
  type AskSelectionRequest,
} from "../panel-actions";

const SUMMARIZE_PAGE_MENU_ID = "waffy-summarize-page";

export function registerPanelActionListeners() {
  chrome.runtime.onInstalled.addListener(() => {
    chrome.contextMenus.removeAll(() => {
      chrome.contextMenus.create({
        id: SUMMARIZE_PAGE_MENU_ID,
        title: "Summarize this page",
        contexts: ["page"],
        documentUrlPatterns: ["http://*/*", "https://*/*", "file://*/*"],
      });
    });
  });

  chrome.contextMenus.onClicked.addListener(({ menuItemId }, tab) => {
    if (menuItemId !== SUMMARIZE_PAGE_MENU_ID || tab?.id == null) return;
    void openPanelForAction(tab.windowId, { type: SUMMARIZE_PAGE_ACTION, tabId: tab.id });
  });

  Browser.runtime.onMessage.addListener((incoming: unknown, sender: Runtime.MessageSender) => {
    const request = incoming as AskSelectionRequest | null;
    if (
      request?.action !== ASK_SELECTION_ACTION ||
      sender.id !== Browser.runtime.id ||
      typeof request.text !== "string" ||
      !request.text.trim()
    ) {
      return undefined;
    }
    return openPanelForAction(sender.tab?.windowId, {
      type: ASK_SELECTION_ACTION,
      text: request.text,
    });
  });

  chrome.windows.onRemoved.addListener((windowId) => {
    // Session storage can already be unavailable while Chrome is shutting down.
    void clearPendingPanelActions(windowId).catch(() => {});
  });
}
