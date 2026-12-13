import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  ingestAttendanceCsv,
  ingestBlessLightsCsv,
  ingestServiceTeamCsv,
} from "./metricsDashboardService";

let mockIsConfigured = true;
let mockFromImplementation: (table: string) => any;

vi.mock("./supabaseClient", () => ({
  get isSupabaseConfigured() {
    return mockIsConfigured;
  },
  get supabase() {
    if (!mockIsConfigured) return null;
    return {
      from: (table: string) => mockFromImplementation(table),
    };
  },
}));

interface InMemoryDb {
  metrics_csv_uploads: any[];
  annual_service_metrics: any[];
  bless_upload_snapshots: any[];
  bless_light_snapshot_rows: any[];
  participant_reproducer_milestones: any[];
}

function createInMemorySupabase(db: InMemoryDb) {
  let idCounter = 1;
  const nextId = (prefix: string) =>
    `${prefix}-0000-0000-0000-${String(idCounter++).padStart(12, "0")}`;

  return (table: keyof InMemoryDb) => {
    const state = {
      filters: [] as { col: string; val: unknown }[],
      orders: [] as { col: string; ascending: boolean }[],
      limitCount: null as number | null,
      action: "select" as "select" | "insert" | "update" | "upsert",
      payload: null as any,
      onConflict: null as string | null,
    };

    const applyFilters = (rows: any[]) =>
      rows.filter((r) =>
        state.filters.every((f) => r[f.col] === f.val),
      );

    const executeQuery = () => {
      const tableRows = db[table];

      if (state.action === "insert") {
        const items = Array.isArray(state.payload)
          ? state.payload
          : [state.payload];
        const inserted = items.map((item) => ({
          id: item.id ?? nextId("row"),
          uploaded_at: item.uploaded_at ?? new Date().toISOString(),
          updated_at: item.updated_at ?? new Date().toISOString(),
          created_at: item.created_at ?? new Date().toISOString(),
          ...item,
        }));
        tableRows.push(...inserted);
        return { data: Array.isArray(state.payload) ? inserted : inserted[0], error: null };
      }

      if (state.action === "update") {
        const matched = applyFilters(tableRows);
        for (const row of matched) {
          Object.assign(row, state.payload, {
            updated_at: new Date().toISOString(),
          });
        }
        return { data: matched, error: null };
      }

      if (state.action === "upsert") {
        const conflictCol = state.onConflict ?? "id";
        const idx = tableRows.findIndex(
          (r) => r[conflictCol] === state.payload[conflictCol],
        );
        const now = new Date().toISOString();
        if (idx >= 0) {
          tableRows[idx] = { ...tableRows[idx], ...state.payload, updated_at: now };
          return { data: tableRows[idx], error: null };
        }
        const created = {
          id: state.payload.id ?? nextId("row"),
          updated_at: now,
          ...state.payload,
        };
        tableRows.push(created);
        return { data: created, error: null };
      }

      // select
      let result = [...applyFilters(tableRows)];
      if (state.orders.length > 0) {
        result.sort((a, b) => {
          for (const ord of state.orders) {
            if (a[ord.col] === b[ord.col]) continue;
            const cmp = a[ord.col] < b[ord.col] ? -1 : 1;
            return ord.ascending ? cmp : -cmp;
          }
          return 0;
        });
      }
      if (state.limitCount !== null) {
        result = result.slice(0, state.limitCount);
      }
      return { data: result, error: null };
    };

    const builder: any = {
      select: () => builder,
      insert: (payload: any) => {
        state.action = "insert";
        state.payload = payload;
        return builder;
      },
      update: (payload: any) => {
        state.action = "update";
        state.payload = payload;
        return builder;
      },
      upsert: (payload: any, opts?: { onConflict?: string }) => {
        state.action = "upsert";
        state.payload = payload;
        state.onConflict = opts?.onConflict ?? null;
        return builder;
      },
      eq: (col: string, val: unknown) => {
        state.filters.push({ col, val });
        return builder;
      },
      order: (col: string, opts?: { ascending?: boolean }) => {
        state.orders.push({ col, ascending: opts?.ascending ?? true });
        return builder;
      },
      limit: (n: number) => {
        state.limitCount = n;
        return builder;
      },
      single: async () => {
        const res = executeQuery();
        const singleData = Array.isArray(res.data) ? res.data[0] : res.data;
        return { data: singleData ?? null, error: res.error };
      },
      maybeSingle: async () => {
        const res = executeQuery();
        const singleData = Array.isArray(res.data) ? res.data[0] : res.data;
        return { data: singleData ?? null, error: res.error };
      },
      then: (resolve: (val: any) => void, reject?: (err: any) => void) => {
        try {
          resolve(executeQuery());
        } catch (err) {
          if (reject) reject(err);
        }
      },
    };

    return builder;
  };
}

describe("metricsDashboardService", () => {
  let db: InMemoryDb;

  beforeEach(() => {
    mockIsConfigured = true;
    db = {
      metrics_csv_uploads: [],
      annual_service_metrics: [],
      bless_upload_snapshots: [],
      bless_light_snapshot_rows: [],
      participant_reproducer_milestones: [],
    };
    mockFromImplementation = createInMemorySupabase(db) as any;
  });

  it("ingests attendance CSV, deactivates prior active attendance for the year, and inserts/overwrites reproducer milestones", async () => {
    const csv1 = [
      "First name,Last name,Email,Membership Field :: Holy Ghost Infilling Date,Membership Field :: Baptism Date,Metrics :: Reproducer",
      'Stan,Gleason,stan_gleason@hotmail.com;stan.gleason@gmail.com,2025-01-15,2025-02-01,"2024-06-01,2025-05-01"',
      "Alice,Smith,alice@example.com,2025-03-01,2025-04-01,2025-07-10",
    ].join("\n");

    const res1 = await ingestAttendanceCsv({
      csvText: csv1,
      fileName: "currently-attending-ocupc-2025-a.csv",
      calendarYear: 2025,
    });

    expect(res1.upload.isActiveForYear).toBe(true);
    expect(res1.upload.rawRowCount).toBe(2);
    expect(res1.milestonesInserted).toBe(2);
    expect(res1.milestonesUpdated).toBe(0);
    expect(db.participant_reproducer_milestones).toHaveLength(2);

    // Second upload for same year with changed earliest date for Stan
    const csv2 = [
      "First name,Last name,Email,Membership Field :: Holy Ghost Infilling Date,Membership Field :: Baptism Date,Metrics :: Reproducer",
      'Stan,Gleason,stan_gleason@hotmail.com,2025-01-15,2025-02-01,"2023-02-27,2025-05-01"',
      "Alice,Smith,alice@example.com,2025-03-01,2025-04-01,2025-07-10",
    ].join("\n");

    const res2 = await ingestAttendanceCsv({
      csvText: csv2,
      fileName: "currently-attending-ocupc-2025-b.csv",
      calendarYear: 2025,
    });

    expect(res2.milestonesInserted).toBe(0);
    expect(res2.milestonesUpdated).toBe(1);

    const activeAttendance = db.metrics_csv_uploads.filter(
      (u) =>
        u.upload_type === "attendance" &&
        u.calendar_year === 2025 &&
        u.is_active_for_year === true,
    );
    expect(activeAttendance).toHaveLength(1);
    expect(activeAttendance[0].file_name).toBe(
      "currently-attending-ocupc-2025-b.csv",
    );

    const stanMilestone = db.participant_reproducer_milestones.find((m) =>
      (m.email_normalized ?? "").includes("stan_gleason@hotmail.com"),
    );
    expect(stanMilestone.first_reproducer_date).toBe("2023-02-27");
    expect(stanMilestone.first_reproducer_year).toBe(2023);
  });

  it("throws a clear error when ingesting service team CSV without an active attendance CSV for that year", async () => {
    const teamCsv = "First name,Last name\nJohn,Doe\n";
    await expect(
      ingestServiceTeamCsv({
        csvText: teamCsv,
        fileName: "OCUPC Music & Media teams - 2026.csv",
        calendarYear: 2026,
      }),
    ).rejects.toThrow(
      "No active attendance CSV found for 2026. Please upload the 2026 attendance CSV first.",
    );
  });

  it("ingests service team CSV and overwrites annual_service_metrics for the same calendarYear", async () => {
    await ingestAttendanceCsv({
      csvText: "First name,Last name,Email\nA,1,a@x.com\nB,2,b@x.com\nC,3,c@x.com\nD,4,d@x.com\n",
      fileName: "currently-attending-ocupc-2026.csv",
      calendarYear: 2026,
    });

    const first = await ingestServiceTeamCsv({
      csvText: "First name,Last name\nJohn,Doe\n",
      fileName: "OCUPC Music & Media teams - 2026-v1.csv",
      calendarYear: 2026,
    });
    expect(first.serviceMetric.teamRowCount).toBe(1);
    expect(first.serviceMetric.attendanceRowCount).toBe(4);
    expect(first.serviceMetric.servicePercentage).toBe(25);

    const second = await ingestServiceTeamCsv({
      csvText: "First name,Last name\nJohn,Doe\nJane,Smith\n",
      fileName: "OCUPC Music & Media teams - 2026-v2.csv",
      calendarYear: 2026,
    });
    expect(second.serviceMetric.teamRowCount).toBe(2);
    expect(second.serviceMetric.servicePercentage).toBe(50);
    expect(db.annual_service_metrics).toHaveLength(1);
  });

  it("ingests consecutive BLESS lights CSVs, chains deltas_from_previous & previous_deltas, and calculates Option A Peer-to-Peer Care", async () => {
    // Seed 2026 attendance = 4 rows
    await ingestAttendanceCsv({
      csvText: "First name,Last name,Email\nA,1,a@x.com\nB,2,b@x.com\nC,3,c@x.com\nD,4,d@x.com\n",
      fileName: "currently-attending-ocupc-2026.csv",
      calendarYear: 2026,
    });

    const bless1 = [
      "Light ID,Activity,First name,Last name,Homes Adopted,Homes Prayed for,Total Prayers,Total Listen events,Total Eat events,Total Share events,Total Story events,Believer homes,Email,Last Activity,Neighborhood,City,State,Zip",
      "L1,active,Stan,Gleason,1,1,10,2,1,3,0,1,stan@example.com,2026-04-01,Oak,Oceanside,CA,92054",
    ].join("\n");

    const res1 = await ingestBlessLightsCsv({
      csvText: bless1,
      fileName: "lights_2026_04.csv",
      calendarYear: 2026,
    });
    expect(res1.snapshot.deltasFromPrevious).toEqual({});
    expect(res1.snapshot.previousDeltas).toEqual({});
    expect(res1.peerToPeerCareCount).toBe(1);
    expect(res1.peerToPeerCarePercentage).toBe(0.25);

    // Ensure distinct timestamp for ordering in mock DB
    db.bless_upload_snapshots[0].uploaded_at = "2026-04-01T00:00:00.000Z";

    const bless2 = [
      "Light ID,Activity,First name,Last name,Homes Adopted,Homes Prayed for,Total Prayers,Total Listen events,Total Eat events,Total Share events,Total Story events,Believer homes,Email,Last Activity,Neighborhood,City,State,Zip",
      "L1,active,Stan,Gleason,1,1,15,2,1,4,0,1,stan@example.com,2026-05-01,Oak,Oceanside,CA,92054",
      "L2,active,Bob,Lee,1,0,5,1,0,2,0,0,bob@example.com,2025-11-01,Oak,Oceanside,CA,92054",
    ].join("\n");

    const res2 = await ingestBlessLightsCsv({
      csvText: bless2,
      fileName: "lights_2026_05.csv",
      calendarYear: 2026,
    });
    expect(res2.snapshot.previousSnapshotId).toBe(res1.snapshot.id);
    expect(res2.snapshot.deltasFromPrevious.totalPrayers).toBe(10);
    expect(res2.snapshot.deltasFromPrevious.totalShareEvents).toBe(3);
    expect(res2.snapshot.previousDeltas).toEqual({});
    // Bob's Last Activity is 2025, so only Stan (2026) counts for 2026 Peer-to-Peer Care
    expect(res2.peerToPeerCareCount).toBe(1);
    expect(db.bless_light_snapshot_rows).toHaveLength(3);

    db.bless_upload_snapshots[1].uploaded_at = "2026-05-01T00:00:00.000Z";

    const bless3 = [
      "Light ID,Activity,First name,Last name,Homes Adopted,Homes Prayed for,Total Prayers,Total Listen events,Total Eat events,Total Share events,Total Story events,Believer homes,Email,Last Activity,Neighborhood,City,State,Zip",
      "L1,active,Stan,Gleason,1,1,30,2,1,6,0,1,stan@example.com,2026-06-01,Oak,Oceanside,CA,92054",
      "L2,active,Bob,Lee,1,0,10,1,0,2,0,0,bob@example.com,2026-06-02,Oak,Oceanside,CA,92054",
    ].join("\n");

    const res3 = await ingestBlessLightsCsv({
      csvText: bless3,
      fileName: "lights_2026_06.csv",
      calendarYear: 2026,
    });
    expect(res3.snapshot.deltasFromPrevious.totalPrayers).toBe(20);
    expect(res3.snapshot.previousDeltas.totalPrayers).toBe(10);
    expect(res3.peerToPeerCareCount).toBe(2);
    expect(res3.peerToPeerCarePercentage).toBe(0.5);
  });
});
