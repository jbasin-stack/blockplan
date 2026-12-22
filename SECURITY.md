# Security

Blockplan runs coding agents on your computer. Open projects you trust, the same way you would with any IDE.

## What it does

- The engine listens on `127.0.0.1` only. Every request needs a key made at launch, and requests addressed to any other host are refused.
- Previewed pages run in a sandbox and can't reach the engine. Each project has its own preview key, so a page can't read another project's files.
- `.env` files and `.git` are never served to a preview.
- Paths in a map can't leave the project, including through links.
- Claude Code asks whether you trust a folder the first time it opens there.
- An agent's edits outside its own block are refused. If Blockplan can't answer, Claude Code refuses the edit too.
- Pages in the browser tab get no access to the app or your files.
- A test's commands need your OK once per project.

## What it doesn't do

- **Agents aren't sandboxed.** They work in your project folder. A command you allow can reach anything your account can, including other blocks' files.
- A previewed page runs its scripts as soon as its project is on the map. It can read that project's other files (except `.env`) and use the network.
- Git filters set in a project's own `.git/config` still apply.

## Reporting a problem

Use **Report a vulnerability** on the repository's Security tab. Please don't open a public issue.
