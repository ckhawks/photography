"use client";

import React, { memo } from "react";
import { Check } from "react-feather";
import type { PrintSettings } from "../../../util/db/prints";
import { FRAME_INCHES, formatSize, framedSize, mount, type PrintPhoto } from "./board";
import PrintImage, { type Detail } from "./PrintImage";
import styles from "./prints.module.scss";

/** Board pixels per inch at zoom 1. */
export const SCALE = 10;

/** Matches .handle. */
const BRACKET_SIZE = 17;

const CORNERS = [
  "nw",
  "ne",
  "sw",
  "se",
];

type Props = {
  photo: PrintPhoto;
  settings: PrintSettings;
  /** centre, in inches */
  x: number;
  y: number;
  rank: number;
  detail: Detail;
  selected: boolean;
  dragging: boolean;
  onGrab: (event: React.PointerEvent, id: number, mode: "move" | "resize") => void;
  onSelect: (id: number) => void;
};

/** One framed print and its pill. Memoised: a drag re-renders one of these, not sixty. */
function Print({ photo, settings, x, y, rank, detail, selected, dragging, onGrab, onSelect }: Props) {
  const size = framedSize(photo, settings);
  const width = size.width * SCALE;
  const height = size.height * SCALE;
  const { opening, window } = mount(photo, settings);
  const label = formatSize(opening);
  const hasWhite = opening.width - window.width > 0.01 || opening.height - window.height > 0.01;
  const details = [
    photo.filmStock || photo.camera,
    photo.takenAt && new Date(photo.takenAt).getFullYear(),
  ].filter(Boolean);

  return (
    <div
      className={[
        styles.print,
        selected ? styles.selected : "",
        dragging ? styles.dragging : "",
      ].join(" ")}
      data-printed={settings.owned || undefined}
      style={{
        width,
        height,
        transform: `translate(${x * SCALE - width / 2}px, ${y * SCALE - height / 2}px)`,
        // so the brackets never meet in the middle of a print that is tiny on screen
        "--bracket-max": (Math.min(width, height) * 0.38) / BRACKET_SIZE,
      } as React.CSSProperties}
    >
      <div
        className={styles.frame}
        role="button"
        tabIndex={0}
        aria-pressed={selected}
        aria-label={`${photo.originalFilename || `Photo ${photo.id}`}, number ${rank}, ${label} inches${
          settings.owned ? ", printed" : ""
        }`}
        style={{ borderWidth: FRAME_INCHES * SCALE }}
        onPointerDown={(event) => onGrab(event, photo.id, "move")}
        onKeyDown={(event) => {
          if (event.key !== "Enter" && event.key !== " ") return;
          event.preventDefault();
          onSelect(photo.id);
        }}
      >
        <div
          className={hasWhite ? styles.mat : styles.noMat}
          style={{
            padding: `${((opening.height - window.height) / 2) * SCALE}px ${
              ((opening.width - window.width) / 2) * SCALE
            }px`,
          }}
        >
          <PrintImage photo={photo} detail={detail} />
        </div>
      </div>

      {selected &&
        CORNERS.map((corner) => (
          <span
            key={corner}
            className={`${styles.handle} ${styles[corner]}`}
            onPointerDown={(event) => onGrab(event, photo.id, "resize")}
          />
        ))}

      <div className={styles.pillAnchor}>
        <div className={styles.pill}>
          {settings.owned && (
            <span className={styles.printedMark}>
              <Check size={10} strokeWidth={3} />
              <span>Printed</span>
            </span>
          )}
          <span className={styles.pillRank}>#{rank}</span>
          <span className={styles.pillSize}>{label}</span>
          {details.length > 0 && (
            <span className={styles.pillDetails}>{details.join(" · ")}</span>
          )}
        </div>
      </div>
    </div>
  );
}

export default memo(Print);
