# Statistics specification

The statistics screen is the main reason this app exists. This file is the contract for prompt 7 in `PROMPTS.md`. Every statistic is a pure function over matches, grades and people with a hand-computed fixture test.

## Global rules

- **Filters on every view**: season (or all time), discipline (outdoor/indoor/all), scope (national/district/other/international/all), class level (e.g. O14, O16, Heren, Dames, Master), and a "from/to" date range. The filter is in the URL.
- **Every number is clickable** and opens the match list filtered to exactly the matches behind it.
- **Counting rules**: deleted matches are excluded. A match counts for a team if the team is home or away. Averages ignore missing values (a missing grade or unknown card count is never 0) and always show the number of matches they are based on ("8,2 (n=31)").
- **Coverage banner**: some statistics need data that only exists for part of the matches (teams, score and date come from the feedback PDFs; cards come from the Excel or manual entry). Each statistic shows "based on X of Y matches" when X is smaller than Y, so a half-filled database never looks complete.
- Ties in rankings are shown as ties. Tables are sortable; small screens show the top 10 with "show all".
- Always a text table next to a chart (accessibility), Dutch labels.

## Definitions (statistics 1 to 6)

- **A match** is a live match with status `played`; every role counts. Soft-deleted matches and grades count nowhere.
- **Scope** (the filter) is the competition's scope, else the match's own, as in the match list: a match without a competition counts as national, and `national` leaves district and other competitions out. Completeness and the international overview still go by the match's own scope.
- **Class group** (the class-level filter and the age/gender grouping) is read from free text: national matches try the competition name, class label, then category; international ones the category, class label, then competition name. Masters/veterans and ages of 30 and up are `Master`, `O16`/`JO16`/`U16` are `O16`, then `Dames` and `Heren`, else unknown. **Level** is the text after the first ` - ` of the label. The label is the competition name, else the class label; the poule is never read. A level or group set on the competition goes before what is read from the text.
- **Averages**: overall is the mean of each match's overall grade; a source average is the mean of that source's grades. No grade means no average, never 0.
- **Cards** are known only when green, yellow and red are all filled in; otherwise the match is left out of every card number.
- **Scorelines** need both scores. A shoot-out is flagged only where an imported feedback PDF had a bracketed score and the score is unchanged. **Walkovers cannot be detected** from the stored data and are not flagged.
- **Tournament grades** are listed once per tournament and season, only while a played match of that tournament passes the filters; they never enter a match average.
- With a date range, matches without a date are left out.
- **Drill-down**: every number links to `/wedstrijden?selectie=1&...`, which lists the matches chosen by the same predicates the statistic used.

## Definitions (statistics 7 to 21)

The rules above hold here too. Each statistic is on a page under `/statistieken/` (`ontwikkeling` 7 to 11, `feedback` 12, `wedstrijden` 13 to 17, `coaches` 18, `internationaal` 21, `volledigheid` 20) and statistic 19 on `/statistieken/collegas/<id>`. A number with `(n=..)` counts matches: where a match holds several values (both team grades, one item from several sources), their mean is taken per match first.

- **Item scores** are put on the 10 scale (score / top score of the form x 10), so 1 to 3 and 1 to 5 forms can be combined. A grade without a known form version or item detail is left out. A list of scores (from the sheet) is read in form order and only when it has one score per item of that form. Positionering counts for coach forms only; the one item of the 2026/27 partner form is listed as "Algeheel beeld" and is left out of the radar chart and the personal bests.
- **Trend**: matches with a date, in date order; the rolling average covers the last 5 graded matches of that source. The marker is the first 1 to 5 form after a 1 to 3 form of the same source.
- **Calibration**: self minus the other, on matches that have both; items on the 10 scale.
- **Level progression** uses the class group and level of statistic 5.
- **Expected level** (longest run): every item of every grade on the match is 6,0 or higher on the 10 scale (3 of 5, 2 of 3); a grade without items needs 6,0. A match without a grade breaks the run. Milestones are every 50th match with a date.
- **Feedback log**: the notes of the five grade sources, not the match notes. The search ignores case, accents and spacing.
- **Team feedback versus result** is seen from the grading team.
- **Venues** and **coaches** are grouped by name, ignoring case and spacing; a coach grade without an author counts as unknown coach.
- **Weekday** comes from the match date, the **kick-off hour** from the kick-off time in Europe/Amsterdam.
- **Teams meeting again**: teams umpired 3 times or more, and the same two teams (either way round) 2 times or more.
- **Completeness**: a form is present when the match has a live grade from that source, however it was entered. Only national matches are expected to have forms. "Without a colleague" (no partner umpire) is not the same as a missing colleague form.

## Feedback summary (`/feedback`)

Counting and averaging only: no text is interpreted and no advice is generated (ADR 0015). Code: `src/lib/server/stats/summary.ts`.

- **Period**: a season (default the current one) or an own range with both dates, plus optionally veld or zaal. The previous period is the previous season, or the equally long range just before. A match of a season belongs to it with or without a date; an own range leaves matches without a date out and says how many.
- Only played, not deleted matches count. Missing grades are never 0.
- **Item average** (10 scale): per match the mean of the item values of everyone but yourself, then the mean over matches. Your own scores are averaged the same way, apart.
- **Too little data**: a number with fewer than 3 matches behind it is not shown. A change is given only when both periods reach 3.
- **Strongest and weakest**: needs at least 2 items with enough data. Items equal at one decimal are all named; when all are equal none is.
- **Overall grade**: the mean over matches of the overall grade of each.
- **Self minus others**: statistic 9 (calibration) on the matches of the period.
- **Coverage**: matches with a grade, with item scores and with a note.
- **Quotes**: the 5 newest form notes (a tournament note included, linked to every counted match of its tournament; the same text from the same source and author on several matches is one quote, linked to all of them), typed tops and typed tips. Typed feedback follows its own date; with a veld or zaal filter it needs a linked match of that kind.

## Season report (`/report`)

A printable selection for one season, for someone else to read (`/seizoensverslag`, linked from the statistics overview). It adds no definitions: every number comes from the functions behind the statistics and feedback pages, so the rules above hold. A4 through the browser's print or "save as PDF"; nothing is generated on the server and there is no shareable link.

- **Choice**: season (the current one by default), veld or zaal, a date range within the season, the sections, quotes and names. There is no scope or class filter.
- **Previous season**: the whole previous season with the same veld or zaal choice; a date range narrows only the chosen season. A change is shown only with 3 or more matches on both sides.
- **Tournaments** are the recorded ones of the season (`docs/decisions/0016-tournaments.md`), national ones included, plus per competition the international matches not linked to one. Such matches join the tournament linked to their competition, so the count and grade equal the international overview. A tournament day is a recorded day up to today or a match date; a recorded day without a counted match follows the veld or zaal choice of its tournament. Matches without a date are reported as such. Day notes are not in the report.
- **Development points**: unfinished points of every period and finished ones dated in the period, both under the veld or zaal choice (a point without a linked match then drops out).
- **Quotes and names** are off by default and left out on the server. Quotes: form notes, typed tops and tips, and the text of development points that did not come from the owner. Names: note authors, coaches and typed from-names. Colleague, team and match names are never in the report. Free text is printed as written and may itself contain names.

## Requested by the owner

1. **Matches per exact team.** Team = the full team name as in RefAssist (`Klein Zwitserland JO14-1`), not the club. Table: team, number of matches, home/away split, last time umpired, average grade in those matches. Toggle "group by club" rolls teams up to the club (`Klein Zwitserland`).
2. **Scoreline frequency.** How often each result occurred. Two views: *as played* (home-away: `4-6`, `6-4` are different) and *normalised* (higher score first, `6-4`). Plus a heatmap (home goals x away goals). Counting regular results only; shootouts or walkovers flagged if the form shows them.
3. **Cards.** Totals for green, yellow, red and all cards, and per match (average, plus the maximum and the number of matches without any card). Per season and per class level. Only matches where the card count is known count (see data model: unknown is not zero).
4. **Average grades.** Overall, per source (self, partner, coach, home team, away team), per season, per class level, per discipline. International tournament grades are listed separately and counted once per tournament. Optionally per item (see below).
5. **Matches per competition.** Competition = class label without poule (`Jongens O14 - Topklasse`); poule is ignored. Also grouped by age/gender group and by level (parsed from the label).
6. **Matches per colleague.** Partner umpire frequency table, with the average grade of those matches, the average grade the colleague gave, and the last time together.

## Extra statistics (proposed from the forms and the Excel)

Mark any you do not want and prompt 7 leaves them out.

**Grades and development**
7. **Item scores**: average per item (Wedstrijdmanagement, Toepassing spelregels, Persoonlijkheid, Samenwerken, Positionering) per source, as a table and radar chart. Shows strengths and what to work on. Positionering exists only on coach forms.
8. **Grade trend**: grade per match over time with a rolling average, per source, per season. Includes a marker where the form version changed (1-3 to 1-5 scale) so the trend is not misread.
9. **Calibration**: self grade versus coach, colleague and team grades (average gap per item). Positive means you rate yourself above others.
10. **Level progression**: the first match at each class level, matches per level over time, and the average grade by level.
11. **Personal bests**: highest and lowest grade, best and weakest item, longest run of matches with every source at or above 3 (expected level), milestones (50th, 100th match).
12. **Feedback log**: all free-text comments (tips and tops from coaches, teams, colleagues) in one searchable, filterable list, newest first, with the match context. A simple word list of the most frequent terms is optional later.

**Teams, scores and context**
13. **Team feedback versus the result**: do teams grade higher when they win? Average team grade split by won/drawn/lost for the grading team. Useful to see how much results colour the feedback.
14. **Goals and match character**: goals per match, goal difference distribution, share of home wins, draws, away wins, highest-scoring matches, and cards versus goal difference (do lopsided games get more cards?).
15. **Venues**: matches per venue and per hall or pitch (`TU Delft - Sportcentrum [Hal X2]`).
16. **Load and rhythm**: matches per month and per season, busiest day, matches per weekday and kick-off time, number of days with two or more matches, and the gap between matches. Indoor versus outdoor split per season.
17. **Teams meeting again**: teams umpired three or more times, and pairings (the same two teams meeting twice).

**People**
18. **Coaches**: how often each umpire coach observed you, and the average grade and gap with your self grade per coach.
19. **Colleague detail page**: for one colleague, all matches together, grades in both directions, and cards per match.

**Data quality (useful while the import is running)**
20. **Feedback completeness**: per match, which of the five forms are present; response rate per source (e.g. team feedback received for 60 percent of matches). Also a to-do list: matches without cards, without teams, without a partner.

**International**
21. **International overview**: tournaments, matches per country, per competition and per category, tournament grades over time.

**Tournaments and cups** (on `/statistieken/wedstrijden`)
22. **Rounds per tournament**: per season and per cup or championship, which rounds you umpired (for example Silver Cup Dames: Ronde 4; NK Meisjes O14: Poulefase) with the number of matches per round. Uses the match's own round field (see `IMPORT.md`, "Competition and round"); the coverage line says how many of the selected matches have a round. Spellings of a round that differ only in case or spacing count together.

## Not included (and why)

- Fees and travel kilometres: not in the Excel or the forms. The schema keeps room for them if wanted later.
- Anything that ranks or evaluates other people (colleagues, coaches) beyond counts and the grades they gave you: the app is a personal log.
