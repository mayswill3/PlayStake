'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * Keep a tournament up to date by asking for it every few seconds. After a
 * failure the last known state stays up and `offline` is set, so bar Wi-Fi
 * dropping out never blanks the bracket.
 */
export function usePolled<T>(url: string, initial: T, everyMs: number, whenHidden = false) {
  const [data, setData] = useState(initial);
  const [offline, setOffline] = useState(false);
  // Goes up with each local change, so an older poll can't overwrite it.
  const version = useRef(0);

  const refresh = useCallback(async () => {
    const started = version.current;
    try {
      const res = await fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(10_000) });
      if (!res.ok) throw new Error(String(res.status));
      const next = (await res.json()) as T;
      if (started === version.current) setData(next);
      setOffline(false);
    } catch {
      setOffline(true);
    }
  }, [url]);

  const replace = useCallback((next: T) => {
    version.current += 1;
    setData(next);
  }, []);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    let stopped = false;
    const tick = async () => {
      if (whenHidden || !document.hidden) await refresh();
      if (!stopped) timer = setTimeout(tick, everyMs);
    };
    timer = setTimeout(tick, everyMs);
    const onVisible = () => {
      if (!document.hidden) void refresh();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      stopped = true;
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [refresh, everyMs, whenHidden]);

  return { data, offline, refresh, replace };
}

export async function send(method: string, url: string, body: unknown): Promise<{ ok: true; data: any } | { ok: false; error: string }> {
  try {
    const res = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const data = await res.json().catch(() => ({}));
    if (res.ok) return { ok: true, data };
    if (res.status === 401) return { ok: false, error: "You've been logged out. Log in again to carry on." };
    if (res.status === 429) return { ok: false, error: 'Too many tries. Wait a few minutes, or ask the bar team to add you.' };
    // The first field's own message is more use than "Validation failed".
    const issue = Array.isArray(data.details) ? firstMessage(data.details) : null;
    return { ok: false, error: issue ?? data.error ?? 'Something went wrong. Try again.' };
  } catch {
    return { ok: false, error: "Couldn't connect. Check the Wi-Fi and try again." };
  }
}

function firstMessage(issues: any[]): string | null {
  for (const issue of issues) {
    if (issue.code === 'invalid_union') {
      const lists = (issue.errors ?? []) as any[][];
      const best = [...lists].sort((a, b) => a.length - b.length)[0];
      return best ? firstMessage(best) : null;
    }
    if (issue.message) return issue.message;
  }
  return null;
}
