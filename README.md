# Talkgroup and Unit Editor

A Trunk Recorder Pro interface for editing what the recorder knows about your radio system, from a browser:

- **Talkgroups**: filter, sort and edit alpha tag, description, tag, category and ignore in place. Changes are staged, and **Apply** sends only the cells you changed (`setTalkgroup`).
- **Select and bulk edit**: tick talkgroups (or *Select all matching* after filtering), then **Copy IDs** as a list like `4364, 4294, 4290` for another setting, or set a tag, category or ignore for all of them at once. Bulk edits are staged like any other, until you press Apply.
- **Show menu**: narrow the list to talkgroups with no alpha tag, no tag or no category, a duplicate alpha tag, encrypted ones, or ignored ones, each with its count.
- **Phone layout**: on a narrow screen each talkgroup is a card, with a sort menu in place of the column headers.
- **Heard, not in file**: talkgroups the recorder reports as first seen (`tgFirstSeen`) that aren't in the file. Name them and add them, or add them as ignored.
- **Radios**: name radios by ID (decimal or `0x` hex). Shows the on-air alias beside your own name.
- **Import / export**: load a talkgroups CSV (RadioReference export or Trunk Recorder's headerless form), see a diff, then either *add new and update changed* or *replace everything*. Only the columns the file carries are compared or changed, so importing a file with just `Decimal,Alpha Tag` won't reset your modes or priorities. Radio names import and export as `ID,name` lines, including `/regex/` rows. Before *Replace everything* (talkgroups or radio names) the page downloads a timestamped backup of what is there now.

## Related

[TRP Quick Edit](https://github.com/kylegibbons/trp-interface-quick-edit) is a separate interface that is better for naming radios from recent calls, with audio and call timelines. This one is built for talkgroup lists and bulk changes. Trunk Recorder Pro's own *Take talkgroups* covers a straight RadioReference import; the CSV import here is for files you already have, with a diff before anything changes.

Plain HTML, CSS and JavaScript. No build step, no CDN, no analytics, no network calls other than the recorder's own API.

## Install

The interface asks for **control** access because it changes the recorder's talkgroup and radio-name data. Users see a warning before installing.

- From a folder: on the recorder's **Interfaces** page choose **Add a folder…** and pick the `interface/` folder, then set this interface's access to control. Or run `trunk-pro --ui ./interface` for one session.
- From GitHub: `trunk-pro interface install cofire719/trp-interface-talkgroup-editor` installs with listen access only; raise it to control on the Interfaces page. Without control the page shows a banner and every field is read-only.

## Tests

```
node test/logic.test.js     # CSV parsing, diff, merge, radio-name parsing (no dependencies)
python3 test/smoke.py       # drives the page in Chrome against a fake recorder client (needs playwright)
```

`test/fake-client.js` stands in for the recorder's `/api/client.js`. It follows the documented `TrunkClient` shape but is **not** the real thing.

## Notes

- `/api/client.js` is an ES module, so `app.js` imports it (`<script type="module">`). Loading it as a classic script silently breaks the page.
- If the recorder has sign-in on and this browser isn't signed in, the connection is refused. After a few seconds the page shows a link to `/signin` on its own port. An Admin role is needed to edit; a sign-in covers every port on the same host name.

## Not yet checked against a real recorder

Written from the interface API docs (API 1, recorder 0.7.x docs), without a running recorder. Please check these first:

1. **`monitorEvent` delivery.** The "Heard, not in file" tab listens for `tgFirstSeen`. If nothing appears while new talkgroups are being heard, the recorder may need a `subscribe` for monitor events; the docs didn't say.
2. **`unitNames` message.** Read as `{ system, unitNames: [{ unit, name }] }` per the docs. If your recorder differs, the Radios tab will show heard radios but no names.
3. **System list.** Taken from `config.systems[].shortName`, plus any system with talkgroups or aliases.
4. **Edits to talkgroups not yet in the file.** Adding uses `setTalkgroups` with the full list (existing rows plus new ones), not `setTalkgroup`.
5. **Store review.** Control-access interfaces get closer review. Add `screenshots/` (about 1280 by 800, no private data) and copy `.github/workflows/release.yml` from `TrunkRecorder/trunk-interface-template` before submitting.

## Publishing

Tag `v0.3.0`, let the template's release workflow build the zip and `SHA256SUMS`, then in a fork of `TrunkRecorder/interfaces` run `./add-release <repo URL> v0.3.0` and `./check interfaces/talkgroup-editor.json`, and open a pull request.

MIT licensed.
