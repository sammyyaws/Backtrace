import { Suspense, type ReactNode } from "react";
import StoreProvider from "@/store/StoreProvider";
import WorkspaceSkeleton from "@/components/workspace/WorkspaceSkeleton";

/**
 * Layout for the interactive app routes (chart workspace, and later settings/auth).
 * The Redux store is created per visit, so it sits inside Suspense; the static
 * skeleton is prerendered and the store-backed UI streams in.
 */
export default function AppLayout({ children }: { children: ReactNode }) {
  return (
    <Suspense fallback={<WorkspaceSkeleton />}>
      <StoreProvider>{children}</StoreProvider>
    </Suspense>
  );
}
