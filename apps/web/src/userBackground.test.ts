import { describe, expect, it } from "vite-plus/test";

import {
  isAnimatedImage,
  MAX_USER_BACKGROUND_BYTES,
  validateUserBackground,
} from "./userBackground";

describe("validateUserBackground", () => {
  it("accepts an animated GIF", () => {
    expect(validateUserBackground(new Blob(["GIF89a"], { type: "image/gif" }))).toBeNull();
  });

  it("refuses files that are not GIF, PNG, JPEG, or WebP images", () => {
    expect(validateUserBackground(new Blob(["<svg/>"], { type: "image/svg+xml" }))).toBe(
      "unsupported-type",
    );
    expect(validateUserBackground(new Blob(["mp4"], { type: "video/mp4" }))).toBe(
      "unsupported-type",
    );
  });

  it("refuses images over the size limit", () => {
    const large = { type: "image/gif", size: MAX_USER_BACKGROUND_BYTES + 1 } as Blob;
    expect(validateUserBackground(large)).toBe("too-large");
  });
});

// Minimal headers: only the bytes isAnimatedImage reads, with zeroed lengths and CRCs.
const bytes = (text: string) => Uint8Array.from(text, (char) => char.charCodeAt(0));
const png = (...chunks: string[]) =>
  new Blob(
    [
      Uint8Array.of(0x89),
      bytes(`PNG\r\n\x1a\n${chunks.map((type) => `\0\0\0\0${type}`).join("")}`),
    ],
    { type: "image/png" },
  );
const webp = (chunk: string, flags = 0) =>
  new Blob([bytes(`RIFF\0\0\0\0WEBP${chunk}\0\0\0\0`), Uint8Array.of(flags, 0, 0, 0)], {
    type: "image/webp",
  });

describe("isAnimatedImage", () => {
  it("treats every GIF as animated", async () => {
    expect(await isAnimatedImage(new Blob(["GIF89a"], { type: "image/gif" }))).toBe(true);
  });

  it("finds an APNG by its animation control chunk before the image data", async () => {
    expect(await isAnimatedImage(png("IHDR", "acTL", "IDAT"))).toBe(true);
    expect(await isAnimatedImage(png("IHDR", "IDAT", "acTL"))).toBe(false);
    expect(await isAnimatedImage(png("IHDR", "IDAT"))).toBe(false);
  });

  it("reads the animation flag of an extended WebP", async () => {
    expect(await isAnimatedImage(webp("VP8X", 0x02))).toBe(true);
    expect(await isAnimatedImage(webp("VP8X", 0x10))).toBe(false);
    expect(await isAnimatedImage(webp("VP8 "))).toBe(false);
  });

  it("treats a JPEG as still", async () => {
    expect(
      await isAnimatedImage(new Blob([Uint8Array.of(0xff, 0xd8, 0xff)], { type: "image/jpeg" })),
    ).toBe(false);
  });
});
