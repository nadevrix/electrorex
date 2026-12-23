import { Suspense, type ReactNode } from "react";
import { RexProvider } from "@/components/assistant/Rex";

/** Around every page of the dashboard, so the assistant stays while the page changes. */
export default function DashboardLayout({ children }: { children: ReactNode }) {
  return (
    <Suspense>
      <RexProvider>{children}</RexProvider>
    </Suspense>
  );
}
