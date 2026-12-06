import { describe, expect, it } from "vite-plus/test";
import { resolveChatCanvasLayout, type ChatCanvasPreview } from "./chatCanvasLayout";

const preview: ChatCanvasPreview = {
  key: "browser:one",
  width: null,
  position: null,
  source: { width: 1600, height: 1000 },
};
const resolve = (width: number, player: ChatCanvasPreview | null = preview, height = 900) =>
  resolveChatCanvasLayout({ container: { width, height }, preview: player, composerHeight: 180 });
const expectClear = (result: ReturnType<typeof resolve>) => {
  const frame = result.frame!;
  const chat = result.chat;
  expect(frame.x + frame.width <= chat.left - 12 || frame.x >= chat.left + chat.width + 12).toBe(
    true,
  );
};

/** Where the lane's CSS draws the chat: a column up to the max width, centered between the insets. */
const renderedLane = (
  containerWidth: number,
  chat: { insetStart: number; insetEnd: number },
  padding = 48,
  maxChatWidth = 768,
) => {
  const start = padding + chat.insetStart;
  const end = containerWidth - padding - chat.insetEnd;
  const width = Math.min(end - start, maxChatWidth);
  return { left: (start + end - width) / 2, width };
};

describe("chat canvas layout", () => {
  it("keeps the chat lane clear of a start gutter only when the canvas is too narrow to center it", () => {
    const wide = resolveChatCanvasLayout({
      container: { width: 1600, height: 900 },
      preview: null,
      startGutter: 48,
    });
    expect(wide.chat).toEqual(
      resolveChatCanvasLayout({ container: { width: 1600, height: 900 }, preview: null }).chat,
    );

    const narrow = resolveChatCanvasLayout({
      container: { width: 800, height: 900 },
      preview: null,
      startGutter: 48,
    });
    expect(narrow.chat.left).toBe(96);
    expect(narrow.chat.width).toBe(800 - 96 - 48);
    expect(renderedLane(800, narrow.chat)).toEqual({ left: 96, width: 656 });

    // Full width, but pushed right of center by the gutter.
    for (const width of [912, 930, 950, 960]) {
      const chat = resolveChatCanvasLayout({
        container: { width, height: 900 },
        preview: null,
        startGutter: 48,
      }).chat;
      expect(chat.left, String(width)).toBeGreaterThanOrEqual(96);
      expect(renderedLane(width, chat), String(width)).toEqual({
        left: chat.left,
        width: chat.width,
      });
    }

    const beside = resolveChatCanvasLayout({
      container: { width: 1400, height: 900 },
      preview: { ...preview, position: { x: 900, y: 500 } },
      composerHeight: 180,
      startGutter: 48,
    });
    expect(beside.chat.left).toBeGreaterThanOrEqual(96);
    expect(beside.chat.left + beside.chat.width + 12).toBeLessThanOrEqual(beside.frame!.x);
    expect(renderedLane(1400, beside.chat)).toEqual({
      left: beside.chat.left,
      width: beside.chat.width,
    });
  });

  it.each([{ canvasWidth: 744, previewWidth: 240 }])(
    "keeps chat fixed with a $previewWidth preview in a compact $canvasWidth pixel canvas",
    ({ canvasWidth, previewWidth }) => {
      const original = resolve(canvasWidth, null).chat;
      for (const x of [12, canvasWidth / 2, canvasWidth - 252]) {
        const result = resolve(canvasWidth, {
          ...preview,
          width: previewWidth,
          position: { x, y: 200 },
          source: { width: 390, height: 844 },
        });
        expect(result.chat).toEqual(original);
        expect(result.overlapsChat).toBe(true);
      }
    },
  );

  it("reflows chat once the canvas has room for the minimum side-by-side layout", () => {
    const result = resolve(953, {
      ...preview,
      width: 240,
      position: { x: 701, y: 200 },
    });
    expect(result.chat).toMatchObject({ left: 48, width: 641 });
    expectClear(result);
  });
  it.each([900])("allows dragging across a %spx chat canvas", (width) => {
    const start = resolve(width, { ...preview, position: { x: width - 332, y: 200 } }).frame!;
    const moved = resolve(width, {
      ...preview,
      position: { x: start.x - 300, y: start.y },
    });
    expect(moved.frame).toEqual({ ...start, x: start.x - 300 });
    const returned = resolve(width, {
      ...preview,
      position: { x: start.x, y: start.y },
    });
    expect(returned.frame).toEqual(start);
  });
  it("stops leftward dragging before the player can push chat to the right", () => {
    const centered = resolve(1344, null).chat;
    for (const x of [1100, 800, 700, 600, 400, 12, -100]) {
      const result = resolve(1344, { ...preview, position: { x, y: 500 } });
      expect(result.frame!.x).toBeGreaterThanOrEqual(700);
      expect(result.chat.left).toBeLessThanOrEqual(centered.left);
      expect(result.chat.insetStart).toBe(0);
      expect(result.chat.width).toBeGreaterThanOrEqual(640);
      expectClear(result);
    }
    expect(resolve(1344, { ...preview, position: { x: 12, y: 500 } }).frame!.x).toBe(700);
  });
  it("keeps a dragged player above the composer when no readable lane fits beside it", () => {
    const result = resolve(1000, { ...preview, position: { x: 12, y: 700 } });
    expect(result.chat).toEqual(resolve(1000, null).chat);
    expect(result.frame!.x).toBe(12);
    expect(result.frame!.y + result.frame!.height).toBeLessThanOrEqual(708);
  });
});

describe("html preview lane", () => {
  const wide = (
    width: number,
    options: Partial<Parameters<typeof resolveChatCanvasLayout>[0]> = {},
    maxHtmlPreviewWidth = 1152,
  ) =>
    resolveChatCanvasLayout({
      container: { width, height: 900 },
      preview: null,
      maxChatWidth: 736,
      maxHtmlPreviewWidth,
      composerHeight: 180,
      ...options,
    });
  it("widens around a chat column that stays where it was", () => {
    const result = wide(1600);
    expect(result.chat).toEqual(wide(1600, {}, 736).chat);
    expect(result.htmlPreview).toEqual({ left: 224, width: 1152 });
    expect(wide(1200).htmlPreview).toEqual({ left: 48, width: 1104 });
    expect(wide(1600, {}, 1600).htmlPreview).toEqual({ left: 48, width: 1504 });
  });
});

describe("workspace card beside chat", () => {
  const withCard = (width: number, player: ChatCanvasPreview | null = null, maxChatWidth = 736) =>
    resolveChatCanvasLayout({
      container: { width, height: 900 },
      maxChatWidth,
      composerHeight: 180,
      detailsCard: { left: width - 292, right: width - 12, bottom: 400 },
      preview: player,
    });
  it("keeps chat centered while the card fits beside it", () => {
    expect(withCard(1500).chat).toEqual({ left: 382, width: 736, insetStart: 0, insetEnd: 0 });
  });
  it("narrows chat only after it reaches the left padding", () => {
    expect(withCard(1108).chat).toMatchObject({ left: 48, width: 736 });
    expect(withCard(1028).chat).toEqual({ left: 48, width: 656, insetStart: 0, insetEnd: 276 });
    expect(withCard(1012).chat).toMatchObject({ left: 48, width: 640 });
  });
});
