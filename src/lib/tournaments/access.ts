import { UserRole, type User, type Venue } from "../../../generated/prisma/client";
import { prisma } from "@/lib/db/client";
import { validateSession } from "@/lib/auth/session";
import { getSessionToken } from "@/lib/auth/helpers";
import { adminTwoFactorRequired } from "@/lib/middleware/auth";
import { AppError, AuthenticationError, AuthorizationError, NotFoundError } from "@/lib/errors";

/** Can this user run the venue's tournaments? Its staff, and PlayStake admins. */
export async function isVenueStaff(venueId: string, user: User | null | undefined): Promise<boolean> {
  if (!user || user.accountStatus !== "ACTIVE") return false;
  if (user.role === UserRole.ADMIN) return user.twoFactorEnabled || !adminTwoFactorRequired();
  return (await prisma.venueStaff.count({ where: { venueId, userId: user.id } })) > 0;
}

/** A venue anyone may see, or one its own staff may preview. Otherwise a 404. */
export async function getVisibleVenue(slug: string, sessionToken: string | null | undefined) {
  const venue = await prisma.venue.findUnique({ where: { slug } });
  if (!venue) throw new NotFoundError("Venue not found");
  const session = sessionToken ? await validateSession(sessionToken) : null;
  const staff = await isVenueStaff(venue.id, session?.user);
  if (!venue.published && !staff) throw new NotFoundError("Venue not found");
  return { venue, user: session?.user ?? null, staff };
}

export async function requireVenueStaff(
  req: Parameters<typeof getSessionToken>[0],
  slug: string,
): Promise<{ venue: Venue; user: User }> {
  const token = getSessionToken(req);
  const session = token ? await validateSession(token) : null;
  if (!session) throw new AuthenticationError();
  const venue = await prisma.venue.findUnique({ where: { slug } });
  if (!venue) throw new NotFoundError("Venue not found");
  if (!(await isVenueStaff(venue.id, session.user))) {
    if (session.user.role === UserRole.ADMIN && !session.user.twoFactorEnabled) {
      throw new AppError("Turn on two-factor authentication in Settings to use admin tools.", 403, "ADMIN_2FA_REQUIRED");
    }
    throw new AuthorizationError("You don't have access to this venue");
  }
  return { venue, user: session.user };
}
