import type { Metadata } from "next";
import Workspace from "@/components/workspace/Workspace";

export const metadata: Metadata = { title: "Chart" };

export default function ChartPage() {
  return <Workspace />;
}
