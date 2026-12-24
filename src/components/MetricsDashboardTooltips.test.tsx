// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { METRIC_TOOLTIP_EXPLANATIONS, MultiYearChart } from "./MetricsDashboard";

afterEach(cleanup);

describe("multi-year chart tooltips", () => {
  it("shows exact value and explanation on hover and focus", () => {
    const { container } = render(
      <MultiYearChart
        title="Multi-Year Rates"
        description=""
        points={[
          { year: 2025, servicePercentage: 58 },
          { year: 2026, servicePercentage: 61.5 },
        ]}
        series={[
          {
            key: "servicePercentage",
            label: "Service Team %",
            className: "metrics-series-service",
            formatValue: (value) => `${value.toFixed(1)}%`,
          },
        ]}
      />,
    );

    const point = container.querySelector(
      'g[data-series="servicePercentage"] g[tabindex="0"][aria-label*="2026"]',
    );
    expect(point).not.toBeNull();

    fireEvent.mouseEnter(point!);
    let tooltip = screen.getByRole("tooltip");
    expect(tooltip.textContent).toContain("Service Team % — 2026");
    expect(tooltip.textContent).toContain("61.5%");
    expect(tooltip.textContent).toContain(
      METRIC_TOOLTIP_EXPLANATIONS.servicePercentage,
    );

    fireEvent.mouseLeave(point!);
    fireEvent.focus(point!);
    tooltip = screen.getByRole("tooltip");
    expect(tooltip.textContent).toContain("Service Team % — 2026");
  });

  it("shows missing text and explanations for consolidated hollow markers", () => {
    const { container } = render(
      <MultiYearChart
        title="Reproduction & Multiplication"
        description=""
        points={[
          {
            year: 2022,
            peopleDisciplingNewBelievers: null,
            spiritualGrandparents: null,
          },
        ]}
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
        scaleMax={20}
      />,
    );

    const missingMarker = container.querySelector(
      '[data-missing-kind="all-series"]',
    );
    expect(missingMarker).not.toBeNull();
    fireEvent.mouseEnter(missingMarker!);

    const tooltip = screen.getByRole("tooltip");
    expect(tooltip.textContent).toContain("No data uploaded for this year");
    expect(tooltip.textContent).toContain("People Discipling New Believers");
    expect(tooltip.textContent).toContain("Spiritual Grandparents");
    expect(tooltip.textContent).toContain(
      METRIC_TOOLTIP_EXPLANATIONS.peopleDisciplingNewBelievers,
    );
    expect(tooltip.textContent).toContain(
      METRIC_TOOLTIP_EXPLANATIONS.spiritualGrandparents,
    );
  });
});
