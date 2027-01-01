import { warnInDev } from "@/shared/warn-in-dev";

// State the monitors react to, after Svelte's $state and $effect. A cell holds one value. An effect names
// the value it depends on and runs again whenever that value changes; the work of its previous run is
// aborted first, so nothing started under an old state can act under a new one.
//
// Derived values are plain functions over cells: after any change every effect reads its value again and
// only those whose value differs rerun. There are a handful of effects, so nothing tracks dependencies.

const MAX_FLUSH_PASSES = 100;

const effectRefreshers = new Set<() => void>();
let isFlushing = false;
let isFlushStale = false;

function runFlushPasses() {
  for (let iPass = 0; iPass < MAX_FLUSH_PASSES; iPass++) {
    isFlushStale = false;
    for (const refreshEffect of effectRefreshers) {
      refreshEffect();
    }

    if (!isFlushStale) {
      return;
    }
  }

  warnInDev("Effects keep changing the state they depend on");
}

// A change made by an effect joins the flush already running, so effects never nest.
function flushEffects() {
  if (isFlushing) {
    isFlushStale = true;
    return;
  }

  isFlushing = true;
  try {
    runFlushPasses();
  } finally {
    isFlushing = false;
  }
}

export function createCell<Value>(initialValue: Value) {
  let current = initialValue;
  return {
    get: () => current,
    set(value: Value) {
      if (Object.is(current, value)) {
        return;
      }

      current = value;
      flushEffects();
    }
  };
}

export type Cell<Value> = ReturnType<typeof createCell<Value>>;

interface EffectRun<Value> {
  value: Value;
  signal: AbortSignal;
}

interface EffectParams<Value> {
  /** Reads the value the effect depends on; compared by identity */
  select: () => Value;
  /** Runs for each new value, with a signal aborted once the value changes or the effect ends */
  run: (effectRun: EffectRun<Value>) => void;
  /** Ends the effect, together with its current run */
  signal: AbortSignal;
}

interface StartedRun<Value> {
  value: Value;
  controller: AbortController;
}

export function createEffect<Value>({ select, run, signal }: EffectParams<Value>) {
  if (signal.aborted) {
    return;
  }

  let current: StartedRun<Value> | null = null;

  function refreshEffect() {
    const value = select();
    if (current && Object.is(current.value, value)) {
      return;
    }

    current?.controller.abort();
    const controller = new AbortController();
    current = {
      value,
      controller
    };
    try {
      run({
        value,
        signal: controller.signal
      });
    } catch (error) {
      warnInDev(`An effect failed: ${String(error)}`);
    }
  }

  effectRefreshers.add(refreshEffect);
  signal.addEventListener(
    "abort",
    () => {
      effectRefreshers.delete(refreshEffect);
      current?.controller.abort();
    },
    { once: true }
  );
  flushEffects();
}
