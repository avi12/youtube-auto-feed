import { defaultSettings, feedSettingsSchema } from "@/shared/settings";
import { settingsMessenger } from "@/shared/settings-messaging";

let currentSettings = defaultSettings();

export function isExtensionEnabled() {
  return currentSettings.isExtensionEnabled;
}

export function isAnimationsEnabled() {
  return currentSettings.isAnimationsEnabled;
}

export function isVideoPageUpdatesEnabled() {
  return currentSettings.isVideoPageUpdatesEnabled;
}

export function initSettingsClient(onChange?: () => void) {
  function applySettings({ data }: { data: unknown }) {
    const parsed = feedSettingsSchema.safeParse(data);
    if (parsed.success) {
      currentSettings = parsed.data;
      onChange?.();
    }
  }

  settingsMessenger.onMessage("settingsChanged", applySettings);
  settingsMessenger
    .sendMessage("getSettings")
    .then(data => applySettings({ data }))
    .catch(() => {});
}
