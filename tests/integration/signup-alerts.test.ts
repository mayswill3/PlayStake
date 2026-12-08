// =============================================================================
// Integration Tests: staff alerts for new beta sign-ups and accounts
// =============================================================================

import { describe, it, expect, afterAll, beforeEach, vi } from "vitest";
import { randomUUID } from "crypto";
import { callApi, disconnectTestPrisma, getTestPrisma } from "./helpers.js";
import { signupAlertRecipients } from "../../src/lib/email/events.js";

const prisma = getTestPrisma();
const STAFF = ["alerts-a@playstake-test.com", "alerts-b@playstake-test.com"];
const emails: string[] = [];

beforeEach(() => {
  vi.stubEnv("EMAIL_SIGNUP_ALERTS", STAFF.join(", "));
});

afterAll(async () => {
  vi.unstubAllEnvs();
  await prisma.emailOutbox.deleteMany({ where: { toEmail: { in: [...STAFF, ...emails] } } });
  await prisma.betaSignup.deleteMany({ where: { email: { in: emails } } });
  await prisma.user.deleteMany({ where: { email: { in: emails } } });
  await disconnectTestPrisma();
});

let ip = 0;
const nextIp = () => `10.91.${Math.floor(++ip / 250)}.${ip % 250}`;

const alertsAbout = (email: string) =>
  prisma.emailOutbox.findMany({
    where: { template: "admin.alert", toEmail: { in: STAFF }, payload: { path: ["detail"], string_contains: email } },
  });

describe("Sign-up alerts", () => {
  it("emails each staff address once about a new beta sign-up, even if they sign up again", async () => {
    const email = `alert-beta-${randomUUID().slice(0, 8)}@playstake-test.com`;
    emails.push(email);
    const body = { email, name: "Alert Tester", game: "Tekken 8", playerType: "Streamer", consent: true, utmSource: "kick" };

    expect((await callApi("POST", "/api/beta-signup", { body, headers: { "x-forwarded-for": nextIp() } })).status).toBe(201);
    expect((await callApi("POST", "/api/beta-signup", { body, headers: { "x-forwarded-for": nextIp() } })).status).toBe(201);

    const alerts = await alertsAbout(email);
    expect(alerts.map((a) => a.toEmail).sort()).toEqual(STAFF);
    const payload = alerts[0].payload as { title: string; detail: string };
    expect(payload.title).toBe("New beta sign-up: Alert Tester");
    expect(payload.detail).toContain("Streamer");
    expect(payload.detail).toContain("plays Tekken 8");
    expect(payload.detail).toContain("came from kick");
  });

  it("emails each staff address about a new account", async () => {
    const email = `alert-reg-${randomUUID().slice(0, 8)}@playstake-test.com`;
    emails.push(email);

    const res = await callApi("POST", "/api/auth/register", {
      headers: { "x-forwarded-for": nextIp() },
      body: { email, password: "SecurePass1!", displayName: "AlertPlayer", dateOfBirth: "1990-01-01", confirmAge: true },
    });
    expect(res.status).toBe(201);

    const alerts = await alertsAbout(email);
    expect(alerts.map((a) => a.toEmail).sort()).toEqual(STAFF);
    expect((alerts[0].payload as { title: string }).title).toBe("New account: AlertPlayer");
  });

  it("sends nothing when turned off, and nothing outside production unless configured", () => {
    vi.stubEnv("EMAIL_SIGNUP_ALERTS", "");
    expect(signupAlertRecipients()).toEqual([]);
    vi.unstubAllEnvs();
    vi.stubEnv("EMAIL_SIGNUP_ALERTS", undefined);
    expect(signupAlertRecipients()).toEqual([]); // NODE_ENV is "test"
  });
});
