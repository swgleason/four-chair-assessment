// ============================================================
// Disciple-Making Metrics Dashboard Types, Validators & Mappers
// ============================================================

export const METRICS_CSV_UPLOAD_TYPES = [
  "attendance",
  "service_team",
  "bless_lights",
] as const;

export type MetricsCsvUploadType = (typeof METRICS_CSV_UPLOAD_TYPES)[number];

// ============================================================
// Database row types (snake_case mirrors Supabase columns)
// ============================================================

export interface MetricsCsvUploadRow {
  id: string;
  upload_type: string;
  file_name: string;
  calendar_year: number;
  uploaded_at: string;
  raw_row_count: number;
  deduplicated_email_count: number;
  is_active_for_year: boolean;
  summary: Record<string, unknown>;
}

export interface AnnualServiceMetricRow {
  calendar_year: number;
  team_row_count: number;
  attendance_row_count: number;
  service_percentage: number | string;
  source_upload_id: string | null;
  updated_at: string;
}

export interface BlessUploadSnapshotRow {
  id: string;
  upload_id: string | null;
  file_name: string;
  calendar_year: number;
  uploaded_at: string;
  previous_snapshot_id: string | null;
  total_rows: number;
  total_prayers: number;
  total_listen_events: number;
  total_eat_events: number;
  total_share_events: number;
  total_story_events: number;
  total_homes_adopted: number;
  total_homes_prayed_for: number;
  total_believer_homes: number;
  deltas_from_previous: Record<string, unknown>;
  previous_deltas: Record<string, unknown>;
}

export interface BlessLightSnapshotRow {
  id: string;
  snapshot_id: string;
  light_id: string | null;
  activity: string | null;
  first_name: string | null;
  last_name: string | null;
  email: string | null;
  email_normalized: string | null;
  homes_adopted: number;
  homes_prayed_for: number;
  total_prayers: number;
  total_listen_events: number;
  total_eat_events: number;
  total_share_events: number;
  total_story_events: number;
  believer_homes: number;
  last_activity_raw: string | null;
  last_activity_year: number | null;
  neighborhood: string | null;
  city: string | null;
  state: string | null;
  zip: string | null;
  created_at: string;
}

export interface ParticipantReproducerMilestoneRow {
  id: string;
  person_key: string;
  email_normalized: string | null;
  first_name: string | null;
  last_name: string | null;
  first_reproducer_date: string;
  first_reproducer_year: number;
  source_upload_id: string | null;
  updated_at: string;
}

// ============================================================
// Application model types (camelCase, narrowed types)
// ============================================================

export interface MetricsCsvUpload {
  id: string;
  uploadType: MetricsCsvUploadType;
  fileName: string;
  calendarYear: number;
  uploadedAt: Date;
  rawRowCount: number;
  deduplicatedEmailCount: number;
  isActiveForYear: boolean;
  summary: Record<string, unknown>;
}

export interface AnnualServiceMetric {
  calendarYear: number;
  teamRowCount: number;
  attendanceRowCount: number;
  servicePercentage: number;
  sourceUploadId: string | null;
  updatedAt: Date;
}

export interface BlessMetricTotals {
  totalRows: number;
  totalPrayers: number;
  totalListenEvents: number;
  totalEatEvents: number;
  /** Mapped from CSV column "Total Serve events" (peer-to-peer care / serving). */
  totalShareEvents: number;
  totalStoryEvents: number;
  totalHomesAdopted: number;
  totalHomesPrayedFor: number;
  totalBelieverHomes: number;
}

export type BlessMetricDeltas = Partial<BlessMetricTotals>;

export interface BlessUploadSnapshot extends BlessMetricTotals {
  id: string;
  uploadId: string | null;
  fileName: string;
  calendarYear: number;
  uploadedAt: Date;
  previousSnapshotId: string | null;
  deltasFromPrevious: BlessMetricDeltas;
  previousDeltas: BlessMetricDeltas;
}

export interface BlessLightSnapshotEntry {
  id: string;
  snapshotId: string;
  lightId: string | null;
  activity: string | null;
  firstName: string | null;
  lastName: string | null;
  email: string | null;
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
  createdAt: Date;
}

export interface ParticipantReproducerMilestone {
  id: string;
  personKey: string;
  emailNormalized: string | null;
  firstName: string | null;
  lastName: string | null;
  firstReproducerDate: string;
  firstReproducerYear: number;
  sourceUploadId: string | null;
  updatedAt: Date;
}

export interface MetricsPercentageYearPoint {
  year: number;
  conversionGrowthRate: number | null;
  servicePercentage: number | null;
  peerToPeerCarePercentage: number | null;
  reproducerPercentage: number | null;
}

export interface MetricsReproductionYearPoint {
  year: number;
  peopleDisciplingNewBelievers: number | null;
  spiritualGrandparents: number | null;
}

export interface MultiYearMetricsSeries {
  percentages: MetricsPercentageYearPoint[];
  reproductionAndMultiplication: MetricsReproductionYearPoint[];
  firstTimeReproducerCountsByYear: Record<number, number | null>;
}

// ============================================================
// Shared internal validation & parsing helpers
// ============================================================

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function isNullableString(value: unknown): value is string | null {
  return value === null || typeof value === "string";
}

function isValidIsoTimestamp(value: unknown): value is string {
  return typeof value === "string" && Number.isFinite(Date.parse(value));
}

function isInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value);
}

function isNonNegativeInt(value: unknown): value is number {
  return isInteger(value) && value >= 0;
}

function isNullableInt(value: unknown): value is number | null {
  return value === null || isInteger(value);
}

function parseNumeric(value: unknown): number {
  if (typeof value === "number") return value;
  if (typeof value === "string" && value.trim().length > 0) {
    return Number(value);
  }
  return NaN;
}

function isUploadType(value: unknown): value is MetricsCsvUploadType {
  return (
    typeof value === "string" &&
    (METRICS_CSV_UPLOAD_TYPES as readonly string[]).includes(value)
  );
}

function isValidIsoDateOnly(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim());
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const probe = new Date(Date.UTC(year, month - 1, day));
  return (
    probe.getUTCFullYear() === year &&
    probe.getUTCMonth() === month - 1 &&
    probe.getUTCDate() === day
  );
}

// ============================================================
// Normalization & calculation helpers
// ============================================================

/** Trims and lowercases an email address, returning null if empty. */
export function normalizeEmail(
  email: string | null | undefined,
): string | null {
  if (typeof email !== "string") return null;
  const trimmed = email.trim().toLowerCase();
  return trimmed.length > 0 ? trimmed : null;
}

/**
 * Builds a deterministic person key for reproducer milestone deduplication.
 * Prefers normalized email; falls back to normalized first+last name.
 */
export function buildReproducerPersonKey(params: {
  email?: string | null;
  firstName?: string | null;
  lastName?: string | null;
}): string | null {
  const emailNorm = normalizeEmail(params.email);
  if (emailNorm) {
    return `email:${emailNorm}`;
  }

  const first =
    typeof params.firstName === "string"
      ? params.firstName.trim().toLowerCase()
      : "";
  const last =
    typeof params.lastName === "string"
      ? params.lastName.trim().toLowerCase()
      : "";

  if (first.length === 0 && last.length === 0) {
    return null;
  }

  return `name:${first}|${last}`;
}

function parseSingleCalendarDate(
  token: string,
): { date: string; year: number } | null {
  const trimmed = token.trim();
  if (!trimmed) return null;

  // Match YYYY-MM-DD (optionally followed by time/timezone)
  const isoMatch = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T\s].*)?$/.exec(trimmed);
  if (isoMatch) {
    const year = Number(isoMatch[1]);
    const month = Number(isoMatch[2]);
    const day = Number(isoMatch[3]);
    const iso = `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    return isValidIsoDateOnly(iso) ? { date: iso, year } : null;
  }

  // Match MM/DD/YYYY or M/D/YYYY
  const slashMatch = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(trimmed);
  if (slashMatch) {
    const month = Number(slashMatch[1]);
    const day = Number(slashMatch[2]);
    const year = Number(slashMatch[3]);
    const iso = `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    return isValidIsoDateOnly(iso) ? { date: iso, year } : null;
  }

  return null;
}

/**
 * Parses a comma-separated list of dates from "Metrics :: Reproducer"
 * and returns the earliest valid calendar date (YYYY-MM-DD) and its year.
 */
export function parseEarliestReproducerDate(
  rawValue: string | null | undefined,
): { date: string; year: number } | null {
  if (typeof rawValue !== "string" || rawValue.trim().length === 0) {
    return null;
  }

  let earliest: { date: string; year: number } | null = null;
  for (const part of rawValue.split(",")) {
    const parsed = parseSingleCalendarDate(part);
    if (!parsed) continue;
    if (!earliest || parsed.date < earliest.date) {
      earliest = parsed;
    }
  }

  return earliest;
}

/**
 * Calculates annual service percentage rounded to 2 decimal places.
 * Throws if attendanceRowCount <= 0 or teamRowCount < 0.
 */
export function calculateServicePercentage(
  teamRowCount: number,
  attendanceRowCount: number,
): number {
  if (!Number.isFinite(teamRowCount) || teamRowCount < 0) {
    throw new Error("teamRowCount must be a non-negative number.");
  }
  if (!Number.isFinite(attendanceRowCount) || attendanceRowCount <= 0) {
    throw new Error("attendanceRowCount must be greater than zero.");
  }
  return Math.round((teamRowCount / attendanceRowCount) * 10000) / 100;
}

const BLESS_TOTAL_KEYS: readonly (keyof BlessMetricTotals)[] = [
  "totalRows",
  "totalPrayers",
  "totalListenEvents",
  "totalEatEvents",
  "totalShareEvents",
  "totalStoryEvents",
  "totalHomesAdopted",
  "totalHomesPrayedFor",
  "totalBelieverHomes",
];

/**
 * Computes net-new deltas between the current BLESS snapshot totals and the
 * immediately preceding BLESS snapshot totals. Returns `{}` if no prior snapshot exists.
 */
export function computeBlessSnapshotDeltas(
  current: BlessMetricTotals,
  previous: BlessMetricTotals | null,
): BlessMetricDeltas {
  if (!previous) return {};
  const deltas: BlessMetricDeltas = {};
  for (const key of BLESS_TOTAL_KEYS) {
    deltas[key] = current[key] - previous[key];
  }
  return deltas;
}

// ============================================================
// Row validators
// ============================================================

export function validateMetricsCsvUploadRow(
  value: unknown,
): value is MetricsCsvUploadRow {
  if (!isPlainObject(value)) return false;

  return (
    isNonEmptyString(value.id) &&
    isUploadType(value.upload_type) &&
    isNonEmptyString(value.file_name) &&
    isInteger(value.calendar_year) &&
    isValidIsoTimestamp(value.uploaded_at) &&
    isNonNegativeInt(value.raw_row_count) &&
    isNonNegativeInt(value.deduplicated_email_count) &&
    typeof value.is_active_for_year === "boolean" &&
    isPlainObject(value.summary)
  );
}

export function validateAnnualServiceMetricRow(
  value: unknown,
): value is AnnualServiceMetricRow {
  if (!isPlainObject(value)) return false;

  const pct = parseNumeric(value.service_percentage);
  return (
    isInteger(value.calendar_year) &&
    isNonNegativeInt(value.team_row_count) &&
    isInteger(value.attendance_row_count) &&
    value.attendance_row_count > 0 &&
    Number.isFinite(pct) &&
    pct >= 0 &&
    isNullableString(value.source_upload_id) &&
    isValidIsoTimestamp(value.updated_at)
  );
}

export function validateBlessUploadSnapshotRow(
  value: unknown,
): value is BlessUploadSnapshotRow {
  if (!isPlainObject(value)) return false;

  return (
    isNonEmptyString(value.id) &&
    isNullableString(value.upload_id) &&
    isNonEmptyString(value.file_name) &&
    isInteger(value.calendar_year) &&
    isValidIsoTimestamp(value.uploaded_at) &&
    isNullableString(value.previous_snapshot_id) &&
    isNonNegativeInt(value.total_rows) &&
    isNonNegativeInt(value.total_prayers) &&
    isNonNegativeInt(value.total_listen_events) &&
    isNonNegativeInt(value.total_eat_events) &&
    isNonNegativeInt(value.total_share_events) &&
    isNonNegativeInt(value.total_story_events) &&
    isNonNegativeInt(value.total_homes_adopted) &&
    isNonNegativeInt(value.total_homes_prayed_for) &&
    isNonNegativeInt(value.total_believer_homes) &&
    isPlainObject(value.deltas_from_previous) &&
    isPlainObject(value.previous_deltas)
  );
}

export function validateBlessLightSnapshotRow(
  value: unknown,
): value is BlessLightSnapshotRow {
  if (!isPlainObject(value)) return false;

  return (
    isNonEmptyString(value.id) &&
    isNonEmptyString(value.snapshot_id) &&
    isNullableString(value.light_id) &&
    isNullableString(value.activity) &&
    isNullableString(value.first_name) &&
    isNullableString(value.last_name) &&
    isNullableString(value.email) &&
    isNullableString(value.email_normalized) &&
    isInteger(value.homes_adopted) &&
    isInteger(value.homes_prayed_for) &&
    isInteger(value.total_prayers) &&
    isInteger(value.total_listen_events) &&
    isInteger(value.total_eat_events) &&
    isInteger(value.total_share_events) &&
    isInteger(value.total_story_events) &&
    isInteger(value.believer_homes) &&
    isNullableString(value.last_activity_raw) &&
    isNullableInt(value.last_activity_year) &&
    isNullableString(value.neighborhood) &&
    isNullableString(value.city) &&
    isNullableString(value.state) &&
    isNullableString(value.zip) &&
    isValidIsoTimestamp(value.created_at)
  );
}

export function validateParticipantReproducerMilestoneRow(
  value: unknown,
): value is ParticipantReproducerMilestoneRow {
  if (!isPlainObject(value)) return false;

  return (
    isNonEmptyString(value.id) &&
    isNonEmptyString(value.person_key) &&
    isNullableString(value.email_normalized) &&
    isNullableString(value.first_name) &&
    isNullableString(value.last_name) &&
    isValidIsoDateOnly(value.first_reproducer_date) &&
    isInteger(value.first_reproducer_year) &&
    isNullableString(value.source_upload_id) &&
    isValidIsoTimestamp(value.updated_at)
  );
}

// ============================================================
// Row → model mappers
// ============================================================

export function mapRowToMetricsCsvUpload(
  row: MetricsCsvUploadRow,
): MetricsCsvUpload {
  return {
    id: row.id,
    uploadType: row.upload_type as MetricsCsvUploadType,
    fileName: row.file_name,
    calendarYear: row.calendar_year,
    uploadedAt: new Date(row.uploaded_at),
    rawRowCount: row.raw_row_count,
    deduplicatedEmailCount: row.deduplicated_email_count,
    isActiveForYear: row.is_active_for_year,
    summary: row.summary,
  };
}

export function mapRowToAnnualServiceMetric(
  row: AnnualServiceMetricRow,
): AnnualServiceMetric {
  return {
    calendarYear: row.calendar_year,
    teamRowCount: row.team_row_count,
    attendanceRowCount: row.attendance_row_count,
    servicePercentage: parseNumeric(row.service_percentage),
    sourceUploadId: row.source_upload_id,
    updatedAt: new Date(row.updated_at),
  };
}

function parseBlessDeltas(raw: Record<string, unknown>): BlessMetricDeltas {
  const deltas: BlessMetricDeltas = {};
  for (const key of BLESS_TOTAL_KEYS) {
    const candidate = raw[key];
    if (typeof candidate === "number" && Number.isFinite(candidate)) {
      deltas[key] = candidate;
    }
  }
  return deltas;
}

export function mapRowToBlessUploadSnapshot(
  row: BlessUploadSnapshotRow,
): BlessUploadSnapshot {
  return {
    id: row.id,
    uploadId: row.upload_id,
    fileName: row.file_name,
    calendarYear: row.calendar_year,
    uploadedAt: new Date(row.uploaded_at),
    previousSnapshotId: row.previous_snapshot_id,
    totalRows: row.total_rows,
    totalPrayers: row.total_prayers,
    totalListenEvents: row.total_listen_events,
    totalEatEvents: row.total_eat_events,
    totalShareEvents: row.total_share_events,
    totalStoryEvents: row.total_story_events,
    totalHomesAdopted: row.total_homes_adopted,
    totalHomesPrayedFor: row.total_homes_prayed_for,
    totalBelieverHomes: row.total_believer_homes,
    deltasFromPrevious: parseBlessDeltas(row.deltas_from_previous),
    previousDeltas: parseBlessDeltas(row.previous_deltas),
  };
}

export function mapRowToBlessLightSnapshotEntry(
  row: BlessLightSnapshotRow,
): BlessLightSnapshotEntry {
  return {
    id: row.id,
    snapshotId: row.snapshot_id,
    lightId: row.light_id,
    activity: row.activity,
    firstName: row.first_name,
    lastName: row.last_name,
    email: row.email,
    emailNormalized: row.email_normalized,
    homesAdopted: row.homes_adopted,
    homesPrayedFor: row.homes_prayed_for,
    totalPrayers: row.total_prayers,
    totalListenEvents: row.total_listen_events,
    totalEatEvents: row.total_eat_events,
    totalShareEvents: row.total_share_events,
    totalStoryEvents: row.total_story_events,
    believerHomes: row.believer_homes,
    lastActivityRaw: row.last_activity_raw,
    lastActivityYear: row.last_activity_year,
    neighborhood: row.neighborhood,
    city: row.city,
    state: row.state,
    zip: row.zip,
    createdAt: new Date(row.created_at),
  };
}

export function mapRowToParticipantReproducerMilestone(
  row: ParticipantReproducerMilestoneRow,
): ParticipantReproducerMilestone {
  return {
    id: row.id,
    personKey: row.person_key,
    emailNormalized: row.email_normalized,
    firstName: row.first_name,
    lastName: row.last_name,
    firstReproducerDate: row.first_reproducer_date,
    firstReproducerYear: row.first_reproducer_year,
    sourceUploadId: row.source_upload_id,
    updatedAt: new Date(row.updated_at),
  };
}
