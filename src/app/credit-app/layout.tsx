import type { Metadata } from "next";

// Customer-facing: no "Godzilla" in the tab, and never in search results.
export const metadata: Metadata = { title: "Credit application | C&D Printing", robots: { index: false, follow: false } };

export default function CreditAppLayout({ children }: { children: React.ReactNode }) {
  return children;
}
