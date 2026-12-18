import type { Metadata } from "next";
import JournalApp from "@/components/journal/JournalApp";

export const metadata: Metadata = { title: "Trading journal" };

export default function JournalPage() {
  return <JournalApp />;
}
