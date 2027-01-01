import { beforeEach, expect, test, vi } from "vitest";

const PINNED_TRANSLATE = "-300px 0px";

vi.mock("@/subscription-feed/dom/animations", () => ({
  isInViewport: () => true,
  async nextFrame() {}
}));
vi.mock("@/subscription-feed/settings-state", () => ({ isExtensionEnabled: () => true }));
vi.mock("@/subscription-feed/utils/polymer", () => ({ isIronDropdown: () => true }));
vi.mock("@/subscription-feed/utils/video-id", () => ({
  videoIdFromElement: ({ videoId }: { videoId: string }) => videoId
}));
const glideToRest = vi.hoisted(() => vi.fn<(elGlider: { style: { translate: string } }) => void>());
const waitForGlide = vi.hoisted(() => vi.fn<() => Promise<boolean>>());
vi.mock("./mirror-glide", () => ({
  glideToRest,
  waitForGlide,
  isInGlide: () => false,
  pinAtOffset({ elGlider, deltaX, deltaY }: { elGlider: { style: object }; deltaX: number; deltaY: number }) {
    Object.assign(elGlider.style, {
      transition: "none",
      translate: `${deltaX}px ${deltaY}px`
    });
    return true;
  }
}));

interface FakeStyle {
  transition: string;
  translate: string;
}

interface FakeButton {
  matches: () => boolean;
  closest: () => object;
  getAttribute: () => string;
  getBoundingClientRect: () => object;
}

function createTile(videoId: string) {
  const buttons: FakeButton[] = [];
  const elItem = {
    videoId,
    isConnected: true,
    style: {
      translate: ""
    },
    querySelectorAll: () => buttons
  };
  const elButton = {
    matches: () => true,
    closest: () => elItem,
    getAttribute: () => "More actions",
    getBoundingClientRect: () => ({
      left: 300,
      top: 0,
      width: 0,
      height: 0
    })
  };
  buttons.push(elButton);
  return {
    elItem,
    elButton
  };
}

const elDropdown: {
  opened: boolean;
  positionTarget: FakeButton | null;
  left: number;
  style: FakeStyle;
  refit: () => void;
  getBoundingClientRect: () => object;
} = {
  opened: true,
  positionTarget: null,
  left: 0,
  style: {
    transition: "",
    translate: ""
  },
  refit: vi.fn(() => {
    elDropdown.left = 300;
  }),
  getBoundingClientRect: () => ({
    left: elDropdown.left,
    top: 0,
    width: 0,
    height: 0
  })
};

const listeners = new Map<string, (event: object) => void>();
vi.stubGlobal("document", {
  addEventListener: (type: string, listener: (event: object) => void) => listeners.set(type, listener)
});
vi.stubGlobal("addEventListener", () => {});
vi.stubGlobal("ResizeObserver", class {});
vi.stubGlobal("CSS", { escape: (text: string) => text });

const { pinOpenMenuToItsVideo, releaseOpenMenu, startOpenMenuTracking } = await import("./mirror-open-menu");
startOpenMenuTracking(new AbortController().signal);

function openMenuOf({ elButton }: ReturnType<typeof createTile>) {
  elDropdown.positionTarget = elButton;
  listeners.get("iron-overlay-opened")?.({ composedPath: () => [elDropdown] });
}

function pinMenuOnMovedTile() {
  const tile = createTile("moved");
  elDropdown.left = 0;
  openMenuOf(tile);
  tile.elItem.style.translate = PINNED_TRANSLATE;
  return pinOpenMenuToItsVideo();
}

beforeEach(() => {
  glideToRest.mockClear();
  waitForGlide.mockReset();
  waitForGlide.mockResolvedValue(true);
});

test("a menu still open glides along with its tile and is lined up again at rest", async () => {
  const menuPin = pinMenuOnMovedTile();
  expect(menuPin?.translate).toBe(PINNED_TRANSLATE);
  vi.mocked(elDropdown.refit).mockClear();
  await releaseOpenMenu(menuPin);
  expect(glideToRest).toHaveBeenCalledOnce();
  expect(elDropdown.refit).toHaveBeenCalledOnce();
});

test("a menu opened in the same dropdown before the release is left without the old offset", async () => {
  const menuPin = pinMenuOnMovedTile();
  openMenuOf(createTile("other"));
  await releaseOpenMenu(menuPin);
  expect(glideToRest).not.toHaveBeenCalled();
  expect(elDropdown.style).toEqual({
    transition: "",
    translate: ""
  });
});

test("a menu opened in the same dropdown during the glide is not lined up", async () => {
  const menuPin = pinMenuOnMovedTile();
  vi.mocked(elDropdown.refit).mockClear();
  waitForGlide.mockImplementation(async () => {
    openMenuOf(createTile("other"));
    return true;
  });
  await releaseOpenMenu(menuPin);
  expect(elDropdown.refit).not.toHaveBeenCalled();
});

test("an offset another extension put on the dropdown is not touched", async () => {
  const menuPin = pinMenuOnMovedTile();
  elDropdown.style.translate = "10px 0px";
  await releaseOpenMenu(menuPin);
  expect(glideToRest).not.toHaveBeenCalled();
  expect(elDropdown.style.translate).toBe("10px 0px");
});
