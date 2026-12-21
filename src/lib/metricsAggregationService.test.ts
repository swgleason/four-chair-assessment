import { beforeEach, describe, expect, it, vi } from "vitest";
import { calculateChairScore } from "./scoring";
import {
  aggregateBlessNeighborhoods,
  buildBlessInteractionExportRows,
  aggregateChairMetrics,
  buildBlessDeltaComparisons,
  calculateTotalNetNewActions,
  computePeerToPeerCareFromRows,
  DISCIPLING_NEW_BELIEVERS_EXCLUSION,
  fetchDashboardMetrics,
  getNeighborhoodLabel,
  isChair4ScoreAbove14,
  isDisciplingNewBelievers,
  isSpiritualGrandparent,
  NEIGHBORHOOD_LABELS,
  SPIRITUAL_GRANDPARENTS_EXCLUSION,
} from "./metricsAggregationService";
import type { BlessLightSnapshotEntry, BlessUploadSnapshot } from "../types/metricsDashboard";
import type { ParticipantChairState } from "../types/participantTracking";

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

function makeChairState(
  overrides: Partial<ParticipantChairState> = {},
): ParticipantChairState {
  return {
    userId: "u-1",
    email: "person@example.com",
    displayName: "Person One",
    currentChair: 4,
    currentChairUpdatedAt: new Date("2026-04-10T00:00:00.000Z"),
    chair1LastAt: null,
    chair2LastAt: null,
    chair3LastAt: null,
    chair4LastAt: new Date("2026-04-10T00:00:00.000Z"),
    chairScore: calculateChairScore(4, 15),
    focusResponses: [],
    inProgressState: null,
    updatedAt: new Date("2026-04-10T00:00:00.000Z"),
    ...overrides,
  };
}

function makeBlessEntry(
  overrides: Partial<BlessLightSnapshotEntry> = {},
): BlessLightSnapshotEntry {
  return {
    id: "b-1",
    snapshotId: "snap-1",
    lightId: "L1",
    activity: "active",
    firstName: "Stan",
    lastName: "Gleason",
    email: "stan@example.com",
    emailNormalized: "stan@example.com",
    homesAdopted: 2,
    homesPrayedFor: 1,
    totalPrayers: 10,
    totalListenEvents: 3,
    totalEatEvents: 2,
    totalShareEvents: 4,
    totalStoryEvents: 1,
    believerHomes: 1,
    lastActivityRaw: "2026-05-01",
    lastActivityYear: 2026,
    neighborhood: "Oakwood",
    city: "Oceanside",
    state: "CA",
    zip: "92054",
    createdAt: new Date("2026-06-01T00:00:00.000Z"),
    ...overrides,
  };
}

describe("Chair 4 score > 14 & focus-response predicates", () => {
  it("enforces strictly greater than 14 for Chair 4 scores", () => {
    // Raw 14 => fractional 4.67 (not > 14)
    expect(isChair4ScoreAbove14(4, calculateChairScore(4, 14))).toBe(false);
    // Raw 15 => fractional 4.71 (> 14)
    expect(isChair4ScoreAbove14(4, calculateChairScore(4, 15))).toBe(true);
    // Raw 21 => capped 4.9 (> 14)
    expect(isChair4ScoreAbove14(4, calculateChairScore(4, 21))).toBe(true);
    // Raw section score passed directly
    expect(isChair4ScoreAbove14(4, 14)).toBe(false);
    expect(isChair4ScoreAbove14(4, 15)).toBe(true);
    // Non-Chair 4 or null
    expect(isChair4ScoreAbove14(3, 3.9)).toBe(false);
    expect(isChair4ScoreAbove14(4, null)).toBe(false);
  });

  it("evaluates People Discipling New Believers (Chair 4 without Q23 focus response)", () => {
    expect(isDisciplingNewBelievers(makeChairState({ currentChair: 4 }))).toBe(true);
    expect(
      isDisciplingNewBelievers(
        makeChairState({
          currentChair: 4,
          focusResponses: [DISCIPLING_NEW_BELIEVERS_EXCLUSION],
        }),
      ),
    ).toBe(false);
    expect(isDisciplingNewBelievers(makeChairState({ currentChair: 3 }))).toBe(false);
  });

  it("evaluates Spiritual Grandparents (Chair 4 score > 14 without Q27 focus response)", () => {
    expect(
      isSpiritualGrandparent(
        makeChairState({
          currentChair: 4,
          chairScore: calculateChairScore(4, 15),
          focusResponses: [],
        }),
      ),
    ).toBe(true);

    // Excluded by Q27 focus response
    expect(
      isSpiritualGrandparent(
        makeChairState({
          currentChair: 4,
          chairScore: calculateChairScore(4, 18),
          focusResponses: [SPIRITUAL_GRANDPARENTS_EXCLUSION],
        }),
      ),
    ).toBe(false);

    // Excluded by score === 14
    expect(
      isSpiritualGrandparent(
        makeChairState({
          currentChair: 4,
          chairScore: calculateChairScore(4, 14),
          focusResponses: [],
        }),
      ),
    ).toBe(false);
  });
});

describe("aggregateChairMetrics", () => {
  it("computes year-by-year and all-years totals, 4-chair breakdown, and chair transitions", () => {
    const states: ParticipantChairState[] = [
      // Moved 1 -> 2 -> 3 -> 4 in 2026; qualifies for both Discipling & Grandparent
      makeChairState({
        userId: "u1",
        currentChair: 4,
        chairScore: calculateChairScore(4, 16),
        chair1LastAt: new Date("2024-01-01T00:00:00.000Z"),
        chair2LastAt: new Date("2025-01-01T00:00:00.000Z"),
        chair3LastAt: new Date("2025-06-01T00:00:00.000Z"),
        chair4LastAt: new Date("2026-02-01T00:00:00.000Z"),
        currentChairUpdatedAt: new Date("2026-02-01T00:00:00.000Z"),
      }),
      // Chair 4 in 2025 with score 14 and Q23 focus response -> not Discipling, not Grandparent
      makeChairState({
        userId: "u2",
        currentChair: 4,
        chairScore: calculateChairScore(4, 14),
        focusResponses: [DISCIPLING_NEW_BELIEVERS_EXCLUSION],
        chair4LastAt: new Date("2025-08-01T00:00:00.000Z"),
        currentChairUpdatedAt: new Date("2025-08-01T00:00:00.000Z"),
      }),
      // Chair 4 in 2025 with score 17 -> qualifies for both in 2025
      makeChairState({
        userId: "u3",
        currentChair: 4,
        chairScore: calculateChairScore(4, 17),
        chair3LastAt: new Date("2024-05-01T00:00:00.000Z"),
        chair4LastAt: new Date("2025-09-01T00:00:00.000Z"),
        currentChairUpdatedAt: new Date("2025-09-01T00:00:00.000Z"),
      }),
      // Chair 2 participant
      makeChairState({
        userId: "u4",
        currentChair: 2,
        chairScore: 2.5,
        chair1LastAt: new Date("2025-01-01T00:00:00.000Z"),
        chair2LastAt: new Date("2026-01-15T00:00:00.000Z"),
        chair4LastAt: null,
        currentChairUpdatedAt: new Date("2026-01-15T00:00:00.000Z"),
      }),
      // Unassigned participant
      makeChairState({
        userId: "u5",
        currentChair: null,
        chairScore: null,
        chair4LastAt: null,
        currentChairUpdatedAt: null,
      }),
    ];

    const agg = aggregateChairMetrics(states, 2026);

    expect(agg.reproduction.disciplingNewBelieversForYear).toBe(1);
    expect(agg.reproduction.disciplingNewBelieversAllYears).toBe(2);
    expect(agg.reproduction.disciplingNewBelieversByYear).toEqual({
      2025: 1,
      2026: 1,
    });

    expect(agg.multiplication.spiritualGrandparentsForYear).toBe(1);
    expect(agg.multiplication.spiritualGrandparentsAllYears).toBe(2);
    expect(agg.multiplication.spiritualGrandparentsByYear).toEqual({
      2025: 1,
      2026: 1,
    });

    expect(agg.chairBreakdown).toEqual({
      chair1: 0,
      chair2: 1,
      chair3: 0,
      chair4: 3,
      unassigned: 1,
      totalParticipants: 5,
    });

    expect(agg.chairMovement.participantsWithMovement).toBe(3);
    expect(agg.chairMovement.transitions).toEqual({
      "1->2": 2,
      "2->3": 1,
      "3->4": 2,
    });
  });
});

describe("aggregateBlessNeighborhoods & computePeerToPeerCareFromRows", () => {
  it("returns known neighborhood labels and clean fallbacks", () => {
    expect(
      getNeighborhoodLabel(" 41-005-0225003 "),
    ).toBe("Oregon City – South End / McLoughlin (OR, 97045)");
    expect(NEIGHBORHOOD_LABELS["53-011-0412052"]).toBe(
      "Vancouver – NE 92nd / Marrion (WA, 98664)",
    );
    expect(getNeighborhoodLabel("41-999-0000001", "Test City", "OR", "97045"))
      .toBe("Test City, OR 97045");
    expect(getNeighborhoodLabel("41-999-0000001")).toBe(
      "41-999-0000001",
    );
    expect(getNeighborhoodLabel(null)).toBe("Unassigned");
  });

  it("groups BLESS rows by neighborhood and sums all metrics", () => {
    const rows = [
      makeBlessEntry({
        neighborhood: "Oakwood",
        homesAdopted: 3,
        totalPrayers: 12,
        totalShareEvents: 4,
      }),
      makeBlessEntry({
        id: "b-2",
        neighborhood: "oakwood",
        homesAdopted: 2,
        totalPrayers: 8,
        totalShareEvents: 1,
      }),
      makeBlessEntry({
        id: "b-3",
        neighborhood: null,
        city: "Vista",
        homesAdopted: 1,
        totalPrayers: 5,
      }),
    ];

    const neighborhoods = aggregateBlessNeighborhoods(rows);
    expect(neighborhoods).toHaveLength(2);
    expect(neighborhoods[0]).toMatchObject({
      neighborhood: "Oakwood",
      neighborhoodLabel: "Oceanside, CA 92054",
      lightCount: 2,
      homesAdopted: 5,
      totalPrayers: 20,
      totalShareEvents: 5,
    });
    expect(neighborhoods[1]).toMatchObject({
      neighborhood: "Unspecified",
      neighborhoodLabel: "Vista, CA 92054",
      city: "Vista",
      lightCount: 1,
      homesAdopted: 1,
    });
  });

  it("builds non-prayer BLESS interaction totals and sorts greatest to least", () => {
    const rows = buildBlessInteractionExportRows(
      [
        makeBlessEntry({
          id: "low",
          firstName: "Lowest",
          email: "lowest@example.com",
          emailNormalized: "lowest@example.com",
          totalListenEvents: 1,
          totalEatEvents: 1,
          totalShareEvents: 1,
          totalStoryEvents: 1,
          totalPrayers: 900,
        }),
        makeBlessEntry({
          id: "high",
          firstName: "Greatest",
          email: "greatest@example.com",
          emailNormalized: "greatest@example.com",
          totalListenEvents: 4,
          totalEatEvents: 3,
          totalShareEvents: 2,
          totalStoryEvents: 1,
          totalPrayers: 0,
        }),
        makeBlessEntry({
          id: "middle",
          firstName: "Middle",
          email: "middle@example.com",
          emailNormalized: "middle@example.com",
          totalListenEvents: 2,
          totalEatEvents: 2,
          totalShareEvents: 2,
          totalStoryEvents: 2,
          totalPrayers: 500,
        }),
      ],
      2026,
    );

    expect(rows.map((row) => row.name)).toEqual([
      "Greatest Gleason",
      "Middle Gleason",
      "Lowest Gleason",
    ]);
    expect(rows.map((row) => row.totalBlessInteractions)).toEqual([10, 8, 4]);
    expect(rows[0]).toMatchObject({
      listenEvents: 4,
      eatEvents: 3,
      shareEvents: 2,
      storyEvents: 1,
      totalPrayers: 0,
      totalBlessInteractions: 10,
    });
    expect(rows[2].totalPrayers).toBe(900);
    expect(rows[2].totalBlessInteractions).toBe(4);
  });

  it("filters BLESS interactions to valid last-activity dates in the selected year", () => {
    const rows = buildBlessInteractionExportRows(
      [
        makeBlessEntry({ id: "included", lastActivityRaw: "2026-05-01" }),
        makeBlessEntry({
          id: "other-year",
          lastActivityRaw: "2025-05-01",
          lastActivityYear: 2025,
        }),
        makeBlessEntry({
          id: "missing-year",
          lastActivityRaw: "2026-05-02",
          lastActivityYear: null,
        }),
        makeBlessEntry({
          id: "missing-date",
          lastActivityRaw: null,
          lastActivityYear: 2026,
        }),
        makeBlessEntry({
          id: "invalid-date",
          lastActivityRaw: "not-a-date",
          lastActivityYear: 2026,
        }),
        makeBlessEntry({
          id: "inconsistent-year",
          lastActivityRaw: "2025-05-01",
          lastActivityYear: 2026,
        }),
      ],
      2026,
    );

    expect(rows).toHaveLength(1);
    expect(rows[0].lastActivity).toBe("2026-05-01");
  });

  it("merges transitive normalized email groups, sums counts, and keeps no-email rows separate", () => {
    const rows = buildBlessInteractionExportRows(
      [
        makeBlessEntry({
          id: "linked-1",
          firstName: " ",
          lastName: null,
          email: " B@Example.com ; A@Example.com ",
          emailNormalized: "b@example.com",
          totalListenEvents: 1,
          totalEatEvents: 2,
          totalShareEvents: 3,
          totalStoryEvents: 4,
          totalPrayers: 5,
        }),
        makeBlessEntry({
          id: "linked-2",
          firstName: " First ",
          lastName: " Name ",
          email: "C@example.com; B@example.com",
          emailNormalized: "c@example.com",
          totalListenEvents: 2,
          totalEatEvents: 1,
          totalShareEvents: 0,
          totalStoryEvents: 3,
          totalPrayers: 7,
        }),
        makeBlessEntry({
          id: "linked-3",
          firstName: "Later",
          lastName: "Person",
          email: "c@example.com; D@example.com",
          emailNormalized: "c@example.com",
          totalListenEvents: 0,
          totalEatEvents: 1,
          totalShareEvents: 1,
          totalStoryEvents: 0,
          totalPrayers: 9,
        }),
        makeBlessEntry({
          id: "no-email-1",
          firstName: null,
          lastName: null,
          email: null,
          emailNormalized: null,
          totalListenEvents: 2,
          totalEatEvents: 0,
          totalShareEvents: 0,
          totalStoryEvents: 0,
        }),
        makeBlessEntry({
          id: "no-email-2",
          firstName: null,
          lastName: null,
          email: null,
          emailNormalized: null,
          totalListenEvents: 3,
          totalEatEvents: 0,
          totalShareEvents: 0,
          totalStoryEvents: 0,
        }),
        makeBlessEntry({
          id: "email-fallback",
          firstName: null,
          lastName: null,
          email: " Fallback@Example.com ",
          emailNormalized: "fallback@example.com",
          totalListenEvents: 1,
          totalEatEvents: 0,
          totalShareEvents: 0,
          totalStoryEvents: 0,
        }),
      ],
      2026,
    );

    expect(rows).toHaveLength(4);
    const merged = rows.find((row) => row.email.includes("a@example.com"));
    expect(merged).toMatchObject({
      name: "First Name",
      email:
        "a@example.com; b@example.com; c@example.com; d@example.com",
      listenEvents: 3,
      eatEvents: 4,
      shareEvents: 4,
      storyEvents: 7,
      totalBlessInteractions: 18,
      totalPrayers: 21,
    });
    expect(rows.filter((row) => row.email === "")).toHaveLength(2);
    expect(
      rows.find((row) => row.email === "fallback@example.com")?.name,
    ).toBe("fallback@example.com");
    expect(rows.filter((row) => row.email === "").map((row) => row.name)).toEqual(
      ["Anonymous", "Anonymous"],
    );
  });

  it("computes Option A Peer-to-Peer Care with overlapping email deduplication", () => {
    const rows = [
      makeBlessEntry({
        email: "stan_gleason@hotmail.com;stan.gleason@gmail.com",
        emailNormalized: "stan_gleason@hotmail.com;stan.gleason@gmail.com",
        totalShareEvents: 3,
        lastActivityYear: 2026,
      }),
      makeBlessEntry({
        id: "b-2",
        email: "stan_gleason@hotmail.com",
        emailNormalized: "stan_gleason@hotmail.com",
        totalShareEvents: 2,
        lastActivityYear: 2026,
      }),
      makeBlessEntry({
        id: "b-3",
        email: "other@example.com",
        emailNormalized: "other@example.com",
        totalShareEvents: 5,
        lastActivityYear: 2025, // wrong year -> excluded
      }),
      makeBlessEntry({
        id: "b-4",
        email: null,
        emailNormalized: null,
        totalShareEvents: 1,
        lastActivityYear: 2026, // no email -> counted as-is
      }),
    ];

    const res = computePeerToPeerCareFromRows(rows, 2026, 10);
    expect(res.count).toBe(2);
    expect(res.percentage).toBe(0.2);
  });

  it("builds BLESS delta comparisons with up/down/neutral directions", () => {
    const snapshot: BlessUploadSnapshot = {
      id: "snap-2",
      uploadId: "u-2",
      fileName: "lights_2.csv",
      calendarYear: 2026,
      uploadedAt: new Date("2026-06-01T00:00:00.000Z"),
      previousSnapshotId: "snap-1",
      totalRows: 10,
      totalPrayers: 100,
      totalListenEvents: 20,
      totalEatEvents: 15,
      totalShareEvents: 12,
      totalStoryEvents: 5,
      totalHomesAdopted: 8,
      totalHomesPrayedFor: 6,
      totalBelieverHomes: 2,
      deltasFromPrevious: { totalPrayers: 40, totalShareEvents: 2 },
      previousDeltas: { totalPrayers: 25, totalShareEvents: 5 },
    };

    const comparisons = buildBlessDeltaComparisons(snapshot);
    const prayers = comparisons.find((c) => c.metric === "totalPrayers");
    const share = comparisons.find((c) => c.metric === "totalShareEvents");
    expect(prayers?.direction).toBe("up");
    expect(share?.direction).toBe("down");
  });

  it("calculates net-new actions while treating missing and negative deltas as zero", () => {
    expect(
      calculateTotalNetNewActions({
        totalPrayers: 5,
        totalListenEvents: 2,
        totalEatEvents: -1,
        totalShareEvents: 1,
      }),
    ).toBe(8);
  });
});

describe("fetchDashboardMetrics", () => {
  beforeEach(() => {
    mockIsConfigured = true;
  });

  it("queries Supabase tables and returns a unified DashboardMetricsSnapshot", async () => {
    const tables: Record<string, any[]> = {
      metrics_csv_uploads: [
        {
          id: "up-1",
          upload_type: "attendance",
          file_name: "currently-attending-ocupc-2026.csv",
          calendar_year: 2026,
          uploaded_at: "2026-06-01T00:00:00.000Z",
          raw_row_count: 200,
          deduplicated_email_count: 185,
          is_active_for_year: true,
          summary: {
            conversionCount: 10,
            conversionGrowthRate: 0.05,
            firstTimeReproducerCount: 4,
            annualReproducerCount: 20,
            reproducerPercentage: 0.1,
          },
        },
      ],
      participant_reproducer_milestones: [
        {
          id: "m-1",
          person_key: "email:a@x.com",
          email_normalized: "a@x.com",
          first_name: "A",
          last_name: "One",
          first_reproducer_date: "2026-02-01",
          first_reproducer_year: 2026,
          source_upload_id: "up-1",
          updated_at: "2026-06-01T00:00:00.000Z",
        },
        {
          id: "m-2",
          person_key: "email:b@x.com",
          email_normalized: "b@x.com",
          first_name: "B",
          last_name: "Two",
          first_reproducer_date: "2024-03-01",
          first_reproducer_year: 2024,
          source_upload_id: "up-0",
          updated_at: "2026-06-01T00:00:00.000Z",
        },
      ],
      annual_service_metrics: [
        {
          calendar_year: 2026,
          team_row_count: 50,
          attendance_row_count: 200,
          service_percentage: "25.00",
          source_upload_id: "up-2",
          updated_at: "2026-06-01T00:00:00.000Z",
        },
      ],
      bless_upload_snapshots: [
        {
          id: "snap-1",
          upload_id: "up-3",
          file_name: "lights_2026.csv",
          calendar_year: 2026,
          uploaded_at: "2026-06-01T00:00:00.000Z",
          previous_snapshot_id: null,
          total_rows: 1,
          total_prayers: 15,
          total_listen_events: 2,
          total_eat_events: 1,
          total_share_events: 3,
          total_story_events: 0,
          total_homes_adopted: 2,
          total_homes_prayed_for: 1,
          total_believer_homes: 1,
          deltas_from_previous: { totalPrayers: 15 },
          previous_deltas: { totalPrayers: 10 },
        },
      ],
      bless_light_snapshot_rows: [
        {
          id: "br-1",
          snapshot_id: "snap-1",
          light_id: "L1",
          activity: "active",
          first_name: "Stan",
          last_name: "Gleason",
          email: "stan@example.com",
          email_normalized: "stan@example.com",
          homes_adopted: 2,
          homes_prayed_for: 1,
          total_prayers: 15,
          total_listen_events: 2,
          total_eat_events: 1,
          total_share_events: 3,
          total_story_events: 0,
          believer_homes: 1,
          last_activity_raw: "2026-05-10",
          last_activity_year: 2026,
          neighborhood: "Oakwood",
          city: "Oceanside",
          state: "CA",
          zip: "92054",
          created_at: "2026-06-01T00:00:00.000Z",
        },
      ],
      participant_chair_states: [
        {
          user_id: "u-1",
          email: "leader@example.com",
          display_name: "Leader",
          current_chair: 4,
          current_chair_updated_at: "2026-03-01T00:00:00.000Z",
          chair_1_last_at: null,
          chair_2_last_at: null,
          chair_3_last_at: "2025-11-01T00:00:00.000Z",
          chair_4_last_at: "2026-03-01T00:00:00.000Z",
          chair_score: calculateChairScore(4, 16),
          focus_responses: [],
          in_progress_state: null,
          updated_at: "2026-03-01T00:00:00.000Z",
        },
      ],
    };

    mockFromImplementation = (table: string) => {
      const filters: { col: string; val: unknown }[] = [];
      const builder: any = {
        select: () => builder,
        eq: (col: string, val: unknown) => {
          filters.push({ col, val });
          return builder;
        },
        in: (col: string, vals: unknown[]) => {
          filters.push({ col, val: vals });
          return builder;
        },
        order: () => builder,
        limit: () => builder,
        maybeSingle: async () => {
          const rows = (tables[table] ?? []).filter((r) =>
            filters.every((f) =>
              Array.isArray(f.val)
                ? f.val.includes(r[f.col])
                : r[f.col] === f.val,
            ),
          );
          return { data: rows[0] ?? null, error: null };
        },
        then: (resolve: (v: any) => void) => {
          const rows = (tables[table] ?? []).filter((r) =>
            filters.every((f) =>
              Array.isArray(f.val)
                ? f.val.includes(r[f.col])
                : r[f.col] === f.val,
            ),
          );
          resolve({ data: rows, error: null });
        },
      };
      return builder;
    };

    const snapshot = await fetchDashboardMetrics(2026);
    expect(snapshot.calendarYear).toBe(2026);
    expect(snapshot.majorMetric1Conversions.conversionCount).toBe(10);
    expect(snapshot.majorMetric1Conversions.firstTimeReproducerCountForYear).toBe(1);
    expect(snapshot.majorMetric1Conversions.firstTimeReproducerCountAllYears).toBe(2);
    expect(snapshot.majorMetric2Service.servicePercentage).toBe(25);
    expect(snapshot.majorMetric2Service.availableBlessSnapshots).toHaveLength(1);
    expect(snapshot.majorMetric2Service.peerToPeerCareCount).toBe(1);
    expect(snapshot.majorMetric2Service.peerToPeerCarePercentage).toBe(1 / 200);
    expect(snapshot.majorMetric3Reproduction.annualReproducerCount).toBe(20);
    expect(snapshot.majorMetric3Reproduction.disciplingNewBelieversForYear).toBe(1);
    expect(snapshot.majorMetric4Multiplication.spiritualGrandparentsForYear).toBe(1);
    expect(snapshot.chairBreakdown.chair4).toBe(1);
    expect(snapshot.chairMovement.transitions).toEqual({ "3->4": 1 });
    expect(snapshot.blessNeighborhoods[0].neighborhood).toBe("Oakwood");
    expect(snapshot.blessLightRows).toHaveLength(1);
    expect(snapshot.blessLightRows[0].lastActivityYear).toBe(2026);
    expect(snapshot.multiYearSeries.percentages).toEqual([
      {
        year: 2024,
        conversionGrowthRate: null,
        servicePercentage: null,
        peerToPeerCarePercentage: null,
        reproducerPercentage: null,
      },
      {
        year: 2026,
        conversionGrowthRate: 0.05,
        servicePercentage: 25,
        peerToPeerCarePercentage: 1 / 200,
        reproducerPercentage: 0.1,
      },
    ]);
    expect(snapshot.multiYearSeries.firstTimeReproducerCountsByYear).toEqual({
      2024: 1,
      2026: 1,
    });
  });
});
