import { db } from "./db";
import { TUCKED_AWAY_RATING } from "../../constants/ratings";

export type PrintSettings = {
  /** long edge of a frame in the photo's own shape, in inches inside the wood */
  longEdge: number;
  /** white border between frame and print, in inches; 0 is none */
  mat: number;
  /** already printed; says nothing about how good it is, which is the tier's job */
  owned: boolean;
  /**
   * A frame of a set size, in inches inside the wood. Without one the frame is
   * made to fit the photo, and longEdge decides how big that is.
   */
  frame?: { width: number; height: number };
  /** with a frame: cut the photo to fill it, rather than leave white around it */
  crop?: boolean;
};

export type PrintTier = {
  id: string;
  name: string;
  /** holds the photos that never made the gallery wall; the board opens above it */
  rest?: boolean;
  /** photo ids, best first */
  photos: number[];
  portraits: number[];
};

export type PrintBoard = {
  /** best first */
  tiers: PrintTier[];
  settings: Record<number, PrintSettings>;
};

/**
 * Every photo the gallery can show, best first, plus what its pill says. Okays
 * stay out, as they do there.
 */
export async function getPrintPhotos() {
  return db(
    `SELECT "id", "s3Key", "thumbKey", "originalFilename", "tier", "wallRank",
            "width", "height", "camera", "filmStock", "takenAt"
       FROM "Photo"
      WHERE "tier" >= 1
        AND "rating" IS DISTINCT FROM '${TUCKED_AWAY_RATING}'
      ORDER BY "tier" DESC, "wallRank" ASC NULLS LAST, "rating" IS NOT DISTINCT FROM 'good', "id" ASC`
  );
}

/**
 * Version 0 is a board nobody has saved yet. Null when migration 010 has not
 * been applied to this database.
 */
export async function getPrintBoard(): Promise<{
  version: number;
  board: PrintBoard | null;
} | null> {
  try {
    const [row] = await db(`SELECT "version", "data" FROM "PrintBoard" WHERE "id" = 1`);
    return row ? { version: row.version, board: row.data } : { version: 0, board: null };
  } catch (error: any) {
    if (error?.code === "42P01") return null;
    throw error;
  }
}

/** The new version, or null when someone else saved since `version`. */
export async function savePrintBoard(board: PrintBoard, version: number) {
  const data = JSON.stringify(board);
  const [row] =
    version === 0
      ? await db(
          `INSERT INTO "PrintBoard" ("id", "version", "data") VALUES (1, 1, $1::jsonb)
           ON CONFLICT ("id") DO NOTHING
           RETURNING "version"`,
          [data]
        )
      : await db(
          `UPDATE "PrintBoard"
              SET "version" = "version" + 1, "data" = $1::jsonb, "updatedAt" = NOW()
            WHERE "id" = 1 AND "version" = $2
           RETURNING "version"`,
          [data, version]
        );
  return row ? (row.version as number) : null;
}
