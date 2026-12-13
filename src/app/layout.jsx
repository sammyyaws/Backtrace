import "./globals.css";
import StoreProvider from "@/store/StoreProvider";

export const metadata = {
  title: "Backtrace",
  description: "Charting and backtesting platform",
};

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body className="bg-neutral-100">
        <StoreProvider>{children}</StoreProvider>
      </body>
    </html>
  );
}
