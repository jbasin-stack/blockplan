'use strict';
// Puts the whole interface and the example project into one page, docs/index.html, with replayed agents.
const fs = require('fs'),
  path = require('path');
const root = path.join(__dirname, '..'),
  example = path.join(root, 'examples', 'plant-monitor');
const read = f => fs.readFileSync(path.join(root, f), 'utf8').replace(/\r\n/g, '\n');
const base64 = f => fs.readFileSync(path.join(root, f)).toString('base64');

const files = {};
for (const f of fs
  .readdirSync(example, { recursive: true })
  .map(f => f.split(path.sep).join('/'))
  .sort()) {
  const full = path.join(example, f);
  if (fs.statSync(full).isFile() && !/^\.blockplan|\.stl$|__pycache__/.test(f))
    files[f] = read('examples/plant-monitor/' + f);
}
const data = {
  plant: {
    id: 'plant',
    note: 'A made-up product, to show every kind of block',
    map: JSON.parse(read('examples/plant-monitor/.blockplan/map.json')),
    files,
    steps: [1, 2, 3].map(n => base64(`demo/steps/case-${n}.stl`)),
  },
};
const json = v => JSON.stringify(v).replace(/</g, '\\u003c');
const script = s => `<script>${s.replace(/<\/script/g, '<\\/script').replace(/<!--/g, '<\\!--')}</script>`;
const css = read('ui/app.css').replace(
  /url\((.*?\.woff2)\)/g,
  (_, f) => `url(data:font/woff2;base64,${base64('ui/' + f)})`,
);
const page = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Blockplan demo</title>
<meta name="description" content="Try Blockplan in your browser: a map of a whole product, with a coding agent on each block. Agents are replayed.">
<style>${css}</style>
</head>
<body>
<div id="app"></div><div id="toast" role="status" aria-live="polite"></div>
${script(`window.BLOCKPLAN_MARK=${json(read('ui/mark.js'))};window.BLOCKPLAN_DATA=${json(data)}`)}
${['ui/editor.js', 'ui/stl.js', 'ui/wires.js', 'demo/demo.js', 'ui/app.js'].map(f => script(read(f))).join('\n')}
</body>
</html>
`;
fs.writeFileSync(path.join(root, 'docs', 'index.html'), page);
console.log(`docs/index.html, ${Math.round(page.length / 1024)} KB`);
