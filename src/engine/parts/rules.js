// Part definitions: long-term plasticity rules for synapses (kind 'rule').
// See the header of src/engine/spiking.js for the exact update equations.
// Weights are in strength units (a weight of 2 acts like strength 2), bounded
// in [0, wmax]. Learning is compressed: tens of seconds of simulated
// experience do what takes minutes to hours in life.
// params.on: which synapses the rule may be put on ('exc', 'inh' or 'any').

export default {
  hebb: {
    kind: 'rule',
    name: 'Hebbian',
    blurb: 'fire together, wire together',
    card: 'The synapse grows stronger whenever its input and the cell fire within about 20 ms of each other. Nothing ever weakens it. In life this is long-term potentiation: NMDA receptors let in calcium, and the synapse adds AMPA receptors. It is induced in seconds and lasts hours to weeks; here a few seconds of training stand in for days of experience.',
    where: 'hippocampus, cortex',
    tau: 20, tauLabel: '20 ms window',
    params: { on: 'exc', eta: 0.03, tau: 20, wmax: 3 },
  },
  hebbscale: {
    kind: 'rule',
    name: 'Hebbian + scaling',
    blurb: 'Hebb, held to the cell\'s set point',
    card: 'Hebbian growth, plus synaptic scaling: when the cell fires above its usual rate for a long time, it turns all of these synapses down by the same factor, and turns them up when it is too quiet. Proportions survive, so what Hebb learned is kept while the total stays in bounds. In life scaling is slow, hours to days (Turrigiano, 1998); here it takes seconds.',
    where: 'cortex, hippocampus, spinal cord',
    tau: 36e6, tauLabel: 'hours to days',
    params: { on: 'exc', eta: 0.03, tau: 20, wmax: 3, tauScale: 3000 },
  },
  stdp: {
    kind: 'rule',
    name: 'Spike timing (STDP)',
    blurb: 'order matters: before strengthens',
    card: 'If the input fires just before the cell (within about 20 ms), the synapse strengthens; if just after, it weakens. Weakening is slightly stronger, so inputs that do not help the cell fire fade away. In brain slices about a minute of repeated pairings changes a synapse for an hour or more.',
    where: 'cortex, hippocampus',
    tau: 20, tauLabel: '±20 ms',
    params: { on: 'exc', aPlus: 0.03, aMinus: 0.045, tau: 20, wmax: 3 },
  },
  antihebb: {
    kind: 'rule',
    name: 'Anti-Hebbian',
    blurb: 'co-activity strengthens inhibition',
    card: 'When the two cells it links fire together, an inhibitory synapse grows stronger (an excitatory one grows weaker); when they fire apart, it slowly relaxes. Used on lateral connections, it pushes neighbours to respond to different things.',
    where: 'cerebellum-like circuits, cortex, models of decorrelation',
    tau: 20, tauLabel: '20 ms window',
    params: { on: 'any', eta: 0.03, beta: 0.05, tau: 20, wmax: 3 },
  },
  gated: {
    kind: 'rule',
    name: 'Dopamine-gated',
    blurb: 'learns only when dopamine arrives',
    card: 'A coincidence of input and firing leaves a tag on the synapse that fades over about a second. The weight changes only if dopamine arrives while the tag is still there. This "three-factor" rule lets a later reward decide which coincidences count.',
    where: 'striatum, cortex',
    tau: 1000, tauLabel: '~1 s tag',
    params: { on: 'exc', eta: 0.0003, tau: 20, tauElig: 1000, wmax: 3 },
  },
  istdp: {
    kind: 'rule',
    name: 'Inhibitory plasticity',
    blurb: 'tunes inhibition to a target rate',
    card: 'An inhibitory synapse that strengthens whenever its target fires above a set rate and weakens when it fires below it. Without anyone tuning it, inhibition comes to balance excitation (Vogels and colleagues, 2011). In auditory cortex inhibition catches up with a change in excitation over minutes to hours.',
    where: 'cortex, hippocampus',
    tau: 20, tauLabel: '20 ms window',
    params: { on: 'inh', eta: 0.01, tau: 20, wmax: 6, targetHz: 10 },
  },
};
