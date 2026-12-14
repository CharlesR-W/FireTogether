// simulate(build, stimulus, opts): dispatches to an engine. See docs/INTERFACES.md §4.
import { simulateSpiking } from './spiking.js';
import { simulateRate } from './rate.js';

export function simulate(build, stimulus, opts = {}) {
  const engine = opts.engine || 'spiking';
  if (engine === 'spiking') return simulateSpiking(build, stimulus, opts);
  if (engine === 'rate') return simulateRate(build, stimulus, opts);
  throw new Error(`unknown engine: ${engine}`);
}
