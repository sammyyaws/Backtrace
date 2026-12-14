/**
 * Credit to TradingView for the Lightweight Charts™ library (Apache 2.0).
 *
 * Its licence asks for the attribution notice (repo NOTICE file) and a link to tradingview.com on a
 * page every user can reach. We turn off the library's on-chart "TV" logo (`attributionLogo: false`
 * in chartOptions) and show our own mark instead, so this credit MUST stay visible in:
 *   - the public footer (every public page) and the About page
 *   - the chart settings dialog (reachable from the app, including the installed app)
 * Do not remove these without turning `attributionLogo` back on.
 */
export const CHART_LIBRARY_CREDIT = {
  text: "Charts by TradingView Lightweight Charts™",
  href: "https://www.tradingview.com/",
} as const;
