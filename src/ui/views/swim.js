// Behaviour view 'swim': a top-down swimming body driven by ports 'left' and
// 'right'. Left activity bends the body to the left and right activity to the
// right, travelling tail-wards. Alternation swims forward; firing together
// stiffens the body; silence drifts. Loops over the result's duration.
import { h, s, fill } from '../dom.js';

const SEG = 16;

function activity(result, id, tt) {
  const nd = result?.nodes?.[id];
  const out = new Float32Array(tt.length);
  if (!nd) return out;
  if (nd.spikes) {
    // exponential filter of the spike train, tau 40 ms
    const dt = tt[1] - tt[0], decay = Math.exp(-dt / 40);
    let k = 0, a = 0;
    for (let i = 0; i < tt.length; i++) {
      a *= decay;
      while (k < nd.spikes.length && nd.spikes[k] <= tt[i]) { a += 1; k++; }
      out[i] = a;
    }
  } else if (nd.rate && result.t) {
    let j = 0;
    for (let i = 0; i < tt.length; i++) { while (j < result.t.length - 1 && result.t[j + 1] <= tt[i]) j++; out[i] = nd.rate[j]; }
  }
  return out;
}

export function render(container, { result, ports }) {
  if (container._stop) container._stop();
  const stage = h('div', { class: 'stage' });
  const status = h('div', { class: 'mono', style: { fontSize: '11px', color: '#8d98a8', display: 'flex', justifyContent: 'space-between' } });
  fill(container, h('h3', null, 'Behaviour', h('span', { class: 'sub' }, '· swim')), stage, status);
  const W = 180, H = 200;
  const svg = s('svg', { viewBox: `0 0 ${W} ${H}`, preserveAspectRatio: 'xMidYMid meet' });
  stage.append(svg);
  const water = s('g'); const body = s('path', { fill: 'none', stroke: '#c9d1dc', 'stroke-width': 7, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' });
  const head = s('circle', { r: 5.5, fill: '#e3e8ef' });
  svg.append(s('rect', { width: W, height: H, fill: '#161b23', rx: 6 }), water, body, head);
  const dots = Array.from({ length: 26 }, (_, i) => ({ x: (i * 53) % W, y: (i * 97) % H }));
  const dotEls = dots.map(() => { const c = s('circle', { r: 1.3, fill: '#3a4352' }); water.append(c); return c; });

  if (!result) { status.textContent = 'Run the tests to see it move.'; drawBody(body, head, () => 0, 0, W, H); return; }
  const D = result.duration || 1000;
  const N = 600, tt = new Float32Array(N);
  for (let i = 0; i < N; i++) tt[i] = (i / (N - 1)) * D;
  const aL = activity(result, ports?.left, tt), aR = activity(result, ports?.right, tt);
  let max = 1e-6; for (let i = 0; i < N; i++) max = Math.max(max, aL[i], aR[i]);
  const bend = new Float32Array(N), both = new Float32Array(N), speed = new Float32Array(N);
  for (let i = 0; i < N; i++) { bend[i] = (aL[i] - aR[i]) / max; both[i] = Math.min(aL[i], aR[i]) / max; }
  // forward speed follows how much the bend is changing (alternation), smoothed
  let sp = 0;
  for (let i = 1; i < N; i++) { sp = 0.94 * sp + 0.06 * Math.min(1, Math.abs(bend[i] - bend[i - 1]) * 40); speed[i] = sp; }

  const playMs = Math.max(3000, Math.min(8000, D * 2));
  let start = null, raf = 0, offset = 0, last = null;
  const frame = (now) => {
    if (!container.isConnected) return;
    start ??= now;
    const f = ((now - start) % playMs) / playMs;
    const i = Math.min(N - 1, Math.floor(f * N));
    const lag = 7; // samples of delay per few segments: the wave travels tail-wards
    const angleAt = (k) => {
      const j = Math.max(0, i - Math.round((k * lag) / 3));
      const stiff = both[j] > 0.35 ? 0.15 : 1;
      return bend[j] * 0.5 * stiff + (stiff < 1 ? Math.sin(now / 25 + k) * 0.03 : 0);
    };
    const moving = speed[i];
    const dtv = last == null ? 0 : Math.min(50, now - last);
    last = now;
    offset += dtv * (0.012 + moving * 0.09);
    dots.forEach((d, k) => { dotEls[k].setAttribute('cx', ((d.x - offset * (0.6 + (k % 3) * 0.2)) % W + W) % W); dotEls[k].setAttribute('cy', d.y + (moving < 0.1 ? Math.sin(now / 900 + k) * 2 : 0)); });
    const drift = moving < 0.1 && both[i] < 0.35 ? Math.sin(now / 1100) * 0.25 : 0;
    drawBody(body, head, angleAt, drift, W, H);
    const state = both[i] > 0.35 ? 'stiff' : moving > 0.15 ? 'swimming' : bend[i] === 0 && both[i] === 0 ? 'drifting' : 'turning';
    status.replaceChildren(h('span', null, `t ${Math.round(tt[i])} ms`), h('span', { style: { color: state === 'swimming' ? '#4cd07d' : '#c9d1dc' } }, state));
    raf = requestAnimationFrame(frame);
  };
  raf = requestAnimationFrame(frame);
  container._stop = () => cancelAnimationFrame(raf);
}

function drawBody(body, head, angleAt, drift, W, H) {
  // head at right of centre, body trailing left; each segment turns by angleAt(k)
  const L = 7.2;
  let x = W * 0.68, y = H / 2, a = Math.PI + drift;
  const pts = [[x, y]];
  for (let k = 0; k < SEG; k++) {
    a += angleAt(k) * 0.35;
    x += Math.cos(a) * L; y += Math.sin(a) * L;
    pts.push([x, y]);
  }
  body.setAttribute('d', 'M' + pts.map((p) => p.map((v) => v.toFixed(1)).join(',')).join(' L'));
  body.setAttribute('stroke-width', 7);
  head.setAttribute('cx', pts[0][0]); head.setAttribute('cy', pts[0][1]);
}
