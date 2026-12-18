import type { CSSProperties } from "react";
import { useRef } from "react";
import { msg, useGT, useMessages, type Msg } from "gt-react";
import {
  DEFAULT_CLIENT_SETTINGS,
  MAX_BACKGROUND_IMAGE_DIM,
  MIN_BACKGROUND_IMAGE_DIM,
  type BackgroundImageFit,
} from "@t3tools/contracts/settings";

import { updateClientSettings, useClientSettings } from "../../hooks/useSettings";
import {
  clearUserBackground,
  saveUserBackground,
  USER_BACKGROUND_TYPES,
  useUserBackground,
} from "../../userBackground";
import { Button } from "../ui/button";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";
import { toastManager } from "../ui/toast";
import { SettingResetButton, SettingsRow } from "./settingsLayout";
import { useSearchableSetting } from "./settingsSearch";

const FIT_LABELS: Record<BackgroundImageFit, string | Msg> = {
  cover: msg({ context: "background image fit" })`Fill`,
  contain: msg({ context: "background image fit" })`Fit`,
  tile: msg({ context: "background image fit" })`Tile`,
};

export function BackgroundImageRow() {
  const gt = useGT();
  const m = useMessages();
  const searchableSetting = useSearchableSetting();
  const background = useUserBackground();
  const dim = useClientSettings((settings) => settings.backgroundImageDim);
  const fit = useClientSettings((settings) => settings.backgroundImageFit);
  const input = useRef<HTMLInputElement>(null);
  const dimRatio =
    (dim - MIN_BACKGROUND_IMAGE_DIM) / (MAX_BACKGROUND_IMAGE_DIM - MIN_BACKGROUND_IMAGE_DIM);
  const dimSliderStyle = {
    "--settings-slider-progress": `${dimRatio * 100}%`,
    "--settings-slider-fill-offset": `${0.5 - dimRatio}rem`,
  } as CSSProperties;

  const choose = async (file: File | undefined) => {
    if (!file) return;
    try {
      const rejection = await saveUserBackground(file);
      if (rejection === "unsupported-type") {
        toastManager.add({
          type: "error",
          title: gt`Choose a GIF, PNG, JPEG, or WebP image.`,
        });
      } else if (rejection === "too-large") {
        toastManager.add({ type: "error", title: gt`Choose an image of up to 16 MB.` });
      }
    } catch {
      toastManager.add({ type: "error", title: gt`The background could not be saved.` });
    }
  };

  // Removing the background unsets all of its settings; Change keeps them for the new image.
  const remove = async () => {
    try {
      await clearUserBackground();
    } catch {
      toastManager.add({ type: "error", title: gt`The background could not be removed.` });
      return;
    }
    void updateClientSettings({
      backgroundImageDim: DEFAULT_CLIENT_SETTINGS.backgroundImageDim,
      backgroundImageFit: DEFAULT_CLIENT_SETTINGS.backgroundImageFit,
    });
  };

  return (
    <>
      <SettingsRow
        {...searchableSetting("background-image")}
        devicePreference
        description={gt`Show a GIF or image behind the conversation on this device. It replaces a theme's own background image.`}
        control={
          <div className="flex items-center gap-2">
            {background ? (
              <img
                alt=""
                className="size-8 shrink-0 rounded-md border object-cover"
                src={background.url}
              />
            ) : null}
            <input
              ref={input}
              accept={USER_BACKGROUND_TYPES.join(",")}
              className="hidden"
              onChange={(event) => {
                const file = event.currentTarget.files?.[0];
                event.currentTarget.value = "";
                void choose(file);
              }}
              type="file"
            />
            <Button variant="outline" size="sm" onClick={() => input.current?.click()}>
              {background ? gt`Change…` : gt({ context: "pick a file" })`Choose…`}
            </Button>
            {background ? (
              <Button variant="outline" size="sm" onClick={() => void remove()}>
                {gt({ context: "remove background image" })`Remove`}
              </Button>
            ) : null}
          </div>
        }
      />
      {background ? (
        <>
          <SettingsRow
            title={gt`Background dimming`}
            devicePreference
            description={gt`Higher values fade the background so messages stay readable.`}
            resetAction={
              dim !== DEFAULT_CLIENT_SETTINGS.backgroundImageDim ? (
                <SettingResetButton
                  ariaLabel={gt`Reset background dimming to default`}
                  onClick={() =>
                    updateClientSettings({
                      backgroundImageDim: DEFAULT_CLIENT_SETTINGS.backgroundImageDim,
                    })
                  }
                />
              ) : null
            }
            control={
              <div className="flex w-full items-center gap-3 sm:w-52">
                <output
                  className="min-w-12 rounded-md bg-muted px-2 py-1 text-center font-mono text-xs font-medium tabular-nums text-foreground"
                  htmlFor="background-image-dim"
                >
                  {dim}%
                </output>
                <input
                  aria-label={gt`Background dimming`}
                  className="settings-slider min-w-0 flex-1"
                  id="background-image-dim"
                  max={MAX_BACKGROUND_IMAGE_DIM}
                  min={MIN_BACKGROUND_IMAGE_DIM}
                  onChange={(event) => {
                    const backgroundImageDim = Number(event.currentTarget.value);
                    if (
                      Number.isInteger(backgroundImageDim) &&
                      backgroundImageDim >= MIN_BACKGROUND_IMAGE_DIM &&
                      backgroundImageDim <= MAX_BACKGROUND_IMAGE_DIM
                    ) {
                      void updateClientSettings({ backgroundImageDim });
                    }
                  }}
                  step={5}
                  style={dimSliderStyle}
                  type="range"
                  value={dim}
                />
              </div>
            }
          />
          <SettingsRow
            title={gt`Background size`}
            devicePreference
            description={gt`Fill the conversation, fit the whole image, or repeat it.`}
            resetAction={
              fit !== DEFAULT_CLIENT_SETTINGS.backgroundImageFit ? (
                <SettingResetButton
                  ariaLabel={gt`Reset background size to default`}
                  onClick={() =>
                    updateClientSettings({
                      backgroundImageFit: DEFAULT_CLIENT_SETTINGS.backgroundImageFit,
                    })
                  }
                />
              ) : null
            }
            control={
              <div className="w-full sm:w-40">
                <Select
                  value={fit}
                  onValueChange={(value) => {
                    if (value === "cover" || value === "contain" || value === "tile")
                      void updateClientSettings({ backgroundImageFit: value });
                  }}
                >
                  <SelectTrigger
                    size="sm"
                    className="w-full min-w-0"
                    aria-label={gt`Background size`}
                  >
                    <SelectValue>{m(FIT_LABELS[fit])}</SelectValue>
                  </SelectTrigger>
                  <SelectPopup align="end" alignItemWithTrigger={false}>
                    <SelectItem value="cover">{gt`Fill (default)`}</SelectItem>
                    <SelectItem value="contain">{m(FIT_LABELS.contain)}</SelectItem>
                    <SelectItem value="tile">{m(FIT_LABELS.tile)}</SelectItem>
                  </SelectPopup>
                </Select>
              </div>
            }
          />
        </>
      ) : null}
    </>
  );
}
