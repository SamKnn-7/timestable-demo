# TimeStable: project brief for Claude Code

How to use this file: clone github.com/SamKnn-7/timestable-demo, make a new branch, save this file in the project's top folder as CLAUDE.md, open that folder in Claude Code, then paste the prompt at the bottom.

This is an instruction file. It contains no app code on purpose.

The repo is public. This brief is written to be safe to commit. Keep survey results, interview notes, costs, forecasts and anything about teammates in `private/`, and add `private/` to `.gitignore` before anything else.

## 1. What TimeStable is

A study planner for university students. It takes a timetable, deadlines and personal commitments, builds a weekly study plan, and repairs the plan when the week changes.

It is a team venture: Samuel, Soham, Shane, Fionn and Advaith, started for DCU module ENI1001. Work on branches and open pull requests. Do not push straight to main, because main is the live demo.

The promise to a student: set up in a few minutes, and always know what to work on next and why.

### Where it stands

There is a working demo at samknn-7.github.io/timestable-demo. It runs in the browser with no server, no accounts and a simulated connection to Loop.

### The goal of this stage

Turn the demo into something ten real DCU students can use in Semester 2 with their own data.

| Milestone | Target |
| --- | --- |
| Real Loop calendar exports tested with 10 ECE2 students | by 31 Jan 2027 |
| Usability and price test with 30 or more students | by 28 Feb 2027 |
| Free one-semester pilot agreed with DCU | by 26 Mar 2027 |

### Not building in this stage

- A native phone app, chat bot, social features or grade predictor.
- Anything that asks for a student's DCU password. Ever.
- Other universities. Get DCU right first.
- A rewrite in a new framework. See section 3.

## 2. What is already in the repo

| File | Job |
| --- | --- |
| `js/core.js` | Product name (`TS.brand`), time helpers, storage, store |
| `js/state.js` | App state and every action. The only place data is saved |
| `js/engine/model.js` | Turns classes and commitments into dated events, and creates tasks |
| `js/engine/scheduler.js` | Builds the plan, replans, compares plans, explains choices |
| `js/engine/ics.js` | Checks calendar links, reads calendar files, converts them to classes |
| `js/data/dcu-ece2-2026.js` | DCU ECE2 timetable and module data, Semester 1 only |
| `js/data/loop-demo.js` | Simulated Loop: connect, getEnrolments, getTimetable, getModulePage |
| `js/ui/`, `js/views/` | Components and screens |
| `css/app.css` | Design system, dark and light |
| `js/tests/engine-tests.js` | Test suite, run from `tests.html` |

Tech: React 18.3.1, htm 3.1.1 and lucide 0.460.0 from CDNs. No build step. Everything hangs off `window.TS`. Script order matters: core, data, engine, ui, views, app.

Run it: `python -m http.server 5173`, then open http://localhost:5173. Tests are at `/tests.html`.

Baseline on 25 Dec 2026: 41 of 41 tests pass (run in Node with a stand-in browser). The README says 40, so correct it.

## 3. Rules that must not break

These are why the product is trustworthy. Any change that breaks one is wrong, even if the tests pass.

- The scheduler is ordinary code, not AI. Same input, same plan.
- Core planning works with every AI feature switched off.
- Every import goes through the review step before it is saved.
- Imported text is untrusted. Read it as data, never run it, never render it as HTML.
- Fixed commitments and classes are never moved or overwritten.
- A replan moves only what the change affects. Pinned sessions stay put.
- Work that does not fit is reported with a reason, never silently dropped.
- The student accepts or rejects a proposed change. Nothing moves behind their back.
- Anything simulated or generated is labelled as such.
- All saving goes through `js/state.js`.

On the tech: keep the no-build setup for Phases 1 and 2. If accounts and a server later make a build step worth it, propose it with reasons and wait for the team to agree.

## 4. Problems found in the current code

Checked against the repo on 25 Dec 2026. Fix these first, because they block the January test.

- **A. Loop deadlines disappear on import.** `parseICS` only keeps events whose end is after their start. Moodle, which Loop runs on, normally exports a deadline with the same start and end time. A Moodle-style sample deadline went in and zero events came out.
- **B. Imports can only contain classes.** Even if the event survived, the file import path sets assessments to an empty list and tells the student to add deadlines by hand.
- **C. The module code is missed.** The importer looks for a code like EEN1017 in the event title only. Moodle normally puts the course in CATEGORIES, which the parser ignores.
- **D. Loop calendar links are refused.** `checkFeedUrl` rejects every loop.dcu.ie address as "a Loop page". A real calendar export link would be refused too.
- **E. There is no reading week.** `teachingWeek` counts straight weeks from week 1. In Semester 2, everything after reading week would be numbered one too high, and the last teaching week would show no classes at all.
- **F. Only Semester 1 data exists,** and that semester is over.

## 5. Phase 1: make it real for Semester 2

Needed by 31 Jan 2027. This phase matters more than everything after it.

### 5.1 Semester 2 dates

From DCU's 2026/27 academic calendar, checked 25 Dec 2026. Check again before release.

| What | When |
| --- | --- |
| Teaching | Mon 11 Jan to Sat 10 Apr 2027 |
| Reading week | 22 to 26 Feb |
| University closed | 26 Mar and 29 Mar |
| Study period | 12 to 18 Apr |
| Exams | 19 Apr to 1 May 2027 |

Also check whether 1 February and 17 March are class-free.

Give a semester a list of non-teaching weeks and closed days. That is 13 calendar weeks with one reading week, so 12 teaching weeks.

Expected results:

| Date | Calendar week | Teaching week |
| --- | --- | --- |
| Mon 11 Jan | 1 | 1 |
| Mon 8 Feb | 5 | 5 |
| Mon 22 Feb | 7 | none, reading week |
| Mon 1 Mar | 8 | 7 |
| Mon 5 Apr | 13 | 12 |

- Odd and even week labs use the teaching week. Confirm that DCU's timetable numbers weeks the same way before release.
- Semester 1 results must not change.
- In reading week there are no classes, but study sessions still get planned.

### 5.2 Semester 2 course data

- Add an ECE2 Semester 2 file in the same shape as the Semester 1 file.
- Copy it from DCU's published timetable (mytimetable.dcu.ie) and module specifications (modspec.dcu.ie). Record the source and the date copied.
- Do not invent anything. If a due date or weight is not published, leave it undated and flag it, as Semester 1 does.

### 5.3 Loop calendar import

- Accept events with zero length and treat them as deadlines, not classes.
- Read CATEGORIES and DESCRIPTION when looking for the module code. If there is still none, ask the student in the review step.
- Tell events apart: a due date, an opening date ("opens"), a closing date ("closes"), a quiz, a class. When unsure, ask in the review step.
- Show classes and deadlines separately in the review step, each with an include tick.
- Importing the same file again must update by the event's UID, never duplicate. If a due date has moved, show old and new and let the student accept it.
- Never delete a task because it is missing from a new file. Mark it "no longer in Loop" and ask.
- Convert UTC times to Irish time, including the clock change on 28 March 2027.
- File upload comes first, because it needs no server. Links wait for Phase 3.

### 5.4 Tests to add

- A Moodle-style deadline at 20270212T235900Z, category EEN1017, imports as Fri 12 Feb 2027, 23:59, module EEN1017, teaching week 5.
- A deadline at 20270402T225900Z shows as 23:59 on 2 April, because summer time has started.
- The same file twice gives one deadline.
- A changed due date with the same UID gives a proposed change, not a second task.
- A title containing HTML or a script tag shows as plain text.
- Every row in the 5.1 table, plus Semester 1 unchanged.
- An empty file, a broken file, and a file with 2,000 events all fail politely or finish quickly.

### 5.5 Before the ten-student test

- Find out whether DCU has Loop's calendar export turned on. This has not been tested, and the plan depends on it. One teammate can check in five minutes: open the calendar in Loop and look for "Import or export calendars". If it is missing, manual entry and the published timetable become the main route.
- Get one real export, remove personal details, and use it as a test file. The sample behind section 4 was made by hand in Moodle's format, so a real one may differ.
- Add an "Export my data" and a "Delete everything" button, and keep both working from now on.
- Write a one-page test script: what to ask students to do, and what to write down.

Phase 1 is done when a DCU student who has never seen it can upload their own Loop export, check it, and get a sensible plan for this week without help.

## 6. Phase 2: learn whether people want it

Needed by 28 Feb 2027.

- Measure five things only: setup finished, time to first plan, sessions marked done, replans accepted or rejected, came back in week 2.
- No server yet, so results stay on the device. The student presses "Share my test results", sees exactly what is in the file, and sends it.
- Price test: an upgrade button with the price kept in one setting. Clicking it says honestly that paid plans are not available yet and asks if they would like to hear when they are. Take no payment and no card details.
- Fix the setup flow based on the first ten students before inviting thirty.
- Test on a phone at 375 pixels wide. Most students will open it there.
- Accessibility: keyboard use, visible focus, readable contrast, and no meaning carried by colour alone.

Done when 30 students have tried it and the team can say, with numbers, where people give up.

## 7. Phase 3: accounts and a server

Start only if Phase 2 shows students come back.

- Suggested: static front end on a CDN, small server functions, and an EU-hosted Postgres database with sign-in (Supabase or similar).
- Replace what sits behind `js/state.js`. Screens and the scheduler should not notice.
- It must still work signed out. Offer to move local data into the account at sign-up.
- Every table has row-level access rules. Test that student A cannot read student B's data.
- Tests run automatically on every pull request.

### Calendar links on the server

- Accept Loop export links, meaning the calendar export address that carries a token. Still refuse ordinary Loop pages.
- The link is a secret. Anyone who has it can read that student's calendar. Encrypt it, never log it, never show it in full, and let the student remove it.
- Fetch over https only, with time and size limits.
- Block requests to private or internal addresses, and check again after every redirect.
- Refresh a few times a day at most. If it fails, keep the last good copy and say when it was last updated.

## 8. Phase 4: AI features

Optional, and only after Phase 3.

- Reading a timetable photo or module PDF. The result goes to the review step with unsure items highlighted. Nothing is saved without the student's tick.
- Practice questions and summaries from the student's own notes, labelled as AI-made and linked to the source.
- Put the AI provider behind one small interface so it can be swapped. Start with a small, cheap model such as Claude Haiku 5.5 and only move up where tests show it is needed. Look up current names and prices.
- API use is billed separately from anyone's Claude subscription. Set a limit per student per month and a hard total cap from day one.
- Keys stay on the server, never in browser code or the repo.
- Keep a set of at least 20 real examples with known answers, and measure accuracy before turning a feature on.

## 9. Phase 5: the DCU pilot

- A one-page summary for DCU: what it does, what data it holds, where, for how long.
- A privacy notice in plain English and a data protection assessment. Get someone at DCU to review them. Claude can draft these but is not a lawyer.
- Clear wording that TimeStable is a student project and not an official DCU service. Do not use the DCU logo without permission.
- Ask for the approved route to Loop and the timetable. The real adapter should keep the same four method names as the demo.
- An uptime page, a support email, and a named person who answers it.

## 10. Privacy rules for every phase

- Collect the least that works. No student numbers, no grades, no health information.
- "Unavailable" is a valid commitment. Never make a student explain why.
- Delete means delete, including backups within a stated time.
- No selling data, no ad trackers.
- No real student data in tests, screenshots or the repo.

## 11. How to work on this

- Read the code before changing it. Match its style.
- One problem per branch. Small pull requests a teammate can review in ten minutes.
- Write the failing test first for anything in section 4 or 5.
- Run the full suite before saying something is finished, and give the actual count.
- Do not redesign screens that are not part of the task.
- Explain trade-offs in a few lines. If something is a guess, say so.
- Ask before adding a dependency, changing saved data, or touching main. When saved data does change, migrate old data and test it.

## 12. For the team to settle, not Claude Code

- Who owns the code, and is that written down? The repo has no licence file.
- Does the repo stay public now that real work is starting?
- Who reviews and merges?
- Who runs the ten-student test, and when?

## First prompt to paste

Read CLAUDE.md fully, then read js/engine/ics.js, js/engine/model.js, js/state.js and js/tests/engine-tests.js. Run the tests and tell me the real count. Confirm or correct each problem in section 4 by reproducing it. Then give me a plan for Phase 1 split into small pull requests, starting with failing tests for the reading week and the missing Loop deadlines. Wait for my go-ahead before changing anything. Work on a new branch, never on main.
