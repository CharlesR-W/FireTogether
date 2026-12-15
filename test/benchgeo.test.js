// Pure bench geometry: the fit from model to screen, hit picking, terminal order.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  W, H, FRAME, modelBounds, fitTransform, toScreen, toModel, pickNode, lanes, spread, terminalAngles,
  bodyReach, cubicEdge, lastAtOrBefore,
} from '../src/ui/benchgeo.js';

const close = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) <= eps, `${a} != ${b}`);

test('fit: frame fills the box inside the pads, with separate x and y scales', () => {
  const box = { w: 702, h: 216 }, pad = { l: 34, r: 34, t: 28, b: 32 };
  const f = fitTransform(box, modelBounds([]), pad);
  const tl = toScreen(f, { x: FRAME.x0, y: FRAME.y0 }), br = toScreen(f, { x: FRAME.x1, y: FRAME.y1 });
  close(tl.x, 34); close(tl.y, 28); close(br.x, 702 - 34); close(br.y, 216 - 32);
  assert.notEqual(f.sx.toFixed(4), f.sy.toFixed(4));
});

test('fit: toModel undoes toScreen at several sizes', () => {
  for (const box of [{ w: 702, h: 216 }, { w: 1517, h: 587 }, { w: 300, h: 900 }]) {
    const f = fitTransform(box, modelBounds([{ x: 760, y: 200 }]), { l: 30, r: 30, t: 20, b: 20 });
    for (const p of [{ x: 0, y: 0 }, { x: W, y: H }, { x: 333.3, y: 12.5 }]) {
      const q = toModel(f, toScreen(f, p));
      close(q.x, p.x, 1e-9); close(q.y, p.y, 1e-9);
    }
  }
});

test('bounds widen to keep nodes outside the frame in view', () => {
  const b = modelBounds([{ x: 760, y: 200 }, { x: 10, y: 350 }]);
  assert.deepEqual(b, { x0: 10, y0: FRAME.y0, x1: 760, y1: 350 });
});

test('pickNode: body beats a nearer pad; then nearest centre; ties to the smaller id', () => {
  const nodes = [{ id: 'a', x: 0, y: 0, body: 20, pad: 40 }, { id: 'b', x: 30, y: 0, body: 8, pad: 40 }];
  assert.equal(pickNode({ x: 18, y: 0 }, nodes), 'a');            // inside a's body, nearer b's centre
  assert.equal(pickNode({ x: 26, y: 0 }, nodes), 'b');            // inside b's pad and nearer its centre; a's body ends at 20
  assert.equal(pickNode({ x: 0, y: 60 }, nodes), null);           // outside every pad
  assert.equal(pickNode({ x: 0, y: 50 }, nodes, 12), 'a');        // snap radius grows by 12
  const twins = [{ id: 'z', x: -10, y: 0, body: 1, pad: 30 }, { id: 'y', x: 10, y: 0, body: 1, pad: 30 }];
  assert.equal(pickNode({ x: 0, y: 5 }, twins), 'y');
  assert.equal(pickNode({ x: 0, y: 5 }, twins, 0, (id) => id !== 'y'), 'z');
});

test('lanes: parallel and reciprocal synapses get centred offsets; loops count up', () => {
  const l = lanes([
    { id: 'e1', from: 'a', to: 'b' }, { id: 'e2', from: 'b', to: 'a' }, { id: 'e3', from: 'c', to: 'd' },
    { id: 's1', from: 'a', to: 'a' }, { id: 's2', from: 'a', to: 'a' },
  ]);
  assert.equal(l.get('e1'), -0.5); assert.equal(l.get('e2'), 0.5); assert.equal(l.get('e3'), 0);
  assert.equal(l.get('s1'), 0); assert.equal(l.get('s2'), 1);
});

test('spread: keeps order, enforces the gap, moves as little as possible', () => {
  assert.deepEqual(spread([0, 1, 2], 0.5), [0, 1, 2]);
  const out = spread([0, 0, 0], 0.3);
  close(out[0], -0.3, 1e-12); close(out[1], 0, 1e-12); close(out[2], 0.3, 1e-12);
});

test('terminalAngles: the 3-4 basket fan keeps order and the minimum gap', () => {
  // six ends on the left of a node (three in from pyramidal cells, three out to them),
  // asking for nearly the same angles
  const deg = Math.PI / 180;
  const ends = [];
  for (const [i, a] of [[1, 160], [2, 180], [3, 200]]) {
    ends.push({ key: `in${i}`, angle: a * deg + 0.05, dir: 1, id: `in${i}` });
    ends.push({ key: `out${i}`, angle: a * deg - 0.05, dir: 0, id: `out${i}` });
  }
  const gap = 0.4;
  const got = terminalAngles(ends, gap);
  const wrap = (a) => (a < 0 ? a + 2 * Math.PI : a);
  const order = [...got.entries()].sort((p, q) => wrap(p[1]) - wrap(q[1]));
  assert.deepEqual(order.map(([k]) => k), ['out1', 'in1', 'out2', 'in2', 'out3', 'in3']);
  for (let i = 1; i < order.length; i++) assert.ok(wrap(order[i][1]) - wrap(order[i - 1][1]) >= gap - 1e-9);
  // centred on where they asked to be (180 degrees)
  const mean = order.reduce((s, [, a]) => s + wrap(a), 0) / order.length;
  close(mean, Math.PI, 1e-9);
});

test('terminalAngles: ends across the -pi/pi seam stay together', () => {
  const got = terminalAngles([{ key: 'a', angle: Math.PI - 0.01, dir: 0, id: 'a' }, { key: 'b', angle: -Math.PI + 0.01, dir: 0, id: 'b' }], 0.3);
  const d = Math.abs(((got.get('a') - got.get('b') + 3 * Math.PI) % (2 * Math.PI)) - Math.PI);
  close(d, 0.3, 1e-9);
});

test('bodyReach and cubicEdge end on the outlines', () => {
  close(bodyReach({ r: 20 }, 1), 20);
  close(bodyReach({ hw: 30, hh: 10 }, 0), 30);
  close(bodyReach({ hw: 30, hh: 10 }, Math.PI / 2), 10);
  const e = cubicEdge({ x: 0, y: 0 }, { x: 200, y: 0 }, 0, Math.PI, 22, 24);
  close(e.p0.x, 22); close(e.p1.x, 176);
  assert.match(e.d, /^M22\.0,0\.0 C/);
  close(e.at(0).x, 22); close(e.at(1).x, 176);
});

test('lastAtOrBefore finds the latest event at or before t', () => {
  const a = [1, 3, 3, 8];
  assert.equal(lastAtOrBefore(a, 0), -1);
  assert.equal(lastAtOrBefore(a, 3), 2);
  assert.equal(lastAtOrBefore(a, 7.9), 2);
  assert.equal(lastAtOrBefore(a, 99), 3);
  assert.equal(lastAtOrBefore(null, 1), -1);
});

test('nodeLabels: stable names, numbered where they repeat', async () => {
  const { nodeLabels } = await import('../src/ui/theme.js');
  const parts = { pyr: { id: 'pyr', name: 'Pyramidal cell', kind: 'cell' }, input: { id: 'input', name: 'Input', kind: 'input' } };
  const build = { nodes: [{ id: 'in', type: 'input', label: 'drive' }, { id: 'p1', type: 'pyr' }, { id: 'p2', type: 'pyr' }], edges: [] };
  const got = nodeLabels(build, parts);
  assert.equal(got.get('in'), 'Drive');
  assert.match(got.get('p1'), / 1$/); assert.match(got.get('p2'), / 2$/);
  assert.equal(got.get('p1').replace(/ 1$/, ''), got.get('p2').replace(/ 2$/, ''));
});
