import { errorMessage } from "@/lib/errors";
import { equalJson, sleep } from "@/lib/utils";
import type { ComputerJob, JobOutput, JobResult, ReadJob } from "./protocol";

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

function appendOutput(previous: JobOutput, page: JobOutput): JobOutput {
  const text = (page.truncated ? "" : previous.text) + page.text;
  return {
    ...page,
    text: text.slice(-savedOutputLimit),
    truncated: previous.truncated || page.truncated || text.length > savedOutputLimit,
  };
}

export async function followComputerCommand(
  initial: ComputerCommandLog,
  read: (options: ReadJob) => Promise<JobResult>,
  save: (command: ComputerCommandLog) => Promise<number>
) {
  let current = initial;
  while (shouldFollowComputerCommand(current)) {
    const started = performance.now();
    let page: JobResult;
    try {
      page = await read({
        id: current.job.id,
        offset: current.output.nextOffset,
        waitMs: 1_000,
      });
    } catch (error) {
      await save({ ...current, captureError: errorMessage(error) });
      return;
    }
    const next = {
      ...current,
      job: { ...page.job, command: current.job.command },
      output: appendOutput(current.output, page.output),
    };
    if (!equalJson(current, next)) {
      if (!(await save(next))) return;
      current = next;
    }
    const wait = 250 - (performance.now() - started);
    if (wait > 0 && shouldFollowComputerCommand(current)) await sleep(wait);
  }
}
