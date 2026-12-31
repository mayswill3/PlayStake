import Link from 'next/link';

export function VenueMark({ name }: { name: string }) {
  return <span className="vt-mark">{name}</span>;
}

export function VenueHeader({ slug, name, children }: { slug: string; name: string; children?: React.ReactNode }) {
  return (
    <header className="vt-header">
      <Link href={`/venues/${slug}`} aria-label={`${name} tournaments`}>
        <VenueMark name={name} />
      </Link>
      {children && <nav className="vt-header-links">{children}</nav>}
    </header>
  );
}

export function VenueFooter({ address }: { address: string | null }) {
  return (
    <footer className="vt-footer">
      {address && <p>{address}</p>}
      <p>
        Powered by PlayStake. <Link href="/privacy">Privacy</Link>
      </p>
    </footer>
  );
}
