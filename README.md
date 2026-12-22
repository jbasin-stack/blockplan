<p align="center"><img src="docs/images/logo.svg" width="64" alt=""></p>
<h1 align="center">Blockplan</h1>
<p align="center">A map of everything you're building, with a coding agent on each block.</p>
<p align="center">
  <a href="https://jbasin-stack.github.io/blockplan/"><b>Try the demo in your browser</b></a> ·
  <a href="#install">Install</a> ·
  <a href="#how-it-works">How it works</a> ·
  <a href="LICENSE">MIT license</a>
</p>

![An agent adds a stake and vents to a 3D-printed case while the part updates live, then the change is approved](docs/images/tour.gif)

Blockplan is a desktop IDE for products with more than one kind of part. Open a project folder and it becomes a map: the web page, the 3D-printed case, the schematic, the firmware and the budget, each shown as the real file. Put a [Claude Code](https://code.claude.com/docs) agent on any block, watch its work appear, and approve what you like.

> [!NOTE]
> **In development.** Automated tests run on Linux, Windows and macOS. It has had very little use by hand on Windows and none on macOS. If you try it, please [open an issue](https://github.com/jbasin-stack/blockplan/issues) and say how it went.

## What it does

### Point at the thing you want changed

Click a heading on a page, a spot on a 3D part or a line in a diff. The agent gets the exact element, coordinates or line number along with your note.

![Clicking the title and a progress bar on a phone screen, with a note typed for each](docs/images/point.gif)

### Agents ask, you answer with a click

Questions, plans and permission requests show up as cards. A badge counts the blocks waiting on you, and your computer alerts you when Blockplan is in the background.

![Opening the list of blocks that need you and answering an agent's question](docs/images/ask.gif)

### See what depends on what

Click a block to see only its own connections, with what passes along each one. Lines run between blocks and never across them.

![The soil sensor selected, showing what it gets from the circuit and gives to the phone app](docs/images/connections.png)

### Find anything, add anything

<table><tr>
<td width="50%"><img src="docs/images/find.png" alt="Searching blocks and text inside files from one box"><br><b>Ctrl+K</b> searches blocks, files, text inside files and commands.</td>
<td width="50%"><img src="docs/images/add.png" alt="Adding a block by choosing its kind, name and purpose"><br><b>Add block</b> takes a kind and one sentence, then starts an agent on it.</td>
</tr></table>

There's also a code editor, agents that take messages mid-task, checks that run after each change, and an undo for every approval.

<sub>Recorded from the demo. The plant monitor is made up, and its agents are replayed.</sub>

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
git clone https://github.com/jbasin-stack/blockplan
cd blockplan
npm install
npm run install-app
```

On Windows this adds Blockplan to the desktop and the Start menu, on macOS to your Applications folder, and on Linux to the applications menu. It needs no administrator rights. If PowerShell says running scripts is disabled, type `npm.cmd` in place of `npm`.

**4. Try it.** Choose **Try the example**, click a block, and tell its agent what to do.

The installer starts Blockplan once to add the shortcuts. That start can be slow while your antivirus checks it. If later ones are slow too, `startup.log` in the app's data folder (`%APPDATA%\Blockplan` on Windows) shows where the time went.

To update later, close Blockplan and run `git pull`, `npm install` and `npm run install-app`. To run it without installing, use `npm start`.

## How it works

```mermaid
flowchart LR
  You -->|message, point, answer| Block
  Block --> Agent["Claude Code,<br>in its own copy"]
  Agent -->|each save| Preview["Live preview"]
  Agent -->|when done| Review
  Review -->|approve| Project["Your files"]
  Review -->|request revision| Agent
```

- **The map is one file**, `.blockplan/map.json`, in your project. A folder without one gets a map drawn from its folders, and Claude can draw a better one.
- **Each agent works in its own copy**, a git worktree on a branch named `blockplan/<block>`. Your files change only when you approve. Blockplan never pushes.
- **Agents start from your last commit**, so they can't see unsaved work. Files that git ignores don't come back when you approve.
- **If you and an agent change the same lines**, nothing is merged and Blockplan names the files.

### Signing in and billing

Blockplan has no accounts and never handles a password or token. It starts the copy of Claude Code already on your computer, unmodified, and Claude Code signs in and bills you as it normally does. Anthropic asks that products built on its Agent SDK use API keys, so read its [authentication rules](https://code.claude.com/docs/en/legal-and-compliance#authentication-and-credential-use) before you build on this or run it for other people.

### Safety

Starting an agent runs that project's Claude Code settings and hooks, so Blockplan asks once whether you trust it. Agents can edit their own copy freely. Commands follow your Claude Code permissions. [SECURITY.md](SECURITY.md) lists what is and isn't protected.

## Contributing

Bug reports with a screenshot help most right now. [CONTRIBUTING.md](CONTRIBUTING.md) covers the code layout and tests.

## Credits

- [**Coevon**](https://github.com/rockpunkgod/coevon) by rockpunkgod started this. Its idea of a project map that agents work from is the reason Blockplan exists. Blockplan shares no code with it.
- [Cursor's Design Mode](https://cursor.com/docs/agent/design-mode) inspired pointing at the preview, [Conductor](https://www.conductor.build) messaging an agent mid-task, and [Zed](https://zed.dev) undoing an agent's change.
- Built on Anthropic's [Claude Agent SDK](https://code.claude.com/docs/en/agent-sdk/overview), [Electron](https://www.electronjs.org) and [CodeMirror](https://codemirror.net), set in [Inter Tight](https://github.com/rsms/inter) and [JetBrains Mono](https://github.com/JetBrains/JetBrainsMono).
- Written with Claude.

Blockplan is an independent project, not made or endorsed by Anthropic. The code is [MIT licensed](LICENSE); its dependencies keep [their own licenses](THIRD_PARTY.md).
