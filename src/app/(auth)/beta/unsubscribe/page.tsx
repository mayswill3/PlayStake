import type { Metadata } from 'next';
import { UnsubscribeForm } from './UnsubscribeForm';

export const metadata: Metadata = {
  title: 'Unsubscribe from beta emails',
};

/**
 * Where the "Unsubscribe" link in beta emails lands. Opening the page changes
 * nothing (mail scanners open links); the button does.
 */
export default async function BetaUnsubscribePage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const { token } = await searchParams;
  return <UnsubscribeForm token={typeof token === 'string' ? token : null} />;
}
