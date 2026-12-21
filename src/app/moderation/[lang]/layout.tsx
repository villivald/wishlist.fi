import "@/app/globals.css";
import type { Metadata } from "next";
import localFont from "next/font/local";
import { notFound } from "next/navigation";
import shell from "@/components/shell.module.css";
import ThemeProvider from "@/components/theme/theme-provider";
import { isLocale } from "@/i18n/config";

const body = localFont({
  src: "../../../assets/fonts/Manrope-Variable.woff2",
  variable: "--font-manrope",
  weight: "200 800",
});
const heading = localFont({
  src: "../../../assets/fonts/Fraunces-500-Optical.woff2",
  variable: "--font-fraunces",
  weight: "500",
});
export const metadata: Metadata = {
  title: "Wishlist",
  robots: { index: false, follow: false },
  referrer: "same-origin",
};

// A separate document keeps analytics, advertising and the public navigation out of review.
export default async function ReviewLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ lang: string }>;
}) {
  const { lang } = await params;
  if (!isLocale(lang)) notFound();
  return (
    <html lang={lang} suppressHydrationWarning>
      <body className={[shell.body, body.variable, heading.variable].join(" ")}>
        <ThemeProvider>{children}</ThemeProvider>
      </body>
    </html>
  );
}
