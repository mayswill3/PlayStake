'use client';

import { FollowingList } from '@/components/follows/FollowingList';
import { useState, useEffect } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  Hash,
  TrendingUp,
  PoundSterling,
  Activity,
  Plus,
  List,
  Gamepad2,
  ChevronRight,
  ArrowRight,
  Trophy,
  Swords,
  ShieldCheck,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { FadeIn } from '@/components/ui/FadeIn';
import { SkeletonCard, SkeletonTableRow } from '@/components/ui/Skeleton';
import { StatusPill } from '@/components/ui/playstake/StatusPill';
import { PSButton } from '@/components/ui/playstake/PSButton';
import { GlowCard } from '@/components/ui/playstake/GlowCard';
import { IconTile } from '@/components/ui/playstake/IconTile';
import { useToast } from '@/components/ui/Toast';
import { LiveNowRail } from '@/components/kick/LiveNowRail';
import { LiveMatchesCarousel } from '@/components/matches/LiveMatchesCarousel';
import { GoLiveBanner } from '@/components/kick/GoLiveBanner';
import { DrawMatchesNotice } from '@/components/draws/DrawMatchesNotice';
import { WEEKLY_DRAW_ENABLED } from '@/lib/draws/enabled';
import { useAuthLayout } from '@/hooks/useAuthLayout';
import { ResolvesIn } from '@/components/bets/ResolvesIn';
import { formatCents, formatPercent, formatDate } from '@/lib/utils/format';

interface DashboardStats {
  totalBets: number;
  wins: number;
  losses: number;
  draws: number;
  winRate: number;
  totalWagered: number;
  totalWon: number;
  totalLost: number;
  netProfit: number;
  activeBets: number;
}

interface RecentBet {
  id: string;
  gameName: string;
  opponent: { displayName: string } | null;
  amount: number;
  status: string;
  outcome: string | null;
  myRole: string;
  netResult: number | null;
  createdAt: string;
  /** When escrow is due to release; null unless the bet is on that clock. */
  resolvesAt: string | null;
}

/** While a recent bet is counting down to payout, refresh so it flips to settled. */
const RESOLVING_REFRESH_MS = 15_000;

type PillStatus = 'live' | 'waiting' | 'completed' | 'disputed' | 'settled' | 'expired';

function mapBetStatusToPill(status: string): PillStatus {
  switch (status) {
    case 'OPEN':
    case 'PENDING':
    case 'PENDING_CONSENT':
      return 'waiting';
    case 'MATCHED':
    case 'RESULT_REPORTED':
      return 'live';
    case 'SETTLED':
      return 'settled';
    case 'DISPUTED':
      return 'disputed';
    case 'CANCELLED':
    case 'VOIDED':
    case 'EXPIRED':
      return 'expired';
    default:
      return 'waiting';
  }
}

const QUICK_PLAY_GAMES = [
  { name: 'EA SPORTS FC 27', description: 'Head-to-head friendly, refereed', href: '/games/ea-sports-fc-27', icon: Trophy },
  { name: 'Tekken 8', description: 'First-to-3 set, refereed', href: '/games/tekken-8', icon: Swords },
];

function timeOfDay(): string {
  const hour = new Date().getHours();
  if (hour < 12) return 'morning';
  if (hour < 17) return 'afternoon';
  return 'evening';
}

const KICK_STATUS_MESSAGES: Record<string, { type: 'success' | 'error' | 'info'; message: string }> = {
  linked: { type: 'success', message: 'Kick channel connected.' },
  denied: { type: 'info', message: 'Kick connection was cancelled.' },
  invalid: { type: 'error', message: 'Kick connection failed: invalid request. Please try again.' },
  already_linked: { type: 'error', message: 'That Kick channel is already linked to another account.' },
  failed: { type: 'error', message: 'Could not connect your Kick channel. Please try again.' },
};

export default function DashboardPage() {
  const { user } = useAuthLayout();
  const { toast } = useToast();
  const router = useRouter();
  const searchParams = useSearchParams();
  const [stats, setStats] = useState<DashboardStats | null>(null);
  const [recentBets, setRecentBets] = useState<RecentBet[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [kycStatus, setKycStatus] = useState<string | null>(null);

  // Surface feedback from the Kick OAuth callback redirect (/dashboard?kick=...)
  // then strip the param so it doesn't re-fire on refresh.
  useEffect(() => {
    const kick = searchParams.get('kick');
    if (!kick) return;
    const feedback = KICK_STATUS_MESSAGES[kick];
    if (feedback) toast(feedback.type, feedback.message);
    router.replace('/dashboard');
  }, [searchParams, toast, router]);

  // New players land here straight after signing up; point them at the
  // verification they need before any money can move.
  useEffect(() => {
    fetch('/api/kyc', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data) setKycStatus(data.kycStatus as string);
      })
      .catch(() => {
        /* the money paths enforce this server-side regardless */
      });
  }, []);

  useEffect(() => {
    Promise.all([
      fetch('/api/dashboard/stats').then((r) => (r.ok ? r.json() : null)),
      fetch('/api/bets?limit=5').then((r) => (r.ok ? r.json() : null)),
    ])
      .then(([statsData, betsData]) => {
        if (statsData) setStats(statsData);
        if (betsData) setRecentBets(betsData.data || []);
      })
      .catch(() => setError('Failed to load dashboard data.'))
      .finally(() => setLoading(false));
  }, []);

  const resolving = recentBets.some((bet) => bet.resolvesAt !== null);
  useEffect(() => {
    if (!resolving) return;
    const timer = window.setInterval(() => {
      fetch('/api/bets?limit=5', { cache: 'no-store' })
        .then((r) => (r.ok ? r.json() : null))
        .then((data) => {
          if (data) setRecentBets(data.data || []);
        })
        .catch(() => {
          /* the next tick retries */
        });
    }, RESOLVING_REFRESH_MS);
    return () => window.clearInterval(timer);
  }, [resolving]);

  if (loading) {
    return (
      <div className="max-w-6xl mx-auto space-y-6">
        <div>
          <div className="h-8 w-64 bg-ps-paper-elevated dark:bg-ps-ink-2 rounded-[var(--ps-radius-md)] animate-pulse" />
          <div className="h-4 w-72 bg-ps-paper-elevated dark:bg-ps-ink-2 rounded-[var(--ps-radius-md)] animate-pulse mt-2" />
        </div>
        <div className="h-48 bg-ps-paper-elevated dark:bg-ps-ink-2 rounded-[var(--ps-radius-lg)] animate-pulse" />
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {Array.from({ length: 4 }, (_, i) => <SkeletonCard key={i} />)}
        </div>
        <div className="rounded-[var(--ps-radius-lg)] border border-[var(--ps-border-light)] dark:border-[var(--ps-border-dark)] bg-ps-paper-elevated dark:bg-ps-ink-2 p-6">
          <div className="h-6 w-32 bg-ps-paper dark:bg-ps-ink-3 rounded-[var(--ps-radius-md)] animate-pulse mb-4" />
          {/* Rows need a table around them, or the HTML is invalid and React warns. */}
          <table className="w-full" aria-hidden="true">
            <tbody>{Array.from({ length: 5 }, (_, i) => <SkeletonTableRow key={i} cols={4} />)}</tbody>
          </table>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="p-4 rounded-[var(--ps-radius-md)] bg-ps-error/10 border border-ps-error/25 text-ps-error text-sm">
        {error}
      </div>
    );
  }

  const isProfitPositive = (stats?.netProfit ?? 0) > 0;
  const isProfitNegative = (stats?.netProfit ?? 0) < 0;

  return (
    <FadeIn>
      <div className="max-w-7xl mx-auto space-y-6">
        {/* Greeting header */}
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-ps-text dark:text-ps-text-on-dark">
            Good {timeOfDay()}, {user?.displayName || 'Player'}
          </h1>
          <p className="text-sm text-ps-muted dark:text-ps-muted-on-dark mt-1">
            Your betting overview and quick actions
          </p>
        </div>

        {kycStatus && kycStatus !== 'VERIFIED' && (
          <Link
            href="/verification"
            className="flex items-start gap-3 p-4 rounded-[var(--ps-radius-md)] bg-ps-warning/10 border border-ps-warning/25 hover:border-ps-warning/50 transition-colors"
          >
            <ShieldCheck className="h-5 w-5 shrink-0 text-ps-warning" />
            <div className="text-sm">
              <p className="font-mono text-ps-warning">
                {kycStatus === 'PENDING'
                  ? 'Identity verification under review'
                  : kycStatus === 'REJECTED'
                    ? 'Identity verification needs another look'
                    : 'Verify your identity to start staking'}
              </p>
              <p className="text-ps-muted dark:text-ps-muted-on-dark mt-0.5">
                {kycStatus === 'PENDING'
                  ? 'We will email you as soon as a reviewer has checked your documents.'
                  : 'Deposits and withdrawals stay locked until your identity is verified.'}
              </p>
            </div>
          </Link>
        )}

        {/* Drawn (or admin-picked) prize matches waiting to be played. */}
        {WEEKLY_DRAW_ENABLED && <DrawMatchesNotice />}

        {/* Prominent Go Live entry point — the sidebar card is easy to miss. */}
        <GoLiveBanner />

        {/* Hero slideshow of refereed stream matches — hidden when none are live. */}
        <LiveMatchesCarousel />

        <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_320px] gap-6">
          {/* Main column */}
          <div className="space-y-6 min-w-0">
            {/* Play Now section */}
            <PlayNowSection />

            {/* Stat cards */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              <StatCard
                label="Total Bets"
                value={String(stats?.totalBets ?? 0)}
                subtext="All time"
                icon={Hash}
                accent="neutral"
              />
              <StatCard
                label="Win Rate"
                value={stats ? formatPercent(stats.winRate) : '0%'}
                subtext={stats ? `${stats.wins}W / ${stats.losses}L / ${stats.draws}D` : undefined}
                icon={TrendingUp}
                accent="neutral"
              />
              <StatCard
                label="Net Profit"
                value={formatCents(stats?.netProfit ?? 0)}
                subtext={stats?.totalWagered ? `of ${formatCents(stats.totalWagered)} wagered` : undefined}
                icon={PoundSterling}
                accent={isProfitPositive ? 'positive' : isProfitNegative ? 'negative' : 'neutral'}
              />
              <StatCard
                label="Active Bets"
                value={String(stats?.activeBets ?? 0)}
                subtext={stats?.activeBets ? 'In progress' : 'None active'}
                icon={Activity}
                accent="neutral"
              />
            </div>

            {/* Action buttons */}
            <div className="flex flex-wrap gap-3">
              <Link href="/wallet/deposit">
                <PSButton variant="primary" icon={<Plus size={16} />}>
                  Deposit Funds
                </PSButton>
              </Link>
              <Link href="/bets">
                <PSButton variant="secondary" icon={<List size={16} />}>
                  View All Bets
                </PSButton>
              </Link>
            </div>

            {/* Recent bets */}
            <RecentBetsSection bets={recentBets} />
          </div>

          {/* Right rail */}
          <aside className="space-y-6">
            <LiveNowRail />
            <FollowingList compact />
          </aside>
        </div>
      </div>
    </FadeIn>
  );
}

// ---------------------------------------------------------------------------
// Play Now Section
// ---------------------------------------------------------------------------

function PlayNowSection() {
  return (
    <section
      className="rounded-[var(--ps-radius-lg)] border border-[var(--ps-border-light)] dark:border-[var(--ps-border-dark)] bg-ps-paper-elevated dark:bg-ps-ink-2 p-5 lg:p-6"
      style={{ borderTopWidth: '2px', borderTopColor: 'var(--ps-lime)' }}
    >
      <div className="flex items-center justify-between mb-5">
        <div>
          <h2 className="text-lg font-display font-semibold text-ps-text dark:text-ps-text-on-dark flex items-center gap-2">
            <Gamepad2 size={20} className="text-ps-lime" />
            Ready to play?
          </h2>
          <p className="text-sm text-ps-muted dark:text-ps-muted-on-dark mt-0.5">
            Go live on Kick with your game, or challenge a live player
          </p>
        </div>
        <Link
          href="/watch"
          className="hidden sm:inline-flex items-center gap-1 text-sm text-ps-lime font-semibold hover:gap-2 transition-all"
        >
          Find a live player
          <ChevronRight size={14} />
        </Link>
      </div>

      {/* Mobile: horizontal scroll; Desktop: 4-col grid */}
      <div className="flex overflow-x-auto gap-3 pb-2 snap-x snap-mandatory lg:grid lg:grid-cols-4 lg:gap-3 lg:pb-0 lg:overflow-visible">
        {QUICK_PLAY_GAMES.map((game) => (
          <QuickPlayCard key={game.href} {...game} />
        ))}
      </div>

      <Link
        href="/watch"
        className="sm:hidden mt-4 inline-flex items-center gap-1 text-sm text-ps-lime font-semibold"
      >
        Find a live player
        <ChevronRight size={14} />
      </Link>
    </section>
  );
}

interface QuickPlayCardProps {
  name: string;
  description: string;
  href: string;
  icon: LucideIcon;
}

function QuickPlayCard({ name, description, href, icon: Icon }: QuickPlayCardProps) {
  return (
    <Link
      href={href}
      className="group snap-start min-w-[200px] lg:min-w-0 flex flex-col gap-3 p-4 rounded-[var(--ps-radius-lg)] border border-[var(--ps-border-light)] dark:border-[var(--ps-border-dark)] bg-ps-paper dark:bg-ps-ink hover:border-ps-lime/40 hover:-translate-y-0.5 transition-all"
    >
      <IconTile icon={<Icon className="h-full w-full" />} size="sm" />
      <div className="flex-1">
        <p className="font-semibold text-ps-text dark:text-ps-text-on-dark text-sm">{name}</p>
        <p className="text-xs text-ps-muted dark:text-ps-muted-on-dark mt-0.5">{description}</p>
      </div>
      <div className="border-t border-[var(--ps-border-light)] dark:border-[var(--ps-border-dark)] pt-3">
        <span className="inline-flex items-center gap-1 text-sm font-semibold text-ps-lime group-hover:gap-2 transition-all">
          Play Now
          <ArrowRight size={14} />
        </span>
      </div>
    </Link>
  );
}

// ---------------------------------------------------------------------------
// Stat Card
// ---------------------------------------------------------------------------

interface StatCardProps {
  label: string;
  value: string;
  subtext?: string;
  icon: LucideIcon;
  accent: 'neutral' | 'positive' | 'negative';
}

function StatCard({ label, value, subtext, icon: Icon, accent }: StatCardProps) {
  const accentStyles = {
    neutral: {
      border: 'border-[var(--ps-border-light)] dark:border-[var(--ps-border-dark)]',
      iconBg: 'bg-ps-paper-elevated dark:bg-ps-ink-2',
      iconColor: 'text-ps-muted dark:text-ps-muted-on-dark',
      valueColor: 'text-ps-text dark:text-ps-text-on-dark',
    },
    positive: {
      border: 'border-ps-lime/30',
      iconBg: 'bg-ps-lime/10',
      iconColor: 'text-ps-lime',
      valueColor: 'text-ps-lime',
    },
    negative: {
      border: 'border-ps-error/30',
      iconBg: 'bg-ps-error/10',
      iconColor: 'text-ps-error',
      valueColor: 'text-ps-error',
    },
  }[accent];

  return (
    <div className={`rounded-[var(--ps-radius-lg)] border ${accentStyles.border} bg-ps-paper-elevated dark:bg-ps-ink-2 p-5 transition-colors hover:border-ps-lime/20`}>
      <div className="flex items-start justify-between mb-3">
        <p className="text-xs font-semibold text-ps-muted dark:text-ps-muted-on-dark uppercase tracking-wider">
          {label}
        </p>
        <div className={`h-8 w-8 rounded-[var(--ps-radius-md)] flex items-center justify-center ${accentStyles.iconBg} ${accentStyles.iconColor}`}>
          <Icon size={15} strokeWidth={2.5} />
        </div>
      </div>
      <p className={`font-display text-2xl font-bold tabular-nums ${accentStyles.valueColor}`}>
        {value}
      </p>
      {subtext && (
        <p className="text-xs text-ps-muted dark:text-ps-muted-on-dark mt-1">{subtext}</p>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Recent Bets Section
// ---------------------------------------------------------------------------

function RecentBetsSection({ bets }: { bets: RecentBet[] }) {
  if (bets.length === 0) {
    return (
      <div className="rounded-[var(--ps-radius-lg)] border border-[var(--ps-border-light)] dark:border-[var(--ps-border-dark)] bg-ps-paper-elevated dark:bg-ps-ink-2 p-6">
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-base font-display font-semibold text-ps-text dark:text-ps-text-on-dark">Recent Bets</h2>
        </div>
        <div className="py-12 text-center">
          <div className="inline-flex h-12 w-12 items-center justify-center rounded-[var(--ps-radius-lg)] bg-ps-paper dark:bg-ps-ink-3 text-ps-muted dark:text-ps-muted-on-dark mb-3">
            <Gamepad2 size={24} />
          </div>
          <p className="text-sm font-medium text-ps-text dark:text-ps-text-on-dark">No bets yet</p>
          <p className="text-xs text-ps-muted dark:text-ps-muted-on-dark mt-1">
            Challenge a live player to your first match
          </p>
          <Link href="/watch" className="inline-block mt-4">
            <PSButton variant="primary" icon={<Gamepad2 size={15} />}>
              Find a live player
            </PSButton>
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="rounded-[var(--ps-radius-lg)] border border-[var(--ps-border-light)] dark:border-[var(--ps-border-dark)] bg-ps-paper-elevated dark:bg-ps-ink-2 p-6">
      <div className="flex items-center justify-between mb-4">
        <h2 className="text-base font-display font-semibold text-ps-text dark:text-ps-text-on-dark">Recent Bets</h2>
        <Link
          href="/bets"
          className="text-sm text-ps-lime font-semibold hover:underline"
        >
          View all
        </Link>
      </div>

      <div className="space-y-2">
        {bets.map((bet) => (
          <BetRow key={bet.id} bet={bet} />
        ))}
      </div>
    </div>
  );
}

function BetRow({ bet }: { bet: RecentBet }) {
  const isWin = bet.netResult !== null && bet.netResult > 0;
  const isLoss = bet.netResult !== null && bet.netResult < 0;
  const isVoided = bet.status === 'VOIDED' || bet.status === 'CANCELLED';

  let borderClass = 'border-l-[var(--ps-border-light)] dark:border-l-[var(--ps-border-dark)]';
  if (isVoided) borderClass = 'border-l-ps-muted dark:border-l-ps-muted-on-dark';
  else if (isWin) borderClass = 'border-l-ps-lime';
  else if (isLoss) borderClass = 'border-l-ps-error';

  return (
    <Link
      href={`/bets/${bet.id}`}
      className={`flex items-center justify-between p-3 pl-4 rounded-[var(--ps-radius-md)] border-l-2 ${borderClass} hover:bg-ps-paper dark:hover:bg-ps-ink-3 transition-colors`}
    >
      <div className="flex items-center gap-3 min-w-0">
        <div className="min-w-0">
          <p className="text-sm font-semibold text-ps-text dark:text-ps-text-on-dark truncate">{bet.gameName}</p>
          <p className="text-xs text-ps-muted dark:text-ps-muted-on-dark mt-0.5">
            vs {bet.opponent?.displayName ?? 'Awaiting opponent'} · {formatDate(bet.createdAt)}
          </p>
        </div>
      </div>
      <div className="flex items-center gap-3 shrink-0">
        <div className="flex flex-col items-end gap-1">
          <StatusPill status={mapBetStatusToPill(bet.status)} label={bet.status.replace(/_/g, ' ')} />
          {bet.resolvesAt && <ResolvesIn at={bet.resolvesAt} />}
        </div>
        <div className="text-right">
          <p className="text-sm font-semibold tabular-nums text-ps-text dark:text-ps-text-on-dark">
            {formatCents(bet.amount)}
          </p>
          {bet.netResult !== null && (
            <p
              className={`text-xs font-semibold tabular-nums ${
                bet.netResult > 0
                  ? 'text-ps-lime'
                  : bet.netResult < 0
                  ? 'text-ps-error'
                  : 'text-ps-muted dark:text-ps-muted-on-dark'
              }`}
            >
              {bet.netResult > 0 ? '+' : ''}{formatCents(bet.netResult)}
            </p>
          )}
        </div>
      </div>
    </Link>
  );
}
