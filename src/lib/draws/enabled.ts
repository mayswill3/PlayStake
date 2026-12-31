// =============================================================================
// PlayStake — Is the weekly prize draw switched on?
// =============================================================================
// Off until the terms have had their legal review and GAMSTOP checking is
// settled (docs/weekly-draw-legal-review.md).
//
// While it's off: /weekly-draw is a 404, the homepage card and dashboard notice
// don't show, nobody can enter or start a prize match, admins can't run a draw
// or make a prize match, the worker creates and runs no draws, and the beta
// wording doesn't mention prizes. The worker still brings any match already
// under way up to date, so switching it off is safe at any time.
//
// To switch on: set WEEKLY_DRAW_ENABLED to true and deploy. The website and the
// worker build from the same commit, so they always agree. Also remove the
// "Draft: not yet reviewed" box from src/app/weekly-draw/page.tsx.
// =============================================================================

export const WEEKLY_DRAW_ENABLED: boolean = false;
