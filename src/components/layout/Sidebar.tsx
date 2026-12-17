'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { usePathname } from 'next/navigation';
import {
  LayoutDashboard,
  Wallet,
  Swords,
  Settings,
  Gamepad2,
  Star,
  Users,
  UserPlus,
  Scale,
  ShieldCheck,
  LifeBuoy,
  AlertTriangle,
  Bell,
  ChevronDown,
  Gavel,
  HeartPulse,
  Landmark,
  MessageSquareWarning,
  ScrollText,
  Menu,
  Tv,
  X, Film, Eye, Filter, Trophy, Gift } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { useOpenRefereeCount, usePendingChallengeCount } from '@/components/lobby/ChallengesProvider';
import { KickConnectionCard } from '@/components/kick/KickConnectionCard';
import { PlayerRefereeSidebarCard } from '@/components/referees/PlayerRefereePanel';

interface SidebarProps {
  userRole?: string;
  kycStatus?: string;
}

interface NavItem {
  label: string;
  href: string;
  icon: LucideIcon;
}

// What players use every visit.
const playNav: NavItem[] = [
  { label: 'Home', href: '/dashboard', icon: LayoutDashboard },
  { label: 'Games', href: '/games', icon: Gamepad2 },
  { label: 'Watch Live', href: '/watch', icon: Tv },
  { label: 'Challenges', href: '/challenges', icon: Bell },
  { label: 'My Bets', href: '/bets', icon: Swords },
  { label: 'Wallet', href: '/wallet', icon: Wallet },
];

// Account and occasional pages. Verify ID drops out once the player is verified.
const accountNav: NavItem[] = [
  { label: 'Referee Hub', href: '/referee', icon: Scale },
  { label: 'Safer Gambling', href: '/responsible-play', icon: LifeBuoy },
  { label: 'Verify ID', href: '/verification', icon: ShieldCheck },
  { label: 'Settings', href: '/settings', icon: Settings },
];

const adminNav: NavItem[] = [
  { label: 'Overview', href: '/admin', icon: Star },
  { label: 'Users', href: '/admin/users', icon: Users },
  { label: 'Beta Signups', href: '/admin/beta-signups', icon: UserPlus },
  { label: 'Beta Funnel', href: '/admin/funnel', icon: Filter },
  { label: 'Esports', href: '/admin/esports', icon: Trophy },
  { label: 'Weekly Draw', href: '/admin/draws', icon: Gift },
  { label: 'KYC Review', href: '/admin/kyc', icon: ShieldCheck },
  { label: 'Referees', href: '/admin/referees', icon: Scale },
  { label: 'Disputes', href: '/admin/disputes', icon: Gavel },
  { label: 'Matches', href: '/admin/matches', icon: Film },
  { label: 'Recording Access', href: '/admin/recording-access', icon: Eye },
  { label: 'Fraud Alerts', href: '/admin/anomalies', icon: AlertTriangle },
  { label: 'Complaints', href: '/admin/complaints', icon: MessageSquareWarning },
  { label: 'Harm Signals', href: '/admin/harm-signals', icon: HeartPulse },
  { label: 'AML Cases', href: '/admin/aml', icon: Landmark },
  { label: 'Audit Log', href: '/admin/audit-log', icon: ScrollText },
];

export function Sidebar({ userRole, kycStatus }: SidebarProps) {
  const pathname = usePathname();
  const [mobileOpen, setMobileOpen] = useState(false);
  // Admin tools stay folded away unless you're using them.
  const onAdminPage = pathname.startsWith('/admin');
  const [adminOpen, setAdminOpen] = useState(onAdminPage);
  useEffect(() => {
    if (onAdminPage) setAdminOpen(true);
  }, [onAdminPage]);

  const account = accountNav.filter(
    (item) => item.href !== '/verification' || kycStatus !== 'VERIFIED',
  );
  const badgeFor = (href: string) =>
    href === '/challenges' ? pendingCount : href === '/referee' ? refereeOpenCount : undefined;
  const pendingCount = usePendingChallengeCount();
  const refereeOpenCount = useOpenRefereeCount();

  return (
    <>
      {/* Mobile hamburger */}
      <button
        onClick={() => setMobileOpen(!mobileOpen)}
        className="lg:hidden fixed top-4 left-4 z-50 p-2 rounded-[var(--ps-radius-md)] bg-ps-paper-elevated dark:bg-ps-ink-2 border border-[var(--ps-border-light)] dark:border-[var(--ps-border-dark)] text-ps-muted dark:text-ps-muted-on-dark hover:text-ps-text dark:hover:text-ps-text-on-dark"
        aria-label="Toggle navigation"
      >
        {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
      </button>

      {/* Overlay */}
      {mobileOpen && (
        <div
          className="lg:hidden fixed inset-0 z-40 bg-black/50"
          onClick={() => setMobileOpen(false)}
        />
      )}

      {/* Sidebar */}
      <aside
        className={`
          fixed top-0 left-0 z-40 h-full w-[75vw] max-w-64 bg-ps-paper dark:bg-ps-ink border-r border-[var(--ps-border-light)] dark:border-[var(--ps-border-dark)]
          flex flex-col pb-16 lg:pb-0
          transition-transform duration-200 ease-in-out
          lg:translate-x-0 lg:static lg:z-auto
          ${mobileOpen ? 'translate-x-0' : '-translate-x-full'}
        `}
      >
        {/* Logo */}
        <div className="px-6 py-5 border-b border-[var(--ps-border-light)] dark:border-[var(--ps-border-dark)]">
          <Link href="/dashboard" className="flex items-center gap-2" onClick={() => setMobileOpen(false)}>
            <Image src="/logo.png" alt="PlayStake" width={32} height={32} className="h-8 w-8" />
            <span className="text-lg font-display font-semibold text-ps-text dark:text-ps-text-on-dark">PlayStake</span>
          </Link>
        </div>

        {/* Time-sensitive: pinned above the nav so it's never below the fold. */}
        <PlayerRefereeSidebarCard onNavigate={() => setMobileOpen(false)} />

        {/* Nav */}
        <nav className="flex-1 overflow-y-auto px-3 py-4">
          {playNav.map((item) => (
            <NavLink
              key={item.href}
              item={item}
              active={isActive(pathname, item.href)}
              badge={badgeFor(item.href)}
              onClick={() => setMobileOpen(false)}
            />
          ))}

          <SectionLabel>Account</SectionLabel>
          {account.map((item) => (
            <NavLink
              key={item.href}
              item={item}
              active={isActive(pathname, item.href)}
              badge={badgeFor(item.href)}
              onClick={() => setMobileOpen(false)}
            />
          ))}

          {userRole === 'ADMIN' && (
            <>
              <button
                type="button"
                onClick={() => setAdminOpen((open) => !open)}
                aria-expanded={adminOpen}
                className="mt-6 mb-2 flex w-full items-center justify-between px-3 text-[10px] font-semibold uppercase tracking-widest text-ps-muted dark:text-ps-muted-on-dark hover:text-ps-text dark:hover:text-ps-text-on-dark"
              >
                Admin
                <ChevronDown
                  className={`h-3.5 w-3.5 transition-transform ${adminOpen ? 'rotate-180' : ''}`}
                  aria-hidden="true"
                />
              </button>
              {adminOpen &&
                adminNav.map((item) => (
                  <NavLink
                    key={item.href}
                    item={item}
                    active={isActive(pathname, item.href)}
                    onClick={() => setMobileOpen(false)}
                  />
                ))}
            </>
          )}
        </nav>

        <KickConnectionCard />
      </aside>
    </>
  );
}

function SectionLabel({ children }: { children: React.ReactNode }) {
  return (
    <div className="mt-6 mb-2 px-3 text-[10px] font-semibold uppercase tracking-widest text-ps-muted dark:text-ps-muted-on-dark">
      {children}
    </div>
  );
}

function NavLink({
  item,
  active,
  badge,
  onClick,
}: {
  item: NavItem;
  active: boolean;
  badge?: number;
  onClick: () => void;
}) {
  const Icon = item.icon;
  return (
    <Link
      href={item.href}
      onClick={onClick}
      className={`
        flex items-center gap-3 px-3 py-2.5 rounded-[var(--ps-radius-md)] text-sm font-medium
        transition-colors duration-150 mb-0.5
        ${
          active
            ? 'bg-ps-lime/10 text-ps-lime border-l-2 border-ps-lime'
            : 'text-ps-muted dark:text-ps-muted-on-dark hover:text-ps-text dark:hover:text-ps-text-on-dark hover:bg-ps-paper-elevated dark:hover:bg-ps-ink-2'
        }
      `}
      aria-current={active ? 'page' : undefined}
    >
      <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
      {item.label}
      {badge !== undefined && badge > 0 && (
        <span
          className="ml-auto inline-flex min-w-5 items-center justify-center rounded-full bg-ps-lime px-1.5 text-[11px] font-bold leading-5 text-ps-text tabular-nums"
          aria-label={`${badge} pending`}
        >
          {badge > 9 ? '9+' : badge}
        </span>
      )}
    </Link>
  );
}

function isActive(pathname: string, href: string): boolean {
  if (href === '/dashboard') return pathname === '/dashboard';
  if (href === '/admin') return pathname === '/admin';
  return pathname.startsWith(href);
}
