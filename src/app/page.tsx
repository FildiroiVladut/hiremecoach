import Link from "next/link";

const STEPS = [
  {
    n: "I.",
    title: "Spui ce ai făcut",
    text: "Joburi, freelance, proiecte, cursuri, voluntariat. Cinci pași, în jur de 10 minute.",
  },
  {
    n: "II.",
    title: "Primești imaginea sinceră",
    text: "Fiecare skill e notat pe dovezi, nu pe cât îți dai singur. Vezi și unde te supraevaluezi.",
  },
  {
    n: "III.",
    title: "Afli unde ai șanse reale",
    text: "Direcții de carieră cu scor de potrivire, plus rolurile care te atrag și drumul până la ele.",
  },
];

export default function Home() {
  return (
    <main className="mx-auto flex max-w-[1200px] flex-col gap-20 px-7 py-20 sm:py-32">
      <section className="flex max-w-[900px] flex-col gap-8">
        <p className="eyebrow">Coach de carieră, onest</p>
        <h1 className="m-0 text-[clamp(52px,9vw,132px)] leading-[0.85] [text-shadow:0_2px_50px_rgb(0_0_0/0.55)]">
          Tot ce ai făcut, transformat în locul unde ai șanse reale.
        </h1>
        <p className="m-0 max-w-[560px] text-lg leading-relaxed text-muted">
          HireMeCoach îți citește experiențele, îți notează skillurile pe dovezi și îți arată
          direcțiile în care merită să aplici. Fără laude goale.
        </p>
        <div className="flex flex-wrap items-center gap-4">
          <Link href="/quiz" className="btn-primary min-h-12 px-8">
            Începe quizul <span aria-hidden="true" className="arrow">→</span>
          </Link>
          <span className="text-sm text-muted">Fără cont. Profilul e legat de acest browser.</span>
        </div>
      </section>

      <section aria-label="Cum funcționează" className="grid gap-6 md:grid-cols-3">
        {STEPS.map((s) => (
          <article key={s.n} className="neu flex min-h-[240px] flex-col gap-3 rounded-none p-6">
            <span className="caption">{s.n}</span>
            <h2 className="m-0 mt-auto text-[34px]">{s.title}</h2>
            <p className="m-0 text-sm leading-relaxed text-body">{s.text}</p>
          </article>
        ))}
      </section>
    </main>
  );
}
