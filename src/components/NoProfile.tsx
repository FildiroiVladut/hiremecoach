import Link from "next/link";

export function NoProfile({ what }: { what: string }) {
  return (
    <section className="neu flex max-w-xl flex-col items-start gap-4 rounded-[22px] p-8">
      <h1 className="m-0 text-3xl">Încă nu ai un profil</h1>
      <p className="m-0 text-body">{what} se calculează față de profilul tău. Răspunde întâi la quiz.</p>
      <Link href="/quiz" className="btn-primary">Începe quizul</Link>
    </section>
  );
}
