import { useSyncExternalStore } from "react";

import { setUserBackgroundUrl } from "./themeBackground";

// A GIF is often several MB, which settings and localStorage cannot hold, so it stays in IndexedDB.
const DATABASE_NAME = "t3code:user-background";
const STORE_NAME = "images";
const RECORD_KEY = "current";
const CHANNEL_NAME = "t3code:user-background";

export const USER_BACKGROUND_TYPES = ["image/gif", "image/png", "image/jpeg", "image/webp"];
export const MAX_USER_BACKGROUND_BYTES = 16 * 1024 * 1024;

export interface UserBackground {
  /** Blob URL of what is on screen: the image's still first frame unless it may animate now. */
  readonly url: string;
}

export type UserBackgroundRejection = "unsupported-type" | "too-large";

let database: Promise<IDBDatabase> | undefined;

function openDatabase() {
  return (database ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(DATABASE_NAME, 1);
    request.addEventListener("upgradeneeded", () => {
      request.result.createObjectStore(STORE_NAME);
    });
    request.addEventListener("success", () => resolve(request.result));
    request.addEventListener("error", () => {
      database = undefined;
      reject(request.error);
    });
  }));
}

async function withStore<A>(
  mode: IDBTransactionMode,
  use: (store: IDBObjectStore) => IDBRequest<A>,
): Promise<A> {
  const transaction = (await openDatabase()).transaction(STORE_NAME, mode);
  const request = use(transaction.objectStore(STORE_NAME));
  await new Promise<void>((resolve, reject) => {
    transaction.addEventListener("complete", () => resolve());
    transaction.addEventListener("abort", () => reject(transaction.error));
    transaction.addEventListener("error", () => reject(transaction.error));
  });
  return request.result;
}

let snapshot: UserBackground | null = null;
/** The saved image and, if animated, its first frame, so visibility changes only swap URLs. */
let loaded: { readonly url: string; readonly stillUrl: string | null } | null = null;
const listeners = new Set<() => void>();
let channel: BroadcastChannel | null = null;
let loadGeneration = 0;

function prefersReducedMotion(): boolean {
  return window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
}

// An animated image behind the whole conversation repaints that area every frame, so it only plays
// while it is on screen. An unfocused window still counts: it is often in view on another monitor.
function mayAnimate(): boolean {
  return document.visibilityState === "visible" && !prefersReducedMotion();
}

function refresh(): void {
  const url =
    loaded === null
      ? null
      : loaded.stillUrl !== null && !mayAnimate()
        ? loaded.stillUrl
        : loaded.url;
  if ((snapshot?.url ?? null) === url) return;
  snapshot = url === null ? null : { url };
  setUserBackgroundUrl(url);
  for (const listener of listeners) listener();
}

function replaceLoaded(next: typeof loaded): void {
  const previous = loaded;
  loaded = next;
  refresh();
  if (previous !== null) {
    URL.revokeObjectURL(previous.url);
    if (previous.stillUrl !== null) URL.revokeObjectURL(previous.stillUrl);
  }
}

/** Reads the header: GIFs, PNGs with an `acTL` chunk before `IDAT`, and WebPs flagged animated. */
export async function isAnimatedImage(image: Blob): Promise<boolean> {
  if (image.type === "image/gif") return true;
  if (image.type !== "image/png" && image.type !== "image/webp") return false;
  const header = new Uint8Array(await image.slice(0, 64 * 1024).arrayBuffer());
  const text = new TextDecoder("latin1").decode(header);
  if (image.type === "image/webp") {
    return text.slice(12, 16) === "VP8X" && ((header[20] ?? 0) & 0x02) !== 0;
  }
  const animationControl = text.indexOf("acTL");
  const imageData = text.indexOf("IDAT");
  return animationControl !== -1 && (imageData === -1 || animationControl < imageData);
}

async function stillFrame(blob: Blob): Promise<Blob> {
  const bitmap = await createImageBitmap(blob);
  try {
    const canvas = document.createElement("canvas");
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    canvas.getContext("2d")?.drawImage(bitmap, 0, 0);
    return await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob((png) => (png ? resolve(png) : reject(new Error("No frame."))), "image/png"),
    );
  } finally {
    bitmap.close();
  }
}

async function reload(): Promise<void> {
  const generation = ++loadGeneration;
  let stored: Blob | undefined;
  try {
    stored = await withStore<Blob | undefined>("readonly", (store) => store.get(RECORD_KEY));
  } catch {
    stored = undefined;
  }
  const image = stored instanceof Blob ? stored : undefined;
  const still =
    image && (await isAnimatedImage(image).catch(() => false))
      ? await stillFrame(image).catch(() => undefined)
      : undefined;
  if (generation !== loadGeneration) return;
  replaceLoaded(
    image
      ? {
          url: URL.createObjectURL(image),
          stillUrl: still ? URL.createObjectURL(still) : null,
        }
      : null,
  );
}

function changed(): void {
  // oxlint-disable-next-line unicorn/require-post-message-target-origin -- BroadcastChannel takes no origin.
  channel?.postMessage("changed");
  void reload();
}

export function validateUserBackground(file: Blob): UserBackgroundRejection | null {
  if (!USER_BACKGROUND_TYPES.includes(file.type)) return "unsupported-type";
  if (file.size > MAX_USER_BACKGROUND_BYTES) return "too-large";
  return null;
}

export async function saveUserBackground(file: File): Promise<UserBackgroundRejection | null> {
  const rejection = validateUserBackground(file);
  if (rejection !== null) return rejection;
  await withStore("readwrite", (store) => store.put(file, RECORD_KEY));
  changed();
  return null;
}

export async function clearUserBackground(): Promise<void> {
  await withStore("readwrite", (store) => store.delete(RECORD_KEY));
  changed();
}

/**
 * Shows the saved background and follows changes from settings and other tabs. An animated image
 * pauses on its first frame while the window is hidden, or when reduced motion is on.
 */
export function startUserBackground(): () => void {
  if (typeof indexedDB === "undefined") return () => {};
  channel = typeof BroadcastChannel === "undefined" ? null : new BroadcastChannel(CHANNEL_NAME);
  const onRemoteChange = () => void reload();
  channel?.addEventListener("message", onRemoteChange);
  const motion = window.matchMedia?.("(prefers-reduced-motion: reduce)");
  motion?.addEventListener("change", refresh);
  document.addEventListener("visibilitychange", refresh);
  void reload();
  return () => {
    channel?.close();
    channel = null;
    motion?.removeEventListener("change", refresh);
    document.removeEventListener("visibilitychange", refresh);
    loadGeneration++;
    replaceLoaded(null);
  };
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useUserBackground(): UserBackground | null {
  return useSyncExternalStore(subscribe, () => snapshot);
}
