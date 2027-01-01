import { storage } from "#imports";
import { defaultSettings, type FeedSettings, SETTING_NAMES, SETTING_STORAGE_KEYS } from "@/shared/settings";
import { settingsMessenger } from "@/shared/settings-messaging";
import { loadStoredSettings } from "@/shared/settings-storage";

// ISOLATED-world bridge: the only context with browser.storage access. It answers MAIN's startup
// "getSettings" pull and broadcasts every change so the MAIN-world mirror stays in sync.
export default defineContentScript({
  matches: ["https://www.youtube.com/*", "https://m.youtube.com/*"],
  runAt: "document_start",
  async main(context) {
    const defaults = defaultSettings();
    let currentSettings: FeedSettings | null = null;

    // An update leaves this copy without storage but still hearing the page, where it would answer with
    // settings it can no longer keep current; WXT retires it once the new version starts in this tab
    context.onInvalidated(settingsMessenger.onMessage("getSettings", () => currentSettings));

    function publishSettings(settings: FeedSettings) {
      currentSettings = settings;
      settingsMessenger.sendMessage("settingsChanged", settings).catch(() => {});
    }

    // Watched before loading: a change made meanwhile is newer than whatever the load returns
    const changedWhileLoading: Partial<FeedSettings> = {};
    for (const name of SETTING_NAMES) {
      const unwatch = storage.watch<boolean>(SETTING_STORAGE_KEYS[name], value => {
        const newValue = value ?? defaults[name];
        if (!currentSettings) {
          changedWhileLoading[name] = newValue;
          return;
        }

        publishSettings({
          ...currentSettings,
          [name]: newValue
        });
      });
      context.onInvalidated(unwatch);
    }

    const storedSettings = await loadStoredSettings();
    if (context.isValid) {
      publishSettings({
        ...storedSettings,
        ...changedWhileLoading
      });
    }
  }
});
