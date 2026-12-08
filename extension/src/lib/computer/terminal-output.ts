import type { JobOutput } from "./protocol";

const retainedOutput = 128_000;
const readSize = 8_000;

export class TerminalOutput {
  #text = "";
  #offset = 0;

  get text() {
    return this.#text;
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
    const availableThrough = this.#offset + this.#text.length;
    const start = Math.max(this.#offset, Math.min(offset, availableThrough));
    const text = this.#text.slice(start - this.#offset, start - this.#offset + readSize);
    return {
      text,
      nextOffset: start + text.length,
      availableThrough,
      truncated: offset < this.#offset,
    };
  }

  recent() {
    return this.read(this.#offset + Math.max(0, this.#text.length - readSize));
  }
}

export function waitForOutputChange(listeners: Set<() => void>, waitMs: number) {
  return new Promise<void>((resolve) => {
    const timer = setTimeout(finish, Math.min(waitMs, 5_000));
    function finish() {
      clearTimeout(timer);
      listeners.delete(finish);
      resolve();
    }
    listeners.add(finish);
  });
}
