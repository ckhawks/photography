import type { PrintBoard, PrintSettings, PrintTier } from "../../../util/db/prints";

export type PrintPhoto = {
  id: number;
  s3Key: string;
  thumbKey: string | null;
  originalFilename: string | null;
  tier: number;
  width: number | null;
  height: number | null;
  camera: string | null;
  filmStock: string | null;
  takenAt: string | null;
};

/** The two sides of the dotted line. */
export type Side = "photos" | "portraits";
const SIDES: Side[] = [
  "photos",
  "portraits",
];

/** Where a print hangs: its centre, in inches from the top of the dotted line. */
export type Slot = {
  x: number;
  y: number;
  width: number;
  height: number;
};

type Row = {
  top: number;
  bottom: number;
  /** position in the tier of the first print in the row */
  start: number;
  slots: Slot[];
};

type Band = {
  top: number;
  bottom: number;
  rows: Record<Side, Row[]>;
};

export type Layout = {
  slots: Map<number, Slot>;
  bands: Band[];
  left: number;
  right: number;
  bottom: number;
  /** where the ranked tiers end and the rest begins */
  rankedBottom: number;
};

export type DropTarget = {
  tier: number;
  side: Side;
  index: number;
  marker: { x: number; top: number; bottom: number };
};

export const FRAME_INCHES = 1;
export const DEFAULT_LONG_EDGE = 30;
export const DEFAULT_MAT = 2;
export const MATS = [
  0,
  1,
  2,
  3,
];
export const LONG_EDGES = [
  18,
  24,
  30,
  36,
  45,
  60,
];

/** Frames sold in a shape most photos are not. The rest are what Custom is for. */
export const FRAME_PRESET = { short: 16, long: 20 };
export const MIN_EDGE = 4;
export const MAX_EDGE = 60;

const DEFAULT_TIERS = [
  "Must print",
  "Want to print",
  "Maybe",
  "Not printing",
];
const REST_NAME = "Everything else";
const TOP_TIER = 0;
const UNSORTED_TIER = 2;

/**
 * Photos of a person, as opposed to photos with people in them: a silhouette in
 * fog or a crowd at a show stays with the rest. Only decides which side of the
 * line a photo STARTS on; after that, wherever it was dragged wins.
 */
const STARTS_AS_PORTRAIT = new Set([
  6, 15, 19, 20, 21, 22, 25, 30, 31, 32, 33, 34, 35, 36, 37, 99, 102,
]);

/** Printed before the board existed. Only sets how they start out. */
const STARTS_AS_PRINTED = new Set([
  191,
  197,
  260,
]);

const COLUMN_GAP = 8;
/** Holds the pill under one row as well as the space above the next. */
const ROW_GAP = 18;
const DIVIDER_GAP = 20;
const SIDE_WIDTH: Record<Side, number> = {
  photos: 470,
  portraits: 200,
};
const SIDE_LEFT: Record<Side, number> = {
  photos: -DIVIDER_GAP - SIDE_WIDTH.photos,
  portraits: DIVIDER_GAP,
};
/** Room for the tier's name above its first row. */
const BAND_HEAD = 17;
/** An empty tier still has to be big enough to drop something on. */
const EMPTY_ROW = 16;

// --- sizes ---

/** The photo's shape at a given long edge, in inches. */
export function printSize(photo: PrintPhoto, longEdge: number) {
  const width = photo.width || 2;
  const height = photo.height || 3;
  const scale = longEdge / Math.max(width, height);
  return {
    width: width * scale,
    height: height * scale,
  };
}

/**
 * Everything inside the wood, in inches. Sizes mean what they do in a shop: a
 * 16 × 20 frame holds 16 × 20, mat included, wood not. So this is the opening,
 * the part of it the photo shows in, and how big the whole photo is printed. The last two differ only
 * when the photo is cropped.
 */
export function mount(photo: PrintPhoto, settings: PrintSettings) {
  const { mat } = settings;
  const frame = settings.frame ?? printSize(photo, settings.longEdge);
  // a frame made in the photo's own shape has nothing to crop
  const crop = settings.crop && settings.frame;

  // a mat wider than the frame would leave nothing to look at
  const border = Math.min(mat, Math.min(frame.width, frame.height) / 2 - 1);
  const room = { width: frame.width - border * 2, height: frame.height - border * 2 };
  const photoWidth = photo.width || 2;
  const photoHeight = photo.height || 3;
  const across = room.width / photoWidth;
  const down = room.height / photoHeight;
  const scale = crop ? Math.max(across, down) : Math.min(across, down);
  const print = { width: photoWidth * scale, height: photoHeight * scale };
  return {
    opening: frame,
    window: crop ? room : print,
    print,
  };
}

export function framedSize(photo: PrintPhoto, settings: PrintSettings) {
  const { opening } = mount(photo, settings);
  return {
    width: opening.width + FRAME_INCHES * 2,
    height: opening.height + FRAME_INCHES * 2,
  };
}

/** The long side of whatever sets the size: the frame if it has one, or the print. */
export const longSide = ({ frame, longEdge }: PrintSettings) =>
  frame ? Math.max(frame.width, frame.height) : longEdge;

/** Scale to a new long side, keeping a set frame's shape to the nearest half inch. */
export function resizeTo(settings: PrintSettings, long: number): PrintSettings {
  const { frame } = settings;
  if (!frame) return { ...settings, longEdge: long };
  const scale = long / longSide(settings);
  const half = (value: number) => Math.max(MIN_EDGE, Math.round(value * scale * 2) / 2);
  return { ...settings, frame: { width: half(frame.width), height: half(frame.height) } };
}

/** The preset, turned the way the photo is. */
export function presetFrame(photo: PrintPhoto) {
  const { short, long } = FRAME_PRESET;
  return (photo.width || 0) > (photo.height || 0)
    ? { width: long, height: short }
    : { width: short, height: long };
}

/** A scan a few pixels off 2:3 is still a 12 × 18, not an 11.9 × 18. */
function inches(value: number) {
  const whole = Math.round(value);
  return Math.abs(value - whole) <= 0.2 ? String(whole) : value.toFixed(1);
}

export const formatSize = (size: { width: number; height: number }) =>
  `${inches(size.width)} × ${inches(size.height)}`;

export const sizeLabel = (photo: PrintPhoto, longEdge: number) =>
  formatSize(printSize(photo, longEdge));

// --- starting out ---

const newTier = (name: string): PrintTier => ({
  id: Math.random().toString(36).slice(2, 10),
  name,
  photos: [],
  portraits: [],
});

const newSettings = (id: number): PrintSettings => ({
  longEdge: DEFAULT_LONG_EDGE,
  mat: 0,
  owned: STARTS_AS_PRINTED.has(id),
});

export const emptyBoard = (): PrintBoard => ({
  tiers: DEFAULT_TIERS.map(newTier),
  settings: {},
});

/**
 * For a few minutes "already printed" was a tier instead of a mark. Turn it back
 * into one: its photos get the mark, and it carries on as an ordinary tier until
 * they are ranked, or goes away if there are none.
 */
function withoutPrintedTier(board: PrintBoard): PrintBoard {
  const isPrinted = (tier: PrintTier) => Boolean((tier as { printed?: boolean }).printed);
  const printed = board.tiers.find(isPrinted);
  if (!printed) return board;
  const ids = [...printed.photos, ...printed.portraits];
  return {
    tiers: board.tiers
      .filter((tier) => tier !== printed || ids.length > 0)
      .map(({ id, name, photos, portraits }) => ({ id, name, photos, portraits })),
    settings: Object.fromEntries(
      Object.entries(board.settings).map(([id, settings]) => [
        id,
        { ...settings, owned: ids.includes(Number(id)) },
      ])
    ),
  };
}

/**
 * Match a board to the photos that exist now: drop deleted ones and give new
 * ones a place. On an empty board that is Showcase in the top tier and Notable
 * in the unsorted one; later arrivals all join the unsorted one. Extras go in a
 * tier of their own at the bottom, made the first time there are any.
 */
export function reconcile(stored: PrintBoard, photos: PrintPhoto[]): PrintBoard {
  const board = withoutPrintedTier(stored);
  const ids = new Set(photos.map((photo) => photo.id));
  const placed = new Set<number>();
  const keep = (id: number) => ids.has(id) && !placed.has(id) && Boolean(placed.add(id));
  const tiers = board.tiers.map((tier) => ({
    ...tier,
    photos: tier.photos.filter(keep),
    portraits: tier.portraits.filter(keep),
  }));
  const fresh = placed.size === 0;
  const settings: PrintBoard["settings"] = {};
  const extras: number[] = [];

  for (const photo of photos) {
    settings[photo.id] = board.settings[photo.id] ?? newSettings(photo.id);
    if (placed.has(photo.id)) continue;
    if (photo.tier === 1) {
      extras.push(photo.id);
      continue;
    }
    const index = fresh && photo.tier === 3 ? TOP_TIER : UNSORTED_TIER;
    const tier = tiers[Math.min(index, tiers.length - 1)];
    tier[STARTS_AS_PORTRAIT.has(photo.id) ? "portraits" : "photos"].push(photo.id);
  }

  if (extras.length) {
    let rest = tiers.find((tier) => tier.rest);
    if (!rest) {
      rest = { ...newTier(REST_NAME), rest: true };
      tiers.push(rest);
    }
    rest.photos.push(
      ...extras.filter((id) => STARTS_AS_PRINTED.has(id)),
      ...extras.filter((id) => !STARTS_AS_PRINTED.has(id))
    );
  }

  return { tiers, settings };
}

type OldPlan = {
  photoId: number;
  x: number;
  y: number;
  longEdge: number;
  mat?: number;
  owned: boolean;
};

/**
 * Boards from before tiers, when photos sat at free coordinates. Rows started
 * 50 inches apart: whatever was in the top one or above it goes to the top
 * tier, whatever was dragged below the last goes to the bottom, and the rest
 * are unsorted, all in the order they read.
 *
 * The first of those boards started prints at 18 inches with rows 31 apart.
 */
export function fromOldBoard(stored: OldPlan[] | { plans: OldPlan[] }): PrintBoard {
  const small = Array.isArray(stored);
  const plans = (Array.isArray(stored) ? stored : stored.plans).map((plan) => ({
    ...plan,
    x: small ? plan.x * (30 / 18) : plan.x,
    y: small ? plan.y * (30 / 18) : plan.y,
    longEdge: small && plan.longEdge === 18 ? DEFAULT_LONG_EDGE : plan.longEdge,
  }));
  const row = (plan: OldPlan) => Math.round((plan.y - 16) / 50);
  plans.sort((a, b) => row(a) - row(b) || a.x - b.x);

  const board = emptyBoard();
  for (const plan of plans) {
    let tier = UNSORTED_TIER;
    if (row(plan) <= 0) tier = TOP_TIER;
    if (row(plan) >= 5) tier = board.tiers.length - 1;
    board.tiers[tier][plan.x > 0 ? "portraits" : "photos"].push(plan.photoId);
    board.settings[plan.photoId] = {
      longEdge: plan.longEdge,
      mat: plan.mat ?? 0,
      owned: plan.owned,
    };
  }
  return board;
}

// --- layout ---

export function layOut(board: PrintBoard, photos: Map<number, PrintPhoto>): Layout {
  const slots = new Map<number, Slot>();
  const bands: Band[] = [];
  let top = 0;
  let rankedBottom = 0;

  for (const tier of board.tiers) {
    const rows: Record<Side, Row[]> = { photos: [], portraits: [] };
    let bottom = top + BAND_HEAD + EMPTY_ROW;

    for (const side of SIDES) {
      const sizes = tier[side].map((id) => framedSize(photos.get(id)!, board.settings[id]));
      let rowTop = top + BAND_HEAD;
      let start = 0;

      while (start < sizes.length) {
        let end = start;
        let width = 0;
        let height = 0;
        while (
          end < sizes.length &&
          (end === start || width + sizes[end].width <= SIDE_WIDTH[side])
        ) {
          width += sizes[end].width + COLUMN_GAP;
          height = Math.max(height, sizes[end].height);
          end += 1;
        }

        let x = SIDE_LEFT[side];
        const row: Row = { top: rowTop, bottom: rowTop + height, start, slots: [] };
        for (let index = start; index < end; index += 1) {
          const slot = {
            x: x + sizes[index].width / 2,
            y: rowTop + height / 2,
            ...sizes[index],
          };
          row.slots.push(slot);
          slots.set(tier[side][index], slot);
          x += sizes[index].width + COLUMN_GAP;
        }
        rows[side].push(row);
        bottom = Math.max(bottom, row.bottom);
        rowTop = row.bottom + ROW_GAP;
        start = end;
      }
    }

    bottom += ROW_GAP;
    bands.push({ top, bottom, rows });
    top = bottom;
    if (!tier.rest) rankedBottom = bottom;
  }

  return {
    slots,
    bands,
    left: SIDE_LEFT.photos,
    right: SIDE_LEFT.portraits + SIDE_WIDTH.portraits,
    bottom: top,
    rankedBottom: rankedBottom || top,
  };
}

/** Which gap between prints a point on the board falls in. */
export function dropTarget(layout: Layout, x: number, y: number): DropTarget {
  const found = layout.bands.findIndex((band) => y < band.bottom);
  const tier = found === -1 ? layout.bands.length - 1 : found;
  const band = layout.bands[tier];
  const side: Side = x > 0 ? "portraits" : "photos";
  const rows = band.rows[side];

  if (!rows.length) {
    const top = band.top + BAND_HEAD;
    return {
      tier,
      side,
      index: 0,
      marker: { x: SIDE_LEFT[side], top, bottom: top + EMPTY_ROW },
    };
  }

  const row = rows.find((candidate) => y < candidate.bottom + ROW_GAP / 2) ?? rows[rows.length - 1];
  const before = row.slots.filter((slot) => slot.x < x).length;
  const next = row.slots[before];
  const last = row.slots[row.slots.length - 1];
  return {
    tier,
    side,
    index: row.start + before,
    marker: {
      x: next
        ? next.x - next.width / 2 - COLUMN_GAP / 2
        : last.x + last.width / 2 + COLUMN_GAP / 2,
      top: row.top,
      bottom: row.bottom,
    },
  };
}

// --- changes, all returning a new board ---

export function locate(board: PrintBoard, id: number) {
  for (let tier = 0; tier < board.tiers.length; tier += 1) {
    for (const side of SIDES) {
      const index = board.tiers[tier][side].indexOf(id);
      if (index !== -1) return { tier, side, index };
    }
  }
  return null;
}

/** index counts the gaps as they are before the photo is lifted out. */
export function movePhoto(
  board: PrintBoard,
  id: number,
  tier: number,
  side: Side,
  index: number
): PrintBoard {
  const from = locate(board, id);
  if (!from || !board.tiers[tier]) return board;
  const sameList = from.tier === tier && from.side === side;
  const to = sameList && from.index < index ? index - 1 : index;
  if (sameList && (to === from.index || to < 0)) return board;

  const tiers = board.tiers.map((entry) => ({ ...entry }));
  tiers[from.tier][from.side] = tiers[from.tier][from.side].filter((entry) => entry !== id);
  const list = tiers[tier][side].slice();
  list.splice(to, 0, id);
  tiers[tier][side] = list;
  return { ...board, tiers };
}

export function changeSettings(
  board: PrintBoard,
  id: number,
  changes: Partial<PrintSettings>
): PrintBoard {
  return {
    ...board,
    settings: {
      ...board.settings,
      [id]: { ...board.settings[id], ...changes },
    },
  };
}

export function renameTier(board: PrintBoard, index: number, name: string): PrintBoard {
  return {
    ...board,
    tiers: board.tiers.map((tier, at) => (at === index ? { ...tier, name } : tier)),
  };
}

export function addTierBelow(board: PrintBoard, index: number): PrintBoard {
  const tiers = board.tiers.slice();
  tiers.splice(index + 1, 0, newTier("New tier"));
  return { ...board, tiers };
}

export function removeTier(board: PrintBoard, index: number): PrintBoard {
  return { ...board, tiers: board.tiers.filter((_, at) => at !== index) };
}
