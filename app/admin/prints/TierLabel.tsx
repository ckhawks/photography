"use client";

import React from "react";
import { Plus, X } from "react-feather";
import styles from "./prints.module.scss";

type Props = {
  name: string;
  count: number;
  top: number;
  canRemove: boolean;
  onRename: (name: string) => void;
  onAddBelow: () => void;
  onRemove: () => void;
};

/** A tier's name, pinned to the left edge so it stays readable at any zoom. */
export default function TierLabel({
  name,
  count,
  top,
  canRemove,
  onRename,
  onAddBelow,
  onRemove,
}: Props) {
  return (
    <div
      className={styles.tierLabel}
      style={{ transform: `translateY(${top}px)` }}
      onPointerDown={(event) => event.stopPropagation()}
    >
      <span className={styles.tierName}>
        {/* an invisible copy sizes the box, so the input fits its text */}
        <span aria-hidden="true">{name || " "}</span>
        <input
          key={name}
          defaultValue={name}
          aria-label="Tier name"
          spellCheck={false}
          maxLength={40}
          onInput={(event) => {
            const sizer = event.currentTarget.previousElementSibling;
            if (sizer) sizer.textContent = event.currentTarget.value || " ";
          }}
          onBlur={(event) => {
            const next = event.currentTarget.value.trim();
            if (next && next !== name) {
              onRename(next);
              return;
            }
            event.currentTarget.value = name;
            const sizer = event.currentTarget.previousElementSibling;
            if (sizer) sizer.textContent = name;
          }}
          onKeyDown={(event) => {
            if (event.key === "Escape") event.currentTarget.value = name;
            if (event.key === "Enter" || event.key === "Escape") event.currentTarget.blur();
          }}
        />
      </span>
      <span className={styles.tierCount}>{count}</span>
      <span className={styles.tierActions}>
        <button
          type="button"
          onClick={onAddBelow}
          aria-label={`Add a tier below ${name}`}
          title="Add a tier below"
        >
          <Plus size={12} />
        </button>
        {canRemove && (
          <button
            type="button"
            onClick={onRemove}
            aria-label={`Remove ${name}`}
            title="Remove this empty tier"
          >
            <X size={12} />
          </button>
        )}
      </span>
    </div>
  );
}
