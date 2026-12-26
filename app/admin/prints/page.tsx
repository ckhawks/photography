"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import "inter-ui/inter.css";
import { ArrowLeft, Check, Maximize, Minus, Plus } from "react-feather";
import Unauthorized from "../../../components/Unauthorized";
import type { PrintBoard, PrintSettings } from "../../../util/db/prints";
import Print, { SCALE } from "./Print";
import { detailFor } from "./PrintImage";
import FrameSize from "./FrameSize";
import TierLabel from "./TierLabel";
import {
  DEFAULT_MAT,
  LONG_EDGES,
  MAX_EDGE,
  MATS,
  MIN_EDGE,
  addTierBelow,
  changeSettings,
  dropTarget,
  emptyBoard,
  formatSize,
  fromOldBoard,
  layOut,
  locate,
  longSide,
  mount,
  movePhoto,
  presetFrame,
  printSize,
  reconcile,
  removeTier,
  renameTier,
  resizeTo,
  sizeLabel,
  type DropTarget,
  type Layout,
  type PrintPhoto,
  type Slot,
} from "./board";
import styles from "./prints.module.scss";

type View = { x: number; y: number; zoom: number };
type Point = { x: number; y: number };
type Gesture = {
  mode: "pan" | "move" | "resize";
  pointerId: number;
  startX: number;
  startY: number;
  view: View;
  id?: number;
  moved: boolean;
};
/** A print in the air. The board itself only changes when it lands. */
type Drag = Point & { id: number; target: DropTarget };
type Resize = { id: number; longEdge: number };

const LOCAL_KEY = "print-board";
/** Boards from before tiers. Read once and left alone, so there is a way back. */
const OLD_LOCAL_KEY = "print-board-plans";
const WALL_KEY = "print-board-wall";
const WALLS = [
  "beige",
  "gray",
  "white",
];
const MIN_ZOOM = 0.04;
/** Close enough to see a scan's own pixels. */
const MAX_ZOOM = 12;
const DRAG_THRESHOLD = 3;
const SAVE_DELAY = 600;
const UNDO_LIMIT = 100;
/** Below this a print starts to look soft up close. */
const SOFT_PPI = 150;
/** Dots get closer together than this before the grid steps up a size. */
const MIN_DOT_GAP = 11;
const DOT_STEPS = [
  1,
  2,
  4,
  8,
  16,
  32,
];
/**
 * The beige wall is orange peel drywall instead of dots. Real bumps are an eighth
 * of an inch, invisible on a whole wall, so they are drawn oversized: this is a
 * tile of them in pixels at zoom 1. Closer than that they stay the same size on
 * screen. Further out they shrink, but slower than the prints do, or they would
 * be gone by the time the whole board fits.
 */
const TEXTURE_TILE = 500;
const TEXTURE_SHRINK = 0.7;
/** Tier names stop here instead of sliding under the header. */
const LABEL_TOP = 58;
const LABEL_HEIGHT = 28;

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/** Private windows and blocked site data make both of these throw. */
function readLocal(): PrintBoard | null {
  try {
    const current = localStorage.getItem(LOCAL_KEY);
    if (current) return JSON.parse(current);
    const old = localStorage.getItem(OLD_LOCAL_KEY);
    return old ? fromOldBoard(JSON.parse(old)) : null;
  } catch {
    return null;
  }
}

const isSameBoard = (a: PrintBoard, b: PrintBoard) =>
  JSON.stringify(a.tiers) === JSON.stringify(b.tiers) &&
  JSON.stringify(a.settings) === JSON.stringify(b.settings);

function writeLocal(board: PrintBoard) {
  try {
    localStorage.setItem(LOCAL_KEY, JSON.stringify(board));
    return true;
  } catch {
    return false;
  }
}

export default function PrintBoardPage() {
  const [isAuthenticated, setIsAuthenticated] = useState<boolean | null>(null);
  const [photos, setPhotos] = useState<Map<number, PrintPhoto>>(new Map());
  const [board, setBoard] = useState<PrintBoard | null>(null);
  const [view, setView] = useState<View>({ x: 0, y: 0, zoom: 0.25 });
  const [wall, setWall] = useState(WALLS[0]);
  const [showPrinted, setShowPrinted] = useState(false);
  const [selected, setSelected] = useState<number | null>(null);
  const [activeMode, setActiveMode] = useState<Gesture["mode"] | null>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [resize, setResize] = useState<Resize | null>(null);
  const [status, setStatus] = useState("");
  const [error, setError] = useState<string | null>(null);

  const element = useRef<HTMLDivElement>(null);
  const gesture = useRef<Gesture | null>(null);
  const undoStack = useRef<PrintBoard[]>([]);
  // the board the server has, by reference, and the version it gave it
  const saved = useRef<PrintBoard | null>(null);
  const version = useRef(0);
  const hasTable = useRef(true);
  const saving = useRef(false);

  const layout = useMemo(() => (board ? layOut(board, photos) : null), [board, photos]);

  // event handlers outlive the render that made them, so they read from here
  const latest = useRef({ board, layout, view, selected, drag, resize });
  latest.current = { board, layout, view, selected, drag, resize };

  useEffect(() => {
    setIsAuthenticated(
      document.cookie.split("; ").some((row) => row.startsWith("client-auth="))
    );
    try {
      const stored = localStorage.getItem(WALL_KEY);
      if (stored && WALLS.includes(stored)) setWall(stored);
    } catch {
      // the default wall will do
    }
  }, []);

  const pickWall = (next: string) => {
    setWall(next);
    try {
      localStorage.setItem(WALL_KEY, next);
    } catch {
      // it still applies until the page closes
    }
  };

  const fit = useCallback((target: Layout | null) => {
    const rect = element.current?.getBoundingClientRect();
    if (!rect || !target) return;
    // room for the header above, the controls below, and at the sides for a pill
    // that opens up wider than its print
    const pad = { x: Math.min(88, rect.width * 0.055), top: 84, bottom: 40 };
    const zoom = clamp(
      Math.min(
        (rect.width - pad.x * 2) / ((target.right - target.left) * SCALE),
        (rect.height - pad.top - pad.bottom) / (target.rankedBottom * SCALE)
      ),
      MIN_ZOOM,
      1
    );
    setView({
      x: rect.width / 2 - ((target.left + target.right) / 2) * SCALE * zoom,
      y: pad.top,
      zoom,
    });
  }, []);

  useEffect(() => {
    if (!isAuthenticated) return;
    (async () => {
      try {
        const res = await fetch("/api/admin/prints");
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Failed to load");
        hasTable.current = data.saved !== null;
        version.current = data.saved?.version ?? 0;
        const byId = new Map<number, PrintPhoto>(
          data.photos.map((photo: PrintPhoto) => [photo.id, photo])
        );
        // a board made before the table existed moves in on first load
        const known = data.saved?.board ?? readLocal();
        const next = reconcile(known ?? emptyBoard(), data.photos);
        // nobody has arranged this one, so it is not worth saving, and saving it
        // would block a board another browser still has to move in
        if (!known) saved.current = next;
        // and opening a saved one is not a change: saving it again would only make
        // every other tab out of date
        if (data.saved?.board && isSameBoard(data.saved.board, next)) saved.current = next;
        setPhotos(byId);
        setBoard(next);
        fit(layOut(next, byId));
      } catch (err: any) {
        setError(err.message);
      }
    })();
  }, [isAuthenticated, fit]);

  // --- saving ---

  const save = useCallback(async () => {
    const current = latest.current.board;
    if (!current || current === saved.current || saving.current) return;

    if (!hasTable.current) {
      const ok = writeLocal(current);
      if (ok) saved.current = current;
      setStatus(ok ? "Saved in this browser only" : "Not saved");
      return;
    }

    saving.current = true;
    setStatus("Saving");
    let ok = false;
    try {
      const res = await fetch("/api/admin/prints", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ board: current, version: version.current }),
        // lets the save finish when the tab is closing
        keepalive: true,
      });
      if (res.status === 409) throw new Error("Not saved, changed in another tab. Reload to get it");
      if (res.status === 401) throw new Error("Not saved, sign in again");
      if (!res.ok) throw new Error("Not saved");
      version.current = (await res.json()).version;
      saved.current = current;
      ok = true;
      setStatus("Saved");
    } catch (err: any) {
      setStatus(err instanceof TypeError ? "Not saved, no connection" : err.message);
    }
    saving.current = false;
    // something changed while that was in flight
    if (ok && latest.current.board !== current) save();
  }, []);

  useEffect(() => {
    if (!board) return;
    const timer = setTimeout(save, SAVE_DELAY);
    return () => clearTimeout(timer);
  }, [board, save]);

  useEffect(() => {
    window.addEventListener("pagehide", save);
    return () => {
      window.removeEventListener("pagehide", save);
      save();
    };
  }, [save]);

  // --- editing ---

  /** Every change goes through here, which is what makes every change undoable. */
  const change = useCallback((update: (board: PrintBoard) => PrintBoard) => {
    const current = latest.current.board;
    if (!current) return;
    const next = update(current);
    if (next === current) return;
    undoStack.current = [...undoStack.current.slice(1 - UNDO_LIMIT), current];
    latest.current.board = next;
    setBoard(next);
  }, []);

  const changeSelected = useCallback(
    (update: (settings: PrintSettings) => Partial<PrintSettings>) => {
      const id = latest.current.selected;
      if (id === null) return;
      change((current) => changeSettings(current, id, update(current.settings[id])));
    },
    [change]
  );

  /** Arrow keys: along the ranking, or to the near end of the next tier. */
  const step = useCallback(
    (direction: "up" | "down" | "left" | "right") => {
      const id = latest.current.selected;
      if (id === null) return;
      change((current) => {
        const at = locate(current, id);
        if (!at) return current;
        const { tier, side, index } = at;
        if (direction === "left") return movePhoto(current, id, tier, side, index - 1);
        if (direction === "right") {
          const isLast = index === current.tiers[tier][side].length - 1;
          return isLast ? current : movePhoto(current, id, tier, side, index + 2);
        }
        if (direction === "down") return movePhoto(current, id, tier + 1, side, 0);
        const above = current.tiers[tier - 1];
        return above ? movePhoto(current, id, tier - 1, side, above[side].length) : current;
      });
    },
    [change]
  );

  /** Mats on every print that lacks one, or off everywhere once they all have one. */
  const toggleAllMats = () =>
    change((current) => {
      const entries = Object.entries(current.settings);
      const remove = entries.every(([, settings]) => settings.mat > 0);
      return {
        ...current,
        settings: Object.fromEntries(
          entries.map(([id, settings]) => [
            id,
            { ...settings, mat: remove ? 0 : settings.mat || DEFAULT_MAT },
          ])
        ),
      };
    });

  const zoomAt = useCallback((factor: number, clientX?: number, clientY?: number) => {
    const rect = element.current?.getBoundingClientRect();
    if (!rect) return;
    const x = (clientX ?? rect.left + rect.width / 2) - rect.left;
    const y = (clientY ?? rect.top + rect.height / 2) - rect.top;
    setView((current) => {
      const zoom = clamp(current.zoom * factor, MIN_ZOOM, MAX_ZOOM);
      const ratio = zoom / current.zoom;
      return {
        x: x - (x - current.x) * ratio,
        y: y - (y - current.y) * ratio,
        zoom,
      };
    });
  }, []);

  // --- pointer ---

  /** A point on the screen, in inches on the board. */
  const toBoard = (clientX: number, clientY: number): Point => {
    const rect = element.current!.getBoundingClientRect();
    const { x, y, zoom } = latest.current.view;
    return {
      x: (clientX - rect.left - x) / (SCALE * zoom),
      y: (clientY - rect.top - y) / (SCALE * zoom),
    };
  };

  const begin = useCallback((event: React.PointerEvent, mode: Gesture["mode"], id?: number) => {
    element.current?.setPointerCapture(event.pointerId);
    gesture.current = {
      mode,
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      view: latest.current.view,
      id,
      moved: false,
    };
  }, []);

  const onGrab = useCallback(
    (event: React.PointerEvent, id: number, mode: "move" | "resize") => {
      // middle button falls through to the board, which pans
      if (event.button !== 0) return;
      event.stopPropagation();
      if (gesture.current) return;
      setSelected(id);
      begin(event, mode, id);
    },
    [begin]
  );

  const onBoardPointerDown = (event: React.PointerEvent) => {
    if (gesture.current || (event.button !== 0 && event.button !== 1)) return;
    if (event.button === 1) event.preventDefault();
    begin(event, "pan");
  };

  const onPointerMove = (event: React.PointerEvent) => {
    const current = gesture.current;
    if (!current || current.pointerId !== event.pointerId) return;
    const dx = event.clientX - current.startX;
    const dy = event.clientY - current.startY;

    if (!current.moved) {
      if (Math.hypot(dx, dy) < DRAG_THRESHOLD) return;
      current.moved = true;
      setActiveMode(current.mode);
    }

    if (current.id === undefined) {
      setView((now) => ({ ...now, x: current.view.x + dx, y: current.view.y + dy }));
      return;
    }

    const slot = layout!.slots.get(current.id)!;
    const pointer = toBoard(event.clientX, event.clientY);
    const start = toBoard(current.startX, current.startY);
    if (current.mode === "move") {
      setDrag({
        id: current.id,
        x: slot.x + pointer.x - start.x,
        y: slot.y + pointer.y - start.y,
        target: dropTarget(layout!, pointer.x, pointer.y),
      });
      return;
    }

    // it grows from its centre and the rest make room once it is let go
    const from = Math.hypot(start.x - slot.x, start.y - slot.y);
    const to = Math.hypot(pointer.x - slot.x, pointer.y - slot.y);
    setResize({
      id: current.id,
      longEdge: clamp(
        Math.round((longSide(board!.settings[current.id]) * to) / from),
        MIN_EDGE,
        MAX_EDGE
      ),
    });
  };

  const endGesture = (commit: boolean) => {
    const { drag: dropped, resize: resized } = latest.current;
    if (commit && dropped) {
      const { tier, side, index } = dropped.target;
      change((current) => movePhoto(current, dropped.id, tier, side, index));
    }
    if (commit && resized && resized.longEdge !== longSide(board!.settings[resized.id])) {
      change((current) =>
        changeSettings(
          current,
          resized.id,
          resizeTo(current.settings[resized.id], resized.longEdge)
        )
      );
    }
    gesture.current = null;
    setDrag(null);
    setResize(null);
    setActiveMode(null);
  };

  const onPointerUp = (event: React.PointerEvent) => {
    const current = gesture.current;
    if (!current || current.pointerId !== event.pointerId) return;
    if (current.mode === "pan" && !current.moved) setSelected(null);
    endGesture(true);
  };

  const onPointerCancel = (event: React.PointerEvent) => {
    if (gesture.current?.pointerId === event.pointerId) endGesture(false);
  };

  // The wheel zooms and dragging the wall pans. React attaches wheel listeners as
  // passive, and this one has to stop the browser zooming the page on a pinch.
  useEffect(() => {
    const target = element.current;
    if (!target) return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      if (gesture.current) return;
      const delta = clamp(event.deltaY * (event.deltaMode === 1 ? 16 : 1), -60, 60);
      // a trackpad pinch arrives as ctrl+wheel in much smaller steps
      const speed = event.ctrlKey ? 0.01 : 0.0035;
      zoomAt(Math.exp(-delta * speed), event.clientX, event.clientY);
    };
    target.addEventListener("wheel", onWheel, { passive: false });
    return () => target.removeEventListener("wheel", onWheel);
  }, [isAuthenticated, zoomAt]);

  // --- keyboard ---

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      // renaming a tier
      if (event.target instanceof HTMLInputElement) return;
      if (gesture.current) return;
      const command = event.ctrlKey || event.metaKey;

      if (command && event.key.toLowerCase() === "z" && !event.shiftKey) {
        event.preventDefault();
        const previous = undoStack.current.pop();
        if (previous) setBoard(previous);
        return;
      }
      if (command || event.altKey) return;

      const actions: Record<string, () => void> = {
        Escape: () => setSelected(null),
        ArrowUp: () => step("up"),
        ArrowDown: () => step("down"),
        ArrowLeft: () => step("left"),
        ArrowRight: () => step("right"),
        p: () => changeSelected((settings) => ({ owned: !settings.owned })),
        f: () => fit(latest.current.layout),
        "+": () => zoomAt(1.25),
        "=": () => zoomAt(1.25),
        "-": () => zoomAt(0.8),
      };
      const action = actions[event.key];
      if (!action) return;
      event.preventDefault();
      action();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [changeSelected, fit, step, zoomAt]);

  const ranks = useMemo(() => {
    const result = new Map<number, number>();
    for (const tier of board?.tiers ?? []) {
      tier.photos.forEach((id, index) => result.set(id, index + 1));
      tier.portraits.forEach((id, index) => result.set(id, index + 1));
    }
    return result;
  }, [board]);

  if (isAuthenticated === null) return null;
  if (!isAuthenticated) return <Unauthorized />;

  const allSettings = Object.values(board?.settings ?? {});
  const allMatted = allSettings.length > 0 && allSettings.every((settings) => settings.mat > 0);
  const printed = allSettings.filter((settings) => settings.owned).length;

  const perInch = SCALE * view.zoom;
  const dotStep =
    DOT_STEPS.find((candidate) => candidate * perInch >= MIN_DOT_GAP) ??
    DOT_STEPS[DOT_STEPS.length - 1];
  const dotSize = dotStep * perInch;
  // Two copies, one half the size of the other, trade places as you zoom. By the
  // time the big one has doubled the small one has faded in over it at the size
  // the big one started, so the swap between them never shows.
  const zoomLevel = Math.log2(view.zoom);
  const textureLevel = zoomLevel < 0 ? zoomLevel * (1 - TEXTURE_SHRINK) : zoomLevel;
  const textureStep = Math.floor(textureLevel);
  const textureFade = textureLevel - textureStep;
  const textureTile = (TEXTURE_TILE * view.zoom) / 2 ** textureStep;
  // a default print is about 22 inches across in its frame
  const printWidth = perInch * 22;
  const pillDetail = printWidth >= 165 ? "full" : printWidth >= 42 ? "compact" : "none";

  const selectedPhoto = selected === null ? undefined : photos.get(selected);
  const selectedSettings = selected === null ? undefined : board?.settings[selected];
  const selectedMount =
    selectedPhoto && selectedSettings ? mount(selectedPhoto, selectedSettings) : null;
  const ppi =
    selectedPhoto?.width && selectedMount
      ? Math.round(selectedPhoto.width / selectedMount.print.width)
      : null;
  const frame = selectedSettings?.frame;
  const preset = selectedPhoto && presetFrame(selectedPhoto);
  const isPreset = frame?.width === preset?.width && frame?.height === preset?.height;

  // Only what is on screen, and a bit around it so panning does not outrun the
  // images. Hundreds of them at once is gigabytes of decoded pixels.
  const screen = element.current?.getBoundingClientRect();
  const isInView = (slot: Slot, margin: number) => {
    if (!screen) return false;
    const x = view.x + slot.x * perInch;
    const y = view.y + slot.y * perInch;
    const reachX = (slot.width / 2) * perInch + screen.width * margin;
    const reachY = (slot.height / 2) * perInch + screen.height * margin;
    return (
      x > -reachX && x < screen.width + reachX && y > -reachY && y < screen.height + reachY
    );
  };
  const devicePixels = typeof window === "undefined" ? 1 : window.devicePixelRatio;

  return (
    <div
      ref={element}
      className={`${styles.board} ${activeMode ? styles[activeMode] : ""}`}
      data-pills={pillDetail}
      data-wall={wall}
      data-show-printed={showPrinted || undefined}
      style={
        {
          "--unzoom": 1 / view.zoom,
          backgroundSize: `${dotSize}px ${dotSize}px`,
          // a tile's dot is at its centre; shift it so one lands on 0,0
          backgroundPosition: `${view.x - dotSize / 2}px ${view.y - dotSize / 2}px`,
        } as React.CSSProperties
      }
      onPointerDown={onBoardPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerCancel}
    >
      {wall === "beige" &&
        [
          { size: textureTile, opacity: 1 },
          { size: textureTile / 2, opacity: textureFade },
        ].map(({ size, opacity }, index) => (
          <div
            key={index}
            className={styles.texture}
            style={{
              opacity,
              backgroundSize: `${size}px ${size}px`,
              backgroundPosition: `${view.x}px ${view.y}px`,
            }}
          />
        ))}

      {board && layout && (
        <>
          {layout.bands.map((band, index) => (
            <div
              key={board.tiers[index].id}
              className={`${styles.band} ${drag?.target.tier === index ? styles.bandTarget : ""}`}
              style={{
                transform: `translateY(${view.y + band.top * perInch}px)`,
                height: (band.bottom - band.top) * perInch,
              }}
            />
          ))}
          <div className={styles.divider} style={{ transform: `translateX(${view.x}px)` }}>
            <span className={styles.zoneLeft}>Photos</span>
            <span className={styles.zoneRight}>Portraits</span>
          </div>
        </>
      )}

      {board && layout && (
        <div
          className={styles.world}
          style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.zoom})` }}
        >
          {drag && (
            <span
              className={styles.marker}
              style={{
                left: drag.target.marker.x * SCALE,
                top: drag.target.marker.top * SCALE,
                height: (drag.target.marker.bottom - drag.target.marker.top) * SCALE,
              }}
            />
          )}
          {[...photos.values()].map((photo) => {
            const slot = layout.slots.get(photo.id)!;
            const isDragging = drag?.id === photo.id;
            const settings = board.settings[photo.id];
            if (selected !== photo.id && !isInView(slot, 0.35)) return null;
            const { print } = mount(photo, settings);
            const wanted = detailFor(
              photo,
              Math.max(print.width, print.height) * perInch * devicePixels
            );
            return (
              <Print
                key={photo.id}
                photo={photo}
                settings={
                  resize?.id === photo.id ? resizeTo(settings, resize.longEdge) : settings
                }
                x={isDragging ? drag.x : slot.x}
                y={isDragging ? drag.y : slot.y}
                rank={ranks.get(photo.id)!}
                // originals are several megabytes, so not for the ones just out of view
                detail={wanted === "original" && !isInView(slot, 0) ? "web" : wanted}
                selected={selected === photo.id}
                dragging={isDragging}
                onGrab={onGrab}
                onSelect={setSelected}
              />
            );
          })}
        </div>
      )}

      {board &&
        layout?.bands.map((band, index) => {
          const tier = board.tiers[index];
          const top = view.y + band.top * perInch;
          const bottom = view.y + band.bottom * perInch;
          const count = tier.photos.length + tier.portraits.length;
          return (
            bottom > LABEL_TOP && (
              <TierLabel
                key={tier.id}
                name={tier.name}
                count={count}
                // follows the tier, then waits at the top until the tier has gone by
                top={Math.max(top + 6, Math.min(LABEL_TOP, bottom - LABEL_HEIGHT))}
                canRemove={count === 0 && board.tiers.length > 1}
                onRename={(name) => change((current) => renameTier(current, index, name))}
                onAddBelow={() => change((current) => addTierBelow(current, index))}
                onRemove={() => change((current) => removeTier(current, index))}
              />
            )
          );
        })}

      <header className={styles.header} onPointerDown={(event) => event.stopPropagation()}>
        <Link href="/admin/photos" className={styles.back} aria-label="Back to Manage">
          <ArrowLeft size={15} />
        </Link>
        <h1 className={styles.title}>Print board</h1>
        {board && (
          <span className={styles.counts}>
            {photos.size} photos, {printed} printed
          </span>
        )}
      </header>

      <div className={styles.tools} onPointerDown={(event) => event.stopPropagation()}>
        <span className={styles.status} role="status">
          {status}
        </span>
        {board && (
          <button
            type="button"
            className={styles.matAll}
            onClick={toggleAllMats}
            title={`White mats on every print, ${DEFAULT_MAT} in wide`}
          >
            {allMatted ? "Remove all mats" : "Mat all"}
          </button>
        )}
        <div className={styles.zoom}>
          <button
            type="button"
            onClick={() => zoomAt(0.8)}
            aria-label="Zoom out"
            title="Zoom out (-)"
          >
            <Minus size={14} />
          </button>
          <button
            type="button"
            onClick={() => fit(layout)}
            aria-label="Fit the ranked tiers"
            title="Fit the ranked tiers (F)"
          >
            <Maximize size={13} />
          </button>
          <button
            type="button"
            onClick={() => zoomAt(1.25)}
            aria-label="Zoom in"
            title="Zoom in (+)"
          >
            <Plus size={14} />
          </button>
        </div>
      </div>

      <div className={styles.footer} onPointerDown={(event) => event.stopPropagation()}>
        {board && wall !== "beige" && <span className={styles.legend}>Dots {dotStep} in apart</span>}
        {board && (
          <button
            type="button"
            className={styles.showPrinted}
            aria-pressed={showPrinted}
            onClick={() => setShowPrinted((current) => !current)}
            title="Fade everything that is not printed yet"
          >
            Show printed
          </button>
        )}
        <div className={styles.walls} role="group" aria-label="Wall color">
          {WALLS.map((name) => (
            <button
              key={name}
              type="button"
              className={styles.swatch}
              data-wall={name}
              aria-label={`${name} wall`}
              aria-pressed={wall === name}
              title={`${name[0].toUpperCase()}${name.slice(1)} wall`}
              onClick={() => pickWall(name)}
            />
          ))}
        </div>
      </div>

      {error && <p className={styles.message}>{error}</p>}
      {!error && !board && <p className={styles.message}>Loading photos</p>}

      {selectedSettings && selectedPhoto && !activeMode && (
        <div className={styles.inspectors} onPointerDown={(event) => event.stopPropagation()}>
          {frame && selectedMount && (
            <div className={`${styles.inspector} ${styles.frameInspector}`}>
              <span className={styles.frameSize}>
                <span className={styles.matLabel}>Frame</span>
                <FrameSize
                  key={`${selected}-width`}
                  label="Frame width in inches"
                  value={frame.width}
                  onChange={(width) =>
                    changeSelected((settings) => ({ frame: { ...settings.frame!, width } }))
                  }
                />
                ×
                <FrameSize
                  key={`${selected}-height`}
                  label="Frame height in inches"
                  value={frame.height}
                  onChange={(height) =>
                    changeSelected((settings) => ({ frame: { ...settings.frame!, height } }))
                  }
                />
                in
              </span>
              <div className={styles.sizes} role="group" aria-label="How the photo fits the frame">
                <button
                  type="button"
                  aria-pressed={!selectedSettings.crop}
                  onClick={() => changeSelected(() => ({ crop: false }))}
                >
                  Whole photo
                </button>
                <button
                  type="button"
                  aria-pressed={Boolean(selectedSettings.crop)}
                  onClick={() => changeSelected(() => ({ crop: true }))}
                >
                  Crop to fill
                </button>
              </div>
            </div>
          )}
          <div className={styles.inspector}>
            <div className={styles.sizes} role="group" aria-label="Frame size in inches">
              <button
                type="button"
                aria-pressed={Boolean(frame) && isPreset}
                onClick={() => changeSelected(() => ({ frame: preset }))}
              >
                {formatSize(preset!)}
              </button>
              {LONG_EDGES.map((longEdge) => (
                <button
                  key={longEdge}
                  type="button"
                  aria-pressed={!frame && selectedSettings.longEdge === longEdge}
                  onClick={() => changeSelected(() => ({ longEdge, frame: undefined }))}
                >
                  {sizeLabel(selectedPhoto, longEdge)}
                </button>
              ))}
              <button
                type="button"
                aria-pressed={Boolean(frame) && !isPreset}
                onClick={() => {
                  // start from the size it is now, to the inch
                  const size = printSize(selectedPhoto, selectedSettings.longEdge);
                  if (frame && !isPreset) return;
                  changeSelected(() => ({
                    frame: { width: Math.round(size.width), height: Math.round(size.height) },
                  }));
                }}
              >
                Custom
              </button>
            </div>
            <div className={styles.mats} role="group" aria-label="White mat width in inches">
              <span className={styles.matLabel}>Mat</span>
              {MATS.map((mat) => (
                <button
                  key={mat}
                  type="button"
                  aria-pressed={selectedSettings.mat === mat}
                  onClick={() => changeSelected(() => ({ mat }))}
                >
                  {mat === 0 ? "None" : `${mat} in`}
                </button>
              ))}
            </div>
            {ppi && (
              <span
                className={styles.ppi}
                title="Pixels per inch from the file on the site. Your original may be larger."
              >
                Print {formatSize(selectedMount!.window)}, {ppi} ppi{ppi < SOFT_PPI && ", may look soft"}
              </span>
            )}
            <button
              type="button"
              className={styles.printedToggle}
              aria-pressed={selectedSettings.owned}
              onClick={() => changeSelected((settings) => ({ owned: !settings.owned }))}
              title="Already printed (P)"
            >
              <span className={styles.checkbox}>
                {selectedSettings.owned && <Check size={10} strokeWidth={3.5} />}
              </span>
              Printed
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
