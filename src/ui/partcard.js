// A part's card: name, blurb, card text, where, timescale. Used by the
// palette, the inspector and the notebook's encyclopaedia.
import { h } from './dom.js';
import { glyphIcon, role, tauText, receptorColour } from './theme.js';

const KIND = { cell: 'cell', channel: 'channel', receptor: 'receptor', rule: 'plasticity rule', population: 'population', modulator: 'modulator', drug: 'drug' };

export function partColourClass(parts, id) {
  const p = parts[id] || {};
  if (p.kind === 'receptor') { const c = receptorColour(p); return c === '#5aa9ff' ? 'inh' : c === '#b58cff' ? 'mod' : 'exc'; }
  if (p.kind === 'cell' || p.kind === 'population' || p.kind === 'modulator') return role(parts, id);
  if (p.kind === 'drug') return 'mod';
  return '';
}

export function partCard(parts, id, { icon = true, extra = null, name = true } = {}) {
  const p = parts[id];
  if (!p) return h('div', { class: 'card' }, `Unknown part: ${id}`);
  const hasGlyph = icon && ['cell', 'population', 'modulator'].includes(p.kind);
  return h('div', { class: 'card' },
    name ? h('div', { class: `name ${partColourClass(parts, id)}` }, hasGlyph ? glyphIcon(parts, id, 20) : null, p.name || id) : null,
    p.blurb ? h('div', { class: 'blurb' }, p.blurb) : null,
    p.card ? h('div', { class: 'text' }, p.card) : null,
    h('div', { class: 'meta' },
      h('span', null, KIND[p.kind] || p.kind),
      p.where ? h('span', null, 'found in ', h('b', { style: { fontFamily: 'inherit' } }, p.where)) : null,
      p.tau != null || p.tauLabel ? h('span', null, 'timescale ', h('b', null, tauText(p))) : null),
    extra);
}
