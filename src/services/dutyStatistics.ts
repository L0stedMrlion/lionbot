import type { RowDataPacket } from 'mysql2';
import db from '../utils/db';

export type DutyPeriod = '30d' | 'month' | 'year' | 'all';

export interface DutyCharacter extends RowDataPacket {
  identifier: string;
  fullname: string;
  job: string | null;
  jobLabel: string | null;
  active: number;
}

export interface DutyStatistics extends RowDataPacket {
  shiftCount: number;
  totalSeconds: number;
  averageSeconds: number;
  longestSeconds: number;
}

export interface DutyReport {
  characters: DutyCharacter[];
  statistics: DutyStatistics;
  active: boolean;
  period: DutyPeriod;
  periodLabel: string;
  startDate: string | null;
  endDate: string | null;
}

function pragueDateParts(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Prague',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);

  return {
    year: Number(parts.find((part) => part.type === 'year')?.value),
    month: Number(parts.find((part) => part.type === 'month')?.value),
    day: Number(parts.find((part) => part.type === 'day')?.value),
  };
}

function dateString(date: Date) {
  return date.toISOString().slice(0, 10);
}

function shiftDate(date: Date, days: number) {
  const shifted = new Date(date);
  shifted.setUTCDate(shifted.getUTCDate() + days);
  return shifted;
}

function getPeriodRange(period: DutyPeriod) {
  if (period === 'all') {
    return {
      label: 'All Time',
      startDate: null,
      endDate: null,
    };
  }

  const todayParts = pragueDateParts();
  const today = new Date(
    Date.UTC(todayParts.year, todayParts.month - 1, todayParts.day),
  );
  const tomorrow = shiftDate(today, 1);

  if (period === '30d') {
    return {
      label: 'Last 30 Days',
      startDate: dateString(shiftDate(today, -29)),
      endDate: dateString(tomorrow),
    };
  }

  if (period === 'month') {
    const firstDay = new Date(
      Date.UTC(todayParts.year, todayParts.month - 1, 1),
    );
    return {
      label: 'This Month',
      startDate: dateString(firstDay),
      endDate: dateString(tomorrow),
    };
  }

  const firstDay = new Date(Date.UTC(todayParts.year, 0, 1));
  return {
    label: 'This Year',
    startDate: dateString(firstDay),
    endDate: dateString(tomorrow),
  };
}

export async function getDutyCharacters(discordId: string) {
  const [rows] = await db.execute<DutyCharacter[]>(
    `SELECT
      dt.identifier,
      COALESCE(
        NULLIF(TRIM(CONCAT_WS(' ', u.firstname, u.lastname)), ''),
        dt.fullname
      ) AS fullname,
      u.job,
      jg.label AS jobLabel,
      dt.active
    FROM duty_times dt
    LEFT JOIN users u
      ON CONVERT(dt.identifier USING utf8mb4) COLLATE utf8mb4_unicode_ci
       = u.identifier COLLATE utf8mb4_unicode_ci
    LEFT JOIN job_grades jg
      ON CONVERT(jg.job_name USING utf8mb4) COLLATE utf8mb4_unicode_ci
       = u.job COLLATE utf8mb4_unicode_ci
      AND jg.grade = u.job_grade
    WHERE dt.discord_id = ?
      AND (
        u.job IN ('police', 'firedept', 'ambulance')
        OR EXISTS (
          SELECT 1
          FROM duty_patrols dp
          WHERE dp.identifier = dt.identifier
            AND dp.job IN ('police', 'firedept', 'ambulance')
        )
      )
    ORDER BY dt.active DESC, dt.total_seconds DESC`,
    [discordId],
  );

  return rows;
}

export async function getDutyReport(
  characters: DutyCharacter[],
  period: DutyPeriod,
): Promise<DutyReport> {
  if (!characters.length) {
    throw new Error('Cannot load duty statistics without a linked character');
  }

  const range = getPeriodRange(period);
  const identifiers = characters.map((character) => character.identifier);
  const placeholders = identifiers.map(() => '?').join(', ');

  const conditions = range.startDate
    ? ` AND dp.date >= ? AND dp.date < ?`
    : '';
  const params: (string | number)[] = [...identifiers];

  if (range.startDate && range.endDate) {
    params.push(range.startDate, range.endDate);
  }

  const [rows] = await db.execute<DutyStatistics[]>(
    `SELECT
      COUNT(*) AS shiftCount,
      COALESCE(SUM(duration), 0) AS totalSeconds,
      COALESCE(AVG(duration), 0) AS averageSeconds,
      COALESCE(MAX(duration), 0) AS longestSeconds
    FROM duty_patrols dp
    WHERE dp.identifier IN (${placeholders})
      AND dp.job IN ('police', 'firedept', 'ambulance')${conditions}`,
    params,
  );

  return {
    characters,
    statistics: rows[0],
    active: characters.some((character) => Number(character.active) === 1),
    period,
    periodLabel: range.label,
    startDate: range.startDate,
    endDate: range.endDate,
  };
}

export function formatDutyDuration(seconds: number) {
  const total = Math.max(0, Math.floor(Number(seconds) || 0));
  const days = Math.floor(total / 86400);
  const hours = Math.floor((total % 86400) / 3600);
  const minutes = Math.floor((total % 3600) / 60);

  const parts: string[] = [];
  if (days) parts.push(`${days}d`);
  if (hours || days) parts.push(`${hours}h`);
  parts.push(`${minutes}m`);

  return parts.join(' ');
}
