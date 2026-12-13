import { describe, expect, it } from "vitest";
import {
  analyzeAttendanceRows,
  analyzeBlessLightsRows,
  analyzeServiceTeamRows,
  deduplicateRecordsByEmail,
  getBlessDeltaDirection,
  parseCalendarDate,
  parseCalendarDateList,
  parseCsv,
  parseLastActivityYear,
  splitAndNormalizeEmails,
} from "./metricsCsvParser";

describe("parseCsv", () => {
  it("parses quoted fields, commas inside quotes, escaped quotes, CRLF/LF, and trimmed headers", () => {
    const csv =
      "\uFEFF First name , Last name , \"Metrics :: Reproducer\" , Notes \r\n" +
      'Stanley,Gleason,"2023-02-27,2025-12-06","Said ""hello"""\r\n' +
      "Jane,Doe,2024-05-01,Line 2\n\n";

    const result = parseCsv(csv);
    expect(result.headers).toEqual([
      "First name",
      "Last name",
      "Metrics :: Reproducer",
      "Notes",
    ]);
    expect(result.rawRowCount).toBe(2);
    expect(result.rows[0]).toEqual({
      "First name": "Stanley",
      "Last name": "Gleason",
      "Metrics :: Reproducer": "2023-02-27,2025-12-06",
      Notes: 'Said "hello"',
    });
    expect(result.rows[1]["Metrics :: Reproducer"]).toBe("2024-05-01");
  });

  it("returns empty result for blank CSV", () => {
    expect(parseCsv("   \r\n  ")).toEqual({
      headers: [],
      rows: [],
      rawRowCount: 0,
    });
  });
});

describe("splitAndNormalizeEmails & deduplicateRecordsByEmail", () => {
  it("splits semicolon-delimited emails, normalizes case/whitespace, and ignores '-' placeholders", () => {
    expect(
      splitAndNormalizeEmails(
        " Stan_Gleason@Hotmail.com ; - ; stan.gleason@gmail.com ; ; stan_gleason@hotmail.com ",
      ),
    ).toEqual(["stan_gleason@hotmail.com", "stan.gleason@gmail.com"]);

    expect(splitAndNormalizeEmails("-")).toEqual([]);
    expect(splitAndNormalizeEmails("")).toEqual([]);
    expect(splitAndNormalizeEmails(null)).toEqual([]);
  });

  it("merges rows sharing any email (including multi-email vs single-email) into 1 person while keeping no-email rows separate", () => {
    const records = [
      {
        id: 1,
        emails: splitAndNormalizeEmails(
          "stan_gleason@hotmail.com;stan.gleason@gmail.com",
        ),
      },
      {
        id: 2,
        emails: splitAndNormalizeEmails("stan_gleason@hotmail.com"),
      },
      {
        id: 3,
        emails: splitAndNormalizeEmails("-"),
      },
      {
        id: 4,
        emails: splitAndNormalizeEmails(""),
      },
    ];

    const groups = deduplicateRecordsByEmail(records, (r) => r.emails);
    expect(groups).toHaveLength(3);

    const emailGroups = groups.filter((g) => g.isEmailBased);
    expect(emailGroups).toHaveLength(1);
    expect(emailGroups[0].items.map((i) => i.id)).toEqual([1, 2]);
    expect(emailGroups[0].emails).toEqual([
      "stan.gleason@gmail.com",
      "stan_gleason@hotmail.com",
    ]);

    const noEmailGroups = groups.filter((g) => !g.isEmailBased);
    expect(noEmailGroups).toHaveLength(2);
  });
});

describe("date parsing helpers", () => {
  it("parses ISO, slash, and comma-separated date lists", () => {
    expect(parseCalendarDate("2025-12-06")).toEqual({
      date: "2025-12-06",
      year: 2025,
    });
    expect(parseCalendarDate("3/9/2024")).toEqual({
      date: "2024-03-09",
      year: 2024,
    });
    expect(parseCalendarDateList("2025-12-06, 02/27/2023")).toEqual([
      { date: "2023-02-27", year: 2023 },
      { date: "2025-12-06", year: 2025 },
    ]);
    expect(parseLastActivityYear("2025-08-19")).toBe(2025);
    expect(parseLastActivityYear("2024")).toBe(2024);
    expect(parseLastActivityYear("-")).toBeNull();
  });
});

describe("analyzeAttendanceRows", () => {
  it("computes conversions using the later of Holy Ghost Infilling & Baptism dates, deduplicated by overlapping emails", () => {
    const csv = [
      "First name,Last name,Email,Membership Field :: Holy Ghost Infilling Date,Membership Field :: Baptism Date,Metrics :: Reproducer",
      // Both dates valid; later date is 2025-06-15 -> qualifies for 2025
      'Stanley,Gleason,stan_gleason@hotmail.com;stan.gleason@gmail.com,2024-01-10,2025-06-15,"2023-02-27,2025-12-06"',
      // Duplicate person via overlapping email -> still counts as 1 conversion & 1 reproducer
      "Stan,Gleason,stan_gleason@hotmail.com,2025-02-01,2025-03-01,2025-04-01",
      // Missing baptism date -> does NOT qualify for conversion
      "Bob,Jones,bob@example.com,2025-05-01,,2025-08-01",
      // Name-only row (no email) with valid conversion in 2025 -> counted as-is
      "Mary,Smith,-,2025-07-01,2024-11-20,",
      // Name-only row (same name, no email) -> counted separately as-is
      "Mary,Smith,,2025-08-01,2025-09-01,",
    ].join("\n");

    const parsed = parseCsv(csv);
    const analysis = analyzeAttendanceRows(parsed.rows, 2025);

    expect(analysis.rawRowCount).toBe(5);
    expect(analysis.deduplicatedEmailCount).toBe(2); // Stanley+Stan, Bob
    expect(analysis.deduplicatedPersonCount).toBe(4); // 2 email + 2 name-only

    // Conversions: {Stanley+Stan} (1) + Mary Smith #1 (1) + Mary Smith #2 (1) = 3
    expect(analysis.conversions.conversionCount).toBe(3);
    expect(analysis.conversions.conversionGrowthRate).toBeCloseTo(3 / 5, 6);

    // Annual Reproducers in 2025: {Stanley+Stan} (1) + Bob (1) = 2
    expect(analysis.reproducers.annualReproducerCount).toBe(2);
    expect(analysis.reproducers.reproducerPercentage).toBeCloseTo(2 / 5, 6);

    // First-time Reproducers in 2025: {Stanley+Stan} earliest is 2023-02-27 (2023), Bob earliest is 2025-08-01 (2025) => 1
    expect(analysis.reproducers.firstTimeReproducerCount).toBe(1);
    expect(analysis.milestoneCandidates).toHaveLength(2);
    const stanleyMilestone = analysis.milestoneCandidates.find((m) =>
      m.emails.includes("stan_gleason@hotmail.com"),
    );
    expect(stanleyMilestone?.earliestDate).toBe("2023-02-27");
    expect(stanleyMilestone?.earliestYear).toBe(2023);
  });
});

describe("analyzeServiceTeamRows", () => {
  it("deduplicates overlapping emails and preserves name-only rows as-is", () => {
    const csv = [
      "First name,Last name,Email",
      "Alice,A,alice@example.com;alice.alt@example.com",
      "Alice,A,alice.alt@example.com",
      "John,NoEmail,",
      "John,NoEmail,-",
    ].join("\n");

    const parsed = parseCsv(csv);
    const result = analyzeServiceTeamRows(parsed.rows);
    expect(result.rawRowCount).toBe(4);
    expect(result.deduplicatedEmailCount).toBe(1);
    expect(result.teamRowCount).toBe(3);
  });
});

describe("analyzeBlessLightsRows & getBlessDeltaDirection", () => {
  it("sums cumulative totals and filters Option A Peer-to-Peer Care by Total Share events > 0 and Last Activity year", () => {
    const csv = [
      "Light ID,Activity,First name,Last name,Homes Adopted,Homes Prayed for,Total Prayers,Total Listen events,Total Eat events,Total Share events,Total Story events,Believer homes,Email,Last Activity,Neighborhood,City,State,Zip",
      "L1,active,Stan,Gleason,2,1,10,3,2,4,1,1,stan_gleason@hotmail.com;stan.gleason@gmail.com,2026-03-10,Oak,Oceanside,CA,92054",
      "L2,active,Stan,Gleason,1,1,5,1,1,2,0,0,stan_gleason@hotmail.com,2026-04-01,Oak,Oceanside,CA,92054",
      "L3,active,Old,Year,1,0,2,0,0,5,0,0,old@example.com,2025-12-31,Oak,Oceanside,CA,92054",
      "L4,active,No,Date,1,0,1,0,0,3,0,0,nodate@example.com,-,Oak,Oceanside,CA,92054",
      "L5,active,Zero,Share,1,0,1,0,0,0,0,0,zero@example.com,2026-05-01,Oak,Oceanside,CA,92054",
      "L6,active,No,Email,1,0,1,0,0,2,0,0,-,2026-05-01,Oak,Oceanside,CA,92054",
    ].join("\n");

    const parsed = parseCsv(csv);
    const result = analyzeBlessLightsRows(parsed.rows, 2026);

    expect(result.rawRowCount).toBe(6);
    expect(result.totals).toEqual({
      totalRows: 6,
      totalPrayers: 20,
      totalListenEvents: 4,
      totalEatEvents: 3,
      totalShareEvents: 16,
      totalStoryEvents: 1,
      totalHomesAdopted: 7,
      totalHomesPrayedFor: 2,
      totalBelieverHomes: 1,
    });

    // Only L1+L2 (deduplicated to 1) and L6 (name-only = 1) have Total Share events > 0 AND Last Activity in 2026
    expect(result.peerToPeerCareCount).toBe(2);
  });

  it("computes consecutive-delta up/down/neutral directions", () => {
    expect(getBlessDeltaDirection(50, 30)).toBe("up");
    expect(getBlessDeltaDirection(20, 30)).toBe("down");
    expect(getBlessDeltaDirection(30, 30)).toBe("neutral");
    expect(getBlessDeltaDirection(30, undefined)).toBe("neutral");
  });
});
