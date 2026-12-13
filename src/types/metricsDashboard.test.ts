import { describe, expect, it } from "vitest";
import {
  buildReproducerPersonKey,
  calculateServicePercentage,
  computeBlessSnapshotDeltas,
  mapRowToAnnualServiceMetric,
  mapRowToBlessLightSnapshotEntry,
  mapRowToBlessUploadSnapshot,
  mapRowToMetricsCsvUpload,
  mapRowToParticipantReproducerMilestone,
  normalizeEmail,
  parseEarliestReproducerDate,
  validateAnnualServiceMetricRow,
  validateBlessLightSnapshotRow,
  validateBlessUploadSnapshotRow,
  validateMetricsCsvUploadRow,
  validateParticipantReproducerMilestoneRow,
  type AnnualServiceMetricRow,
  type BlessLightSnapshotRow,
  type BlessMetricTotals,
  type BlessUploadSnapshotRow,
  type MetricsCsvUploadRow,
  type ParticipantReproducerMilestoneRow,
} from "./metricsDashboard";

// ============================================================
// Row factories
// ============================================================

function makeCsvUploadRow(
  overrides: Partial<MetricsCsvUploadRow> = {},
): MetricsCsvUploadRow {
  return {
    id: "10000000-0000-0000-0000-000000000001",
    upload_type: "attendance",
    file_name: "currently-attending-ocupc-2026.csv",
    calendar_year: 2026,
    uploaded_at: "2026-06-01T12:00:00.000Z",
    raw_row_count: 420,
    deduplicated_email_count: 390,
    is_active_for_year: true,
    summary: { note: "initial" },
    ...overrides,
  };
}

function makeAnnualServiceRow(
  overrides: Partial<AnnualServiceMetricRow> = {},
): AnnualServiceMetricRow {
  return {
    calendar_year: 2026,
    team_row_count: 84,
    attendance_row_count: 420,
    service_percentage: "20.00",
    source_upload_id: "10000000-0000-0000-0000-000000000002",
    updated_at: "2026-06-01T12:05:00.000Z",
    ...overrides,
  };
}

function makeBlessSnapshotRow(
  overrides: Partial<BlessUploadSnapshotRow> = {},
): BlessUploadSnapshotRow {
  return {
    id: "20000000-0000-0000-0000-000000000001",
    upload_id: "10000000-0000-0000-0000-000000000003",
    file_name: "lights_2026_06.csv",
    calendar_year: 2026,
    uploaded_at: "2026-06-01T12:10:00.000Z",
    previous_snapshot_id: null,
    total_rows: 150,
    total_prayers: 1200,
    total_listen_events: 400,
    total_eat_events: 300,
    total_share_events: 250,
    total_story_events: 100,
    total_homes_adopted: 85,
    total_homes_prayed_for: 70,
    total_believer_homes: 20,
    deltas_from_previous: { totalPrayers: 50, totalShareEvents: 10 },
    previous_deltas: { totalPrayers: 30, totalShareEvents: 8 },
    ...overrides,
  };
}

function makeBlessLightRow(
  overrides: Partial<BlessLightSnapshotRow> = {},
): BlessLightSnapshotRow {
  return {
    id: "30000000-0000-0000-0000-000000000001",
    snapshot_id: "20000000-0000-0000-0000-000000000001",
    light_id: "light-123",
    activity: "active",
    first_name: "Jane",
    last_name: "Doe",
    email: "Jane.Doe@example.com",
    email_normalized: "jane.doe@example.com",
    homes_adopted: 3,
    homes_prayed_for: 2,
    total_prayers: 15,
    total_listen_events: 5,
    total_eat_events: 4,
    total_share_events: 3,
    total_story_events: 1,
    believer_homes: 1,
    last_activity_raw: "2026-05-15",
    last_activity_year: 2026,
    neighborhood: "Oakwood",
    city: "Oceanside",
    state: "CA",
    zip: "92054",
    created_at: "2026-06-01T12:10:00.000Z",
    ...overrides,
  };
}

function makeReproducerRow(
  overrides: Partial<ParticipantReproducerMilestoneRow> = {},
): ParticipantReproducerMilestoneRow {
  return {
    id: "40000000-0000-0000-0000-000000000001",
    person_key: "email:jane.doe@example.com",
    email_normalized: "jane.doe@example.com",
    first_name: "Jane",
    last_name: "Doe",
    first_reproducer_date: "2025-03-14",
    first_reproducer_year: 2025,
    source_upload_id: "10000000-0000-0000-0000-000000000001",
    updated_at: "2026-06-01T12:15:00.000Z",
    ...overrides,
  };
}

// ============================================================
// Normalization & calculation helpers
// ============================================================

describe("normalizeEmail", () => {
  it("trims and lowercases valid emails", () => {
    expect(normalizeEmail("  Jane.Doe@Example.COM ")).toBe(
      "jane.doe@example.com",
    );
  });

  it("returns null for empty, whitespace, or nullish values", () => {
    expect(normalizeEmail("")).toBeNull();
    expect(normalizeEmail("   ")).toBeNull();
    expect(normalizeEmail(null)).toBeNull();
    expect(normalizeEmail(undefined)).toBeNull();
  });
});

describe("buildReproducerPersonKey", () => {
  it("prefers normalized email when available", () => {
    expect(
      buildReproducerPersonKey({
        email: " Alice@Example.com ",
        firstName: "Alice",
        lastName: "Smith",
      }),
    ).toBe("email:alice@example.com");
  });

  it("falls back to normalized first and last name when email is absent", () => {
    expect(
      buildReproducerPersonKey({
        email: "   ",
        firstName: " Alice ",
        lastName: " Smith ",
      }),
    ).toBe("name:alice|smith");
  });

  it("returns null when both email and name are empty", () => {
    expect(buildReproducerPersonKey({})).toBeNull();
    expect(
      buildReproducerPersonKey({ email: "", firstName: " ", lastName: null }),
    ).toBeNull();
  });
});

describe("parseEarliestReproducerDate", () => {
  it("extracts the earliest date from a comma-separated list", () => {
    expect(
      parseEarliestReproducerDate("2026-02-10, 03/14/2024, 2025-01-05"),
    ).toEqual({ date: "2024-03-14", year: 2024 });
  });

  it("handles single M/D/YYYY and ISO timestamps", () => {
    expect(parseEarliestReproducerDate("1/9/2025")).toEqual({
      date: "2025-01-09",
      year: 2025,
    });
    expect(parseEarliestReproducerDate("2023-11-02T14:30:00Z")).toEqual({
      date: "2023-11-02",
      year: 2023,
    });
  });

  it("skips invalid tokens and returns null when none are valid", () => {
    expect(parseEarliestReproducerDate("not-a-date, 2025-06-01")).toEqual({
      date: "2025-06-01",
      year: 2025,
    });
    expect(parseEarliestReproducerDate("2025-02-30, invalid")).toBeNull();
    expect(parseEarliestReproducerDate("")).toBeNull();
    expect(parseEarliestReproducerDate(null)).toBeNull();
  });
});

describe("calculateServicePercentage", () => {
  it("computes percentage rounded to two decimal places", () => {
    expect(calculateServicePercentage(84, 420)).toBe(20);
    expect(calculateServicePercentage(1, 3)).toBe(33.33);
    expect(calculateServicePercentage(0, 100)).toBe(0);
  });

  it("throws when attendanceRowCount <= 0 or teamRowCount < 0", () => {
    expect(() => calculateServicePercentage(10, 0)).toThrow();
    expect(() => calculateServicePercentage(10, -5)).toThrow();
    expect(() => calculateServicePercentage(-1, 100)).toThrow();
  });
});

describe("computeBlessSnapshotDeltas", () => {
  const baseTotals: BlessMetricTotals = {
    totalRows: 100,
    totalPrayers: 500,
    totalListenEvents: 200,
    totalEatEvents: 150,
    totalShareEvents: 80,
    totalStoryEvents: 40,
    totalHomesAdopted: 60,
    totalHomesPrayedFor: 50,
    totalBelieverHomes: 12,
  };

  it("returns empty object when there is no previous snapshot", () => {
    expect(computeBlessSnapshotDeltas(baseTotals, null)).toEqual({});
  });

  it("computes net-new deltas across all cumulative metrics", () => {
    const current: BlessMetricTotals = {
      totalRows: 112,
      totalPrayers: 575,
      totalListenEvents: 215,
      totalEatEvents: 160,
      totalShareEvents: 95,
      totalStoryEvents: 42,
      totalHomesAdopted: 65,
      totalHomesPrayedFor: 55,
      totalBelieverHomes: 14,
    };

    expect(computeBlessSnapshotDeltas(current, baseTotals)).toEqual({
      totalRows: 12,
      totalPrayers: 75,
      totalListenEvents: 15,
      totalEatEvents: 10,
      totalShareEvents: 15,
      totalStoryEvents: 2,
      totalHomesAdopted: 5,
      totalHomesPrayedFor: 5,
      totalBelieverHomes: 2,
    });
  });
});

// ============================================================
// Validators
// ============================================================

describe("validateMetricsCsvUploadRow", () => {
  it("accepts valid rows for all three upload types", () => {
    for (const upload_type of [
      "attendance",
      "service_team",
      "bless_lights",
    ] as const) {
      expect(validateMetricsCsvUploadRow(makeCsvUploadRow({ upload_type }))).toBe(
        true,
      );
    }
  });

  it("rejects invalid upload_type, negative counts, or non-object summary", () => {
    expect(
      validateMetricsCsvUploadRow(makeCsvUploadRow({ upload_type: "other" })),
    ).toBe(false);
    expect(
      validateMetricsCsvUploadRow(makeCsvUploadRow({ raw_row_count: -1 })),
    ).toBe(false);
    expect(
      validateMetricsCsvUploadRow(
        makeCsvUploadRow({ summary: [] as unknown as Record<string, unknown> }),
      ),
    ).toBe(false);
  });
});

describe("validateAnnualServiceMetricRow", () => {
  it("accepts numeric or string service_percentage", () => {
    expect(validateAnnualServiceMetricRow(makeAnnualServiceRow())).toBe(true);
    expect(
      validateAnnualServiceMetricRow(
        makeAnnualServiceRow({ service_percentage: 20.5, source_upload_id: null }),
      ),
    ).toBe(true);
  });

  it("rejects zero attendance_row_count or negative service_percentage", () => {
    expect(
      validateAnnualServiceMetricRow(
        makeAnnualServiceRow({ attendance_row_count: 0 }),
      ),
    ).toBe(false);
    expect(
      validateAnnualServiceMetricRow(
        makeAnnualServiceRow({ service_percentage: -0.5 }),
      ),
    ).toBe(false);
  });
});

describe("validateBlessUploadSnapshotRow", () => {
  it("accepts a valid snapshot row", () => {
    expect(validateBlessUploadSnapshotRow(makeBlessSnapshotRow())).toBe(true);
  });

  it("rejects negative totals or invalid uploaded_at", () => {
    expect(
      validateBlessUploadSnapshotRow(
        makeBlessSnapshotRow({ total_share_events: -1 }),
      ),
    ).toBe(false);
    expect(
      validateBlessUploadSnapshotRow(
        makeBlessSnapshotRow({ uploaded_at: "not-a-date" }),
      ),
    ).toBe(false);
  });
});

describe("validateBlessLightSnapshotRow", () => {
  it("accepts valid row including nullable fields", () => {
    expect(validateBlessLightSnapshotRow(makeBlessLightRow())).toBe(true);
    expect(
      validateBlessLightSnapshotRow(
        makeBlessLightRow({
          email: null,
          email_normalized: null,
          last_activity_year: null,
          neighborhood: null,
        }),
      ),
    ).toBe(true);
  });

  it("rejects non-integer counts or missing snapshot_id", () => {
    expect(
      validateBlessLightSnapshotRow(makeBlessLightRow({ snapshot_id: "" })),
    ).toBe(false);
    expect(
      validateBlessLightSnapshotRow(
        makeBlessLightRow({ total_prayers: 1.5 }),
      ),
    ).toBe(false);
  });
});

describe("validateParticipantReproducerMilestoneRow", () => {
  it("accepts a valid milestone row", () => {
    expect(
      validateParticipantReproducerMilestoneRow(makeReproducerRow()),
    ).toBe(true);
  });

  it("rejects invalid calendar dates or empty person_key", () => {
    expect(
      validateParticipantReproducerMilestoneRow(
        makeReproducerRow({ first_reproducer_date: "2025-02-30" }),
      ),
    ).toBe(false);
    expect(
      validateParticipantReproducerMilestoneRow(
        makeReproducerRow({ person_key: "  " }),
      ),
    ).toBe(false);
  });
});

// ============================================================
// Mappers
// ============================================================

describe("row to model mappers", () => {
  it("maps MetricsCsvUploadRow to camelCase model", () => {
    const model = mapRowToMetricsCsvUpload(makeCsvUploadRow());
    expect(model.uploadType).toBe("attendance");
    expect(model.calendarYear).toBe(2026);
    expect(model.uploadedAt).toBeInstanceOf(Date);
    expect(model.rawRowCount).toBe(420);
    expect(model.deduplicatedEmailCount).toBe(390);
    expect(model.isActiveForYear).toBe(true);
  });

  it("maps AnnualServiceMetricRow to camelCase model with numeric percentage", () => {
    const model = mapRowToAnnualServiceMetric(makeAnnualServiceRow());
    expect(model.calendarYear).toBe(2026);
    expect(model.teamRowCount).toBe(84);
    expect(model.attendanceRowCount).toBe(420);
    expect(model.servicePercentage).toBe(20);
    expect(model.updatedAt).toBeInstanceOf(Date);
  });

  it("maps BlessUploadSnapshotRow to camelCase model and filters non-numeric deltas", () => {
    const model = mapRowToBlessUploadSnapshot(
      makeBlessSnapshotRow({
        deltas_from_previous: {
          totalPrayers: 50,
          totalShareEvents: 10,
          ignoredField: "bad",
        },
      }),
    );
    expect(model.totalShareEvents).toBe(250);
    expect(model.deltasFromPrevious).toEqual({
      totalPrayers: 50,
      totalShareEvents: 10,
    });
    expect(model.previousDeltas).toEqual({
      totalPrayers: 30,
      totalShareEvents: 8,
    });
    expect(model.uploadedAt).toBeInstanceOf(Date);
  });

  it("maps BlessLightSnapshotRow to camelCase model", () => {
    const model = mapRowToBlessLightSnapshotEntry(makeBlessLightRow());
    expect(model.snapshotId).toBe("20000000-0000-0000-0000-000000000001");
    expect(model.emailNormalized).toBe("jane.doe@example.com");
    expect(model.totalShareEvents).toBe(3);
    expect(model.lastActivityYear).toBe(2026);
    expect(model.createdAt).toBeInstanceOf(Date);
  });

  it("maps ParticipantReproducerMilestoneRow to camelCase model", () => {
    const model = mapRowToParticipantReproducerMilestone(makeReproducerRow());
    expect(model.personKey).toBe("email:jane.doe@example.com");
    expect(model.firstReproducerDate).toBe("2025-03-14");
    expect(model.firstReproducerYear).toBe(2025);
    expect(model.updatedAt).toBeInstanceOf(Date);
  });
});
