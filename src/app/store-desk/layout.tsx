import type { ReactNode } from "react";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: {
    default: "Studio Workspace",
    template: "%s | Maison Loom Studio",
  },
  robots: { index: false, follow: false },
};

export default function StoreDeskRootLayout({ children }: { children: ReactNode }) {
  return <>{children}</>;
}
