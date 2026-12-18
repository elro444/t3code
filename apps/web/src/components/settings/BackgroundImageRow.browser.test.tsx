import { DEFAULT_CLIENT_SETTINGS, type ClientSettings } from "@t3tools/contracts/settings";
import { useSyncExternalStore } from "react";
import { describe, expect, it, vi } from "vite-plus/test";
import { userEvent } from "vite-plus/test/browser";

import "~/index.css";
import { render } from "../../../test/render";
import { clearUserBackground } from "../../userBackground";
import { BackgroundImageRow } from "./BackgroundImageRow";

const state = vi.hoisted(() => ({
  settings: null as ClientSettings | null,
  listeners: new Set<() => void>(),
}));

vi.mock(import("../../hooks/useSettings"), async (original) => {
  const { DEFAULT_CLIENT_SETTINGS: defaults } = await import("@t3tools/contracts/settings");
  return {
    ...(await original()),
    useClientSettings: ((selector: (settings: ClientSettings) => unknown) =>
      useSyncExternalStore(
        (listener) => {
          state.listeners.add(listener);
          return () => state.listeners.delete(listener);
        },
        () => selector(state.settings ?? defaults),
      )) as never,
    updateClientSettings: (async (patch: Partial<ClientSettings>) => {
      state.settings = { ...(state.settings ?? defaults), ...patch };
      for (const listener of state.listeners) listener();
    }) as never,
  };
});

const GIF = Uint8Array.from(atob("R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7"), (c) =>
  c.charCodeAt(0),
);

async function setup() {
  await clearUserBackground();
  state.settings = DEFAULT_CLIENT_SETTINGS;
  state.listeners.clear();
  return {
    async [Symbol.asyncDispose]() {
      await clearUserBackground();
      state.settings = DEFAULT_CLIENT_SETTINGS;
    },
  };
}

function fileInput() {
  return document.querySelector<HTMLInputElement>('input[type="file"]')!;
}

describe("BackgroundImageRow", () => {
  it("shows a chosen GIF behind the conversation, and Remove unsets it and its settings", async () => {
    await using _ = await setup();
    await using screen = await render(<BackgroundImageRow />);
    const root = document.documentElement;

    await expect.element(screen.getByRole("button", { name: "Choose…" })).toBeVisible();
    await expect.element(screen.getByText("Background dimming")).not.toBeInTheDocument();

    await userEvent.upload(fileInput(), new File([GIF], "party.gif", { type: "image/gif" }));

    await expect.element(screen.getByRole("button", { name: "Change…" })).toBeVisible();
    await expect.element(screen.getByRole("slider", { name: "Background dimming" })).toBeVisible();
    expect(root.hasAttribute("data-user-background")).toBe(true);
    expect(root.style.getPropertyValue("--theme-background-image")).toMatch(/^url\("blob:/);

    await screen.getByRole("slider", { name: "Background dimming" }).fill("30");
    expect(state.settings?.backgroundImageDim).toBe(30);

    await screen.getByRole("button", { name: "Remove" }).click();

    await expect.element(screen.getByRole("button", { name: "Choose…" })).toBeVisible();
    await expect.element(screen.getByText("Background dimming")).not.toBeInTheDocument();
    expect(root.hasAttribute("data-user-background")).toBe(false);
    expect(state.settings?.backgroundImageDim).toBe(DEFAULT_CLIENT_SETTINGS.backgroundImageDim);
    expect(state.settings?.backgroundImageFit).toBe(DEFAULT_CLIENT_SETTINGS.backgroundImageFit);
  });

  it("keeps no background when the file is not a supported image", async () => {
    await using _ = await setup();
    await using screen = await render(<BackgroundImageRow />);

    await userEvent.upload(
      fileInput(),
      new File(["<svg/>"], "logo.svg", { type: "image/svg+xml" }),
    );

    await expect.element(screen.getByRole("button", { name: "Choose…" })).toBeVisible();
    expect(document.documentElement.hasAttribute("data-user-background")).toBe(false);
  });
});
