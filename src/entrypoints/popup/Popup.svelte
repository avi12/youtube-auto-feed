<script lang="ts">
  import { type FeedSettings, SETTING_STORAGE_KEYS } from "@/shared/settings";
  import Footer from "./components/Footer.svelte";
  import Header from "./components/Header.svelte";
  import Section from "./components/Section.svelte";
  import Switch from "./components/Switch.svelte";
  import { storage } from "#imports";
  import { untrack } from "svelte";

  const preloadedSettings: FeedSettings = $props();

  // Props are a one-time preload; untrack so later prop identity churn cannot reset local state.
  const settings = $state(untrack(() => ({ ...preloadedSettings })));

  interface ChangeSettingParams {
    name: keyof FeedSettings;
    isEnabled: boolean;
  }

  // Saved only on the viewer's own change: writing the rest back could undo a newer synced value
  function changeSetting({ name, isEnabled }: ChangeSettingParams) {
    settings[name] = isEnabled;
    storage.setItem(SETTING_STORAGE_KEYS[name], isEnabled).catch(() => {});
  }
</script>

<main style:--ytaf-motion-scale={settings.isAnimationsEnabled ? "1" : "0"} class="app">
  <Header />

  <Section label="Settings">
    <Switch
      description="Keep the subscriptions feed updating in real time"
      label="Extension enabled"
      bind:checked={
        () => settings.isExtensionEnabled,
        isEnabled =>
          changeSetting({
            name: "isExtensionEnabled",
            isEnabled
          })
      } />
    <Switch
      description="Slide and fade feed changes as they happen"
      label="Animations"
      bind:checked={
        () => settings.isAnimationsEnabled,
        isEnabled =>
          changeSetting({
            name: "isAnimationsEnabled",
            isEnabled
          })
      } />
    <Switch
      description="Refresh the title, subscriber count and recommendations while you watch"
      label="Live video pages"
      bind:checked={
        () => settings.isVideoPageUpdatesEnabled,
        isEnabled =>
          changeSetting({
            name: "isVideoPageUpdatesEnabled",
            isEnabled
          })
      } />
  </Section>

  <Footer />
</main>

<style>
  .app {
    display: flex;
    flex-direction: column;
    gap: 16px;
    padding-block: 20px 22px;
    padding-inline: 16px;
  }
</style>
