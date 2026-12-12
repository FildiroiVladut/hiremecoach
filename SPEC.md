# HireMeCoach · Specificația v1 (logica nouă)

Decisă înainte de cod, pe 12 decembrie 2026. Paginile și designul rămân cele din `main`; se schimbă logica din spate. Branch de lucru: `logica-v2`.

## Decizii

| # | Decizie |
|---|---|
| D1 | **Piața:** România, străinătate (UE), remote. |
| D2 | **Rezultat bun:** din primele 10 joburi, cel puțin 7 sunt „aș aplica”. Se măsoară pe etalon (D11). |
| D3 | Un job care încalcă o preferință a omului (alt oraș, nivel mai jos, salariu mai mic) **nu se ascunde**: apare la finalul tabului, în „Aproape potrivite”, cu motivul. |
| D4 | **Direcții:** același nivel, un pas mai sus, alt context (același job, alt loc: private, hotel, străinătate), a doua carieră (din experiența mai veche). |
| D5 | **Mobilitate:** o presupunere din CV, confirmată de om printr-o întrebare. Semnale: a mai lucrat în alte orașe sau țări; meseria e una în care se pleacă des (HoReCa, construcții, transport, îngrijire, agricultură) sau rar (birou); limbi străine de la B1. |
| D6 | **Paginile rămân cele din `main`** (quiz, profil, joburi, aplicări). Se adaugă doar întrebarea de mobilitate și taburile pe direcții. |
| D7 | **Cardul de job:** verdictul în față, într-o frază umană („La nivelul tău. Ai fost Head Chef 4 ani la Barko și Sunday Morning.”); scorul și detaliile la click. |
| D8 | **Taburi pe direcții**, fiecare deschis cu o întrebare („Vrei să rămâi în HoReCa?”, „Din analiză reiese că ai putea și IT Project Manager. Te interesează?”). A doua carieră apare doar după „da”. „Aproape potrivite” la finalul fiecărui tab. |
| D9 | **Aplicarea:** link la anunțul original + CV și scrisoare adaptate (pagina de tailor) + urmărire automată în Aplicări. Trimiterea pe email vine mai târziu (Gmail, faza 3 din README). |
| D10 | **Surse:** colectare zilnică în fundal; anunțul întreg (pagina originală) pentru primele rezultate; mai multe pagini de la Jooble, în bugetul zilnic. |
| D11 | **Etalonul:** 4 CV-uri (Vladut, avocat, mecanic, HR), ~30–40 de anunțuri reale fiecare, marcate „aș aplica / poate / nu”. |
| D12 | **`main` rămâne neatins.** Ce e în plus se scoate pe `logica-v2`, după o listă aprobată. |

## Fazele

Fiecare fază: plan în 3–5 rânduri → aprobare → cod → cifra înainte și după.

0. **Etalonul.** Anunțurile se strâng o singură dată (`/api/etalon` pe preview), se marchează, iar logica din `main` se măsoară pe ele.
1. **Sursele (D10).** Cifra: câte anunțuri relevante se găsesc pe fiecare CV.
2. **Logica (D3, D4, D5, D7, D8).** Cifra: câte din primele 10 sunt „aș aplica”.
3. **Curățenia (D12).** Lista de scos se aprobă înainte. Candidați: `/joburi` + `/surse` (sistemul vechi), Plan A/B (înlocuit de taburi), benchmark-ul de salarii recalculat la fiecare cerere, „piața ascunsă”.

## Ce nu e în v1

Aplicarea automată pe site-urile altora: cont, formulare diferite, CAPTCHA, iar regulile multor site-uri interzic boții.
