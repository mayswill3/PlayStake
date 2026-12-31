import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { NotFoundError } from "@/lib/errors";
import { getVisibleVenue } from "./access";
import { getSnapshot } from "./views";

async function orNotFound<T>(work: Promise<T>): Promise<T> {
  try {
    return await work;
  } catch (error) {
    if (error instanceof NotFoundError) notFound();
    throw error;
  }
}

/** For server pages: the venue and who's looking, or a 404. */
export async function loadVenue(slug: string) {
  const token = (await cookies()).get("playstake_session")?.value;
  return orNotFound(getVisibleVenue(slug, token));
}

export async function loadTournament(slug: string, tournament: string) {
  const viewer = await loadVenue(slug);
  return { ...viewer, snapshot: await orNotFound(getSnapshot(viewer.venue, tournament)) };
}

/** For control-desk pages: sends signed-out visitors to log in first. */
export async function loadVenueForStaff(slug: string, path: string) {
  if (!(await cookies()).get("playstake_session")) redirect(`/login?next=${encodeURIComponent(path)}`);
  const viewer = await loadVenue(slug);
  if (!viewer.user) redirect(`/login?next=${encodeURIComponent(path)}`);
  if (!viewer.staff) notFound();
  return viewer;
}
