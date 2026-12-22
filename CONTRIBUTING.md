# Contributing

| Folder | What's in it |
| --- | --- |
| `app/` | The desktop window |
| `engine/` | Local server and projects. `lead.js` holds the rules, tools and sessions, and `rig.js` runs tests. `agents.js` is left from 0.2. |
| `ui/` | The interface, in plain JavaScript with no framework. `layout.js` places the map, `stl.js` draws 3D parts. |
| `demo/` | The browser demo of 0.2, not updated for 0.3 |
| `examples/` | The plant monitor |

```sh
npm test            # the engine
npm run test:app    # the real desktop app, clicked through
npm run format      # before you commit
```

The tests use `test/fake-lead.js`, a scripted stand-in with the same launch options, hooks and tools as Claude Code, so they need no account and cost nothing. On Linux without a screen, use `xvfb-run -a npm run test:app`. The example's check needs `python` on your path.

`test/scope.test.js` tries to derail a project on purpose. [test/scenarios.md](test/scenarios.md) does the same by hand, with the real Claude Code. Run it after changing the rules in `lead.js`.

Please open an issue before a big change.
