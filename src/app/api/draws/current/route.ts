import { NextRequest, NextResponse } from "next/server";
import { getSessionToken } from "@/lib/auth/helpers";
import { validateSession } from "@/lib/auth/session";
import { errorResponse } from "@/lib/errors";
import { assertWeeklyDrawEnabled } from "@/lib/draws/guard";
import { getDrawPageData } from "@/lib/draws/views";

export const dynamic = "force-dynamic";

/**
 * GET /api/draws/current
 *
 * This week's draw (created on first visit), the latest results, and for a
 * signed-in user their own entry and matches. Includes serverNow so the
 * countdown runs on server time.
 */
export async function GET(request: NextRequest) {
  try {
    assertWeeklyDrawEnabled();
    const token = getSessionToken(request);
    const session = token ? await validateSession(token) : null;
    const data = await getDrawPageData(session?.userId ?? null);
    return NextResponse.json(data, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return errorResponse(error);
  }
}
