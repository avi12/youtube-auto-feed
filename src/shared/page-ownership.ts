// A copy of this extension outlives the extension that injected it: updating, disabling or reloading the
// extension cuts a content script off from it, but page-world code simply runs on. When the new version is
// then injected into the open tab (Firefox does so for every update), two copies would poll and write the
// same feed. So each script takes the page over as it starts, which retires the copy before it.

const TAKE_OVER_EVENT = "ytaf:take-over";

/** Retires the running copy of the same script, and returns the signal that will retire this one */
export function takeOverPage(scriptName: string) {
  const eventName = `${TAKE_OVER_EVENT}:${scriptName}`;
  document.dispatchEvent(new Event(eventName));

  const owner = new AbortController();
  document.addEventListener(eventName, () => owner.abort(), { once: true });
  return owner.signal;
}
