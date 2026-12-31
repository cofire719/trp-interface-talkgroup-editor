# Changelog

## [0.3.1]

- **Store screenshots.** New screenshots that show the 0.3.0 features (selecting rows, Copy IDs, bulk edit). They use made-up data. No change to the editor itself.

## [0.3.0]

- **Select and copy.** Each talkgroup row has a tick box, and there is a *Select all matching* box that follows the filters. **Copy IDs** puts the selected numbers on the clipboard as a sorted list (`4290, 4294, 4364`). It also works on a recorder page served over plain http.
- **Bulk edit.** With rows selected, set a tag, a category, or ignore on and off for all of them. The changes are staged, not sent, until you press Apply.
- **Backup before replacing.** *Replace everything with the file* and *Replace radio names* first download a timestamped CSV or text backup of what is being replaced.
- **Show menu.** Filter to talkgroups with no alpha tag, no tag, no category, a duplicate alpha tag (ignoring case and spaces), encrypted modes, or ignored ones. Each option shows its count.
- **Phone layout.** Below 760 px wide, talkgroups are cards with labelled fields, bigger tick boxes and 16 px text (so iOS doesn't zoom), and a sort menu replaces the column headers.

## [0.2.0]

A new look. Nothing about how editing works has changed.

- Each talkgroup row has a colour rail taken from its Tag (law, fire, EMS, corrections, public works, interop, emergency ops), and the rail follows the Tag as you edit it. Tags that aren't recognised get a neutral rail.
- The talkgroup number is shown with its hex form beside it. Radio IDs get the same.
- Encrypted modes get a hatched badge, so they stand out without relying on colour.
- Ignored rows are dimmed and struck through; unsaved rows keep their amber tint and gain a dot.
- The filter shows how many talkgroups match ("35 of 2,988"), and the tab counts use thousands separators.
- The unsaved-changes bar floats at the bottom of the page instead of spanning it.
- Column headers line up with the text in each column, and the header row stays in view while you scroll.
- Cleaner tabs and controls, in light and dark.

## [0.1.0]

First release.

- Edit talkgroups inline (alpha tag, description, tag, category, ignore), staged until you press Apply.
- Add talkgroups the recorder has heard but your file lacks.
- Name radios.
- Import a talkgroup CSV with a preview of what will change, then merge or replace.
- Export the current list as CSV.
