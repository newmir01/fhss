function formatISO(date) {
  return date.toISOString().slice(0, 10);
}

function shiftDays(date, days) {
  const result = new Date(date);
  result.setUTCDate(result.getUTCDate() + days);
  return result;
}

export function getPeriods(now = new Date()) {
  // Read the local calendar date, then do calendar arithmetic in UTC so that
  // daylight-saving changes cannot move the result by a day.
  const today = new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()));
  return periodsBefore(today, 7);
}

export function getComparisonPeriods({ start, end }) {
  const firstDay = new Date(start);
  const dayCount = (new Date(end) - firstDay) / 86_400_000;
  return periodsBefore(firstDay, dayCount);
}

function periodsBefore(anchor, analogousDays) {
  const daysSinceMonday = (anchor.getUTCDay() + 6) % 7;
  const thisMonday = shiftDays(anchor, -daysSinceMonday);
  const thisMonth = new Date(anchor);
  thisMonth.setUTCDate(1);
  const previousMonth = new Date(thisMonth);
  previousMonth.setUTCMonth(previousMonth.getUTCMonth() - 1);

  return [
    { title: 'Прошлая неделя', start: shiftDays(thisMonday, -7), end: thisMonday },
    { title: 'Прошлый аналогичный период', start: shiftDays(anchor, -analogousDays), end: anchor },
    { title: 'Прошлый месяц', start: previousMonth, end: thisMonth },
  ].map(({ title, start, end }) => ({
    title,
    start: formatISO(start),
    end: formatISO(end),
    lastDay: formatISO(shiftDays(end, -1)),
  }));
}
