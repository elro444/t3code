import {
  clampPreviewMiniPlayerPosition,
  PREVIEW_MINI_PLAYER_MIN_SIZE,
  resolvePreviewMiniPlayerFrame,
  type PreviewMiniPlayerFrame,
  type PreviewMiniPlayerObstacles,
} from "../preview/previewMiniPlayerLayout";
import type { PreviewMiniPlayerPosition, PreviewMiniPlayerSize } from "~/previewMiniPlayerStore";

export interface ChatCanvasPreview {
  readonly key: string;
  readonly width: number | null;
  readonly position: PreviewMiniPlayerPosition | null;
  readonly source: PreviewMiniPlayerSize;
}

const GAP = 12;
export const DETAILS_CARD_CLEARANCE = 32;

/**
 * The lane's CSS centers a column up to the max chat width between its padding and insets. A full
 * width chat left of center is placed by that center; otherwise the lane is exactly its own width.
 */
function chatLane(
  containerWidth: number,
  padding: number,
  maxChatWidth: number,
  left: number,
  width: number,
) {
  const centeredInsetEnd = containerWidth - left * 2 - width;
  if (width >= maxChatWidth && centeredInsetEnd >= 0) {
    return { left, width, insetStart: 0, insetEnd: centeredInsetEnd };
  }
  return {
    left,
    width,
    insetStart: Math.max(0, left - padding),
    insetEnd: Math.max(0, containerWidth - padding - left - width),
  };
}

export function resolveChatCanvasLayout({
  container,
  preview,
  padding = 48,
  startGutter = 0,
  maxChatWidth = 768,
  maxHtmlPreviewWidth = maxChatWidth,
  minChatWidth = 640,
  composerHeight = 0,
  detailsCard = null,
  findBar = null,
}: {
  container: PreviewMiniPlayerSize;
  preview: ChatCanvasPreview | null;
  padding?: number;
  /** Extra room before the chat lane, kept clear for the timeline minimap's own pane. */
  startGutter?: number;
  maxChatWidth?: number;
  maxHtmlPreviewWidth?: number;
  minChatWidth?: number;
  composerHeight?: number;
  detailsCard?: PreviewMiniPlayerObstacles["detailsCard"];
  findBar?: PreviewMiniPlayerObstacles["detailsCard"];
}) {
  const start = padding + startGutter;
  const centeredWidth = Math.max(
    0,
    Math.min(maxChatWidth, container.width - padding * 2 - startGutter),
  );
  const laneRight = detailsCard
    ? detailsCard.left - DETAILS_CARD_CLEARANCE
    : container.width - padding;
  const normalWidth = Math.max(0, Math.min(centeredWidth, laneRight - start));
  const canvasCenterLeft = (container.width - normalWidth) / 2;
  const normalLeft = Math.max(start, Math.min(canvasCenterLeft, laneRight - normalWidth));
  let chat = chatLane(container.width, padding, maxChatWidth, normalLeft, normalWidth);
  let frame: PreviewMiniPlayerFrame | null = null;
  let overlapsChat = false;
  if (preview && container.width > 0 && container.height > 0) {
    const explicitlySized = preview.width !== null;
    const canReflowChat =
      normalWidth === centeredWidth &&
      container.width > start + minChatWidth + PREVIEW_MINI_PLAYER_MIN_SIZE.width + GAP * 2;
    frame = resolvePreviewMiniPlayerFrame({ ...preview, container });
    // Reserve a chat lane only if the preview still has room to drag.
    const minimumPreviewX =
      explicitlySized ||
      !canReflowChat ||
      container.width <= start + minChatWidth + frame.width + GAP * 2
        ? GAP
        : start + minChatWidth + GAP;
    if (preview.position === null) frame = { ...frame, y: container.height - frame.height - GAP };
    if (explicitlySized && composerHeight > 0) {
      const laneWidth = Math.min(normalWidth, minChatWidth);
      const transitionWidth = Math.max(GAP, normalWidth - laneWidth);
      const lift = Math.min(
        1,
        Math.max(0, (start + normalWidth + GAP - frame.x) / transitionWidth),
      );
      if (lift > 0) {
        frame = resolvePreviewMiniPlayerFrame({
          width: frame.width,
          position: frame,
          source: preview.source,
          container: {
            ...container,
            height: Math.max(GAP * 2 + 1, container.height - composerHeight * lift),
          },
        });
      }
    }
    const findBarObstacles = findBar ? { detailsCard: findBar, composer: null } : undefined;
    const preferredFrame = {
      ...frame,
      ...clampPreviewMiniPlayerPosition(frame, container, frame, findBarObstacles, minimumPreviewX),
    };
    const dragObstacle =
      detailsCard && findBar
        ? {
            left: Math.min(detailsCard.left, findBar.left),
            right: Math.max(detailsCard.right, findBar.right),
            bottom: Math.max(detailsCard.bottom, findBar.bottom),
          }
        : (detailsCard ?? findBar);
    const cardObstacle = preview.position === null ? dragObstacle : findBar;
    frame = {
      ...frame,
      ...clampPreviewMiniPlayerPosition(
        frame,
        container,
        frame,
        { detailsCard: cardObstacle, composer: null },
        minimumPreviewX,
      ),
    };
    const chatBeside = (player: PreviewMiniPlayerFrame) => {
      const normalRight = normalLeft + normalWidth;
      if (player.x >= normalRight + GAP) return chat;
      if (!canReflowChat) return null;
      const width = Math.min(maxChatWidth, player.x - GAP - start);
      if (width < minChatWidth) return null;
      const left = Math.min(normalLeft, player.x - GAP - width);
      return chatLane(container.width, padding, maxChatWidth, left, width);
    };
    let nextChat = chatBeside(frame);
    if (!nextChat && detailsCard) {
      nextChat = chatBeside(preferredFrame);
      if (nextChat) frame = preferredFrame;
    }
    if (nextChat) chat = nextChat;
    else overlapsChat = true;
    if (overlapsChat && explicitlySized && canReflowChat) {
      const width = Math.min(normalWidth, minChatWidth);
      chat = chatLane(container.width, padding, maxChatWidth, start, width);
    } else if (overlapsChat) {
      const obstacles = {
        detailsCard: cardObstacle,
        composer: { left: chat.left, right: chat.left + chat.width, height: composerHeight },
      };
      frame = resolvePreviewMiniPlayerFrame({ ...preview, container, obstacles });
      frame = {
        ...frame,
        ...clampPreviewMiniPlayerPosition(
          preview.position ?? { x: frame.x, y: container.height - frame.height - GAP },
          container,
          frame,
          obstacles,
          minimumPreviewX,
        ),
      };
      if (
        frame.x < obstacles.composer.right &&
        frame.x + frame.width > obstacles.composer.left &&
        frame.y + frame.height > container.height - composerHeight
      ) {
        frame = {
          ...frame,
          ...clampPreviewMiniPlayerPosition(
            frame,
            container,
            frame,
            { composer: obstacles.composer, detailsCard: findBar },
            minimumPreviewX,
          ),
        };
      }
    }
  }
  const overlapsDetailsCard = Boolean(
    frame &&
    detailsCard &&
    frame.x < detailsCard.right &&
    frame.x + frame.width > detailsCard.left &&
    frame.y < detailsCard.bottom,
  );
  // A wider HTML preview stays centered on the chat column while that fits, and
  // clear of the details card and a mini player the chat column sits beside.
  const laneEnd = frame ? Math.min(laneRight, frame.x - GAP) : laneRight;
  const htmlPreviewWidth = overlapsChat ? 0 : Math.min(maxHtmlPreviewWidth, laneEnd - start);
  const htmlPreview =
    htmlPreviewWidth > chat.width
      ? {
          left: Math.max(
            start,
            Math.min(chat.left + (chat.width - htmlPreviewWidth) / 2, laneEnd - htmlPreviewWidth),
          ),
          width: htmlPreviewWidth,
        }
      : { left: chat.left, width: chat.width };
  return { chat, htmlPreview, frame, overlapsChat, overlapsDetailsCard };
}
