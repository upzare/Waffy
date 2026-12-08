import { errorMessage } from "@/lib/errors";
import { equalJson, sleep } from "@/lib/utils";
import type { ComputerJob, JobOutput, JobResult, ReadJob, RunCommand } from "./protocol";

const savedOutputLimit = 32_000;
const emptyOutput: JobOutput = { text: "", nextOffset: 0, availableThrough: 0, truncated: false };

export type ComputerCommandLog = JobResult & { cwd?: string; pty?: boolean; captureError?: string };

export function createComputerCommandLog(input: RunCommand, job: ComputerJob): ComputerCommandLog {
  return {
    job: { ...job, command: input.command },
    cwd: input.cwd,
    pty: input.pty,
    stdout: emptyOutput,
    stderr: emptyOutput,
  };
}

export function isComputerCommandActive({ job, captureError }: ComputerCommandLog) {
  return !captureError && (job.phase === "queued" || job.phase === "running");
}

export function interruptComputerCommandLog(command: ComputerCommandLog) {
  if (command.job.phase === "queued" || command.job.phase === "running") {
    command.job.phase = "interrupted";
    command.job.error = "The computer closed before the command finished.";
    command.stdout.availableThrough = command.stdout.nextOffset;
    command.stderr.availableThrough = command.stderr.nextOffset;
  } else if (shouldFollowComputerCommand(command)) {
    command.captureError = "The computer closed before the rest of the output was saved.";
  } else {
    return false;
  }
  return true;
}

export function shouldFollowComputerCommand(command: ComputerCommandLog) {
  const { stdout, stderr, captureError } = command;
  return (
    isComputerCommandActive(command) ||
    (!captureError &&
      (stdout.nextOffset < stdout.availableThrough || stderr.nextOffset < stderr.availableThrough))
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
        stdoutOffset: current.stdout.nextOffset,
        stderrOffset: current.stderr.nextOffset,
        waitMs: 1_000,
      });
    } catch (error) {
      await save({ ...current, captureError: errorMessage(error) });
      return;
    }
    const next = {
      ...current,
      job: { ...page.job, command: current.job.command },
      stdout: appendOutput(current.stdout, page.stdout),
      stderr: appendOutput(current.stderr, page.stderr),
    };
    if (!equalJson(current, next)) {
      if (!(await save(next))) return;
      current = next;
    }
    const wait = 250 - (performance.now() - started);
    if (wait > 0 && shouldFollowComputerCommand(current)) await sleep(wait);
  }
}
