# TimeStable, direction A: Wall planner

## The idea
The semester is a poster on coloured stock: classes and commitments are printed in solid ink, edge to edge, and hours that have passed lose their ink, so colour is the time you still have.
Study is the only white thing in the product: a die-cut label laid on the poster, with a thumb notch where you lift it and its reason printed on the ink underneath.

## Core colour
| Token | Light | Dark | Use |
| --- | --- | --- | --- |
| `--stock` Jade | #9ADBC3 | #0D3F38 | Every page background |
| `--ink` Bottle | #083B34 | #C4E8DA | Text, rules, today, now, primary button |
| `--label` White | #FFFFFF | #E4F4EC | Study only. Never a card or panel background |
| `--spent` | #82C9AF | #1C5249 | Anything past |
| `--stock-deep` | #6FBD9F | #1F5B51 | List rules, flex time |
| `--own` | #083B34 | #062722 | Commitments: gym, job |

Helpers: `--rule` (hour lines, hover) #83CBB0 / #1B524A; `--label-soft` #3D635B / #3A5F57.
The logo sits on its own #E6F6EF tile so its greys and red stay true in both themes.

## Module inks (the text colour is part of the ink)
| Module | Light | Dark | Text |
| --- | --- | --- | --- |
| EEG1010 Mathematics | #FFC629 | #F2B91C | bottle |
| EEN1016 Electronics | #FF7A47 | #F57646 | bottle |
| EEN1017 Embedded Systems | #5CC3EE | #58B9E2 | bottle |
| EEN1019 Operating Systems | #2B39B5 | #4A5AE0 | white |
| EEN1092 Algorithms | #FF9FC6 | #F294BB | bottle |
| PHY1034 Electromagnetism | #0D6B3D | #5CC98A | white, bottle in dark |

A module's short name is printed on every block, so colour never works alone.

## Type
- **Special Gothic Expanded One**: figures only (times, dates, rooms) and the welcome headline. Tracking -0.02em, line height 0.9.
- **Special Gothic** variable: everything else. Weights 400, 500 to 550, 600, 650. Width 100% for reading, 88% in printed cells, 78 to 80% in small labels.
- Scale: 14, 15, 16, 18, 21, 23, 30, then figures at 25, 36, 68, 82, 152. Body copy is never below 16.
- Sentence case everywhere. No labels above headings.

## Layout
- One 56px strip on top (52px on phones, with a five-item tab bar below). No sidebar: the poster needs the width.
- Time is always vertical and to scale, 09:00 to 21:30, using `--h` for one hour. Lengths are never padded; a 2px gap separates neighbours.
- Today's column is 1.5 times as wide as the others.
- Everything is left aligned. The day and week bleed to the screen edge; prose and lists keep a 32px margin (16px on phones).
- Phone Today stacks now, next and then as full-width slabs, so the first screen needs no scroll.
- Phone Week is the whole poster at 19px an hour, used as the day picker, with the chosen day below at 76px an hour.

## The one bold thing
The white label, its notch and the ink beneath. Everything else is flat and still. The only page-load motion is on Welcome, where labels are placed one at a time in 340ms steps that overlap. Reduced motion shows them already placed.

## Components
- **Button**: 44px high, 4px radius. Main is solid bottle, one per view. Second is a 2px bottle outline. Hover changes fill, never position.
- **Block, printed**: square corners, full column width, name top left, kind bottom left, room bottom right. Past uses `--spent`. When now runs through it, its text drops to one line below the now line.
- **Block, study**: white, 4px radius, inset 5px, half-round notch on the right showing the module ink. Hover slides it 7px; open slides it 12px.
- **Now**: a 3px bottle line and a time tag in the hour column.
- **Lifted label**: time, title, module, actions on white; "Why it's here" on the ink. Same component as Today's hero, the week popover and the phone sheet (notch moves to the bottom edge).
- **List row**: 58px minimum, big date figure left, title, module tag right, 2px `--stock-deep` rule above.
- **Sheet**: full width from the bottom edge, no handle, always with a visible Close.
- **Form field**: label above in 16/600; 48px box with 2px bottle outline on stock, 4px radius. Error: message below in words with an icon, outline 4px. Not white, because white means study.
- **Table**: bottle rule under the header, hour-line colour between rows, figures in the figure face and right aligned.
- **Tag**: square, solid module ink, 14/600, module short name.
- **Toast**: solid bottle, bottom left; full width above the phone tabs. Repeats the button's verb.
- **Empty state**: one large line in the figure face, one sentence, one button, on bare stock.

## The rest of the product
- **Tasks**: due dates as big figures down the left, grouped by week. Each task shows its sessions as small white labels; unplaced work is an empty outlined slot with the reason.
- **Modules**: six full-width slabs of ink stacked to fill the screen. Opening one expands the slab with lecturer, rooms, deadlines and labels.
- **Insights**: the semester as 12 week columns. Planned time is white, done time fills with module ink, so a finished week turns from white to colour.
- **Setup**: starts with bare stock. Each step prints something: timetable, then deadlines, then commitments. The last step lays the labels on and asks for approval.
- **Replan**: old positions show as bare ink slots and labels sit in their proposed places, with Accept and Keep my plan. Nothing moves until the student chooses.
