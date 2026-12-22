'use strict';
// How far a request is from what was agreed, as a number. Claude only answers questions of fact about it.
// The points and the limit are fixed here, so the same request always gets the same answer.
const POINTS = { serves: 2, left_out: 2, replaces: 3, block: 2, locked: 1, needs: 1, goal: 4 },
  // At this many points you get asked. Below it, small extras are built and written down.
  LIMITS = { relaxed: 6, normal: 4, strict: 2 };

// a: Claude's answers. goals and leftOut: the agreed lists. locked: blocks outside this work that it would change.
function score(a, { goals = [], leftOut = [], locked = [] } = {}) {
  const why = [],
    add = (n, text) => n > 0 && why.push({ n, text }),
    n = (v, max) => Math.min(max, Math.max(0, Math.round(+v || 0))),
    goal = goals[n(a.serves, 99) - 1],
    out = leftOut[n(a.left_out, 99) - 1],
    old = goals[n(a.replaces, 99) - 1],
    blocks = n(a.new_blocks, 3),
    needs = (a.needs || []).slice(0, 2);
  if (a.other_product) add(POINTS.goal, 'A different product');
  if (!goal) add(POINTS.serves, 'Not one of the agreed goals');
  if (out) add(POINTS.left_out, `Left out on purpose: ${out}`);
  if (old) add(POINTS.replaces, `Drops an agreed goal: ${old}`);
  add(blocks * POINTS.block, blocks === 1 ? 'A new block' : `${n(a.new_blocks, 99)} new blocks`);
  add(Math.min(3, locked.length) * POINTS.locked, `Changes ${locked.join(', ')}`);
  add(needs.length * POINTS.needs, `Needs ${needs.join(' and ')}`);
  return { points: why.reduce((t, w) => t + w.n, 0), why, drops: !!old };
}
// Dropping something you agreed on always asks. Small extras are fine one at a time. Together they have a budget of twice the limit.
function decide({ points, drops }, spent = 0, level = 'normal') {
  const limit = LIMITS[level] || LIMITS.normal;
  if (!points) return { go: 'inside', limit };
  if (drops || points >= limit) return { go: 'ask', limit };
  if (spent + points > limit * 2) return { go: 'ask', limit, piled: spent };
  return { go: 'extra', limit };
}
module.exports = { score, decide, LIMITS };
