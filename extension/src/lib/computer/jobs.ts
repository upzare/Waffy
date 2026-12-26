import { errorMessage } from "@/lib/errors";
import type { Pty, PtySize, WorkerKernel } from "unkernel/web";
import type { ComputerJob, JobResult, JobSignal, ReadJob, RunCommand } from "./protocol";
import { TerminalOutput, waitForChange } from "./terminal-output";

const retainedJobs = 32;
const initialWaitMs = 5_000;
const maxWaitMs = 60_000;
// Allow the quiet 10s, 20s and 40s checks to share one request, below the 120s RPC timeout.
const readBudgetMs = 70_000;

interface Job {
  status: ComputerJob;
  controller: AbortController;
  process?: Pty;
  keepStdinOpen: boolean;
  size: PtySize;
  output: TerminalOutput;
  changed: Set<() => void>;
  finished: Set<() => void>;
  nextWaitMs: number;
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
    };
    const job: Job = {
      status,
      controller: new AbortController(),
      keepStdinOpen: options.keepStdinOpen ?? false,
      size: { cols: 100, rows: 32 },
      output: new TerminalOutput(),
      changed: new Set(),
      finished: new Set(),
      nextWaitMs: initialWaitMs,
    };
    this.#jobs.set(status.id, job);
    void this.#run(job, options.command, boot);
    return status;
  }

  async readForAgent({ id, offset, cursor = 0, waitMs }: ReadJob, signal: AbortSignal) {
    const job = this.#get(id);
    signal.throwIfAborted();
    const start = offset ?? cursor;
    if (job.keepStdinOpen || waitMs === 0) {
      if (waitMs && active(job) && job.output.availableThrough <= start) {
        await waitForChange(job.changed, Math.min(waitMs, 5_000), signal);
      }
      return { job: job.status, output: job.output.read(start) };
    }

    // Return the first result promptly. On follow-up reads, skip empty progress
    // reports. Only job completion can wake a wait before its deadline.
    let remaining = job.nextWaitMs === initialWaitMs ? initialWaitMs : readBudgetMs;
    while (active(job) && job.nextWaitMs <= remaining) {
      const delay = job.nextWaitMs;
      await waitForChange(job.finished, delay, signal);
      remaining -= delay;
      job.nextWaitMs = Math.min(delay * 2, maxWaitMs);
      if (job.output.availableThrough > start) break;
    }
    // Show the end of a large build log first. Explicit offsets still page through it.
    const output =
      offset === undefined ? job.output.recent({ since: cursor }) : job.output.read(offset);
    return { job: job.status, output };
  }

  async readForLog(previous: JobResult, limit: number): Promise<JobResult> {
    const job = this.#get(previous.job.id);
    if (
      active(job) &&
      job.status.phase === previous.job.phase &&
      job.output.availableThrough === previous.output.nextOffset
    ) {
      await waitForChange(job.changed);
    }
    return { job: job.status, output: job.output.recent({ limit }) };
  }

  async write(id: string, data?: string, eof?: boolean) {
    const job = this.#get(id);
    const process = job.process;
    if (!process || job.status.phase !== "running") throw new Error("The job is not running.");
    if (!job.keepStdinOpen) throw new Error("The job was started with stdin closed.");
    if (data) await process.write(data);
    if (eof) await process.write("\x04");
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
    if (
      !job ||
      !active(job) ||
      !Number.isSafeInteger(cols) ||
      cols < 1 ||
      cols > 512 ||
      !Number.isSafeInteger(rows) ||
      rows < 1 ||
      rows > 256 ||
      (job.size.cols === cols && job.size.rows === rows)
    )
      return;

    job.process?.resize(cols, rows);
    job.size = { cols, rows };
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
    for (const notify of job.finished) notify();
    this.#notify(job);
  }

  #collect(job: Job, stream: ReadableStream<Uint8Array>) {
    const decoder = new TextDecoder();
    const append = (text: string) => {
      if (!text) return;
      job.output.append(text);
      this.#notify(job);
    };
    return stream.pipeTo(
      new WritableStream({
        write: (data) => append(decoder.decode(data, { stream: true })),
        close: () => append(decoder.decode()),
      })
    );
  }

  async #run(job: Job, command: string, boot: (signal: AbortSignal) => Promise<WorkerKernel>) {
    const { signal } = job.controller;
    try {
      const vm = await boot(signal);
      signal.throwIfAborted();
      // Give unattended commands EOF on stdin while both output streams use the terminal.
      const args = job.keepStdinOpen
        ? ["-c", command]
        : ["-c", 'exec /bin/sh -c "$1" </dev/null', "sh", command];
      const process = await vm.spawn("/bin/sh", args, { ...job.size, signal });
      job.process = process;
      void process.ended.catch(() => {});
      signal.throwIfAborted();
      const { cols, rows } = job.size;
      if (cols !== process.cols || rows !== process.rows) {
        process.resize(cols, rows);
      }
      job.status = { ...job.status, phase: "running" };
      this.#notify(job);

      const [end] = await Promise.all([process.ended, this.#collect(job, process.output)]);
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
      await job.process?.close().catch(() => {});
      job.process = undefined;
    }
  }
}
