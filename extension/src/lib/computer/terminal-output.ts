import type { JobOutput } from "./protocol";

const retainedOutput = 128_000;
const readSize = 8_000;

export class TerminalOutput {
  #text = "";
  #offset = 0;

  get text() {
    return this.#text;
  }

  get availableThrough() {
    return this.#offset + this.#text.length;
  }

  append(text: string) {
    this.#text += text;
    const overflow = this.#text.length - retainedOutput;
    if (overflow > 0) {
      this.#offset += overflow;
      this.#text = this.#text.slice(overflow);
    }
  }

  read(offset = 0): JobOutput {
    const availableThrough = this.availableThrough;
    const start = Math.max(this.#offset, Math.min(offset, availableThrough));
    const text = this.#text.slice(start - this.#offset, start - this.#offset + readSize);
    return {
      text,
      nextOffset: start + text.length,
      availableThrough,
      truncated: offset < this.#offset,
    };
  }

  recent({ since = 0, limit = readSize } = {}): JobOutput {
    const start = Math.max(since, this.#offset, this.availableThrough - limit);
    return {
      text: this.#text.slice(start - this.#offset),
      nextOffset: this.availableThrough,
      availableThrough: this.availableThrough,
      truncated: start > since,
    };
  }
}

export function waitForChange(listeners: Set<() => void>, waitMs?: number, signal?: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    signal?.throwIfAborted();
    const timer = waitMs === undefined ? undefined : setTimeout(finish, waitMs);
    function finish() {
      clearTimeout(timer);
      listeners.delete(finish);
      signal?.removeEventListener("abort", finish);
      if (signal?.aborted) reject(signal.reason);
      else resolve();
    }
    listeners.add(finish);
    signal?.addEventListener("abort", finish, { once: true });
  });
}
