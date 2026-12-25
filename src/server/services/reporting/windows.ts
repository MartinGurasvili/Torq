import type { AudienceDays } from "@/contracts/audience";
import { reportingNow } from "./config";

export type CompleteWindow = {
  days: AudienceDays;
  startDate: string;
  endDate: string;
  zone: string;
  startUtc: string;
  endUtc: string;
};

type ZoneParts = {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
};

export function zoneParts(instant: Date, zone: string): ZoneParts {
  const fmt = new Intl.DateTimeFormat("en-CA", {
    timeZone: zone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  });
  const bag: Record<string, string> = {};
  for (const part of fmt.formatToParts(instant)) {
    if (part.type !== "literal") {
      bag[part.type] = part.value;
    }
  }
  return {
    year: Number(bag.year),
    month: Number(bag.month),
    day: Number(bag.day),
    hour: Number(bag.hour),
    minute: Number(bag.minute),
    second: Number(bag.second),
  };
}

export function formatDate(parts: Pick<ZoneParts, "year" | "month" | "day">): string {
  return `${String(parts.year).padStart(4, "0")}-${String(parts.month).padStart(2, "0")}-${String(parts.day).padStart(2, "0")}`;
}

export function addCalendarDays(date: string, delta: number): string {
  const [year, month, day] = date.split("-").map(Number);
  const utc = new Date(Date.UTC(year ?? 0, (month ?? 1) - 1, (day ?? 1) + delta));
  return utc.toISOString().slice(0, 10);
}

export function zonedMidnightUtc(date: string, zone: string): Date {
  const [year, month, day] = date.split("-").map(Number);
  let guess = Date.UTC(year ?? 0, (month ?? 1) - 1, day ?? 1, 0, 0, 0);
  for (let i = 0; i < 6; i += 1) {
    const parts = zoneParts(new Date(guess), zone);
    const asUtc = Date.UTC(
      parts.year,
      parts.month - 1,
      parts.day,
      parts.hour,
      parts.minute,
      parts.second,
    );
    const wanted = Date.UTC(year ?? 0, (month ?? 1) - 1, day ?? 1, 0, 0, 0);
    const delta = wanted - asUtc;
    if (delta === 0) {
      return new Date(guess);
    }
    guess += delta;
  }
  return new Date(guess);
}

export function completeWindow(
  days: AudienceDays,
  zone: string,
  now: Date = reportingNow(),
): CompleteWindow {
  const today = formatDate(zoneParts(now, zone));
  const endDate = addCalendarDays(today, -1);
  const startDate = addCalendarDays(endDate, -(days - 1));
  const start = zonedMidnightUtc(startDate, zone);
  const end = zonedMidnightUtc(addCalendarDays(endDate, 1), zone);
  return {
    days,
    startDate,
    endDate,
    zone,
    startUtc: start.toISOString(),
    endUtc: end.toISOString(),
  };
}

export function eachDateInclusive(start: string, end: string): string[] {
  const dates: string[] = [];
  let cursor = start;
  while (cursor <= end) {
    dates.push(cursor);
    cursor = addCalendarDays(cursor, 1);
  }
  return dates;
}

export function windowsShareInstants(
  left: Pick<CompleteWindow, "startUtc" | "endUtc">,
  right: Pick<CompleteWindow, "startUtc" | "endUtc">,
): boolean {
  return left.startUtc === right.startUtc && left.endUtc === right.endUtc;
}

export function isAudienceDays(value: unknown): value is AudienceDays {
  return value === 7 || value === 30 || value === 90;
}
