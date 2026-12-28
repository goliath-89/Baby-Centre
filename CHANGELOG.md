# Changelog

All notable changes to Baby Centre. Format follows Keep a Changelog; versions follow SemVer.

## [Unreleased]

### Added
- Android app only: notifications. Running timers stay in the list (a live update on Android 16), partner alerts when a timer starts or stops, and a feed reminder from the forecast or a fixed gap. Each has a switch under Settings → Notifications, per phone. The hosted app is unchanged.
- Partner alerts use one extra small record in the shared Firebase log, `rooms/<room>/live`; the existing database rules cover it.

## [1.23.0] - 2026-12-29

### Added
- Public holidays in the Calendar, from `config/holidays.json` (on/off, country, regions, dates). `stamp-build.js` checks the file and embeds the active country in the page. See `config/README.md`.

## [1.22.4] - 2026-12-28

### Changed
- Calendar: the week line, the day bubble and the age under the day heading include whole months; a week in which a month is completed shows both, e.g. "(4–5 months)". Nothing is shown before the first month.

## [1.22.3] - 2026-12-27

### Changed
- `predictFeed` takes the median gap of the last 30 days without the gaps of logged nights (was the last 10 gaps in 4 days, day and night mixed).
- New `nextFeed`: from the evening's last feed on, the Last feed tile, Insights › Plan ahead and the Android feed reminder follow the night forecast.
- Parsed timestamps are remembered, which makes the forecast several times faster.

### Removed
- Forecast notes "Over 6 hours between feeds" and "most babies still feed 1–3 times a night".

## [1.22.2] - 2026-12-27

### Fixed
- An evening sleep of 2 h or more that starts over 2 h before the usual bedtime no longer counts as the start of the night, in tonight's forecast or in the nights it learns from, when a later long sleep follows.
- Night feeds already logged tonight are taken off the forecast by count.
- "Night feeds planned" says "Likely" rather than "Usually" once tonight's last feed is known, as the times are then tonight's.

## [1.22.1] - 2026-12-26

### Changed
- Toast background and border use an accent tint (`--toast`, `--toast-line`) for each theme, so it no longer blends into cards and the page.

## [1.22.0] - 2026-12-26

### Changed
- Toast redesigned: raised card, round status badge (`ok`, `warn`, `info`), close button and a countdown bar along the bottom edge. The bar's animation is the timer (`SNACK_MS` = 4000 for every toast; was 3 s, or 6 s with Undo).
- The countdown pauses on mouse hover, keyboard focus and touch. Swiping sideways dismisses by distance (a third of the width) or speed (0.45 px/ms); otherwise it springs back. Slides are skipped when the phone asks for reduced motion.
- Messages about things that could not be done no longer look like confirmations.

## [1.21.5] - 2026-12-26

### Fixed
- Forecast planner: the first night feed's + was disabled with no explanation when the forecast put the feed near the morning feed. The latest time is now 1 hour before the morning feed (was 2), and a line explains either limit.

## [1.21.4] - 2026-12-25

### Changed
- Forecast: night feeds are anchored to the evening's actual last milk feed (`fromLastFeed`; pattern gains `lf`), start to start, with later feeds keeping their place before the morning feed. Recommended feeds are spaced from the last feed, not bedtime. The planner shows the gap and the feed it counts from; the 6-hour note uses that gap.
- First-feed shifts saved before this version are ignored (`FS_SINCE`). No change to stored data or sync.

### Added
- `mobile/`: iOS and Android shells around the web app (Capacitor), with native file saving, share sheet and Android back button. GitHub Actions builds both and opens them on virtual phones. Preview builds only; the hosted app is unchanged.

## [1.21.3] - 2026-12-24

### Changed
- Header: name and age removed from the right of the header on every page except Home (titles were being truncated). The sync dot stays.

## [1.21.2] - 2026-12-23

### Changed
- Home header: the age (`#top-age`, 12px) sits beside the name inside `.who .nm` (wraps under it when there is no room); other pages keep "Name · age" at the right, now 13px.

## [1.21.1] - 2026-12-23

### Changed
- Header age: `C.ageShortLabel` gives weeks and days with whole months in brackets ("13 weeks 2 days (3 months)"), no "old"; from 2 years it falls back to the usual age words. Other places keep `ageLabel`.

## [1.21.0] - 2026-12-20

### Added
- Milestone photos: up to 2 per milestone (`MS_PICS`), each its own `vcard` record with `of` = the milestone id and id `vcard_ms_…` (its own document in the hosted store; older versions keep it as a card photo). The milestone form stages photos (`#mpic-file`, multiple) and saves them with the milestone in one change; confirmed edits list "Photos: n added, m removed"; deleting a milestone deletes its photos.
- Milestones page: square photo carousel `#ms-photos` / `#pcar` (scroll-snap, arrow buttons); full-screen viewer `#pview` (scroll-snap pages, ‹ › buttons, arrow keys, Escape, "Open milestone"). Journal rows show the first photo.
- `cards()` and search leave milestone photos out of Vaccinations.
- Tests: an e2e step, an Excel round-trip unit test, a hosted two-phone step and a mixed-version step.

 - 2026-12-18

### Changed
- Calendar dots: tasks `--feed-c` (orange, was teal), milestones `--mile` (green, was pink); appointments stay blue, vaccines due red. Removed the Family legend item and the family-date dot.

## [1.20.3] - 2026-12-18

### Changed
- Calendar grid Monday first, Sunday last. `C.lifeWeek` counts Monday weeks from the week of birth; `C.calWeek` is ISO 8601; new `C.monOf`.
- Removed the "Given" legend item and the green given-dose dot (`k-vaxok`); given doses stay in the day's list.

## [1.20.2] - 2026-12-18

### Fixed
- CSS clashes from 1.20.0: the Calendar's `.cdots` (renamed `.caldots`) shrank the task colour picker (`.cdots`) to 6 px; the Calendar's `.dot.vax` (renamed `.dot.vaxdue`) turned the Vaccinations page's dots red. A new e2e step checks both.

## [1.20.1] - 2026-12-18

### Fixed
- Calendar week column (his age): `C.lifeWeek` counts Sunday weeks from the week of birth (week 0); it was completed weeks of age on each row's Sunday, so the week after birth also read 0.

## [1.20.0] - 2026-12-17

### Added
- Calendar (More → Calendar, sub `appts`, replaces the Appointments page): Month / Agenda / Look ahead; age card; Sunday-first grid with a week column (`settings.calWk`: `age` default, or `cal`), circled today, pink ring on age milestones, dots per kind; hover / focus / press tips (`#cal-tip`, `#cal-read`); day sections `#cal-fam`, `#cal-vax`, `#cal-tasks`, `#cal-ms`, `#cal-mark`, `#cal-log`, `#cal-dev`.
- Family dates: `appt` events with `kind: 'fam'`, `cat`, optional `until` and `allDay`; excluded from `appts()` (Home reminder, next appointment, Questions). Form, confirmed edits, delete with Undo, search, Excel import keeps the fields.
- Monthly photos: `moment` events with `photo` and `mp` (month), id `vcard_mp…` so the hosted store keeps each in its own document; Home banner `#mphoto-banner` on the day and 3 days after; journal thumbnails; Excel import keeps the photo.
- Core: `ageOn`, `ageWords`, `calWeek` (Sunday weeks), `ageMarks`, `DEV_WK` (typical starting week per tracker item), `devAround`, `icsDoc`. Calendar files for appointments, family dates and the vaccine schedule.
- Tests: Calendar unit tests and an Excel round trip; two e2e Calendar steps; local and hosted two-phone steps; a mixed-version step with v1.17.1.

### Changed
- The calendar starts on Sunday (was Monday). More shows "Calendar".

 - 2026-12-16

### Fixed
- `burpDue`: while paused, a burp started since the pause (`af.paused`) counts; a feed finished while paused keeps `burpFrom` (the pause time), so a burp taken in that pause counts after Done. Before, only burps after the feed's end counted. New e2e step reproduces the bug (fails without the fix).

## [1.19.3] - 2026-12-16

### Fixed
- `forecast`: the last night block ends at the wake-up when the morning feed comes after it (was `morn - 5`, past the wake-up). Planned night feeds are kept before the morning feed and the wake-up.

### Added
- Sleep in: `plan.wk` (0–180 min in 30-minute steps, for the morning of `plan.day`) shifts the wake-up and morning feed; − / + on the wake row (`#fc-wk`). Synced and kept in backups; 1.19.0–1.19.2 ignore the field.

## [1.19.2] - 2026-12-16

### Changed
- Running burp card `#burp-run`: the timer `.t` moves into a top row `.brt` with the title, top right (24 px unchanged); "Since…" and the buttons follow below.

## [1.19.1] - 2026-12-16

### Changed
- Running breast-feed and bottle cards: the timer `.t` moves into a title row `.lrow` with `#feed-title` / `#bottle-title` (font size unchanged); "Since…" follows below. About 25 px shorter. Titles wrap rather than truncate on 320 px phones.

## [1.19.0] - 2026-12-16

### Added
- Core: `nightLog`, `nightPattern` (bedtime, wake-up, night feeds and their times, morning feed from the last 30 nights), `nightFeeds`/`fsRange`/`clampFS` (planned feeds; first feed shifted in 30-minute steps within 2-hour limits), `forecast` (day and night events, ± ranges, activity windows with the 11 AM–4 PM heat rule, rough under 7 logged days), `sleepRhythm`, `trackRecord`, `okPlan`.
- Home: forecast card `#fc` (option C "Up next") after Last 24 hours: Day ahead / Night ahead with an automatic view marked "now" and a switch; two rows collapsed, all rows plus the night-feed planner (`#fc-nf`, `#fc-fs`) expanded.
- Day ahead page (`#ahead`): forecast bar with tooltips, hour-by-hour plan, activity windows (heat rule per phone, `settings.fcHeat`), 30-day rhythm, 7-day track record.
- Sync: a `plan` record `{ nf, fs, day, u }` shared by both phones (newest wins, kept in backups). Older versions ignore the key and never overwrite it (hosted transport writes fields).
- Tests: 6 forecast unit tests, a plan sync/backup test, an e2e forecast step, two-phone and hosted plan steps, and a mixed-version step proving v1.17.1 leaves the plan intact.

## [1.18.10] - 2026-12-13

### Changed
- Home: the running sleep card is merged into the Sleep tile (`#sleep-run`: lit, live dot, timer, "Asleep since", Woke up). The tile remains a link to all sleeps; the separate `.live.sleep` card is removed.

## [1.18.9] - 2026-12-13

### Changed
- Running feed, bottle and sleep cards: icon, title, then the live dot in `.lt` (as the burp card), instead of the dot at the far left.
- `tests/e2e-mixed.js` finds the older release by its tag or, when tags are not in the checkout, by its release commit message.

## [1.18.8] - 2026-12-12

### Fixed
- `mergeAll`: on a matching profile stamp, fill in `sex` (and a valid `photo`) that the local copy lacks. Phones that merged the profile with a version older than the field kept it without, and equal stamps never merged again, so the partner saw "needs boy or girl" and no "What this means". Covered by a unit test and a two-phone test that fails without the fix.

## [1.18.7] - 2026-12-03

### Added
- Shared record `app` ({ver, u}; `state.appv`): each phone writes its `VERSION` when it is newer than the one on the log; merging never lets an older version replace a newer one (`Core.verCmp`). A phone behind it shows `#update-banner` (Home, More) with `app-reload` (service worker update, then reload); More shows `#app-ver`. Older versions ignore the record.

## [1.18.6] - 2026-12-02

### Changed
- Growth page restyled to the indigo mockup: `.pseg` tabs, `#g-card` with status chip, finding (`#g-pct`), chart with tooltip readout and foot, First/Now/Change, "What this means" (`#g-meaning`) as the green card on every tab. Percentile wording: under 25th smaller side, over 75th bigger side.
- Home: the "Next breast side" line removed from the Last feed tile (the dock tags the next side).
- Segment labels wrap on narrow phones.

## [1.18.5] - 2026-12-02

### Changed
- `bars()` (stacked charts) redrawn in the indigo style: 320-wide, rounded bars clipped as one shape with a hairline between parts, medium tones (`CTONE`), no y-axis grid, "avg" line and label, shaded aim band, values row, tooltips.
- Sleep pattern, Last 24 hours ribbon and Day timeline use the medium tones (`--sleep-c`, `--feed-c`, `--diaper-c`, `--tummy-c`); growth chart bands and median in `--mile`, the baby's line in `--feed-c`.

## [1.18.4] - 2026-12-02

### Added
- Shared log setting record `cfg` ({units, u}; `state.shared`), synced and merged newest-wins like the profile, kept by backups. `unitsNow()` uses it before the phone's own `settings.units`. The owner's phone publishes its units once when sharing is up; partners see the units read-only. Older versions ignore `cfg` (the hosted transport updates fields, so it is never overwritten).
- Feed edit sheet: "Burp after this feed" (`burpFor`) with `burp-now` and `burp-add:<feedId>` (past burp from the feed's end).

### Changed
- Growth: the boy/girl question is shown only to the owner; partners see a short note instead.
- More: equal gaps between rows; subtitles clamp to two lines.

## [1.18.3] - 2026-12-02

### Added
- Chart tooltips (`#ctip`): every chart marks its bars, nights or points with `.tipz[data-tip]` (`ibars`, `ibed`, `bars`, `sleepGrid`, `growthChart`); one shared handler shows the nearest value on mouse hover, or on touch after a 280 ms hold or a sideways slide, and swallows the click that ends a slide. `tipWhen` labels a day, a night or a week. Charts with 7 or fewer bars print values in a row under the ticks; busier ones get a `.tipread` line.

### Fixed
- Tiles and card headers wrap instead of overflowing on narrow phones and wider fonts (iOS): status grid `minmax(0,1fr)`, wrapping `.stat .k` with the chevron pinned top right, inline side pill, shrinkable `.ch` headings. A new e2e step checks 320 px for overflow.

## [1.18.2] - 2026-12-02

### Changed
- Cry check: 168 px record button with two rings and the prompt below it; `likelyNow` card ("Likely right now") from `Core.cryContext` (time since the last feed against the usual gap, time awake against the wake window, under 30 min since a feed, 150+ min since a nappy); Recent checks shows 5 with an "All" toggle (`cry-all`).
- Milestones: progress ring, one list grouped by area without headings (area and "not yet" in the row), pink ticks for reached milestones; the journal moved to its own More page (`journal-open`, `ui.sub = 'journal'`), linked from Milestones and More.
- More: search bar (`search-open`), flat list with 52 px tinted icons and spacing between groups, Growth and Appointments listed directly (their back button returns to More; `sub:dev` still works), badges for tasks due and vaccinations overdue.

## [1.18.1] - 2026-12-02

### Changed
- Insights rebuilt to the indigo mockup: `ibars` (previous period in grey with its own average, current period with an "avg" label, dotted guide or shaded aim band, per-bar bands, today striped, optional tap-a-day), `ibed` (bedtime dots with median and spread) and `icmp` (this period against the one before). Cards: tummy time, night sleep, night feeds, wet nappies, bedtime, growth, crying, patterns and bests; the summary shows how many are better.
- Detail pages (`idet:tummy|sleep|feeds|wet|bed`): 12-week chart (earlier weeks grey, last 4 coloured) with a one-line trend, "What's normal" with source and days logged, Related rows with changes, "This week, day by day" with tap-a-day, plus the sweet spot and sleep pattern (sleep) and the breast and bottle charts (feeds). No range switch on these pages.
- New colour tokens `--gr`, `--feed-c`, `--sleep-c`, `--diaper-c`, `--tummy-c`; icons `trend`, `growth`, `bed`.

### Removed
- The separate "Feeds a day" card (now under Night feeds → Related).

## [1.18.0] - 2026-12-02

### Added
- `Core.tummyAim(ageDays)` and `Core.TUMMY`: tummy-time aim by age (newborn 5–10, 1 month 10–15, 2 months 15–30, 3 months 30–60, 4 months 60–80, 5 months+ 60+ min a day). `periodStats` returns `tummy` (ms a day over full logged days).
- Burp offer card (`#burp-offer`) after any milk feed ends or while a feed is paused: Start burp, Fell asleep (`burp-asleep`, starts sleep), Skip (`burp-skip`, per feed, this phone only).
- Insights cards (`insightCards`): tummy time, night sleep, night feeds, feeds a day, wet nappies (mixed included), bedtime, growth, crying, patterns and bests. Each has a chip and a mini chart; "worth a look" cards are ordered first.
- Insights detail pages (`ui.idet`, action `idet:<k>`, back button in the header) with a "What's normal" card. Aim-by-age table on the tummy page.
- `bars()` options: `avg` (average line plus a dashed line at the band's lower edge), `h` (height), `nohit` (no tap-a-bar).
- `tests/e2e-mixed.js`: one phone on this version and one on an earlier tag share a hosted log; every entry, edit and delete must cross both ways.
- `releases/`: the exact published page of each release, for rollback.

### Changed
- Home: four tiles in a 2 × 2 grid (Last feed, Sleep, Nappy, Tummy time). A tile with a running timer gets its colour and outline (`.stat.on`). The Tummy time card became a tile; the burp tile and "Today so far" card were removed.
- Dock: Left and Right show arrow icons.
- Insights: the summary stays on the main page only. The section chips (`ins-go`) were replaced by the cards, and the Day timeline is minimised (`ui.dayOpen`) unless opened from Home, a chart bar or its own row. Tummy-time guidance follows `tummyAim`. The summary mentions tummy time under the aim.
- More: tinted icons per item.

### Unchanged
- Storage and sync format (schema 2), entry types and fields, so a phone on 1.17.x and one on 1.18.0 share a log without problems.

## [1.17.1] - 2026-11-27

### Changed
- Task ticks store the viewer's account id (`uid`, from the hosted page's `user` capability) instead of asking for a name; names resolve at render through `user.profiles()` (first name; "You" for the viewer). The page now declares `user` with the `profile` scope. The per-phone name is optional and only offered where there is no account.
- Home Tasks card: one compact row per due task (time, lateness, missed count) with ✓ and ⋯ (Later or Skip sheet with the note and missed details); a single "Next up" line when nothing is due.

## [1.17.0] - 2026-11-27

### Added
- `Core.napPairs`, `Core.sweetSpot` (30-min wake-window range with the longest median nap over 14 days; needs 8+ naps, 6+ and 15% in range, +15 min and +20% over typical, near the age guide). `predictSleep` uses it (`basis: 'yours'`, `sweet`).
- `Core.patterns` (30 days): naps after tummy time, longest night stretch after more or less day sleep, first stretch after earlier or later bedtimes; each needs 6+ per group and a medium-to-large effect (0.6 SD) as well as a minimum difference.
- `Core.bests`: longest sleep, longest daytime nap, most tummy time in a day, tummy streak (15+ min a day).
- Insights: sweet-spot card, Patterns and bests section, crying by time of day, tap-a-bar opens the day timeline. Home sleep tile names the sweet spot.

### Changed
- Bedtime is the first sleep of 2+ hours from 6 PM (was 90 min), so a long evening nap is not counted.
- Wet-nappy note below 5.5 a day on average.
- Sample naps last longer after 75–100 min awake, and daytime wake windows vary more.

## [1.16.0] - 2026-11-27

### Added
- `Core.periodStats(events, days, now)`: night (7 PM–7 AM) and day sleep, naps, longest night stretch, bedtime (first sleep of 2+ hours starting 6 PM–1 AM; median and median deviation, from 3 nights), wake windows (median), feeds and night feeds (11 PM–6 AM), cluster-feeding days (3 feeds within 3 hours) and usual start, breast length and left/right share, bottle per day, wet/dirty per day, longest gap between dirty nappies. Only days with 3+ care entries count; only finished days and nights are averaged. `Core.dayList`.
- Insights: Week / Month / Since birth range, "in brief" summary (`insightLines`), ▲▼ changes against the earlier period (needs 3+ logged days and nights in both), section chips, Sleep / Feeding / Nappies / Growth and activity / Crying sections, weekly buckets for Since birth.
- Bottle timer: running bottle (`kind: 'bottle', end: null`) with Home card, dock Done, finish sheet with the amount drunk, discard; exported as "Feeding now" and left untouched by Excel import; edits keep it running.

### Changed
- Sample data covers three weeks with night stretches lengthening, and a nappy after every feed.
- Bar charts thin out their labels for long ranges; the sleep pattern shows dates when it covers more than a week.

## [1.15.1] - 2026-11-26

### Changed
- Running feed, sleep, burp and tummy cards: title, then "Since <time>", then the clock (`#feed-title`, `#sleep-title`, `#tummy-title`).
- Outline only on active states: removed from the burp suggestion; Tasks card outlined (`.taskc.on`) only while something is due.
- Tasks card with nothing due shows the next task with Done early (`#task-next`).
- Tapping Cry in the tab bar while a result is open returns to the record screen.

## [1.15.0] - 2026-11-26

### Added
- Search across the app (header button on every page): accent- and case-insensitive, all words must match, word-start matching with a fallback to matching anywhere, grouped results (newest first, up to 100) with highlighted snippets; opens the matching entry's sheet.

### Changed
- Header gap reduced so the age and search button fit beside the name on a normal phone width.

## [1.14.0] - 2026-11-26

### Added
- WHO weight-for-length standard (45–110 cm, boys and girls, L/M/S every 1 cm, interpolated; `Core.wflPct`).
- `Core.growthReport`: headline (size from weight and length percentiles, proportion from weight-for-length), plain-language line per indicator, trend over at least 4 weeks (steady under 0.67 z; one line 0.67–1.33; flag at 1.33 or more), flags below the 3rd or above the 97th percentile.
- Growth → Summary: "What this means", "Worth raising with your doctor or clinic" and a guidance note.

## [1.13.1] - 2026-11-26

### Changed
- Tasks: Today tab outlined with an open count; History cells show the date (month on the 1st) and mark today; per-task colour `c` (0–9, 10-colour palette with light and dark values; new tasks take the least-used colour; existing tasks get a stable colour from their id).
- Vaccinations: separate Take photo (`capture="environment"`) and Choose from gallery; KKM chart tab renamed KKM info.

### Added
- Full-screen picture viewer (pinch, double-tap, drag, mouse wheel) for the KKM chart and card photos.

## [1.13.0] - 2026-11-26

### Added
- Tasks: `type: 'task'` records (name, icon, kind once|daily|days|weekly|monthly, n, times, from schedule|done, start, ends, note, paused) and `type: 'tlog'` records per due time (`a` done|skip|later|missed, `by`, `at`, `until`) with deterministic ids `tl_<task>_<due>` (`Core.tlogId`).
- Core: `taskOcc`, `taskDue` (latest open occurrence within 30 minutes, missed count, postponed hidden until near), `taskNext`, `taskRule`, `taskIcs` (RRULE + VALARM per time of day).
- Home Tasks card (Done / Later / Skip), Tasks page (Today, Upcoming, All tasks, History), add/edit sheet with quick picks, pause, delete (with history), calendar export.
- "Your name" per person (`settings.me`, also in hosted per-viewer prefs), asked on the first tick.
- Excel sheets Tasks and Task log (export only; import keeps tasks unchanged).

## [1.12.0] - 2026-11-25

### Added
- Vaccinations (`type: 'vax'` events with `key` (KKM dose, `o:` optional or `x:` custom), `name`, `dose`, `where`, `batch`, `note`) under More → Vaccinations: KKM Peninsular schedule (`Core.VAX`, `addMonths`, `vaxStatus`), Given list, optional vaccines (`VAX_OPT`), KKM chart tab with the official image (`kkm-immunisation-schedule.webp`, cached offline) and link.
- Vaccination card photos (`type: 'vcard'`, ids `vcard_…`, JPEG under 200,000 characters via `readCard`/`okCard`); on the hosted store each goes to its own document `p_vcard_…`.
- Record vaccines from a past appointment; visit summary lists vaccines given or due.
- Excel sheet Vaccinations; `vaxKey` maps names to KKM doses on import. Card photos are kept on import.

### Tests
- The fake hosted store refuses documents over 256 KiB, like the real one.

## [1.11.0] - 2026-11-25

### Added
- Appointments (`type: 'appt'` events with `place`, `doctor`, `reason`, `qs`, `note`) under More → Development tracker → Appointments: month calendar (Mon-first) and list views, next-appointment card, Questions shortcut, Home reminder for today/tomorrow, confirmed edits and deletes.
- Copyable visit summary (`visitSummary`) with growth percentiles and 7-day averages from `dailyStats`; fallback sheet when the clipboard is blocked.
- Excel sheet Appointments (Date and time, Place, Doctor, Reason, Questions, Notes, ID); future dates allowed up to two years (`APPT_AHEAD`).
- Two sample appointments (one past, one upcoming).

### Changed
- Restore counts only care entries; appointments are left out of the care timeline and bar.

## [1.10.0] - 2026-11-24

### Added
- Growth tracker (`type: 'growth'` events with `wt`, `len`, `hc`, `note`) under More → Development tracker → Growth, with WHO Child Growth Standards percentiles (monthly LMS 0–24 months; `Core.growthPct`, `whoLms`, `lmsValue`) and SVG percentile-band charts.
- `baby.sex` ('m'/'f'), synced and in the Excel Baby sheet; a Sex choice in the baby sheet.
- Excel sheet Growth (Date, Weight, Length, Head, Notes, ID).

### Changed
- Growth and journal records are left out of the care timeline and the 24-hour bar.

## [1.9.0] - 2026-11-24

### Added
- More menu (`ui.sub`) with Settings as a sub-page; Development tracker and Vaccinations listed as coming next.
- In-sheet confirmation panel (`askConfirm`) for edits (with a list of changes), deletes, journal edits, profile edits, backup restore and Stop sharing. Units and appearance changes show Undo.

### Fixed
- Saving an unchanged finished breast feed recomputed its end from the minutes; it now keeps the original end and exact seconds.

## [1.8.5] - 2026-11-23

### Changed (from an artifact comment)
- Active timer cards (feed, sleep, tummy time, burp) all show a 2px outline in their own colour.

## [1.8.4] - 2026-11-23

### Fixed (from an artifact comment)
- Changing the start time of a running or paused breast feed now adjusts its per-side clock (current side), so the live timer reflects the new start.

## [1.8.3] - 2026-11-23

### Added (from an artifact comment)
- Last feed tile always shows the next breast side (opposite of the side the last breast feed ended on).

### Fixed
- Plain dates (date of birth) were parsed as UTC midnight, putting ages a day out west of UTC. Found by the browser tests running in a different time zone; covered by a new four-time-zone unit test.

## [1.8.2] - 2026-11-23

### Changed (from an artifact comment)
- Last feed tile badge follows the last milk feed: BOTTLE after a bottle, LEFT/RIGHT after a breast feed.

## [1.8.1] - 2026-11-23

### Fixed (from an artifact comment)
- iOS: the recorder input no longer requests capture (iOS maps audio capture to the video camera); it offers the system menu (Take Video, Choose File). Video files are accepted and their sound track decoded. The clip picker accepts audio, video and common audio file extensions.

## [1.8.0] - 2026-11-23

### Added (from artifact comments)
- Cry result: "‹ Record again" and "All checks" at the top.
- Eight more confirmable reasons (each mapped to a sound-based cause for the overall tally) and free-text reasons (`x:<slug>` keys with the original text), shown as chips once used. Excel import and export handle both.
- Personal model: each check stores a normalised vector of acoustic features plus log context (feed gap ratio, awake ratio, minutes since nappy, minutes since feed end, time of day). New results blend the sound-and-context score with a similarity-weighted vote of confirmed past checks (`Core.cryVector`, `Core.personalize`).

### Changed
- "Tired" relabelled "Tired / sleepy".

## [1.7.3] - 2026-11-23

### Changed (from an artifact comment)
- Cry check: on the hosted page (no microphone access for embedded pages), Record opens the phone's recorder through a capture file input and analyses the clip on return. Live recording remains on the installed app; a refused microphone switches to the recorder and is remembered.

## [1.7.2] - 2026-11-21

### Changed (from an artifact comment)
- The running burp widget is shown at the top of Home, above any running feed or sleep banner and the tiles; idle, it stays beside Last feed.

## [1.7.1] - 2026-11-21

### Changed (from artifact comments)
- Burp timer moved into the status tiles: half tile beside Last feed when idle (Start; highlighted when due), full-width tile under Last feed while running (timer, Stop, Asleep). The burp banners above the tiles are gone.
- Timeline shows one day at a time, today by default, with ‹ / › day navigation, the day and date, and a daily summary; filters apply within the day. "Show earlier days" removed.
- Trends tab and page renamed Insights (`#insights` also works as a link).
- Day timeline: Cry lane removed, Tummy time has its own lane. Last 24 hours bar shows tummy time instead of cry checks.
- Nappy type "Wet + dirty" / "Both" renamed Mixed everywhere (Excel import still accepts the old wording).
- Colours: nappies sky blue, tummy time magenta, in light and dark themes.

### Tests
- The browser tests now run at early-afternoon local time (fixed time zone per run), so entries made a few hours earlier always fall on "today".

## [1.7.0] - 2026-11-20

### Added
- More → About shows the build date and time and opens the release notes in the app (stamped by `scripts/stamp-build.js`).
- Owner-only controls on a shared log: Edit baby, Excel Import, Restore and Erase all data are hidden for the partner, who keeps logging and can download Excel and backups. Hosted page: page owner. Installed app: the phone that started sharing.
- Hosted page: each person's units, appearance and joined state are saved in their private area of the page's store and restored on load.
- Hosted page: a phone with no log of its own joins an existing shared log automatically; after Stop sharing it does not.

### Fixed
- Partner had to tap Join again and re-select Ounces after the browser cleared storage for the embedded page.
- Joining a shared log from a phone with its own log could replace the shared baby profile with that phone's; the shared profile now always wins on join.

## [1.6.1] - 2026-11-20

### Changed
- **Sleep can overlap feeding and burping.** Starting the sleep timer no longer stops a running burp timer, and feeds never stopped sleep. A baby can now be feeding and asleep, or burping and asleep, at the same time.
- **Asleep** on the burp timer now starts the sleep timer and leaves the burp timer running; tap Stop when you finish burping.
- The Burp time strip is offered after a feed even while the sleep timer is running.
- Starting, switching or resuming a breast feed still stops a running burp timer (you stop burping to feed), and the confirmation now says so ("burp timer stopped").
- Burp times show seconds when short ("45s", "3m 05s").

### Added
- **Consistency checks.** Nothing is ever cancelled for you, but the confirmation adds "Check: …" when a combination looks like a mistake:
  - the sleep timer has been running more than 6 hours when you log something else;
  - a feed has been running (not paused) more than 2 hours when you log something else;
  - tummy time started while the sleep timer runs, or while a feed is running;
  - sleep or a feed started while tummy time runs;
  - the burp timer started while a feed is still running (not paused).

## [1.6.0] - 2026-11-20

### Added
- **Tummy time widget** on Home: ▶ Start / ■ Stop timer, today's total, sessions today, last session, personal record (longest session ever, with its date), and a progress bar towards 30 minutes a day. Stopping a session that beats the record says "new record!".
  - New "Tummy" filter in the Timeline (daily total, session count and longest session per day), a "Tummy time per day" chart on Trends with the 15–30 minute guide band, and a lane on the Day timeline.
  - Sessions can be edited, deleted or added afterwards, and are included in Excel (Tummy time sheet), backup and partner sync.
- **Milestone journal** at the top of the Milestones tab: record a milestone with its date and notes, by picking one of 30 suggestions grouped by age (newborn to 12 months) or typing your own. Entries are listed newest first with your baby's age on that date. Tap one to edit or delete it (with Undo).
  - Included in Excel (Milestone journal sheet), backup and partner sync. Journal entries stay out of the care timeline and daily counts.
- Sample data includes a few tummy sessions and three journal entries.

### Changed
- The existing tick-list is now headed "Development checklist".
- Excel import reads a date typed as text (for example 2026-11-01) as that day in your own time zone.

## [1.5.2] - 2026-11-14

### Added
- **Burp timer is always available.** When the green "Burp time" strip is not being suggested, a quieter "Burp timer ▶ Start" row takes its place at the top of Home, so the timer can be started at any time.

### Why the strip was sometimes missing
The highlighted strip is only suggested while a feed is paused or within 30 minutes of a feed ending, once per feed, and not while a sleep timer is running. Outside those cases there was previously no way to start the burp timer.

## [1.5.1] - 2026-11-13

### Changed
- **Stopping the burp timer no longer starts sleep.** It saves the burp and shows the countdown to the next nap in the toast ("next nap in about 35m").
- The Sleep tile now counts down while the baby is awake: "Next nap in 35m · 2:42–3:12 AM", then "Nap window open until 3:12 AM".
- When no sleep has been logged yet, the nap countdown runs from the end of the last burp.

### Added
- **Asleep button** (moon icon) beside Stop on the burp timer: saves the burp and starts the sleep timer in one tap, for when the baby has actually gone to sleep. One Undo reverses both.

### Fixed
- A burp started before a feed ended could stop the Burp time strip from being offered after the next feed.

## [1.5.0] - 2026-11-12

### Added
- **Burp timer (upright time).** A "Burp time" strip with a play button appears on Home while a feed is paused and for 30 minutes after a feed ends. While it runs it shows a clock and a stop button.
  - Stopping it saves the burp and starts the sleep timer, unless a feed is still paused or a sleep is already running. Undo reverses both.
  - Resuming or switching the feed, starting a new feed, or starting sleep ends a running burp timer.
  - Burps appear in the timeline ("Burp · Upright 6m"), in "Today so far", on the Day timeline, in the bar readout, in Excel (new Burps sheet), in backups and on the partner's phone. They can be edited, deleted or added afterwards.

### Fixed
- Editing an entry shorter than a minute could be refused ("end must be after the start") because the form works in whole minutes. Times you do not change now keep their exact seconds.
- A toast could sit on top of a control and block taps for a few seconds. Taps now pass through the toast, except on its Undo button.

## [1.4.0] - 2026-11-12

### Added
- **Interactive Last 24 hours bar** on Home. Hover with a mouse, or press and slide a finger along the bar, to read what was happening at that time: asleep or awake (with the sleep's start, end and length) and any feed, nappy or cry check within half an hour. A marker line follows the pointer.
- **Day timeline** on Trends: a full-size view with time running down the page and a lane each for sleep, feeds, nappies and cry checks, labelled with durations and amounts. Step back day by day with the arrows. Tap any block or marker to open that entry.
- Tapping the Last 24 hours bar, or "Full timeline", opens the Day timeline.

## [1.3.0] - 2026-11-12

### Added
- **Pause and resume a feed.** Pause stops the feed clock (for burping, a nappy, a break); Resume continues on the same side. Switch while paused resumes on the other side. Paused time is not counted in the feed. Works from the feed banner and from the action tray, and the paused state is shared with the partner's phone.
- New app icon: a blue outline bottle with "Baby Centre" inside, on navy. A separate maskable icon keeps the whole bottle visible on launchers that crop icons to a circle.

### Changed
- The feed clock now shows feeding time (left + right), not time since the feed started, so it stands still while paused.
- Last feed tile reads "Last feed" followed by a solid LEFT or RIGHT badge for the side last used.
- The five log buttons sit in a raised tray that floats above the page, each button with a border, a thicker bottom edge and a tinted icon disc. The navigation bar is a separate flat bar with its own shadow, and the current tab is marked with a pill.
- Toasts sit higher so they clear the tray, and no longer wrap on narrow phones.

## [1.2.0] - 2026-11-12

### Added
- **Timeline filter**: All, Feeds, Sleep, Nappies. A filtered view covers the last 7 days grouped by day, each day with its total (feeds, breast time, bottle amount; sleep time; nappy changes).
- **Tappable status tiles**: Last feed, Sleep and Nappy on Home open the matching records.
- **Baby photo**: add, change or remove a profile picture; it is cropped to a small square, shown next to the name on Home, and shared with the partner.
- **Invite options**: the invite sheet now offers Send (phone share sheet), Email and Copy, and can be reopened any time with "Invite partner".
- Hosted page: a "Join <name>'s log" banner on Home for the partner, and step-by-step invite instructions with a link to copy for the owner.

### Changed
- "Share with partner" is now the first section under More, with one clear primary action for each situation.
- The Timeline's "Show earlier days" adds a week at a time.

### Fixed
- On the hosted page, sharing could fall back to the database setup meant for the installed app, which cannot work there. The page now says when sharing is unavailable in that view.
- The hosted page gave the partner no cue that a shared log existed; they now see a Join banner.

## [1.1.0] - 2026-11-12

### Added
- **Share with partner**: one log on two phones, updated live. Per-record merge where the newest change wins, deletion markers, an offline queue, and a status line showing changes waiting.
  - Installed app: connects to a Firebase Realtime Database you own; invite by code or link.
  - Hosted Claude page: uses the page's shared store with one tap.
- **Excel**: export the whole log to `.xlsx`; import an edited workbook with row-level validation, a summary before import, and Undo.
- Sync status dot in the header and a banner on Home when offline or not allowed to save.
- Unit tests for merge and Excel (11) and a two-phone end-to-end suite (21).

### Changed
- Data schema v2: every record carries a change stamp. Existing v1 data and backups are migrated automatically.
- Milestone list moved into the core module so Excel can use it.
- File saves go through the host page's download prompt when the app runs as a hosted page.
- Service worker no longer handles requests to other sites, so it cannot interfere with the sync connection.

### Fixed
- Sample milestones could be sent to the shared log when starting your own log (found by the sync test).

## [1.0.0] - 2026-11-12

### Added
- Home screen with live feed and sleep timers, status tiles, today summary, 24 hour ribbon and timeline.
- One-tap dock: breast left/right with side switching, bottle, sleep, nappy.
- Add, edit and delete entries, with validation and Undo on every change.
- Next feed prediction from the baby's own feed gaps, with an age-based fallback.
- Next sleep window from age-based awake windows.
- Trends: weekly averages, sleep pattern grid, sleep hours, breast minutes left/right, bottle amount, feeds per day, week navigation.
- Cry check: 5 second recording or clip upload, on-device acoustic analysis, ranked causes, steps to try, safety guidance, history, and feedback that personalises later results.
- Milestones: 48 items across four age bands and four areas.
- Settings: profile, ml/oz, light/dark/system theme.
- Backup and restore by file or text; erase all data.
- Sample week shown on first open.
- Installable, offline-capable PWA (manifest, service worker, icons).
- Unit tests (16) and end-to-end tests (23).

### Fixed during pre-release testing
- See "Bugs found and fixed" in RELEASE_NOTES.md.
