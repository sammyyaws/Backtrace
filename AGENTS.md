<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->

## Colours

All interface, brand and chart-canvas colours are tokens in `src/app/globals.css` (see the header comment there).
Use the token classes (`bg-panel`, `text-accent`, `border-line`, `text-on-accent`, ...) or `var(--color-...)`;
never write raw hex/rgb values or Tailwind palette colours (`sky-400`, `slate-300`, `white/10`) in components.
Chart-canvas colours are read from the `--color-chart-*` tokens by `src/config/theme.ts`.
Default colours of drawings, indicators and price action objects are saved per object and stay in their engines.
