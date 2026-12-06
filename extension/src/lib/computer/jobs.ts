import { errorMessage } from "@/lib/errors";
import type { Pty, Subprocess, WorkerKernel } from "unkernel/web";
import {
  type ComputerJob,
  type JobOutput,
  type JobSignal,
  type ReadJob,
  type RunCommand,
} from "./protocol";

const retainedOutput = 128_000;
const readSize = 8_000;
const retainedJobs = 32;

class TerminalOutput {
  #text = "";
  #offset = 0;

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
}

interface Job {
  status: ComputerJob;
  controller: AbortController;
  process?: Subprocess | Pty;
  stdin?: WritableStreamDefaultWriter<string | Uint8Array>;
  stdout: TerminalOutput;
  stderr: TerminalOutput;
  changed: Set<() => void>;
}

function active({ status }: Job) {
  return status.phase === "queued" || status.phase === "running";
}

export class ComputerJobs {
  #jobs = new Map<string, Job>();
  #completed: string[] = [];

  start(options: RunCommand, boot: (signal: AbortSignal) => Promise<WorkerKernel>) {
    if (this.#jobs.size - this.#completed.length >= 24) {
      throw new Error("Too many commands are running. Wait for a job to finish or stop one.");
    }
    const status: ComputerJob = {
      id: crypto.randomUUID(),
      command: options.command.slice(0, 1_000),
      phase: "queued",
      startedAt: Date.now(),
      ...(options.pty && { terminalSize: { cols: 100, rows: 32 } }),
    };
    const job: Job = {
      status,
      controller: new AbortController(),
      stdout: new TerminalOutput(),
      stderr: new TerminalOutput(),
      changed: new Set(),
    };
    this.#jobs.set(status.id, job);
    void this.#run(job, options, boot);
    return status;
  }

  list() {
    return [...this.#jobs.values()].reverse().map(({ status }) => status);
  }

  async read({ id, stdoutOffset, stderrOffset, waitMs = 0 }: ReadJob) {
    const job = this.#get(id);
    const result = () => ({
      job: job.status,
      stdout: job.stdout.read(stdoutOffset),
      stderr: job.stderr.read(stderrOffset),
    });
    const current = result();
    if (!waitMs || !active(job) || current.stdout.text || current.stderr.text) return current;
    await new Promise<void>((resolve) => {
      const timer = setTimeout(done, Math.min(waitMs, 5_000));
      function done() {
        clearTimeout(timer);
        job.changed.delete(done);
        resolve();
      }
      job.changed.add(done);
    });
    return result();
  }

  async write(id: string, data?: string, eof?: boolean) {
    const job = this.#get(id);
    if (!job.process || job.status.phase !== "running") throw new Error("The job is not running.");
    if ("output" in job.process) {
      if (data) await job.process.write(data);
      if (eof) await job.process.write("\x04");
    } else {
      const stdin = job.stdin;
      if (!stdin) throw new Error("The job was started with stdin closed.");
      if (eof) job.stdin = undefined;
      try {
        if (data) await stdin.write(data);
        if (eof) await stdin.close();
      } finally {
        if (eof) stdin.releaseLock();
      }
    }
  }

  signal(id: string, signal: JobSignal) {
    const job = this.#get(id);
    if (job.status.phase === "queued") {
      job.controller.abort();
      this.#finish(job, { phase: "interrupted" });
    } else if (job.status.phase === "running") {
      job.process?.kill(signal);
    }
    return job.status;
  }

  interruptQueued() {
    for (const job of this.#jobs.values()) {
      if (job.status.phase !== "queued") continue;
      job.controller.abort();
      this.#finish(job, { phase: "interrupted", error: "The computer powered off." });
    }
  }

  resize(id: string, cols: number, rows: number) {
    const job = this.#jobs.get(id);
    const size = job?.status.terminalSize;
    if (
      !job ||
      !size ||
      !active(job) ||
      !Number.isSafeInteger(cols) ||
      cols < 1 ||
      cols > 512 ||
      !Number.isSafeInteger(rows) ||
      rows < 1 ||
      rows > 256 ||
      (size.cols === cols && size.rows === rows)
    )
      return;

    if (job.process && "output" in job.process) job.process.resize(cols, rows);
    job.status = { ...job.status, terminalSize: { cols, rows } };
    this.#notify(job);
  }

  #get(id: string) {
    const job = this.#jobs.get(id);
    if (!job) throw new Error("This job is no longer in the computer's recent jobs.");
    return job;
  }

  #notify(job: Job) {
    for (const notify of job.changed) notify();
  }

  #finish(job: Job, patch: Partial<ComputerJob>) {
    job.status = { ...job.status, ...patch };
    this.#completed.push(job.status.id);
    if (this.#completed.length > retainedJobs) this.#jobs.delete(this.#completed.shift()!);
    this.#notify(job);
  }

  #collect(job: Job, stream: ReadableStream<Uint8Array>, output: TerminalOutput) {
    const decoder = new TextDecoder();
    const append = (text: string) => {
      if (!text) return;
      output.append(text);
      this.#notify(job);
    };
    return stream.pipeTo(
      new WritableStream({
        write: (data) => append(decoder.decode(data, { stream: true })),
        close: () => append(decoder.decode()),
      })
    );
  }

  async #run(job: Job, request: RunCommand, boot: (signal: AbortSignal) => Promise<WorkerKernel>) {
    const { signal } = job.controller;
    try {
      const vm = await boot(signal);
      signal.throwIfAborted();
      const options = { cwd: request.cwd, signal };
      const args = ["-c", request.command];
      const size = job.status.terminalSize;
      const process = size
        ? await vm.spawn("/bin/sh", args, { ...options, ...size, pty: true })
        : await vm.spawn("/bin/sh", args, { ...options, pty: false });
      job.process = process;
      void process.ended.catch(() => {});
      signal.throwIfAborted();
      const latestSize = job.status.terminalSize;
      if (
        latestSize &&
        "output" in process &&
        (latestSize.cols !== process.cols || latestSize.rows !== process.rows)
      ) {
        process.resize(latestSize.cols, latestSize.rows);
      }
      job.status = { ...job.status, phase: "running" };
      this.#notify(job);

      const drains =
        "output" in process
          ? [this.#collect(job, process.output, job.stdout)]
          : [
              this.#collect(job, process.stdout, job.stdout),
              this.#collect(job, process.stderr, job.stderr),
            ];
      if ("stdin" in process) {
        const writer = process.stdin.getWriter();
        if (request.keepStdinOpen) job.stdin = writer;
        else
          void writer
            .close()
            .catch(() => {})
            .finally(() => writer.releaseLock());
      }
      const [end] = await Promise.all([process.ended, ...drains]);
      if (end.type === "exit") {
        this.#finish(job, { phase: "exited", exitCode: end.code });
      } else if (end.type === "signal") {
        this.#finish(job, { phase: "interrupted", signal: end.signal });
      } else {
        this.#finish(job, { phase: "interrupted", error: "The guest session closed." });
      }
    } catch (error) {
      if (!signal.aborted) this.#finish(job, { phase: "failed", error: errorMessage(error) });
    } finally {
      job.stdin?.releaseLock();
      job.stdin = undefined;
      await job.process?.close().catch(() => {});
      job.process = undefined;
    }
  }
}
