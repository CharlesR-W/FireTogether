import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ruleText } from '../src/ui/progress.js';
import { slowTau } from '../src/ui/ruler.js';

test('house rules address the player as you', () => {
  assert.equal(ruleText({ rule: 'Every synapse starts the same; the player chooses rules. The player\'s job is routing.' }),
    'Every synapse starts the same; you choose rules. Your job is routing.');
  assert.equal(ruleText({ rule: 'Spikes only.' }), 'Spikes only.');
  assert.equal(ruleText({}), '');
});

test('slow time constants: ms at the top level, days in params when the part adapts', () => {
  const DAY = 86400e3;
  assert.equal(slowTau({ tau: 500, tauSlow: 2 * DAY }), 2 * DAY);
  assert.equal(slowTau({ tau: 500, tauSlow: 3 }), 3 * DAY);            // below tau: can only mean days
  assert.equal(slowTau({ tau: 500, params: { tauSlow: 3, adapt: 0.4 } }), 3 * DAY);
  assert.equal(slowTau({ tau: 500, params: { tauSlow: 3, adapt: 0 } }), 0);
  assert.equal(slowTau({ tau: 5 }), 0);
});

test('the experiment names channel changes', async () => {
  const { describeChange } = await import('../src/ui/experiment.js');
  const parts = { pyr: { name: 'Pyramidal cell', params: { channels: ['kca'] } }, kca: { name: 'K(Ca) channel' }, hcn: { name: 'HCN channel' } };
  const ref = { nodes: [{ id: 'a', type: 'pyr' }], edges: [] };
  assert.equal(describeChange(ref, { nodes: [{ id: 'a', type: 'pyr', channels: [] }], edges: [] }, parts), 'K(Ca) removed from the pyramidal cell');
  assert.equal(describeChange(ref, { nodes: [{ id: 'a', type: 'pyr', channels: ['kca', 'hcn'] }], edges: [] }, parts), 'HCN added to the pyramidal cell');
});

test('a level lists its own rules, function rules by their label', async () => {
  const { levelRuleLines } = await import('../src/ui/palette.js');
  const fn = () => null; fn.label = 'Wire as the thalamus is wired.';
  const lines = levelRuleLines({ rules: ['inputs-excite', 'weights', fn, () => null], palette: { strength: 2 } });
  assert.equal(lines[0].name, 'Long wires excite');
  assert.match(lines[1].text, /strength 2/);
  assert.equal(lines[2].text, 'Wire as the thalamus is wired.');
  assert.ok(lines[3].text.length > 10);
});
