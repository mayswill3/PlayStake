import Link from 'next/link';
import type { Crumb } from '@/lib/esports/structured-data';
import { serializeJsonLd } from '@/lib/esports/structured-data';

/** Visible breadcrumb trail; the last crumb is the current page. */
export function Breadcrumbs({ crumbs }: { crumbs: Crumb[] }) {
  return (
    <nav aria-label="Breadcrumb" className="mb-4">
      <ol className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-ps-muted dark:text-ps-muted-on-dark">
        {crumbs.map((crumb, index) => {
          const current = index === crumbs.length - 1;
          return (
            <li key={crumb.path} className="flex items-center gap-2">
              {index > 0 && <span aria-hidden="true">/</span>}
              {current ? (
                <span aria-current="page" className="font-semibold text-ps-text dark:text-ps-text-on-dark">
                  {crumb.name}
                </span>
              ) : (
                <Link href={crumb.path} className="hover:text-ps-lime-strong hover:underline dark:hover:text-ps-lime">
                  {crumb.name}
                </Link>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

export function JsonLd({ data }: { data: unknown }) {
  return (
    <script
      type="application/ld+json"
      // Built from our own records; serializeJsonLd escapes "<" so it can't close the tag.
      dangerouslySetInnerHTML={{ __html: serializeJsonLd(data) }}
    />
  );
}

/**
 * The responsible-gambling notice at the foot of every esports page, in the
 * site's existing wording.
 */
export function EsportsNotice() {
  return (
    <aside
      aria-label="Responsible gambling"
      className="mt-8 rounded-xl border border-[var(--ps-border-light)] bg-ps-paper-elevated/60 p-4 text-xs leading-6 text-ps-muted dark:border-[var(--ps-border-dark)] dark:bg-ps-ink-3/60 dark:text-ps-muted-on-dark"
    >
      <p>
        <strong className="text-ps-text dark:text-ps-text-on-dark">21+ only.</strong> PlayStake is in a test
        beta. No real-money wagering takes place yet. Terms apply.
      </p>
      <p>
        <Link href="/faq#tools" className="font-semibold underline-offset-2 hover:underline">
          Safer Gambling
        </Link>
        {' · '}
        <Link href="/terms" className="font-semibold underline-offset-2 hover:underline">
          Terms
        </Link>
        {' · '}
        <a
          href="https://www.begambleaware.org"
          target="_blank"
          rel="noopener noreferrer"
          className="font-semibold underline-offset-2 hover:underline"
        >
          BeGambleAware ↗
        </a>
      </p>
      <p>Need help now? GamCare is free and confidential on 0808 8020 133.</p>
      <p className="mt-2">
        Event information comes from the sources listed on each event and may change. PlayStake is not
        affiliated with the games&apos; publishers or the tournament organisers.
      </p>
    </aside>
  );
}
