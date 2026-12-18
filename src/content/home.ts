/**
 * Homepage copy (Homepage SRS §4–§11), kept as data so sections stay reusable and the words can be
 * edited without touching layout code.
 *
 * ACCURACY RULE (SRS §9.3, §10, §16.10): every statement here must describe what the product does
 * today. Counts come from the engines (79 drawing tools, 65 indicators). Market sources: lib/market and the
 * backend's providers (Binance, Deriv, Dukascopy).
 * Update this file when the product changes.
 */

export interface Shot {
  src: string;
  alt: string;
  width: number;
  height: number;
}

const shot = (name: string, alt: string): Shot => ({ src: `/marketing/${name}.webp`, alt, width: 1600, height: 1000 });

export const SHOTS = {
  interface: shot("interface", "The SaysTicks chart workspace: a Bitcoin candlestick chart with two EMAs, a Fibonacci retracement and an RSI pane"),
  phone: { src: "/marketing/interface-phone.webp", alt: "SaysTicks on a phone: a Bitcoin chart with indicators", width: 780, height: 1688 },
  drawing: shot("drawing-tools", "The drawing tool picker open on the Lines category, next to a chart with a trend line and a Fibonacci retracement"),
  indicators: shot("indicator-settings", "The Bollinger Bands settings dialog on the Style tab, with colours, plot types and line styles for each band"),
  chartSettings: shot("chart-settings", "The chart settings dialog with appearance options for the chart"),
  backtesting: shot(
    "backtesting",
    "A backtesting session on EURUSD 15m: the session clock and replay controls, an open buy with its entry, stop-loss and take-profit lines, a pending buy limit, the order ticket and the open trades with balance and equity",
  ),
  journal: shot("journal-dashboard", "The trading journal dashboard: net P/L, win rate, profit factor, average R, drawdown, the equity curve, monthly P/L, a trading calendar and the R-multiple distribution"),
  tradeJournal: shot("trade-journal", "One trade in the journal: entry, exit, risk, R and MFE/MAE, the setup and reasoning, the fills from the backtest and a Markdown note"),
  mt5: shot("mt5-import", "Importing an MT5 history report: the preview shows the prop-firm account, its starting balance, 18 new trades, the period and the net P/L before importing"),
};

export const HERO = {
  headline: "Analyse, backtest and journal, built around your trading style.",
  description:
    "SaysTicks brings charting, drawing tools and indicators together with backtesting on historical data and a trading journal. Practise your strategy, track every trade, and see what really works for you.",
  primary: { label: "Start analysing", href: "/chart" },
  secondary: { label: "Explore features", href: "#features" },
};

export const INTRO = {
  title: "Your analysis should follow your strategy, not the other way round.",
  body:
    "Every trader reads the market differently. SaysTicks gives you a flexible workspace: set up your charts, style your tools, and build an analysis routine that reflects how you trade.",
  points: [
    "One workspace for charts, drawings and indicators",
    "79 drawing and annotation tools with reusable styles",
    "65 indicators with editable inputs and styles",
    "Backtesting on historical data with a simulated account",
    "A trading journal with analytics, psychology and reviews",
    "Import your MT5 trade history, prop-firm accounts included",
    "Works on desktop and phone, and installs as an app",
  ],
};

export interface EngineContent {
  id: string;
  title: string;
  description: string;
  capabilities: string[];
  /** What sets it apart (SRS "unique selling point"). */
  difference: string;
  shot: Shot;
}

export const ENGINES: Record<"charting" | "drawing" | "indicators", EngineContent> = {
  charting: {
    id: "charting",
    title: "Charting engine",
    description: "An interactive chart that gives you the control you need to study a market, from seconds to months.",
    capabilities: [
      "Candlesticks, OHLC bars, line and Heikin Ashi charts",
      "16 timeframes, from 1 second to 1 month",
      "Smooth zoom, scroll and price scaling",
      "Indicators in their own resizable panes",
      "Drawings and detections layered over price",
      "Workspaces that remember your setup",
    ],
    difference: "Every chart setting, drawing and indicator is part of a workspace. Switch symbols or timeframes and come back to exactly what you left.",
    shot: SHOTS.interface,
  },
  drawing: {
    id: "drawing",
    title: "Drawing engine",
    description: "Mark up the market with 79 drawing and annotation tools, from trend lines to harmonic patterns.",
    capabilities: [
      "Trend lines, rays, horizontal and vertical lines",
      "Channels and pitchforks",
      "11 Fibonacci and 5 Gann tools",
      "Rectangles, ellipses, paths and brushes",
      "Text, notes, callouts and price labels",
      "Colours, line styles and thickness per drawing",
      "Lock, hide, group and undo",
    ],
    difference: "Save a style as a template and reuse it, keep your own colour palette, and every tool remembers the look you used last.",
    shot: SHOTS.drawing,
  },
  indicators: {
    id: "indicators",
    title: "Indicator engine",
    description: "65 technical indicators across trend, momentum, volatility, volume, pivots and statistics, each set up the way you want.",
    capabilities: [
      "Moving averages, MACD, RSI, Bollinger Bands, Ichimoku and more",
      "Editable inputs for every indicator",
      "Separate colour, style and plot type for each line",
      "Show, hide, lock and reset each one",
      "Several copies of the same indicator with different settings",
      "Combine compatible indicators in one pane",
    ],
    difference: "No fixed presets. Change any supported input and the look of every line, band and level, then save it with your layout.",
    shot: SHOTS.indicators,
  },
};

/** Practise and review (backtesting engine + trading journal). Same shape as the engines above. */
export const PRACTICE: Record<"backtesting" | "journal", EngineContent> = {
  backtesting: {
    id: "backtesting",
    title: "Backtesting",
    description:
      "Go back to any date and trade the market as it unfolds. Several symbols move together on one clock, and the chart only shows what had happened by then.",
    capabilities: [
      "Sessions with several symbols on one clock",
      "Step, play and pause at 0.25× to 50×",
      "Market, limit and stop orders",
      "Stop-loss, take-profit, partial closes and adding to trades",
      "Size from your risk %, with reward : risk and margin",
      "Spread, commission, slippage and leverage you set",
      "Balance, equity, drawdown and full statistics",
      "Leave and come back exactly where you stopped",
    ],
    difference:
      "No peeking: fills, stop-losses and pending orders are worked out on the server from 1-minute candles up to the session clock, never later. Step back to review, and trading pauses until you return to the latest point.",
    shot: SHOTS.backtesting,
  },
  journal: {
    id: "journal",
    title: "Trading journal",
    description:
      "Every backtest trade lands in your journal by itself. Add trades by hand or import them from MT5, then document them and let the numbers show you your patterns.",
    capabilities: [
      "Dashboard: win rate, profit factor, average R, drawdown",
      "Equity curve, monthly P/L, calendar and R distribution",
      "Performance by symbol, strategy, setup, session and day",
      "Notes, chart screenshots and marked-up zones per trade",
      "Emotions before, during and after each trade",
      "Mistakes and rule breaks, with their cost",
      "Execution ratings that ignore whether it made money",
      "Daily plans, strategies and PDF, Excel or CSV reports",
    ],
    difference:
      "Backtest and real trades sit side by side in one journal, so you can see whether your live results match what your backtests promised, and which habits make the difference.",
    shot: SHOTS.journal,
  },
};

export const PROP = {
  title: "Made for prop-firm traders",
  description:
    "Upload your MetaTrader 5 history report and SaysTicks turns it into a journal with real analytics. No passwords, nothing to install: export the report in MT5 and drop it in.",
  points: [
    "HTML or Excel reports from MT5's History tab",
    "Account, server and starting balance read from the report",
    "Your broker's own profit, commission and swap, kept exactly",
    "R-multiple from each trade's stop-loss",
    "Broker symbol names matched (EURUSD.m, XAUUSDm, US30.cash, …)",
    "Preview before importing; uploading again adds only new trades",
    "Each account on its own, or all of them together",
  ],
  shot: SHOTS.mt5,
};

export interface MarketSource {
  name: string;
  source: string;
  detail: string;
  where: string;
}

/** Markets and where their data comes from. Only sources that are connected today. */
export const MARKETS: MarketSource[] = [
  { name: "Crypto", source: "Binance", detail: "The 200 most-traded USDT pairs, live.", where: "Charts and backtesting" },
  { name: "Synthetic indices", source: "Deriv", detail: "Volatility, Boom, Crash, Step and more, live around the clock, down to 1-second charts.", where: "Charts and backtesting" },
  { name: "Forex and indices", source: "Deriv", detail: "Major forex pairs and stock indices, live.", where: "Charts and backtesting" },
  { name: "Deep history", source: "Dukascopy", detail: "Years of forex, index and metal history for practising further back.", where: "Backtesting (with an account)" },
];

export interface CustomizationGroup {
  id: "drawings" | "indicators" | "chart";
  title: string;
  description: string;
  items: string[];
}

export const CUSTOMIZATION = {
  title: "Your strategy. Your parameters. Your workspace.",
  description:
    "SaysTicks lets you decide how your tools look and behave. Adjust what is supported, style what you see, and build a workspace that reflects the way you read the markets.",
  groups: [
    { id: "drawings", title: "Drawings", description: "Make every line yours.", items: ["Your own colour palette", "Colour picker with opacity", "Line thickness and style", "Fill opacity and borders", "Reusable style templates"] },
    { id: "indicators", title: "Indicators", description: "Change the inputs, not just the colours.", items: ["Editable inputs", "Colours per line and level", "Plot types and thickness", "Visibility and locking"] },
    { id: "chart", title: "Chart", description: "Set the stage.", items: ["Chart type and colours", "Light and dark themes", "Timeframe of your choice", "Workspaces you can switch between"] },
  ] satisfies CustomizationGroup[],
};

export const STEPS = [
  { title: "Open SaysTicks", body: "Open the chart straight away, or create a free account to backtest and journal." },
  { title: "Analyse your way", body: "Pick a market and timeframe, add indicators and drawings. Your workspace saves as you go." },
  { title: "Backtest your strategy", body: "Start a session from any past date and trade it bar by bar with a simulated account." },
  { title: "Journal every trade", body: "Backtest trades arrive by themselves; add or import your real ones and document them." },
  { title: "Learn from the numbers", body: "See your win rate, R, drawdown, mistakes and emotions, and what to change next." },
];

export const SHOWCASE = [
  { id: "chart", label: "Chart", caption: "The main workspace: price, indicators and drawings together.", shot: SHOTS.interface },
  { id: "backtesting", label: "Backtesting", caption: "A session on EURUSD: the replay clock, an open trade with its stop and target, a pending order and the order ticket.", shot: SHOTS.backtesting },
  { id: "journal", label: "Journal", caption: "The journal dashboard: results, equity, monthly P/L, calendar and R distribution.", shot: SHOTS.journal },
  { id: "trade", label: "Trade review", caption: "One trade documented: its numbers, setup and reasoning, fills and notes.", shot: SHOTS.tradeJournal },
  { id: "mt5", label: "MT5 import", caption: "An MT5 report checked before importing: account, starting balance, trades and P/L.", shot: SHOTS.mt5 },
  { id: "drawing", label: "Drawing tools", caption: "The tool picker, with search, favourites and recently used tools.", shot: SHOTS.drawing },
  { id: "indicators", label: "Indicator settings", caption: "Every line, band and fill of an indicator styled on its own.", shot: SHOTS.indicators },
  { id: "customize", label: "Chart settings", caption: "Chart colours and appearance, saved with your workspace.", shot: SHOTS.chartSettings },
];

export const FAQ = [
  { q: "What is SaysTicks?", a: "SaysTicks is a trading workspace in your browser. It combines interactive charts, drawing tools and indicators with backtesting on historical data and a trading journal with analytics." },
  { q: "Who can use SaysTicks?", a: "Anyone who studies charts, from beginners learning to read price to experienced traders who want their own setup. You don't need to install anything; it also installs as an app on phones and desktops." },
  { q: "Does SaysTicks support different trading styles?", a: "Yes. Whether you lean on indicators, drawings or a mix of both, you can set up your own workspace with only the tools you use." },
  { q: "Can I customise the drawing tools?", a: "Yes. Every drawing has its own colour, opacity, line style and thickness. You can keep a personal colour palette, save styles as templates, and each tool remembers the style you used last." },
  { q: "Can I adjust indicator settings?", a: "Yes. Every indicator's inputs (such as length, source and multipliers) can be changed, along with the colour, plot type and style of each line. You can run several copies with different settings." },
  { q: "Which markets does SaysTicks support?", a: "Crypto from Binance (the 200 most-traded USDT pairs), synthetic indices, forex and stock indices from Deriv, all live. For backtesting, signed-in users also get years of forex, index and metal history from Dukascopy." },
  { q: "How does backtesting work?", a: "You create a session with one or more symbols, a start date and a simulated account (balance, leverage, spread, commission, slippage). The chart shows the market only up to the session clock; you step or play it forward and place market, limit or stop orders with stop-loss and take-profit. Fills are worked out on the server from 1-minute candles, never from prices after the clock. Sessions save as you go, so you can stop and continue later." },
  { q: "What does the trading journal do?", a: "It keeps every trade with its numbers and your documentation: notes, chart screenshots with marked zones, emotions, mistakes, ratings and a review. The dashboard shows win rate, profit factor, average R, drawdown, an equity curve, a calendar and breakdowns by symbol, strategy, setup, session and day, and you can export PDF, Excel or CSV reports." },
  { q: "Can I import my MetaTrader 5 trades?", a: "Yes. In MT5, save a report from the History tab (HTML or Excel) and upload it to the journal. You see a preview first; your broker's own profit, commission and swap are kept as they are, and uploading a newer report adds only the new trades. No password or connection to your account is needed." },
  { q: "Is SaysTicks useful for prop-firm traders?", a: "Yes. Import each challenge or funded account's MT5 report, look at it on its own or together with your backtests, and find the habits and mistakes that cost you: the journal shows what they did to your results." },
  { q: "Can I save my chart setups?", a: "Yes. Workspaces save automatically: chart settings, drawings and indicators. With an account they sync, so you can carry on on another device." },
  { q: "Is SaysTicks free to use?", a: "Yes, SaysTicks is free to use." },
  { q: "Does SaysTicks give trading signals or place trades?", a: "No. SaysTicks is an analysis, practice and journaling tool. It does not give financial advice or signals and it does not place trades with a broker: backtesting trades are simulated on historical prices. Indicators and drawings describe what price did; they are not recommendations." },
  { q: "Do I need an account?", a: "Not for charting. Backtesting and the journal need a free account, so your sessions and trades are saved and available on any device." },
];

export const FINAL_CTA = {
  headline: "Practise on history. Learn from every trade.",
  description: "Build your workspace, backtest your strategy, and let your journal show you what works. Free to start.",
  primary: { label: "Get started", href: "/register" },
  secondary: { label: "Open the chart", href: "/chart" },
};
