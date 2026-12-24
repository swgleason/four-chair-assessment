import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { DashboardMetricsSnapshot } from "../lib/metricsAggregationService";
import type {
  BlessLightSnapshotEntry,
  BlessUploadSnapshot,
} from "../types/metricsDashboard";
import { AdminDashboard } from "./AdminDashboard";
import {
  buildBlessInteractionsCsv,
  buildMetricsJsonExport,
  MetricsDashboard,
} from "./MetricsDashboard";

function makeBlessSnapshot(
  overrides: Partial<BlessUploadSnapshot> = {},
): BlessUploadSnapshot {
  return {
    id: "snap-2",
    uploadId: "up-bless-2",
    fileName: "lights_2026_06.csv",
    calendarYear: 2026,
    uploadedAt: new Date("2026-06-15T14:30:00.000Z"),
    previousSnapshotId: "snap-1",
    totalRows: 120,
    totalPrayers: 840,
    totalListenEvents: 210,
    totalEatEvents: 165,
    totalShareEvents: 95,
    totalStoryEvents: 40,
    totalHomesAdopted: 75,
    totalHomesPrayedFor: 60,
    totalBelieverHomes: 18,
    deltasFromPrevious: {
      totalRows: 10,
      totalPrayers: 60,
      totalShareEvents: 4,
      totalStoryEvents: 5,
    },
    previousDeltas: {
      totalRows: 5,
      totalPrayers: 30,
      totalShareEvents: 9,
      totalStoryEvents: 5,
    },
    ...overrides,
  };
}

function makeBlessLightRow(
  overrides: Partial<BlessLightSnapshotEntry> = {},
): BlessLightSnapshotEntry {
  return {
    id: "bless-row-1",
    snapshotId: "snap-2",
    lightId: "L1",
    activity: "active",
    firstName: "Jane",
    lastName: "Doe",
    email: "jane@example.com",
    emailNormalized: "jane@example.com",
    homesAdopted: 0,
    homesPrayedFor: 0,
    totalPrayers: 2,
    totalListenEvents: 1,
    totalEatEvents: 2,
    totalShareEvents: 3,
    totalStoryEvents: 4,
    believerHomes: 0,
    lastActivityRaw: "2026-06-01",
    lastActivityYear: 2026,
    neighborhood: null,
    city: null,
    state: null,
    zip: null,
    createdAt: new Date("2026-06-01T00:00:00.000Z"),
    ...overrides,
  };
}

function makeSnapshot(
  overrides: Partial<DashboardMetricsSnapshot> = {},
): DashboardMetricsSnapshot {
  const latestSnap = makeBlessSnapshot();
  const earlierSnap = makeBlessSnapshot({
    id: "snap-1",
    fileName: "lights_2026_05.csv",
    uploadedAt: new Date("2026-05-15T14:30:00.000Z"),
  });

  return {
    calendarYear: 2026,
    availableYears: [2026, 2025, 2024],
    majorMetric1Conversions: {
      conversionCount: 12,
      attendanceRowCount: 240,
      conversionGrowthRate: 0.05,
      firstTimeReproducerCount: 7,
      firstTimeReproducerCountForYear: 7,
      firstTimeReproducerCountAllYears: 19,
      activeAttendanceUpload: {
        id: "attendance-2026",
        uploadType: "attendance",
        fileName: "currently-attending-ocupc-2026.csv",
        calendarYear: 2026,
        uploadedAt: new Date("2026-06-10T10:00:00.000Z"),
        rawRowCount: 240,
        deduplicatedEmailCount: 240,
        isActiveForYear: true,
        summary: {},
      },
    },
    majorMetric2Service: {
      servicePercentage: 22.5,
      teamRowCount: 54,
      attendanceRowCount: 240,
      annualServiceMetric: null,
      peerToPeerCareCount: 30,
      peerToPeerCarePercentage: 0.125,
      latestBlessSnapshot: latestSnap,
      availableBlessSnapshots: [latestSnap, earlierSnap],
      blessDeltaComparisons: [
        {
          metric: "totalPrayers",
          currentTotal: 840,
          deltaFromPrevious: 60,
          previousDelta: 30,
          direction: "up",
        },
        {
          metric: "totalShareEvents",
          currentTotal: 95,
          deltaFromPrevious: 4,
          previousDelta: 9,
          direction: "down",
        },
        {
          metric: "totalStoryEvents",
          currentTotal: 40,
          deltaFromPrevious: 5,
          previousDelta: 5,
          direction: "neutral",
        },
      ],
    },
    majorMetric3Reproduction: {
      annualReproducerCount: 36,
      attendanceRowCount: 240,
      reproducerPercentage: 0.15,
      disciplingNewBelieversForYear: 8,
      disciplingNewBelieversAllYears: 21,
      disciplingNewBelieversByYear: {
        2024: 5,
        2025: 8,
        2026: 8,
      },
    },
    majorMetric4Multiplication: {
      spiritualGrandparentsForYear: 4,
      spiritualGrandparentsAllYears: 11,
      spiritualGrandparentsByYear: {
        2024: 3,
        2025: 4,
        2026: 4,
      },
    },
    chairBreakdown: {
      chair1: 12,
      chair2: 34,
      chair3: 28,
      chair4: 15,
      unassigned: 3,
      totalParticipants: 92,
    },
    chairMovement: {
      participantsWithMovement: 24,
      transitions: {
        "1->2": 10,
        "2->3": 8,
        "3->4": 6,
      },
      visitedCounts: {
        chair1: 22,
        chair2: 42,
        chair3: 34,
        chair4: 15,
      },
    },
    blessLightRows: [],
    blessNeighborhoods: [
      {
        neighborhood: "Oakwood",
        neighborhoodLabel: "Oakwood",
        city: "Oceanside",
        state: "CA",
        zip: "92054",
        lightCount: 14,
        homesAdopted: 32,
        homesPrayedFor: 28,
        believerHomes: 9,
        totalPrayers: 410,
        totalListenEvents: 95,
        totalEatEvents: 72,
        totalShareEvents: 44,
        totalStoryEvents: 19,
      },
      {
        neighborhood: "41-005-0225003",
        neighborhoodLabel:
          "Oregon City – South End / McLoughlin (OR, 97045)",
        city: "Oregon City",
        state: "OR",
        zip: "97045",
        lightCount: 8,
        homesAdopted: 12,
        homesPrayedFor: 10,
        believerHomes: 4,
        totalPrayers: 180,
        totalListenEvents: 42,
        totalEatEvents: 31,
        totalShareEvents: 22,
        totalStoryEvents: 8,
      },
    ],
    multiYearSeries: {
      percentages: [
        {
          year: 2024,
          conversionGrowthRate: 0.04,
          servicePercentage: 20,
          peerToPeerCarePercentage: 0.1,
          reproducerPercentage: 0.12,
        },
        {
          year: 2025,
          conversionGrowthRate: null,
          servicePercentage: null,
          peerToPeerCarePercentage: 0.11,
          reproducerPercentage: null,
        },
        {
          year: 2026,
          conversionGrowthRate: 0.05,
          servicePercentage: 22.5,
          peerToPeerCarePercentage: 0.125,
          reproducerPercentage: 0.15,
        },
      ],
      reproductionAndMultiplication: [
        {
          year: 2024,
          peopleDisciplingNewBelievers: 5,
          spiritualGrandparents: 3,
        },
        {
          year: 2025,
          peopleDisciplingNewBelievers: null,
          spiritualGrandparents: 4,
        },
        {
          year: 2026,
          peopleDisciplingNewBelievers: 8,
          spiritualGrandparents: 4,
        },
      ],
      firstTimeReproducerCountsByYear: {
        2024: 5,
        2025: null,
        2026: 7,
      },
    },
    ...overrides,
  };
}

describe("MetricsDashboard", () => {
  it("renders year selector, per-upload year selector, and all three CSV upload types", () => {
    const markup = renderToStaticMarkup(
      <MetricsDashboard initialSnapshot={makeSnapshot()} />,
    );

    expect(markup).toContain("Disciple-Making Metrics");
    expect(markup).toContain('aria-label="Dashboard Calendar Year"');
    expect(markup).toContain('aria-label="CSV Upload Type"');
    expect(markup).toContain('aria-label="Upload Calendar Year"');
    expect(markup).toContain('value="attendance"');
    expect(markup).toContain('value="service_team"');
    expect(markup).toContain('value="bless_lights"');
    expect(markup).toMatch(
      /<option value="bless_lights" selected="">BLESS Lights \(lights_\*\.csv\)<\/option>/,
    );
    expect(markup).toContain("Upload &amp; Process CSV");
    expect(markup).toContain('class="metrics-year-controls no-print"');
    expect(markup).toContain('class="metrics-upload-panel no-print"');
    expect(markup).toContain('class="metrics-snapshot-picker no-print"');
    expect(markup).toContain(
      'class="button button-primary admin-btn-sm">Print Report</button>',
    );
    expect(markup).toContain(
      'class="button button-secondary admin-btn-sm no-print" disabled="">Download BLESS Interactions CSV</button>',
    );
  });

  it("places the non-print BLESS CSV button after existing exports and builds escaped CSV", () => {
    const markup = renderToStaticMarkup(
      <MetricsDashboard
        initialSnapshot={makeSnapshot({
          blessLightRows: [makeBlessLightRow()],
        })}
      />,
    );
    const printIndex = markup.indexOf("Print Report");
    const jsonIndex = markup.indexOf("Export JSON");
    const csvIndex = markup.indexOf("Download BLESS Interactions CSV");
    const csvButtonStart = markup.lastIndexOf("<button", csvIndex);
    const csvButtonMarkup = markup.slice(
      csvButtonStart,
      markup.indexOf("</button>", csvIndex),
    );

    expect(printIndex).toBeLessThan(jsonIndex);
    expect(jsonIndex).toBeLessThan(csvIndex);
    expect(csvButtonMarkup).toContain(
      'class="button button-secondary admin-btn-sm no-print"',
    );
    expect(csvButtonMarkup).not.toContain("disabled");

    const csv = buildBlessInteractionsCsv([
      {
        name: 'Doe, "Jane"\nSecond line',
        email: "jane,doe@example.com",
        calendarYear: 2026,
        totalBlessInteractions: 10,
        listenEvents: 1,
        eatEvents: 2,
        shareEvents: 3,
        storyEvents: 4,
        totalPrayers: 2,
        lastActivity: "2026-06-01",
      },
    ]);

    expect(csv).toContain(
      '"Doe, ""Jane""\nSecond line","jane,doe@example.com"',
    );
    expect(csv).toContain("Share (Serve) Events");
    expect(csv).toContain("Began with Prayer (Excluded)");
    expect(csv.endsWith("\r\n")).toBe(true);
  });

  it("renders report metadata and plain-language explanations", () => {
    const markup = renderToStaticMarkup(
      <MetricsDashboard initialSnapshot={makeSnapshot()} />,
    );

    expect(markup).toContain("Report Summary");
    expect(markup).toContain("Report generated");
    expect(markup).toContain("currently-attending-ocupc-2026.csv");
    expect(markup).toContain("240 rows");
    expect(markup).toContain("lights_2026_06.csv");
    expect(markup).toContain("How to Read This Report");
    expect(markup).toContain("Conversions shows");
    expect(markup).toContain("Peer-to-Peer Care");
    expect(markup).toContain("BLESS Delta Arrows");
    expect(markup).toContain("People Discipling New Believers");
    expect(markup).toContain("Spiritual Grandparents");
    expect(markup).toContain("4-Chair Movement");
    expect(markup).toContain("BLESS Neighborhoods");
  });

  it("renders the combined BLESS net-new Total Actions card and its export note", () => {
    const snapshot = makeSnapshot();
    const blessSnapshot = snapshot.majorMetric2Service.latestBlessSnapshot;
    if (blessSnapshot) {
      blessSnapshot.deltasFromPrevious = {
        totalPrayers: 5,
        totalListenEvents: 2,
        totalEatEvents: 1,
        totalShareEvents: 1,
        totalStoryEvents: 1,
      };
    }

    const markup = renderToStaticMarkup(
      <MetricsDashboard initialSnapshot={snapshot} />,
    );

    expect(markup).toContain("metrics-total-actions-card");
    expect(markup).toContain("Total Actions");
    expect(markup).toContain(">10</strong>");
    expect(markup).toContain("Begin with Prayer (Total Prayers)");
    expect(markup).toContain("CSV outreach export excludes prayer");
  });

  it("renders multi-year percentage and reproduction charts with missing-year markers", () => {
    const markup = renderToStaticMarkup(
      <MetricsDashboard initialSnapshot={makeSnapshot()} />,
    );

    expect(markup).toContain("Multi-Year Rates &amp; Percentages");
    expect(markup).toContain('data-series="conversionGrowthRate"');
    expect(markup).toContain('data-series="servicePercentage"');
    expect(markup).toContain('data-series="peerToPeerCarePercentage"');
    expect(markup).toContain('data-series="reproducerPercentage"');
    expect(markup).toContain('data-year="2025" data-missing="true"');
    expect(markup).toContain("Conversion Growth Rate %: Missing 2025");
    expect(markup).toContain("Multi-Year Reproduction &amp; Multiplication");
    expect(markup).toContain('data-series="peopleDisciplingNewBelievers"');
    expect(markup).toContain('data-series="spiritualGrandparents"');
    expect(markup).toContain("First-Time Reproducers:");
    expect(markup).toContain("all-time");
  });

  it("renders a consolidated accessible missing marker without data labels for missing years", () => {
    const snapshot = makeSnapshot({
      multiYearSeries: {
        ...makeSnapshot().multiYearSeries,
        reproductionAndMultiplication: [
          { year: 2022, peopleDisciplingNewBelievers: null, spiritualGrandparents: null },
          { year: 2023, peopleDisciplingNewBelievers: null, spiritualGrandparents: null },
          { year: 2024, peopleDisciplingNewBelievers: 5, spiritualGrandparents: 3 },
          { year: 2025, peopleDisciplingNewBelievers: null, spiritualGrandparents: 4 },
          { year: 2026, peopleDisciplingNewBelievers: 8, spiritualGrandparents: 4 },
        ],
      },
    });
    const markup = renderToStaticMarkup(
      <MetricsDashboard initialSnapshot={snapshot} />,
    );

    expect(markup).toContain('data-year="2022" data-missing="true" data-missing-kind="all-series"');
    expect(markup).toContain("2022: missing data for People Discipling New Believers and Spiritual Grandparents");
    expect(markup).not.toContain('data-missing-kind="all-series" data-year');
    expect(markup).not.toMatch(/data-year="2022"[^>]*data-value=/);

  });

  it("includes multi-year series in the JSON export payload", () => {
    const snapshot = makeSnapshot();
    const payload = buildMetricsJsonExport(
      snapshot,
      new Date("2026-06-20T12:00:00.000Z"),
    );

    expect(payload.multiYearSeries).toEqual(snapshot.multiYearSeries);
    expect(payload.reportMetadata.calendarYear).toBe(2026);
    expect(payload.reportMetadata.activeAttendanceUpload).toEqual({
      fileName: "currently-attending-ocupc-2026.csv",
      rawRowCount: 240,
    });
    expect(payload.blessNeighborhoods[1].neighborhood).toBe(
      "41-005-0225003",
    );
    expect(payload.blessNeighborhoods[1].neighborhoodLabel).toBe(
      "Oregon City – South End / McLoughlin (OR, 97045)",
    );
  });

  it("renders Major Metrics 1-4 with year-scoped and all-years totals", () => {
    const markup = renderToStaticMarkup(
      <MetricsDashboard initialSnapshot={makeSnapshot()} />,
    );

    // Major Metric 1: Conversions
    expect(markup).toContain("5.0%");
    expect(markup).toContain("12 / 240 attending");
    expect(markup).toContain("First-Time Reproducers (2026)");
    expect(markup).toContain(">7<");
    expect(markup).toContain("All Years Total: 19");

    // Major Metric 2: Service + BLESS snapshot metadata & dropdown
    expect(markup).toContain("22.50%");
    expect(markup).toContain("54 / 240 attending");
    expect(markup).toContain("12.5%");
    expect(markup).toContain("30 lights with Serve events");
    expect(markup).toContain("lights_2026_06.csv");
    expect(markup).toContain("2026-06-15 14:30 UTC");
    expect(markup).toContain('aria-label="BLESS Snapshot"');

    // Major Metric 3: Reproduction
    expect(markup).toContain("15.0%");
    expect(markup).toContain("36 / 240 attending");
    expect(markup).toContain("Discipling New Believers");
    expect(markup).toContain("All Years Total: 21");
    expect(markup).toContain("People Discipling New Believers by Year");

    // Major Metric 4: Multiplication
    expect(markup).toContain("Spiritual Grandparents (2026)");
    expect(markup).toContain(">4<");
    expect(markup).toContain(">11<");
    expect(markup).toContain("Spiritual Grandparents by Year");
  });

  it("renders BLESS consecutive delta up/down/neutral arrows, 4-chair movement, and neighborhood table", () => {
    const markup = renderToStaticMarkup(
      <MetricsDashboard initialSnapshot={makeSnapshot()} />,
    );

    // Delta arrows
    expect(markup).toContain("delta-arrow is-up");
    expect(markup).toContain("↑");
    expect(markup).toContain("Net new: +60 (prev: +30)");

    expect(markup).toContain("delta-arrow is-down");
    expect(markup).toContain("↓");
    expect(markup).toContain("Net new: +4 (prev: +9)");

    expect(markup).toContain("delta-arrow is-neutral");

    // 4-Chair breakdown & transitions
    expect(markup).toContain("92 total participants");
    expect(markup).toContain("24 moved across multiple chairs");
    expect(markup).toContain("1 → 2");
    expect(markup).toContain("2 → 3");
    expect(markup).toContain("3 → 4");

    // Neighborhood table
    expect(markup).toContain("Oakwood");
    expect(markup).toContain(
      "Oregon City – South End / McLoughlin (OR, 97045)",
    );
    expect(markup).toContain("41-005-0225003");
    expect(markup).toContain("Oceanside CA 92054");
    expect(markup).toContain("410");
  });

  it("renders every BLESS neighborhood breakdown column without responsive hiding", () => {
    const markup = renderToStaticMarkup(
      <MetricsDashboard initialSnapshot={makeSnapshot()} />,
    );
    const tableStart = markup.indexOf('<table class="metrics-neighborhood-table">');
    const tableEnd = markup.indexOf("</table>", tableStart);
    const tableMarkup = markup.slice(tableStart, tableEnd);

    expect(tableStart).toBeGreaterThan(-1);
    for (const heading of [
      "Neighborhood",
      "City / Zip",
      "Lights",
      "Homes Adopted",
      "Homes Prayed for",
      "Believer homes",
      "Total Prayers",
      "Total Listen events",
      "Total Eat events",
      "Total Serve events",
      "Total Story events",
    ]) {
      expect(tableMarkup).toContain(`<th>${heading}</th>`);
    }
    expect(tableMarkup).not.toMatch(/\b(?:hidden|d-none)\b/i);
  });

  it("integrates into AdminDashboard as the Disciple-Making Metrics tab", () => {
    const markup = renderToStaticMarkup(
      <AdminDashboard
        onExitAdmin={vi.fn()}
        initialSession={{ user: { id: "admin-1", email: "admin@ocupc.com" } }}
        initialIsAdmin={true}
        initialView="metrics"
      />,
    );

    expect(markup).toContain("Disciple-Making Metrics");
    expect(markup).toContain("admin-nav-button is-active");
    expect(markup).toContain('class="admin-header no-print"');
    expect(markup).toContain('class="admin-main-nav no-print"');
  });
});
