// The parts registry: one flat map from part id to its definition.
// Each domain file default-exports { id: def }. See docs/INTERFACES.md §2.
import cells from './cells.js';
import channels from './channels.js';
import receptors from './receptors.js';
import rules from './rules.js';
import populations, { rules as rateRules } from './populations.js';
import modulators from './modulators.js';
import drugs from './drugs.js';

export const parts = { ...cells, ...channels, ...receptors, ...rateRules, ...rules, ...populations, ...modulators, ...drugs };
for (const [id, p] of Object.entries(parts)) p.id = id;
export const part = (id) => {
  const p = parts[id];
  if (!p) throw new Error(`unknown part: ${id}`);
  return p;
};
