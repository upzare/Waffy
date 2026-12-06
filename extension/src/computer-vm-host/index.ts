import { errorMessage } from "@/lib/errors";
import {
  computerCommandsPage,
  computerConsolePage,
  computerDisplayPage,
  computerPort,
  computerPreviewPage,
  type HostEvent,
  type HostRequest,
} from "@/lib/computer/protocol";
import { ComputerRuntime, type ViewRole } from "@/lib/computer/runtime";

const computer = new ComputerRuntime();
const extensionOrigin = chrome.runtime.getURL("");
const pages: Readonly<Record<string, ViewRole>> = {
  "/settings.html": "settings",
  "/setup.html": "setup",
  "/panel.html": "agent",
  [computerCommandsPage]: "command-output",
  [computerConsolePage]: "console",
  [computerDisplayPage]: "display",
  [computerPreviewPage]: "preview",
};

chrome.runtime.onMessage.addListener((message, sender) => {
  if (sender.id !== chrome.runtime.id || sender.tab) return;
  if (sender.url && sender.url !== chrome.runtime.getURL("background.bundle.js")) return;
  if (message?.type === "computer:configuration") computer.configurationChanged(message.record);
});

chrome.runtime.onConnect.addListener((port) => {
  if (!port.name.startsWith(computerPort) || port.sender?.id !== chrome.runtime.id) return;
  if (!port.sender.url?.startsWith(extensionOrigin) || (port.sender.frameId ?? 0) !== 0) return;
  const url = new URL(port.sender.url);
  const role = pages[url.pathname];
  if (!role || !Object.hasOwn(pages, url.pathname)) {
    port.disconnect();
    return;
  }

  const channel = new BroadcastChannel(port.name);
  let connected = true;
  const client = {
    role,
    channelName: port.name,
    port: role === "preview" ? Number(url.searchParams.get("port")) : undefined,
    send(event: HostEvent) {
      if (connected) channel.postMessage(event);
    },
  };
  const detach = computer.connect(client);
  channel.onmessage = async ({ data }: MessageEvent<HostRequest>) => {
    if (!connected || !data) return;
    if ("id" in data) {
      try {
        client.send({
          type: "reply",
          id: data.id,
          value: await computer.request(client, data.command),
        });
      } catch (error) {
        client.send({ type: "reply", id: data.id, error: errorMessage(error) });
      }
    } else {
      void computer.input(client, data).catch(console.error);
    }
  };
  port.onDisconnect.addListener(() => {
    connected = false;
    channel.close();
    detach();
  });
  port.postMessage("ready");
});
