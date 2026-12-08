// =============================================================================
// Integration Tests: finish-setup reminders (registered, Kick not connected)
// =============================================================================
// The run is given a clock in 2020 and the test accounts are dated around it,
// so only this file's accounts fall inside the two-week window.
// =============================================================================

import { describe, it, expect, afterAll } from "vitest";
import { createTestUser, disconnectTestPrisma, getTestPrisma, purgeComplianceRecords } from "./helpers.js";
import type { TxClient } from "../../src/lib/db/client.js";
import { sendFinishSetupReminders } from "../../src/lib/onboarding/nudges.js";

const prisma = getTestPrisma();
const tx = prisma as unknown as TxClient;
const userIds: string[] = [];

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const NOW = new Date(Date.UTC(2020, 5, 15, 10));
const ago = (ms: number) => new Date(NOW.getTime() - ms);

afterAll(async () => {
  await prisma.kickAccount.deleteMany({ where: { userId: { in: userIds } } });
  await prisma.emailOutbox.deleteMany({ where: { userId: { in: userIds } } });
  await purgeComplianceRecords(prisma, userIds);
  await prisma.user.deleteMany({ where: { id: { in: userIds } } });
  await disconnectTestPrisma();
});

async function player(createdAt: Date, data: Record<string, unknown> = {}) {
  const user = await createTestUser(tx);
  userIds.push(user.id);
  await prisma.user.update({ where: { id: user.id }, data: { createdAt, ...data } });
  return user;
}

const reminders = (userId: string) =>
  prisma.emailOutbox.findMany({
    where: { userId, template: "onboarding.finish-setup" },
    orderBy: { createdAt: "asc" },
  });

describe("Finish-setup reminders", () => {
  it("sends the first a day after registering, the second three days later, then stops", async () => {
    const user = await player(ago(2 * DAY));

    await sendFinishSetupReminders(NOW);
    let sent = await reminders(user.id);
    expect(sent).toHaveLength(1);
    expect(sent[0].payload).toMatchObject({ reminder: 1, needsId: true });
    // The row is stamped with the real clock; put it on the test clock.
    await prisma.emailOutbox.update({ where: { id: sent[0].id }, data: { createdAt: NOW } });

    // A day later: too soon for the second.
    await sendFinishSetupReminders(new Date(NOW.getTime() + DAY));
    expect(await reminders(user.id)).toHaveLength(1);

    await sendFinishSetupReminders(new Date(NOW.getTime() + 3 * DAY));
    sent = await reminders(user.id);
    expect(sent).toHaveLength(2);
    expect(sent[1].payload).toMatchObject({ reminder: 2 });

    await sendFinishSetupReminders(new Date(NOW.getTime() + 10 * DAY));
    expect(await reminders(user.id)).toHaveLength(2);
  });

  it("waits until the account is a day old", async () => {
    const user = await player(ago(2 * HOUR));
    await sendFinishSetupReminders(NOW);
    expect(await reminders(user.id)).toHaveLength(0);
  });

  it("leaves accounts older than two weeks alone", async () => {
    const user = await player(ago(20 * DAY));
    await sendFinishSetupReminders(NOW);
    expect(await reminders(user.id)).toHaveLength(0);
  });

  it("skips anyone with Kick connected", async () => {
    const user = await player(ago(2 * DAY));
    await prisma.kickAccount.create({
      data: {
        userId: user.id,
        kickUserId: `kick-reminder-${user.id}`,
        accessTokenEnc: "x",
        refreshTokenEnc: "x",
        tokenExpiresAt: new Date(Date.now() + HOUR),
        scope: "user:read",
      },
    });
    await sendFinishSetupReminders(NOW);
    expect(await reminders(user.id)).toHaveLength(0);
  });

  it("respects the email preference, a rejected ID check and an unverified address", async () => {
    const optedOut = await player(ago(2 * DAY), { emailNotifications: false });
    const rejected = await player(ago(2 * DAY), { kycStatus: "REJECTED" });
    const unverified = await player(ago(2 * DAY), { emailVerified: false });
    await sendFinishSetupReminders(NOW);
    for (const user of [optedOut, rejected, unverified]) {
      expect(await reminders(user.id)).toHaveLength(0);
    }
  });

  it("drops the ID step once ID is verified", async () => {
    const user = await player(ago(2 * DAY), { kycStatus: "VERIFIED" });
    await sendFinishSetupReminders(NOW);
    const [sent] = await reminders(user.id);
    expect(sent.payload).toMatchObject({ reminder: 1, needsId: false });
  });
});
