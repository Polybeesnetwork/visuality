import { useEffect, useState } from 'react';
import { getBlob } from './storage';

/** Runs at most `limit` tasks at once. Later tasks wait in arrival order. Used to bound concurrent image decodes. */
export function createLimiter(limit: number): <T>(task: () => Promise<T>) => Promise<T> {
  let active = 0;
  const waiting: Array<() => void> = [];
  const pump = () => {
    if (active >= limit) return;
    const start = waiting.shift();
    if (!start) return;
    active += 1;
    start();
  };
  return <T,>(task: () => Promise<T>): Promise<T> =>
    new Promise<T>((resolve, reject) => {
      waiting.push(() => {
        task()
          .then(resolve, reject)
          .finally(() => {
            active -= 1;
            pump();
          });
      });
      pump();
    });
}

/** Least-recently-used map with a fixed capacity. */
export class Lru<V> {
  private readonly entries = new Map<string, V>();
  constructor(private readonly capacity: number) {}

  get(key: string): V | undefined {
    const value = this.entries.get(key);
    if (value !== undefined) {
      this.entries.delete(key);
      this.entries.set(key, value);
    }
    return value;
  }

  set(key: string, value: V): void {
    this.entries.delete(key);
    this.entries.set(key, value);
    while (this.entries.size > this.capacity) {
      const oldest = this.entries.keys().next().value;
      if (oldest === undefined) break;
      this.entries.delete(oldest);
    }
  }

  get size(): number {
    return this.entries.size;
  }
}

const THUMBNAIL_CACHE = 150;
const thumbnails = new Lru<HTMLImageElement>(THUMBNAIL_CACHE);
const decodeSlot = createLimiter(2);
/** Originals currently decoded and on screen. Exposed as data-originals-loaded on the body, for tests and debugging. */
const liveOriginals = new Set<HTMLImageElement>();

function publishOriginalCount(): void {
  if (typeof document !== 'undefined') document.body.dataset.originalsLoaded = String(liveOriginals.size);
}
publishOriginalCount();

/** Thumbnail for an image item. Bounded cache; the blob is read once per cache entry. */
export function useThumbnail(key: string | undefined): HTMLImageElement | undefined {
  const [image, setImage] = useState<HTMLImageElement | undefined>(() => (key ? thumbnails.get(key) : undefined));
  useEffect(() => {
    if (!key) return undefined;
    const cached = thumbnails.get(key);
    if (cached) {
      setImage(cached);
      return undefined;
    }
    let cancelled = false;
    void getBlob(key).then((blob) => {
      if (!blob || cancelled) return;
      const url = URL.createObjectURL(blob);
      const element = new window.Image();
      element.onload = () => {
        URL.revokeObjectURL(url);
        if (cancelled) return;
        thumbnails.set(key, element);
        setImage(element);
      };
      element.onerror = () => URL.revokeObjectURL(url);
      element.src = url;
    });
    return () => {
      cancelled = true;
    };
  }, [key]);
  return image;
}

/**
 * Full-resolution original, loaded only while `wanted` is true (visible and zoomed in enough to need it).
 * Decoding is limited to two at a time. Releasing it when `wanted` turns false frees the decoded pixels.
 */
export function useOriginal(key: string | undefined, wanted: boolean): HTMLImageElement | undefined {
  const [image, setImage] = useState<HTMLImageElement>();
  useEffect(() => {
    if (!key || !wanted) return undefined;
    let cancelled = false;
    let url: string | undefined;
    let element: HTMLImageElement | undefined;
    void decodeSlot(async () => {
      const blob = await getBlob(key);
      if (!blob || cancelled) return;
      url = URL.createObjectURL(blob);
      element = new window.Image();
      element.src = url;
      await element.decode();
      if (cancelled) return;
      liveOriginals.add(element);
      publishOriginalCount();
      setImage(element);
    }).catch(() => undefined);
    return () => {
      cancelled = true;
      if (element) {
        liveOriginals.delete(element);
        publishOriginalCount();
      }
      if (url) URL.revokeObjectURL(url);
      setImage(undefined);
    };
  }, [key, wanted]);
  return image;
}
