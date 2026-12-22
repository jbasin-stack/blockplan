'use strict';
// Bundles the editor and terminal, and copies the layout library, its style sheet and the fonts into ui/.
const { buildSync } = require('esbuild-wasm');
const fs = require('fs'),
  path = require('path');
const root = path.join(__dirname, '..'),
  at = f => path.join(root, f);
for (const [from, to, name] of [
  ['ui/editor.src.js', 'ui/editor.js', 'CM'],
  ['ui/term.src.js', 'ui/term.js', 'XT'],
])
  buildSync({
    entryPoints: [at(from)],
    outfile: at(to),
    bundle: true,
    minify: true,
    legalComments: 'none',
    format: 'iife',
    globalName: name,
    logLevel: 'warning',
  });
fs.copyFileSync(at('node_modules/elkjs/lib/elk.bundled.js'), at('ui/elk.js'));
fs.copyFileSync(at('node_modules/@xterm/xterm/css/xterm.css'), at('ui/term.css'));
