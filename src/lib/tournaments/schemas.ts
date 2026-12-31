import { z } from "zod";
import { MAX_PLAYERS, MIN_PLAYERS } from "./rounds";

// Shown on a big screen in public, so letters, numbers and simple punctuation
// only: no links, emoji or invisible characters.
export const playerNameSchema = z
  .string()
  .trim()
  .min(2, "Use at least 2 characters")
  .max(20, "Use at most 20 characters")
  .regex(/^[\p{L}\p{N}][\p{L}\p{M}\p{N} '_-]*$/u, "Use letters, numbers, spaces, hyphens and apostrophes only");

const fullName = z
  .string()
  .trim()
  .min(2, "Enter your name")
  .max(80, "Use at most 80 characters")
  .regex(/^[\p{L}\p{M} '.-]+$/u, "Use letters only");

const confirmAdult = z.literal(true, { message: "You must be 18 or over to play" });

export const tournamentSignupSchema = z.union([
  z.object({ useAccount: z.literal(true), playerName: playerNameSchema, confirmAdult }),
  z.object({
    useAccount: z.literal(false).optional(),
    playerName: playerNameSchema,
    fullName,
    email: z.string().trim().toLowerCase().max(255).email("Enter a valid email address"),
    confirmAdult,
  }),
]);

export const tournamentLeaveSchema = z.object({ token: z.string().regex(/^[0-9a-f]{48}$/) });

const optionalText = (max: number) =>
  z.string().trim().max(max, `Use at most ${max} characters`).transform((v) => v || null).nullable().optional();

export const tournamentDetailsSchema = z.object({
  title: z.string().trim().min(3, "Enter a title").max(80, "Use at most 80 characters"),
  game: z.string().trim().min(2, "Enter the game").max(60, "Use at most 60 characters"),
  prize: optionalText(120),
  details: optionalText(600),
  /** London time, as a datetime-local field gives it. */
  startsAt: z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/, "Choose a date and time"),
  maxPlayers: z.number().int().min(MIN_PLAYERS).max(MAX_PLAYERS, `At most ${MAX_PLAYERS} players`),
});

const id = z.string().uuid();
const score = z.number().int().min(0).max(99);

/** Everything the control desk can do to one tournament. */
export const tournamentActionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("update"), details: tournamentDetailsSchema }),
  z.object({ action: z.literal("cancel") }),
  z.object({ action: z.literal("add-player"), playerName: playerNameSchema }),
  z.object({ action: z.literal("rename-player"), playerId: id, playerName: playerNameSchema }),
  z.object({ action: z.literal("remove-player"), playerId: id }),
  z.object({ action: z.literal("check-in"), playerId: id, here: z.boolean() }),
  z.object({ action: z.literal("start"), who: z.enum(["everyone", "checked-in"]) }),
  z.object({ action: z.literal("undo-draw") }),
  z.object({ action: z.literal("call"), matchId: id, station: optionalText(20), called: z.boolean() }),
  z.object({
    action: z.literal("result"),
    matchId: id,
    scoreA: score,
    scoreB: score,
    pensA: score.nullable().optional(),
    pensB: score.nullable().optional(),
    /** Set when changing a result that's already in. */
    correcting: z.boolean().optional(),
  }),
  z.object({ action: z.literal("walkover"), matchId: id, winnerId: id, correcting: z.boolean().optional() }),
  z.object({ action: z.literal("clear-result"), matchId: id }),
]);

export const venueUpdateSchema = z.object({ published: z.boolean() });
export const venueStaffSchema = z.object({ email: z.string().trim().toLowerCase().email("Enter a valid email address") });

export type TournamentDetails = z.infer<typeof tournamentDetailsSchema>;
export type TournamentAction = z.infer<typeof tournamentActionSchema>;
export type TournamentSignup = z.infer<typeof tournamentSignupSchema>;
