import { AppError } from "@/lib/errors";
import { WEEKLY_DRAW_ENABLED } from "./enabled";

export class WeeklyDrawOffError extends AppError {
  constructor() {
    super("The weekly draw isn't available.", 404, "WEEKLY_DRAW_OFF");
    this.name = "WeeklyDrawOffError";
  }
}

/** Throw unless the weekly draw is switched on (see enabled.ts). */
export function assertWeeklyDrawEnabled(): void {
  if (!WEEKLY_DRAW_ENABLED) throw new WeeklyDrawOffError();
}
