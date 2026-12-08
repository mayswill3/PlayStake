'use client';

import { useState } from 'react';
import Link from 'next/link';

type State = 'idle' | 'sending' | 'done' | 'error';

export function UnsubscribeForm({ token }: { token: string | null }) {
  const [state, setState] = useState<State>(token ? 'idle' : 'error');
  const [error, setError] = useState(token ? '' : 'This unsubscribe link is missing its code. Use the link from your email.');

  async function unsubscribe() {
    setState('sending');
    try {
      const res = await fetch('/api/beta-signup/unsubscribe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        setError(body.error || 'Something went wrong. Please try again.');
        setState('error');
        return;
      }
      setState('done');
    } catch {
      setError('Something went wrong. Please try again.');
      setState('error');
    }
  }

  return (
    <div className="rounded-2xl border border-themed bg-card p-8 shadow-sm text-center">
      {state === 'done' ? (
        <>
          <h1 className="text-2xl font-bold font-display text-fg mb-2">You&apos;re unsubscribed</h1>
          <p className="text-fg-secondary mb-6">
            We won&apos;t send you any more beta emails. If you change your mind, you can join the list again from the
            home page.
          </p>
          <Link href="/" className="text-brand-600 hover:text-brand-700 font-semibold text-sm transition-colors">
            Back to PlayStake
          </Link>
        </>
      ) : (
        <>
          <h1 className="text-2xl font-bold font-display text-fg mb-2">Unsubscribe from beta emails</h1>
          <p className="text-fg-secondary mb-6">
            You&apos;ll stop getting PlayStake beta updates. If you have a PlayStake account, its emails are managed
            separately in Settings.
          </p>
          {state === 'error' && (
            <p className="mb-4 text-sm font-medium text-danger-500" role="alert">
              {error}
            </p>
          )}
          {token && (
            <button
              type="button"
              onClick={unsubscribe}
              disabled={state === 'sending'}
              className="inline-flex items-center h-11 px-5 rounded-lg bg-brand-600 text-white text-sm font-semibold hover:bg-brand-700 transition-colors disabled:cursor-not-allowed disabled:opacity-50"
            >
              {state === 'sending' ? 'Unsubscribing…' : 'Unsubscribe'}
            </button>
          )}
        </>
      )}
    </div>
  );
}
