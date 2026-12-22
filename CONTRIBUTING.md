# Contributing

| Folder | What's in it |
| --- | --- |
| `app/` | The desktop window |
| `engine/` | Local server, projects, git copies, and the connection to Claude Code |
| `ui/` | The interface, in plain JavaScript with no framework. `wires.js` routes the lines, `stl.js` draws 3D parts. |
| `demo/` | Builds `docs/index.html`, the browser demo |
| `examples/` | The plant monitor |

```sh
npm test            # the engine
npm run test:app    # the real desktop app, clicked through
npm run format      # before you commit
npm run demo        # after changing ui/, demo/ or examples/
```

Both tests use `test/fake-claude.js`, a stand-in that speaks Claude Code's protocol, so they need no account and cost nothing. On Linux without a screen, use `xvfb-run -a npm run test:app`. The example's check needs `python` on your path.

Please open an issue before a big change.
