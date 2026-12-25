import type { Metadata } from "next";
import { Bodoni_Moda, IBM_Plex_Mono, Inter } from "next/font/google";
import { SiteFooter } from "@/components/SiteFooter";
import { SiteHeader } from "@/components/SiteHeader";
import "./globals.css";

const inter = Inter({ subsets: ["latin"], variable: "--font-inter", display: "swap" });
const bodoni = Bodoni_Moda({
  subsets: ["latin"],
  style: ["italic"],
  variable: "--font-bodoni",
  display: "swap",
});
const plex = IBM_Plex_Mono({
  subsets: ["latin"],
  weight: ["400", "500"],
  variable: "--font-plex",
  display: "swap",
});

export const metadata: Metadata = {
  title: "TORQ",
  description: "Automotive archive, clothing drop, and the Alpine Pass expedition.",
  icons: {
    icon: [
      { url: "/favicon.ico", sizes: "256x256" },
      { url: "/brand/favicon.jpg", type: "image/jpeg", sizes: "1024x1024" },
    ],
    apple: [{ url: "/brand/favicon.jpg", type: "image/jpeg", sizes: "180x180" }],
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en-GB">
      <body className={`${inter.variable} ${bodoni.variable} ${plex.variable} torq-shell`}>
        <SiteHeader />
        {children}
        <SiteFooter />
      </body>
    </html>
  );
}
