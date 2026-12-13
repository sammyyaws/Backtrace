# Backtrace

An open-source TradingView alternative for charting and backtesting.

## Stack

- [Next.js](https://nextjs.org) (App Router)
- [Redux Toolkit](https://redux-toolkit.js.org) + RTK Query for state and market data
- [TradingView Lightweight Charts](https://github.com/tradingview/lightweight-charts)
- Tailwind CSS v4

## Getting started

```bash
npm install
cp .env.example .env.local   # optional, set a custom market data API
npm run dev
```

Open http://localhost:3000.

## Project structure

```
src/
  app/                  Next.js routes, root layout, global styles
  components/           UI components (Navbar, Chartframe, RightsideBar)
  store/
    store.js            Redux store factory
    StoreProvider.jsx   Client-side <Provider>
    slices/chartSlice.js  symbol, interval, chart type
    api/marketApi.js    RTK Query service (candles/klines)
  styles/               Tailwind class groups (clsx)
```

Market data defaults to the Binance public REST API (`NEXT_PUBLIC_MARKET_API_URL`).
