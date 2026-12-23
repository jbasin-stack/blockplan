<p align="center"><img src="docs/images/logo.svg" width="64" alt=""></p>
<h1 align="center">Blockplan</h1>
<p align="center">An IDE that keeps Claude Code on a plan you agreed to, drawn as a live map.</p>
<p align="center">
  <a href="#install">Install</a> ·
  <a href="#how-it-works">How it works</a> ·
  <a href="LICENSE">MIT license</a>
</p>

![A weather station goes from one sentence to six working blocks, a failed test is fixed, and a rain gauge is added](docs/images/next/tour.gif)

You open a folder and tell [Claude Code](https://code.claude.com/docs) what you want. It says the idea back to you, looks at how similar projects are built, and draws a map of blocks. Once you approve the map, each block gets its own Claude Code session. You can open any of them and talk to it.

> [!NOTE]
> **This is a test version of 0.3**, and it replaces how 0.2 worked. The pictures show the real app with a scripted stand-in for Claude. If you try it with your own Claude Code, please [open an issue](https://github.com/jbasin-stack/blockplan/issues) and say how it went.

## What it does

### Agree first

Every new feature starts with a card: what it has to do, and what is left out. Claude Code can't edit files until you say yes. Small fixes skip the card.

![A card that says back what a weather station has to do, with buttons to confirm or correct it](docs/images/next/agree.png)

### Stay on it

Corrections and vague feedback never interrupt you. When you ask for something new, Blockplan scores how far it is from the plan. Small extras are built and written down. At four points work stops while you choose: save it for later, add it, pause and switch, or make it its own project.

| It… | Points |
| --- | --- |
| is a different product | 4 |
| drops an agreed goal (always asks) | 3 |
| serves none of the agreed goals | 2 |
| brings back something you left out | 2 |
| needs a new block | 2 each |
| changes a block outside this work | 1 each |
| needs new hardware, an account or a paid service | 1 each |

Claude answers those questions and Blockplan does the counting. Small extras also share a budget of eight points, so ten little additions can't slip through. **View** makes it ask sooner or later.

![A request outside the plan, shown beside what was agreed](docs/images/next/shift.png)

### Add to what exists

New blocks appear dashed on the map you already have, and you approve them there.

![A rain gauge proposed on a finished weather station](docs/images/next/change.png)

### Follow a big project

**Focus** fades everything except what the current work changes and what that is wired to. **Needs you** lists every approval, question, failed test and cut-off agent, and takes you to it. Nothing on the map moves.

![A 32-block project with only the blocks for the current work standing out](docs/images/next/focus.png)

### Test with real data

A test puts data on one block and passes each block's real output down the wires. It stops where something breaks, and the log shows what every block got and gave. Claude suggests the tests, and **Add a test** takes one in your own words.

![A test stopped at the frost alert because the data it needs is missing](docs/images/next/test.png)

There's also a browser for the pages Claude builds, a code editor, and a list of every change with what you agreed to.

## Install

There's no download yet, so you build it on your computer. That takes a few minutes.

**1. Get the tools.** You need [Node 22 or newer](https://nodejs.org), [git](https://git-scm.com) and [Claude Code](https://code.claude.com/docs/en/setup).

<details>
<summary>Commands for Windows (PowerShell)</summary>

```powershell
winget install OpenJS.NodeJS.LTS
winget install Git.Git
irm https://claude.ai/install.ps1 | iex
```

</details>
<details>
<summary>Commands for macOS (with Homebrew)</summary>

```sh
brew install node git
curl -fsSL https://claude.ai/install.sh | bash
```

</details>
<details>
<summary>Commands for Linux</summary>

Install Node 22+ and git with your package manager, then:

```sh
curl -fsSL https://claude.ai/install.sh | bash
```

</details>

**2. Sign in to Claude Code.** Open a new terminal, run `claude`, and follow the prompts. It needs a paid Claude plan or an API key.

**3. Get Blockplan and install it.** Close it first if it's open.

```sh
git clone -b next https://github.com/jbasin-stack/blockplan
cd blockplan
npm install
npm run install-app
```

On Windows this adds Blockplan to the desktop and the Start menu, on macOS to your Applications folder, and on Linux to the applications menu. It needs no administrator rights. If PowerShell says running scripts is disabled, type `npm.cmd` in place of `npm`.

**4. Open a folder.** An empty one is fine. Claude Code starts in the terminal on the right, so tell it what you want to build.

The installer starts Blockplan once to add the shortcuts. That start can be slow while your antivirus checks it. If later ones are slow too, `startup.log` in the app's data folder (`%APPDATA%\Blockplan` on Windows) shows where the time went.

To update later, run `git pull`, `npm install` and `npm run install-app`, then open Blockplan again. On Windows each version gets its own folder, and old ones are removed once nothing uses them. To run it without installing, use `npm start`.

To keep the app and the code in one folder, install with `npm run install-app -- --here`. The app goes in `installed`, and later installs remember that.

## How it works

```mermaid
flowchart LR
  You -->|say, confirm, approve| Lead["Lead session"]
  Lead -->|proposes| Map
  Lead -->|sends work| Agents["One session per block"]
  You -->|talk| Agents
  Agents -->|edit only their own files| Project["Your files"]
  Project -->|previews, tests| Map
```

- **The terminals are your own Claude Code.** Blockplan adds a few tools, and hooks that refuse an edit outside the plan.
- **Agents edit your project directly**, so commit before you start. Blockplan never commits or pushes.
- **Nothing is added to your project.** The map lives in Blockplan's own data folder. You can choose to save it with the project as `.blockplan/map.json`.
- **Three agents work at once** unless you change it under **View**.

### When work is interrupted

Claude Code runs on your computer, so it pauses while the computer sleeps. Blockplan keeps the computer from falling asleep by itself while an agent works, but closing a laptop's lid usually still puts it to sleep. After a usage limit, a lost connection or closing the app, saved files stay, the conversations are kept, and **Continue** starts the unfinished agents again.

### Signing in and billing

Blockplan has no accounts and never handles a password or token. It starts the copy of Claude Code already on your computer, unmodified, and Claude Code signs in and bills you as it normally does. Anthropic asks that products built on Claude Code use API keys, so read its [authentication rules](https://code.claude.com/docs/en/legal-and-compliance#authentication-and-credential-use) before you build on this or run it for other people.

### Safety

An agent's file edits stay inside its own block. The commands it runs don't have that limit: they follow your Claude Code permissions. [SECURITY.md](SECURITY.md) lists what is and isn't protected.

## Contributing

Bug reports with a screenshot help most right now. [CONTRIBUTING.md](CONTRIBUTING.md) covers the code layout and tests.

## Credits

- [**Coevon**](https://github.com/rockpunkgod/coevon) by rockpunkgod started this. Its idea of a project map that agents work from is the reason Blockplan exists. Blockplan shares no code with it.
- [Conductor](https://www.conductor.build) inspired talking to an agent mid-task.
- Built on [Claude Code](https://code.claude.com/docs), [Electron](https://www.electronjs.org), [xterm.js](https://xtermjs.org), [elkjs](https://github.com/kieler/elkjs) and [CodeMirror](https://codemirror.net), set in [Schibsted Grotesk](https://github.com/schibsted/schibsted-grotesk) and [IBM Plex Mono](https://github.com/IBM/plex).
- Written with Claude.

Blockplan is an independent project, not made or endorsed by Anthropic. The code is [MIT licensed](LICENSE); its dependencies keep [their own licenses](THIRD_PARTY.md).
