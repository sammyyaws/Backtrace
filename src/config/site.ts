/**
 * Public site settings: brand, URLs, navigation and footer links (Homepage SRS §3, §12).
 * Pages and components read these instead of hard-coding them, so changing a link or adding a
 * social account happens here only.
 */

export interface NavLink {
  label: string;
  href: string;
  /** Section id on the homepage this link scrolls to (for active-section highlighting). */
  section?: string;
}

export const SITE = {
  name: "SaysTicks",
  /** The company behind the product, shown in the footer copyright. */
  company: "MRSAYS Technologies",
  /** Short positioning line (Homepage SRS "final product positioning"). */
  tagline: "Your analysis. Your rules. Your SaysTicks.",
  description:
    "SaysTicks brings charting, 79 drawing tools and 65 indicators together with backtesting on historical data and a trading journal with analytics and MT5 import.",
  /** Absolute site URL for metadata, sitemap and social cards. Set NEXT_PUBLIC_SITE_URL in production. */
  url: process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000",
  /**
   * Public contact address. Not set yet: the Contact page says so instead of showing a made-up one.
   * Set it here when there is a support mailbox.
   */
  contactEmail: null as string | null,
  /** Social accounts shown in the footer. Empty = the footer hides the section. */
  social: [] as { label: string; href: string }[],
  /** Where the app and auth pages live. */
  routes: { home: "/", chart: "/chart", login: "/login", register: "/register" },
} as const;

export const NAV_LINKS: NavLink[] = [
  { label: "Home", href: "/", section: "top" },
  { label: "Features", href: "/#features", section: "features" },
  { label: "Backtesting & journal", href: "/#practice", section: "practice" },
  { label: "How it works", href: "/#how-it-works", section: "how-it-works" },
  { label: "About", href: "/about" },
  { label: "Contact", href: "/contact" },
];

export const FOOTER_LINKS: { title: string; links: NavLink[] }[] = [
  {
    title: "Product",
    links: [
      { label: "Features", href: "/#features" },
      { label: "Charting engine", href: "/#charting" },
      { label: "Drawing engine", href: "/#drawing" },
      { label: "Indicator engine", href: "/#indicators" },
    ],
  },
  {
    title: "Company",
    links: [
      { label: "About SaysTicks", href: "/about" },
      { label: "Contact", href: "/contact" },
      { label: "Support", href: "/contact#support" },
    ],
  },
  {
    title: "Legal",
    links: [
      { label: "Terms of service", href: "/legal/terms" },
      { label: "Privacy policy", href: "/legal/privacy" },
      { label: "Risk disclaimer", href: "/legal/risk-disclaimer" },
    ],
  },
];
