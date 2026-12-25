import sharp from "./sharp";
import exifReader from "exif-reader";

export type PhotoExif = {
  camera: string | null;
  lens: string | null;
  takenAt: Date | null;
  /** display-only settings; shape varies by camera, so it rides as JSON */
  settings: {
    aperture?: number;
    shutter?: string;
    iso?: number;
    focalLength?: number;
  } | null;
  /** what the EXIF suggests the medium is, when it suggests anything */
  mediumHint: "film" | "digital" | null;
};

const EMPTY: PhotoExif = {
  camera: null,
  lens: null,
  takenAt: null,
  settings: null,
  mediumHint: null,
};

// A scan's EXIF describes the scanner, not the camera. Seeing one of these is
// good evidence the photo is film — and a reason NOT to record it as the camera.
const SCANNER_MAKES = ["noritsu", "fujifilm frontier", "frontier", "epson", "plustek", "pakon", "flextight", "hasselblad x1", "imacon"];

function isScanner(text: string) {
  const lower = text.toLowerCase();
  return SCANNER_MAKES.some((scanner) => lower.includes(scanner));
}

/**
 * EXIF strings are fixed-width fields, and some cameras pad them with NULs
 * rather than ending them: a Fujifilm X-T3 writes its lens as
 * "XC50-230mmF4.5-6.7 OIS II" followed by 38 of them. Postgres refuses a NUL in
 * text outright ("invalid byte sequence for encoding UTF8: 0x00"), which failed
 * every Fuji upload AFTER its file was already in the bucket.
 */
function clean(value: unknown) {
  if (typeof value !== "string") return null;
  return value.replace(/\u0000/g, "").trim() || null;
}

/** 1/250 reads better than 0.004 */
function formatShutter(seconds?: number) {
  if (!seconds) return undefined;
  if (seconds >= 1) return `${Number(seconds.toFixed(1))}s`;
  return `1/${Math.round(1 / seconds)}`;
}

/**
 * Camera details out of a photo's EXIF. Returns empties rather than throwing:
 * plenty of the library has no EXIF at all (Lightroom exports can strip it),
 * and a missing block is normal, not an error.
 */
export async function readExif(original: Buffer): Promise<PhotoExif> {
  let parsed;
  try {
    const { exif } = await sharp(original).metadata();
    if (!exif) return EMPTY;
    parsed = exifReader(exif);
  } catch (error) {
    console.error("EXIF unreadable:", error);
    return EMPTY;
  }

  const make = clean(parsed?.Image?.Make) ?? "";
  const model = clean(parsed?.Image?.Model) ?? "";
  const device = [make, model].filter(Boolean).join(" ").trim();
  const scanner = device ? isScanner(device) : false;

  const settings = {
    aperture: parsed?.Photo?.FNumber,
    shutter: formatShutter(parsed?.Photo?.ExposureTime),
    iso: parsed?.Photo?.ISOSpeedRatings,
    focalLength: parsed?.Photo?.FocalLength,
  };
  const hasSettings = Object.values(settings).some((value) => value !== undefined);

  return {
    // a scanner is not the camera, so leave it to be typed in by hand
    camera: scanner || !device ? null : device,
    lens: clean(parsed?.Photo?.LensModel),
    takenAt: parsed?.Photo?.DateTimeOriginal ?? null,
    settings: hasSettings ? settings : null,
    mediumHint: scanner ? "film" : device ? "digital" : null,
  };
}
