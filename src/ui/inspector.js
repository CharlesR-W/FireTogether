// The synapse editor (for a new synapse) and the inspector for a selected node
// or edge. Both return plain content elements; the shell mounts them in its rail.
import { h, fill } from './dom.js';
import { transmitterOf, tauText, shortName, receptorRole, nodeLabels } from './theme.js';
import { partCard } from './partcard.js';
import { state } from './store.js';

const TX_NAME = { glu: 'glutamate', gaba: 'GABA', ach: 'acetylcholine', da: 'dopamine', ne: 'noradrenaline', '5ht': 'serotonin', inject: 'current', current: 'current' };
// [value, chip label, -, what it does (tooltip, and the note under the row), short blurb (parts list)]
export const STP = [
  ['none', 'none', null, 'Every spike gives the same kick.'],
  ['dep', 'depress', null, 'Depressing: the first spike of a burst hits hardest. The synapse runs short of transmitter and takes about half a second to recover, so it answers change more than steady firing.', 'first spike hits hardest; recovers in ~0.5 s'],
  ['fac', 'facilitate', null, 'Facilitating: a lone spike barely registers, and each quick follow-up hits harder, for about half a second. It answers bursts, not single spikes.', 'each quick follow-up spike hits harder'],
];

/** Receptors this sender may use under Dale's principle, from the level's palette. */
export function allowedReceptors(parts, level, sender) {
  const tx = transmitterOf(parts, sender);
  const ids = [...(level.palette?.receptors || [])];
  const electrode = parts[sender.type]?.params?.special === 'current' || tx === 'current' || tx === 'inject';
  if (electrode && parts.inject && !ids.includes('inject')) ids.push('inject');
  const special = parts[sender.type]?.params?.special;
  // A receptor with no transmitter (gap junction) links any two cells.
  return ids.filter((id) => parts[id] && (parts[id].transmitter === tx || (parts[id].transmitter == null && !special)));
}

function chips(options, value, onPick, cls = () => '') {
  return options.map(([v, label, extra, title]) => {
    const b = h('button', { class: `chip ${cls(v)}${v === value ? ' on' : ''}`, type: 'button', 'data-v': String(v), title: title || null }, label, extra ? h('span', { class: 'tau' }, extra) : null);
    b.addEventListener('click', (ev) => { ev.stopPropagation(); onPick(v); });
    return b;
  });
}

const row = (k, ...kids) => h('div', { class: 'row' }, h('span', { class: 'k' }, k), h('span', { class: 'opts' }, ...kids));

/** The option rows shared by the popover and the edge inspector. */
function edgeOptions(parts, level, spec, set, allowed, ends = {}) {
  const pal = level.palette || {};
  const rcls = (id) => { const r = parts[id] ? receptorRole(parts[id]) : 'exc'; return r === 'input' ? 'exc' : r; };
  const rows = [
    row('receptor', ...chips(allowed.map((id) => [id, shortName(parts[id]), tauText(parts[id])]), spec.receptor, (v) => set({ receptor: v, ...(ruleFits(parts, spec.rule, v) ? {} : { rule: 'none' }) }), rcls)),
  ];
  // 'weights' house rule: no one sets the weights, so strength is not offered
  if (fixedStrength(level) == null) rows.push(row('strength', ...chips([[1, '1'], [2, '2'], [3, '3']], spec.strength, (v) => set({ strength: v }))));
  else rows.push(row('strength', h('span', { class: 'fixednote' }, `${fixedStrength(level)}, the same for all. No one sets the weights here: learning does.`)));
  const stps = pal.stp === true ? STP : Array.isArray(pal.stp) && pal.stp.length ? STP.filter(([v]) => v === 'none' || pal.stp.includes(v)) : null;
  if (stps) {
    rows.push(row('short-term', ...chips(stps, spec.stp || 'none', (v) => set({ stp: v }))));
    rows.push(h('div', { class: 'note' }, STP.find(([v]) => v === (spec.stp || 'none'))?.[3] || ''));
  }
  // learning rules that suit this receptor's sign (rule.params.on: 'exc' | 'inh' | 'any')
  const rules = (pal.rules || []).filter((id) => ruleFits(parts, id, spec.receptor));
  if (pal.rules?.length) rows.push(row('learning', ...chips([['none', 'none'], ...rules.map((id) => [id, shortName(parts[id])])], spec.rule || 'none', (v) => set({ rule: v }))));
  // projections between populations of several units: how unit maps to unit
  const nf = unitsOf(parts, ends.from), nt = unitsOf(parts, ends.to);
  if (pal.maps?.length && (nf > 1 || nt > 1)) {
    const auto = nf === 1 || nt === 1 ? 'all' : nf === nt && ends.from !== ends.to ? 'topo' : 'all';
    rows.push(row('map', ...chips(pal.maps.filter((m) => MAPS[m]).map((m) => [m, MAPS[m][0]]), spec.map || auto, (v) => set({ map: v }))));
    rows.push(h('div', { class: 'note' }, MAPS[spec.map || auto]?.[1] || ''));
  }
  if (pal.delays?.length) rows.push(row('delay', ...chips(pal.delays.map((d) => [d, `${d} ms`]), spec.delay ?? 1, (v) => set({ delay: v }))));
  return rows;
}

const MAPS = {
  topo: ['matched', 'Each unit talks to its own partner: unit 1 to unit 1, and so on.'],
  all: ['to all', 'Each unit gets the average of all the sending units.'],
  random: ['scattered', 'Each unit gets a fixed random handful of the sending units.'],
};
const unitsOf = (parts, n) => (n ? n.opts?.units ?? parts[n.type]?.params?.units ?? 1 : 1);

function ruleFits(parts, rule, receptor) {
  const on = parts[rule]?.params?.on;
  if (!rule || rule === 'none' || !receptor || !on || on === 'any') return true;
  const sign = parts[receptor]?.sign ?? 0;
  return on === 'exc' ? sign > 0 : sign < 0;
}

/** The strength every new synapse must have under the 'weights' house rule, else null. */
export function fixedStrength(level) {
  return (level.rules || []).includes('weights') ? level.palette?.strength ?? 1 : null;
}

function daleNote(parts, sender, allowed, who = sender.label || parts[sender.type]?.name || sender.type) {
  const tx = transmitterOf(parts, sender);
  if (!allowed.length) return h('div', { class: 'note' }, `${who} releases ${TX_NAME[tx] || tx}, and this job has no receptor for it (Dale's principle).`);
  return h('div', { class: 'note' }, `${who} releases ${TX_NAME[tx] || tx}, so only these receptors (Dale's principle).`);
}

/**
 * Editor for a new synapse. ctx: { parts, level, from (node), to (node), build?,
 * onCreate(spec), onCancel() }. Returns the element. `host` and `at` are
 * ignored except that an element given as `host` receives it, for older callers.
 */
export function synapsePopover(ctx) {
  const { parts, level, from, to } = ctx;
  const allowed = allowedReceptors(parts, level, from);
  const spec = { receptor: allowed.length === 1 ? allowed[0] : null, strength: fixedStrength(level) ?? 2, stp: 'none', rule: 'none', delay: level.palette?.delays?.[0] ?? 1 };
  const el = h('div', { class: 'popover', role: 'group', 'aria-label': 'New synapse' });
  const names = labelsFor(ctx);
  el.addEventListener('pointerdown', (e) => e.stopPropagation());
  const add = h('button', { class: 'btn go small', type: 'button' }, 'Add synapse');
  add.addEventListener('click', () => spec.receptor && ctx.onCreate({ ...spec }));
  const cancel = h('button', { class: 'btn small', type: 'button' }, 'Cancel');
  cancel.addEventListener('click', () => ctx.onCancel());
  const draw = () => {
    add.disabled = !spec.receptor;
    fill(el,
      h('div', { class: 'title' }, `${names(from)} → ${names(to)}`),
      daleNote(parts, from, allowed, names(from)),
      ...edgeOptions(parts, level, spec, (patch) => { Object.assign(spec, patch); draw(); }, allowed, { from, to }),
      h('div', { class: 'row foot' }, cancel, add));
  };
  draw();
  // Enter adds the synapse, except on a button: Cancel and the chips handle Enter themselves
  el.addEventListener('keydown', (e) => { if (e.key === 'Enter' && spec.receptor && !e.target.closest?.('button')) ctx.onCreate({ ...spec }); });
  if (ctx.host instanceof Element) ctx.host.append(el);
  return el;
}

/** Keep a float inside its host, near a client point (kept for older callers; the bench no longer floats panels). */
export function place(el, host, at) {
  host.append(el);
  const hr = host.getBoundingClientRect(), r = el.getBoundingClientRect();
  let x = at.x - hr.left + 14, y = at.y - hr.top - 20;
  if (x + r.width > hr.width - 6) x = at.x - hr.left - r.width - 14;
  x = Math.max(6, Math.min(x, hr.width - r.width - 6));
  y = Math.max(6, Math.min(y, hr.height - r.height - 6));
  Object.assign(el.style, { left: `${x}px`, top: `${y}px` });
}

const name = (parts, n) => n.label || parts[n.type]?.name || n.type;

/** The bench's names for nodes ("Pyramidal 1"), so panels and drawing agree. */
function labelsFor(ctx) {
  const build = ctx.build || state?.build;
  let map = null;
  try { map = build ? nodeLabels(build, ctx.parts) : null; } catch { map = null; }
  return (n) => (n && map?.get(n.id)) || (n ? name(ctx.parts, n) : '?');
}

/**
 * Inspector for the selection. ctx: { parts, level, build, sel, scoped(id), canScope,
 * pinned?(id) (the test keeps this cell on the scope), onEdit(fn), onDelete(), onToggleScope(id), onClose() }
 */
export function inspector(ctx) {
  const { parts, level, build, sel } = ctx;
  const el = h('div', { class: 'inspector' });
  el.addEventListener('pointerdown', (e) => e.stopPropagation());
  const names = labelsFor(ctx);
  const close = h('button', { class: 'x', type: 'button', title: 'Close (Esc)', 'aria-label': 'Close' }, '×');
  close.addEventListener('click', ctx.onClose);
  const del = h('button', { class: 'btn small danger', type: 'button' }, 'Delete');
  del.addEventListener('click', ctx.onDelete);

  if (sel.kind === 'node') {
    const n = build.nodes.find((x) => x.id === sel.id);
    if (!n) return null;
    const p = parts[n.type] || {};
    const shown = names(n);
    const kids = [h('div', { class: 'title' }, shown, n.port ? h('span', { class: 'port' }, `port ${n.port}`) : null, close)];
    kids.push(partCard(parts, n.type, { icon: false, name: shown !== p.name }));
    const chans = level.palette?.channels || [];
    const editable = chans.length && (n.opts?.editable || !n.fixed);
    if (chans.length && p.kind === 'cell' && n.type !== 'input' && n.type !== 'current') {
      const have = n.channels || p.params?.channels || [];
      if (editable) {
        kids.push(row('channels', ...chips(chans.map((c) => [c, shortName(parts[c]), tauText(parts[c])]), null, (c) => ctx.onEdit((b) => {
          const m = b.nodes.find((x) => x.id === n.id);
          const cur = new Set(m.channels || p.params?.channels || []);
          cur.has(c) ? cur.delete(c) : cur.add(c);
          m.channels = [...cur];
        }))));
        for (const b of kids.at(-1).querySelectorAll('.chip')) if (have.includes(b.dataset.v)) b.classList.add('on');
      } else if (have.length) kids.push(row('channels', h('span', { class: 'mono dim' }, have.map((c) => shortName(parts[c])).join(', '))));
    }
    const foot = h('div', { class: 'row foot' });
    if (ctx.canScope && ctx.pinned?.(n.id)) {
      // the test reads this cell, so the scope always shows it: say so rather than offer a toggle that cannot work
      foot.append(h('button', { class: 'btn small scope-toggle on', type: 'button', disabled: true, 'aria-pressed': 'true',
        title: 'This test reads this cell, so it stays on the scope.' }, 'On scope for this test'));
    } else if (ctx.canScope && ctx.onToggleScope) {
      const on = !!ctx.scoped?.(n.id);
      const sc = h('button', { class: `btn small scope-toggle${on ? ' on' : ''}`, type: 'button', 'aria-pressed': String(on) }, on ? 'Remove from scope' : 'Show on scope');
      sc.addEventListener('click', () => ctx.onToggleScope(n.id));
      foot.append(sc);
    }
    foot.append(h('span', { class: 'grow' }));
    if (n.fixed) foot.append(h('span', { class: 'supplied', title: 'This part comes with the job and cannot be removed.' }, 'Supplied'));
    else foot.append(del);
    kids.push(foot);
    fill(el, ...kids);
    return el;
  }

  const e = build.edges.find((x) => x.id === sel.id);
  if (!e) return null;
  const from = build.nodes.find((x) => x.id === e.from), to = build.nodes.find((x) => x.id === e.to);
  // only a synapse the level marks fixed is locked; other starting synapses (4-4, 4-7) are the player's to change
  const fixedEdge = !!e.fixed || (level.start?.edges || []).some((x) => x.id === e.id && x.fixed);
  const allowed = allowedReceptors(parts, level, from);
  if (e.receptor && !allowed.includes(e.receptor)) allowed.unshift(e.receptor);
  const set = (patch) => ctx.onEdit((b) => Object.assign(b.edges.find((x) => x.id === e.id), patch));
  fill(el,
    h('div', { class: 'title' }, `${names(from)} → ${names(to)}`, close),
    ...(fixedEdge ? [] : edgeOptions(parts, level, e, set, allowed, { from, to })),
    parts[e.receptor] ? h('div', { class: 'card' }, partCard(parts, e.receptor)) : null,
    e.rule && e.rule !== 'none' && parts[e.rule] ? h('div', { class: 'card' }, partCard(parts, e.rule)) : null,
    h('div', { class: 'row foot' }, h('span', { class: 'grow' }), fixedEdge ? h('span', { class: 'supplied', title: 'This synapse comes with the job and cannot be removed.' }, 'Supplied') : del));
  return el;
}
