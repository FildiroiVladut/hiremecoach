# HireMeCoach

An honest career coach, built on rules, with no AI. You upload your CV and answer a short quiz. HireMeCoach turns everything you have done (jobs, freelance work, side projects, courses, volunteering) into a skills profile scored on **evidence**, not on how you rate yourself. Then it finds real job postings where you have a real chance, and helps you apply to them.

Every step is deterministic code: the same CV and answers always give the same profile, the same scores and the same jobs. Nothing is sent to an AI model, and no AI key is needed.

**Live demo:** https://hiremecoach.vercel.app

The interface is in Romanian.

## What it does, step by step

1. **Reads your CV** in the browser, by rules ([how](#how-the-cv-is-read)), and turns each experience into an editable card.
2. **Asks what the CV can't tell**: the quiz covers the domains you want, where and how you want to work, languages, salary, skills and goals.
3. **Builds your skills profile** (Amprenta ta, on `/profil`): every skill gets a level from 1 to 10 set by the evidence (paid years, measured results, leadership, last use). It is shown as a radar, and you can correct each level, add proof or hide a skill.
4. **Shows your directions**: the same level, one step up, the same trade in another context, and a second career from older experience, each with a fit score and what you are missing.
5. **Finds jobs**: postings from Jooble, Adzuna, Remotive, Arbeitnow and pasted ads (eJobs, BestJobs and others), filtered by your limits and ranked with the same formula as the directions.
6. **Helps you apply**: a CV and cover letter tailored to each posting, from your own profile only, and a dashboard that tracks every application.

## Features (phase 1)

- **6-step quiz**: work domains on a dial, about you, CV, experiences, skills, goals. Autosaved in the browser, with a one-click example profile.
- **"About you" as job filters**: nothing typed free. Places are picked from a bundled [GeoNames](https://www.geonames.org) list (cities over 15,000 people, regions, countries, plus "Remote" and "Anywhere in the EU"); search ignores diacritics, so "Bucuresti" finds "București, RO". Also relocation (with or without housing), languages with a CEFR level (filled in from the CV), work mode, job type, a minimum salary in RON, EUR, USD or GBP per month or per hour, and availability. Each one filters postings and alerts: a job in another city, under the salary, part-time when you want full-time, or asking for a language level you don't have never shows up.
- **Settings** (`/setari`): the language of analyses, CVs and letters.
- **CV read in the browser, by rules, with no API key**: upload a PDF, Word (.docx) or text CV and every experience becomes an editable card (position, company, period, what you did, kind). Each field carries a confidence: sure fields are filled in, unsure ones are marked "check", and when the rules can't tell they ask, with the candidate answers as buttons. Gaps of more than 6 months, overlapping jobs and entries with no description become questions above the cards. Corrections are remembered in your browser for the next CV. See [How the CV is read](#how-the-cv-is-read).
- **Evidence-based skill levels (1–10)** on a fixed grid, set by what the facts allow (paid years, numbers in your results, last use).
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

All numbers are computed by rules in [`src/lib/scoring`](src/lib/scoring), so they stay consistent between users and can be tested.

| Level | Evidence required |
| --- | --- |
| 1–2 | Course or theory only |
| 3–4 | Personal projects or occasional use |
| 5–6 | Paid work, under 2 years |
| 7–8 | 2+ years with measurable results |
| 9–10 | Led people on it, taught it |

On top of the grid: +1 for a measured result (team size, covers, guests, ratings, revenue), +1 when the evidence comes from a leadership title (Head Chef, manager…), +1 for a recognition (MICHELIN, Gambero Rosso, JRE, Gault&Millau, 50 Best), −1 if unused for over 3 years, capped at 10. Only leading or teaching reaches 9–10.

A declared skill is proven through a synonym map in English and Romanian: "Kitchen leadership" is shown by *led a 15-person brigade*, "Supplier & stock control" by *managed suppliers, stock*. Soft skills like customer relations need two experiences and never rank first. Roles start from the person's own trade, read from their job titles (recent and senior years weigh more): the same step as the highest title held or one up, never below it, plus side doors built on the profile and studies. Other trades show only when picked on the dial.

```
Fit = 0.40 · Coverage + 0.20 · Interest + 0.15 · Motivation + 0.15 · Market + 0.10 · Seniority
```

A missing mandatory skill caps coverage at 50. Roles that break your limits (location, work mode, salary, deal-breakers) never show up.

For a job posting the same formula applies, with the skills read from the posting. When fewer than 3 skills are recognised, coverage is capped at 50 too, so a vague posting can't score high. Auto-apply needs every condition at once: enabled for that direction, score above your threshold, a source that allows it, an email apply channel, no extra questions, and room under the daily limit. Exploration roles only look for intern or junior postings and are never auto-applied.

## How the CV is read

Everything runs in the browser, in [`src/lib/cv/rules`](src/lib/cv/rules), loaded only when a CV is opened. Nothing is sent to a server to read it.

1. **Layout, not plain text** ([`reader.ts`](src/lib/cv/rules/reader.ts)). pdf.js gives every piece of text with its position, size and font. Lines keep their font size, weight and the space above them. A two-column page is split where a vertical band stays empty down most of the page, and read column by column (main column first). Sections set side by side under one row of headings are split the same way. Classic Europass pages are kept whole, since each value sits next to its label.
2. **Known templates first** ([`templates/`](src/lib/cv/rules/templates)): classic Europass (values read by label, RO or EN) and LinkedIn's PDF export (roles grouped under their company).
3. **Sections** ([`sections.ts`](src/lib/cv/rules/sections.ts)): a line is a heading on points (dictionary match, larger font, bold or capitals, short, space above, minus a date or a full stop). Headings in a style this CV already uses for known headings count too.
4. **Periods** ([`dates.ts`](src/lib/cv/rules/dates.ts)): a grammar for Romanian and English dates (`03/2021`, `mar. 2021`, `martie 2021 – prezent`, `2021-03`…), with impossible periods rejected. Each period anchors one entry.
5. **Header fragments** ([`entries.ts`](src/lib/cv/rules/entries.ts)): the lines around a period split into fragments, each scored as company (legal suffix, known employer, "at"/"la"), position (role words, seniority, degrees) or location (cities, countries, remote). The best assignment wins; how clearly it won is the confidence.
6. **Summary**: the 2–3 sentences that best say what was done (action verbs and numbers up, generic phrases down), and the best result with numbers as written.

Job titles are also matched against [ESCO](https://esco.ec.europa.eu), the EU's free list of occupations in Romanian and English, when its labels are built into the dictionary: download the occupations CSVs from the ESCO site, then `npm run cv:esco -- occupations_ro.csv occupations_en.csv`. Without them the role-word lists are used.

`npm run cv:accuracy` measures it on CVs in `test/fixtures/cv` (per-field accuracy table). Real CVs go in `test/fixtures/cv/private/`, which git ignores.

## Stack

Next.js 16 (App Router, Server Actions, Cache Components) · TypeScript · Tailwind CSS 4 · PostgreSQL with Drizzle ORM · pdf.js · ESCO · GeoNames · Vitest

## Running it locally

```bash
npm install
npm run dev
```

Open http://localhost:3000. Nothing else is needed:

- **Database**: without `DATABASE_URL`, the app runs [PGlite](https://pglite.dev), which is Postgres compiled to WebAssembly and stored in `./.data`. Migrations run on startup.
- **Job sources**: Remotive and Arbeitnow need no key. Jooble and Adzuna use their own free API keys, set in `.env.local`.

See [`.env.example`](.env.example) for the settings.

```bash
npm test             # scoring and pipeline tests
npm run db:generate  # new migration after a schema change
```

## Roadmap

- [x] **Phase 1**: quiz, evidence-based profile, career directions
- [x] **Phase 2**: job sources suggested per country, job scoring with thresholds, tailored CV and letter, application dashboard with manual stage tracking
- [ ] **Better matching** (in progress): measured on a fixed set of 160 real postings for 4 CVs, with the goal that at least 7 of the first 10 jobs are ones the person would apply to. Daily collection from more sources, jobs that break a preference shown at the end with the reason instead of hidden, and tabs per direction.
- [ ] **Phase 3**: Google sign-in, Gmail sending and reply tracking, alert emails with the CV attached, scheduled searches

## License

MIT

## Credits

Place names come from [GeoNames](https://www.geonames.org), under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Rebuild the bundled list with `npm run geo:build -- <folder>` after downloading `cities15000.zip`, `countryInfo.txt` and `admin1CodesASCII.txt` from download.geonames.org.
