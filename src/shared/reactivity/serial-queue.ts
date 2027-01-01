import { warnInDev } from "@/shared/warn-in-dev";

// Runs tasks one at a time in the order they were asked for, after Vite's hot update queue. A task
// waiting under the same key is replaced by the newer one, which keeps its place, so a slow task never
// builds up a backlog of outdated ones. A task whose signal is aborted before its turn is skipped.
//
// A task must never wait for another task of its own queue: that one cannot start before it ends.

interface TaskParams<Key> {
  key: Key;
  /** The owner's; left out when the task outlives every page visit */
  signal?: AbortSignal;
  run: () => void | Promise<void>;
}

interface WaitingTask<Key> extends TaskParams<Key> {
  finish: (isCompleted: boolean) => void;
}

// Promise.withResolvers needs Chrome 119, above the extension's floor
function createDeferred() {
  const resolvers: ((isCompleted: boolean) => void)[] = [];
  const promise = new Promise<boolean>(resolve => resolvers.push(resolve));
  return {
    promise,
    resolve: (isCompleted: boolean) => resolvers[0]?.(isCompleted)
  };
}

async function runTask<Key>({ signal, run }: WaitingTask<Key>) {
  if (signal?.aborted) {
    return false;
  }

  try {
    await run();
    return true;
  } catch (error) {
    warnInDev(`A queued task failed: ${String(error)}`);
    return false;
  }
}

export function createSerialQueue<Key>() {
  const waitingByKey = new Map<Key, WaitingTask<Key>>();
  let isDraining = false;

  async function drain() {
    if (isDraining) {
      return;
    }

    isDraining = true;
    // The iterator also visits tasks added while it waits for one to end
    for (const [key, task] of waitingByKey) {
      waitingByKey.delete(key);
      task.finish(await runTask(task));
    }
    isDraining = false;
  }

  return {
    /** Settles to whether the task ran to its end; never rejects */
    enqueue(task: TaskParams<Key>) {
      const completion = createDeferred();
      waitingByKey.get(task.key)?.finish(false);
      waitingByKey.set(task.key, {
        ...task,
        finish: completion.resolve
      });
      drain().catch(() => {});
      return completion.promise;
    }
  };
}
