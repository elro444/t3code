import { describe, expect, it } from "vite-plus/test";

import { MAX_USER_BACKGROUND_BYTES, validateUserBackground } from "./userBackground";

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
