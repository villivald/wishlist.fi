import "@/features/operations/events/weekly-report";
import { afterEach, expect, it, vi } from "vitest";
import { weeklyReportPeriods } from "@/features/operations/service/weekly-report-period";
import { EmailQuotaExceededError } from "@/lib/mail";

type ReportContext = {
  event: { name: string; ts: number };
  step: { run: <T>(id: string, callback: () => T) => T };
};
const mocks = vi.hoisted(() => ({
  register:
    vi.fn<
      (
        options: unknown,
        handler: (context: ReportContext) => Promise<unknown>,
      ) => void
    >(),
  read: vi.fn(),
  render: vi.fn(),
  send: vi.fn(),
}));
vi.mock("@/lib/inngest", () => ({
  inngest: { createFunction: mocks.register },
}));
vi.mock("@/lib/mail", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/mail")>()),
  deliverRenderedEmail: mocks.send,
}));
vi.mock("@/features/operations/service/weekly-report", () => ({
  readWeeklyReport: mocks.read,
  renderWeeklyReport: mocks.render,
}));

const [options, run] = mocks.register.mock.calls[0];
const ts = Date.parse("2026-03-30T06:00:00Z");
const event = { name: "inngest/scheduled.timer", ts };
const step = { run: <T>(_id: string, callback: () => T) => callback() };

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

it.each([
  [
    "2026-03-30T06:00:00Z",
    "2026-03-22T22:00:00.000Z",
    "2026-03-29T21:00:00.000Z",
    167,
  ],
  [
    "2026-10-26T07:00:00Z",
    "2026-10-18T21:00:00.000Z",
    "2026-10-25T22:00:00.000Z",
    169,
  ],
  [
    "2026-01-05T07:00:00Z",
    "2025-12-28T22:00:00.000Z",
    "2026-01-04T22:00:00.000Z",
    168,
  ],
])(
  "uses complete Helsinki calendar weeks for %s",
  (trigger, from, until, hours) => {
    const { current, previous } = weeklyReportPeriods(Date.parse(trigger));
    expect(current.from.toISOString()).toBe(from);
    expect(current.until.toISOString()).toBe(until);
    expect(previous.until).toEqual(current.from);
    expect(current.until.getTime() - current.from.getTime()).toBe(
      hours * 3_600_000,
    );
  },
);

it.each([
  ["preview", "operator@example.test"],
  ["development", "operator@example.test"],
  ["production", ""],
])(
  "skips reading and sending in %s with recipient %s",
  async (environment, email) => {
    vi.stubEnv("VERCEL_ENV", environment);
    vi.stubEnv("OPERATIONS_WEEKLY_REPORT_EMAIL", email);
    await expect(run({ event, step })).resolves.toEqual({ sent: false });
    expect(mocks.read).not.toHaveBeenCalled();
    expect(mocks.send).not.toHaveBeenCalled();
  },
);

it("rejects multiple recipients without exposing their addresses", async () => {
  vi.stubEnv("VERCEL_ENV", "production");
  vi.stubEnv(
    "OPERATIONS_WEEKLY_REPORT_EMAIL",
    "one@example.test,two@example.test",
  );
  await expect(run({ event, step })).rejects.toThrow(
    "Configure one valid weekly report address.",
  );
  expect(mocks.read).not.toHaveBeenCalled();
  expect(mocks.send).not.toHaveBeenCalled();
});

it("uses the scheduled timestamp and retries with the same per-week delivery key", async () => {
  vi.useFakeTimers({ now: ts });
  vi.stubEnv("VERCEL_ENV", "production");
  vi.stubEnv("OPERATIONS_WEEKLY_REPORT_EMAIL", "operator@example.test");
  mocks.read.mockResolvedValue({ week: "2026-03-23" });
  const message = {
    subject: "Weekly report",
    text: "Counts",
    html: "<p>Counts</p>",
  };
  mocks.render.mockReturnValue(message);
  mocks.send.mockRejectedValueOnce(new Error("Temporary email failure"));

  expect(options).toMatchObject({
    triggers: [{ cron: "TZ=Europe/Helsinki 0 9 * * 1" }],
    concurrency: 1,
  });
  await expect(run({ event, step })).rejects.toThrow("Temporary email failure");
  await expect(run({ event, step })).resolves.toEqual({ sent: true });
  expect(mocks.read).toHaveBeenCalledWith(ts);
  const delivery = [
    { ...message, to: "operator@example.test" },
    "operations-weekly-report/2026-03-23",
  ];
  expect(mocks.send.mock.calls).toEqual([delivery, delivery]);
});

it.each(["daily_quota_exceeded", "monthly_quota_exceeded"] as const)(
  "skips a report without retrying when Resend returns %s",
  async (reason) => {
    vi.useFakeTimers({ now: ts });
    vi.stubEnv("VERCEL_ENV", "production");
    vi.stubEnv("OPERATIONS_WEEKLY_REPORT_EMAIL", "operator@example.test");
    mocks.read.mockResolvedValue({ week: "2026-03-23" });
    mocks.send.mockRejectedValueOnce(new EmailQuotaExceededError(reason));

    await expect(run({ event, step })).resolves.toEqual({
      sent: false,
      reason,
    });
    expect(mocks.send).toHaveBeenCalledOnce();
  },
);

it("skips late replays and manual invocations", async () => {
  vi.useFakeTimers({ now: ts + 23 * 3_600_000 });
  vi.stubEnv("VERCEL_ENV", "production");
  vi.stubEnv("OPERATIONS_WEEKLY_REPORT_EMAIL", "operator@example.test");
  await expect(run({ event, step })).resolves.toEqual({ sent: false });
  vi.setSystemTime(ts);
  await expect(
    run({ event: { ...event, name: "inngest/function.invoked" }, step }),
  ).resolves.toEqual({ sent: false });
  expect(mocks.read).not.toHaveBeenCalled();
  expect(mocks.send).not.toHaveBeenCalled();
});
