# Contributing

| Folder | What's in it |
| --- | --- |
| `app/` | The desktop window |
| `engine/` | Local server and projects. `lead.js` holds the rules, tools and sessions, `scope.js` scores requests, and `rig.js` runs tests. |
| `ui/` | The interface, in plain JavaScript with no framework. `layout.js` places the map, `stl.js` draws 3D parts. |

```sh
npm test            # the engine
npm run test:app    # the real desktop app, clicked through
npm run format      # before you commit
```

The tests use `test/fake-lead.js`, a scripted stand-in with the same launch options, hooks and tools as Claude Code, so they need no account and cost nothing. On Linux without a screen, use `xvfb-run -a npm run test:app`.

`test/scope.test.js` tries to derail a project on purpose. [test/scenarios.md](test/scenarios.md) does the same by hand, with the real Claude Code. Run it after changing the rules in `lead.js` or the points in `scope.js`.

Please open an issue before a big change.
