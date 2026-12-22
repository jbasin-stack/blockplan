# Security

Blockplan runs coding agents on your computer. Open projects you trust, the same way you would with any IDE.

## What it does

- The engine listens on `127.0.0.1` only. Every request needs a key made at launch, and requests addressed to any other host are refused.
- Previewed pages run in a sandbox and can't reach the engine. Each project has its own preview key, so a page can't read another project's files.
- `.env` files and `.git` are never served to a preview.
- Paths in a map can't leave the project, including through links.
- Agents don't start, and a project's Claude Code hooks don't run, until you say you trust the project.
- Changes outside a block's files are flagged before you approve them.

## What it doesn't do

- **Agents aren't sandboxed.** They work in a separate copy, but a command you allow can reach anything your account can.
- A previewed page runs its scripts as soon as its project is on the map. It can read that project's other files (except `.env`) and use the network.
- **Run check** runs the command written in the map. Read it first in a project you didn't write.
- Git filters set in a project's own `.git/config` still apply.

## Reporting a problem

Use **Report a vulnerability** on the repository's Security tab. Please don't open a public issue.
