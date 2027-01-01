# GPX Cinematic

Web app (plain files, no build step) that turns a GPX track into a 16:9
video animation over satellite imagery, with MP4 export straight from the
browser.

## Running it

**Online**: <https://314rch.github.io/gpx-cinematic/> (GitHub Pages, nothing to
install; your tracks, photos and videos stay on your computer, and nothing is
sent anywhere except, on request, the track for OpenStreetMap road detection
and the narration text for fish.audio).

**Locally, on a Mac**: double-click **`GPX Cinematic.command`**. It starts the
app and opens it in Chrome; leave its window open while you work. The first
time, macOS may refuse a file downloaded from the internet: right-click it, then
*Open*. Or from a terminal:

```bash
cd gpx2mp4 && python3 serve.py
```

then open <http://localhost:5178/index.html>.

After updating the app, reload the page. `serve.py` only answers this
computer. Another static server (`python3 -m http.server 5178`) also works,
except for speaking the narration with a fish.audio plan.

A mini server is required: opening `index.html` by double-clicking it may lead
the browser to block network requests (map tiles).

Tested on Chrome / Edge / Brave and Safari 17+ (MP4 export uses WebCodecs).

## Usage

1. **📂 Open the project folder**, or drop `.gpx` files or a folder on the page.
2. Follow the tabs from left to right: pick a day, sort its photos, name its
   places, write and place the narration, choose the music and the look.
3. **🎬 Preview** to watch, then **📤 Export**, for one day or several.

The bar at the top holds the project (📂 Open, 💾 Save), **↶ ↷ undo and redo**,
the **active day** with ◀ ▶, the shortcuts (**?**) and the theme.

**Undo** (⌘Z, ⇧⌘Z) covers everything: photos, extracts, places, roads, notes,
texts, settings, even a day removed. In a field you are typing in, it first
undoes the typing. Files on the disk are never part of it.

**Shortcuts**: the key **?** lists them. 1 to 9 go to a tab, Page up / down to the
previous or next day.

**Messages** about a problem stay on the screen until you click them.

## How the animation unfolds

| Phase | What happens |
|---|---|
| Intro | Overview of the track, north up, then zoom in to the start point |
| Route | Tilted camera following the current point and looking ahead, persistent track |
| Outro | Zoom out to the north-up overview + end card: title, **end subtitle** (free text, specific to each track, nothing if empty), then distance, max altitude, duration (if the GPX is timestamped) |
| BestOf | Only if some photos or videos were chosen for it: a title, then these media one after the other filling the picture, without the map (see [BestOf](#bestof)) |

## Multiple tracks

One video per track, usually one per day. You can load several GPX files at once: multiple selection in the file
picker, or drag and drop several files or a whole folder (subfolders
included) onto the drop zone.
The **🗓 Days** tab shows them all: distance, photos kept and still to sort, music,
voice, length and last export (“changed since” when the day was modified after
it). Clicking a day makes it **active**; clicking a figure goes straight to that task.

- The active track is the one the camera follows and the one that is **exported**.
- Each track keeps its own places (start, pins and signs,
  finish, section colors), its title, its subtitle and its duration.
- Other tracks are drawn **in gray** when they are in view, with their starts
  and finishes (gray markers). A gray label that would overlap a marker of
  the active track is hidden.
- A track that is already loaded (same content) is not added twice.

## Tabs

- **🗓 Days**: the board of the project, its GPX files, and the titles of the
  active day. The page starts here.
- **📷 Photos & videos**: everything about them in one place: sorting, cropping,
  cutting, placing (see “Choosing, cropping and cutting”).
- **📍 Places & roads**: the named places and the roads beside a large map. The red
  dot is the playhead: move it with the bar below, then **+ At playhead**.
- **✍ Text & voice**: what is said (narration and recorded comments) and the
  notes shown on screen.
- **🎵 Soundtrack**: the songs on a timeline, and the levels of the music, the
  voice and the clips.
- **🎨 Look**: what the video shows, photo style, carousel, map, camera and
  pacing. Beside each setting, a small button says whether its value is for **all
  days** or for **this day** only; click it to change.
- **🎬 Preview**: only for watching: the video exactly as it will be exported.
- **📤 Export**: size, frame rate, quality and the MP4, for one day, a part of it, or
  several days in a row.
- **⚙ Configuration**: the two languages.

**Languages**, chosen separately in ⚙ Configuration:
- *Interface*: French or English, kept in the browser for all projects. At first,
  the language of the browser.
- *Project*: what the app writes in the videos (labels, numbers, dates, compass,
  Start / Finish, default subtitle), saved with the project. Titles, places, notes
  and captions you typed are never changed. A project saved before this choice
  existed takes the language of the interface.

**Theme**: the button at the top right switches the interface
between ◐ Auto (follows the system setting), ☀ Light and ☾ Dark. The choice
is remembered by the browser. The video preview and the clip editor stay
dark in both themes, since that is what gets exported.

## Photos and videos

**Media are organized by track.** Select a track, then
**📁 Active track folder** (📷 Photos & videos tab, **📁 Folder & positions**): its contents are
attached to that track only. The track list shows what each one contains
(📷 photos, 🎬 videos); the Photos & videos tab and the video only use the
active track’s media. A simple layout: one subfolder per day or per GPX.

- **Photos**: jpg, png, webp (heic in Safari only). Location and date are
  read from EXIF, including the `eXIf` chunk in PNGs (iPhone exports).
- **Videos**: mp4, mov, m4v, webm (iPhone HEVC included in Chrome/Safari on
  macOS). Location and date are read from the QuickTime metadata
  (`com.apple.quicktime.location.ISO6709` or `©xyz`, date with time zone),
  reading only the file header. In the video, the clip is played in full
  (or its extracts, see “Choosing, cropping and cutting”) while the marker is stopped, with no
  duration limit. The caption shows playback progress
  (“▶ 0:04 / 0:12”), with a progress bar at the bottom of the clip. On
  export, each frame is synced exactly to the matching moment in the clip.
  Its sound is heard too (see “Soundtrack”).

### Adding media to a track

Select the track, then **📁 Active track folder**. When a project is opened,
folders are found again automatically (see “Project”).

**“Unreadable” video**: hover over the label to see the exact reason. A
transient playback error (common with iPhone HDR videos) is retried once
automatically. If the browser really cannot decode it, convert it to H.264
with the macOS tool, then copy its location and date back:

```bash
avconvert --preset Preset1920x1080 --source IMG.mov --output IMG.mp4
```

```bash
exiftool -overwrite_original -TagsFromFile IMG.mov -Keys:GPSCoordinates -Keys:CreationDate IMG.mp4
```

On the maps:

- **Blue sphere**: photo geotagged by its GPS. **Orange sphere**: location
  placed by hand. **📍 Move on the map**, under the picture:
  the next click on the map sets the location (Esc cancels).
  Close to the track on the screen, the click means the track itself.
- **Moving a photo or a video already placed**: drag its marker on the map
  (Photos & videos tab) — it follows the pointer and is dropped where you let
  go, then attached to the nearest point on the track. A click without
  moving selects it in the list. 📍 does the same in two steps, and ⇄ only
  switches pass on an out-and-back.
- A location placed by hand takes priority over GPS. For a photo that has
  both, **⌖ Back to its GPS** reverts to it (the line under the picture says
  when the two are more than 1 km apart), and the
  **⌖ Restore GPS positions** button does it for all of them.
- Hand-placed locations and inclusion choices are saved in the browser
  **and** in the `.json` project, track by track (key: file name, size and
  date), and come back when you reopen the same folder. An edited or
  re-exported file (different date) is matched by its name. A reopened
  project flags with ⚠ the tracks whose folder needs reloading. The files
  themselves are never modified.
- **Out-and-back, loops**: when the track passes the same place again, a
  photo is near several passes. The pass chosen is the one that respects the
  chronological order of the shots (a later photo is further along the
  track), even if the GPX is not timestamped. The **⇄** button switches to
  the other pass, under the picture in the Photos & videos tab. This choice is saved. For a pin, the km
  field in the list picks the pass.
- **Detours** (a waterfall 2 km off the road…): an “off track” media item
  can be kept by hand; it is shown when the marker passes the nearest point
  of the track (“km 66.1 · detour 2.5 km”).
- A photo is attached to the active track if it is within the
  **Max. distance** (200 m by default); otherwise it is marked “off track”. **Keep**, **Strip only**
  and **Leave out** choose what is shown.

### Placing and moving media while watching

In the 🎬 Preview tab, a **lane above the scrub bar** shows every photo and
video at its moment (dashed: estimated from time; faded: strip only).

- **With the marker**: click a medium in the lane, or **⏱ Place while watching**
  under the picture in the Photos & videos tab. Then press **P** when the
  marker reaches the spot, paused or during playback. The next one in time is
  picked, so a series can be placed in a single playback.
- **Along time**: drag a medium in the lane. The km is shown while you drag
  and, when paused, the map follows. Clicking it goes there.
- **By dropping**: in the Photos & videos tab, drag a card onto the map.
- **⌘Z** undoes.

Adding, moving or removing a stop keeps the playhead at the same km, so
playback carries on from where it was.

**Every one of the day…**, at the top of the Photos & videos tab, keeps, leaves out or
puts in the strip every photo or every video of the track. Files with no
position are not added. **Undo** brings everything back.

### Placement by time

A photo or a video **without a location** (often lost when converting or
sharing it) is placed automatically from its time: from the GPX if the track is
timestamped, otherwise between the geotagged photos, up to 3 h before the first
or after the last. It behaves like any other — strip, stop, half screen — and
shows “≈ km” in the video and under its picture. **✓ Confirm the place** keeps the
position, 📍 or dragging its marker corrects it; until then the estimate is not saved but worked out again each time. Media
whose clock cannot be compared with the others (camera time against UTC) wait
for **Clock − UTC (h)**.

**The time of a video** comes from its shooting date (iPhone, cameras). Without
one, the date and time in the file name are used (`20260813_082744.MP4`), since
the plain creation date is often that of a copy. A camera left on the time of
home is brought to the clock of the photos of the day.

For what could not be estimated that way:


**🕒 Suggest positions from time** computes a location for photos without
GPS, without applying anything: they appear dotted, and each suggestion can
be accepted (✓) or rejected (✗), or all at once.

1. If a loaded track is **timestamped** and covers the photo’s time, the
   location comes from the GPX. The EXIF time has no time zone: it is
   converted to UTC using the EXIF time zone if there is one, otherwise with
   an offset calibrated automatically from photos that have a GPS time,
   otherwise with the **Clock − UTC (h)** field.
2. Otherwise, the location is **interpolated between the geotagged photos**
   of the active track, in proportion to time (same clock, no offset to
   know). Before the first or after the last geotagged photo, it is
   extrapolated at the average speed and flagged “to check”.

### Presentation in the video

- **Half screen** (default): the photo opens out of its thumbnail in the
  carousel (or out of its sphere on the map if it is not in the strip) and
  takes the **right half** of the frame. The map withdraws to the left half,
  stepping back a little, with the marker in the middle of it and the figures
  at the top; it stays sharp. The photo is shown whole: what its shape leaves free
  is filled with a blurred copy of itself, and the caption sits under it.
  Photos in the same group crossfade while the map holds still, then the last
  one returns to the strip. Settings and projects saved with Spotlight before
  this style existed switch to it when opened.
- **Spotlight**: the photo flies out of its sphere on the map up to
  a large centered view; the map blurs and darkens behind it, the indicators
  fade out; the photo slowly zooms in (Ken Burns). The caption (date,
  distance, video time) is placed **below** the image, on a dark
  plate: on one line under a wide image, on two centered lines under a narrow
  (portrait) image, never over the image. Photos in the same group follow
  one another with a crossfade, then the last one returns to its sphere.
- **Corner frame**: the photo in the top-right corner, like a print, with the
  caption below; the print keeps a minimum width so that a portrait photo has
  room for its caption (on two lines if needed).

- **Full screen**, chosen for one photo or video with its button in 📷 Photos &
  videos, whatever the style of the others: it opens until it fills the frame,
  with its caption at the bottom. A landscape picture loses what sticks out (a
  4:3 photo: some of its top and bottom); a portrait or square one is shown whole,
  on a blurred copy of itself. It can share a stop with others: they crossfade.

**Order inside a stop**: media shown at the same place form a group
(one stop, shown one after the other). In the Photos & videos tab, drag the cards of a stop to change
their order (the strip itself stays in chronological order). Without a chosen order, a group follows distance, then
date, then file name. The order is saved with the media (browser and
project).

In all cases, each selected photo has a sphere on the map at its location
and a dot on the minimap.

**Marker stop**: when reaching a photo or video, the marker brakes firmly
(≈ 0.8 s) and stops in place. It only moves on once the display is over:
per-photo duration elapsed, or video played to the end (or its edit),
including the photo’s fly-out and return. It then speeds up again smoothly.
Media very close to each other (less than 150 m, or less than one second of
travel apart) form a group: a single stop, at the first item, during which
they follow one another. The video gets longer accordingly. Untick
“Stop the marker during photos and videos” to have media shown without
stopping, while the marker keeps moving.

### Choosing, cropping and cutting (📷 Photos & videos tab)

The whole choice of a day in one place. On the left, one row per **stop** of the
video, then the **BestOf**, what is **only in the strip** and what is **left out**. **To sort**
stays at the top while the stops scroll under it; its **Photos** and **Videos** boxes
choose what it lists. **▲ Fold** leaves only its title, where a card can still be dropped.

- **Sort the day** (key **T**) shows all the files of the day in the order of time,
  with the chosen one in large. **Keep**, **Strip only**, **BestOf**, **Leave out**
  (keys **G**, **B**, **F**, **E**) decide, and the next file comes up at once. ← → go through the
  files; with ⇧ or ⌘, several are selected and decided together. **✓ Keep all**
  takes everything still waiting. **Stops of the video** shows the result.
- In a new day, photos **wait** for this choice before entering the video. Days saved
  before keep working as they did. **📁 Folder & positions** has a box to change it.
- The first *Strip only* turns the carousel on, since that is where it shows.
- **Drag** a card to change its order or its stop, or to move it to another
  zone. A file dropped into a stop far from where it was taken is placed at that
  stop.
- Stops carry the names of the **places** (pins and signs, road
  and direction signs aside) less than 3 km away, in the list. A place
  without a stop has its own row: drop a file there to stop at it.
- Click the **name of a stop** to change it: its place is renamed, or a new sign
  is added to the places when the stop has none of its own. The
  Places & roads tab shows the number of the stop in front of each place.
- **On the map**: click a stop or a photo to select it, drag a circle to move a
  photo, drop a card to place it (a file waiting in “To sort” also enters the
  video). **⤢ Larger map** hides the picture; the map also grows by itself while
  you place something. From afar, road badges and unused photos are hidden.
- **Light & colour** (photos): brightness, contrast, colour and warmth, seen at once
  on the large picture and kept when the slider is let go. *Hold: before* shows
  the photo as it was taken; double-click a slider to put it back to 0. With
  several photos selected, they all get the same settings. The preview, the
  strip, the BestOf and the exported video show the result; the file itself is
  never changed. An older version of the application ignores these settings, and
  loses them if it saves the project.
- **Full screen** (photos and videos of the film): at its stop, this one fills the
  whole frame instead of the right half (see *Presentation in the video*).
- **🏷 Labels** (videos of the film and of the BestOf): a name in a coloured box,
  joined by a line to someone or something that moves in the picture. Stop the
  video where the object is well seen and draw a frame around it, or click on it
  when it is tiny: the ring shows the size used, which the wheel or *Size of the
  object* changes beforehand, and a magnifier helps to aim. Then choose
  its two moments, from the picture shown, with *Appears here* and *Disappears
  here* (at first: from the frame to the end of the extract, 15 s at most), and
  press *Follow the object*: only that part is computed. In the list, a dot in the
  colour of its labels marks a video that has some. The names already used on any day
  are proposed with their colour: press one, then draw the frame. Typing a known name
  gives its colour too, and *Same colour for every …* evens it out over the whole project. The box itself is moved with the mouse. When the tip leaves the object, go to
  that moment and draw a frame around the object again: it is followed from there,
  and what comes before is adjusted. An object that grows, shrinks or turns is
  followed too, and the line keeps clear of it as it grows. A label belongs to one extract
  (to the whole video when there are none): only those of the chosen extract are
  listed, and it never goes beyond. Splitting an extract splits its labels; those of
  a removed extract are kept aside, and come back with it. When the object is lost (hidden, too small, out of the
  picture), the label stops there and a message says when. *Size of the object*
  sets the ring at the moment shown: it should just surround the object. Several
  labels can be shown at once. Everything is computed in the browser; an older
  version of the application ignores the labels, and loses them if it saves the
  project.
- **Crop** (photos and videos): pull the corners of the yellow frame or move it,
  then **Done** (Esc). The video and the strip show the cropped picture; the
  file is not modified.
- **Videos**: move the mouse along the bar to see the picture and hear the
  sound, click to stay there, leave the bar to come back. **I** / **O** set the
  start and the end of the extract, **,** and **.** move by 0.1 s, **S** splits
  the extract in two and **Delete** removes one: split twice, then remove the middle,
  to take a passage out. Between two extracts, choose the **transition**: hard cut,
  crossfade, slide, fade to black or white, blur. **▶ The edit** (**M**) plays the
  result, with the sound of the clip. **■ Stop** (**Space**) stops either. In the video, the marker stays stopped for the whole edit.
- **Zoom of the bar**: *Zoom on the extract* (**Z**) shows the chosen extract
  over the whole width, with finer pictures and sound, to set its ends or its
  labels precisely; **Z** again shows the whole video. The mouse wheel or a pinch
  over the bar zooms around the pointer, and a sideways scroll moves along.
  Below, the whole video stays visible: drag the frame to go elsewhere.
- **Duration** and **Caption** can be set for each photo.
- **⌘Z** undoes. Choices are kept in the browser at once, and in
  the project with 💾 Save.

**Photos kept elsewhere, shown by themselves**: write the folder’s path in
`other-photos.txt`, next to `serve.py` (one folder per line), and open the app
through `python3 serve.py`. The files of the day then appear in “To sort”.
They are read from their folder when needed, not copied when the day opens (a
photo without a small picture inside is read once to make it):
keep the server and the folder available until the export is over.

**＋ Other photos…** does the same without that file: it adds a folder kept elsewhere, with one subfolder per day
(`20260814`…). Only the files of the active track’s day are read; they wait in “To
sort” and are in the video only once chosen. The browser remembers the folder;
when it asks for access again, **↻ Reload** appears at the top of the tab. This
needs Chrome or Edge.

### BestOf

Photos and videos that have no place in the journey but deserve to be seen
*after* it. Optional, one per day; a day without one keeps the same film.

- Choose **BestOf** (key **F**) for a photo or a video, or drag it into the **★**
  row under the stops. It is then no longer in the film nor in the strip. A file
  without a position can be in it.
- The order is that of time until you drag a card; the order shown is then kept,
  and what is added later goes to the end.
- The name in the ★ row is the title shown first (“BestOf” if left empty), above
  the title of the day.
- Crop, duration, caption, extracts and sound work as elsewhere. Without a
  caption, the date and time are shown.
- A landscape picture fills the screen: a 4:3 photo loses some of its top and
  bottom (crop it to choose what stays). A portrait or square one is shown whole,
  on a blurred copy of itself.
- The music goes on until the end of the BestOf, which ends in a fade to black.

## Carousel (film strip)

A photo that opens costs time: the marker stops for it. Show three hundred
and the video never ends. The carousel is the other half: a vertical strip of
thumbnails down the right side that **costs nothing** — the marker never
slows for it — so everything can go past while only the chosen ones open. Turn it on with **🎞 Carousel** in the 🎨 Look tab.

**It scrolls up with the journey.** Each thumbnail reaches mid-height, at the
small notch on the right, exactly when the marker reaches its spot on the track; the
caption beside it gives the date and time, with the km below. Between two
photos the scroll follows a monotone cubic through those instants, so the
speed changes smoothly instead of snapping at each one, and it never runs
backwards. A photo that is **kept** is centred in the middle
of its own stop, so it slides to the middle and then opens up.

**Burst of photos at the same spot?** Asking the strip to put six thumbnails
at the centre within a tenth of a second would mean scrolling at thousands
of pixels a second. The strip is kept under a speed ceiling, set from the
pace of the whole strip, and the burst parades past centred on the moment of
the burst instead of flickering by. Everywhere else the timing is left
exactly as it is.

**Fixed width, free height.** Every thumbnail keeps its own shape — nothing
is cropped, portraits stay tall and panoramas stay flat. *Strip width* sets
how wide they are (200 px by default, of a 1,920 px frame) and *Side size*
how much smaller the ones away from the middle are. The panel with the
figures and the elevation profile stays clear of the strip.

**Choosing what goes in**: in the 📷 Photos & videos tab, **Keep** and
**Strip only** put a photo in the strip, **Leave out** takes it out. On track, a
photo is in the strip unless left out; off track, only if you choose it.
**All in the strip** and **None** (🎨 Look tab) apply to the whole track.
The choice is saved with the project and remembered by the browser.

Videos carry a small film logo, on their own poster frame. The line under the
buttons says what is in the strip, and why the rest is not. Thumbnails are
decoded in a sliding window around the playhead and released behind it, so
a folder of a thousand photos costs no more memory than a short one; they
are preloaded ahead during playback, like the map tiles, and awaited frame
by frame on export, so none is ever missing from the picture.

## Notes (travel journal)

Your own words for the stretches without photos, drawn like a travel
journal: handwritten ink (Caveat) on cream paper with torn edges and bits of
tape. Two styles, chosen per note:

- **Caption**: a paper strip near the bottom, while the marker keeps
  moving. For short remarks (“Cool morning, the road climbs through the
  larches”).
- **Story card**: the map blurs and dims, and a page of ruled notebook paper
  (red margin, title, text, km) fills the screen; **the marker stops** while
  it is read, then sets off again — like a photo stop.

**📝 Notes on screen**, in the ✍ Text & voice tab: put the playhead where the note belongs, then
**+ At playhead**; type an optional title and the text (line breaks are
kept), and pick the style. The reading time comes from the length of the
text (about 3 words per second for a caption, a little slower for a card);
type a duration to override it. ▸ jumps to the note.

Notes are tied to a km of the track, so they stay in place when the route
duration or the photos change. A caption that would fall on a photo stop or
a story card is moved just after it, and captions never overlap each other.
**⇥ Next gap** moves the playhead to the next stretch of at least 12 s with
no photo, clip or note on screen — the stretches worth filling. In the
🎵 Soundtrack tab, the video lane shows story cards (✎), captions (cream
strips) and those gaps (hatched).

Notes are saved in the project and follow the track if its GPX is updated.

## Soundtrack (🎵 Soundtrack tab)

Each track has its own music: a folder of audio files (mp3, m4a, aac, wav,
ogg, opus, flac), for example `music/20260816/` next to `photos/20260816/`.
**📁 Music folder** picks it; when a project is opened, it is found again
automatically (the folder recorded in the project, otherwise a folder named
after the GPX’s name or date that contains audio files — a folder under
`music/` or `audio/` wins). The track list shows 🎵 with the number of songs.

The settings and the playlist are in a column beside the video preview; under
it, the timeline takes the whole width:
- a **timeline**: time ruler, then the video — intro / route / outro,
  waypoints, photo and clip stops with their thumbnails — then the songs on
  two lanes, so that crossfades show as overlaps. Each song block shows its
  waveform (as you will hear it) and its volume envelope. Click or drag on
  the timeline to move the playhead; click a song to select it;
- the **playlist**: drag ≡ (or ▲ ▼) to change the order, untick a song to
  skip it, set its **volume** (0–150 %) and its **fade in / fade out** (s).
  “▶ 0:17” tells when it starts in the video, “not reached” when the video
  ends before it.

Overall settings, per track: **Volume** (master), **Crossfade** (overlap
between consecutive songs, faded out / in, 3 s by default), **End fade-out**
(the music fades out over the last seconds of the video, 3 s by default) and
**If too short**, for music shorter than the video:
- **Extend to the end** (default): the longest song is joined to itself, from
  one strong beat to another where the music sounds alike, with a very short
  fade. It keeps its real beginning, and its real ending falls at the end of
  the video. Red marks on the timeline show the joins. The length follows the
  video when it changes. If no join is possible, the playlist starts again.
- **Start again**: the playlist restarts with the crossfade.
- **Stop**: silence until the end.

A line under the playlist says whether the music covers the whole video, where
the joins are, and whether one of them deserves a listen.

The songs start with the video (intro included). Fades use equal-power
curves, so a crossfade keeps a steady loudness. In the preview, the
soundtrack plays with the picture (🔊 / 🔇 in the transport bar mutes it
without affecting the export); playback is clocked on the audio, so picture
and sound stay in sync, and both wait together if tiles are still loading.
Only the songs the video actually reaches are decoded.

**Sound of the clips**: what was recorded with the videos is heard in the
preview and in the film, over the extracts shown. *Clips* sets the overall
volume (0: silent) and each clip has its own in Photos & videos. The music goes
down a little under a clip, and a clip goes down under a comment. *Even out the
songs* gives every song about the same loudness.

The music is mixed into the exported MP4 as a 48 kHz stereo AAC track. The
order, volumes, fades and settings are saved in the project; the audio files
stay in their folder.

### Voice comments

Recorded comments (mp3, m4a, wav…) sit in their own folder per track, for
example `audio/20260816/` — **📁 Voice folder** under *Comments already recorded* in the ✍ Text & voice tab, or
found automatically when the project is opened (a folder named after the
track under `audio/`, `voice/`, `voix/`, `comments/`, `narration/`; music is
never taken from those folders, and comments never from `music/`).

- **Placing**: put the playhead where it should start and click **⤓ Here**.
  In 🎵 Soundtrack, drag a block of the **VOICE** lane to move it; ✕ takes it off the timeline, ▸ jumps
  to it. A new comment is not placed until you do so.
- **Anchoring**: each comment is tied to a km of the track plus an offset
  in seconds, so it stays at its place when the route duration, the photos
  or the notes change — including inside a photo stop, where the marker is
  still (tested: the offset from the start of the photo is kept to within
  10 ms whatever the duration).
- **Ducking**: while a comment plays, the music goes down automatically to
  **Music under voice** (25 % by default, i.e. −12 dB), over **Duck fade**
  seconds before the comment, and comes back up the same way afterwards.
  The music’s volume envelope on the timeline shows these dips.
- **Volumes**: **Voice**, in 🎵 Soundtrack, for all comments (up to 200 %), and a
  volume per comment in ✍ Text & voice.

Comments play in the preview and are mixed into the exported MP4 with the
music. Their placement, volumes and settings are saved in the project and
follow the track if its GPX is updated. The track list shows 🎙 with the
number of comments.

### Text & voice

The **✍ Text & voice** tab is for writing the narration and having
[fish.audio](https://fish.audio) speak it with your own cloned voice.

- **Connecting**: **Sign in with your fish.audio plan** opens a fish.audio
  window where you sign in and accept; speech then uses the credits of your
  Plus or Pro plan (1 credit per byte of text, through fish.audio’s official
  MCP server, which does not answer web pages: `serve.py` carries the requests,
  and neither keeps nor logs the sign-in). An API key works too, but the API has its own separate credit.
  Your voices appear in the **Voice** list; any other voice can be used through
  its ID. The connection is forgotten when the tab is closed, unless **Stay
  connected in this browser** is ticked; it is never written in the project.
- **Default voice**: VOIX DOCUMENTAIRE FR with the Drama 3 model, until you
  choose others in **Voice** and **Model** (`DEF` in `TextTab`, `src/voice.js`).
  The voice is found by its exact name; if it is missing, none is chosen for you.
- **Takes**: fish.audio returns one take per generation here, while its site
  makes two. **↻ Again** draws a new take, paid again; to use a take made on the
  site, download it and use **⇪ Import**.
- **Writing**: put the playhead where you want to speak and click
  **✚ Passage at the playhead**. A long text can be pasted into one passage,
  then **¶ Split** makes one passage per paragraph, one after the other. Cues
  in square brackets, such as `[break]` or `[whispering]`, are acted, not read.
- **Generating**: **🎙 Generate** for one passage, **Generate all** for those
  that are new or whose text or voice changed. Only the text is sent, and only
  at that moment. Generating again replaces the previous MP3.
- **Importing**: **⇪ Import** uses an MP3 you already have for a passage, made
  on the fish.audio site or recorded.
- **In the video**: each MP3 becomes a voice comment (see above), with the same
  timeline, volume, ducking and export. **⤓ Here** moves a passage to the
  playhead. A split passage that would overlap the previous one is moved after it.
- **Files**: the MP3s are written to the track’s voice folder, or
  `audio/<track>/` in the project folder. Without a project folder they wait in
  the browser and are written there on the first **💾 Save**. Deleting a
  passage leaves its MP3 file in the folder.

## Project

**One project = one folder**, for example:

```
replay/
├── full.gpxcine.json             (anywhere in the folder)
├── gpx/                          the original .gpx files (authoritative if they change)
├── photos/
│   ├── 20260815/                 photos and videos from 15 August
│   └── 20260816/
├── music/
│   ├── 20260815/                 the soundtrack of 15 August (mp3, m4a, wav…)
│   └── 20260816/
└── audio/
    ├── 20260815/                 recorded voice comments of 15 August
    └── 20260816/
```

- **📂 Open** (at the top): choose the project folder. The most
  recent `.gpxcine.json` file is opened, then each track’s photos/videos are
  **reloaded automatically**: from the folder recorded in the project,
  otherwise from the subfolder named after the GPX’s name or date
  (`20260816` ↔ `20260816.gpx`). A folder with no project but containing
  GPX files becomes a new project. You can also drag and drop the folder
  onto it.
- **Default folder**: the browser cannot target a path
  (`/Users/…/replay`) on its own, but it remembers the last project folder
  opened or saved, and **reopens it when the page loads** (its last saved
  state). If Chrome has not kept the access, click anywhere on the page and
  confirm; choosing “Allow on every visit” avoids both from then on. A
  **↻ Reopen “replay”** button does the same by hand, and 📂 Open starts in
  that folder.
  When Chrome has to ask for the access first, the empty preview says so: click
  it, or any tab, then choose “Allow on every visit”. Read access is enough to
  open. The folder is remembered per address: `localhost:5178` and
  `localhost:5179` each have their own.
- **Modified GPX files**: the `.gpx` files in the project folder
  (e.g. `replay/gpx/`) are authoritative. On opening, a track whose file has
  changed is updated: waypoints are moved onto the new track based on their
  location, start and finish go to the new ends, titles and settings are kept
  (subtitle and duration are recomputed if they were still at their default
  value). A new GPX in the folder is added to the project. Then save to keep
  the update.
- **💾 Save** (or ⌘S): writes directly to the project file; the first time,
  choose the folder to create it in. Media folders are stored in it as
  relative paths. The previous version stays beside it as `.gpxcine.json.bak`.
  A dot on the button means that something is not saved yet. If the file was
  changed meanwhile by another window, the app asks before replacing it, and
  if saving fails it says why and offers a copy to download.
- **Safety copy**: a few seconds after each change, the browser keeps a copy of
  the project. If the page closes before 💾 Save, the changes are put back the
  next time the project is opened, with a button to go back to the saved
  file. If the file has changed since, you choose between the two versions.
  Saving deletes the copy.
- **Removing a track** (×): asks first; a removed track is not picked up again
  from the folder. To have it back, drop its GPX file onto the page.
- **Missing sound file**: its settings and its place are kept until the file is
  back, or until **Forget it** is clicked under the list of songs or of comments.
  After a clean-up of the folder, **Remove all … from the project** does it for
  the whole day at once.
- Contents: GPX tracks, titles, subtitles, durations, waypoints (name,
  exact location, color), start/finish, settings, active track, and for each
  media item its hand-placed location, its inclusion choice and, for a video,
  its edit (segments, transitions, transition duration), plus each track’s
  roads, notes, soundtrack (music folder, order, volumes, fades, crossfade, end
  fade-out, what to do when too short), voice comments (folder, placement, volumes, ducking) and narration text. The photo, video and audio files themselves stay in their
  folders.
- Opening and saving to a folder require Chrome or Edge. Elsewhere: a `.json`
  file is opened, saving is done by download, and media folders must be
  chosen again (⚠ in the track list).

### Sending or moving a project

📤 Export tab, **Send or move the project**:

- **📦 Whole project in a .zip…** gathers in one file the project, its GPX
  tracks and the photos, videos, songs and voice recordings of every day,
  wherever they are kept on this computer (project folder, folders chosen
  elsewhere, “＋ Other photos…”, `other-photos.txt`). Two sizes are shown before
  anything is written:
  - *Everything*: also what is still to sort or left out. To move the project.
  - *What the film shows*: without the photos and videos left out or still to
    sort. The films are the same; positions worked out from the photos left out
    are written down.
- The zip is written straight to the disk, over 4 GB too, and needs as much free
  space as the size shown. Files that cannot be found are listed before, after,
  and in the `READ ME.txt` of the zip. Canceling leaves nothing.
- Not in it: the MP4 videos already exported, other files of the project folder,
  the fish.audio sign-in or key, and the paths of this computer.
- **To open it** (Chrome or Edge): drop the zip on the page, or **Open a project
  received…**, then choose a place: the app makes a new folder there, checks every
  file, and opens the project. Unzipping it by hand and choosing the folder with
  📂 Open works too. The photos of others are in
  `other-photos/<their folder>/<day>/` and are found without any setting.
- A zip can come from anyone: only the kinds of files a project is made of are
  taken, and nothing is written outside the new folder.

## Places

One list in the 📍 Places & roads tab, in the order of the route, from the
start to the finish. The number in front of a place is its stop in the video.

- **+ At playhead** adds a place where the red dot is; **🖈 On map** adds one at
  each click (Esc, or the button again, to finish). On a row, **📍** sets the
  place with one click and **▸** centers the map on it. Places are dragged on
  the map.
- **Start** and **Finish** are the first and last rows. If the GPX already
  contains a `<wpt>` at one end, its name is used. An empty name hides the
  marker; typing one brings it back. Their labels use the **Town** style.
- The list on each row says how the place shows: as a **sign**, or as a
  **Pin on track**. Changing it keeps the name and the place.

### Pins on the track

A pin is tied to a km, which can be typed in its row. When the marker passes
it, its name is shown in a banner and it lights up; it has a tick on the
elevation profile. The GPX’s `<wpt>` tags are imported as pins. With several
of them, a button turns them all into signs.

### Signs

Signs placed **anywhere** — a town, a road number, a shop, a summit, a
waterfall — whether or not they sit on the track. Each one has its text and
a **style**, picked from a list, after the road signs you see out there:

| Style | Look | For |
|---|---|---|
| **Town** | yellow, black text | a village, a town |
| **Road** | blue, white text | a road number |
| **Service** | green, white text | a shop, fuel, a guesthouse |
| **Viewpoint** | brown, white text | a viewpoint, a waterfall, a sight |
| **← Direction, → Direction** | yellow arrow, black text | the way to a place, “Askja 90 km” |
| **↗ Toward a road** | the same arrow, turned toward a point you choose | a crossroads |
| **Custom** | your two colors | anything else |

Picking a style sets the two color swatches, which you can then change
yourself (the style becomes “Custom”; a direction sign stays an arrow). A
direction sign points left or right **on the screen**, whatever the camera
heading. Click 🎯 in its row, then the road it shows on the map: it now points
toward that spot and turns with the camera, like a real sign at a crossroads,
its text never upside down. ← or → in the list goes back to a fixed arrow. A
direction sign never gives its name to a stop. The border always takes the text
color. An emoji typed in the text shows on the sign (⛽, ☕, 🏛…).

- In the video, the signs of the active track are shown for the whole clip,
  wherever the camera looks. They are drawn in screen space, so the text
  stays upright and readable whatever the camera heading (tested at two
  opposite headings), with a small post pointing at the exact spot.
- **Two signs close together never cover each other**: a sign that would
  overlap another is stacked above it and a stem, in its own color, links it
  to its spot. The position marker is treated the same way, so a sign never
  hides it (and stems are drawn under every sign).
- A **direction sign** stays close to the ground: it is fixed by its tail on a
  short post and goes off the way it points. The other signs move up above it.
- They fade out like the rest of the overlay behind a photo, under the title
  and on the end card. Signs of the other tracks are not drawn.

Places are saved in the project, per track.

## Roads

Below the minimap, a label shows the current road: the number on a sign
(color by prefix: A and N red, D yellow, E green, M royal blue, other
numbers blue), followed by the name. When the road changes, the old label
fades out as the new one appears. **Current road** checkbox in the 🎨 Look tab.

**Roads** band of the 📍 Places & roads tab:
- each row gives the road followed **from that km**, up to the next row.
  Put the playhead where the road changes, then
  **+ At playhead**: a row is created at that km, you just type the name.
  The km can be corrected by hand, ▸ moves the playhead to the start of the
  road;
- type `1 · Hringvegur` or `D902 · Col du Galibier`: what comes before the
  “·” is shown on the sign if it looks like a road number; otherwise the
  name is shown alone, with a road icon. An empty name shows nothing on that
  section (dirt track, off-road…);
- **🛣 Detect (OSM)** suggests the list from OpenStreetMap: the track is
  sent in chunks to the Overpass service (overpass-api.de), each point is
  matched to the nearest way running in the same direction, and sections
  shorter than 400 m (junctions, bridges) are smoothed out. Allow a few
  seconds per 10 km (≈ 20 s for 80 km). The result can then be freely
  edited.

Roads are specific to each track and saved in the project. If the GPX is
updated, each road start is moved based on its location.

Typing a new km in a row moves the view to the new spot right away: on the
map it recenters there and **keeps your zoom, heading and tilt**; in the
🎬 Preview tab it moves the playhead to that road instead. Same when a road is
placed with 📍.

**On the map** (📍 Places & roads tab): each road start is a small colored
badge with its number. Drag a badge to move the road along the track;
clicking it jumps to its row in the list. **🖈 On map** in the Roads band
arms placing: each click on the map adds a road
starting at the nearest point on the track (Esc, or the button again, to
finish). On a row, **📍** sets that road's start with one click on the map.

### Section colors

A road's color swatch sets the track color **from that km onwards**, up to
the next road that sets another one. A faded swatch means “inherited
color”: the previous section continues; ↺ goes back to it. The first
section takes the general color (🎨 Look tab). A road with no name
shows no badge, so it is also the way to change color without naming a
road.

The upcoming track (dotted) already takes the color of its sections. The
current section's color also applies to the position marker, the displayed
distance, the elevation profile fill, the true-heading triangle on the
compass rose and the minimap. It is saved in the `.json` project.

Colors used to be set on the waypoints; a project saved back then is
converted when it is opened (each colored waypoint becomes a nameless road
at the same km), so the video looks the same.

## Displayed figures

The figures and the elevation profile share one panel at the top, right of
the minimap. When a photo or a video takes the right half of the frame, the
panel narrows to stay in the left half.

During the journey: **distance**, **altitude**, **max altitude** reached so
far (and speed if the GPX is timestamped). On the end card: distance,
**max altitude**, duration.

**Elevation gain** is no longer shown by default: on a planned route
(gpx.studio, Komoot…), altitudes come from a terrain model that “sees” the
cliffs and embankments along the road, and the elevation gain is heavily
overestimated (on a 357 km drive through the Westfjords: from 3,200 to
4,800 m depending on smoothing). The **Show elevation gain** checkbox
(🎨 Look) brings it back, for a track recorded with an altimeter.

## Compass rose

A marine compass in the top-left corner shows the map orientation: the dial
rotates with it (the red N always points to true north), the fixed white
lubber line at the top and the heading shown below it (“NE · 042°”) give
the camera direction. A second triangle, in the current section’s color,
shows the **true heading** (direction of travel along the track): the gap
between the two triangles shows how much the smoothed camera differs from the road. It is part of the exported image; *Compass rose* checkbox
in 🎨 Look to hide it.

## Minimap

To the right of the compass rose, an **always north-up** thumbnail shows the
active track’s extent enlarged by 20%: basemap, full track, route covered so
far in each section’s color, current position and a cone showing the
camera direction. Other loaded tracks appear in gray if they pass through
the area. It appears when the title fades out and disappears for the final
view. *Minimap* checkbox in 🎨 Look.

## Notable settings

- **Active track width** (1 to 2.5×, default 1.5×): the followed track is
  drawn thicker than inactive tracks, which stay thin and gray.

- **Follow zoom / Pitch**: camera height and angle.
- **Marker position on screen**: places the current point lower or higher,
  hence more or less visibility “ahead”.
- **Look-ahead**: distance ahead used to compute the heading.
- **Heading smoothing** (m): geometric smoothing of the track direction.
- **Camera smoothness** (s): rotation inertia, applied in the animation’s
  time domain (zero-phase filter, so the camera does not lag behind the
  path).
- **Max rotation** (°/s): angular speed cap. This is the decisive setting
  on mountain switchbacks: on the test track, the raw heading of the track
  reaches 88 °/s while the camera stays at 25 °/s.

- **Marker freedom on screen** (%): lets the marker drift from the center
  (up to this fraction of the frame width). The camera then follows the
  average line of the route instead of every bend: in a series of hairpins,
  the map no longer sweeps from one edge to the other. 0% = marker always
  centered. On the test track, at 15% (default), camera acceleration is
  divided by 8.5 on average and by 19 at peak.

These settings depend on the route duration: the heading is
recomputed on every change, and stays fully deterministic so that the
frame-by-frame export is identical to the preview.
- **Pace**: constant speed, or following the GPX timestamps
  (stops are then visible).
- **3D terrain**: elevation from Terrarium tiles (Mapzen/AWS).
- **Terrain detail**: *Auto* uses soft relief north of 60°N (Iceland, Norway…)
  and fine relief elsewhere. In the far north the fine tiles mix two surveys
  about 65 m apart, which made the ground and the camera jump. *Fine* and
  *Soft* force one or the other.
- **Camera height**: the ground under the camera path is read ahead and
  smoothed over a second, so the picture no longer shakes with every bump.
- When a long track goes by too fast for the chosen zoom, the Camera settings
  suggest one that stays smooth.

## Export

- MP4 H.264, 1920×1080 or 4K (3840×2160, finer satellite tiles, about 2.5
  times the bit rate), 24/30/60 fps, 8 to 28 Mbps, with the soundtrack as
  a 48 kHz stereo AAC track (192 kbps) when the track has music.
- Deterministic rendering: each frame waits for tiles to be fully loaded,
  no blurry tiles or stutter. Export goes on at full speed in the background.
- **From** / **To** export only a part of the film, for example 1:30 to 2:15:
  type the moments, or put the playhead there and click **⤓ Here**. The part is
  shown above the timeline, and picture, music, comments and clips are the same
  as in the whole film. **Whole film** goes back to everything. The choice is
  not saved with the project.
- **Several days in a row**: tick the days (**Not exported** ticks those without a
  video, or changed since), choose the folder once, and each day gets its own MP4
  there. **Cancel** stops the series; the finished videos stay.
- A map tile that fails is asked for again. With no network, the export pauses
  and resumes by itself. If tiles stay missing, the moments are listed at the end.
- The computer is kept awake while the page is visible.
- **Preload tiles** (ticked by default): before rendering frames, the app
  runs through the camera path, lists the tiles each view will need and
  downloads them in parallel into an in-memory cache. The
  **⚡ Preload tiles** button does the same on demand.
- **During playback** (▶), the same pass runs in the background, up to
  20 s ahead of the playhead; upcoming photos and videos are also decoded in
  advance. If the network cannot keep up, playback pauses
  (“Loading tiles…”) until it is 2.5 s ahead, rather than showing a blurry
  map. On the test track, with a cold network: 12 times fewer missing tiles
  on screen.
- Measured on the test track: ~145 ms per frame without preloading,
  **~45–60 ms** with it. A 54 s video at 30 fps (1,620 frames) comes out in
  **1 min 41 s**, preloading included, instead of about 4 min 30 s.
- The cache holds up to 700 MB of tiles for the session (status shown below
  the button). The tiles are also **kept on the disk** by the browser, up to
  500 MB, so that a reload does not download the map again. The oldest ones
  leave first, and each is downloaded again after 30 days. **Clear the map**
  frees this space at once. Nothing of it goes into the project.
- Chrome, Edge: the file is chosen first and written as the film is made
  (~2 MB per second of video at 16 Mbps); canceling leaves nothing behind.
  Other browsers: it is assembled in memory, then downloaded.
- Browser without WebCodecs: falls back to real-time capture (WebM, or MP4 in Safari).

## Data sources

- Satellite basemap: Esri World Imagery (© Esri, Maxar, Earthstar Geographics)
- Topographic basemap: OpenTopoMap (© OpenStreetMap contributors)
- Terrain: Terrarium tiles (Tilezen / Mapzen, hosted by AWS)
- Rendering: MapLibre GL JS · MP4 muxing: mp4-muxer

Personal use: check these services’ terms of use for commercial or heavy
use.

## Files

- `index.html` — the page: its tabs, buttons and settings
- `src/` — the app itself, one file per subject, run in the order given at the
  end of `index.html`; `style.css` is its look. Keep it next to `index.html`
  and update both together
  - common ground: `base`, `language`, `track` (GPX, statistics)
  - the film: `tile-disk`, `map`, `camera`, `render`, `draw-figures`, `draw-signs`, `look`,
    `draw-media`, `draw-notes`, `bestof`, `export`
  - the project: `tracks`, `days`, `project` (what is saved), `folders`,
    `keep` (safety copies), `undo`, `share` (the project in a zip), `zip`
  - the tabs: `tabs`, `playback`, `places`, `photos`, `carousel`, `choose`,
    `photo-loading`, `other-photos`, `video-files`, `clips`, `soundtrack`,
    `soundtrack-tab`, `voice`, `interface` (what connects the buttons)
- `lib/` — the libraries it uses (map, photo data, MP4 writing); keep it next to
  `index.html`
- `lib/fr.js` — the French texts of the interface; a text missing there is shown
  in English
- `GPX Cinematic.command` — starts the app with a double-click
- `serve.py` — the local server; it only gives `index.html`, `src/` and `lib/`
- `connector/` — lets Claude drive the app (see its README)
- `tests/` — automatic tests: `node tests/run.mjs` (Node 22 and Chrome, about a
  minute, nothing to install; no file of yours is touched)
- `samples/photos/` — test photos geotagged along the tracks (including
  a group of 3 at Plan Lachat, one off track and one without GPS)
- `samples/` — adjoining test tracks: Télégraphe → Valloire, Valloire →
  Galibier, Galibier → Lautaret (to try loading a folder)
- `*.gpxcine.json` — saved projects (track + settings + waypoints)
