"use client";

import React, { useEffect, useState } from "react";
import { MAX_EDGE, MIN_EDGE } from "./board";

type Props = {
  label: string;
  value: number;
  onChange: (value: number) => void;
};

/** One side of a custom frame. Applies as you type, once it is a size that exists. */
export default function FrameSize({ label, value, onChange }: Props) {
  const [text, setText] = useState(String(value));

  // follow changes made elsewhere: a preset, a corner drag, an undo
  useEffect(() => {
    setText((current) => (Number(current) === value ? current : String(value)));
  }, [value]);

  return (
    <input
      type="text"
      inputMode="decimal"
      aria-label={label}
      value={text}
      onFocus={(event) => event.currentTarget.select()}
      onChange={(event) => {
        setText(event.target.value);
        const next = Number(event.target.value);
        if (next >= MIN_EDGE && next <= MAX_EDGE && next !== value) onChange(next);
      }}
      onBlur={() => setText(String(value))}
      onKeyDown={(event) => {
        if (event.key === "Enter" || event.key === "Escape") event.currentTarget.blur();
      }}
    />
  );
}
