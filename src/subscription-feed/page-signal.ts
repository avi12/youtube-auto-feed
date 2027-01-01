/** Never aborts: stands in for the signal of whatever started the work, until each caller has one */
export const { signal: pageSignal } = new AbortController();
