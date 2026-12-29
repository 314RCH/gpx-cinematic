# GPX Cinematic connector

Lets Claude work in GPX Cinematic: open a project, look at the photos and
clips, choose, place and cut them, write notes, set the music and the camera,
check pictures of the video, save, and export the MP4.

It is an MCP server with no dependencies. `index.html` is not modified: the
connector serves it as it is, from the app folder, and calls its functions.

## Installing it

1. Double-click `gpx-cinematic.mcpb` (or drag it into Claude › Settings ›
   Extensions).
2. Choose the **app folder** (the one with `index.html`) and the **project
   folders**: Claude can read and save only there.

It needs Google Chrome, and Claude open on the computer.

With Claude Code instead:

```bash
claude mcp add gpx-cinematic -- node ~/Projets/gpx2mp4/connector/server.mjs --folders ~/path/to/projects
```

## How it works

- Claude opens a **Chrome window of its own** (separate profile, in
  `~/Library/Application Support/GPX Cinematic`), on `http://localhost:5179`.
  Your usual Chrome is not touched. You see each change there, and you can
  edit in the same window too, including 💾 Save.
- Nothing is saved until `save_project` (or 💾). The previous version of the
  project stays beside it as `.gpxcine.json.bak`. If the file was saved from
  another window meanwhile, saving is refused.
- Do not edit the same project in two windows at once: reopen it in the other
  one after saving.
- Exports go to `exports/` in the project folder, and never replace a file.
  Leave the window open and the computer awake until the end.
- Photos and videos stay on the computer, except the pictures Claude asks to
  see (`view_media`, `preview`), which are sent to it reduced.
- After a change to `index.html`: `reload_app`, then open the project again.

## Files

| File | Role |
|---|---|
| `server.mjs` | MCP server, folder limits, writing files, exports |
| `chrome.mjs` | The Chrome window, driven over the DevTools protocol |
| `bridge.js` | Runs in the page and calls the app's functions |
| `manifest.json` | Description of the extension |

`bridge.js` relies on names in `index.html` (`openProjectDir`, `refreshPhotos`,
`TL`…). If one disappears, the connector says which at start-up.

To rebuild the extension after a change:

```bash
cd connector && npx @anthropic-ai/mcpb pack . gpx-cinematic.mcpb
```

Options of `server.mjs`: `--app`, `--folders` (several), `--port` (5179),
`--profile`, `--chrome` (path of another Chromium browser).
