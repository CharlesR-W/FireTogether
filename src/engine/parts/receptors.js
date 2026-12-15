// Part definitions: receptors, i.e. synapse kinds (kind 'receptor').
// See docs/INTERFACES.md §2 and the header of src/engine/spiking.js for the model.
// params.g[s-1] is the peak conductance (per ms) of one spike at strength s;
// fractional weights (plasticity) interpolate. The strength meanings are in the
// spiking.js header and tested in test/spiking.test.js.

export default {
  ampa: {
    kind: 'receptor',
    name: 'AMPA',
    blurb: 'fast excitation (glutamate)',
    card: 'The workhorse glutamate receptor. It opens within a millisecond and closes within a few, so each spike gives a brief push towards firing.',
    where: 'almost every excitatory synapse',
    tau: 2, tauLabel: '2 ms',
    sign: +1, transmitter: 'glu',
    params: { pool: 'ampa', tau: 2, E: 0, g: [0.065, 0.12, 0.36] },
  },
  nmda: {
    kind: 'receptor',
    name: 'NMDA',
    blurb: 'slow excitation, needs depolarisation',
    card: 'A glutamate receptor blocked by a magnesium ion at rest. Near rest it passes almost no current; once the cell is already depolarised it conducts, pushing the voltage further up for about 100 ms.',
    where: 'excitatory synapses, alongside AMPA',
    tau: 100, tauLabel: '100 ms',
    sign: +1, transmitter: 'glu',
    params: { pool: 'nmda', tau: 100, E: 0, mg: true, cap: 1, g: [0.018, 0.036, 0.06] },
  },
  gabaa: {
    kind: 'receptor',
    name: 'GABA-A',
    blurb: 'fast inhibition (chloride)',
    card: 'A chloride channel opened by GABA. It opens within a millisecond and its current lasts about 10 ms from most cells; some senders make it last longer, as their cards say. It pulls the voltage towards −70 mV, just below rest, so near rest it mostly clamps the voltage (shunting) rather than pulling it down.',
    where: 'most inhibitory synapses in the brain',
    tau: 10, tauLabel: '10 ms',
    sign: -1, transmitter: 'gaba',
    params: { pool: 'gabaa', tau: 10, E: -70, g: [0.15, 0.45, 0.8] },
  },
  gabab: {
    kind: 'receptor',
    name: 'GABA-B',
    blurb: 'slow, deep inhibition',
    card: 'A GABA receptor that acts through a G protein to open potassium channels. Its current builds up over tens of milliseconds, lasts a few hundred, and pulls the voltage towards −90 mV, well below rest.',
    where: 'cortex, thalamus, hippocampus',
    tau: 200, tauLabel: '~200 ms',
    sign: -1, transmitter: 'gaba',
    params: { pool: 'gabab', tau: 200, rise: 40, E: -90, g: [0.015, 0.03, 0.06] },
  },
  gap: {
    kind: 'receptor',
    name: 'Gap junction',
    blurb: 'electrical link, both ways',
    card: 'A direct pore between two cells. Current flows both ways with no delay, so coupled cells pull each other\'s voltage together and tend to fire in step. No transmitter is involved.',
    where: 'PV basket cells, inferior olive, retina',
    tau: 0.1, tauLabel: 'instant',
    sign: 0, transmitter: null,
    params: { pool: 'gap', g: [0.004, 0.008, 0.016] },
  },
  inject: {
    kind: 'receptor',
    name: 'Electrode',
    blurb: 'injects current',
    card: 'A glass pipette in the cell. It injects whatever current the test sets, measured in units of the current that just brings this cell to threshold.',
    tau: 0.1, tauLabel: 'instant',
    sign: 0, transmitter: 'current',
    params: { pool: 'inject' },
  },
  nach: {
    kind: 'receptor',
    name: 'Nicotinic ACh',
    blurb: 'fast excitation (acetylcholine)',
    card: 'The acetylcholine receptor of muscle and of some neurons: a cation channel that opens within a millisecond, lasts about 3 ms, and pushes the voltage towards 0 mV.',
    where: 'neuromuscular junction, autonomic ganglia, Renshaw cells',
    tau: 3, tauLabel: '3 ms',
    sign: +1, transmitter: 'ach',
    params: { pool: 'nach', tau: 3, E: 0, g: [0.06, 0.12, 0.4] },
  },
};
