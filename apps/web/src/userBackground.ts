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
  /** Blob URL of what is on screen: a still first frame of a GIF under reduced motion. */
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
const listeners = new Set<() => void>();
let channel: BroadcastChannel | null = null;
let loadGeneration = 0;

function publish(next: UserBackground | null): void {
  const previous = snapshot;
  snapshot = next;
  setUserBackgroundUrl(next?.url ?? null);
  if (previous !== null) URL.revokeObjectURL(previous.url);
  for (const listener of listeners) listener();
}

function prefersReducedMotion(): boolean {
  return window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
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
  let shown = stored instanceof Blob ? stored : undefined;
  if (shown && shown.type === "image/gif" && prefersReducedMotion()) {
    shown = await stillFrame(shown).catch(() => shown);
  }
  if (generation !== loadGeneration) return;
  publish(shown ? { url: URL.createObjectURL(shown) } : null);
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

/** Shows the saved background and follows changes from settings, other tabs, and reduced motion. */
export function startUserBackground(): () => void {
  if (typeof indexedDB === "undefined") return () => {};
  channel = typeof BroadcastChannel === "undefined" ? null : new BroadcastChannel(CHANNEL_NAME);
  const onRemoteChange = () => void reload();
  channel?.addEventListener("message", onRemoteChange);
  const motion = window.matchMedia?.("(prefers-reduced-motion: reduce)");
  motion?.addEventListener("change", onRemoteChange);
  void reload();
  return () => {
    channel?.close();
    channel = null;
    motion?.removeEventListener("change", onRemoteChange);
    loadGeneration++;
    publish(null);
  };
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useUserBackground(): UserBackground | null {
  return useSyncExternalStore(subscribe, () => snapshot);
}
