# Layout of the owner's Excel sheet

Inspected from `Statistieken.xlsx` (the real file stays in `import/private/`, gitignored). Example values below are generic or invented; no names of real people.

## What the sheet is

Not a plain match log. It is a **feedback and performance tracker**: per match, the grades the owner received from different sources, the cards given, and the partner umpire. There are **no dates, venues, home/away team names, or indoor/outdoor markers** in the data rows. Those must come from RefAssist (national) or be entered later.

## Sheets

| Sheet | Rows | Purpose |
| --- | --- | --- |
| `Nationaal` | 91 matches (28 in 2024/2025, 49 in 2025/2026, 14 in 2026/2027) | One row per national match |
| `Internationaal` | 11 matches, all in 2025/2026 | One row per international match, extra columns |
| `Totaal nationaal` | summary | Averages, card counts, partner frequency list (formulas, derived) |
| `Totaal internationaal` | summary | Same, plus frequency tables per country, competition, category (derived) |

The two `Totaal` sheets contain only formulas over the data sheets. They are **not imported**; the app recomputes them (and the import test compares totals against them).

## Row structure (both data sheets)

Row 1 is the header. A **season row** (`2024/2025`, `2025/2026`, `2026/2027`) appears in column A and applies to all following rows until the next season row. Match rows have a number in column A that restarts at 1 each season. (`Internationaal` has two rows numbered 2: two matches under one number. Ask the owner what that means.)

| Col | Header | Meaning (inferred, confirm) | Type / notes |
| --- | --- | --- | --- |
| A | `#` | Sequence number within the season | integer; not unique in `Internationaal` |
| B | `Cijfer` | Overall grade | formula `=AVERAGE(C:G)` on the same row in 89 of 91 national rows; 2 national rows and 10 of 11 international rows are typed constants. The international `7.4` is the **tournament grade**: for international matches the owner only receives one grade per tournament, which is typed on every match row of that tournament |
| C | `Zelf` | Own grade for the match | often a formula `=raw/1.2` (raw points out of 12 converted to a 10-scale), sometimes an average of several raw numbers `=(a+b+c+d)/1.2`, or typed directly |
| D | `Collega` | Partner umpire's grade of the owner | same `/1.2` pattern |
| E | `Scheidsrechterscoach` | Umpire coach's grade | same `/1.2` pattern; present in ~27 of 91 national rows |
| F | `Thuisploeg` | Home team's grade | formula `=raw/0.9` (raw out of 9 converted to a 10-scale); present in ~36 rows |
| G | `Uitploeg` | Away team's grade | same `/0.9` pattern; present in ~43 rows |
| H | `Statistieken` | Only a header, column is empty | ignore |
| I | `Groene kaarten` | Green cards in the match | integer, always filled |
| J | `Gele kaarten` | Yellow cards | integer, always filled |
| K | `Rode kaarten` | Red cards | integer, always filled |
| L | `Collega2` | Name of the partner umpire | text, always filled in national; names are free text (typos possible), used in the partner frequency table |
| M | `Country1` | International only: first country | text; one value has a trailing space (`Canada `) |
| N | `Country2` | International only: second country | text |
| O | `Competition` | International only: tournament | e.g. `Master World Cup`, `Friendly` |
| P | `Category` | International only: category/division | e.g. `Mens O50`, `Womens IMC O45`, `Ladies U18` |

All grades are on a 1 to 10 scale. Empty means "not received/not applicable", never zero: averages ignore empty cells, and the importer must keep that distinction (null, not 0).

## Facts that shape the data model

1. A match has **up to five grades**, from different sources (self, partner, coach, home team, away team), each optional. The overall grade is derived. Model grades as rows keyed by source, not five fixed columns, so new sources can be added.
2. Grades are converted from feedback-form scores (see Answers, point 2). Keep the form data (item scores if typed, otherwise the total, plus form scale and maximum) when a formula reveals it, and always the 10-scale value.
3. Date, venue, teams, competition (national), discipline (outdoor/indoor) are **absent**. The schema makes them nullable; RefAssist import will fill them in (match by season + sequence is not reliable; see `IMPORT.md`).
4. Seasons are rows, not a column: the importer must carry the last seen season row forward.
5. International rows carry two countries (not "home/away" teams), a tournament and a category.
6. Cards are per match totals, not per team.

## Problems in the sheet that the app must not inherit

- `Totaal nationaal!C3` is `=AVERAGE(Nationaal!B3:B21)`: a hard-coded range covering only the first 19 rows. The displayed overall average (7.47) therefore ignores most matches. The app computes over all rows; the import check should compare to a recomputation, not to that cell.
- `Totaal` partner lists include a `(blank)` entry (pivot artefact): ignore.
- Partner names are free text: normalise to `person` records with a review screen (case, spacing, "Quint Bouma" vs "Quint  Bouma").
- Constants typed over formulas (see column B): import the stored value and flag rows where the value is not reproducible from the component grades.

## Answers from the owner

1. **Discipline**: the sheet mixes outdoor and indoor, with no marker. Part of the reason for adding the national competitions is to be able to tell them apart. So discipline and competition are needed per match and are filled in later (RefAssist or manual).
2. **The dividers (/1.2, /0.9, /1.5, /2, /2.5)**: the grades come from feedback forms with several scored points (items) per form. Verified against all formulas in the sheet: **grade = sum of item scores / (items x top score) x 10**, and the divider is `items x top score / 10`.
   - Old forms (seasons up to part of 2025/2026) score each item 1 to 3: self and partner forms have 4 items (max 12, divider 1.2), team forms 3 items (max 9, divider 0.9), coach forms 5 items (max 15, divider 1.5).
   - New forms score each item 1 to 5: self and partner 4 items (max 20, divider 2), team 3 items (max 15, divider 1.5), coach 5 items (max 25, divider 2.5).
   - Sometimes the item scores are typed out (`=(3+4+4+3)/2`), sometimes only the total (`=16/2`), sometimes only the final grade (`8`). 2026/2027 rows mostly have the plain grade.
   Note: since the lowest item score is 1, the lowest possible grade is not 1 but `items / (items x top) x 10` (2.0 on the 1 to 5 forms, 3.3 on the 1 to 3 forms). The app keeps the form data so it can show and compute this faithfully.
3. **International `7.4`**: it is the tournament grade, not a per-match grade. International matches get one grade per tournament, so the app stores it once per tournament and does not count it once per match in averages (the sheet's international average of 7.45 weights every match equally, which hides this).
4. **Statistics**: no wishes yet beyond what the `Totaal` sheets show.

Still unexplained: the two international rows both numbered 2 (probably two matches in one day; harmless).

## Where this is implemented

The import (`src/lib/server/import/excel/`, ADR 0007, `docs/IMPORT.md`) reads exactly this layout by header label. The known problems above are handled and tested there: the `Totaal nationaal` hard-coded range `AVERAGE(Nationaal!B3:B21)` is detected from its formula text and shown as a known exception in the verification report (`excel/verify.ts`, `tests/integration/excel-verify.test.ts`), the `(blank)` partner is ignored, a typed `Cijfer` that the grades do not reproduce is flagged, and the international tournament grade becomes one `tournament_grade`. The dividers are the table in `excel/grades.ts` (`tests/unit/excel-grades.test.ts`).
