// =============================================================================
// PlayStake — Esports event admin
// =============================================================================
// Staff create and edit events by hand at /admin/esports. Every create and
// edit is written to the admin audit log in the same transaction.
//
// Slugs: left empty on create, one is made from the name (with -2, -3 … if
// taken). Left empty on edit, the existing slug is kept, so a published URL
// only changes when someone types a new slug on purpose.
// =============================================================================

import type { Prisma } from "../../../generated/prisma/client";
import { prisma, withTransaction, type TxClient } from "@/lib/db/client";
import { recordAdminAction } from "@/lib/admin/audit";
import { ConflictError, NotFoundError, ValidationError } from "@/lib/errors";
import type { EsportsEventInput } from "@/lib/validation/schemas";
import { isoDay } from "./format";
import { toEventView } from "./queries";
import { slugify, uniqueSlug } from "./slug";
import type { EsportsEventView } from "./types";

interface Actor {
  actorId: string;
  request?: Request | null;
}

const withGame = { game: { select: { slug: true, name: true } } } satisfies Prisma.EsportsEventInclude;

const day = (value: string) => new Date(`${value}T00:00:00Z`);

/** Dates as YYYY-MM-DD, for the admin form. */
export function adminEventJson(event: EsportsEventView) {
  return {
    ...event,
    startDate: isoDay(event.startDate),
    endDate: event.endDate ? isoDay(event.endDate) : null,
    updatedAt: event.updatedAt.toISOString(),
  };
}

export type AdminEsportsEvent = ReturnType<typeof adminEventJson>;

async function gameFor(tx: TxClient, gameSlug: string) {
  const game = await tx.esportsGame.findUnique({ where: { slug: gameSlug } });
  if (!game) {
    throw new ValidationError(
      `The ${gameSlug} game hasn't been set up in this database yet. Run npm run db:seed:esports once.`,
    );
  }
  return game;
}

async function slugInUse(tx: TxClient, gameId: string, slug: string, excludeId?: string): Promise<boolean> {
  const clash = await tx.esportsEvent.findFirst({
    where: { gameId, slug, ...(excludeId ? { id: { not: excludeId } } : {}) },
    select: { id: true },
  });
  return clash !== null;
}

async function slugFromName(tx: TxClient, gameId: string, name: string): Promise<string> {
  const base = slugify(name);
  if (!base) throw new ValidationError("Add a slug: the name has no letters or numbers to make one from");
  const taken = await tx.esportsEvent.findMany({
    where: { gameId, slug: { startsWith: base } },
    select: { slug: true },
  });
  return uniqueSlug(
    base,
    taken.map((row) => row.slug),
  );
}

function eventData(input: EsportsEventInput) {
  return {
    name: input.name,
    startDate: day(input.startDate),
    endDate: input.endDate ? day(input.endDate) : null,
    online: input.online,
    location: input.location,
    organiser: input.organiser,
    prizePool: input.prizePool,
    status: input.status,
    standings: input.standings as Prisma.InputJsonValue,
    recap: input.recap,
    sources: input.sources as Prisma.InputJsonValue,
    published: input.published,
  };
}

/** A unique-slug race between two saves surfaces as a 409, not a 500. */
function rethrowSlugClash(error: unknown): never {
  if ((error as { code?: string }).code === "P2002") {
    throw new ConflictError("Another event for this game already uses that slug");
  }
  throw error;
}

export async function createEsportsEvent(input: EsportsEventInput, actor: Actor): Promise<EsportsEventView> {
  try {
    return await withTransaction(async (tx) => {
      const game = await gameFor(tx, input.gameSlug);
      let slug = input.slug;
      if (slug && (await slugInUse(tx, game.id, slug))) {
        throw new ConflictError(`Another ${game.name} event already uses the slug "${slug}"`);
      }
      slug ??= await slugFromName(tx, game.id, input.name);

      const created = await tx.esportsEvent.create({
        data: { ...eventData(input), gameId: game.id, slug },
        include: withGame,
      });
      await recordAdminAction(
        {
          actorId: actor.actorId,
          action: "esports.event_created",
          targetType: "esports_event",
          targetId: created.id,
          details: { game: game.slug, slug, name: created.name, published: created.published },
          request: actor.request,
        },
        tx,
      );
      return toEventView(created);
    });
  } catch (error) {
    rethrowSlugClash(error);
  }
}

export async function updateEsportsEvent(
  id: string,
  input: EsportsEventInput,
  actor: Actor,
): Promise<EsportsEventView> {
  try {
    return await withTransaction(async (tx) => {
      const before = await tx.esportsEvent.findUnique({ where: { id } });
      if (!before) throw new NotFoundError("Esports event not found");

      const game = await gameFor(tx, input.gameSlug);
      const slug = input.slug ?? before.slug;
      if (await slugInUse(tx, game.id, slug, id)) {
        throw new ConflictError(`Another ${game.name} event already uses the slug "${slug}"`);
      }

      const data = { ...eventData(input), gameId: game.id, slug };
      const updated = await tx.esportsEvent.update({ where: { id }, data, include: withGame });

      const changed = (Object.keys(data) as Array<keyof typeof data>).filter(
        (key) => JSON.stringify(before[key]) !== JSON.stringify(updated[key]),
      );
      await recordAdminAction(
        {
          actorId: actor.actorId,
          action: "esports.event_updated",
          targetType: "esports_event",
          targetId: id,
          details: {
            game: game.slug,
            slug,
            changed,
            ...(before.published !== updated.published ? { published: updated.published } : {}),
            ...(before.slug !== slug ? { previousSlug: before.slug } : {}),
          },
          request: actor.request,
        },
        tx,
      );
      return toEventView(updated);
    });
  } catch (error) {
    rethrowSlugClash(error);
  }
}

/** Every event, newest first, and the games to file them under. */
export async function listEsportsForAdmin() {
  const [games, rows] = await Promise.all([
    prisma.esportsGame.findMany({ select: { slug: true, name: true }, orderBy: { name: "asc" } }),
    prisma.esportsEvent.findMany({ include: withGame, orderBy: [{ startDate: "desc" }, { name: "asc" }] }),
  ]);
  return { games, events: rows.map((row) => adminEventJson(toEventView(row))) };
}

export async function getEsportsEventForAdmin(id: string) {
  const row = await prisma.esportsEvent.findUnique({ where: { id }, include: withGame });
  if (!row) throw new NotFoundError("Esports event not found");
  return adminEventJson(toEventView(row));
}
