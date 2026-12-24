import { useCallback, useEffect, useMemo, useState, type ChangeEvent, type FormEvent } from "react";
import {
  buildBlessInteractionExportRows,
  calculateTotalNetNewActions,
  fetchDashboardMetrics,
  type BlessInteractionExportRow,
  type DashboardMetricsSnapshot,
} from "../lib/metricsAggregationService";
import {
  ingestAttendanceCsv,
  ingestBlessLightsCsv,
  ingestServiceTeamCsv,
} from "../lib/metricsDashboardService";
import type {
  BlessMetricTotals,
  MetricsCsvUploadType,
  MetricsPercentageYearPoint,
  MetricsReproductionYearPoint,
} from "../types/metricsDashboard";

export interface MetricsDashboardProps {
  initialSnapshot?: DashboardMetricsSnapshot;
  initialYear?: number;
}

const CURRENT_YEAR = new Date().getFullYear();

const BLESS_METRIC_LABELS: Record<keyof BlessMetricTotals, string> = {
  totalRows: "Total Lights",
  totalPrayers: "Total Prayers",
  totalListenEvents: "Total Listen Events",
  totalEatEvents: "Total Eat Events",
  totalShareEvents: "Total Share Events (Peer-to-Peer Care)",
  totalStoryEvents: "Total Story Events",
  totalHomesAdopted: "Homes Adopted",
  totalHomesPrayedFor: "Homes Prayed For",
  totalBelieverHomes: "Believer Homes",
};

function formatRatioPercent(ratio: number | null): string {
  if (ratio === null || !Number.isFinite(ratio)) return "—";
  return `${(ratio * 100).toFixed(1)}%`;
}

function formatServicePercent(pct: number | null): string {
  if (pct === null || !Number.isFinite(pct)) return "—";
  return `${pct.toFixed(2)}%`;
}

function formatSignedDelta(delta: number | null): string {
  if (delta === null || !Number.isFinite(delta)) return "—";
  if (delta > 0) return `+${delta}`;
  return String(delta);
}

function formatTimestamp(date: Date): string {
  return date.toISOString().replace("T", " ").slice(0, 16) + " UTC";
}

function buildYearOptions(
  availableYears: readonly number[],
  selected: number,
): number[] {
  const set = new Set<number>(availableYears);
  for (let y = CURRENT_YEAR - 4; y <= CURRENT_YEAR + 1; y++) {
    set.add(y);
  }
  set.add(selected);
  return Array.from(set).sort((a, b) => b - a);
}

interface MultiYearChartSeries<T> {
    key: keyof T;
    label: string;
    className: string;
    formatValue: (value: number) => string;
    toChartValue?: (value: number) => number;
}

interface MultiYearChartProps<T> {
    title: string;
    description: string;
    points: readonly T[];
    series: readonly MultiYearChartSeries<T>[];
    scaleMax?: number;
}

export const METRIC_TOOLTIP_EXPLANATIONS: Record<string, string> = {
  conversionGrowthRate:
    "Share of active attendance with both Holy Ghost infilling and Baptism dates in that year.",
  servicePercentage:
    "Share of active attendance serving on ministry teams for that year.",
  peerToPeerCarePercentage:
    "Share of active attendance with at least one BLESS Share/Serve event (Total Share events > 0) in that year (email-deduplicated).",
  reproducerPercentage:
    "Share of active attendance marked as reproducing (Metrics :: Reproducer) in that year.",
  peopleDisciplingNewBelievers:
    "Count of Chair 4 participants (excluding 2 Tim 2:2 focus response) for that year.",
  spiritualGrandparents:
    "Count of Chair 4 participants with score > 14 (excluding spiritual grandchildren focus response) for that year.",
};

interface ChartTooltipState {
  metric: string;
  year: number;
  value: string;
  explanation: string;
  xPercent: number;
  yPercent: number;
  alignRight: boolean;
  alignLeft: boolean;
}

export function buildChartTooltipValue(
  item: MultiYearChartSeries<any>,
  value: number | null,
): string {
  return value === null || !Number.isFinite(value)
    ? "No data uploaded for this year"
    : item.formatValue(value);
}

export function MultiYearChart<T extends { year: number }>({
    title,
    description,
    points,
    series,
    scaleMax = 100,
}: MultiYearChartProps<T>) {
    const [tooltip, setTooltip] = useState<ChartTooltipState | null>(null);
    const width = 720;
    const height = 240;
    const plotLeft = 72;
    const plotRight = 16;
    const plotTop = 18;
    const plotBottom = 42;
    const plotWidth = width - plotLeft - plotRight;
    const plotHeight = height - plotTop - plotBottom;
    const xForIndex = (index: number) =>
      points.length <= 1
        ? plotLeft + plotWidth / 2
        : plotLeft + (index / (points.length - 1)) * plotWidth;
    const yForValue = (value: number) =>
      plotTop +
      plotHeight -
      (Math.max(0, Math.min(scaleMax, value)) / scaleMax) * plotHeight;
    const ticks = [0, 1, 2, 3, 4].map((index) => (scaleMax * index) / 4);
    const formatTick = (tick: number) =>
      Number.isInteger(tick) ? String(tick) : tick.toFixed(1);
    const showTooltip = (
      item: MultiYearChartSeries<T>,
      point: T,
      _chartValue: number,
      missing: boolean,
      x: number,
      y: number,
      metricOverride?: string,
      explanationOverride?: string,
    ) => {
      const xPercent = (x / width) * 100;
      setTooltip({
        metric: metricOverride ?? item.label,
        year: point.year,
        value: missing
          ? "No data uploaded for this year"
          : item.formatValue(point[item.key] as number),
        explanation: explanationOverride ??
          METRIC_TOOLTIP_EXPLANATIONS[String(item.key)] ?? "",
        xPercent,
        yPercent: (y / height) * 100,
        alignRight: xPercent > 82,
        alignLeft: xPercent < 18,
      });
    };

    return (
      <section className="metrics-multi-year-card" aria-label={title}>
        <div className="metrics-panel-header">
          <h3>{title}</h3>
          <p>{description}</p>
        </div>
        <div className="metrics-chart-legend">
          {series.map((item) => (
            <span key={String(item.key)} className={item.className}>
              {item.label}
            </span>
          ))}
          <span className="metrics-chart-missing-key">○ Missing/un-uploaded</span>
        </div>
        <div className="metrics-chart-scroll">
          <svg
            className="metrics-multi-year-svg"
            viewBox={`0 0 ${width} ${height}`}
            role="img"
            aria-label={title}
            preserveAspectRatio="xMidYMid meet"
          >
            {ticks.map((tick) => {
              const y = yForValue(tick);
              return (
                <g key={tick} className="metrics-chart-grid">
                  <line x1={plotLeft} y1={y} x2={width - plotRight} y2={y} />
                  <text x={plotLeft - 14} y={y + 4} textAnchor="end">
                    {formatTick(tick)}
                  </text>
                </g>
              );
            })}
            {points.map((point, index) => (
              <text
                key={point.year}
                className="metrics-chart-year"
                x={xForIndex(index)}
                y={height - 12}
                textAnchor="middle"
              >
                {point.year}
              </text>
            ))}
            {series.map((item, seriesIndex) => {
              const available = points
                .map((point, index) => ({
                  value: point[item.key] as number | null,
                  index,
                }))
                .filter(
                  (entry): entry is { value: number; index: number } =>
                    entry.value !== null && Number.isFinite(entry.value),
                );
              let previousIndex = -2;
              const path = available
                .map((entry) => {
                  const command =
                    entry.index === previousIndex + 1 ? "L" : "M";
                  previousIndex = entry.index;
                  const chartValue = item.toChartValue?.(entry.value) ?? entry.value;
                  return `${command} ${xForIndex(entry.index)} ${yForValue(chartValue)}`;
                })
                .join(" ");
              return (
                <g key={String(item.key)} data-series={String(item.key)}>
                  {path && (
                    <path
                      className={`metrics-chart-line ${item.className}`}
                      d={path}
                    />
                  )}
                  {points.map((point, index) => {
                    const value = point[item.key] as number | null;
                    const missing = value === null || !Number.isFinite(value);
                    if (!missing) {
                      const chartValue = item.toChartValue?.(value) ?? value;
                      const pointX = xForIndex(index);
                      const pointY = yForValue(chartValue);
                      return (
                        <g
                          key={point.year}
                          tabIndex={0}
                          role="img"
                          aria-label={`${item.label} — ${point.year}: ${item.formatValue(value)}`}
                          onMouseEnter={() =>
                            showTooltip(item, point, chartValue, false, pointX, pointY)
                          }
                          onMouseLeave={(event) => {
                            if (document.activeElement !== event.currentTarget) {
                              setTooltip(null);
                            }
                          }}
                          onFocus={() =>
                            showTooltip(item, point, chartValue, false, pointX, pointY)
                          }
                          onBlur={() => setTooltip(null)}
                        >
                          <circle
                            className="metrics-chart-hit-target"
                            cx={pointX}
                            cy={pointY}
                            r={12}
                            fill="transparent"
                          />
                          <circle
                            className={`metrics-chart-point ${item.className}`}
                            cx={pointX}
                            cy={pointY}
                            r={5}
                            data-year={point.year}
                            data-value={item.formatValue(value)}
                          />
                        </g>
                      );
                    }

                    const missingSeriesIndexes = series
                      .map((seriesItem, candidateIndex) => {
                        const candidateValue = point[seriesItem.key] as number | null;
                        return candidateValue === null || !Number.isFinite(candidateValue)
                          ? candidateIndex
                          : -1;
                      })
                      .filter((candidateIndex) => candidateIndex >= 0);
                    const allSeriesMissing =
                      missingSeriesIndexes.length === series.length;

                    if (allSeriesMissing) {
                      if (seriesIndex !== 0) return null;
                      const label = `${point.year}: missing data for ${series
                        .map((seriesItem) => seriesItem.label)
                        .join(" and ")}`;
                      return (
                        <g
                          key={point.year}
                          role="img"
                          tabIndex={0}
                          aria-label={label}
                          data-year={point.year}
                          data-missing="true"
                          data-missing-kind="all-series"
                          onMouseEnter={() =>
                            showTooltip(
                              item,
                              point,
                              0,
                              true,
                              xForIndex(index),
                              yForValue(0) - 16,
                              `${series.map((seriesItem) => seriesItem.label).join(" & ")}`,
                              series
                                .map((seriesItem) =>
                                  METRIC_TOOLTIP_EXPLANATIONS[String(seriesItem.key)],
                                )
                                .filter(Boolean)
                                .join(" "),
                            )
                          }
                          onMouseLeave={(event) => {
                            if (document.activeElement !== event.currentTarget) setTooltip(null);
                          }}
                          onFocus={() =>
                            showTooltip(
                              item,
                              point,
                              0,
                              true,
                              xForIndex(index),
                              yForValue(0) - 16,
                              `${series.map((seriesItem) => seriesItem.label).join(" & ")}`,
                              series
                                .map((seriesItem) =>
                                  METRIC_TOOLTIP_EXPLANATIONS[String(seriesItem.key)],
                                )
                                .filter(Boolean)
                                .join(" "),
                            )
                          }
                          onBlur={() => setTooltip(null)}
                        >
                          <title>{label}</title>
                          <circle
                            className="metrics-chart-hit-target"
                            cx={xForIndex(index)}
                            cy={yForValue(0) - 16}
                            r={12}
                            fill="transparent"
                          />
                          <circle
                            className="metrics-chart-missing"
                            cx={xForIndex(index)}
                            cy={yForValue(0) - 16}
                            r={5}
                          />
                        </g>
                      );
                    }

                    const missingPosition = missingSeriesIndexes.indexOf(seriesIndex);
                    const missingCount = missingSeriesIndexes.length;
                    const horizontalOffset =
                      missingCount > 1
                        ? (missingPosition - (missingCount - 1) / 2) * 10
                        : 0;
                    const label = `${point.year}: missing data for ${item.label}`;
                    return (
                      <g
                        key={point.year}
                        role="img"
                        tabIndex={0}
                        aria-label={label}
                        data-year={point.year}
                        data-missing="true"
                        onMouseEnter={() =>
                          showTooltip(
                            item,
                            point,
                            0,
                            true,
                            xForIndex(index) + horizontalOffset,
                            yForValue(0) - 16 - missingPosition * 8,
                          )
                        }
                        onMouseLeave={(event) => {
                          if (document.activeElement !== event.currentTarget) setTooltip(null);
                        }}
                        onFocus={() =>
                          showTooltip(
                            item,
                            point,
                            0,
                            true,
                            xForIndex(index) + horizontalOffset,
                            yForValue(0) - 16 - missingPosition * 8,
                          )
                        }
                        onBlur={() => setTooltip(null)}
                      >
                        <title>{label}</title>
                        <circle
                          className="metrics-chart-hit-target"
                          cx={xForIndex(index) + horizontalOffset}
                          cy={yForValue(0) - 16 - missingPosition * 8}
                          r={12}
                          fill="transparent"
                        />
                        <circle
                          className="metrics-chart-missing"
                          cx={xForIndex(index) + horizontalOffset}
                          cy={yForValue(0) - 16 - missingPosition * 8}
                          r={5}
                        />
                      </g>
                    );
                  })}
                </g>
              );
            })}
          </svg>
          {tooltip && (
            <div
              className="metrics-chart-tooltip no-print"
              role="tooltip"
              style={{
                left: `${Math.max(18, Math.min(82, tooltip.xPercent))}%`,
                top: `${tooltip.yPercent}%`,
                transform: tooltip.alignRight
                  ? "translate(-100%, calc(-100% - 12px))"
                  : tooltip.alignLeft
                    ? "translate(12px, calc(-100% - 12px))"
                    : "translate(-50%, calc(-100% - 12px))",
              }}
            >
              <strong>{tooltip.metric} — {tooltip.year}</strong>
              <span>{tooltip.value}</span>
              <span>{tooltip.explanation}</span>
            </div>
          )}
        </div>
        <div className="metrics-chart-data-status">
          {series.map((item) => {
            const missingYears = points
              .filter((point) => {
                const value = point[item.key] as number | null;
                return value === null || !Number.isFinite(value);
              })
              .map((point) => point.year);
            return (
              <span key={String(item.key)}>
                {item.label}:{" "}
                {missingYears.length > 0
                  ? `Missing ${missingYears.join(", ")}`
                  : "data for every year"}
              </span>
            );
          })}
        </div>
      </section>
    );
}

export function buildMetricsJsonExport(
    snapshot: DashboardMetricsSnapshot,
    generatedAt: Date,
  ) {
    return {
      reportMetadata: {
        calendarYear: snapshot.calendarYear,
        generatedAt: generatedAt.toISOString(),
        activeAttendanceUpload:
          snapshot.majorMetric1Conversions.activeAttendanceUpload === null
            ? null
            : {
                fileName:
                  snapshot.majorMetric1Conversions.activeAttendanceUpload.fileName,
                rawRowCount:
                  snapshot.majorMetric1Conversions.activeAttendanceUpload
                    .rawRowCount,
              },
        activeBlessSnapshot:
          snapshot.majorMetric2Service.latestBlessSnapshot === null
            ? null
            : {
                fileName:
                  snapshot.majorMetric2Service.latestBlessSnapshot.fileName,
                calendarYear:
                  snapshot.majorMetric2Service.latestBlessSnapshot.calendarYear,
                uploadedAt:
                  snapshot.majorMetric2Service.latestBlessSnapshot.uploadedAt.toISOString(),
              },
      },
      multiYearSeries: snapshot.multiYearSeries,
      blessNeighborhoods: snapshot.blessNeighborhoods,
    };
}

export function buildBlessInteractionsCsv(
  rows: readonly BlessInteractionExportRow[],
): string {
  const headers = [
    "Rank",
    "Name",
    "Email",
    "Calendar Year",
    "Total BLESS Interactions (Excl. Prayer)",
    "Listen Events",
    "Eat Events",
    "Share (Serve) Events",
    "Story Events",
    "Began with Prayer (Excluded)",
    "Last Activity",
  ];
  const escapeField = (value: string | number) => {
    const field = String(value);
    return /[",\r\n]/.test(field)
      ? `"${field.replace(/"/g, '""')}"`
      : field;
  };
  const records = rows.map((row, index) => [
    index + 1,
    row.name,
    row.email,
    row.calendarYear,
    row.totalBlessInteractions,
    row.listenEvents,
    row.eatEvents,
    row.shareEvents,
    row.storyEvents,
    row.totalPrayers,
    row.lastActivity,
  ]);

  return [headers, ...records]
    .map((record) => record.map(escapeField).join(","))
    .join("\r\n") + "\r\n";
}

interface YearlyBarChartProps {
  title: string;
  byYear: Record<number, number>;
  selectedYear: number;
}

function YearlyBarChart({ title, byYear, selectedYear }: YearlyBarChartProps) {
  const entries = Object.entries(byYear)
    .map(([year, count]) => ({ year: Number(year), count }))
    .sort((a, b) => a.year - b.year);

  if (entries.length === 0) {
    return (
      <p className="metrics-empty-note">
        No year-by-year assessment records yet.
      </p>
    );
  }

  const maxCount = Math.max(1, ...entries.map((e) => e.count));

  return (
    <div className="metrics-bar-chart" role="region" aria-label={title}>
      {entries.map((entry) => {
        const widthPct = Math.round((entry.count / maxCount) * 100);
        const isSelected = entry.year === selectedYear;
        return (
          <div
            key={entry.year}
            className={`metrics-bar-row ${isSelected ? "is-selected" : ""}`}
          >
            <span className="metrics-bar-year">{entry.year}</span>
            <div className="metrics-bar-track" aria-hidden="true">
              <div
                className="metrics-bar-fill"
                style={{ width: `${widthPct}%` }}
              />
            </div>
            <span className="metrics-bar-value">{entry.count}</span>
          </div>
        );
      })}
    </div>
  );
}

export function MetricsDashboard({
  initialSnapshot,
  initialYear = CURRENT_YEAR,
}: MetricsDashboardProps) {
  const [calendarYear, setCalendarYear] = useState<number>(
    initialSnapshot?.calendarYear ?? initialYear,
  );
  const [selectedBlessSnapshotId, setSelectedBlessSnapshotId] = useState<
    string | undefined
  >(initialSnapshot?.majorMetric2Service.latestBlessSnapshot?.id);
  const [snapshot, setSnapshot] = useState<DashboardMetricsSnapshot | null>(
    initialSnapshot ?? null,
  );
  const [reportGeneratedAt] = useState(() => new Date());
  const [loading, setLoading] = useState<boolean>(!initialSnapshot);
  const [loadError, setLoadError] = useState<string | null>(null);

  // CSV Upload form state
  const [uploadType, setUploadType] =
    useState<MetricsCsvUploadType>("attendance");
  const [uploadYear, setUploadYear] = useState<number>(
    initialSnapshot?.calendarYear ?? initialYear,
  );
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState<boolean>(false);
  const [uploadStatus, setUploadStatus] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  const loadMetrics = useCallback(
    async (year: number, blessSnapshotId?: string) => {
      setLoading(true);
      setLoadError(null);
      try {
        const data = await fetchDashboardMetrics(year, blessSnapshotId);
        setSnapshot(data);
      } catch (err) {
        setLoadError(
          err instanceof Error
            ? err.message
            : "Failed to load Disciple-Making Metrics.",
        );
      } finally {
        setLoading(false);
      }
    },
    [],
  );

  useEffect(() => {
    if (initialSnapshot) return;
    void loadMetrics(calendarYear, selectedBlessSnapshotId);
  }, [calendarYear, selectedBlessSnapshotId, initialSnapshot, loadMetrics]);

  const yearOptions = useMemo(
    () => buildYearOptions(snapshot?.availableYears ?? [], calendarYear),
    [snapshot?.availableYears, calendarYear],
  );

  function handleDashboardYearChange(e: ChangeEvent<HTMLSelectElement>) {
    const nextYear = Number(e.target.value);
    setCalendarYear(nextYear);
    setSelectedBlessSnapshotId(undefined);
    if (initialSnapshot) {
      void loadMetrics(nextYear, undefined);
    }
  }

  function handleBlessSnapshotChange(e: ChangeEvent<HTMLSelectElement>) {
    const nextId = e.target.value || undefined;
    setSelectedBlessSnapshotId(nextId);
    void loadMetrics(calendarYear, nextId);
  }

  function handleFileChange(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0] ?? null;
    setSelectedFile(file);
    setUploadStatus(null);
  }

  async function handleCsvUploadSubmit(e: FormEvent) {
    e.preventDefault();
    if (!selectedFile) {
      setUploadStatus({
        type: "error",
        text: "Please choose a CSV file to upload.",
      });
      return;
    }

    setUploading(true);
    setUploadStatus(null);

    try {
      const csvText = await selectedFile.text();
      const input = {
        csvText,
        fileName: selectedFile.name,
        calendarYear: uploadYear,
      };

      if (uploadType === "attendance") {
        const res = await ingestAttendanceCsv(input);
        setUploadStatus({
          type: "success",
          text: `Uploaded ${res.upload.fileName} for ${uploadYear}: ${res.upload.rawRowCount} attendance rows activated, ${res.analysis.conversions.conversionCount} conversions, ${res.analysis.reproducers.annualReproducerCount} annual reproducers (${res.milestonesInserted} milestones added, ${res.milestonesUpdated} updated).`,
        });
        setSelectedBlessSnapshotId(undefined);
      } else if (uploadType === "service_team") {
        const res = await ingestServiceTeamCsv(input);
        setUploadStatus({
          type: "success",
          text: `Updated ${uploadYear} Service Metric from ${res.upload.fileName}: ${res.serviceMetric.teamRowCount} / ${res.serviceMetric.attendanceRowCount} (${res.serviceMetric.servicePercentage.toFixed(2)}%).`,
        });
      } else {
        const res = await ingestBlessLightsCsv(input);
        setSelectedBlessSnapshotId(res.snapshot.id);
        setUploadStatus({
          type: "success",
          text: `Uploaded BLESS snapshot ${res.snapshot.fileName} for ${uploadYear}: ${res.snapshot.totalRows} lights, ${res.peerToPeerCareCount} peer-to-peer care participants in ${uploadYear}.`,
        });
      }

      setCalendarYear(uploadYear);
      setSelectedFile(null);
      await loadMetrics(
        uploadYear,
        uploadType === "bless_lights" ? undefined : selectedBlessSnapshotId,
      );
    } catch (err) {
      setUploadStatus({
        type: "error",
        text:
          err instanceof Error ? err.message : "Failed to process CSV upload.",
      });
    } finally {
      setUploading(false);
    }
  }

  const activeBlessSnapshot =
    snapshot?.majorMetric2Service.latestBlessSnapshot ?? null;
  const activeAttendanceUpload =
    snapshot?.majorMetric1Conversions.activeAttendanceUpload ?? null;
  const availableBlessSnapshots =
    snapshot?.majorMetric2Service.availableBlessSnapshots ?? [];
  const blessInteractionRows = useMemo(
    () =>
      buildBlessInteractionExportRows(
        snapshot?.blessLightRows ?? [],
        calendarYear,
      ),
    [snapshot?.blessLightRows, calendarYear],
  );

  function handleExportJson() {
    if (!snapshot) return;
    const payload = buildMetricsJsonExport(snapshot, reportGeneratedAt);
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `discipleship-metrics-${snapshot.calendarYear}.json`;
    link.click();
    URL.revokeObjectURL(url);
  }

  function handleDownloadBlessCsv() {
    if (!snapshot || loading || blessInteractionRows.length === 0) return;
    const blob = new Blob([buildBlessInteractionsCsv(blessInteractionRows)], {
      type: "text/csv;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `bless-interactions-${calendarYear}.csv`;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 0);
  }

  return (
    <section
      className="metrics-dashboard-section"
      aria-labelledby="metrics-dashboard-heading"
    >
      {/* Top Bar: Title + Dashboard Calendar Year Selector */}
      <div className="metrics-topbar">
        <div>
          <h2 id="metrics-dashboard-heading">Disciple-Making Metrics</h2>
          <p className="metrics-subtitle">
            Track Conversions, Service, Reproduction, and Multiplication by
            calendar year and across all years.
          </p>
        </div>
        <div className="metrics-year-controls no-print">
          <label htmlFor="dashboard-year-select">Dashboard Year</label>
          <select
            id="dashboard-year-select"
            aria-label="Dashboard Calendar Year"
            value={calendarYear}
            onChange={handleDashboardYearChange}
          >
            {yearOptions.map((y) => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
          </select>
          <button
            type="button"
            className="button button-secondary admin-btn-sm"
            onClick={() => void loadMetrics(calendarYear, selectedBlessSnapshotId)}
            disabled={loading}
          >
            {loading ? "Loading..." : "Refresh"}
          </button>
          <button
            type="button"
            className="button button-primary admin-btn-sm"
            onClick={() => window.print()}
          >
            Print Report
          </button>
          <button
            type="button"
            className="button button-secondary admin-btn-sm"
            onClick={handleExportJson}
            disabled={!snapshot}
          >
            Export JSON
          </button>
          <button
            type="button"
            className="button button-secondary admin-btn-sm no-print"
            onClick={handleDownloadBlessCsv}
            disabled={
              !snapshot ||
              loading ||
              snapshot.calendarYear !== calendarYear ||
              blessInteractionRows.length === 0
            }
          >
            Download BLESS Interactions CSV
          </button>
        </div>
      </div>

      {/* CSV Upload Workflow Panel */}
      <form
        className="metrics-upload-panel no-print"
        onSubmit={handleCsvUploadSubmit}
        aria-label="CSV Metrics Upload"
      >
        <div className="metrics-upload-header">
          <h3>Upload Metrics CSV</h3>
          <p>
            Select the CSV type and target calendar year before uploading.
            Attendance uploads set the denominator for that year.
          </p>
        </div>

        <div className="metrics-upload-grid">
          <div className="admin-form-group">
            <label htmlFor="csv-upload-type">CSV Type</label>
            <select
              id="csv-upload-type"
              aria-label="CSV Upload Type"
              value={uploadType}
              onChange={(e) =>
                setUploadType(e.target.value as MetricsCsvUploadType)
              }
            >
              <option value="attendance">
                Attendance &amp; Reproducers (currently-attending-ocupc-*.csv)
              </option>
              <option value="service_team">
                Service Team (OCUPC Music &amp; Media teams - *.csv)
              </option>
              <option value="bless_lights">
                BLESS Lights (lights_*.csv)
              </option>
            </select>
          </div>

          <div className="admin-form-group">
            <label htmlFor="csv-upload-year">Upload Calendar Year</label>
            <select
              id="csv-upload-year"
              aria-label="Upload Calendar Year"
              value={uploadYear}
              onChange={(e) => setUploadYear(Number(e.target.value))}
            >
              {yearOptions.map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
            </select>
          </div>

          <div className="admin-form-group">
            <label htmlFor="csv-file-input">CSV File</label>
            <input
              id="csv-file-input"
              aria-label="CSV File"
              type="file"
              accept=".csv,text/csv"
              onChange={handleFileChange}
            />
          </div>

          <div className="metrics-upload-submit">
            <button
              type="submit"
              className="button button-primary admin-btn-sm"
              disabled={uploading}
            >
              {uploading ? "Uploading..." : "Upload & Process CSV"}
            </button>
          </div>
        </div>

        {uploadStatus && (
          <div
            className={`status-message ${
              uploadStatus.type === "error"
                ? "admin-error-message"
                : "admin-success-message"
            }`}
            role="status"
          >
            {uploadStatus.text}
          </div>
        )}
      </form>

      {loadError && (
        <div className="status-message admin-error-message" role="alert">
          {loadError}
        </div>
      )}

      {snapshot && (
        <>
          <section className="metrics-report-header" aria-label="Report Summary">
            <h3>Report Summary</h3>
            <dl className="metrics-report-meta">
              <div>
                <dt>Calendar year</dt>
                <dd>{snapshot.calendarYear}</dd>
              </div>
              <div>
                <dt>Report generated</dt>
                <dd>{formatTimestamp(reportGeneratedAt)}</dd>
              </div>
              <div>
                <dt>Active attendance upload</dt>
                <dd>
                  {activeAttendanceUpload
                    ? `${activeAttendanceUpload.fileName} · ${activeAttendanceUpload.rawRowCount} rows`
                    : "No active attendance upload"}
                </dd>
              </div>
              <div>
                <dt>Active BLESS snapshot</dt>
                <dd>
                  {activeBlessSnapshot
                    ? `${activeBlessSnapshot.fileName} · ${activeBlessSnapshot.calendarYear} · ${formatTimestamp(activeBlessSnapshot.uploadedAt)}`
                    : "No active BLESS snapshot"}
                </dd>
              </div>
            </dl>
            <div className="metrics-how-to-read">
              <h4>How to Read This Report</h4>
              <p>
                Values labeled with a year describe that calendar year. “All
                Years” values are cumulative. Percentages compare people to the
                active attendance upload for the selected year.
              </p>
            </div>
          </section>

          <MultiYearChart<MetricsPercentageYearPoint>
            title="Multi-Year Rates & Percentages"
            description="Year-over-year percentages. Hollow markers indicate missing or un-uploaded data."
            points={snapshot.multiYearSeries.percentages}
            series={[
              {
                key: "conversionGrowthRate",
                label: "Conversion Growth Rate %",
                className: "metrics-series-conversion",
                formatValue: (value) => `${(value * 100).toFixed(1)}%`,
                toChartValue: (value) => value * 100,
              },
              {
                key: "servicePercentage",
                label: "Service Team %",
                className: "metrics-series-service",
                formatValue: (value) => `${value.toFixed(1)}%`,
              },
              {
                key: "peerToPeerCarePercentage",
                label: "Peer-to-Peer Care %",
                className: "metrics-series-peer",
                formatValue: (value) => `${(value * 100).toFixed(1)}%`,
                toChartValue: (value) => value * 100,
              },
              {
                key: "reproducerPercentage",
                label: "Reproducer %",
                className: "metrics-series-reproducer",
                formatValue: (value) => `${(value * 100).toFixed(1)}%`,
                toChartValue: (value) => value * 100,
              },
            ]}
          />

          <section className="metrics-multi-year-card" aria-label="Multi-Year Reproduction and Multiplication">
            <div className="metrics-panel-header">
              <h3>Multi-Year Reproduction &amp; Multiplication</h3>
              <p>
                People Discipling New Believers and Spiritual Grandparents by
                calendar year.
              </p>
            </div>
            <MultiYearChart<MetricsReproductionYearPoint>
              title="Reproduction & Multiplication by Year"
              description="Counts by calendar year. Hollow markers indicate missing data."
              points={snapshot.multiYearSeries.reproductionAndMultiplication}
              series={[
                {
                  key: "peopleDisciplingNewBelievers",
                  label: "People Discipling New Believers",
                  className: "metrics-series-reproduction",
                  formatValue: (value) => String(value),
                },
                {
                  key: "spiritualGrandparents",
                  label: "Spiritual Grandparents",
                  className: "metrics-series-multiplication",
                  formatValue: (value) => String(value),
                },
              ]}
              scaleMax={Math.max(
                1,
                ...snapshot.multiYearSeries.reproductionAndMultiplication.flatMap(
                  (point) => [
                    point.peopleDisciplingNewBelievers ?? 0,
                    point.spiritualGrandparents ?? 0,
                  ],
                ),
              )}
            />
            <div className="metrics-multi-year-totals">
              <p>
                People Discipling New Believers:{" "}
                <strong>
                  {snapshot.majorMetric3Reproduction.disciplingNewBelieversForYear}
                </strong>{" "}
                in {snapshot.calendarYear};{" "}
                <strong>
                  {snapshot.majorMetric3Reproduction.disciplingNewBelieversAllYears}
                </strong>{" "}
                all-years
              </p>
              <p>
                Spiritual Grandparents:{" "}
                <strong>
                  {snapshot.majorMetric4Multiplication.spiritualGrandparentsForYear}
                </strong>{" "}
                in {snapshot.calendarYear};{" "}
                <strong>
                  {snapshot.majorMetric4Multiplication.spiritualGrandparentsAllYears}
                </strong>{" "}
                all-years
              </p>
              <p>
                First-Time Reproducers:{" "}
                <strong>
                  {snapshot.majorMetric1Conversions.firstTimeReproducerCountForYear}
                </strong>{" "}
                in {snapshot.calendarYear};{" "}
                <strong>
                  {snapshot.majorMetric1Conversions.firstTimeReproducerCountAllYears}
                </strong>{" "}
                all-time
              </p>
            </div>
          </section>

          {/* Four Major Metrics Cards */}
          <div className="metrics-cards-grid">
            {/* Major Metric 1: Conversions */}
            <article className="metrics-card" aria-label="Major Metric 1: Conversions">
              <div className="metrics-card-kicker">Major Metric 1 · {snapshot.calendarYear}</div>
              <h3>Conversions</h3>
              <p className="metrics-definition">
                Conversions shows the share of the active attendance file who
                became believers and the people who first reproduced in the
                selected year.
              </p>
              <div className="metrics-stat-row">
                <div className="metrics-stat">
                  <span className="metrics-stat-label">Conversion Growth Rate</span>
                  <strong className="metrics-stat-value">
                    {formatRatioPercent(
                      snapshot.majorMetric1Conversions.conversionGrowthRate,
                    )}
                  </strong>
                  <span className="metrics-stat-meta">
                    {snapshot.majorMetric1Conversions.conversionCount} /{" "}
                    {snapshot.majorMetric1Conversions.attendanceRowCount ?? "—"} attending
                  </span>
                </div>
                <div className="metrics-stat">
                  <span className="metrics-stat-label">
                    First-Time Reproducers ({snapshot.calendarYear})
                  </span>
                  <strong className="metrics-stat-value">
                    {snapshot.majorMetric1Conversions.firstTimeReproducerCountForYear}
                  </strong>
                  <span className="metrics-stat-meta">
                    All Years Total:{" "}
                    {snapshot.majorMetric1Conversions.firstTimeReproducerCountAllYears}
                  </span>
                </div>
              </div>
            </article>

            {/* Major Metric 2: Service */}
            <article className="metrics-card" aria-label="Major Metric 2: Service">
              <div className="metrics-card-kicker">Major Metric 2 · {snapshot.calendarYear}</div>
              <h3>Service</h3>
              <p className="metrics-definition">
                Service compares the service-team roster with attendance,
                while Option A Peer-to-Peer Care counts people with Share
                activity in the selected year.
              </p>
              <div className="metrics-stat-row">
                <div className="metrics-stat">
                  <span className="metrics-stat-label">Service Team %</span>
                  <strong className="metrics-stat-value">
                    {formatServicePercent(
                      snapshot.majorMetric2Service.servicePercentage,
                    )}
                  </strong>
                  <span className="metrics-stat-meta">
                    {snapshot.majorMetric2Service.teamRowCount ?? "—"} /{" "}
                    {snapshot.majorMetric2Service.attendanceRowCount ?? "—"} attending
                  </span>
                </div>
                <div className="metrics-stat">
                  <span className="metrics-stat-label">
                    Peer-to-Peer Care ({snapshot.calendarYear})
                  </span>
                  <strong className="metrics-stat-value">
                    {formatRatioPercent(
                      snapshot.majorMetric2Service.peerToPeerCarePercentage,
                    )}
                  </strong>
                  <span className="metrics-stat-meta">
                    {snapshot.majorMetric2Service.peerToPeerCareCount} lights with Share events
                  </span>
                </div>
              </div>

              {activeBlessSnapshot && (
                <div className="metrics-snapshot-meta">
                  <p>
                    BLESS Snapshot: <strong>{activeBlessSnapshot.fileName}</strong> (
                    {activeBlessSnapshot.calendarYear}) ·{" "}
                    {formatTimestamp(activeBlessSnapshot.uploadedAt)}
                  </p>
                  {availableBlessSnapshots.length > 1 && (
                    <div className="metrics-snapshot-picker no-print">
                      <label htmlFor="bless-snapshot-select">Inspect Snapshot</label>
                      <select
                        id="bless-snapshot-select"
                        aria-label="BLESS Snapshot"
                        value={activeBlessSnapshot.id}
                        onChange={handleBlessSnapshotChange}
                      >
                        {availableBlessSnapshots.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.fileName} ({s.calendarYear}) —{" "}
                            {formatTimestamp(s.uploadedAt)}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                </div>
              )}
            </article>

            {/* Major Metric 3: Reproduction */}
            <article className="metrics-card" aria-label="Major Metric 3: Reproduction">
              <div className="metrics-card-kicker">Major Metric 3 · {snapshot.calendarYear} &amp; All Years</div>
              <h3>Reproduction</h3>
              <p className="metrics-definition">
                People Discipling New Believers shows selected-year and
                all-years totals for people currently discipling new believers.
              </p>
              <div className="metrics-stat-row">
                <div className="metrics-stat">
                  <span className="metrics-stat-label">
                    Reproducer % ({snapshot.calendarYear})
                  </span>
                  <strong className="metrics-stat-value">
                    {formatRatioPercent(
                      snapshot.majorMetric3Reproduction.reproducerPercentage,
                    )}
                  </strong>
                  <span className="metrics-stat-meta">
                    {snapshot.majorMetric3Reproduction.annualReproducerCount} /{" "}
                    {snapshot.majorMetric3Reproduction.attendanceRowCount ?? "—"} attending
                  </span>
                </div>
                <div className="metrics-stat">
                  <span className="metrics-stat-label">
                    Discipling New Believers
                  </span>
                  <strong className="metrics-stat-value">
                    {snapshot.majorMetric3Reproduction.disciplingNewBelieversForYear}
                  </strong>
                  <span className="metrics-stat-meta">
                    All Years Total:{" "}
                    {snapshot.majorMetric3Reproduction.disciplingNewBelieversAllYears}
                  </span>
                </div>
              </div>
              <YearlyBarChart
                title="People Discipling New Believers by Year"
                byYear={
                  snapshot.majorMetric3Reproduction.disciplingNewBelieversByYear
                }
                selectedYear={snapshot.calendarYear}
              />
            </article>

            {/* Major Metric 4: Multiplication */}
            <article className="metrics-card" aria-label="Major Metric 4: Multiplication">
              <div className="metrics-card-kicker">Major Metric 4 · {snapshot.calendarYear} &amp; All Years</div>
              <h3>Multiplication</h3>
              <p className="metrics-definition">
                Spiritual Grandparents shows selected-year and all-years totals
                for people who have multiplied beyond their own disciples.
              </p>
              <div className="metrics-stat-row">
                <div className="metrics-stat">
                  <span className="metrics-stat-label">
                    Spiritual Grandparents ({snapshot.calendarYear})
                  </span>
                  <strong className="metrics-stat-value">
                    {snapshot.majorMetric4Multiplication.spiritualGrandparentsForYear}
                  </strong>
                  <span className="metrics-stat-meta">
                    Chair 4 Score &gt; 14 (excl. grandchildren focus)
                  </span>
                </div>
                <div className="metrics-stat">
                  <span className="metrics-stat-label">All Years Total</span>
                  <strong className="metrics-stat-value">
                    {snapshot.majorMetric4Multiplication.spiritualGrandparentsAllYears}
                  </strong>
                  <span className="metrics-stat-meta">
                    Cumulative Spiritual Grandparents
                  </span>
                </div>
              </div>
              <YearlyBarChart
                title="Spiritual Grandparents by Year"
                byYear={
                  snapshot.majorMetric4Multiplication.spiritualGrandparentsByYear
                }
                selectedYear={snapshot.calendarYear}
              />
            </article>
          </div>

          {/* BLESS Consecutive Upload Delta Arrows */}
          <section className="metrics-panel" aria-label="BLESS Snapshot Deltas">
            <div className="metrics-panel-header">
              <h3>BLESS Snapshot Net-New Deltas</h3>
              <p>
                Compares the active snapshot&apos;s net-new change against the
                immediately preceding BLESS upload.
              </p>
              <p className="metrics-definition">
                BLESS Delta Arrows compare the active snapshot&apos;s net-new
                change with the immediately preceding upload.
              </p>
              <p className="metrics-definition">
                Includes Begin with Prayer (Total Prayers), Listen, Eat,
                Share/Serve, and Story. The CSV outreach export excludes prayer.
              </p>
            </div>
            {snapshot.majorMetric2Service.blessDeltaComparisons.length === 0 ? (
              <p className="metrics-empty-note">
                Upload a BLESS Lights CSV (lights_*.csv) to view cumulative
                totals and consecutive upload delta arrows.
              </p>
            ) : (
              <div className="metrics-deltas-grid">
                {activeBlessSnapshot && (
                  <div className="metrics-delta-card metrics-total-actions-card">
                    <span className="metrics-delta-label">Total Actions</span>
                    <strong>
                      {calculateTotalNetNewActions(
                        activeBlessSnapshot.deltasFromPrevious,
                      ).toLocaleString()}
                    </strong>
                  </div>
                )}
                {snapshot.majorMetric2Service.blessDeltaComparisons.map((item) => (
                  <div className="metrics-delta-card" key={item.metric}>
                    <span className="metrics-delta-label">
                      {BLESS_METRIC_LABELS[item.metric]}
                    </span>
                    <div className="metrics-delta-values">
                      <strong>{item.currentTotal.toLocaleString()}</strong>
                      <span
                        className={`delta-arrow is-${item.direction}`}
                        aria-label={`${BLESS_METRIC_LABELS[item.metric]} trend ${item.direction}`}
                      >
                        {item.direction === "up"
                          ? "↑"
                          : item.direction === "down"
                            ? "↓"
                            : "—"}
                      </span>
                    </div>
                    <span className="metrics-delta-meta">
                      Net new: {formatSignedDelta(item.deltaFromPrevious)} (prev:{" "}
                      {formatSignedDelta(item.previousDelta)})
                    </span>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* 4-Chair Breakdown & Movement */}
          <section className="metrics-panel" aria-label="Four-Chair Breakdown and Movement">
            <div className="metrics-panel-header">
              <h3>Four-Chair Breakdown &amp; Movement</h3>
              <p>
                {snapshot.chairBreakdown.totalParticipants} total participants ·{" "}
                {snapshot.chairMovement.participantsWithMovement} moved across
                multiple chairs
              </p>
              <p className="metrics-definition">
                4-Chair Movement shows current chair assignments and how many
                participants have moved between chairs.
              </p>
            </div>

            <div className="metrics-chair-grid">
              {[
                { label: "Chair 1", count: snapshot.chairBreakdown.chair1 },
                { label: "Chair 2", count: snapshot.chairBreakdown.chair2 },
                { label: "Chair 3", count: snapshot.chairBreakdown.chair3 },
                { label: "Chair 4", count: snapshot.chairBreakdown.chair4 },
                { label: "Unassigned", count: snapshot.chairBreakdown.unassigned },
              ].map((c) => (
                <div className="metrics-chair-pill" key={c.label}>
                  <span>{c.label}</span>
                  <strong>{c.count}</strong>
                </div>
              ))}
            </div>

            <div className="metrics-transitions">
              <h4>Chair-to-Chair Transitions</h4>
              {Object.keys(snapshot.chairMovement.transitions).length === 0 ? (
                <p className="metrics-empty-note">
                  No multi-chair transitions recorded yet.
                </p>
              ) : (
                <ul className="metrics-transition-list">
                  {Object.entries(snapshot.chairMovement.transitions)
                    .sort(([a], [b]) => a.localeCompare(b))
                    .map(([transition, count]) => (
                      <li key={transition} className="metrics-transition-item">
                        <span>{transition.replace("->", " → ")}</span>
                        <strong>{count}</strong>
                      </li>
                    ))}
                </ul>
              )}
            </div>
          </section>

          {/* BLESS Neighborhood Breakdown Table */}
          <section className="metrics-panel" aria-label="BLESS Neighborhood Breakdown">
            <div className="metrics-panel-header">
              <h3>BLESS Neighborhood Breakdown</h3>
              <p>
                {snapshot.blessNeighborhoods.length} neighborhood
                {snapshot.blessNeighborhoods.length === 1 ? "" : "s"} in active
                snapshot
              </p>
              <p className="metrics-definition">
                BLESS Neighborhoods groups the active snapshot&apos;s lights
                and activity totals by neighborhood.
              </p>
            </div>

            {snapshot.blessNeighborhoods.length === 0 ? (
              <p className="metrics-empty-note">
                No neighborhood rows available for the selected BLESS snapshot.
              </p>
            ) : (
              <div className="metrics-table-scroll">
                <table className="metrics-neighborhood-table">
                  <thead>
                    <tr>
                      <th>Neighborhood</th>
                      <th>City / Zip</th>
                      <th>Lights</th>
                      <th>Homes Adopted</th>
                      <th>Homes Prayed for</th>
                      <th>Believer homes</th>
                      <th>Total Prayers</th>
                      <th>Total Listen events</th>
                      <th>Total Eat events</th>
                      <th>Total Share events</th>
                      <th>Total Story events</th>
                    </tr>
                  </thead>
                  <tbody>
                    {snapshot.blessNeighborhoods.map((row) => (
                      <tr key={row.neighborhood}>
                        <td>
                          <strong>{row.neighborhoodLabel}</strong>
                          <span className="metrics-neighborhood-code">
                            {row.neighborhood}
                          </span>
                        </td>
                        <td>
                          {[row.city, row.state, row.zip]
                            .filter(Boolean)
                            .join(" ") || "—"}
                        </td>
                        <td>{row.lightCount}</td>
                        <td>{row.homesAdopted}</td>
                        <td>{row.homesPrayedFor}</td>
                        <td>{row.believerHomes}</td>
                        <td>{row.totalPrayers}</td>
                        <td>{row.totalListenEvents}</td>
                        <td>{row.totalEatEvents}</td>
                        <td>{row.totalShareEvents}</td>
                        <td>{row.totalStoryEvents}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}
    </section>
  );
}
