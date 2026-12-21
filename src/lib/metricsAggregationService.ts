import { FOCUS_RESPONSES } from "../content/focusResponses";
import { calculateChairScore, type ChairNumber } from "./scoring";
import * as supabaseModule from "./supabaseClient";
import { isSupabaseConfigured, supabase } from "./supabaseClient";
import {
  deduplicateRecordsByEmail,
  getBlessDeltaDirection,
  parseLastActivityYear,
  splitAndNormalizeEmails,
  type DeltaDirection,
} from "./metricsCsvParser";
import {
  mapRowToAnnualServiceMetric,
  mapRowToBlessLightSnapshotEntry,
  mapRowToBlessUploadSnapshot,
  mapRowToMetricsCsvUpload,
  mapRowToParticipantReproducerMilestone,
  type AnnualServiceMetric,
  type AnnualServiceMetricRow,
  type BlessLightSnapshotEntry,
  type BlessLightSnapshotRow,
  type BlessMetricTotals,
  type BlessUploadSnapshot,
  type BlessUploadSnapshotRow,
  type MetricsCsvUpload,
  type MetricsCsvUploadRow,
  type MultiYearMetricsSeries,
  type ParticipantReproducerMilestoneRow,
} from "../types/metricsDashboard";
import {
  getVisitedChairsSorted,
  mapRowToParticipantChairState,
  type ParticipantChairState,
  type ParticipantChairStateRow,
} from "../types/participantTracking";

// ============================================================
// Constants & Focus-Response Exclusion Texts
// ============================================================

export const DISCIPLING_NEW_BELIEVERS_EXCLUSION = FOCUS_RESPONSES[23];
export const SPIRITUAL_GRANDPARENTS_EXCLUSION = FOCUS_RESPONSES[27];

/**
 * Fractional chair_score for Chair 4 with raw section score === 14 (4.67).
 * Any Chair 4 raw score > 14 (>= 15) produces chair_score >= 4.71.
 */
const CHAIR_4_SCORE_14_FRACTIONAL = calculateChairScore(4, 14);

function getClient() {
  const configured =
    supabaseModule.isSupabaseConfigured ?? isSupabaseConfigured;
  const client = supabaseModule.supabase ?? supabase;
  return {
    isConfigured: Boolean(configured && client),
    client,
  };
}

// ============================================================
// Chair 4 Score > 14 & Focus-Response Predicates
// ============================================================

/**
 * Evaluates whether a participant's Chair 4 score is strictly greater than 14.
 * Supports both persisted fractional chair_score (4.00–4.90, where 14 => 4.67
 * and 15 => 4.71) and raw section-4 scores (> 14) if provided directly.
 */
export function isChair4ScoreAbove14(
  currentChair: ChairNumber | null,
  chairScore: number | null,
): boolean {
  if (currentChair !== 4 || chairScore === null || !Number.isFinite(chairScore)) {
    return false;
  }
  if (chairScore > 4.9) {
    return chairScore > 14;
  }
  if (chairScore < 4) {
    return false;
  }
  return chairScore > CHAIR_4_SCORE_14_FRACTIONAL;
}

export function isDisciplingNewBelievers(state: ParticipantChairState): boolean {
  if (state.currentChair !== 4) return false;
  return !state.focusResponses.includes(DISCIPLING_NEW_BELIEVERS_EXCLUSION);
}

export function isSpiritualGrandparent(state: ParticipantChairState): boolean {
  if (!isChair4ScoreAbove14(state.currentChair, state.chairScore)) {
    return false;
  }
  return !state.focusResponses.includes(SPIRITUAL_GRANDPARENTS_EXCLUSION);
}

function getChair4CompletionYear(state: ParticipantChairState): number | null {
  const ts =
    state.currentChairUpdatedAt ?? state.chair4LastAt ?? state.updatedAt;
  if (!ts || !Number.isFinite(ts.getTime())) return null;
  return ts.getUTCFullYear();
}

// ============================================================
// 4-Chair Breakdown, Movement & Multi-Year Aggregation
// ============================================================

export interface ChairBreakdownCounts {
  chair1: number;
  chair2: number;
  chair3: number;
  chair4: number;
  unassigned: number;
  totalParticipants: number;
}

export interface ChairMovementSummary {
  /** Participants who have visited more than one chair. */
  participantsWithMovement: number;
  /** Transition counts formatted as "from->to" (e.g. "1->2", "2->3", "3->4"). */
  transitions: Record<string, number>;
  /** Total participants who have ever visited each chair. */
  visitedCounts: {
    chair1: number;
    chair2: number;
    chair3: number;
    chair4: number;
  };
}

export interface ChairMetricsAggregation {
  reproduction: {
    disciplingNewBelieversForYear: number;
    disciplingNewBelieversAllYears: number;
    disciplingNewBelieversByYear: Record<number, number>;
  };
  multiplication: {
    spiritualGrandparentsForYear: number;
    spiritualGrandparentsAllYears: number;
    spiritualGrandparentsByYear: Record<number, number>;
  };
  chairBreakdown: ChairBreakdownCounts;
  chairMovement: ChairMovementSummary;
}

export function aggregateChairMetrics(
  states: readonly ParticipantChairState[],
  calendarYear: number,
): ChairMetricsAggregation {
  const disciplingByYear: Record<number, number> = {};
  const grandparentsByYear: Record<number, number> = {};
  let disciplingAllYears = 0;
  let grandparentsAllYears = 0;

  const chairBreakdown: ChairBreakdownCounts = {
    chair1: 0,
    chair2: 0,
    chair3: 0,
    chair4: 0,
    unassigned: 0,
    totalParticipants: states.length,
  };

  const transitions: Record<string, number> = {};
  const visitedCounts = {
    chair1: 0,
    chair2: 0,
    chair3: 0,
    chair4: 0,
  };
  let participantsWithMovement = 0;

  for (const state of states) {
    // Current chair breakdown
    if (state.currentChair === 1) chairBreakdown.chair1++;
    else if (state.currentChair === 2) chairBreakdown.chair2++;
    else if (state.currentChair === 3) chairBreakdown.chair3++;
    else if (state.currentChair === 4) chairBreakdown.chair4++;
    else chairBreakdown.unassigned++;

    // Chair movement from per-chair timestamps (chronological ascending)
    const visitedDesc = getVisitedChairsSorted(state);
    const visitedAsc = [...visitedDesc].reverse();

    for (const entry of visitedAsc) {
      if (entry.chair === 1) visitedCounts.chair1++;
      else if (entry.chair === 2) visitedCounts.chair2++;
      else if (entry.chair === 3) visitedCounts.chair3++;
      else if (entry.chair === 4) visitedCounts.chair4++;
    }

    if (visitedAsc.length > 1) {
      participantsWithMovement++;
      for (let i = 1; i < visitedAsc.length; i++) {
        const key = `${visitedAsc[i - 1].chair}->${visitedAsc[i].chair}`;
        transitions[key] = (transitions[key] ?? 0) + 1;
      }
    }

    // Major Metric 3.2: People Discipling New Believers
    if (isDisciplingNewBelievers(state)) {
      disciplingAllYears++;
      const year = getChair4CompletionYear(state);
      if (year !== null) {
        disciplingByYear[year] = (disciplingByYear[year] ?? 0) + 1;
      }
    }

    // Major Metric 4.1: Spiritual Grandparents
    if (isSpiritualGrandparent(state)) {
      grandparentsAllYears++;
      const year = getChair4CompletionYear(state);
      if (year !== null) {
        grandparentsByYear[year] = (grandparentsByYear[year] ?? 0) + 1;
      }
    }
  }

  return {
    reproduction: {
      disciplingNewBelieversForYear: disciplingByYear[calendarYear] ?? 0,
      disciplingNewBelieversAllYears: disciplingAllYears,
      disciplingNewBelieversByYear: disciplingByYear,
    },
    multiplication: {
      spiritualGrandparentsForYear: grandparentsByYear[calendarYear] ?? 0,
      spiritualGrandparentsAllYears: grandparentsAllYears,
      spiritualGrandparentsByYear: grandparentsByYear,
    },
    chairBreakdown,
    chairMovement: {
      participantsWithMovement,
      transitions,
      visitedCounts,
    },
  };
}

// ============================================================
// BLESS Neighborhood Breakdown & Delta Comparisons
// ============================================================

export const NEIGHBORHOOD_LABELS: Record<string, string> = {
  "41-005-0225003":
    "Oregon City – South End / McLoughlin (OR, 97045)",
  "41-005-0225001":
    "Oregon City – Willamette / Holcomb (OR, 97045)",
  "41-005-0226061":
    "Oregon City – Roundtree / McLoughlin (OR, 97045)",
  "41-005-0230022":
    "Oregon City – Cloudview / Carus (OR, 97045)",
  "41-005-0207002":
    "West Linn – Blankenship / Willamette (OR, 97068)",
  "53-011-0412052":
    "Vancouver – NE 92nd / Marrion (WA, 98664)",
};

export function getNeighborhoodLabel(
  code: string | null | undefined,
  city?: string | null,
  state?: string | null,
  zip?: string | null,
): string {
  const normalizedCode = code?.trim();
  if (normalizedCode) {
    const knownLabel = NEIGHBORHOOD_LABELS[normalizedCode];
    if (knownLabel) return knownLabel;
  }

  const locationParts = [city?.trim(), state?.trim(), zip?.trim()].filter(
    (part): part is string => Boolean(part),
  );
  if (locationParts.length > 0) {
    const [locationCity, locationState, locationZip] = locationParts;
    if (locationCity && locationState && locationZip) {
      return `${locationCity}, ${locationState} ${locationZip}`;
    }
    return locationParts.join(" ");
  }

  return normalizedCode ?? "Unassigned";
}

export interface BlessNeighborhoodBreakdownItem {
  neighborhood: string;
  neighborhoodLabel: string;
  city: string | null;
  state: string | null;
  zip: string | null;
  lightCount: number;
  homesAdopted: number;
  homesPrayedFor: number;
  believerHomes: number;
  totalPrayers: number;
  totalListenEvents: number;
  totalEatEvents: number;
  totalShareEvents: number;
  totalStoryEvents: number;
}

export function aggregateBlessNeighborhoods(
  rows: readonly BlessLightSnapshotEntry[],
): BlessNeighborhoodBreakdownItem[] {
  const byNeighborhood = new Map<string, BlessNeighborhoodBreakdownItem>();

  for (const row of rows) {
    const label = row.neighborhood?.trim() || "Unspecified";
    const key = label.toLowerCase();
    let agg = byNeighborhood.get(key);
    if (!agg) {
      agg = {
        neighborhood: label,
        neighborhoodLabel: getNeighborhoodLabel(
          label,
          row.city,
          row.state,
          row.zip,
        ),
        city: row.city?.trim() || null,
        state: row.state?.trim() || null,
        zip: row.zip?.trim() || null,
        lightCount: 0,
        homesAdopted: 0,
        homesPrayedFor: 0,
        believerHomes: 0,
        totalPrayers: 0,
        totalListenEvents: 0,
        totalEatEvents: 0,
        totalShareEvents: 0,
        totalStoryEvents: 0,
      };
      byNeighborhood.set(key, agg);
    } else {
      if (!agg.city && row.city?.trim()) agg.city = row.city.trim();
      if (!agg.state && row.state?.trim()) agg.state = row.state.trim();
      if (!agg.zip && row.zip?.trim()) agg.zip = row.zip.trim();
      if (agg.neighborhoodLabel === "Unassigned") {
        agg.neighborhoodLabel = getNeighborhoodLabel(
          agg.neighborhood,
          agg.city,
          agg.state,
          agg.zip,
        );
      }
    }

    agg.lightCount++;
    agg.homesAdopted += row.homesAdopted;
    agg.homesPrayedFor += row.homesPrayedFor;
    agg.believerHomes += row.believerHomes;
    agg.totalPrayers += row.totalPrayers;
    agg.totalListenEvents += row.totalListenEvents;
    agg.totalEatEvents += row.totalEatEvents;
    agg.totalShareEvents += row.totalShareEvents;
    agg.totalStoryEvents += row.totalStoryEvents;
  }

  return Array.from(byNeighborhood.values()).sort(
    (a, b) =>
      b.homesAdopted - a.homesAdopted ||
      b.totalPrayers - a.totalPrayers ||
      a.neighborhood.localeCompare(b.neighborhood),
  );
}

export interface BlessDeltaComparison {
  metric: keyof BlessMetricTotals;
  currentTotal: number;
  deltaFromPrevious: number | null;
  previousDelta: number | null;
  direction: DeltaDirection;
}

export function calculateTotalNetNewActions(
  deltas: BlessMetricTotals | Partial<BlessMetricTotals>,
): number {
  const actionMetrics = [
    "totalPrayers",
    "totalListenEvents",
    "totalEatEvents",
    "totalShareEvents",
    "totalStoryEvents",
  ] as const;

  return actionMetrics.reduce((total, metric) => {
    const value = deltas[metric];
    return total + (typeof value === "number" && Number.isFinite(value)
      ? Math.max(0, value)
      : 0);
  }, 0);
}

const BLESS_DELTA_METRICS: readonly (keyof BlessMetricTotals)[] = [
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

export function buildBlessDeltaComparisons(
  snapshot: BlessUploadSnapshot | null,
): BlessDeltaComparison[] {
  if (!snapshot) return [];
  return BLESS_DELTA_METRICS.map((metric) => {
    const deltaFromPrevious =
      typeof snapshot.deltasFromPrevious[metric] === "number"
        ? snapshot.deltasFromPrevious[metric]!
        : null;
    const previousDelta =
      typeof snapshot.previousDeltas[metric] === "number"
        ? snapshot.previousDeltas[metric]!
        : null;

    return {
      metric,
      currentTotal: snapshot[metric],
      deltaFromPrevious,
      previousDelta,
      direction: getBlessDeltaDirection(
        deltaFromPrevious ?? undefined,
        previousDelta ?? undefined,
      ),
    };
  });
}

// ============================================================
// Unified Dashboard Snapshot Type & Assembly
// ============================================================

export interface DashboardMetricsSnapshot {
  calendarYear: number;
  availableYears: number[];
  majorMetric1Conversions: {
    conversionCount: number;
    attendanceRowCount: number | null;
    conversionGrowthRate: number | null;
    firstTimeReproducerCount: number;
    firstTimeReproducerCountForYear: number;
    firstTimeReproducerCountAllYears: number;
    activeAttendanceUpload: MetricsCsvUpload | null;
  };
  majorMetric2Service: {
    servicePercentage: number | null;
    teamRowCount: number | null;
    attendanceRowCount: number | null;
    annualServiceMetric: AnnualServiceMetric | null;
    peerToPeerCareCount: number;
    peerToPeerCarePercentage: number | null;
    latestBlessSnapshot: BlessUploadSnapshot | null;
    availableBlessSnapshots: BlessUploadSnapshot[];
    blessDeltaComparisons: BlessDeltaComparison[];
  };
  majorMetric3Reproduction: {
    annualReproducerCount: number;
    attendanceRowCount: number | null;
    reproducerPercentage: number | null;
    disciplingNewBelieversForYear: number;
    disciplingNewBelieversAllYears: number;
    disciplingNewBelieversByYear: Record<number, number>;
  };
  majorMetric4Multiplication: {
    spiritualGrandparentsForYear: number;
    spiritualGrandparentsAllYears: number;
    spiritualGrandparentsByYear: Record<number, number>;
  };
  chairBreakdown: ChairBreakdownCounts;
  chairMovement: ChairMovementSummary;
  blessLightRows: BlessLightSnapshotEntry[];
  blessNeighborhoods: BlessNeighborhoodBreakdownItem[];
  multiYearSeries: MultiYearMetricsSeries;
}

export interface BlessInteractionExportRow {
  name: string;
  email: string;
  calendarYear: number;
  totalBlessInteractions: number;
  listenEvents: number;
  eatEvents: number;
  shareEvents: number;
  storyEvents: number;
  totalPrayers: number;
  lastActivity: string;
}

function getBlessRowEmails(row: BlessLightSnapshotEntry): string[] {
  return Array.from(
    new Set([
      ...splitAndNormalizeEmails(row.emailNormalized),
      ...splitAndNormalizeEmails(row.email),
    ]),
  );
}

function getBlessDisplayName(row: BlessLightSnapshotEntry): string {
  return [row.firstName, row.lastName]
    .map((part) => part?.trim() ?? "")
    .filter(Boolean)
    .join(" ");
}

export function buildBlessInteractionExportRows(
  rows: readonly BlessLightSnapshotEntry[],
  calendarYear: number,
): BlessInteractionExportRow[] {
  const yearRows = rows.filter(
    (row) =>
      row.lastActivityYear === calendarYear &&
      parseLastActivityYear(row.lastActivityRaw) === calendarYear,
  );
  const groups = deduplicateRecordsByEmail(yearRows, getBlessRowEmails);

  return groups
    .map((group) => {
      const listenEvents = group.items.reduce(
        (total, row) => total + row.totalListenEvents,
        0,
      );
      const eatEvents = group.items.reduce(
        (total, row) => total + row.totalEatEvents,
        0,
      );
      const shareEvents = group.items.reduce(
        (total, row) => total + row.totalShareEvents,
        0,
      );
      const storyEvents = group.items.reduce(
        (total, row) => total + row.totalStoryEvents,
        0,
      );
      const totalPrayers = group.items.reduce(
        (total, row) => total + row.totalPrayers,
        0,
      );
      const name =
        group.items.map(getBlessDisplayName).find((value) => value.length > 0) ??
        group.emails[0] ??
        "Anonymous";

      return {
        name,
        email: group.emails.join("; "),
        calendarYear,
        totalBlessInteractions:
          listenEvents + eatEvents + shareEvents + storyEvents,
        listenEvents,
        eatEvents,
        shareEvents,
        storyEvents,
        totalPrayers,
        lastActivity:
          group.items.find((row) => row.lastActivityRaw?.trim())
            ?.lastActivityRaw?.trim() ?? "",
      };
    })
    .sort(
      (a, b) =>
        b.totalBlessInteractions - a.totalBlessInteractions ||
        a.name.localeCompare(b.name) ||
        a.email.localeCompare(b.email),
    );
}

function readSummaryNumber(
  summary: Record<string, unknown> | undefined,
  key: string,
): number | null {
  if (!summary) return null;
  const val = summary[key];
  return typeof val === "number" && Number.isFinite(val) ? val : null;
}

export function computePeerToPeerCareFromRows(
  blessRows: readonly BlessLightSnapshotEntry[],
  calendarYear: number,
  attendanceRowCount: number | null,
): { count: number; percentage: number | null } {
  const qualifying = blessRows.filter(
    (r) => r.totalShareEvents > 0 && r.lastActivityYear === calendarYear,
  );
  const groups = deduplicateRecordsByEmail(qualifying, (r) =>
    splitAndNormalizeEmails(r.emailNormalized ?? r.email),
  );
  const count = groups.length;
  const percentage =
    attendanceRowCount !== null && attendanceRowCount > 0
      ? count / attendanceRowCount
      : null;

  return { count, percentage };
}

// ============================================================
// Supabase Query & Aggregation Orchestrator
// ============================================================

export async function fetchDashboardMetrics(
  calendarYear: number,
  selectedBlessSnapshotId?: string,
): Promise<DashboardMetricsSnapshot> {
  if (!Number.isInteger(calendarYear) || calendarYear < 1900 || calendarYear > 2100) {
    throw new Error("Calendar year must be a valid four-digit year.");
  }

  const { isConfigured, client } = getClient();
  if (!isConfigured || !client) {
    throw new Error(
      "Supabase is not configured. Cannot load dashboard metrics.",
    );
  }

  const [
    uploadsRes,
    milestonesRes,
    serviceRes,
    snapshotsRes,
    chairStatesRes,
  ] = await Promise.all([
    client
      .from("metrics_csv_uploads")
      .select("*")
      .order("uploaded_at", { ascending: false }),
    client
      .from("participant_reproducer_milestones")
      .select("*"),
    client.from("annual_service_metrics").select("*"),
    client
      .from("bless_upload_snapshots")
      .select("*")
      .order("uploaded_at", { ascending: false })
      .order("id", { ascending: false })
      .limit(20),
    client.from("participant_chair_states").select("*"),
  ]);

  if (uploadsRes.error) {
    throw new Error(`Failed to fetch CSV uploads: ${uploadsRes.error.message}`);
  }
  if (milestonesRes.error) {
    throw new Error(
      `Failed to fetch reproducer milestones: ${milestonesRes.error.message}`,
    );
  }
  if (serviceRes.error) {
    throw new Error(
      `Failed to fetch annual service metrics: ${serviceRes.error.message}`,
    );
  }
  if (snapshotsRes.error) {
    throw new Error(
      `Failed to fetch BLESS snapshots: ${snapshotsRes.error.message}`,
    );
  }
  if (chairStatesRes.error) {
    throw new Error(
      `Failed to fetch participant chair states: ${chairStatesRes.error.message}`,
    );
  }

  const allUploads = ((uploadsRes.data ?? []) as MetricsCsvUploadRow[]).map(
    mapRowToMetricsCsvUpload,
  );
  const activeAttendanceUpload =
    allUploads.find(
      (u) =>
        u.uploadType === "attendance" &&
        u.calendarYear === calendarYear &&
        u.isActiveForYear,
    ) ?? null;

  const attendanceRowCount =
    activeAttendanceUpload && activeAttendanceUpload.rawRowCount > 0
      ? activeAttendanceUpload.rawRowCount
      : null;

  const milestones = (
    (milestonesRes.data ?? []) as ParticipantReproducerMilestoneRow[]
  ).map(mapRowToParticipantReproducerMilestone);

  const allAnnualServiceMetrics = (
    (serviceRes.data ?? []) as AnnualServiceMetricRow[]
  ).map(mapRowToAnnualServiceMetric);
  const annualServiceMetric =
    allAnnualServiceMetrics.find(
      (metric) => metric.calendarYear === calendarYear,
    ) ?? null;

  const allSnapshots = (
    (snapshotsRes.data ?? []) as BlessUploadSnapshotRow[]
  ).map(mapRowToBlessUploadSnapshot);

  // Prefer explicitly selected BLESS snapshot, else latest for calendarYear, else overall latest
  const selectedBlessSnapshot =
    (selectedBlessSnapshotId
      ? allSnapshots.find((s) => s.id === selectedBlessSnapshotId)
      : undefined) ??
    allSnapshots.find((s) => s.calendarYear === calendarYear) ??
    allSnapshots[0] ??
    null;

  let allBlessRows: BlessLightSnapshotEntry[] = [];
  if (allSnapshots.length > 0) {
    const { data: rowsData, error: rowsError } = await client
      .from("bless_light_snapshot_rows")
      .select("*")
      .in(
        "snapshot_id",
        allSnapshots.map((snapshot) => snapshot.id),
      );

    if (rowsError) {
      throw new Error(
        `Failed to fetch BLESS snapshot rows: ${rowsError.message}`,
      );
    }

    allBlessRows = ((rowsData ?? []) as BlessLightSnapshotRow[]).map(
      mapRowToBlessLightSnapshotEntry,
    );
  }
  const blessRows = selectedBlessSnapshot
    ? allBlessRows.filter((row) => row.snapshotId === selectedBlessSnapshot.id)
    : [];

  const chairStates = (
    (chairStatesRes.data ?? []) as ParticipantChairStateRow[]
  ).map(mapRowToParticipantChairState);

  const chairAggregation = aggregateChairMetrics(chairStates, calendarYear);

  // Major Metric 1: Conversions & First-Time Reproducers
  const conversionCount =
    readSummaryNumber(activeAttendanceUpload?.summary, "conversionCount") ?? 0;
  const conversionGrowthRate =
    readSummaryNumber(activeAttendanceUpload?.summary, "conversionGrowthRate") ??
    (attendanceRowCount !== null ? conversionCount / attendanceRowCount : null);

  const milestonesForYear = milestones.filter(
    (m) => m.firstReproducerYear === calendarYear,
  );
  const firstTimeReproducerCountForYear =
    milestones.length > 0
      ? milestonesForYear.length
      : (readSummaryNumber(
          activeAttendanceUpload?.summary,
          "firstTimeReproducerCount",
        ) ?? 0);
  const firstTimeReproducerCountAllYears =
    milestones.length > 0
      ? milestones.length
      : firstTimeReproducerCountForYear;

  // Major Metric 2: Service & Option A Peer-to-Peer Care
  const peerToPeerCare = computePeerToPeerCareFromRows(
    blessRows,
    calendarYear,
    attendanceRowCount,
  );

  // Major Metric 3: Annual Reproducers
  const annualReproducerCount =
    readSummaryNumber(
      activeAttendanceUpload?.summary,
      "annualReproducerCount",
    ) ?? 0;
  const reproducerPercentage =
    readSummaryNumber(
      activeAttendanceUpload?.summary,
      "reproducerPercentage",
    ) ??
    (attendanceRowCount !== null
      ? annualReproducerCount / attendanceRowCount
      : null);

  // Collect available years across uploads, snapshots, and chair completions
  const yearSet = new Set<number>([calendarYear]);
  for (const u of allUploads) yearSet.add(u.calendarYear);
  for (const s of allSnapshots) yearSet.add(s.calendarYear);
  for (const y of Object.keys(
    chairAggregation.reproduction.disciplingNewBelieversByYear,
  )) {
    yearSet.add(Number(y));
  }
  for (const y of Object.keys(
    chairAggregation.multiplication.spiritualGrandparentsByYear,
  )) {
    yearSet.add(Number(y));
  }

  for (const m of milestones) yearSet.add(m.firstReproducerYear);

  const availableYears = Array.from(yearSet).sort((a, b) => a - b);
  const activeAttendanceByYear = new Map(
    allUploads
      .filter(
        (upload) =>
          upload.uploadType === "attendance" && upload.isActiveForYear,
      )
      .map((upload) => [upload.calendarYear, upload]),
  );
  const annualServiceByYear = new Map(
    allAnnualServiceMetrics.map((metric) => [metric.calendarYear, metric]),
  );
  const latestBlessSnapshotByYear = new Map<number, BlessUploadSnapshot>();
  for (const snapshot of allSnapshots) {
    const current = latestBlessSnapshotByYear.get(snapshot.calendarYear);
    if (
      !current ||
      snapshot.uploadedAt.getTime() > current.uploadedAt.getTime()
    ) {
      latestBlessSnapshotByYear.set(snapshot.calendarYear, snapshot);
    }
  }

  const firstTimeReproducerCountsByYear: Record<number, number | null> = {};
  const percentages = availableYears.map((year) => {
    const attendanceUpload = activeAttendanceByYear.get(year) ?? null;
    const uploadSummary = attendanceUpload?.summary;
    const attendanceCount =
      attendanceUpload && attendanceUpload.rawRowCount > 0
        ? attendanceUpload.rawRowCount
        : null;
    const conversionCount =
      readSummaryNumber(uploadSummary, "conversionCount") ?? 0;
    const annualReproducerCount =
      readSummaryNumber(uploadSummary, "annualReproducerCount") ?? 0;
    const snapshot = latestBlessSnapshotByYear.get(year) ?? null;
    const snapshotRows = snapshot
      ? allBlessRows.filter((row) => row.snapshotId === snapshot.id)
      : [];
    const peerToPeerCare = computePeerToPeerCareFromRows(
      snapshotRows,
      year,
      attendanceCount,
    );
    const milestoneCount = milestones.filter(
      (milestone) => milestone.firstReproducerYear === year,
    ).length;
    const fallbackFirstTimeCount =
      readSummaryNumber(uploadSummary, "firstTimeReproducerCount") ?? null;
    firstTimeReproducerCountsByYear[year] =
      milestones.length > 0 ? milestoneCount : fallbackFirstTimeCount;

    return {
      year,
      conversionGrowthRate:
        readSummaryNumber(uploadSummary, "conversionGrowthRate") ??
        (attendanceCount !== null ? conversionCount / attendanceCount : null),
      servicePercentage:
        annualServiceByYear.get(year)?.servicePercentage ?? null,
      peerToPeerCarePercentage: peerToPeerCare.percentage,
      reproducerPercentage:
        readSummaryNumber(uploadSummary, "reproducerPercentage") ??
        (attendanceCount !== null
          ? annualReproducerCount / attendanceCount
          : null),
    };
  });

  const reproductionAndMultiplication = availableYears.map((year) => ({
    year,
    peopleDisciplingNewBelievers:
      chairAggregation.reproduction.disciplingNewBelieversByYear[year] ?? null,
    spiritualGrandparents:
      chairAggregation.multiplication.spiritualGrandparentsByYear[year] ?? null,
  }));

  return {
    calendarYear,
    availableYears: [...availableYears].sort((a, b) => b - a),
    majorMetric1Conversions: {
      conversionCount,
      attendanceRowCount,
      conversionGrowthRate,
      firstTimeReproducerCount: firstTimeReproducerCountForYear,
      firstTimeReproducerCountForYear,
      firstTimeReproducerCountAllYears,
      activeAttendanceUpload,
    },
    majorMetric2Service: {
      servicePercentage: annualServiceMetric?.servicePercentage ?? null,
      teamRowCount: annualServiceMetric?.teamRowCount ?? null,
      attendanceRowCount:
        annualServiceMetric?.attendanceRowCount ?? attendanceRowCount,
      annualServiceMetric,
      peerToPeerCareCount: peerToPeerCare.count,
      peerToPeerCarePercentage: peerToPeerCare.percentage,
      latestBlessSnapshot: selectedBlessSnapshot,
      availableBlessSnapshots: allSnapshots,
      blessDeltaComparisons: buildBlessDeltaComparisons(selectedBlessSnapshot),
    },
    majorMetric3Reproduction: {
      annualReproducerCount,
      attendanceRowCount,
      reproducerPercentage,
      disciplingNewBelieversForYear:
        chairAggregation.reproduction.disciplingNewBelieversForYear,
      disciplingNewBelieversAllYears:
        chairAggregation.reproduction.disciplingNewBelieversAllYears,
      disciplingNewBelieversByYear:
        chairAggregation.reproduction.disciplingNewBelieversByYear,
    },
    majorMetric4Multiplication: {
      spiritualGrandparentsForYear:
        chairAggregation.multiplication.spiritualGrandparentsForYear,
      spiritualGrandparentsAllYears:
        chairAggregation.multiplication.spiritualGrandparentsAllYears,
      spiritualGrandparentsByYear:
        chairAggregation.multiplication.spiritualGrandparentsByYear,
    },
    chairBreakdown: chairAggregation.chairBreakdown,
    chairMovement: chairAggregation.chairMovement,
    blessLightRows: blessRows,
    blessNeighborhoods: aggregateBlessNeighborhoods(blessRows),
    multiYearSeries: {
      percentages,
      reproductionAndMultiplication,
      firstTimeReproducerCountsByYear,
    },
  };
}
