import { errorMessage } from "@/lib/errors";
import {
  computerKey,
  computerLimits,
  loadComputer,
  saveComputerIdentity,
  saveDeviceBinding,
} from "./config";
import {
  computerCommandsPage,
  computerConsolePage,
  computerDisplayPage,
  computerHost,
  computerPreviewPage,
} from "./protocol";
import { openComputerTab } from "./tabs";

export function registerComputerListeners() {
  const root = chrome.runtime.getURL("");
  const hostUrl = chrome.runtime.getURL(computerHost);
  let opening: Promise<void> | undefined;

  function openHost() {
    opening ??= (async () => {
      const existing = await chrome.runtime.getContexts({
        contextTypes: [chrome.runtime.ContextType.OFFSCREEN_DOCUMENT],
        documentUrls: [hostUrl],
      });
      if (existing.length) return;
      await chrome.offscreen.createDocument({
        url: computerHost,
        reasons: [
          chrome.offscreen.Reason.WORKERS,
          chrome.offscreen.Reason.BLOBS,
          chrome.offscreen.Reason.AUDIO_PLAYBACK,
          chrome.offscreen.Reason.USER_MEDIA,
        ],
        justification:
          "Run Waffy's local Linux worker in the background.",
      });
    })().finally(() => {
      opening = undefined;
    });
    return opening;
  }

  chrome.runtime.onMessage.addListener((message, sender, reply) => {
    if (sender.id !== chrome.runtime.id || !sender.url?.startsWith(root)) return;
    let operation: Promise<unknown>;
    if (message?.type === "computer:ensure") {
      const page = new URL(sender.url).pathname;
      if (
        ![
          "/settings.html",
          "/setup.html",
          "/panel.html",
          computerCommandsPage,
          computerConsolePage,
          computerDisplayPage,
          computerPreviewPage,
        ].includes(page)
      )
        return;
      operation = openHost().then(() => ({ ok: true }));
    } else if (sender.url === hostUrl) {
      switch (message?.type) {
        case "computer:boot-settings":
          operation = Promise.all([loadComputer(), computerLimits()]).then(([record, limits]) => ({
            record,
            limits,
          }));
          break;
        case "computer:identity":
          operation = saveComputerIdentity(message.identity, message.authKey);
          break;
        case "computer:device":
          operation = saveDeviceBinding(message.binding);
          break;
        case "computer:open-console":
          operation = openComputerTab(computerConsolePage);
          break;
        default:
          return;
      }
    } else return;

    void operation.then(reply, (error: unknown) => reply({ error: errorMessage(error) }));
    return true;
  });

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "local" && changes[computerKey]?.newValue) {
      void chrome.runtime
        .sendMessage({ type: "computer:configuration", record: changes[computerKey].newValue })
        .catch(() => { });
    }
  });
}
