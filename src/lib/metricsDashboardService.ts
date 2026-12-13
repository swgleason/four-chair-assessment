import * as supabaseModule from "./supabaseClient";
import { isSupabaseConfigured, supabase } from "./supabaseClient";
import {
  analyzeAttendanceRows,
  analyzeBlessLightsRows,
  analyzeServiceTeamRows,
  parseCsv,
  type AttendanceAnalysisResult,
} from "./metricsCsvParser";
import {
  calculateServicePercentage,
  computeBlessSnapshotDeltas,
  mapRowToAnnualServiceMetric,
  mapRowToBlessUploadSnapshot,
  mapRowToMetricsCsvUpload,
  type AnnualServiceMetric,
  type AnnualServiceMetricRow,
  type BlessUploadSnapshot,
  type BlessUploadSnapshotRow,
  type MetricsCsvUpload,
  type MetricsCsvUploadRow,
} from "../types/metricsDashboard";

function getClient() {
  const configured =
    supabaseModule.isSupabaseConfigured ?? isSupabaseConfigured;
  const client = supabaseModule.supabase ?? supabase;
  return {
    isConfigured: Boolean(configured && client),
    client,
  };
}

export interface CsvUploadInput {
  csvText: string;
  fileName: string;
  calendarYear: number;
}

function validateUploadInput(input: CsvUploadInput) {
  if (!input.fileName || input.fileName.trim().length === 0) {
    throw new Error("A CSV file name is required.");
  }
  if (
    !Number.isInteger(input.calendarYear) ||
    input.calendarYear < 1900 ||
    input.calendarYear > 2100
  ) {
    throw new Error("Calendar year must be a valid four-digit year.");
  }
  const parsed = parseCsv(input.csvText);
  if (parsed.headers.length === 0) {
    throw new Error(`CSV file "${input.fileName}" is empty or has no headers.`);
  }
  return parsed;
}

async function fetchActiveAttendanceUpload(
  client: NonNullable<typeof supabase>,
  calendarYear: number,
): Promise<MetricsCsvUpload | null> {
  const { data, error } = await client
    .from("metrics_csv_uploads")
    .select("*")
    .eq("upload_type", "attendance")
    .eq("calendar_year", calendarYear)
    .eq("is_active_for_year", true)
    .maybeSingle();

  if (error) {
    throw new Error(
      `Failed to look up attendance upload for ${calendarYear}: ${error.message}`,
    );
  }

  return data ? mapRowToMetricsCsvUpload(data as MetricsCsvUploadRow) : null;
}

// ============================================================
// Flow A: Attendance CSV Ingestion
// ============================================================

export interface IngestAttendanceResult {
  upload: MetricsCsvUpload;
  analysis: AttendanceAnalysisResult;
  milestonesInserted: number;
  milestonesUpdated: number;
}

export async function ingestAttendanceCsv(
  input: CsvUploadInput,
): Promise<IngestAttendanceResult> {
  const parsed = validateUploadInput(input);
  const { isConfigured, client } = getClient();
  if (!isConfigured || !client) {
    throw new Error(
      "Supabase is not configured. Cannot ingest attendance CSV.",
    );
  }

  const analysis = analyzeAttendanceRows(parsed.rows, input.calendarYear);

  // Clear previous active attendance flag for this calendar year so the
  // partial unique index (idx_metrics_csv_uploads_active_attendance_year) holds.
  const { error: deactivateError } = await client
    .from("metrics_csv_uploads")
    .update({ is_active_for_year: false })
    .eq("upload_type", "attendance")
    .eq("calendar_year", input.calendarYear)
    .eq("is_active_for_year", true);

  if (deactivateError) {
    throw new Error(
      `Failed to deactivate prior attendance upload: ${deactivateError.message}`,
    );
  }

  const summary = {
    deduplicatedPersonCount: analysis.deduplicatedPersonCount,
    conversionCount: analysis.conversions.conversionCount,
    conversionGrowthRate: analysis.conversions.conversionGrowthRate,
    firstTimeReproducerCount: analysis.reproducers.firstTimeReproducerCount,
    annualReproducerCount: analysis.reproducers.annualReproducerCount,
    reproducerPercentage: analysis.reproducers.reproducerPercentage,
  };

  const { data: uploadData, error: insertError } = await client
    .from("metrics_csv_uploads")
    .insert({
      upload_type: "attendance",
      file_name: input.fileName.trim(),
      calendar_year: input.calendarYear,
      raw_row_count: analysis.rawRowCount,
      deduplicated_email_count: analysis.deduplicatedEmailCount,
      is_active_for_year: true,
      summary,
    })
    .select()
    .single();

  if (insertError || !uploadData) {
    throw new Error(
      `Failed to save attendance upload: ${insertError?.message ?? "No data returned"}`,
    );
  }

  const upload = mapRowToMetricsCsvUpload(uploadData as MetricsCsvUploadRow);

  // Sync participant_reproducer_milestones
  let milestonesInserted = 0;
  let milestonesUpdated = 0;

  if (analysis.milestoneCandidates.length > 0) {
    const { data: existingRows, error: fetchMilestonesError } = await client
      .from("participant_reproducer_milestones")
      .select("id, person_key, email_normalized, first_reproducer_date");

    if (fetchMilestonesError) {
      throw new Error(
        `Failed to fetch existing reproducer milestones: ${fetchMilestonesError.message}`,
      );
    }

    const existingList = (existingRows ?? []) as {
      id: string;
      person_key: string;
      email_normalized: string | null;
      first_reproducer_date: string;
    }[];

    const byPersonKey = new Map(existingList.map((r) => [r.person_key, r]));
    const byEmail = new Map<string, (typeof existingList)[number]>();
    for (const r of existingList) {
      if (r.email_normalized) {
        for (const email of r.email_normalized.split(";")) {
          const trimmed = email.trim();
          if (trimmed) {
            byEmail.set(trimmed, r);
          }
        }
      }
    }

    const toInsert: Record<string, unknown>[] = [];
    const toUpdate: { id: string; payload: Record<string, unknown> }[] = [];

    for (const candidate of analysis.milestoneCandidates) {
      let matched = byPersonKey.get(candidate.personKey);
      if (!matched && candidate.isEmailBased) {
        for (const email of candidate.emails) {
          const emailMatch = byEmail.get(email);
          if (emailMatch) {
            matched = emailMatch;
            break;
          }
        }
      }

      const persistedEmailNormalized =
        candidate.emails.length > 0 ? candidate.emails.join(";") : null;

      if (!matched) {
        toInsert.push({
          person_key: candidate.personKey,
          email_normalized: persistedEmailNormalized,
          first_name: candidate.firstName,
          last_name: candidate.lastName,
          first_reproducer_date: candidate.earliestDate,
          first_reproducer_year: candidate.earliestYear,
          source_upload_id: upload.id,
        });
      } else if (matched.first_reproducer_date !== candidate.earliestDate) {
        toUpdate.push({
          id: matched.id,
          payload: {
            email_normalized: persistedEmailNormalized,
            first_name: candidate.firstName,
            last_name: candidate.lastName,
            first_reproducer_date: candidate.earliestDate,
            first_reproducer_year: candidate.earliestYear,
            source_upload_id: upload.id,
          },
        });
      }
    }

    if (toInsert.length > 0) {
      const { error: milestoneInsertError } = await client
        .from("participant_reproducer_milestones")
        .insert(toInsert);

      if (milestoneInsertError) {
        throw new Error(
          `Failed to insert reproducer milestones: ${milestoneInsertError.message}`,
        );
      }
      milestonesInserted = toInsert.length;
    }

    for (const item of toUpdate) {
      const { error: milestoneUpdateError } = await client
        .from("participant_reproducer_milestones")
        .update(item.payload)
        .eq("id", item.id);

      if (milestoneUpdateError) {
        throw new Error(
          `Failed to update reproducer milestone: ${milestoneUpdateError.message}`,
        );
      }
      milestonesUpdated++;
    }
  }

  return {
    upload,
    analysis,
    milestonesInserted,
    milestonesUpdated,
  };
}

// ============================================================
// Flow B: Service Team CSV Ingestion
// ============================================================

export interface IngestServiceTeamResult {
  upload: MetricsCsvUpload;
  serviceMetric: AnnualServiceMetric;
}

export async function ingestServiceTeamCsv(
  input: CsvUploadInput,
): Promise<IngestServiceTeamResult> {
  const parsed = validateUploadInput(input);
  const { isConfigured, client } = getClient();
  if (!isConfigured || !client) {
    throw new Error(
      "Supabase is not configured. Cannot ingest service team CSV.",
    );
  }

  const attendanceUpload = await fetchActiveAttendanceUpload(
    client,
    input.calendarYear,
  );
  if (!attendanceUpload || attendanceUpload.rawRowCount <= 0) {
    throw new Error(
      `No active attendance CSV found for ${input.calendarYear}. Please upload the ${input.calendarYear} attendance CSV first.`,
    );
  }

  const teamAnalysis = analyzeServiceTeamRows(parsed.rows);
  const servicePercentage = calculateServicePercentage(
    teamAnalysis.teamRowCount,
    attendanceUpload.rawRowCount,
  );

  const { data: uploadData, error: insertError } = await client
    .from("metrics_csv_uploads")
    .insert({
      upload_type: "service_team",
      file_name: input.fileName.trim(),
      calendar_year: input.calendarYear,
      raw_row_count: teamAnalysis.rawRowCount,
      deduplicated_email_count: teamAnalysis.deduplicatedEmailCount,
      is_active_for_year: true,
      summary: {
        teamRowCount: teamAnalysis.teamRowCount,
        attendanceRowCount: attendanceUpload.rawRowCount,
        servicePercentage,
      },
    })
    .select()
    .single();

  if (insertError || !uploadData) {
    throw new Error(
      `Failed to save service team upload: ${insertError?.message ?? "No data returned"}`,
    );
  }

  const upload = mapRowToMetricsCsvUpload(uploadData as MetricsCsvUploadRow);

  const { data: metricData, error: upsertError } = await client
    .from("annual_service_metrics")
    .upsert(
      {
        calendar_year: input.calendarYear,
        team_row_count: teamAnalysis.teamRowCount,
        attendance_row_count: attendanceUpload.rawRowCount,
        service_percentage: servicePercentage,
        source_upload_id: upload.id,
      },
      { onConflict: "calendar_year" },
    )
    .select()
    .single();

  if (upsertError || !metricData) {
    throw new Error(
      `Failed to save annual service metrics: ${upsertError?.message ?? "No data returned"}`,
    );
  }

  return {
    upload,
    serviceMetric: mapRowToAnnualServiceMetric(
      metricData as AnnualServiceMetricRow,
    ),
  };
}

// ============================================================
// Flow C: BLESS Lights CSV Ingestion
// ============================================================

export interface IngestBlessLightsResult {
  upload: MetricsCsvUpload;
  snapshot: BlessUploadSnapshot;
  peerToPeerCareCount: number;
  peerToPeerCarePercentage: number | null;
  attendanceRowCount: number | null;
}

const BLESS_ROW_BATCH_SIZE = 500;

export async function ingestBlessLightsCsv(
  input: CsvUploadInput,
): Promise<IngestBlessLightsResult> {
  const parsed = validateUploadInput(input);
  const { isConfigured, client } = getClient();
  if (!isConfigured || !client) {
    throw new Error(
      "Supabase is not configured. Cannot ingest BLESS lights CSV.",
    );
  }

  const analysis = analyzeBlessLightsRows(parsed.rows, input.calendarYear);

  // Fetch immediately preceding BLESS snapshot for delta calculations
  const { data: prevSnapshotRow, error: prevError } = await client
    .from("bless_upload_snapshots")
    .select("*")
    .order("uploaded_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (prevError) {
    throw new Error(
      `Failed to fetch previous BLESS snapshot: ${prevError.message}`,
    );
  }

  const previousSnapshot = prevSnapshotRow
    ? mapRowToBlessUploadSnapshot(prevSnapshotRow as BlessUploadSnapshotRow)
    : null;

  const deltasFromPrevious = computeBlessSnapshotDeltas(
    analysis.totals,
    previousSnapshot,
  );
  const previousDeltas = previousSnapshot
    ? previousSnapshot.deltasFromPrevious
    : {};

  // Optional attendance denominator for Option A Peer-to-Peer Care %
  const attendanceUpload = await fetchActiveAttendanceUpload(
    client,
    input.calendarYear,
  );
  const attendanceRowCount =
    attendanceUpload && attendanceUpload.rawRowCount > 0
      ? attendanceUpload.rawRowCount
      : null;
  const peerToPeerCarePercentage =
    attendanceRowCount !== null
      ? analysis.peerToPeerCareCount / attendanceRowCount
      : null;

  const { data: uploadData, error: uploadError } = await client
    .from("metrics_csv_uploads")
    .insert({
      upload_type: "bless_lights",
      file_name: input.fileName.trim(),
      calendar_year: input.calendarYear,
      raw_row_count: analysis.rawRowCount,
      deduplicated_email_count: analysis.deduplicatedEmailCount,
      is_active_for_year: true,
      summary: {
        peerToPeerCareCount: analysis.peerToPeerCareCount,
        peerToPeerCarePercentage,
        attendanceRowCount,
      },
    })
    .select()
    .single();

  if (uploadError || !uploadData) {
    throw new Error(
      `Failed to save BLESS lights upload: ${uploadError?.message ?? "No data returned"}`,
    );
  }

  const upload = mapRowToMetricsCsvUpload(uploadData as MetricsCsvUploadRow);

  const { data: snapshotData, error: snapshotError } = await client
    .from("bless_upload_snapshots")
    .insert({
      upload_id: upload.id,
      file_name: input.fileName.trim(),
      calendar_year: input.calendarYear,
      previous_snapshot_id: previousSnapshot?.id ?? null,
      total_rows: analysis.totals.totalRows,
      total_prayers: analysis.totals.totalPrayers,
      total_listen_events: analysis.totals.totalListenEvents,
      total_eat_events: analysis.totals.totalEatEvents,
      total_share_events: analysis.totals.totalShareEvents,
      total_story_events: analysis.totals.totalStoryEvents,
      total_homes_adopted: analysis.totals.totalHomesAdopted,
      total_homes_prayed_for: analysis.totals.totalHomesPrayedFor,
      total_believer_homes: analysis.totals.totalBelieverHomes,
      deltas_from_previous: deltasFromPrevious,
      previous_deltas: previousDeltas,
    })
    .select()
    .single();

  if (snapshotError || !snapshotData) {
    throw new Error(
      `Failed to save BLESS snapshot: ${snapshotError?.message ?? "No data returned"}`,
    );
  }

  const snapshot = mapRowToBlessUploadSnapshot(
    snapshotData as BlessUploadSnapshotRow,
  );

  if (analysis.parsedRows.length > 0) {
    const rowPayloads = analysis.parsedRows.map((row) => ({
      snapshot_id: snapshot.id,
      light_id: row.lightId,
      activity: row.activity,
      first_name: row.firstName,
      last_name: row.lastName,
      email: row.email,
      email_normalized: row.emailNormalized,
      homes_adopted: row.homesAdopted,
      homes_prayed_for: row.homesPrayedFor,
      total_prayers: row.totalPrayers,
      total_listen_events: row.totalListenEvents,
      total_eat_events: row.totalEatEvents,
      total_share_events: row.totalShareEvents,
      total_story_events: row.totalStoryEvents,
      believer_homes: row.believerHomes,
      last_activity_raw: row.lastActivityRaw,
      last_activity_year: row.lastActivityYear,
      neighborhood: row.neighborhood,
      city: row.city,
      state: row.state,
      zip: row.zip,
    }));

    for (let i = 0; i < rowPayloads.length; i += BLESS_ROW_BATCH_SIZE) {
      const batch = rowPayloads.slice(i, i + BLESS_ROW_BATCH_SIZE);
      const { error: rowsError } = await client
        .from("bless_light_snapshot_rows")
        .insert(batch);

      if (rowsError) {
        throw new Error(
          `Failed to save BLESS light snapshot rows: ${rowsError.message}`,
        );
      }
    }
  }

  return {
    upload,
    snapshot,
    peerToPeerCareCount: analysis.peerToPeerCareCount,
    peerToPeerCarePercentage,
    attendanceRowCount,
  };
}
