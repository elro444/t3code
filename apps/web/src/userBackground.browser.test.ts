import { describe, expect, it, vi } from "vite-plus/test";

import { clearUserBackground, saveUserBackground, startUserBackground } from "./userBackground";

const shown = vi.hoisted(() => ({ urls: [] as (string | null)[] }));

vi.mock(import("./themeBackground"), () => ({
  setUserBackgroundUrl: (url: string | null) => {
    shown.urls.push(url);
  },
}));

const GIF = Uint8Array.from(atob("R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7"), (c) =>
  c.charCodeAt(0),
);

/** Starts the background with a saved image and a controllable window visibility. */
async function showBackground(file: File) {
  shown.urls = [];
  const visibility = vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
  const stop = startUserBackground();
  await saveUserBackground(file);
  await vi.waitFor(() => expect(shown.urls.at(-1)).toMatch(/^blob:/));
  return {
    shownUrl: () => shown.urls.at(-1) ?? null,
    changes: () => shown.urls.length,
    setVisible(value: boolean) {
      visibility.mockReturnValue(value ? "visible" : "hidden");
      document.dispatchEvent(new Event("visibilitychange"));
    },
    loseFocus() {
      window.dispatchEvent(new Event("blur"));
    },
    async [Symbol.asyncDispose]() {
      stop();
      visibility.mockRestore();
      await clearUserBackground();
    },
  };
}

describe("startUserBackground", () => {
  it("pauses a GIF on its first frame while the window is hidden", async () => {
    await using background = await showBackground(
      new File([GIF], "loop.gif", { type: "image/gif" }),
    );
    const animated = background.shownUrl();

    background.setVisible(false);
    const still = background.shownUrl();
    expect(still).toMatch(/^blob:/);
    expect(still).not.toBe(animated);

    background.setVisible(true);
    expect(background.shownUrl()).toBe(animated);
  });

  it("keeps a GIF playing in a window that is visible but unfocused", async () => {
    await using background = await showBackground(
      new File([GIF], "loop.gif", { type: "image/gif" }),
    );
    const animated = background.shownUrl();

    background.loseFocus();
    expect(background.shownUrl()).toBe(animated);
  });

  it("keeps a still image as it is when the window is hidden", async () => {
    await using background = await showBackground(
      new File([GIF], "still.png", { type: "image/png" }),
    );
    const changes = background.changes();

    background.setVisible(false);
    expect(background.changes()).toBe(changes);
  });
});
