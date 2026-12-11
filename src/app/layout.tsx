import type { Metadata } from "next";
import { Archivo, Geist, Geist_Mono, Inter } from "next/font/google";
import { SiteHeader } from "@/components/SiteHeader";
import "./globals.css";

// latin-ext carries the Romanian diacritics (ă, â, î, ș, ț).
const inter = Inter({ variable: "--font-inter", subsets: ["latin", "latin-ext"] });
// Variable width axis: the headlines use Archivo condensed (font-stretch 62%).
const archivo = Archivo({ variable: "--font-archivo", subsets: ["latin", "latin-ext"], axes: ["wdth"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin", "latin-ext"] });
// The CV paper's "Clasic" font (r4 F3); Geist has latin-ext too.
const geist = Geist({ variable: "--font-geist", subsets: ["latin", "latin-ext"] });

export const metadata: Metadata = {
  title: { default: "HireMeCoach", template: "%s · HireMeCoach" },
  description:
    "Transformă tot ce ai făcut într-un profil onest de atuuri și află unde ai șanse reale.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="ro" suppressHydrationWarning className={`${inter.variable} ${archivo.variable} ${geistMono.variable} ${geist.variable} antialiased`}>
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
