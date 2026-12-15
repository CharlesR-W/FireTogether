// Print every sentence the player can read, for proofreading and science review.
// usage: node scripts/dump-text.mjs [chapter number] > text.md
import { chapters } from '../src/levels/index.js';
import { parts } from '../src/engine/parts/index.js';
const only = process.argv[2];
const out = (s = '') => console.log(s);
if (!only) {
  out('# Parts\n');
  for (const [id, p] of Object.entries(parts)) if (p.card || p.blurb) out(`- **${id}** (${p.name || ''}${p.tauLabel ? `, ${p.tauLabel}` : ''}${p.tauSlowLabel ? `, adapts ${p.tauSlowLabel}` : ''}): ${p.blurb || ''} | ${p.card || ''}${p.found ? ` | Found: ${p.found}` : ''}`);
}
for (const { chapter: ch, levels } of chapters) {
  if (only && String(ch.n) !== only) continue;
  out(`\n# Chapter ${ch.n}: ${ch.title}\n${ch.intro || ''}\nHouse rule: ${ch.rule || ''}`);
  for (const L of levels) {
    out(`\n## ${L.id} ${L.title} (${L.client || ''})\nJOB: ${L.job}`);
    for (const h of L.hints || []) out(`HINT: ${h}`);
    out(`REVEAL (${L.reveal?.title}): ${L.reveal?.text}`);
    const x = L.experiment;
    if (x) out(`EXPERIMENT: ${x.question} [${x.options.join(' | ')}] answer: ${x.options[x.answer]}. ${x.after}${x.card ? ` CARD: ${x.card.q} -> ${x.card.a}` : ''}`);
    for (const s of L.notebook || []) out(`STATEMENT${s.told ? ' (told)' : ''}: ${s.text} {${s.blanks.map((b) => b.answer).join('; ')}} CARD: ${s.card.q} -> ${s.card.a}`);
  }
}
