import { type Cell, createCell } from "@/shared/reactivity/cell";

interface TrackPageReadinessParams {
  isReady: () => boolean;
  /** Runs once the page is ready, before the cell says so */
  prepare?: () => Promise<unknown>;
  signal: AbortSignal;
}

function waitForPage({ isReady, signal }: TrackPageReadinessParams) {
  return new Promise<void>(resolve => {
    if (isReady()) {
      resolve();
      return;
    }

    const observer = new MutationObserver(() => {
      if (isReady()) {
        observer.disconnect();
        resolve();
      }
    });
    observer.observe(document.body, {
      childList: true,
      subtree: true
    });
    signal.addEventListener("abort", () => observer.disconnect(), { once: true });
  });
}

async function markReadyOncePrepared({ cell, ...params }: TrackPageReadinessParams & { cell: Cell<boolean> }) {
  await waitForPage(params);
  await params.prepare?.();

  if (!params.signal.aborted) {
    cell.set(true);
  }
}

/** A cell that turns true once YouTube has rendered the page; it stays false if the visit ends first */
export function trackPageReadiness(params: TrackPageReadinessParams) {
  const cell = createCell(false);
  markReadyOncePrepared({
    ...params,
    cell
  }).catch(() => {});
  return cell;
}
