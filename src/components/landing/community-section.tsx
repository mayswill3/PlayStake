import { Swords, Bell, Eye, MessageCircle } from 'lucide-react';
import { EyebrowPill, GlowCard, IconTile } from '@/components/ui/playstake';

// Only features that exist today. Add a card when a feature ships, not before.
const FEATURES = [
  {
    icon: <Swords size={24} strokeWidth={1.5} />,
    title: 'Live Challenges',
    description: 'Find a player streaming your game on Kick and send a challenge.',
  },
  {
    icon: <Bell size={24} strokeWidth={1.5} />,
    title: 'Follow Players',
    description: 'Follow the players you rate and get an alert when they go live.',
  },
  {
    icon: <Eye size={24} strokeWidth={1.5} />,
    title: 'Watch Live',
    description: 'Spectate refereed matches, with both players and the referee live on Kick.',
  },
  {
    icon: <MessageCircle size={24} strokeWidth={1.5} />,
    title: 'Match Chat & Voice',
    description: 'Built-in voice for both players and the referee, plus live chat for spectators.',
  },
] as const;

export function CommunitySection() {
  return (
    <section id="community" className="py-16 lg:py-24 bg-ps-paper dark:bg-ps-ink">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        {/* Header */}
        <div className="text-center mb-10">
          <EyebrowPill label="COMMUNITY" className="mb-3" />
          <h2 className="font-display text-3xl sm:text-4xl font-extrabold tracking-tight text-ps-text dark:text-ps-text-on-dark">
            Built for Players,{' '}
            <span className="block ps-gradient-text">By Players.</span>
          </h2>
          <p className="mt-3 text-ps-muted dark:text-ps-muted-on-dark max-w-lg mx-auto">
            Find your rivals, follow their streams and watch the matches live.
          </p>
        </div>

        {/* Feature cards — 4-column on lg, 2-column on sm */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {FEATURES.map(({ icon, title, description }) => (
            <GlowCard key={title} padding="md" glow="subtle" className="flex flex-col items-center text-center">
              <IconTile icon={icon} size="sm" className="mb-3" />
              <h3 className="font-display text-sm font-bold text-ps-text dark:text-ps-text-on-dark mb-1.5">{title}</h3>
              <p className="text-xs text-ps-muted dark:text-ps-muted-on-dark leading-relaxed">{description}</p>
            </GlowCard>
          ))}
        </div>
      </div>
    </section>
  );
}
