export const reportTimeZone = "Europe/Helsinki";

const calendarDate = new Intl.DateTimeFormat("en-CA", {
  timeZone: reportTimeZone,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});
const timeZoneOffset = new Intl.DateTimeFormat("en-GB", {
  timeZone: reportTimeZone,
  timeZoneName: "longOffset",
});

const daysBefore = (date: Date, days: number) =>
  new Date(
    Date.UTC(
      date.getUTCFullYear(),
      date.getUTCMonth(),
      date.getUTCDate() - days,
    ),
  );

const localMidnight = (calendarDay: Date) => {
  // These boundaries are Mondays, with the same offset at local and UTC midnight.
  const offset = timeZoneOffset
    .formatToParts(calendarDay)
    .find(({ type }) => type === "timeZoneName")?.value;
  if (!offset) throw new Error("Helsinki time zone offset is unavailable.");
  return new Date(
    `${calendarDay.toISOString().slice(0, 10)}T00:00:00${offset.slice(3)}`,
  );
};

export const weeklyReportPeriods = (scheduledAt: number) => {
  const dateParts = Object.fromEntries(
    calendarDate
      .formatToParts(scheduledAt)
      .map(({ type, value }) => [type, value]),
  );
  const scheduledDay = new Date(
    `${dateParts.year}-${dateParts.month}-${dateParts.day}T00:00:00Z`,
  );
  const monday = daysBefore(scheduledDay, (scheduledDay.getUTCDay() + 6) % 7);
  const lastMonday = daysBefore(monday, 7);
  const from = localMidnight(lastMonday);
  return {
    week: lastMonday.toISOString().slice(0, 10),
    current: { from, until: localMidnight(monday) },
    previous: { from: localMidnight(daysBefore(lastMonday, 7)), until: from },
  };
};
