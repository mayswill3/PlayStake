import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { unsubscribeFromBeta } from '@/lib/beta/list';
import { errorResponse } from '@/lib/errors';

const tokenSchema = z.uuid();

/**
 * POST /api/beta-signup/unsubscribe?token=… — stop all beta email.
 *
 * Two callers: the button on /beta/unsubscribe (token in the query or a JSON
 * body), and mail providers doing a one-click unsubscribe (RFC 8058), which
 * POST "List-Unsubscribe=One-Click" as a form to the URL in the email's
 * List-Unsubscribe header. There's deliberately no GET: link scanners open
 * links in emails, and they mustn't unsubscribe anyone.
 *
 * Answers the same way whether or not the token was already used.
 */
export async function POST(request: NextRequest) {
  try {
    let token: unknown = request.nextUrl.searchParams.get('token');
    if (!token && request.headers.get('content-type')?.includes('application/json')) {
      const body = await request.json().catch(() => ({}));
      token = (body as { token?: unknown }).token;
    }

    const parsed = tokenSchema.safeParse(token);
    if (!parsed.success) {
      return NextResponse.json({ error: 'This unsubscribe link is not valid.' }, { status: 400 });
    }

    await unsubscribeFromBeta(parsed.data);
    return NextResponse.json({ message: "You're unsubscribed. We won't send you any more beta emails." });
  } catch (error) {
    return errorResponse(error);
  }
}
