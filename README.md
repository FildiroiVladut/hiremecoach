# HireMeCoach

An honest career coach. You describe everything you have done (jobs, freelance work, side projects, courses, volunteering) and HireMeCoach turns it into a skills profile scored on **evidence**, not on how you rate yourself. It then shows where you have a real chance: career directions with a fit score, the roles that attract you and the path to reach them.

**Live demo:** https://hiremecoach.vercel.app (demo analysis, no AI key)

The interface is in Romanian.

## Features (phase 1)

- **5-step quiz**: about you, experiences, skills, goals, optional CV (PDF or text). Autosaved in the browser, with a one-click example profile.
- **Fill the quiz from your CV**: upload a PDF, Word (.docx) or text CV and the experiences, periods, results, skills and languages are filled in for you to check, edit or add to. Claude reads the CV when a key is set; otherwise section headings and date ranges are read without AI. Either way, a result whose numbers aren't in the CV is dropped.
- **Evidence-based skill levels (1–10)** on a fixed grid. The AI proposes a level, then the code clamps it to what the facts allow (paid years, numbers in your results, last use).
- **Calibration**: skills you over- or under-rate are flagged, as an observation rather than a penalty.
- **Inferred skills**: the ones you used but did not list.
- **Career directions with a fit score**, plus "unexpected" roles from other fields where you already cover 60%+ of the skills.
- **Roles to explore**: high interest but under 50% coverage, each with a learning path.
- **Your interest rating** replaces the estimate and recomputes the score instantly.
- **Profile versions**: every quiz submission is a new version.

## Features (phase 2: jobs, CVs, applications)

- **Job sources as suggestions**, picked for your country (Remotive and Arbeitnow through their public APIs; eJobs, BestJobs, OLX, Rabota.md, Delucru.md, Indeed and LinkedIn by pasting a posting). Each one is labelled *auto-apply allowed* or *alert only*, by the site's own terms.
- **Every posting scored with the same formula** as the directions, after the hard filters. Seen jobs (same company and title, 30 days) don't come back.
- **Your thresholds**: alert (default 75), auto-apply (85) and a daily limit (10). Auto-apply never goes below 70 or above 25 a day, and always sits above the alert threshold.
- **Tailored CV and cover letter per job**, built only from your profile: the experiences that prove the job's skills go first, and any sentence with a number or skill that has no source is dropped. You see what changed against your base CV, an estimated ATS score, and a print-ready one-column CV.
- **Applications dashboard**: this week's applications, response rate, interviews, funnel, a board by stage, response rate per direction, and today's to-dos (alerts to approve, replies, follow-ups after 7 days). An application with no reply after 21 days moves to "no reply".
- Each application keeps the exact profile version and CV that were sent.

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

For a job posting the same formula applies, with the skills read from the posting. When fewer than 3 skills are recognised, coverage is capped at 50 too, so a vague posting can't score high. Auto-apply needs every condition at once: enabled for that direction, score above your threshold, a source that allows it, an email apply channel, no extra questions, and room under the daily limit. Exploration roles only look for intern or junior postings and are never auto-applied.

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
- [x] **Phase 2**: job sources suggested per country, job scoring with thresholds, tailored CV and letter, application dashboard with manual stage tracking
- [ ] **Phase 3**: Google sign-in, Gmail sending and reply tracking, alert emails with the CV attached, scheduled searches, Claude-written CVs and letters

## License

MIT
