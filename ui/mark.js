// Runs inside a previewed page while you're pointing at things. Tells Blockplan what you clicked, and nothing else.
(() => {
  let on;
  const box = document.createElement('div');
  box.style.cssText =
    'position:fixed;z-index:2147483647;pointer-events:none;border:3px solid #e8a94a;border-radius:6px;background:#e8a94a33;display:none';
  document.documentElement.append(box);
  const name = e => {
    let s = e.tagName.toLowerCase();
    if (e.id) return s + '#' + e.id;
    const c = [...e.classList].slice(0, 2).join('.');
    if (c) s += '.' + c;
    const k = e.parentElement ? [...e.parentElement.children].filter(x => x.tagName === e.tagName) : [];
    return k.length > 1 ? `${s}:nth-of-type(${k.indexOf(e) + 1})` : s;
  };
  addEventListener(
    'pointermove',
    e => {
      on = document.elementFromPoint(e.clientX, e.clientY);
      if (!on) return;
      const r = on.getBoundingClientRect();
      Object.assign(box.style, {
        display: 'block',
        left: r.x - 3 + 'px',
        top: r.y - 3 + 'px',
        width: r.width + 'px',
        height: r.height + 'px',
      });
    },
    true,
  );
  for (const t of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'submit'])
    addEventListener(
      t,
      e => {
        e.preventDefault();
        e.stopPropagation();
      },
      true,
    );
  addEventListener(
    'click',
    e => {
      e.preventDefault();
      e.stopPropagation();
      const x = document.elementFromPoint(e.clientX, e.clientY);
      if (!x) return;
      const p = [];
      for (let n = x; n && n !== document.documentElement && p.length < 5; n = n.parentElement)
        p.unshift(name(n));
      parent.postMessage(
        {
          blockplan: 'mark',
          path: p.join(' > '),
          tag: x.tagName.toLowerCase(),
          text: (x.innerText || x.alt || x.getAttribute('aria-label') || '')
            .trim()
            .replace(/\s+/g, ' ')
            .slice(0, 80),
        },
        '*',
      );
    },
    true,
  );
})();
