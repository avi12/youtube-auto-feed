import { createCell } from "@/shared/reactivity/cell";
import { defaultSettings, type FeedSettings, feedSettingsSchema, SETTING_NAMES } from "@/shared/settings";
import { settingsMessenger } from "@/shared/settings-messaging";

export const settings = createCell<FeedSettings>(defaultSettings());
let changedAt = 0;

export function isExtensionEnabled() {
  return settings.get().isExtensionEnabled;
}

export function isAnimationsEnabled() {
  return settings.get().isAnimationsEnabled;
}

export function isVideoPageUpdatesEnabled() {
  return settings.get().isVideoPageUpdatesEnabled;
}

export function settingsChangedAt() {
  return changedAt;
}

function applySettings(data: unknown) {
  const parsed = feedSettingsSchema.safeParse(data);
  const isChanged = parsed.success && SETTING_NAMES.some(name => parsed.data[name] !== settings.get()[name]);
  if (isChanged) {
    changedAt = Date.now();
    settings.set(parsed.data);
  }
}

export function initSettingsClient(signal: AbortSignal) {
  let isPushReceived = false;

  const stopListening = settingsMessenger.onMessage("settingsChanged", ({ data }) => {
    isPushReceived = true;
    applySettings(data);
  });
  signal.addEventListener("abort", stopListening, { once: true });
  // The answer was read before any change pushed since, so a push outranks it
  settingsMessenger
    .sendMessage("getSettings")
    .then(data => {
      if (!isPushReceived) {
        applySettings(data);
      }
    })
    .catch(() => {});
}
