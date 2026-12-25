# Ultimate REA Playbook — cloning a desktop design tool (Windows)

Worked recipes from the Rive clone build (Dec 2026). Each recipe is written so it can be lifted into
Ultimate REA as a stock capability. Paths are relative to `D:\Rive clone` unless absolute.

Status key: [DONE] verified here - [GAP] not in Ultimate REA yet - [WIP] manual for now

---

## R1. Acquire the official toolchain (desktop app + CLI)  [DONE]

**Why:** the real application and the vendor's own CLI are the ground truth an agent must clone against.
Never design a "clone" from memory when the original can be installed and inspected.

### 1a. Desktop app (Windows MSIX)

```powershell
# 1. Check size / reachability first (cheap HEAD)
curl.exe -sI https://releases.rive.app/windows/latest/rive_editor.msix | Select-String 'HTTP/|content-length'

# 2. Download in the background (87 MB) into a reference folder kept out of the app source tree
curl.exe -L --retry 3 --retry-delay 2 -s -o reference\rive-desktop\rive_editor.msix <url>

# 3. Install for the current user (no admin needed for signed MSIX)
Add-AppxPackage -Path reference\rive-desktop\rive_editor.msix
Get-AppxPackage -Name 'com.flutter.riveeditor' | Select Name, Version, PackageFamilyName, InstallLocation

# 4. Find the AUMID and launch
$m = Get-AppxPackage -Name 'com.flutter.riveeditor' | Get-AppxPackageManifest
$aumid = "$((Get-AppxPackage -Name 'com.flutter.riveeditor').PackageFamilyName)!$($m.Package.Applications.Application.Id)"
Start-Process "shell:AppsFolder\$aumid"
Get-Process Rive | Select ProcessName, Id, MainWindowTitle
```

Result here: `com.flutter.riveeditor 1.9.1325.7314`, InstallLocation
`C:\Program Files\WindowsApps\com.flutter.riveeditor_1.9.1325.7314_x64__g2vzrvmhnrrvc` (338 files, 202 MB).

**Inspectable bundle contents** (the clone's reference library):
- `rive_native.dll` (43 MB) - the real C++ runtime.
- `data\app.so` (42 MB) - Flutter AOT snapshot of the editor UI.
- `data\flutter_assets\assets\` - editor's own `.riv` assets (`trays\core.riv`, `animations\dragon_v2.riv`), fonts.
- `wamrc.exe` (42 MB) - WebAssembly AOT compiler shipped with the editor.

Launching from `shell:AppsFolder\...` works without focus; the window is created behind the current
foreground window. First screen is the Rive login (account required to reach the editor proper) -
**do not ask for credentials in chat**; the user signs in on the real window when deep UI access is needed.

**Ultimate REA gap:** no stock "acquire + install Windows app" recipe. Add as a provider:
`acquire_windows_app { url, kind: msix|exe|zip, verify: sha256?, autostart? }` returning install location,
AUMID, manifest identity and bundle inventory.

### 1b. Vendor CLI (official scene compiler / oracle)

```powershell
Invoke-WebRequest -UseBasicParsing https://releases.rive.app/cli/install.ps1 -OutFile reference\rive-cli-install.ps1
# read the installer first: it downloads a tarball from releases.rive.app/cli, SHA-256 checks it, extracts rive.exe to ~\.rive\bin
powershell -NoProfile -ExecutionPolicy Bypass -File reference\rive-cli-install.ps1
& "$env:USERPROFILE\.rive\bin\rive.exe" --version      # rive 1.16.0
```

Where the knowledge lives after install (readable offline, no login):

| Path | What |
| --- | --- |
| `~\.rive\versions\1.16.0\docs\*.md` | 30 topics: workflow, format, transforms, drawing, easing, rigging, state-machines, data, assets, text, layout, gpu, luau, animascript, publishing... |
| `~\.rive\versions\1.16.0\samples\<name>\` | 29 runnable projects (`scene.rml`, assets, `rive.yaml`) |
| `rive docs --list`, `rive docs <topic>`, `rive docs --search <text>` | same docs through the binary |
| `rive schema --list`, `rive schema <Type> --json`, `--animatable`, `--bindable`, `--all` | the real object/property model |
| `rive samples --path`, `rive samples` (list) | sample locations and one-line descriptions |
| `rive create <dir>` then `rive <dir> --verify` / `rive inspect` / `rive --screenshot` | compile + inspect + headless screenshot oracle |

Notes:
- The CLI tells agents: "write and edit `.rml` files directly, never generate them with a script" - each
  regeneration drops ids and edits made in the Rive Editor. For the clone this means: **direct text
  editing and stable ids are part of the spec**, not an implementation detail.
- `rive docs --path` prints the usage-analytics notice on stderr before the answer; strip stderr noise
  when capturing paths (`2>$null` or read after the notice text).
- CLI analytics can be disabled: `rive analytics off`.

**Ultimate REA gap:** add an "oracle extraction" provider: `extract_vendor_oracle { cli, outDir }` that runs
`docs --list`, `samples`, `schema --list --json`, copies docs/samples into the workspace, and emits a
capability index (heading tree per doc) that tasks and plans can reference.

---

## R2. Capture a Windows desktop window without stealing focus  [DONE]

Two tools, in order of preference:

- **Ultimate REA `capture-desktop-application --executable <path.exe>`** - the D:\REA local tree (7.1.0 +
  uncommitted Windows work, dist built 2026-12-24 22:39) now has a real Windows provider; recipe R2b.
  (The npm `rea` 7.2.0 package is still Linux/X11 only, and `--desktop-entry` is refused on Windows in
  favour of `--executable`.)
- **`rea\win-shot.ps1`** - standalone window grab, used by the driver above for pixels (below). `-Mode
  print` (PrintWindow) returns a blank frame for Flutter; `-Mode screen` raises the window briefly and
  works.

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File rea\win-shot.ps1 -ProcessName Rive -Out rea\captures\desktop\rive-launch.png
# mode=print window 'Rive' rect=(106,30) 1707x960 distinct_sample_colours=135 -> ...
```

What matters (learned the hard way):
1. **Do not start with `Graphics.CopyFromScreen`.** It grabs whatever is visually on top; the first
   attempt captured the chat window instead of Rive, because the launched app opened behind it and
   `SetForegroundWindow` is refused for non-foreground processes.
2. **Use `PrintWindow(hwnd, hdc, 2)`** - flag `PW_RENDERFULLCONTENT` (2) is required for Flutter /
   Chromium / DirectComposition surfaces; flag 0 returns an empty frame for them. `pinvoke` is in the
   script; `SetProcessDPIAware()` keeps pixel sizes honest.
3. **Blank detection:** sample a 16x16 grid and count distinct ARGB values. 1-2 colours = blank =>
   exit code 4. Real editor login screen: 135 distinct colours. Do not trust "screenshot saved".
4. **Fallback:** `-Mode screen` raises with `HWND_TOPMOST` + `SetWindowPos`, sleeps 700 ms, grabs the
   rect, then restores `HWND_NOTOPMOST`.
5. Find windows by `Get-Process -Name <exe> | Where MainWindowHandle -ne 0` plus optional title regex.

**Ultimate REA gap (the Linux provider's Windows sibling):**
- `capture_windows_app { process | aumid | exe, mode: print|screen }` -> PNG + rect + blank check + window title.
- Interaction layer for "use the app like a human": UI Automation tree (`UIAutomationClient` /
  FlaUI), `SendInput` mouse/keys, UI-level waits. Not built here yet.
- For Flutter apps specifically there is no UIA tree; either drive by pixels + keyboard shortcuts, or
  inspect the bundle (see R1) plus the app's own MCP server (Rive desktop exposes an MCP server on
  Windows/macOS when signed in - see rive.app/docs/editor/ai/mcp).

### R2b. Real Windows capture through Ultimate REA (`capture-desktop-application --executable`)  [DONE - signed-in editor reached]

Driver: `rea\tools\rea-desktop-capture.mjs`. It wraps the Ultimate REA command, owns its stdin/stdout,
reads progress, can drive the app's window and grab screenshots at chosen moments, then summarises the
capture (and you ingest it with `stock ingest`).

```powershell
# 0. Rive is single-instance and REA only tracks windows of the process IT launches: close any running Rive.
Get-Process Rive -ErrorAction SilentlyContinue | Stop-Process -Force
# 1. Capture + drive the real signed-in editor. A capture directory must not exist yet.
#    --userProfile <dir>    launch REA's child with another Windows profile (USERPROFILE/HOME/APPDATA/LOCALAPPDATA).
#                           Required here: our shell runs under a CLONED AppCloner profile (see "Why the first
#                           attempts only reached the login wall") - the real signed-in profile is C:\Users\DELL.
#    --settle/--hold/--grace  ms after window_open (settle = when the automatic checkpoint is sent).
#    --maxDuration <s>      REA --max-duration-seconds; the driver hard-kills at maxDuration + 30 s.
#    --do "<ms>:<action>[:args]|..."  input steps relative to window_open, run through rea\win-input.ps1 with
#                           WINDOW-RELATIVE pixels (window rect (106,30) 1707x960): click:x:y, dblclick:x:y,
#                           rclick:x:y, move:x:y, drag:x1:y1:x2:y2, key:SENDKEYS, type:TEXT, shot:<file>[:mode],
#                           checkpoint:<name>.
#    --shots "<ms>:<file>[:mode]|..."  extra screenshots relative to window_open.
#    --statePath / --exclude           '|'-separated lists (state paths relative to the host profile root).
node rea\tools\rea-desktop-capture.mjs --exe "C:\Program Files\WindowsApps\com.flutter.riveeditor_1.9.1325.7314_x64__g2vzrvmhnrrvc\Rive.exe" `
  --out rea\captures\desktop-rea-signedin-04-editor --userProfile C:\Users\DELL `
  --settle 19500 --hold 2500 --grace 45000 --maxDuration 260 `
  --do "5000:click:1643:74|9500:shot:rea\captures\desktop\rea-signedin-04-modal.png:screen|10000:click:1103:701|18000:shot:rea\captures\desktop\rea-signedin-04-editor.png:screen"
# -> capture.json + .log + .summary.txt (~93 s; the PNGs show the AI modal, then the Untitled editor)
node D:\REA\ultimate\cli.mjs stock ingest rea\captures\desktop-rea-signedin-04-editor\capture.json
```

Captures taken this way (all ingested; `rea\captures\desktop-rea-signedin-*`):

| capture | input steps | what the window showed | evidence id |
| --- | --- | --- | --- |
| `desktop-rea-signedin-01` | none (59 s) | **signed-in Home**: "Ryan Datta", Recents (Untitled), Learn Rive cards, BETA 0.9.1325 (`rea-signedin-01-d.png`) | `ev_481f7cfa14d3f58488fa155e08de5b80908d70d581dd1d699a83de19576b41ac` |
| `desktop-rea-signedin-03-editor` | New File, Create blank (clicks BEFORE the window raise fix) | stayed on Home - control run showing synthetic clicks land on whatever is on top | `ev_ef2b319f11715384d51caf03be135e0dbbd37abab87d7ed55eba9ed0199ea8d1` |
| `desktop-rea-signedin-04-editor` | New File (1643,74) at +5 s, Create blank (1103,701) at +10 s (93 s) | AI modal "Describe what you want to make", then the **real editor**: tab "Untitled", toolbar, Hierarchy / Stage / Inspector, "Create an artboard to get started", 500x500, "Compiled in 6.2ms" (`rea-signedin-04-modal.png`, `rea-signedin-04-editor.png`) | `ev_70f7c02ef3af3a448470aeb698a4b6cd9d740c864efc1fc41e868bf48bafb066` |

What the capture gives for the MSIX Rive editor (capture 01 / 04):
- host `win32/x64`, `home: C:\Users\DELL`, `user: DELL`;
- executable detected as MSIX `{kind:"msix", name:"com.flutter.riveeditor", version:"1.9.1325.7314",
  architecture:"x64"}`; the exe must be started by path - see gap 4 below for package identity;
- `application.state_directories: [{path: "C:\Users\DELL\AppData\Local\Packages\com.flutter.riveeditor_g2vzrvmhnrrvc",
  exists_at_start: true}]` and `state.content_roots` lists the editor's own data dirs under the real profile;
- window `{class:"FLUTTER_RUNNER_WIN32_WINDOW", instance:"rive.exe", first_window_ms ≈ 2735}` (no title text
  of controls - Flutter draws its own UI);
- launch pid and children (`processes[]` with `started_by_capture`), `end_reason: "stop_requested"`,
  `cleanup.verified: true` - the launched Rive is closed again at the end;
- the 80000-entry profile walk sees **0 changed files** during Home browsing and blank-file creation
  (the editor's writes in that range are caches/telemetry, or land in LocalLow - see `limitations`).

Under the hood the driver runs `node D:\REA\scripts\rea.mjs capture-desktop-application --executable <exe>
--output <dir> --max-duration-seconds <s> --max-entries 80000 --max-file-bytes 33554432
--max-content-bytes 268435456 [--state-path <p>]... [--exclude <glob>]... [--argument <appArg>]...
--format json`, with `USERPROFILE/HOME/APPDATA/LOCALAPPDATA` overridden when `--userProfile` is given
(`D:\REA\dist\desktop\WindowsDesktopSession.js`: `defaultLaunch` spawns the exe as an owned child with
`hostEnvironment = applicationEnvironment(plan.environment)`, i.e. the caller's env minus `AGENTENV_*` - so
the override reaches Rive). It talks to the process over stdin: `checkpoint <name>`, an empty line
(auto-named), `stop` (also EOF). Progress arrives on stderr as JSON lines
`{"rea_progress":{...event:{kind:"window_open"|"checkpoint"|...}}}`. `capture.json` is written only after the
final `exit` checkpoint (after `stop`), so the driver must not be killed early.

**Why the first attempts only reached the login wall (root cause, fixed).** Our shell runs under the
AppCloner cloned profile (`USERPROFILE=...\AppCloner\profiles\9f412e4385a4\Home`), and REA's Windows session
hands its own environment to the launched exe. Rive therefore started with an *empty* profile: its predicted
state dir under the cloned profile never appeared, it asked for `Roaming\Rive Inc\Rive` (creation failed ->
error screen), and after pre-creating dirs it sat on "LOADING RIVE" / the login wall. The real signed-in
session lives in the real profile (`C:\Users\DELL\AppData\Local\Packages\com.flutter.riveeditor_g2vzrvmhnrrvc\
LocalCache\Roaming\Rive Inc\Rive\shared_preferences.json`). `--userProfile C:\Users\DELL` fixes it.

Lessons (reusable, fold into Ultimate REA):
1. **Single instance.** Close any running Rive before the capture; REA tracks only windows of the process it
   launched (`runningApplicationWindows` / pid + descendants). A second launch would hand off to the existing
   instance and the capture would watch an empty process.
2. **The captured window opens behind other windows.** `SetForegroundWindow` from a background process is
   refused and synthetic mouse input goes to whatever is on top at the screen point. `rea\win-input.ps1` now
   raises the window with `SetWindowPos(HWND_TOPMOST)` for the input and drops back afterwards (same trick as
   `win-shot.ps1 -Mode screen`). Capture 03 (no raise) = clicks lost, stayed on Home; capture 04 = the same
   clicks with the raise = AI modal + editor.
3. **Flutter has no UIA tree -> drive by pixels.** Window-relative coordinates (rect (106,30) 1707x960):
   Home is ready ~2.5 s after `window_open`; "New File" at (1643, 74); the AI modal opens ~4 s later with
   "Create blank" at (1103, 701); the editor is up ~7 s after that. Add ~2 s slack per step.
4. **The real-profile walk is slow.** Each checkpoint re-walks the profile up to 80000 entries (10-35 s);
   keep checkpoints few (the automatic one at `settle`, then `stop`, then `exit`) and give `--maxDuration`
   240-260. Capture 02 used extra `--do checkpoint:...` steps and was hard-killed before writing capture.json.
5. **Screenshot mode.** `win-shot.ps1 -Mode print` is blank for Flutter; `-Mode screen` works. Its
   blank-detector heuristic (distinct sample colours) false-alarms on flat dark UI (e.g. 13 distinct colours
   in the real editor) - an exit code 4 there is not proof of a blank capture.
6. **Ingest works as-is:** `stock ingest capture.json` returned `appended: true` for 01, 03 and 04
   (`document_truncated: true` in the stock document).

Earlier captures `desktop-rive-01..05` (cloned profile, before the fix) remain as evidence of the failure
mode: error screen / "LOADING RIVE" after 68 s, evidence ids `ev_57710a23...`, `ev_96b04a1b...`,
`ev_05c5abec...`, `ev_5a328514...`, `ev_5bf9a715...`.

Improvements worth making in Ultimate REA (gaps this work exposed):
- a native `--user-profile <dir>` (or `--profile`) option for the Windows session - right now it takes an env
  override on the caller side, and `%USERPROFILE%` is assumed to be the real profile;
- an attach-to-running-window / `--attach <pid>` capture mode (the session always owns the launched process);
- package-identity (`--aumid` / `--app`) launch that keeps ownership (explorer hand-off escapes it today);
- input driving as part of the protocol (stdin `input click 10 20` etc.) instead of an external helper;
- `--state-path` as a list, creating missing state directories, capturing `~/AppData/LocalLow` content
  (listed in `limitations`), and a cheaper incremental state walk for large profiles.

---

### R2c. End-to-end authoring comparison (real editor vs the clone)

Goal: author the **same thing in both apps** and diff the results. Real side: the signed-in Rive desktop
editor driven by REA + `rea\win-input.ps1`; clone side: `rea\v2-tests\e2e-author.mjs` (same 1707×960
viewport, `/editor?fresh=1`, real mouse/keyboard through `rea\v2-drive.mjs`). Recipes:
`rea\captures\_e2e-capture-08.ps1` … `-12.ps1` (one per run from the table below; **`-12.ps1` is the
final template** - change `--out` and the step list, keep `--settle 175000 --hold 2500 --grace 900000
--maxDuration 1500` and the per-run output folder); shots land in
`rea\captures\desktop\rea-e2e-0[1-8]-*.png` (**every run overwrites them** - copy to a per-run folder
`rea\captures\desktop-rea-e2e-NN-shots\` as soon as the run ends), raw capture in
`rea\captures\desktop-rea-e2e-NN-author\capture.json` (ingest with `stock ingest`). The earlier
single-recipe attempts (`_e2e-capture.ps1`, pre-08 history) were removed during the wrap-up.

| Run | Result | What it taught |
|---|---|---|
| `01` | no input ran | default whole-profile state walk 251 s > grace 45 s. Narrow `--statePath` to `AppData\Local\Packages\com.flutter.riveeditor_g2vzrvmhnrrvc` (walk 5 s when the machine is idle, 130-300 s+ under load → `--grace 900000 --maxDuration 1500`). |
| `02` | Home reached, "Create Artboard" click lost | topmost-but-inactive window; Flutter swallows the activating click. `win-input.ps1` now force-activates (AttachThreadInput + ALT tap + BringWindowToTop + SetForegroundWindow + SetFocus, prints `foreground=True/False`); click important buttons **twice**. |
| `03` | killed before `capture.json` | machine at 100 % CPU: each `win-input.ps1` PowerShell + Add-Type call took 12-30 s > the 30 s `spawnSync` timeout. Driver gained `--ciTimeout` (default 120000). `--maxDuration 520` hard-killed 30 s before the capture was written: `capture.json` exists **only** after the `exit` checkpoint. |
| `04` | **complete, empty-editor reference** | Home → New File → Create blank worked, but the editor UI paints ~30-75 s after `window_open`; the Create Artboard clicks fired while the body was still loading. Five clean 1707×960 shots of the EMPTY editor (`rea\captures\desktop\rea-e2e-04-empty-editor.png`), ingested `ev_66f615e344a611ce43f4705df8f9d13f6f2c71c8d75709d325d0da0bb3121227`. Palette measured: stage `#181818`, panels `#282828`, toolbar `#323232`, bottom bar `#1d1d1d`, primary button `#2475b2`, inputs `#444444`. |
| `05` | still empty | "Create Artboard" was clicked at (855,659) - 74 px too low. The coordinate had been read off the screenshot **as displayed in chat** (resized to ~1920 px wide), not off the 1707×960 PNG. |
| `06` | **artboard created** | PNG-measured centre (849,585). Real editor: Hierarchy "Artboard 1", stage label "→ Artboard 1 [Active]" + gear, zoom 100 %, fill `#282828`, blue outline; display at **125 % scaling** (500 logical px = 622 physical px; artboard physical 539..1160 × 220..842). Keyboard `r`/`o`/`v` never switched tools (canvas focus), so drags moved/selected the artboard. Shots in `rea\captures\desktop-rea-e2e-06-shots\`. |
| `07` | baseline walk >300 s, grace expired before any input | why the large `--grace` above matters. |
| `08` | complete (exit 0), `capture.json` 2 340 279 B | First run that kept `rea\captures\desktop-rea-e2e-08-shots\`. Created the artboard and also captured the real **Artboard Inspector** (Model ViewModel1 / Instance, Position 160 / 120 after the drag, Origin 0 %/0 %, Scale 100 %, Rotation 0°, Opacity 100 %, Clip, Size W 500 Px H 500 Px, Fixed/Fixed resizing, Ratio W/H, Layout Children with Direction/Padding/Margin tabs) and the **Select tool flyout** (Select V, Translate Q, Rotate W, Scale E, Freeze Y). The click at (108,79) missed the Shapes button (see below) and the drags only moved the artboard. Ingested `ev_9ee7583679d3b00daeeebeccffd6715c41715c3e6e9a56c79881ad44386d9c02`. |
| `09` | **complete (exit 0, 287 s), `capture.json` ingested `ev_2d802808fdb746f7c8dcba3dae987a6eb35360dd2ea5e6096b2c91a4594d0266`**; shots in `rea\captures\desktop-rea-e2e-09-shots\` | Corrected toolbar clicks: (216,79) is the **Components** tool, not Shapes. With it active, a drag created a real **Component Instance** (Hierarchy row highlighted `#905aee` with lock/eye, Inspector "Component Instance": Component tab strip, Model Inherit, Position X/Y, Scale, Rotation, Source, Mode, Animations, Computed Transform, Focus, Blend Normal 100 %, Deform, Clip, Mask, Constraints, Draw Order, Custom Properties; a "Create Placeholder" popup with a search field follows the instance). The second drag moved the instance (Position 290,224 → 402,232). The chevron at (245,79) opens the **Components flyout**: Create Component, Create Stateful Component, Create Placeholder. The real toolbar has **no shape button** - Rectangle/Ellipse are keyboard-only (R / O) - and `key o` did nothing (focus was in the popup's text field). Run 08's click at (122,79) opened the **Select flyout**: Select V, Translate Q, Rotate W, Scale E, Freeze Y. |
| `10` | fast run (all steps by +126 s under 1 min of wall time), shots in `rea\captures\desktop-rea-e2e-10-shots\` | Clicked an empty spot INSIDE the artboard (850,480) to focus the canvas, then `key r` / `key o`. SendKeys **still did not fire the shortcuts**: the Select tool stayed active and the drags only selected/moved the artboard (shot 03 = artboard selected, shot 06 = artboard moved to 625..1253 × 306..920 and deselected). Root cause: Flutter hosts its view in a child window (`FLUTTERVIEW`); SendKeys targets the focus window of the top-level window. `rea\win-input.ps1` `key` now finds the Flutter child window and posts `WM_KEYDOWN` + `WM_CHAR` + `WM_KEYUP` straight to it (falls back to SendKeys when no Flutter child exists). Also: the automatic `checkpoint home` + `stop` fire at `--settle` (+`--hold`) after `window_open`, and steps still queued after `stop` are dropped - the last shots (due 115/118/122 s) never ran because `--settle 106000` stopped the driver at +126 s. Keep `--settle` well beyond the last step's due time. |
| `11` | complete (exit 0, 234 s), ingested `ev_bfe5e1c998e2247335094e1e871e0aa1071d0bc6ed425ff1389aeeb7cc87a662`; shots in `rea\captures\desktop-rea-e2e-11-shots\` | `win-input.ps1` key posted to the Flutter child window - but the real runner has **no** `FLUTTER*` child window (newer Flutter runners draw straight into the top-level `FLUTTER_RUNNER_WIN32_WINDOW`), so it fell back to SendKeys: the Select tool stayed active, the artboard was dragged to Position 72 / 72. The run did re-capture the Select flyout and the Artboard Inspector cleanly. |
| `12` | complete (exit 0), `capture.json` in `rea\captures\desktop-rea-e2e-12-author\` | `key` posts `WM_KEYDOWN` + `WM_CHAR` + `WM_KEYUP` to the top-level window itself: `key r` / `key o` **still do not switch tools** (Select stays active, the drag only moves the artboard to Position 72 / 72). Flutter's shortcut pipeline ignores synthetic `PostMessage` key events. **Conclusion: Rectangle/Ellipse authoring through the real editor's keyboard shortcuts is not reachable with this driver**; the toolbar only offers Select / Artboard / Components / Pen / Text / Bone / Script / Code / Listener / Play (no shape button in BETA 0.9.1325). What the real editor did author in this pass: the artboard (runs 06, 08, 09, 10, 11, 12), a Component Instance (run 09), and artboard moves. Next step for a future pass: send keys with `SendInput` after setting real keyboard focus on the runner window, or use Rive's own MCP/CLI if one exposes editor commands. |

**Real editor toolbar, PNG window-relative px (row y≈79, measured from `rea-e2e-02-artboard.png`):**
hamburger 25..44 · Select 79..94 + chevron 112..118 (flyout: Select V, Translate Q, Rotate W, Scale E,
Freeze Y) · Artboard 140..162 + chevron 177..183 · Components 206..226 + chevron 242..248 (flyout:
Create Component, Create Stateful Component, Create Placeholder) · Pen 272..288 + chevron 307..313 ·
Text 336..354 + chevron 372..378 · Bone 400..422 + chevron 437..443 · Script 464..488 + chevron
502..508 · Code 530..552 + chevron 567..573 · Listener 594..617 · Play 639..654 + chevron 672..678.
(An earlier, hand-read list in the build log - Select 40..47, Shapes 103..113, ... - came from the
chat-resized attachment and is WRONG; use the runs above.) Measure icon columns with `rea\tools\png.mjs`:
count pixels in y 60..98 that differ from `#323232` by >45 per channel, group into runs of ≥4 columns.

**Home/editor click points (PNG, window-relative):** New File (1643,74); modal primary button
(1103,701); Create Artboard centre (849,585) (button rect x 690..1008, y 568..602); Create Artboard
button colour `#2475b2`.

**Lessons (reusable, fold into Ultimate REA):**
1. **Never read coordinates off a chat/screenshot attachment** - it is rescaled. Measure the control's
   pixel rectangle in the original PNG (`readPng` + colour scan / column runs). The Windows desktop was
   at 125 % scaling: physical PNG px = 1.25 × Flutter logical px, and `win-input.ps1` wants PNG px
   (window-relative, same space as `win-shot.ps1`).
2. **Flutter keyboard shortcuts are not reachable with SendKeys or PostMessage** (runs 06, 08, 10,
   11, 12): clicking the stage first does not help, the runner has no `FLUTTERVIEW` child window, and
   posting `WM_KEYDOWN/CHAR/UP` to the top-level window is ignored. Tool switches must be done by
   clicking toolbar buttons; for the shape tools (keyboard-only R / O in BETA 0.9.1325) there is no
   button - a future pass needs real `SendInput` with verified foreground focus or an editor API.
3. **`--do` steps run in due-time order, and each mouse event fires 8-15 s after its due time under
   load** (PowerShell compile + Add-Type per call). Schedule with wide gaps (2.5-5 s) and put the
   shots at least 3-4 s after the action they document.
4. **Window open is erratic** on a loaded machine (2.5-90 s after launch), and the editor UI paints
   30-75 s after `window_open` - schedule the first editor click ≥ 70 s after `window_open` (due-time
   is measured from window_open; the driver waits for `window_open` before starting the clock, so the
   same schedule works in the fast and slow cases as long as it is late enough).
5. **Narrow the state path** (`--statePath 'AppData\Local\Packages\com.flutter.riveeditor_g2vzrvmhnrrvc'`)
   and give `--grace 900000 --maxDuration 1500`; the two closing checkpoints (`stop`, `exit`) each
   re-walk the state and took 190-240 s under load. A run's `capture.json` exists only after `exit`.
6. **Write shots to fresh filenames per run** - the recipe overwrites `rea\captures\desktop\rea-e2e-0*.png`;
   copy them to `desktop-rea-e2e-NN-shots\` before the next launch.
7. **Compare with pixels, not eyes**: `node rea\tools\e2e-sample.mjs "label=file@x,y;x,y" ...` prints
   dominant colours and point samples; small `png.mjs` scripts find button rectangles, artboard bounds
   and icon runs.

**What the real editor does that the clone now matches (fixed from this pass):**
- chrome palette: stage `#181818`, panels `#282828`, toolbar `#323232`, bottom bar `#1d1d1d`
  (`v2.css` vars, `.v2-top`, `.v2-status`; `STAGE_THEME.backdrop` in `src\editor\scene-view.js`);
- new artboard: 500×500, fill `#282828` (`STARTER_FILL` in `src\editor\v2\store.js`).

**Known differences left open (documented, not restructured):**
- The real editor starts a fresh file with **no artboard** and shows a "Create an artboard to get
  started" screen (Select Preset, W 500, H 500, Create Artboard); the clone opens with the 500×500
  artboard already in place.
- The real editor names the file tab "Untitled" and the artboard "Artboard 1" (the Inspector's Artboard
  Name field edits the artboard, not the file); the clone keeps one name (`doc.name`) for both, which
  `kiko-author.mjs` / `kiko-validate.mjs` rely on. `rml.js` already reads `ab.name || doc.name`.
- Right panel when nothing/artboard is selected: the real editor shows Artboard layout properties
  (Model/Instance, Position, Origin %, Scale %, Rotation, Opacity, Clip, Size, resizing, Ratio W/H,
  Layout Children, Padding/Margin) or document settings (Design/Animate background, Export, splash,
  hidden nested artboards, Text preview language, Scripting optimization/debug/Luau, Shader Targets,
  Tags, Default Interpolation); the clone's Inspector differs in density and wording.
- Top bar: real has Rive logo, Invite, Publish (blue), a Design/Animate segmented control (light active
  pill) and BETA 0.9.1325; clone has its own toolbar (R, Design/Animate/State/Agent/Examples, New/Open/
  Save/Export RML). Bottom bar: real has Console / Problems 1 / Changes / Testing / Audio / "Compiled
  in 0.2ms"; clone has a status strip.
- Hierarchy rows are denser in the real editor (lock / solo / eye icons on the artboard row, children
  under it); Inspector section order and labels differ.
- Zoom: real shows 100 % after Create Artboard; the clone fits the artboard to the stage (162 % at
  1707×960).

---

## R3. Keep a reference folder out of the app tree

`reference\rive-desktop\` (installer + installer scripts), `rea\captures\desktop\` (window captures).
Never mix reference binaries or captures into `src\`. The playbook and build log live in `docs\`.

---

## What this work adds to Ultimate REA (short list)

1. Windows desktop capture provider (`PrintWindow` + blank detector + topmost fallback) that reached the
   real signed-in Rive editor end-to-end: launch under the real profile, drive by pixels, screenshot,
   checkpoint, ingest (recipe R2b, captures `desktop-rea-signedin-01/04`).
2. Windows app acquisition recipe/provider (MSIX detection + bundle inventory; AUMID launch still escapes
   process ownership).
3. Vendor-oracle extraction (CLI docs/samples/schema -> capability index) as a first-class step in
   `investigate`.
4. Windows input driver (`rea\win-input.ps1`: SendInput with a topmost window raise) for GUI-driving apps
   without a built-in MCP/CLI, wired into the capture driver as `--do` steps.
5. A "build log" convention: every clone session appends dated steps + commands + results to
   `docs\RIVE-CLONE-BUILD-LOG.md` style files so the next session (or REA) can resume.
