# How to compile and run LunchBox TV

How to build LunchBox TV from source and run it for testing on Windows and macOS. Every
command is meant to be copied and pasted as-is, one block at a time.

What you need:
- **Node.js 22** (22.13 or newer; CI uses 22, see `.nvmrc`). A newer LTS also works.
- **git**
- A **TMDB API Read Access Token**. The app asks for it on first launch; see `LunchBox-TV/tmdb-tutorial.md`.

There are no native modules, so you don't need Visual Studio, Xcode or Python.

---

## Windows (PowerShell)

Use **Windows PowerShell** or **PowerShell 7** (Start → type "PowerShell"). You don't need
an admin window.

> **Copying tip:** copy the commands from this file opened as plain text (VS Code, Notepad,
> or GitHub's "Raw" view), not from a viewer that "prettifies" text. Some viewers turn two
> hyphens `--` into a dash `–`, and then commands like `--user-data-dir` fail with "argument
> not recognised". If that happens, retype the dash as two normal hyphens.

### 1. One-time setup

Install Node.js and git with winget (built into Windows 10/11). If it asks you to accept
the source or package agreements, type `Y` and press Enter:

```powershell
winget install OpenJS.NodeJS.LTS
winget install Git.Git
```

If `winget` isn't recognised, or still complains about an argument, use the installers
instead. Both are next-next-finish with the default options:
- Node.js: https://nodejs.org → **Download Node.js (LTS)** → the Windows Installer (.msi).
- git: https://git-scm.com/download/win → **64-bit Git for Windows Setup**.

**Close PowerShell and open a new window** so it picks up the new `PATH`. Then allow npm's
scripts to run for your user (otherwise you get "running scripts is disabled on this system"):

```powershell
Set-ExecutionPolicy -Scope CurrentUser -ExecutionPolicy RemoteSigned -Force
```

Check that all three tools work:

```powershell
node -v
npm -v
git version
```

`node -v` should print `v22.13.0` or newer.

### 2. Get the code

```powershell
cd $HOME
git clone https://github.com/TechnoWitchJune/LunchBox-TV.git
cd LunchBox-TV
```

To test a branch other than `main` (for example a phase branch under review):

```powershell
git fetch origin
git checkout phase-2
```

Install the dependencies. This is also the command to rerun after every pull or branch switch:

```powershell
npm ci
```

### 3. Build and run

```powershell
npm start
```

This builds the UI into `dist\` and opens the app. Close the window to stop it, or press
`Ctrl+C` in PowerShell.

### 4. Run with a throwaway test profile (recommended for testing)

`npm start` uses your normal profile in `%APPDATA%\lunchbox-tv` (profiles, library, settings,
TMDB token). To test without touching it, give the app a scratch folder. It starts like a
fresh install, so you'll enter the TMDB token again:

```powershell
npx vite build
npx electron . --user-data-dir="$env:TEMP\lbtv-test"
```

To start again from a clean slate, delete the scratch folder:

```powershell
Remove-Item -Recurse -Force "$env:TEMP\lbtv-test"
```

### 5. Useful test switches

These are set for the current PowerShell window only. Run `npm start` (or the throwaway
commands above) after setting them.

```powershell
# Power menu: Sleep / Restart / Shut down only show a toast instead of doing it
$env:LUNCHBOX_POWER_DRY_RUN = "1"

# Skip the 1.5 s launch animation
$env:LUNCHBOX_NO_SPLASH = "1"

# Open in a normal window for this run (the app is fullscreen by default)
$env:LUNCHBOX_WINDOWED = "1"

# Low-RAM mode is ON by default (256 MB JS heap, capped caches). Turn it off:
$env:LUNCHBOX_LOW_RAM = "0"
```

To turn them off again:

```powershell
Remove-Item Env:LUNCHBOX_POWER_DRY_RUN, Env:LUNCHBOX_NO_SPLASH, Env:LUNCHBOX_WINDOWED, Env:LUNCHBOX_LOW_RAM -ErrorAction SilentlyContinue
```

### 6. Edit-and-reload loop (optional)

Use two PowerShell windows, both opened in the `LunchBox-TV` folder.

Window 1 rebuilds the UI every time you save a file:

```powershell
npm run dev
```

Window 2 runs the app. Press `Ctrl+R` in the app to load the latest build:

```powershell
npx electron .
```

Changes to `index.js`, `preload.js` or `src/ipc\*` (the main process) need the app closed and
started again; `Ctrl+R` isn't enough.

### 7. Tests and checks

```powershell
npm test
npm run lint
npm run format:check
```

### 8. Build an installer

```powershell
npm run dist:win
explorer dist
```

This makes `dist\LunchBox TV Setup <version>.exe`. The installer isn't code-signed, so Windows
SmartScreen warns the first time: click **More info → Run anyway**.

### 9. Update to the latest code

```powershell
git pull
npm ci
npm start
```

### Fallback: Git Bash

If PowerShell isn't an option, the git install above also gives you **Git Bash** (Start →
"Git Bash"). Steps 1–3, 7 and 8 use the same commands. These are the ones that differ:

```bash
# throwaway profile
npx vite build && npx electron . --user-data-dir="$TEMP/lbtv-test"

# test switches, for one run
LUNCHBOX_POWER_DRY_RUN=1 LUNCHBOX_NO_SPLASH=1 LUNCHBOX_WINDOWED=1 npm start

# open the installer folder
explorer dist
```

WSL isn't recommended. Inside WSL you'd be building and running the **Linux** app, not the
Windows one, and that needs WSLg for a window. To check the Linux build anyway, from an
Ubuntu WSL shell:

```bash
sudo apt-get update && sudo apt-get install -y rpm libarchive-tools
npm ci
npm start
npm run dist:linux
```

---

## macOS (Terminal)

Open **Terminal** (Spotlight → "Terminal"). These commands work on both Apple Silicon and
Intel Macs.

### 1. One-time setup

Install Apple's command-line tools (this gives you `git`). A dialog pops up; click
**Install**:

```bash
xcode-select --install
```

Install Homebrew. Skip this if `brew --version` already works. When it finishes, run the
"Next steps" lines it prints so `brew` is on your `PATH`:

```bash
/bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)"
```

Install Node.js 22 and put it on your `PATH`:

```bash
brew install node@22
echo "export PATH=\"$(brew --prefix node@22)/bin:\$PATH\"" >> ~/.zprofile
source ~/.zprofile
```

Check:

```bash
node --version
npm --version
git --version
```

### 2. Get the code

```bash
cd ~
git clone https://github.com/TechnoWitchJune/LunchBox-TV.git
cd LunchBox-TV
```

To test another branch:

```bash
git fetch origin
git checkout phase-2
```

Install the dependencies (rerun after every pull or branch switch):

```bash
npm ci
```

### 3. Build and run

```bash
npm start
```

This builds the UI into `dist/` and opens the app. Quit with `Cmd+Q`, or press `Ctrl+C` in
Terminal.

### 4. Run with a throwaway test profile (recommended for testing)

`npm start` uses your normal profile in `~/Library/Application Support/lunchbox-tv`. To
test without touching it:

```bash
npx vite build && npx electron . --user-data-dir=/tmp/lbtv-test
```

Reset it:

```bash
rm -rf /tmp/lbtv-test
```

### 5. Useful test switches

Put them in front of the command, for that run only:

```bash
# Power menu: Sleep / Restart / Shut down only show a toast
LUNCHBOX_POWER_DRY_RUN=1 npm start

# Skip the launch animation
LUNCHBOX_NO_SPLASH=1 npm start

# Open in a normal window for this run (the app is fullscreen by default)
LUNCHBOX_WINDOWED=1 npm start

# Low-RAM mode is ON by default; turn it off for one run
LUNCHBOX_LOW_RAM=0 npm start

# All together, with a throwaway profile
npx vite build && LUNCHBOX_POWER_DRY_RUN=1 LUNCHBOX_NO_SPLASH=1 LUNCHBOX_WINDOWED=1 npx electron . --user-data-dir=/tmp/lbtv-test
```

The first real Restart / Shut down on macOS asks for permission to control "System Events";
allow it.

### 6. Edit-and-reload loop (optional)

Use two Terminal tabs (`Cmd+T`), both in the `LunchBox-TV` folder.

Tab 1 rebuilds the UI on every save:

```bash
npm run dev
```

Tab 2 runs the app. Press `Cmd+R` in the app to load the latest build:

```bash
npx electron .
```

Main-process changes (`index.js`, `preload.js`, `src/ipc/*`) need the app quit and started
again.

### 7. Tests and checks

```bash
npm test
npm run lint
npm run format:check
```

### 8. Build an installer

```bash
CSC_IDENTITY_AUTO_DISCOVERY=false npm run dist:mac
open dist
```

This makes `dist/LunchBox TV-<version>-universal.dmg`, which runs on Apple Silicon and Intel.
`CSC_IDENTITY_AUTO_DISCOVERY=false` skips code signing, because there's no Apple developer
certificate. A dmg you built yourself opens normally. If you copy it to **another** Mac,
macOS will block it. On that Mac, drag the app to Applications, then run:

```bash
xattr -dr com.apple.quarantine "/Applications/LunchBox TV.app"
```

Or go to **System Settings → Privacy & Security → Open Anyway** after the first blocked
launch.

### 9. Update to the latest code

```bash
git pull
npm ci
npm start
```

---

## Troubleshooting

| Problem | Fix |
|---|---|
| `npm ci` fails with "lock file out of sync" or `EBADENGINE` | Check `node -v` is 22.13+. Delete `node_modules` and run `npm ci` again. |
| winget: "argument name was not recognized" | A `--` became a dash when copying (see the copying tip), or winget is old. Use the plain `winget install <Id>` lines, or the nodejs.org / git-scm.com installers. |
| PowerShell: "running scripts is disabled on this system" | Run the `Set-ExecutionPolicy` line from Windows step 1. |
| `'node' is not recognized` / `command not found: node` | Open a new terminal window. On macOS, rerun the `echo … >> ~/.zprofile` and `source ~/.zprofile` lines. |
| The app opens to a blank or old UI | The UI wasn't rebuilt. Run `npx vite build` (or `npm start`, which builds first). |
| Electron download fails during `npm ci` (proxy / firewall) | Retry on another network, or set `ELECTRON_MIRROR` to an Electron mirror and rerun `npm ci`. |

Clean reinstall of the dependencies:

```powershell
# Windows (PowerShell)
Remove-Item -Recurse -Force node_modules, dist -ErrorAction SilentlyContinue
npm ci
```

```bash
# macOS / Git Bash
rm -rf node_modules dist
npm ci
```
