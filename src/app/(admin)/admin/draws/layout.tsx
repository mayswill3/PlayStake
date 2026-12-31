import { WEEKLY_DRAW_ENABLED } from '@/lib/draws/enabled';

/** While the draw is switched off, its admin pages say so instead of loading. */
export default function AdminDrawsLayout({ children }: { children: React.ReactNode }) {
  if (WEEKLY_DRAW_ENABLED) return children;
  return (
    <div className="mx-auto max-w-2xl rounded-xl border border-[var(--ps-border-light)] bg-white p-6 dark:border-[var(--ps-border-dark)] dark:bg-ps-ink-2">
      <h1 className="font-display text-xl font-bold text-ps-text dark:text-ps-text-on-dark">
        The weekly draw is switched off
      </h1>
      <p className="mt-2 text-sm leading-6 text-ps-muted dark:text-ps-muted-on-dark">
        Players can&apos;t see or enter it, no draws run and no prize matches can be made. It&apos;s switched on with a
        code change (WEEKLY_DRAW_ENABLED) once the legal review and GAMSTOP questions are settled.
      </p>
    </div>
  );
}
