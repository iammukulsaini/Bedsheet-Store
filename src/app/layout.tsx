import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { PrivacyAnalytics } from "@/features/analytics/privacy-analytics";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  metadataBase: new URL(
    process.env.NEXT_PUBLIC_SITE_URL?.trim() ||
      process.env.BETTER_AUTH_URL?.trim() ||
      "http://localhost:3000"
  ),
  title: "Maison Loom | Cotton & Linen Bedsheets",
  description:
    "Breathable Indian cotton sateen, organic cotton, linen blend, and hand block-printed bedsheets.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col">
        {children}
        <PrivacyAnalytics />
      </body>
    </html>
  );
}
