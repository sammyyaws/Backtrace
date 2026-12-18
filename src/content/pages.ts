/**
 * Copy for the public text pages (about, contact, legal). Rendered by components/marketing/ContentPage.
 *
 * NOTE for the owner: the legal texts are plain-language starting points written from what the app
 * does today. Have them reviewed before launch, and update `LEGAL_UPDATED` when they change.
 */
import type { ContentBlock } from "@/components/marketing/ContentPage";

export const LEGAL_UPDATED = "18 December 2026";

export const ABOUT = {
  title: "About SaysTicks",
  lead: "SaysTicks is a free workspace for charting, backtesting and journaling, for traders who want their tools to follow their strategy.",
  blocks: [
    {
      heading: "Why it exists",
      paragraphs: [
        "Most charting platforms decide which drawings, indicators and settings you get, and lock the rest behind a subscription. SaysTicks takes the opposite view: the analysis is yours, so the tools should bend to it.",
        "Every drawing and indicator can be styled and saved, and the whole workspace comes back exactly as you left it.",
        "Analysis is only half of it. SaysTicks lets you practise a strategy on past markets and keeps a journal of every trade, so you can see what actually works for you.",
      ],
    },
    {
      heading: "What it does today",
      list: [
        "Live candlestick, OHLC, line and Heikin Ashi charts, from 1-second to monthly timeframes",
        "79 drawing tools across 8 categories, with templates and favourites",
        "65 indicators with editable inputs and styles",
        "Backtesting sessions with several symbols, a simulated account, market, limit and stop orders, and full statistics",
        "A trading journal with analytics, notes, screenshots, emotions, mistakes, reviews, strategies and daily plans",
        "MetaTrader 5 history report import, and PDF, Excel and CSV reports",
        "Live data for crypto (Binance) and for synthetic indices, forex and indices (Deriv), and deep history (Dukascopy) for backtesting",
        "Workspaces that sync to your account, and installable as an app on phones and desktops",
      ],
    },
    {
      heading: "What it is not",
      paragraphs: [
        "SaysTicks is an analysis, practice and journaling tool. It does not give trading signals or financial advice, and it does not place trades with a broker: backtest trades are simulated on historical prices.",
      ],
    },
    {
      heading: "Credits",
      paragraphs: ["Charts are drawn with TradingView Lightweight Charts™, Copyright (c) 2025 TradingView, Inc. (tradingview.com)."],
    },
  ] satisfies ContentBlock[],
};

export const TERMS: ContentBlock[] = [
  { heading: "Using SaysTicks", paragraphs: ["By using SaysTicks you agree to these terms. If you do not agree, do not use the service."] },
  {
    heading: "The service",
    paragraphs: [
      "SaysTicks provides charting, technical analysis, backtesting and trade journaling tools. Features may change, and the service may be unavailable at times. Market data comes from third-party providers and may be delayed, incomplete or incorrect.",
    ],
  },
  {
    heading: "Your account",
    paragraphs: ["Keep your login details private. You are responsible for activity on your account. Tell us if you think someone else has access to it."],
  },
  {
    heading: "Acceptable use",
    list: [
      "Do not try to break, overload or reverse engineer the service",
      "Do not scrape or resell market data shown in SaysTicks",
      "Do not use SaysTicks for anything unlawful",
    ],
  },
  {
    heading: "No advice",
    paragraphs: ["Nothing in SaysTicks is financial, investment or trading advice. See the risk disclaimer."],
  },
  {
    heading: "Liability",
    paragraphs: ["SaysTicks is provided as is, without warranties. To the extent the law allows, we are not liable for losses arising from your use of the service, including trading losses."],
  },
  { heading: "Changes", paragraphs: ["We may update these terms. The date at the top shows the latest version."] },
];

export const PRIVACY: ContentBlock[] = [
  {
    heading: "What we collect",
    list: [
      "Account details you give us: your name, email address and a hashed password",
      "Workspace data you choose to save to your account, such as drawings, indicator settings and layouts",
      "Backtesting sessions and their simulated orders and trades",
      "Your journal: trades, notes, emotions, mistakes, reviews, strategies and daily journals",
      "Chart screenshots you save or upload. They are stored privately and shown only to you",
      "Trades read from MetaTrader 5 reports you upload. The report file itself is read and not kept; the account number, server and broker from its header are saved with the account",
      "Basic technical logs needed to run and secure the service",
    ],
  },
  {
    heading: "Data stored on your device",
    paragraphs: ["Without an account, your workspace is saved only in your browser on this device. Clearing your browser data removes it."],
  },
  {
    heading: "How we use it",
    paragraphs: ["To run your account, save and restore your workspace, keep the service secure, and fix problems. We do not sell your personal data."],
  },
  {
    heading: "Third parties",
    paragraphs: ["Market data is requested from third-party providers. They see standard request details such as your IP address."],
  },
  {
    heading: "Your choices",
    paragraphs: ["You can ask us to export or delete your account data at any time."],
  },
];

export const RISK: ContentBlock[] = [
  {
    paragraphs: [
      "Trading financial instruments, including cryptocurrencies, forex, indices and commodities, carries a high level of risk and may not be suitable for everyone. You can lose more than you invest.",
    ],
  },
  {
    heading: "Analysis, not advice",
    paragraphs: [
      "SaysTicks provides tools for your own analysis. Drawings and indicators are calculations on past prices. They do not predict the future and are not recommendations to buy or sell.",
    ],
  },
  {
    heading: "Backtests are simulations",
    paragraphs: [
      "Backtest results come from simulated fills on historical prices, with the spread, commission and slippage you set. Real trading has other costs, gaps and conditions, and past results do not guarantee future ones.",
    ],
  },
  {
    heading: "Data accuracy",
    paragraphs: ["Market data may be delayed, incomplete or wrong. Always check prices with your broker before making a decision."],
  },
  {
    heading: "Your responsibility",
    paragraphs: ["You are solely responsible for your trading decisions. Consider getting advice from an independent, qualified financial adviser."],
  },
];
