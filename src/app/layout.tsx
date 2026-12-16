import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Analyser — AI-Era Hackathon Integrity & Verification Platform",
  description:
    "Verify participating hackathon teams built from scratch during the event window with GitHub commit forensics, Commit #2 identity proof, AI-adjusted spike limits, and anti-commit-splitting detection.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="dark">
      <body className="min-h-screen bg-[#0f172a] text-slate-100 antialiased selection:bg-cyan-500/30 selection:text-cyan-100">
        {children}
      </body>
    </html>
  );
}
