import type { Metadata } from "next";
import { Inter, Urbanist } from "next/font/google";
import { SiteHeader } from "@/components/SiteHeader";
import "./globals.css";

// latin-ext carries the Romanian diacritics (ă, â, î, ș, ț).
const inter = Inter({ variable: "--font-inter", subsets: ["latin", "latin-ext"] });
const urbanist = Urbanist({
  variable: "--font-urbanist",
  subsets: ["latin", "latin-ext"],
  weight: ["500", "600", "700"],
});

export const metadata: Metadata = {
  title: { default: "HireMeCoach", template: "%s · HireMeCoach" },
  description:
    "Transformă tot ce ai făcut într-un profil onest de atuuri și află unde ai șanse reale.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="ro" className={`${inter.variable} ${urbanist.variable} antialiased`}>
      <body className="min-h-dvh">
        <div className="aurora" aria-hidden="true">
          <span />
          <span />
          <span />
        </div>
        <SiteHeader />
        {children}
      </body>
    </html>
  );
}
