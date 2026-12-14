/**
 * Homepage copy (Homepage SRS §4–§11), kept as data so sections stay reusable and the words can be
 * edited without touching layout code.
 *
 * ACCURACY RULE (SRS §9.3, §10, §16.10): every statement here must describe what the product does
 * today. Counts come from the engines (79 drawing tools, 65 indicators, 26 candlestick patterns).
 * Price action detection parameters are fixed in version 1, so the copy says what IS adjustable
 * (what is shown, internal/external structure, how many zones) and calls adjustable detection a
 * planned feature. Update this file when the product changes.
 */

export interface Shot {
  src: string;
  alt: string;
  width: number;
  height: number;
}

const shot = (name: string, alt: string): Shot => ({ src: `/marketing/${name}.webp`, alt, width: 1600, height: 1000 });

export const SHOTS = {
  interface: shot("interface", "The Backtrace chart workspace: a Bitcoin candlestick chart with two EMAs, a Fibonacci retracement, detected market structure labels and an RSI pane"),
  phone: { src: "/marketing/interface-phone.webp", alt: "Backtrace on a phone: a Bitcoin chart with indicators and price action labels", width: 780, height: 1688 },
  drawing: shot("drawing-tools", "The drawing tool picker open on the Lines category, next to a chart with a trend line and a Fibonacci retracement"),
  indicators: shot("indicator-settings", "The Bollinger Bands settings dialog on the Style tab, with colours, plot types and line styles for each band"),
  priceAction: shot("price-action", "The price action panel with layer switches and recent events, beside a chart showing breaks of structure and liquidity levels"),
  chartSettings: shot("chart-settings", "The chart settings dialog with appearance options for the chart"),
};

export const HERO = {
  headline: "Technical analysis, built around your trading style.",
  description:
    "Backtrace brings charting, drawing tools, technical indicators and price action analysis into one workspace. Analyse the markets your way, with tools that adapt to your approach.",
  primary: { label: "Start analysing", href: "/register" },
  secondary: { label: "Explore features", href: "#features" },
};

export const INTRO = {
  title: "Your analysis should follow your strategy, not the other way round.",
  body:
    "Every trader reads the market differently. Backtrace gives you a flexible workspace: set up your charts, style your tools, and build an analysis routine that reflects how you trade.",
  points: [
    "One workspace for charts, drawings, indicators and price action",
    "79 drawing and annotation tools with reusable styles",
    "65 indicators with editable inputs and styles",
    "Automatic structure, liquidity and zone detection you can filter",
    "Layouts that save themselves as you work",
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

export const ENGINES: Record<"charting" | "drawing" | "indicators" | "priceAction", EngineContent> = {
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
  priceAction: {
    id: "price-action",
    title: "Price action engine",
    description: "Automatic analysis of market structure and price behaviour, calculated only from closed candles so it never repaints.",
    capabilities: [
      "Swing highs and lows with HH, HL, LH and LL",
      "Breaks of structure and changes of character",
      "Liquidity pools, equal highs and lows, and sweeps",
      "Fair value gaps, order blocks, supply and demand zones",
      "Support, resistance and previous day, week and month levels",
      "Asian, London and New York sessions",
      "26 candlestick patterns",
    ],
    difference: "Choose what to show, internal or external structure, and how many zones to draw. Adjustable detection settings are planned next.",
    shot: SHOTS.priceAction,
  },
};

export interface CustomizationGroup {
  id: "drawings" | "indicators" | "priceAction" | "chart";
  title: string;
  description: string;
  items: string[];
}

export const CUSTOMIZATION = {
  title: "Your strategy. Your parameters. Your workspace.",
  description:
    "Backtrace lets you decide how your tools look and behave. Adjust what is supported, style what you see, and build a workspace that reflects the way you read the markets.",
  groups: [
    { id: "drawings", title: "Drawings", description: "Make every line yours.", items: ["Your own colour palette", "Colour picker with opacity", "Line thickness and style", "Fill opacity and borders", "Reusable style templates"] },
    { id: "indicators", title: "Indicators", description: "Change the inputs, not just the colours.", items: ["Editable inputs", "Colours per line and level", "Plot types and thickness", "Visibility and locking"] },
    { id: "priceAction", title: "Price action", description: "See only what you use.", items: ["Switch each layer on or off", "Internal, external or both", "How many live zones to draw", "Show or hide finished zones"] },
    { id: "chart", title: "Chart", description: "Set the stage.", items: ["Chart type and colours", "Light and dark themes", "Timeframe of your choice", "Workspaces you can switch between"] },
  ] satisfies CustomizationGroup[],
};

export const STEPS = [
  { title: "Open Backtrace", body: "Create an account, or open the chart straight away." },
  { title: "Choose your market", body: "Pick an instrument and a timeframe." },
  { title: "Set up your tools", body: "Add indicators, style your drawing tools and choose your price action layers." },
  { title: "Analyse your way", body: "Combine your tools and build your own read of the market. Your workspace saves as you go." },
];

export const SHOWCASE = [
  { id: "chart", label: "Chart", caption: "The main workspace: price, indicators, drawings and detected structure together.", shot: SHOTS.interface },
  { id: "drawing", label: "Drawing tools", caption: "The tool picker, with search, favourites and recently used tools.", shot: SHOTS.drawing },
  { id: "indicators", label: "Indicator settings", caption: "Every line, band and fill of an indicator styled on its own.", shot: SHOTS.indicators },
  { id: "price-action", label: "Price action", caption: "Layer switches, structure state and the latest events, beside the chart.", shot: SHOTS.priceAction },
  { id: "customize", label: "Chart settings", caption: "Chart colours and appearance, saved with your workspace.", shot: SHOTS.chartSettings },
];

export const FAQ = [
  { q: "What is Backtrace?", a: "Backtrace is a technical analysis workspace in your browser. It combines interactive charts, drawing tools, technical indicators and automatic price action analysis in one place." },
  { q: "Who can use Backtrace?", a: "Anyone who studies charts, from beginners learning to read price to experienced traders who want their own setup. You don't need to install anything; it also installs as an app on phones and desktops." },
  { q: "Does Backtrace support different trading styles?", a: "Yes. Indicator traders, price action traders and those who mix both can each set up their own workspace, with only the tools and layers they use." },
  { q: "Can I customise the drawing tools?", a: "Yes. Every drawing has its own colour, opacity, line style and thickness. You can keep a personal colour palette, save styles as templates, and each tool remembers the style you used last." },
  { q: "Can I adjust indicator settings?", a: "Yes. Every indicator's inputs (such as length, source and multipliers) can be changed, along with the colour, plot type and style of each line. You can run several copies with different settings." },
  { q: "Can I configure price action detection?", a: "You can choose which layers appear (structure, liquidity, gaps, order blocks, zones, levels, sessions, patterns), whether to show internal or external structure, and how many live zones to draw. The detection rules themselves use fixed, documented settings in this version; adjustable detection settings are planned." },
  { q: "Which markets does Backtrace support?", a: "Live crypto data is available today for Bitcoin, Ethereum and Solana against Tether. Forex pairs, gold and major indices are listed and will show data once their data source is connected." },
  { q: "Can I save my chart setups?", a: "Yes. Workspaces save automatically on your device: chart settings, drawings and indicators. Syncing your workspaces to your account across devices is being built." },
  { q: "Is Backtrace free to use?", a: "Yes, Backtrace is free to use." },
  { q: "Does Backtrace give trading signals or place trades?", a: "No. Backtrace is an analysis tool. It does not give financial advice or trading signals and it does not connect to brokers or place trades. Detected patterns describe what price did; they are not recommendations." },
];

export const FINAL_CTA = {
  headline: "Stop adapting to your tools. Make your tools adapt to you.",
  description: "Build your workspace, set up your tools, and approach the markets with a setup designed around your trading style.",
  primary: { label: "Get started", href: "/register" },
  secondary: { label: "Open the chart", href: "/chart" },
};
