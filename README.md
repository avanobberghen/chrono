# Chrono

A training stopwatch for sports coaches, used on several phones at once and built to cope with weak mobile networks.

One coach stands at the start, others at split points or at the finish. A start tapped on one phone sets the stopwatch running on all the others. Each tap is saved on the phone with its exact time, then sent as soon as the network allows.

![The app in dark and light theme](docs/screenshot-themes.png)

## Features

- Sessions with a name and a date, a list of riders per session, duplication and archiving (in the session's **Setup** tab, with the list of riders).
- A club list of riders (with groups and categories, e.g. age classes) and a list of allowed coaches, managed by admins, with `.csv` import and export.
- Session types, chosen when the session is created and shown next to its name: **Course** offers the **Start**, **Split** and **Finish** posts; **Circuit** offers **Start/Finish** (laps) and **Split**; **Trial** goes straight to trial judging, without posts. Sessions created before version 1.10 have no type and offer every post; the type can be changed in **Setup > Riders, name and date**.
- Staggered and group starts, several riders on course at once, lap or finish chosen after the stop, DNF (did not finish).
- Results per rider: every run, best, average and slowest time, split and lap details, `.csv` export.
- Rankings and analysis for everyone or per category.
- Trial training: zones with gates worth 3, 5 or 10 points, penalties and a time limit, judged on a **Trial** post, with a trial ranking.
- PDF export of a session (ranking, charts, sectors, every run) to share with the riders, made on the phone, even offline.
- Analysis: every run on one time axis, gap to the session best, progress during the session, sectors with the ideal time, laps, speeds.
- Offline: taps are stored on the phone and synced later; phone clocks are aligned on the server clock.
- GPS tracks (`.gpx` or `.fit`, also `.gz`) after the session: the start, split and finish points are found on one rider's track, the course is measured, and other riders' tracks are cut into runs automatically.
- Result screens (TV, projector, Raspberry Pi) driven from **Admin > Live**: overall ranking, one category, every category in turn, latest finishes or a message, updated in real time; or a **display layout** that cuts the screen into zones (e.g. U15 boys next to U15 girls). Landscape or portrait screens. See "Result screens".
- Competition lock: an admin locks a session and the database then refuses every tap from the phones. See "Locking a session".
- Two layouts: one column with large buttons on a phone, with a profile button at the top right (administration, theme, language, sign-out); on a computer (window at least 960 pixels wide), a side menu with the app's name and logo at the top left, the sessions of today and later, the administration pages, and the profile at the bottom left (sign-out, language, version).
- Installable on the home screen, several languages, your own name, logo and colours.

## How it is built

| Part | Service | Cost |
|---|---|---|
| The app (static files) | GitHub Pages | Free |
| Accounts, data, realtime sync | Supabase (choose a region close to you) | Free plan |
| Your own address, e.g. `chrono.example.org` | Your domain registrar | Optional |

Riders' names and times are stored only in Supabase and are visible only to signed-in coaches. The GitHub repository holds the code and your settings, nothing else.

### Files

| File | Role |
|---|---|
| `config.js` | **Edit**: your Supabase project URL and publishable key |
| `settings.js` | **Edit**: app name, club name, logo, languages, colours |
| `logo.png`, `icon-*.png`, `apple-touch-icon.png` | Your logo and home-screen icons |
| `version.js` | App version: increase it after changing code (see "Updating") |
| `lang/*.js` | Translations, one file per language |
| `index.html`, `js/*.js`, `styles.css` | The app (see "The app's code" below) |
| `core.js` | Times and rankings, shared by the app and the result screen |
| `screen.html`, `screen.js` | The result screen for a TV or a Raspberry Pi |
| `sw.js`, `manifest.webmanifest` | Offline use, updates and home-screen install |
| `supabase/schema.sql` | Database set-up, run once in Supabase |
| `supabase/update-*.sql` | Database updates for installations made with an earlier version |
| `.github/workflows/keepalive.yml` | Keeps the free Supabase project from pausing |
| `.github/workflows/tests.yml`, `tests/` | Automatic tests, run by GitHub at every push (see "Tests") |
| `types.d.ts`, `jsconfig.json` | Types of the data, for the JSDoc comments and the type check (never loaded by the browser) |
| `docs/` | Screenshots for this README |

### The app's code

The app is written in plain JavaScript, without any build step: the browser runs the files as they are, so publishing a change is just a commit and a push. The code is split by subject in `js/`:

| File | Contents |
|---|---|
| `js/base.js` | Settings, local storage (`db`), translations (`t()`), theme, helpers, screen state (`ui`) |
| `js/log.js` | The event log: runs, lock rules, `emit()` to record a tap |
| `js/sync.js` | Sending and receiving data (Supabase), realtime, server clock, sign-in |
| `js/views.js` | Screens: sign-in, home, session, admin with the Live tab; Timing and Results tabs |
| `js/layouts.js` | Display layouts for the result screens: list and editor |
| `js/shell.js` | Computer layout: side menu and profile menu around the page |
| `js/trial.js` | Trial: zones, judging, results, trial analysis |
| `js/gps.js` | GPS tracks, course, maps |
| `js/pdf.js` | PDF export and the Export tab |
| `js/analysis.js` | The Analysis tab |
| `js/ui.js` | Pop-up sheets, rendering, messages, app updates |
| `js/actions.js` | What buttons and forms do, `.csv` import and export |
| `js/boot.js` | Start-up (loaded last) |

`core.js` holds the time and ranking rules, shared with the result screen and covered by the unit tests.

These are ordinary scripts, loaded in this order by `index.html`. They share one scope: a file can use what an earlier file declares, and a name must be declared only once (a test checks it). When you add a file: add it to `index.html` (before `boot.js`), to the list `OWN` in `sw.js`, and to `jsconfig.json`; the tests check the first two.

**Types.** The data (sessions, riders, taps, runs, screens…) is described in `types.d.ts`, and the main functions say in a JSDoc comment what they take and return, e.g. `/** @param {Session} s */`. Editors such as VS Code use them for completion and show mistakes as you type; `npx -p typescript@6 tsc -p jsconfig.json` checks every file (GitHub does it at every push). Nothing is compiled: the comments are ignored by the browser.

---


## Installation (30 to 45 minutes)

Everything is done in a web browser, ideally on a computer.

### Step 1: create the Supabase database

1. Create an account at https://supabase.com, then **New project**. Pick a region close to your users and note the database password it suggests (the app does not use it).
2. Open `supabase/schema.sql` from this repository and copy its whole content.
3. In Supabase: **SQL Editor > New query**, paste it.
4. **Still in the Supabase editor, just before running it**, go to the last lines and replace `admin@example.com` and `Admin Name` with your own email and name. You become the first admin. Do this only in Supabase, not in the file in your repository, so that your email never ends up on GitHub. (If you forget, no admin is created; edit and run the last lines again.)
5. Click **Run**. The expected result is "Success. No rows returned".
6. **Authentication > URL Configuration**:
   - Site URL: the address of your app, e.g. `https://chrono.example.org` (or `https://YOUR-USER.github.io/REPO/` without a custom domain).
   - Redirect URLs: add the same address followed by `**`.
7. **Email confirmation.** Supabase's built-in email service is meant for testing: it sends only a couple of emails per hour, and only to members of your Supabase team. Two options:
   - **Simple (recommended to start)**: on the **Authentication > Sign In / Providers** page, in the **User Signups** section at the top, keep **Allow new users to sign up** on and turn **Confirm email** off, then save. Coaches then create their password and sign in at once. Only addresses in the coach list can create an account, so add each coach to the list just before their first sign-in, and check on the Admin screen that they show "account created".
   - **Stricter**: keep **Confirm email** on and connect your own mail sender in **Authentication > Emails > SMTP Settings** (a mailbox from your web host works). This also enables "Forgot password".

   Supabase moves its settings around from time to time. If **Confirm email** is not where described, you can instead create each account yourself: **Authentication > Users > Add user > Create new user**, with **Auto Confirm User** ticked, after adding the address to the coach list.

### Step 2: connect the app to the database

1. In Supabase, **Project Settings > API Keys**: copy the **Publishable** key (it starts with `sb_publishable_`). If you see a "Create new API keys" button, click it first.
2. The project URL (`https://xxxx.supabase.co`, nothing after `.co`) is under **Project Settings > Data API**, or behind the **Connect** button.
3. Put both values in `config.js`.

The publishable key is designed to be visible in a web page. Never put the **secret** key in this repository.

### Step 3: publish the app on GitHub Pages

1. Create a GitHub account if needed, then a new **public** repository (GitHub Pages on a free account requires a public repository).
2. Upload all the files of this folder, keeping the folders (`lang`, `docs`, `supabase`, `.github`) and the `.nojekyll` file. On Mac and Windows, files starting with a dot are hidden: show hidden files first. With git: `git add . && git commit -m "First version" && git push`.
3. **Settings > Pages**: Source **Deploy from a branch**, branch `main`, folder `/ (root)`, **Save**. After a minute the app is at `https://YOUR-USER.github.io/REPO/`.

### Step 4 (optional): use your own address

1. In **Settings > Pages > Custom domain**, enter e.g. `chrono.example.org` and save. GitHub adds a `CNAME` file to the repository.
2. At your domain registrar, add a DNS record: type **CNAME**, name `chrono`, target `YOUR-USER.github.io.` (your GitHub user name, or organisation name if the repository belongs to one, followed by `.github.io` and a final dot; the repository name is not part of it).
3. Once **Settings > Pages** shows "DNS check successful", tick **Enforce HTTPS**.
4. Update the Site URL and Redirect URLs in Supabase (step 1, point 6).

### Step 5: first sign-in and lists

1. Open the app, tap **First sign-in**, enter the email you used in step 1 and choose a password.
2. **Admin > Riders**: add riders one by one, or import a `.csv` with columns `name ; group ; category` (group and category optional). Tap a rider's name to change it later. To change many riders at once (for example the categories at the start of a season), tap **Export a .csv**, edit the file in a spreadsheet such as Excel, and import it back: new names are added, and for names already in the list the group and category in the file replace the current ones. The file can be saved as UTF-8 or as Excel's default CSV encoding.
   ```
   name;group;category
   First Last;Group 1;U13
   First Last;Group 2;U15
   ```
3. **Admin > Coaches**: add each coach, or import a `.csv` with `name ; email ; role` (role = `admin` or `coach`). Each coach then taps **First sign-in** with that address.
4. On each phone, open the app and choose "Add to Home Screen" (browser menu on Android, Share button on iPhone).

### Quick check after installation

With two phones side by side:

- [ ] Create a session with two riders: it appears on the second phone.
- [ ] Post "Start" on one phone, "Finish" on the other: a start makes the stopwatch run on both.
- [ ] Turn on airplane mode on the start phone, start a rider, turn airplane mode off: the badge goes from "Offline · 1 waiting" to "Synced" and the rider appears running on the other phone.
- [ ] On GitHub, **Actions > Keep Supabase awake > Run workflow**: the run turns green.

---

## GPS tracks and analysis

Coaches time the runs by hand. A GPS track adds where those runs happened:

1. After the session, open the session's **GPS** tab and import a track as `.gpx` or `.fit` (Garmin, Wahoo and most bike computers and watches export `.fit`; Strava's "Export original" gives one of the two, sometimes compressed as `.gz`, which also works).
2. Choose who carried the device. The app looks at where that rider was at each timed start, split and finish, and takes the middle of those positions as the **start, split and finish points**. The course length and the length of each sector are measured along the track.
3. With these points known:
   - every rider gets **speeds** in the Analysis tab, from the course length and their times, even without a GPS;
   - **other tracks** imported for the same session are cut into runs by their passages near the start and finish points (within 20 m). Runs that are not in the results yet are listed with an **Add** button, which records them as if the coaches had timed them.

On a circuit (start and finish at the same place), lap length replaces course length and passages through the start line become laps.

**Device carried by someone who was not timed** (for example a coach who rode the course before or after the riders): the app cannot match the track with timed runs, so place the points by hand. In the GPS tab, open that track and tap **Place start/finish on this track**, then tap the track on the activity map at the start, then at the finish (at the same spot for a circuit), add splits if needed and **Save the points**. Lengths, sectors, profile, speeds and the PDF maps then work as with automatic detection, and other riders' tracks are cut into runs with these points. **Remove the points placed by hand** returns to automatic detection.

The **Timed course** part of the GPS tab shows the course alone, taken from the fastest timed run of the rider who carried the device: its start-to-finish length, climb and descent, and an elevation profile (altitude along the course, with the start, split and finish points). On the map, the timed course is drawn thicker than the rest of the activity.

**Map and navigation.** The GPS tab shows the tracks and the course points on a zoomable OpenStreetMap background (pinch or use the + and − buttons; **Enlarge map** gives it most of the screen). Tap a start, split or finish point, on the map or in the **Course points** list, to open it in Google Maps, Apple Maps, Waze, OpenStreetMap or another navigation app, or to copy its coordinates: handy to send a coach to the right spot next time. Without network, the app shows a simple drawing of the tracks instead; the points can still be opened in a navigation app.

Accuracy depends on the device: a passage is placed within about one second with one point per second, which is the usual recording setting. The coaches' times stay the reference; GPS runs are only added when you tap **Add**.

![Analysis tab](docs/screenshot-analysis.png)

The **Analysis** tab shows, from the finished runs of the session:

- **Every run**: each run as a dot on one time axis per rider, the best one filled, the average as a bar. Spread-out dots mean irregular riding.
- **Gap to the session best**, with each rider's average speed when the course length is known.
- **Progress during the session**: run times in order (higher is faster), the change from first to last run, and how much times vary.
- **Sectors** (when splits were taken): each rider's best time per sector, the best sector times highlighted, the **ideal** time (sum of the best sectors) and the **gain** if they were put together in one run.
- **Laps** (circuits): lap times in order, best lap and average.

---

## Frozen sessions and corrections

From the day after its date, a session is **frozen**: the Timing tab shows the times but no button, no start can be given and runs cannot be deleted. This protects the results once they have been shared.

On the day of the session, any coach can correct the results in the **Results** tab: each run has **Edit** (type the right time, e.g. `1:23.45`, for a Stop tapped too early or too late), **DNF** and **Delete**, and **Add a run** records a forgotten run with its time.

Afterwards, an **admin** can still correct them: in the **Results** tab, tap **Edit** to get the same buttons. Corrections are recorded like any tap, so they reach the other phones and can be undone. Tap **Finish corrections** when done; leaving the session also ends the mode.

The rule is applied by the app (coaches' phones refuse), not by the database. Times tapped on the day of the session but sent later because of a weak network are still accepted. An admin can change a session's date; coaches cannot once it is frozen.

## Locking a session (competition)

In the session's **Setup** tab, an admin can **Lock the session**. From then on the database itself refuses every new tap and every change to the session, from every phone, until an admin unlocks it. Use it during a competition, when the official results come from the paper sheets and Excel, so that nobody can change them from a phone (by mistake or on purpose).

- A locked session shows a red **Locked** tag; its Timing tab has no buttons and its results cannot be edited.
- Phones see the lock within a second or two. A tap made offline just before the lock is refused when the phone reconnects: the coach is told, and the tap is kept in the list of refused changes instead of blocking the other ones.
- Locking needs `supabase/update-1.12.sql` (see "Database updates").

## Result screens

A result screen is a page, `screen.html`, that shows a ranking in large type on a TV, a projector or a Raspberry Pi. What it shows is chosen in the app, in **Admin > Live**, and changes on the screen within a second or two.

### Set up a screen (once)

1. Run `supabase/update-1.12.sql` (see "Database updates").
2. Create an account for the screen, with the role `screen`: add its address to the allow-list in the Supabase SQL editor, then create the account in **Supabase > Authentication > Add user** (tick **Auto Confirm User**), as explained at the end of `update-1.12.sql`. Use an address that is not a coach's: an address has one role only. A screen account can only read the session on air; it cannot change anything.
3. In the app, **Admin > Live > Screens**, add a screen, e.g. identifier `ecran1`, name `TV at the bar`, and its orientation: **Landscape** or **Portrait** (a TV turned on its side).
4. On the device of the screen, open `https://<your address>/screen.html?ecran=ecran1` and sign in with the screen account. This is needed once: the device stays signed in.

### Choose what it shows

In **Admin > Live > Screens**, for each screen: the session, a display layout (see below) or a simple display, and **Put on air**. **Update** applies a change; **Cut the screen** shows the club logo.

| Display | Shows |
|---|---|
| Overall ranking | Every rider of the session: best time (timed sessions) or points, penalties and time (trial) |
| One category | The same, for the category chosen |
| Every category, in turn | One category after the other, every *Page change* seconds |
| Latest finishes | The last finished runs (or trial passages), newest first |
| Message only | The message, in very large type (e.g. lunch break) |

The optional **Message** is also shown as a banner above the ranking. Long rankings are split into pages of 11 rows that change every *Page change* seconds. A result less than 20 seconds old is highlighted.

If the competition PC has published an official ranking for the session (table `published_results`, see below), the screen shows it instead of the ranking computed from the taps, with the words "official ranking" at the bottom.

Signing in to the app with a screen account opens the result screen directly. `screen.html?logout` signs the screen out.

### Display layouts

A display layout cuts the screen into zones and says what each zone shows, so that one screen can show several rankings at once, e.g. U15 boys at the top and U15 girls below, with the latest finishes on the side. Layouts are made in **Admin > Live > Display layouts** (needs `supabase/update-1.15.sql`) and chosen per screen in **Screens**.

- **Orientation**: landscape or portrait. A layout can only be used on a screen of the same orientation.
- **Type of session**: course, circuit, trial, or any. A layout made for trial cannot be put on air with a timed session, and the other way round.
- **Zones**: **+ Column** adds a column to the right of the chosen zone (the height of the row), **+ Zone below** cuts the chosen column in two (so one column can have 2 zones and the next one 3), **+ Row** adds a row across the screen, e.g. for a message. Drag the bars between zones to change their size; **Even out sizes** makes them equal again. **Width**, **Height** and **Height in the column** (in %) set the size of the chosen zone exactly.
- **Fit the heights to the content** (on by default): on the screen, a zone with few riders shrinks and a zone with several pages grows, within its column and between rows. A logo or a message keeps the size drawn. Turn it off to keep the sizes exactly as drawn.
- **Title colour**: each ranking zone has its own colour for its title band (the club colour by default, or one of 12 colours), chosen with the zone; with several zones chosen, it applies to all of them.
- **Several zones at once**: Ctrl + click (⌘ + click on a Mac) adds a zone to the choice, or takes it out. Width, height, content, category and gender then apply to every chosen zone, **Delete** removes them all, and dragging a bar next to a chosen zone resizes the other chosen zones in proportion (e.g. choose the left zone of every row, then drag one bar: the whole left column gets wider).
- **What a zone shows**: a **ranking** or the **latest finishes**, for one category and/or one gender (or all), a **message**, or the club **logo with the time**. The title is optional: without one, the zone is named after what it shows (e.g. "U15 · Girls").
- **Preview**: once saved, **Open the preview** shows the layout with a session's results, in a new tab, without putting anything on air.

On the screen, each zone pages through its ranking by itself when it is too long, and narrow zones show fewer columns (position, name, best time or points). When the competition PC has published an official ranking, a zone shows the published table whose name is the zone's title or its category (e.g. `U15`, or `U15 F` / `U15 Girls` for a category and a gender). In local mode, `live.json` can carry a layout too (`"layout": { "orientation": …, "grid": … }`, the same format as the app saves).

The gender of each rider is set in **Admin > Riders** (when adding a rider, by tapping a name, or in the `.csv` file, fourth column: `F` or `M`).

### Screen theme

Each screen is **Dark** (default) or **Light**: choose it when adding the screen, or later on its card (**Screen theme**). Both use strong contrast (bold zone titles on a coloured band, rows in alternate shades, thick borders between zones) so that the results stay readable outdoors; light suits a sunny place, dark a hall or the evening. `&theme=light` or `&theme=dark` in the screen's link overrides it for that device.

**Colour of the zone titles**: the club colour by default, or one of 12 colours (blue, navy, teal, green, olive, orange, red, raspberry, violet, plum, slate, graphite), chosen per zone in the display layout. Each colour has a shade for dark screens and one for light screens, always with white text (contrast at least 4.9:1). Positions 1, 2 and 3 are shown as gold, silver and bronze medals.

### Text size

Each screen has a **Text size** (on its card, 70 % to 200 %, 100 % by default) for the results: rankings, zone titles, messages. Bigger text means fewer rows per page; the pages change by themselves. `&text=130` in the screen's link overrides it for that device. On a computer plugged into the screen (HDMI), the **+** and **−** keys make the text bigger or smaller on that computer only, and **0** goes back to the screen's setting.

### Portrait screens

A screen set to **Portrait** shows a layout made for an upright screen. How the picture reaches it depends on the device:

- **Monitor or TV turned in the system settings** (e.g. on a Mac: System Settings > Displays > Rotation 90°): the computer already sends an upright picture, so the page is drawn as it is.
- **TV turned on its side, fed a landscape picture** (a Raspberry Pi or a computer that does not know the TV is turned): the page turns itself a quarter turn so that it reads upright.

**Picture rotation** on the screen's card in **Admin > Live > Screens** decides: **Automatic** (default) turns the page only when the display reports a landscape picture for a portrait screen (or the other way round); **Never**, **Quarter turn right** and **Quarter turn left** force it, e.g. when the TV is turned the other way. `&rotate=left`, `right`, `none` or `auto` in the screen's link overrides the setting for that device. Automatic looks at the display, not at the window: a window that is not full screen is drawn as it is.

### Three ways to put it on a TV

- **HDMI cable from a computer**: open the screen page in a browser, full screen (F11, or double-click the page). The most reliable at a competition, and it also works without internet with the local mode below.
- **Chromecast**: open the screen page in Chrome on a computer and cast the tab. Practical at training; it needs a Wi-Fi network for the computer and the Chromecast.
- **Raspberry Pi in kiosk mode**: the Pi opens the screen page by itself when it starts. Raspberry Pi OS (with desktop), connected to Wi-Fi. Sign in once with a keyboard and a mouse, then add this line to `~/.config/labwc/autostart` (Raspberry Pi OS Bookworm; the browser command is `chromium` on the newest versions):

  ```
  chromium-browser --kiosk --noerrdialogs https://<your address>/screen.html?ecran=ecran1
  ```

  Do not use a private (incognito) window: the screen would have to sign in again at every start.

  The page keeps the display awake, hides the mouse pointer and, if the network drops, keeps showing the last ranking with a red dot in the corner.

### Local mode (no internet)

`screen.html?source=local` does not use Supabase at all: it reads a file `live.json` next to the page every 3 seconds. The competition PC serves a copy of the app's files with this file (e.g. `python -m http.server 8000` in that folder) and a computer or a Raspberry Pi on the same Wi-Fi opens `http://<PC address>:8000/screen.html?source=local`. Another file name: `&file=results.json`.

`live.json`, and the `payload` of the table `published_results`, use this format:

```json
{
  "title": "Club trial - official ranking",
  "updated": 1764400000000,
  "screen": { "view": "rotation", "category": "U13", "rotate_s": 10, "message": "Prize-giving at 4 pm" },
  "tables": [
    { "name": "U13", "columns": ["#", "Bib", "Name", "Club", "Points", "Pen."],
      "rows": [[1, 12, "Léo Martin", "CBC", 48, 2], [2, 7, "Emma Bernard", "VC Mulhouse", 45, 3]] }
  ]
}
```

`screen` is read in local mode only (in the cloud, **Admin > Live** decides). `view` is `general`, `category`, `rotation` or `message`. Columns whose cells are all numbers or times are aligned right; the first text column (the name) takes the free width.

## Abandons (DNF)

**DNF** (shown as *ABD* in French) is offered after **Stop**: at the **Start/Finish** post, with Lap and Finish; at the **Finish** post, use **DNF** on the run in Results. The run is closed without a time: it does not count in times, averages or rankings, but appears as "DNF" in the results, the `.csv` export and the PDF (a DNF column in the ranking; riders with only DNFs are listed at the end). The **Delete** button in Results works as for any run.

Taps are recorded without a confirmation message (no **Undo** pop-up, which got in the way of the next tap): a mistaken start, finish or trial passage is deleted or corrected in **Results**. No database change is needed.

## Categories

Each rider can have a **category**, typically an age class such as `U11`, `U13`, `U15` (any short text works; the field suggests the ones already used), and a **gender** (girl or boy). Set them when adding a rider, in the `.csv` import (third and fourth columns), or later by tapping the rider's name in **Admin > Riders**.

When riders of a session have categories:

- **Results**, **Analysis** and **Export** show a row of buttons (*All*, *U13*, *U15*…): pick one to rank and analyse that category only.
- With *All*, the Analysis tab adds a **By category** table (best and typical best time per category), and the PDF ranking gets a "rank in category" column.
- In a session's rider list, "+ All of U13" adds every rider of that category at once.

## Trial

For trial training, each session can have **trial zones**. In the session's **Setup** tab, add a zone, name it, and set its gates: tap a gate to switch between 3 (green), 5 (blue) and 10 (red) points, and use **+ Gate** / **− Gate** to change their number (6 by default). Each zone also has a maximum number of penalties (5 by default: the rider is stopped at the 5th) and a time allowed (2:00 by default).

To judge, create a session of type **Trial** (or, in a session without a type, choose the **Trial** post). Riders pass one at a time: tap **Passage** on a rider's row to open it, pick the zone, then **Start**.

- Tap a gate when it is cleared; tap again to clear it.
- **+** adds a penalty, **−** removes one entered by mistake.
- **Stop** stops the clock. You can still correct gates and penalties, then **Start** again, **Pause** (the rider fixes the bike and comes back later: tap **Resume** on the row), or **Finish**.
- When the time allowed runs out, or when the maximum number of penalties is reached, the clock stops as if you had tapped Stop, and the passage gets the full time allowed. Gates and penalties can still be corrected, then only **Finish** remains.
- **Finish** saves the passage and closes the row.

A passage in progress stays on the judging phone; it is shared with the other coaches when it is finished. In **Results**, the trial ranking adds up all passages of each rider: most points first, then fewest penalties, then the shortest total time. Each passage can be corrected (gates, penalties, time) or deleted.

The **Analysis** tab shows, for trial: the success rate of each gate (zone by zone, in the gate colours), a skill-and-speed chart (share of points scored against the share of the time allowed used, one dot per rider), a riders × gates grid (cleared out of attempts) and each rider's progress passage after passage. The PDF includes the trial ranking and, when **Analysis** is ticked, the same charts.

Trial needs two extra columns in the database. On an existing installation, run `supabase/update-1.9.sql` once in the Supabase SQL editor (new installations get them from `schema.sql`). Until then, the app shows a warning in the Setup tab and on the Trial post.

## Sharing results as a PDF

The **Export** tab of a session creates an A4 PDF, condensed onto a single page (a very large group, where text would become too small, goes over several pages instead) to send to the riders (or their parents) after training. It always contains the club logo and name, the session, a summary and the **ranking** (best, average, slowest time, gap, speed when a GPS track was imported). Tick what else to include:

- **Analysis statistics**: every run on one time axis, comparison by category, and per rider the progress during the session, best sectors and ideal time; laps on a circuit.
- **Maps**, side by side on an OpenStreetMap background (plain background without network): on the left the **timed course** alone (start to finish, or one lap), with its length, climb, descent, sector lengths and an **elevation profile**; on the right the **whole activity** recorded by the device(s), with the GPS recordings table below it.
- **GPS recordings**: for each imported `.fit` or `.gpx` file, total distance, duration and climb of the whole recording.
- **Run details** (off by default, takes more room): every run of every rider, in order, with splits. Pick a category first to make one PDF per age class.

**Share the PDF** opens the phone's share menu (WhatsApp, email, Messages…); **Download the PDF** saves it. The PDF is made on the phone itself, so this works without network too. It contains the riders' names and times: share it only with the group concerned.

The **Data** part of the tab exports every run as `.csv` (for a spreadsheet) or copies the ranking as text.

---

## Customise the app

### Name, logo and colours

Everything is in `settings.js`:

- `appName`: the title shown in the app (e.g. `'Chrono'`).
- `clubName`: shown under the title and on the sign-in screen. Use `''` to hide it.
- `logo`: the image file shown in the app. Replace `logo.png` with your own (a PNG with a transparent background works best).
- `mode`: `'auto'` follows each phone's light or dark setting, `'dark'` or `'light'` forces one.
- `dark` and `light`: the colours of each theme, as hex codes like `'#2A5684'`. Each colour is described in the file. Keep enough contrast between `bg` and `ink` (background and text) and between each button colour and `actInk` (text on timing buttons).

Changes to `settings.js` reach the phones by themselves; see "Updating".

### Background map

The GPS tab uses the standard OpenStreetMap map by default. Its tile servers are run by volunteers: the app follows their [tile usage policy](https://operations.osmfoundation.org/policies/tiles/) (attribution shown on the map, normal browser use), which is fine for a club. For heavier use, or another style, add a `map` entry to `settings.js` with any "slippy map" tile server whose terms allow it, for example:

```js
  map: {
    tiles: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',   // {z} zoom, {x} {y} tile position
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    maxZoom: 19
  },
```

Keep the attribution the tile provider asks for.

Three things live in other files because the phone reads them before the app starts:

- **Home-screen icons**: replace `icon-192.png` (192×192), `icon-512.png` (512×512), `icon-maskable-512.png` (512×512, logo within the central 80%, since Android crops the corners) and `apple-touch-icon.png` (180×180).
- **Name under the home-screen icon**: `name` and `short_name` in `manifest.webmanifest`.
- **Top bar colour while loading**: `theme_color` and `background_color` in `manifest.webmanifest`, and `theme-color` in `index.html`. Use the `bg` colour of your theme.

### Language

In `settings.js`:

- `languages`: the languages offered, e.g. `['en', 'fr']`. Each one is a file in the `lang/` folder. The first one is used when nothing else matches.
- `language`: `'auto'` uses the phone's language when it is in the list, or set one code to force it, e.g. `'fr'`.

Each user can also change language at the bottom of the home and sign-in screens; that choice is remembered on their phone.

### Add a language

1. Copy `lang/en.js` to `lang/xx.js`, where `xx` is the two-letter language code (`de`, `it`, `es`, `nl`…).
2. In the new file, change `self.CHRONO_LANGS.en` to `self.CHRONO_LANGS.xx`, set `_name` (shown in the language menu, e.g. `'Deutsch'`) and `_locale` (for dates and numbers, e.g. `'de-DE'`).
3. Translate the text on the right of each line. Keep the `{placeholders}` as they are. Lines like `{ one: '…', other: '…' }` hold the singular and plural forms. The few lines written as small functions (`ordinal`, `toast.ridersImported`) can be adapted or left in English.
4. Add `'xx'` to `languages` in `settings.js`, and increase `version.js`.

A missing line falls back to English, so a partial translation still works.

---

## Updating

### How phones get a new version

The app installed on a phone keeps a copy of its files so it works without network. Every time it is opened (or brought back to the foreground) with a connection, it checks for a new version in the background. When one is found, a banner appears: **"A new version of the app is ready" · Reload**. Tapping **Reload** switches to it. Times already recorded are never lost: they are saved on the phone before anything else.

There is also a **Check for updates** link at the bottom of the home screen, and the current version number is shown next to it.

So there is nothing special to do on the phones: open the app, wait a few seconds, tap **Reload**. If the banner does not appear, closing the app completely and opening it again also works.

### Database updates

Some versions need a change in the database. They come with a file in `supabase/`, named after the version, to run once in **Supabase > SQL Editor** (paste, then **Run**; running it twice does no harm):

| Version | File | What it adds |
|---|---|---|
| 1.4 | `supabase/update-1.4.sql` | Rider categories |
| 1.9 | `supabase/update-1.9.sql` | Trial zones and passages |
| 1.10 | `supabase/update-1.10.sql` | Session type (course, circuit, trial) |
| 1.12 | `supabase/update-1.12.sql` | Live result screens, session lock, Screen and Sync accounts (prepares the Live menu) |
| 1.15 | `supabase/update-1.15.sql` | Riders' gender, display layouts, screen orientation |

Until it is run, the app keeps working but the new data is not saved (categories, trial, session type), and the app shows a reminder. New installations do not need these files: `schema.sql` already includes everything.

### What to do after changing files

- **`settings.js` or `config.js`**: just publish (commit and push). Phones detect the change themselves.
- **Anything else** (a file in `js/`, `core.js`, `screen.js`, `styles.css`, `index.html`, a file in `lang/`, the logo): also increase the number in `version.js`, e.g. `'1.1.0'` to `'1.1.1'`, then publish. Without this, phones keep the previous version until their copy refreshes on its own.

GitHub Pages takes about a minute to publish, and may serve the previous files for a few more minutes.

---

## Tests

GitHub runs the tests at every push (`.github/workflows/tests.yml`). The result is in the **Actions** tab of the repository, and a red cross next to a commit means a test failed (GitHub also sends an email). A failed test does not stop GitHub Pages from publishing: check the result before telling the coaches to reload.

| Tests | What they check | Run them yourself |
|---|---|---|
| `tests/unit/` | Times and rankings (`core.js`): undo, DNF, laps, trial corrections and ties, time format | `node --test tests/unit/*.test.js` (Node 18 or later, nothing to install) |
| `tests/db/` | Database access rules, role by role: e.g. no tap in a locked session, a screen account changes nothing, an older ranking cannot replace a newer one. Also that `schema.sql` and the updates can be run again | `bash tests/db/run.sh` with a PostgreSQL server (it creates a database `chrono_test`) |
| Types | Every JavaScript file against `types.d.ts` and the JSDoc comments | `npx -p typescript@6 tsc -p jsconfig.json` (downloads TypeScript the first time) |
| `tests/e2e/` | The app and the result screen in a real browser, with a simulated Supabase: Live tab, locking, refused taps, every display of the screen, offline, local mode | Once: `cd tests && npm install && npx playwright install chromium`; then `npm run e2e` (`SHOTS=1 npm run e2e` saves screenshots in `tests/e2e/shots`) |

When you change how times or rankings are computed, add a case to `tests/unit/core.test.js`; when you change an access rule in the SQL, add a line to `tests/db/run.sh`. The test files only hold invented names.

## Good to know

- **Free Supabase plan pausing**: a free project is paused after 7 days without activity, and can be restored from the dashboard for 90 days. The `keepalive.yml` job calls the database twice a week to prevent this. GitHub may disable that job after long periods without commits to the repository; it emails you and one click re-enables it.
- **Backups**: the free plan has none. Export important results to `.csv`.
- **Forgot password**: works only with your own mail sender (step 1, point 7). Otherwise delete the user in Supabase (**Authentication > Users**) and ask the coach to do **First sign-in** again.
- **Removing a coach**: Admin > Coaches > Remove. Their access to the data stops at once.
- **Removing a rider**: they disappear from selection lists; their past times stay readable.
- **Personal data**: the database holds names of young riders. Choose a Supabase region suited to your country's rules, keep the coach list to the people who need it, and inform families according to your club's practice.
- **Timing accuracy**: the time kept is the moment the finger touches the screen, with phone clocks aligned on the server clock at each connection. The limit is the coach's reaction time, typically one or two tenths of a second: fine for training, not for official results.
- **Troubleshooting**: "not connected to its database" means `config.js` still has the example values or a wrong URL. A refused "First sign-in" means the address is not in the coach list, or is spelled differently.
