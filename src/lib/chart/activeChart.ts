import type { IChartApi } from "lightweight-charts";

/** The chart on screen, for features outside ChartCanvas that need it (screenshots). */
let active: IChartApi | null = null;

export function setActiveChart(chart: IChartApi | null) {
  active = chart;
}

/** The chart as a PNG, with drawings, indicators, price lines and markers (not the crosshair). */
export function captureChart(): Promise<Blob | null> {
  const chart = active;
  if (!chart) return Promise.resolve(null);
  const canvas = chart.takeScreenshot(true, false);
  return new Promise((resolve) => canvas.toBlob((b) => resolve(b), "image/png"));
}
