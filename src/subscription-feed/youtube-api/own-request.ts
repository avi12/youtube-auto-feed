const REQUEST_TIMEOUT_MS = 15 * 1000;

interface SendOwnRequestParams<Result> {
  url: string;
  init?: Omit<RequestInit, "signal">;
  /** Reads what is needed out of the response; the timeout covers it too */
  read: (response: Response) => Promise<Result>;
  signal: AbortSignal;
}

// Every request of the extension's own goes through here: pollers wait for their request, so one that
// never settles would end polling for good. Settles to null when aborted, timed out or failed.
export async function sendOwnRequest<Result>({ url, init, read, signal }: SendOwnRequestParams<Result>) {
  if (signal.aborted) {
    return null;
  }

  // AbortSignal.any needs Chrome 116, above the extension's floor
  const controller = new AbortController();
  function abortRequest() {
    controller.abort();
  }

  const timer = setTimeout(abortRequest, REQUEST_TIMEOUT_MS);
  signal.addEventListener("abort", abortRequest, { once: true });
  try {
    const response = await fetch(url, {
      ...init,
      signal: controller.signal
    });
    const result = await read(response);
    return controller.signal.aborted ? null : result;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
    signal.removeEventListener("abort", abortRequest);
  }
}
