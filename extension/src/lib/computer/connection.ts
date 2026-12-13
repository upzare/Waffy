import {
  computerPort,
  type CommandResult,
  type ComputerCommand,
  type ComputerInput,
  type HostEvent,
} from "./protocol";

type Reply = Extract<HostEvent, { type: "reply" }>;

export interface ComputerConnection {
  request<T extends ComputerCommand>(command: T, signal?: AbortSignal): Promise<CommandResult<T>>;
  input(event: ComputerInput): void;
  close(): void;
  bluetoothChannel(): BroadcastChannel;
}

export async function connectComputer(
  receive: (event: Exclude<HostEvent, Reply>) => void,
  disconnected?: () => void
): Promise<ComputerConnection> {
  const response = await chrome.runtime.sendMessage({ type: "computer:ensure" });
  if (!response?.ok) throw new Error(response?.error ?? "Unable to open the computer service.");

  const name = computerPort + crypto.randomUUID();
  const channel = new BroadcastChannel(name);
  const port = chrome.runtime.connect({ name });
  const hello = Promise.withResolvers<void>();
  const requests = new Map<number, (result: Reply) => void>();
  let next = 0;
  let open = true;
  function close() {
    if (!open) return;
    open = false;
    const error = "The computer connection closed.";
    hello.reject(new Error(error));
    for (const [id, settle] of requests) settle({ type: "reply", id, error });
    port.disconnect();
    channel.close();
  }

  port.onDisconnect.addListener(() => {
    if (!open) return;
    close();
    disconnected?.();
  });
  port.onMessage.addListener((message) => {
    if (message === "ready") hello.resolve();
  });
  channel.onmessage = ({ data }: MessageEvent<HostEvent>) => {
    if (data.type === "reply") requests.get(data.id)?.(data);
    else receive(data);
  };

  const timeout = setTimeout(
    () => hello.reject(new Error("The computer service did not respond.")),
    10_000
  );
  try {
    await hello.promise;
  } catch (error) {
    close();
    throw error;
  } finally {
    clearTimeout(timeout);
  }

  return {
    close,
    bluetoothChannel: () => new BroadcastChannel(name + ":bluetooth"),
    input(event) {
      if (open) channel.postMessage(event);
    },
    async request<T extends ComputerCommand>(command: T, signal?: AbortSignal) {
      if (!open) throw new Error("The computer connection closed.");
      signal?.throwIfAborted();
      const id = ++next;
      const response = Promise.withResolvers<Reply>();
      // Large guest files can take longer to read than other computer requests.
      const timer =
        command.type === "computer-export-file"
          ? undefined
          : setTimeout(
              () => response.reject(new Error("The computer did not respond in time.")),
              120_000
            );
      const abort = () => response.reject(signal?.reason);
      signal?.addEventListener("abort", abort, { once: true });
      requests.set(id, response.resolve);
      try {
        channel.postMessage({ id, command });
        const result = await response.promise;
        if (result.error) throw new Error(result.error);
        return result.value as CommandResult<T>;
      } finally {
        clearTimeout(timer);
        requests.delete(id);
        signal?.removeEventListener("abort", abort);
      }
    },
  };
}
