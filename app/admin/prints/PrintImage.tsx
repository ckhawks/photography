"use client";

import React, { memo, useEffect, useRef, useState } from "react";
import { imageUrl, thumbnailUrl } from "../../../constants/images";
import type { PrintPhoto } from "./board";
import styles from "./prints.module.scss";

/** Which copy of a photo is worth showing at the size it is on screen. */
export type Detail = "small" | "web" | "original";

/** Long edges, in pixels. The web copy is THUMBNAIL_LONG_EDGE in util/images. */
const SMALL_LONG_EDGE = 384;
const WEB_LONG_EDGE = 1600;

/** pixels is the photo's long edge on screen, in device pixels. */
export function detailFor(photo: PrintPhoto, pixels: number): Detail {
  if (pixels <= SMALL_LONG_EDGE) return "small";
  const original = Math.max(photo.width || 0, photo.height || 0);
  return pixels > WEB_LONG_EDGE && original > WEB_LONG_EDGE ? "original" : "web";
}

// --- small copies ---

// The site stores nothing smaller than the web copy, so the board shrinks those
// itself and keeps the result: a few hundred full web copies decoded at once is
// gigabytes. A few at a time, because each one is large until it is shrunk.
const MAX_SHRINKING = 6;
const smallCopies = new Map<number, Promise<ImageBitmap>>();
const waiting: (() => void)[] = [];
let shrinking = 0;

async function shrink(photo: PrintPhoto) {
  if (shrinking >= MAX_SHRINKING) await new Promise<void>((resolve) => waiting.push(resolve));
  shrinking += 1;
  try {
    const image = new Image();
    image.src = thumbnailUrl(photo);
    await image.decode();
    const scale = SMALL_LONG_EDGE / Math.max(image.naturalWidth, image.naturalHeight);
    return await createImageBitmap(image, {
      resizeWidth: Math.round(image.naturalWidth * scale),
      resizeHeight: Math.round(image.naturalHeight * scale),
      resizeQuality: "medium",
    });
  } finally {
    shrinking -= 1;
    waiting.shift()?.();
  }
}

function smallCopy(photo: PrintPhoto) {
  let copy = smallCopies.get(photo.id);
  if (!copy) {
    copy = shrink(photo);
    // a failed download gets another go the next time the photo is on screen
    copy.catch(() => smallCopies.delete(photo.id));
    smallCopies.set(photo.id, copy);
  }
  return copy;
}

// --- component ---

/** Copies stack up, so the one below shows until the sharper one has loaded. */
function PrintImage({ photo, detail }: { photo: PrintPhoto; detail: Detail }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [originalReady, setOriginalReady] = useState(false);

  useEffect(() => {
    let current = true;
    smallCopy(photo)
      .then((bitmap) => {
        if (!current || !canvas.current) return;
        canvas.current.width = bitmap.width;
        canvas.current.height = bitmap.height;
        canvas.current.getContext("2d")?.drawImage(bitmap, 0, 0);
      })
      .catch(() => {});
    return () => {
      current = false;
    };
  }, [photo]);

  useEffect(() => {
    if (detail !== "original") setOriginalReady(false);
  }, [detail]);

  return (
    <div className={styles.picture}>
      <canvas ref={canvas} />
      {detail !== "small" && (
        <img src={thumbnailUrl(photo)} alt="" draggable={false} decoding="async" />
      )}
      {detail === "original" && (
        <img
          src={imageUrl(photo.s3Key)}
          alt=""
          draggable={false}
          decoding="async"
          data-original=""
          style={{ opacity: originalReady ? 1 : 0 }}
          onLoad={(event) => {
            // decoded first, or the swap stalls the board for a moment
            event.currentTarget.decode().then(
              () => setOriginalReady(true),
              () => {}
            );
          }}
        />
      )}
    </div>
  );
}

export default memo(PrintImage);
