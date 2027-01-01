import { warnInDev } from "@/shared/warn-in-dev";

// Repeats a job on a steady cadence until its signal is aborted. A turn starts only once the previous one
// has ended, so a slow response never has a second request racing it.

interface PollerParams {
  run: () => Promise<void>;
  intervalMs: number;
  firstDelayMs: number;
  signal: AbortSignal;
}

export function startPoller({ run, intervalMs, firstDelayMs, signal }: PollerParams) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let isRunning = false;
  let isRunAgainWanted = false;

  async function takeTurn() {
    clearTimeout(timer);

    if (signal.aborted) {
      return;
    }

    if (isRunning) {
      isRunAgainWanted = true;
      return;
    }

    isRunning = true;
    isRunAgainWanted = false;
    const nextTurnTime = Date.now() + intervalMs;
    await run().catch((error: unknown) => warnInDev(`A poll failed: ${String(error)}`));
    isRunning = false;
    scheduleTurn(isRunAgainWanted ? 0 : Math.max(0, nextTurnTime - Date.now()));
  }

  function scheduleTurn(delayMs: number) {
    if (!signal.aborted) {
      timer = setTimeout(takeTurn, delayMs);
    }
  }

  signal.addEventListener("abort", () => clearTimeout(timer), { once: true });
  scheduleTurn(firstDelayMs);

  return {
    /** Takes a turn at once, or right after the one that is running */
    runNow() {
      takeTurn().catch(() => {});
    }
  };
}
