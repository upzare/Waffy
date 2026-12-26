import { errorMessage } from "@/lib/errors";
import { sleep } from "@/lib/utils";
import type { ComputerJob, JobResult } from "./protocol";

const savedOutputLimit = 32_000;

export type ComputerCommandLog = JobResult & { captureError?: string };

export function createComputerCommandLog(command: string, job: ComputerJob): ComputerCommandLog {
  return {
    job: { ...job, command },
    output: { text: "", nextOffset: 0, availableThrough: 0, truncated: false },
  };
}

export function isComputerCommandActive({ job, captureError }: ComputerCommandLog) {
  return !captureError && (job.phase === "queued" || job.phase === "running");
}

export function interruptComputerCommandLog(command: ComputerCommandLog) {
  if (command.job.phase === "queued" || command.job.phase === "running") {
    command.job.phase = "interrupted";
    command.job.error = "The computer closed before the command finished.";
    command.output.availableThrough = command.output.nextOffset;
  } else if (shouldFollowComputerCommand(command)) {
    command.captureError = "The computer closed before the rest of the output was saved.";
  } else {
    return false;
  }
  return true;
}

export function shouldFollowComputerCommand(command: ComputerCommandLog) {
  const { output, captureError } = command;
  return (
    isComputerCommandActive(command) ||
    (!captureError && output.nextOffset < output.availableThrough)
  );
}

export async function followComputerCommand(
  initial: ComputerCommandLog,
  read: (previous: JobResult, limit: number) => Promise<JobResult>,
  save: (command: ComputerCommandLog) => Promise<number>
) {
  let current = initial;
  while (shouldFollowComputerCommand(current)) {
    let snapshot: JobResult;
    try {
      snapshot = await read(current, savedOutputLimit);
    } catch (error) {
      await save({ ...current, captureError: errorMessage(error) });
      return;
    }
    current = {
      job: { ...snapshot.job, command: initial.job.command },
      output: snapshot.output,
    };
    const started = performance.now();
    if (!(await save(current))) return;
    const wait = 250 - (performance.now() - started);
    if (wait > 0 && shouldFollowComputerCommand(current)) await sleep(wait);
  }
}
