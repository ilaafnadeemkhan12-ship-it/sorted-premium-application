import type { Metadata, Viewport } from "next";
import "./globals.css";
import { AppShell } from "@/components/AppShell";

export const metadata: Metadata = {
  title: { default: "sorted. · Your life, a little easier", template: "%s · sorted." },
  description: "A calm, mobile-first money and life organiser for the UAE. Know what you can spend until payday.",
  applicationName: "sorted.",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#fbf6f0",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en-AE">
      <body>
        <AppShell>{children}</AppShell>
      </body>
    </html>
  );
}
