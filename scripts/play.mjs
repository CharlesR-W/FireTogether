#!/usr/bin/env node
// Play a level from the terminal, seeing only what a player sees. For blind playtests.
//   node scripts/play.mjs <id>                 the job card, house rules, parts on offer, the starting build
//   node scripts/play.mjs <id> build.json      run a build: refusals, or each test's readouts and failure line
//   node scripts/play.mjs <id> --hint 1|2      a hint
//   node scripts/play.mjs <id> build.json --debrief   after a pass: reveal, experiment, statements
//   node scripts/play.mjs --list
// Never prints the reference or the wrong builds.
import fs from 'node:fs';
import { chapters, levelById } from '../src/levels/index.js';
import { parts } from '../src/engine/parts/index.js';
import { runLevel } from '../src/game/run.js';

const argv = process.argv.slice(2);
const out = (s = '') => process.stdout.write(s + '\n');
if (argv[0] === '--list' || !argv.length) {
  for (const c of chapters) { out(`${c.chapter.n}. ${c.chapter.title}`); for (const l of c.levels) out(`  ${l.id}  ${l.title}`); }
  process.exit(0);
}
const level = typeof levelById === 'function' ? levelById(argv[0]) : levelById[argv[0]];
if (!level) { out(`no level ${argv[0]}`); process.exit(2); }
const chap = chapters.find((c) => c.levels.includes(level))?.chapter;
const flag = (k) => argv.includes(k);
const hintAt = argv.indexOf('--hint');
const file = argv.slice(1).find((a) => !a.startsWith('--') && a.endsWith('.json'));

const card = (id) => {
  const p = parts[id];
  if (!p) return `  ${id}: (unknown part)`;
  return `  ${id}: ${p.name}${p.tauLabel ? ` [${p.tauLabel}]` : ''} · ${p.blurb || ''}\n      ${p.card || ''}${p.where ? `\n      Found: ${p.where}` : ''}`;
};

if (hintAt >= 0) { out(level.hints?.[Number(argv[hintAt + 1]) - 1] || '(no such hint)'); process.exit(0); }

if (!file) {
  out(`${level.id} ${level.title} · ${level.client}  (${level.engine || 'spiking'} engine)`);
  if (chap) out(`Chapter ${chap.n}: ${chap.title}. ${chap.intro}\nHouse rule of this chapter: ${chap.rule}`);
  out(`\nJOB: ${level.job}`);
  out(`TESTS: ${level.tests.map((t) => t.name).join(' | ')}`);
  if (level.rules?.length) out(`LEVEL RULES: ${level.rules.map((r) => (typeof r === 'function' ? '(a special rule)' : r)).join(', ')}`);
  const pal = level.palette || {};
  out('\nPARTS ON OFFER');
  for (const k of ['cells', 'receptors', 'channels', 'rules', 'drugs']) {
    if (pal[k]?.length) { out(` ${k}:`); for (const id of pal[k]) out(card(id)); }
  }
  const given = [...new Set((level.start?.nodes || []).map((n) => n.type))].filter((t) => !(pal.cells || []).includes(t));
  if (given.length) { out(' parts the level placed (their cards):'); for (const id of given) out(card(id)); }
  if (pal.stp) out(' short-term plasticity on a synapse (stp): "dep" = depressing: each spike uses up some of the ready transmitter, which refills over about half a second; "fac" = facilitating: calcium left in the terminal makes each spike in a quick train release more than the last');
  if (pal.doses?.length) out(` doses: each drug can be given at ${pal.doses.join(', ')} times the standard dose; write a drug as {"id": "<drug>", "dose": <one of these>} instead of "<drug>" in the build's drugs list (a bare id means dose 1)`);
  const special = (level.rules || []).filter((r) => typeof r === 'function').length;
  if (special) out(` (${special} special rule(s) for this level: the editor says what they are when a build breaks them)`);
  const rest = Object.fromEntries(Object.entries(pal).filter(([k]) => !['cells', 'receptors', 'channels', 'rules', 'drugs'].includes(k)));
  out(` other palette settings: ${JSON.stringify(rest)}`);
  out('\nSTARTING BUILD (fixed parts are the level\'s; add your own nodes and edges to this JSON)');
  out(JSON.stringify(level.start, null, 1));
  process.exit(0);
}

const build = JSON.parse(fs.readFileSync(file, 'utf8'));
const res = runLevel(level, build);
if (res.errors.length) { out('REFUSED'); for (const e of res.errors) out(`  [${e.rule}] ${e.text}`); process.exit(1); }
for (const t of res.tests) {
  out(`${t.pass ? 'PASS' : 'FAIL'}  ${t.name}`);
  for (const r of t.readouts) out(`      ${r.label}: ${r.value}${r.ok === false ? '  ✗' : r.ok ? '  ✓' : ''}`);
  if (t.fail) out(`      → ${t.fail.text}`);
}
const ref = res.pass ? ` · the brain's: ${JSON.stringify(runLevel(level, level.reference).score)}` : '';
out(`\n${res.pass ? 'LEVEL PASSED' : 'not yet'} · your score: ${JSON.stringify(res.score)}${ref}`);
if (res.pass && flag('--debrief')) {
  out(`\nREVEAL: ${level.reveal.title}\n${level.reveal.text}`);
  const x = level.experiment;
  if (x) out(`\nEXPERIMENT: ${x.question}\n  options: ${x.options.join(' | ')}\n  answer: ${x.options[x.answer]}\n  ${x.after}\n  card: ${x.card ? `${x.card.q} → ${x.card.a}` : ''}`);
  for (const s of level.notebook || []) out(`\nSTATEMENT: ${s.text}\n  ${s.blanks.map((b, i) => `{${i}} = ${b.answer}  (from ${b.options.join(', ')})`).join('\n  ')}\n  card: ${s.card.q} → ${s.card.a}`);
}
process.exit(res.pass ? 0 : 1);
