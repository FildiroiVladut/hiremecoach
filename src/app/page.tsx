import Link from "next/link";
import { LandingDial } from "./LandingDial";

const STEPS = [
  { n: "01", title: "Profilul tău", text: "Quiz scurt sau CV încărcat. Notăm skillurile pe dovezi." },
  { n: "02", title: "Joburi potrivite", text: "BestJobs, eJobs, OLX, LinkedIn. Plan A, plus Plan B." },
  { n: "03", title: "Aplici dintr-un click", text: "CV adaptat, scrisoare, email gata în Gmail." },
  { n: "04", title: "Urmărești tot", text: "Răspunsuri, interviuri și pașii următori." },
];

export default function Home() {
  return (
    <main className="mx-auto flex max-w-[1220px] flex-col gap-14 px-4 py-10 sm:px-7 md:gap-20 md:py-24">
      {/* On phones the Dial comes first (order), copy under it. */}
      <section className="grid items-center gap-10 md:grid-cols-[minmax(0,1fr)_440px] md:gap-16">
        <div className="flex flex-col gap-6 max-md:order-2">
          <p className="eyebrow">Asistentul tău pentru căutarea de job</p>
          <h1 className="t-hero m-0 [text-shadow:0_2px_50px_rgb(0_0_0/0.55)]">
            Spune ce știi să faci. <br className="max-md:hidden" />
            Noi găsim joburile și pregătim aplicarea.
          </h1>
          <p className="m-0 max-w-[520px] text-base leading-relaxed text-muted">
            Alegi domeniile pe roată, încarci CV-ul sau răspunzi la câteva întrebări. HireMeCoach îți
            găsește joburile potrivite, îți adaptează CV-ul și scrisoarea pentru fiecare anunț și ține
            evidența aplicărilor. Tu doar confirmi.
          </p>
          <div className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center gap-3">
              <Link href="/quiz" className="btn-primary min-h-12 px-6">
                Începe cu roata <span aria-hidden="true" className="arrow">→</span>
              </Link>
              <Link href="/quiz?pas=profil" className="btn min-h-12">
                Am un CV · îl încarc
              </Link>
            </div>
            <p className="caption m-0 !text-[10px]">Fără cont · ~10 minute · merge și fără AI</p>
          </div>
        </div>
        <div className="max-md:order-1">
          <LandingDial />
        </div>
      </section>

      <section aria-label="Cum funcționează" className="grid border-t border-line sm:grid-cols-2 lg:grid-cols-4">
        {STEPS.map((s, i) => (
          <article
            key={s.n}
            className={`flex flex-col gap-2 py-6 lg:px-6 lg:first:pl-0 ${i > 0 ? "lg:border-l lg:border-line" : ""} max-lg:border-b max-lg:border-line sm:max-lg:odd:pr-6 sm:max-lg:even:pl-6`}
          >
            <h2 className="m-0 flex items-baseline gap-3 text-xl">
              <span className="font-mono text-[10px] font-normal tracking-[0.18em] text-muted">{s.n}</span>
              {s.title}
            </h2>
            <p className="m-0 text-sm leading-relaxed text-muted">{s.text}</p>
          </article>
        ))}
      </section>
    </main>
  );
}
