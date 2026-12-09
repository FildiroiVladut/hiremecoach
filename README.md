# HireMeCoach

An honest career coach. You describe everything you have done (jobs, freelance work, side projects, courses, volunteering) and HireMeCoach turns it into a skills profile scored on **evidence**, not on how you rate yourself. It then shows where you have a real chance: career directions with a fit score, the roles that attract you and the path to reach them.

**Live demo:** https://hiremecoach1.vercel.app (demo analysis, no AI key)

The interface is in Romanian.

## Features (phase 1)

- **5-step quiz**: about you, experiences, skills, goals, optional CV (PDF or text). Autosaved in the browser, with a one-click example profile.
- **Evidence-based skill levels (1–10)** on a fixed grid. The AI proposes a level, then the code clamps it to what the facts allow (paid years, numbers in your results, last use).
- **Calibration**: skills you over- or under-rate are flagged, as an observation rather than a penalty.
- **Inferred skills**: the ones you used but did not list.
- **Career directions with a fit score**, plus "unexpected" roles from other fields where you already cover 60%+ of the skills.
- **Roles to explore**: high interest but under 50% coverage, each with a learning path.
- **Your interest rating** replaces the estimate and recomputes the score instantly.
- **Profile versions**: every quiz submission is a new version.

## How the scoring works

The model judges and the code decides. Claude reads the answers and returns structured JSON (skills, evidence links, candidate roles). The final numbers are always computed in [`src/lib/scoring`](src/lib/scoring), so they stay consistent between users and testable.

| Level | Evidence required |
| --- | --- |
| 1–2 | Course or theory only |
| 3–4 | Personal projects or occasional use |
| 5–6 | Paid work, under 2 years |
| 7–8 | 2+ years with measurable results |
| 9–10 | Led people on it, taught it |

On top of the grid: +1 for a quantified result, −1 if unused for over 3 years. Only leading or teaching reaches 9–10.

```
Fit = 0.40 · Coverage + 0.20 · Interest + 0.15 · Motivation + 0.15 · Market + 0.10 · Seniority
```

A missing mandatory skill caps coverage at 50. Roles that break your limits (location, work mode, salary, deal-breakers) never show up.

## Stack

Next.js 16 (App Router, Server Actions, Cache Components) · TypeScript · Tailwind CSS 4 · PostgreSQL with Drizzle ORM · Claude API (structured outputs) · Vitest

## Running it locally

```bash
npm install
npm run dev
```

Open http://localhost:3000. Nothing else is needed:

- **Database**: without `DATABASE_URL`, the app runs [PGlite](https://pglite.dev), which is Postgres compiled to WebAssembly and stored in `./.data`. Migrations run on startup.
- **AI**: without an Anthropic API key, the app runs a **demo analysis**. It is rule-based, works offline and goes through the same scoring code. Add `ANTHROPIC_API_KEY` to `.env.local` for the real analysis.

See [`.env.example`](.env.example) for both settings.

```bash
npm test             # scoring and pipeline tests
npm run db:generate  # new migration after a schema change
```

## Roadmap

- [x] **Phase 1**: quiz, evidence-based profile, career directions
- [ ] **Phase 2**: job sources (suggested per country), alerts by email with a tailored CV attached, Google sign-in
- [ ] **Phase 3**: Gmail sending and reply tracking, application pipeline dashboard, learning loop

## License

MIT
