import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import "@fontsource-variable/archivo/wdth.css";
import "./globals.css";
export const metadata: Metadata = { title: "Smart Roster", description: "Plan, check and publish monthly rosters across brands, processes and pods." };
export const viewport: Viewport = { width: "device-width", initialScale: 1, themeColor: "#103b3f" };
export default function Layout({ children }: { children: ReactNode }) { return <html lang="en"><body>{children}</body></html>; }
