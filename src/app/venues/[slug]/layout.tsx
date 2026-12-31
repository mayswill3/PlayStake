import type { Metadata } from 'next';
import { Krona_One, Outfit } from 'next/font/google';
import './venue.css';

const outfit = Outfit({ subsets: ['latin'], weight: ['400', '500', '600', '700'], display: 'swap', variable: '--font-outfit' });
const krona = Krona_One({ subsets: ['latin'], weight: '400', display: 'swap', variable: '--font-krona' });

// Kept out of search until the venue has agreed to be listed.
export const metadata: Metadata = { robots: { index: false, follow: false } };

export default function VenueLayout({ children }: { children: React.ReactNode }) {
  return <div className={`vt ${outfit.variable} ${krona.variable}`}>{children}</div>;
}
