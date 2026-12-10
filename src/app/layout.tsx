import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import localFont from "next/font/local";
import "./globals.css";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });
// Respro Display (Limitype), headline only. Check the licence before production use.
const display = localFont({ src: "./fonts/Respro-Display.woff2", variable: "--font-display", display: "block" });

export const metadata: Metadata = {
  title: "Tronix3D | From powder to flight (concept)",
  description: "Additive manufacturing for defense and UAS: 3D printed drone frames and airframe parts. Private design concept.",
  robots: { index: false, follow: false },
};

export const viewport: Viewport = { themeColor: "#080A0C", colorScheme: "dark" };

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${geistSans.variable} ${geistMono.variable} ${display.variable} antialiased`}>
      <body>{children}</body>
    </html>
  );
}
