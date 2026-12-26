import { NextResponse } from "next/server";
import {
  getPrintBoard,
  getPrintPhotos,
  savePrintBoard,
} from "../../../../util/db/prints";
import { getCookie, verifyToken } from "../../../../util/auth";

function unauthorized(req: Request) {
  const token = getCookie(req, "auth-token");
  return !token || !verifyToken(token);
}

/** The photos worth printing and the saved ranking. saved is null without the table. */
export async function GET(req: Request) {
  if (unauthorized(req)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const [photos, saved] = await Promise.all([getPrintPhotos(), getPrintBoard()]);
    return NextResponse.json({ photos, saved });
  } catch (error) {
    console.error("Error loading print board:", error);
    return NextResponse.json({ error: "Failed to load the print board" }, { status: 500 });
  }
}

const isIds = (value: any) => Array.isArray(value) && value.every(Number.isInteger);

const isTier = (tier: any) =>
  typeof tier?.id === "string" &&
  typeof tier.name === "string" &&
  isIds(tier.photos) &&
  isIds(tier.portraits);

const isFrame = (frame: any) => frame === undefined || (frame?.width > 0 && frame.height > 0);

const isSettings = (settings: any) =>
  settings?.longEdge > 0 &&
  settings.mat >= 0 &&
  typeof settings.owned === "boolean" &&
  isFrame(settings.frame);

const isBoard = (board: any) =>
  Array.isArray(board?.tiers) &&
  board.tiers.length > 0 &&
  board.tiers.every(isTier) &&
  board.settings !== null &&
  typeof board.settings === "object" &&
  Object.values(board.settings).every(isSettings);

/** Replace the whole board, unless it was saved elsewhere since `version`. */
export async function PUT(req: Request) {
  if (unauthorized(req)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const { board, version } = await req.json();
    if (!isBoard(board) || !Number.isInteger(version)) {
      return NextResponse.json({ error: "That is not a print board" }, { status: 400 });
    }

    const next = await savePrintBoard(board, version);
    if (next === null) {
      return NextResponse.json({ error: "The board changed somewhere else" }, { status: 409 });
    }
    return NextResponse.json({ version: next });
  } catch (error) {
    console.error("Error saving print board:", error);
    return NextResponse.json({ error: "Failed to save the print board" }, { status: 500 });
  }
}
