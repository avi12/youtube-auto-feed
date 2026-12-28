import { storage } from "#imports";
import { defaultSettings, type FeedSettings, SETTING_NAMES, SETTING_STORAGE_KEYS } from "@/shared/settings";
import { settingsMessenger } from "@/shared/settings-messaging";
import { loadStoredSettings } from "@/shared/settings-storage";

// ISOLATED-world bridge: the only context with browser.storage access. It answers MAIN's startup
// "getSettings" pull and broadcasts every change so the MAIN-world mirror stays in sync.
export default defineContentScript({
  matches: ["https://www.youtube.com/*", "https://m.youtube.com/*"],
  runAt: "document_start",
  async main() {
    const defaults = defaultSettings();
    let currentSettings: FeedSettings | null = null;

    settingsMessenger.onMessage("getSettings", () => currentSettings);

    const settings = await loadStoredSettings();
    currentSettings = settings;

    function broadcastSettings() {
      settingsMessenger.sendMessage("settingsChanged", settings).catch(() => {});
    }

    for (const name of SETTING_NAMES) {
      storage.watch<boolean>(SETTING_STORAGE_KEYS[name], value => {
        settings[name] = value ?? defaults[name];
        broadcastSettings();
      });
    }
    broadcastSettings();
  }
});
