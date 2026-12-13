import {
  computeBlessSnapshotDeltas,
  normalizeEmail,
  type BlessMetricDeltas,
  type BlessMetricTotals,
} from "../types/metricsDashboard";

// ============================================================
// Resilient CSV Parser
// ============================================================

export interface ParsedCsv {
  headers: string[];
  rows: Record<string, string>[];
  rawRowCount: number;
}

/**
 * Parses CSV text handling UTF-8 BOM, CRLF/LF/CR newlines, quoted fields,
 * escaped quotes (""), and commas or newlines inside quoted values.
 */
export function parseCsv(csvText: string): ParsedCsv {
  const text = csvText.replace(/^\uFEFF/, "");
  if (text.trim().length === 0) {
    return { headers: [], rows: [], rawRowCount: 0 };
  }

  const records: string[][] = [];
  let currentRow: string[] = [];
  let currentField = "";
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];

    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          currentField += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        currentField += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      currentRow.push(currentField);
      currentField = "";
    } else if (ch === "\r" || ch === "\n") {
      if (ch === "\r" && text[i + 1] === "\n") {
        i++;
      }
      currentRow.push(currentField);
      records.push(currentRow);
      currentRow = [];
      currentField = "";
    } else {
      currentField += ch;
    }
  }

  // Push final field/row if there is trailing content
  if (inQuotes || currentField.length > 0 || currentRow.length > 0) {
    currentRow.push(currentField);
    records.push(currentRow);
  }

  // Drop completely empty trailing/blank lines
  const nonEmptyRecords = records.filter((row) =>
    row.some((cell) => cell.trim().length > 0),
  );

  if (nonEmptyRecords.length === 0) {
    return { headers: [], rows: [], rawRowCount: 0 };
  }

  const headers = nonEmptyRecords[0].map((h) => h.trim());
  const rows: Record<string, string>[] = [];

  for (let r = 1; r < nonEmptyRecords.length; r++) {
    const rawRow = nonEmptyRecords[r];
    const rowObj: Record<string, string> = {};
    for (let c = 0; c < headers.length; c++) {
      const header = headers[c];
      if (!header) continue;
      rowObj[header] = (rawRow[c] ?? "").trim();
    }
    rows.push(rowObj);
  }

  return {
    headers,
    rows,
    rawRowCount: rows.length,
  };
}

/**
 * Looks up a cell value by candidate header names (exact match first,
 * then case-insensitive fallback).
 */
export function getCsvCell(
  row: Record<string, string>,
  ...candidates: string[]
): string {
  for (const name of candidates) {
    if (name in row) {
      return row[name] ?? "";
    }
  }
  const lowerMap = new Map<string, string>();
  for (const [k, v] of Object.entries(row)) {
    lowerMap.set(k.toLowerCase(), v);
  }
  for (const name of candidates) {
    const found = lowerMap.get(name.toLowerCase());
    if (found !== undefined) {
      return found;
    }
  }
  return "";
}

// ============================================================
// Email Splitting & Overlapping-Email Deduplication
// ============================================================

/**
 * Splits a semicolon-delimited email cell, trims and lowercases each address,
 * and filters out empty strings and "-" placeholders.
 */
export function splitAndNormalizeEmails(
  rawCell: string | null | undefined,
): string[] {
  if (typeof rawCell !== "string") return [];
  const seen = new Set<string>();
  const result: string[] = [];

  for (const part of rawCell.split(";")) {
    const trimmed = part.trim();
    if (!trimmed || trimmed === "-") continue;
    const normalized = normalizeEmail(trimmed);
    if (!normalized || normalized === "-") continue;
    if (!seen.has(normalized)) {
      seen.add(normalized);
      result.push(normalized);
    }
  }

  return result;
}

export interface DeduplicatedPersonGroup<T> {
  items: T[];
  emails: string[];
  isEmailBased: boolean;
}

/**
 * Groups records so that any two rows sharing at least one normalized email
 * address (including transitive overlaps across semicolon-separated lists)
 * collapse into a single person group.
 *
 * Rows with no valid email address are never merged and are kept as-is.
 */
export function deduplicateRecordsByEmail<T>(
  items: readonly T[],
  getEmails: (item: T) => readonly string[],
): DeduplicatedPersonGroup<T>[] {
  const emailRowIndices: number[] = [];
  const noEmailGroups: DeduplicatedPersonGroup<T>[] = [];
  const rowEmails = items.map((item) => getEmails(item));

  for (let i = 0; i < items.length; i++) {
    if (rowEmails[i].length > 0) {
      emailRowIndices.push(i);
    } else {
      noEmailGroups.push({
        items: [items[i]],
        emails: [],
        isEmailBased: false,
      });
    }
  }

  if (emailRowIndices.length === 0) {
    return noEmailGroups;
  }

  // Union-Find over email-bearing rows
  const parent = new Map<number, number>();
  for (const idx of emailRowIndices) {
    parent.set(idx, idx);
  }

  const find = (x: number): number => {
    let root = x;
    while (parent.get(root) !== root) {
      root = parent.get(root)!;
    }
    let curr = x;
    while (curr !== root) {
      const next = parent.get(curr)!;
      parent.set(curr, root);
      curr = next;
    }
    return root;
  };

  const union = (a: number, b: number) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) {
      parent.set(rb, ra);
    }
  };

  const firstRowForEmail = new Map<string, number>();
  for (const idx of emailRowIndices) {
    for (const email of rowEmails[idx]) {
      const existing = firstRowForEmail.get(email);
      if (existing !== undefined) {
        union(existing, idx);
      } else {
        firstRowForEmail.set(email, idx);
      }
    }
  }

  const groupedByRoot = new Map<
    number,
    { items: T[]; emailSet: Set<string> }
  >();
  for (const idx of emailRowIndices) {
    const root = find(idx);
    let group = groupedByRoot.get(root);
    if (!group) {
      group = { items: [], emailSet: new Set<string>() };
      groupedByRoot.set(root, group);
    }
    group.items.push(items[idx]);
    for (const email of rowEmails[idx]) {
      group.emailSet.add(email);
    }
  }

  const emailGroups: DeduplicatedPersonGroup<T>[] = Array.from(
    groupedByRoot.values(),
  ).map((g) => ({
    items: g.items,
    emails: Array.from(g.emailSet).sort(),
    isEmailBased: true,
  }));

  return [...emailGroups, ...noEmailGroups];
}

// ============================================================
// Date Parsing Helpers
// ============================================================

export interface ParsedCalendarDate {
  /** ISO YYYY-MM-DD */
  date: string;
  year: number;
}

function isValidCalendarYmd(year: number, month: number, day: number): boolean {
  if (year < 1900 || year > 2100) return false;
  const probe = new Date(Date.UTC(year, month - 1, day));
  return (
    probe.getUTCFullYear() === year &&
    probe.getUTCMonth() === month - 1 &&
    probe.getUTCDate() === day
  );
}

/**
 * Parses a single date string (YYYY-MM-DD, ISO timestamp, MM/DD/YYYY, M/D/YYYY)
 * into a calendar date without timezone shift.
 */
export function parseCalendarDate(
  raw: string | null | undefined,
): ParsedCalendarDate | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed === "-") return null;

  const isoMatch = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T\s].*)?$/.exec(trimmed);
  if (isoMatch) {
    const year = Number(isoMatch[1]);
    const month = Number(isoMatch[2]);
    const day = Number(isoMatch[3]);
    if (!isValidCalendarYmd(year, month, day)) return null;
    return {
      date: `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`,
      year,
    };
  }

  const slashMatch = /^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\s.*)?$/.exec(trimmed);
  if (slashMatch) {
    const month = Number(slashMatch[1]);
    const day = Number(slashMatch[2]);
    const year = Number(slashMatch[3]);
    if (!isValidCalendarYmd(year, month, day)) return null;
    return {
      date: `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`,
      year,
    };
  }

  return null;
}

/**
 * Parses a comma-separated list of dates (e.g. from "Metrics :: Reproducer")
 * and returns all valid calendar dates sorted ascending.
 */
export function parseCalendarDateList(
  raw: string | null | undefined,
): ParsedCalendarDate[] {
  if (typeof raw !== "string" || raw.trim().length === 0) return [];
  const parsed: ParsedCalendarDate[] = [];
  for (const token of raw.split(",")) {
    const d = parseCalendarDate(token);
    if (d) parsed.push(d);
  }
  return parsed.sort((a, b) => a.date.localeCompare(b.date));
}

/**
 * Extracts a 4-digit year from a "Last Activity" cell (full date or bare year).
 */
export function parseLastActivityYear(
  raw: string | null | undefined,
): number | null {
  const parsed = parseCalendarDate(raw);
  if (parsed) return parsed.year;
  if (typeof raw === "string") {
    const yearOnly = /^(\d{4})$/.exec(raw.trim());
    if (yearOnly) {
      const y = Number(yearOnly[1]);
      if (y >= 1900 && y <= 2100) return y;
    }
  }
  return null;
}

// ============================================================
// Flow A: Attendance, Conversions & Reproducer Pure Calculations
// ============================================================

export interface AttendanceConversionSummary {
  conversionCount: number;
  conversionGrowthRate: number;
}

export interface AttendanceReproducerSummary {
  firstTimeReproducerCount: number;
  annualReproducerCount: number;
  reproducerPercentage: number;
}

export interface ReproducerMilestoneCandidate {
  personKey: string;
  emails: string[];
  emailNormalized: string | null;
  firstName: string | null;
  lastName: string | null;
  earliestDate: string;
  earliestYear: number;
  isEmailBased: boolean;
}

export interface AttendanceAnalysisResult {
  rawRowCount: number;
  deduplicatedEmailCount: number;
  deduplicatedPersonCount: number;
  conversions: AttendanceConversionSummary;
  reproducers: AttendanceReproducerSummary;
  milestoneCandidates: ReproducerMilestoneCandidate[];
}

export function analyzeAttendanceRows(
  rows: readonly Record<string, string>[],
  calendarYear: number,
): AttendanceAnalysisResult {
  const rawRowCount = rows.length;

  const enriched = rows.map((row, index) => {
    const emails = splitAndNormalizeEmails(
      getCsvCell(row, "Email", "email"),
    );
    const firstName = getCsvCell(row, "First name", "First Name") || null;
    const lastName = getCsvCell(row, "Last name", "Last Name") || null;

    // Conversions: both Holy Ghost Infilling Date and Baptism Date must be valid
    const hgDate = parseCalendarDate(
      getCsvCell(row, "Membership Field :: Holy Ghost Infilling Date"),
    );
    const baptismDate = parseCalendarDate(
      getCsvCell(row, "Membership Field :: Baptism Date"),
    );
    const conversionDate =
      hgDate && baptismDate
        ? hgDate.date >= baptismDate.date
          ? hgDate
          : baptismDate
        : null;

    // Reproducer dates
    const reproducerDates = parseCalendarDateList(
      getCsvCell(row, "Metrics :: Reproducer"),
    );

    return {
      index,
      emails,
      firstName,
      lastName,
      conversionDate,
      reproducerDates,
    };
  });

  // Overall deduplication for baseline counts
  const allGroups = deduplicateRecordsByEmail(enriched, (r) => r.emails);
  const deduplicatedEmailCount = allGroups.filter((g) => g.isEmailBased).length;
  const deduplicatedPersonCount = allGroups.length;

  // Conversions in calendarYear (deduplicated across qualifying rows)
  const conversionQualifyingRows = enriched.filter(
    (r) => r.conversionDate !== null && r.conversionDate.year === calendarYear,
  );
  const conversionGroups = deduplicateRecordsByEmail(
    conversionQualifyingRows,
    (r) => r.emails,
  );
  const conversionCount = conversionGroups.length;
  const conversionGrowthRate =
    rawRowCount > 0 ? conversionCount / rawRowCount : 0;

  // Annual Reproducers (Major Metric 3.1): any date in calendarYear
  const annualReproducerRows = enriched.filter((r) =>
    r.reproducerDates.some((d) => d.year === calendarYear),
  );
  const annualReproducerGroups = deduplicateRecordsByEmail(
    annualReproducerRows,
    (r) => r.emails,
  );
  const annualReproducerCount = annualReproducerGroups.length;
  const reproducerPercentage =
    rawRowCount > 0 ? annualReproducerCount / rawRowCount : 0;

  // First-time Reproducer Milestones: earliest date per person/row
  const rowsWithReproducerDates = enriched.filter(
    (r) => r.reproducerDates.length > 0,
  );
  const milestoneGroups = deduplicateRecordsByEmail(
    rowsWithReproducerDates,
    (r) => r.emails,
  );

  const milestoneCandidates: ReproducerMilestoneCandidate[] =
    milestoneGroups.map((group) => {
      // reproducerDates are already sorted ascending, so [0] is earliest per row
      let earliest = group.items[0].reproducerDates[0];
      let firstName = group.items[0].firstName;
      let lastName = group.items[0].lastName;

      for (const item of group.items) {
        if (item.reproducerDates[0].date < earliest.date) {
          earliest = item.reproducerDates[0];
        }
        if (!firstName && item.firstName) firstName = item.firstName;
        if (!lastName && item.lastName) lastName = item.lastName;
      }

      const emailNormalized = group.emails[0] ?? null;
      const personKey = emailNormalized
        ? `email:${emailNormalized}`
        : `name:${(firstName ?? "").trim().toLowerCase()}|${(lastName ?? "").trim().toLowerCase()}#${group.items[0].index}`;

      return {
        personKey,
        emails: group.emails,
        emailNormalized,
        firstName,
        lastName,
        earliestDate: earliest.date,
        earliestYear: earliest.year,
        isEmailBased: group.isEmailBased,
      };
    });

  const firstTimeReproducerCount = milestoneCandidates.filter(
    (m) => m.earliestYear === calendarYear,
  ).length;

  return {
    rawRowCount,
    deduplicatedEmailCount,
    deduplicatedPersonCount,
    conversions: {
      conversionCount,
      conversionGrowthRate,
    },
    reproducers: {
      firstTimeReproducerCount,
      annualReproducerCount,
      reproducerPercentage,
    },
    milestoneCandidates,
  };
}

// ============================================================
// Flow B: Service Team Pure Calculation
// ============================================================

export interface ServiceTeamAnalysisResult {
  rawRowCount: number;
  teamRowCount: number;
  deduplicatedEmailCount: number;
}

export function analyzeServiceTeamRows(
  rows: readonly Record<string, string>[],
): ServiceTeamAnalysisResult {
  const enriched = rows.map((row) => ({
    emails: splitAndNormalizeEmails(getCsvCell(row, "Email", "email")),
  }));

  const groups = deduplicateRecordsByEmail(enriched, (r) => r.emails);
  return {
    rawRowCount: rows.length,
    teamRowCount: groups.length,
    deduplicatedEmailCount: groups.filter((g) => g.isEmailBased).length,
  };
}

// ============================================================
// Flow C: BLESS Lights Pure Calculation & Delta Direction
// ============================================================

export interface ParsedBlessLightRow {
  lightId: string | null;
  activity: string | null;
  firstName: string | null;
  lastName: string | null;
  email: string | null;
  emails: string[];
  emailNormalized: string | null;
  homesAdopted: number;
  homesPrayedFor: number;
  totalPrayers: number;
  totalListenEvents: number;
  totalEatEvents: number;
  totalShareEvents: number;
  totalStoryEvents: number;
  believerHomes: number;
  lastActivityRaw: string | null;
  lastActivityYear: number | null;
  neighborhood: string | null;
  city: string | null;
  state: string | null;
  zip: string | null;
}

export interface BlessAnalysisResult {
  rawRowCount: number;
  deduplicatedEmailCount: number;
  totals: BlessMetricTotals;
  parsedRows: ParsedBlessLightRow[];
  peerToPeerCareCount: number;
}

function parseNonNegativeIntCell(raw: string): number {
  const trimmed = raw.trim();
  if (!trimmed || trimmed === "-") return 0;
  const num = Number(trimmed);
  if (!Number.isFinite(num) || num < 0) return 0;
  return Math.trunc(num);
}

function nullableCell(raw: string): string | null {
  const trimmed = raw.trim();
  return trimmed.length > 0 ? trimmed : null;
}

export function analyzeBlessLightsRows(
  rows: readonly Record<string, string>[],
  calendarYear: number,
): BlessAnalysisResult {
  const parsedRows: ParsedBlessLightRow[] = rows.map((row) => {
    const rawEmail = nullableCell(getCsvCell(row, "Email", "email"));
    const emails = splitAndNormalizeEmails(rawEmail);
    const lastActivityRaw = nullableCell(
      getCsvCell(row, "Last Activity", "last_activity"),
    );

    return {
      lightId: nullableCell(getCsvCell(row, "Light ID", "light_id")),
      activity: nullableCell(getCsvCell(row, "Activity", "activity")),
      firstName: nullableCell(getCsvCell(row, "First name", "First Name")),
      lastName: nullableCell(getCsvCell(row, "Last name", "Last Name")),
      email: rawEmail,
      emails,
      emailNormalized: emails[0] ?? null,
      homesAdopted: parseNonNegativeIntCell(
        getCsvCell(row, "Homes Adopted", "homes_adopted"),
      ),
      homesPrayedFor: parseNonNegativeIntCell(
        getCsvCell(row, "Homes Prayed for", "Homes Prayed For"),
      ),
      totalPrayers: parseNonNegativeIntCell(
        getCsvCell(row, "Total Prayers", "total_prayers"),
      ),
      totalListenEvents: parseNonNegativeIntCell(
        getCsvCell(row, "Total Listen events", "Total Listen Events"),
      ),
      totalEatEvents: parseNonNegativeIntCell(
        getCsvCell(row, "Total Eat events", "Total Eat Events"),
      ),
      totalShareEvents: parseNonNegativeIntCell(
        getCsvCell(row, "Total Share events", "Total Share Events"),
      ),
      totalStoryEvents: parseNonNegativeIntCell(
        getCsvCell(row, "Total Story events", "Total Story Events"),
      ),
      believerHomes: parseNonNegativeIntCell(
        getCsvCell(row, "Believer homes", "Believer Homes"),
      ),
      lastActivityRaw,
      lastActivityYear: parseLastActivityYear(lastActivityRaw),
      neighborhood: nullableCell(getCsvCell(row, "Neighborhood")),
      city: nullableCell(getCsvCell(row, "City")),
      state: nullableCell(getCsvCell(row, "State")),
      zip: nullableCell(getCsvCell(row, "Zip")),
    };
  });

  const totals: BlessMetricTotals = {
    totalRows: parsedRows.length,
    totalPrayers: 0,
    totalListenEvents: 0,
    totalEatEvents: 0,
    totalShareEvents: 0,
    totalStoryEvents: 0,
    totalHomesAdopted: 0,
    totalHomesPrayedFor: 0,
    totalBelieverHomes: 0,
  };

  for (const r of parsedRows) {
    totals.totalPrayers += r.totalPrayers;
    totals.totalListenEvents += r.totalListenEvents;
    totals.totalEatEvents += r.totalEatEvents;
    totals.totalShareEvents += r.totalShareEvents;
    totals.totalStoryEvents += r.totalStoryEvents;
    totals.totalHomesAdopted += r.homesAdopted;
    totals.totalHomesPrayedFor += r.homesPrayedFor;
    totals.totalBelieverHomes += r.believerHomes;
  }

  const allGroups = deduplicateRecordsByEmail(parsedRows, (r) => r.emails);
  const deduplicatedEmailCount = allGroups.filter((g) => g.isEmailBased).length;

  // Option A Peer-to-Peer Care: Total Share events > 0 AND last_activity_year === calendarYear
  const peerCareRows = parsedRows.filter(
    (r) => r.totalShareEvents > 0 && r.lastActivityYear === calendarYear,
  );
  const peerCareGroups = deduplicateRecordsByEmail(
    peerCareRows,
    (r) => r.emails,
  );

  return {
    rawRowCount: parsedRows.length,
    deduplicatedEmailCount,
    totals,
    parsedRows,
    peerToPeerCareCount: peerCareGroups.length,
  };
}

export type DeltaDirection = "up" | "down" | "neutral";

/**
 * Compares the current snapshot's net-new delta against the immediately preceding
 * snapshot's net-new delta so the UI can render green up / red down arrows.
 */
export function getBlessDeltaDirection(
  currentDelta: number | undefined,
  previousDelta: number | undefined,
): DeltaDirection {
  if (
    typeof currentDelta !== "number" ||
    !Number.isFinite(currentDelta) ||
    typeof previousDelta !== "number" ||
    !Number.isFinite(previousDelta)
  ) {
    return "neutral";
  }
  if (currentDelta > previousDelta) return "up";
  if (currentDelta < previousDelta) return "down";
  return "neutral";
}

export { computeBlessSnapshotDeltas, type BlessMetricDeltas };
