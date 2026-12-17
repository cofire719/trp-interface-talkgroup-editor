# Changelog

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
