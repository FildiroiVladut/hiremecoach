import Link from "next/link";

const STEPS = [
  {
    n: "1",
    title: "Spui ce ai făcut",
    text: "Joburi, freelance, proiecte, cursuri, voluntariat. Cinci pași, în jur de 10 minute.",
  },
  {
    n: "2",
    title: "Primești imaginea sinceră",
    text: "Fiecare skill e notat pe dovezi, nu pe cât îți dai singur. Vezi și unde te supraevaluezi.",
  },
  {
    n: "3",
    title: "Afli unde ai șanse reale",
    text: "Direcții de carieră cu scor de potrivire, plus rolurile care te atrag și drumul până la ele.",
  },
];

export default function Home() {
  return (
    <main className="mx-auto flex max-w-[1120px] flex-col gap-16 px-6 py-16 sm:py-24">
      <section className="flex max-w-[760px] flex-col gap-6">
        <p className="m-0 text-[13px] font-semibold text-[#4338CA]">Coach de carieră, onest</p>
        <h1 className="m-0 text-4xl leading-[1.1] sm:text-6xl">
          Tot ce ai făcut, transformat în locul unde ai șanse reale.
        </h1>
        <p className="m-0 text-lg leading-relaxed text-body">
          HireMeCoach îți citește experiențele, îți notează skillurile pe dovezi și îți arată
          direcțiile în care merită să aplici. Fără laude goale.
        </p>
        <div className="flex flex-wrap items-center gap-4">
          <Link href="/quiz" className="btn-primary min-h-12 px-8 text-base">
            Începe quizul
          </Link>
          <span className="text-sm text-muted">Fără cont. Profilul e legat de acest browser.</span>
        </div>
      </section>

      <section aria-label="Cum funcționează" className="grid gap-6 md:grid-cols-3">
        {STEPS.map((s) => (
          <article key={s.n} className="neu flex flex-col gap-3 rounded-[22px] p-6">
            <span className="neu-in flex size-10 items-center justify-center rounded-full font-display font-bold text-accent-ink">
              {s.n}
            </span>
            <h2 className="m-0 text-lg">{s.title}</h2>
            <p className="m-0 text-sm leading-relaxed text-body">{s.text}</p>
          </article>
        ))}
      </section>
    </main>
  );
}
