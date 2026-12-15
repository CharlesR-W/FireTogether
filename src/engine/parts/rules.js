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
    card: 'The synapse grows stronger whenever its input and the cell fire within about 20 ms of each other, in either order. Nothing ever weakens it. In life this is long-term potentiation, induced in seconds and lasting hours to weeks; here a few seconds of training stand in for days of experience.',
    where: 'hippocampus, cortex',
    tau: 20, tauLabel: '20 ms window',
    params: { on: 'exc', eta: 0.03, tau: 20, wmax: 3 },
  },
  hebbscale: {
    kind: 'rule',
    name: 'Hebbian + scaling',
    blurb: 'Hebb, held to the cell\'s set point',
    card: 'Hebbian growth, plus synaptic scaling: the cell keeps a running average of its own rate. While that average is above its usual rate, all of these synapses are multiplied down by the same factor; while it is below, they are multiplied up. In life scaling is slow, hours to days (Turrigiano, 1998); here it takes seconds.',
    where: 'cortex, hippocampus, spinal cord',
    tau: 36e6, tauLabel: 'hours to days',
    params: { on: 'exc', eta: 0.03, tau: 20, wmax: 3, tauScale: 3000 },
  },
  stdp: {
    kind: 'rule',
    name: 'Spike timing (STDP)',
    blurb: 'order matters: before strengthens',
    card: 'If the input fires just before the cell (within about 20 ms), the synapse strengthens; if just after, it weakens. The weakening step is slightly larger than the strengthening one. In brain slices about a minute of repeated pairings changes a synapse for an hour or more.',
    where: 'cortex, hippocampus',
    tau: 20, tauLabel: '±20 ms',
    params: { on: 'exc', aPlus: 0.03, aMinus: 0.045, tau: 20, wmax: 3 },
  },
  antihebb: {
    kind: 'rule',
    name: 'Anti-Hebbian',
    blurb: 'co-activity strengthens inhibition',
    card: 'Compares the two cells it links with each other. Whenever they fire within about 20 ms of each other, an inhibitory synapse grows stronger (an excitatory one grows weaker); an input spike the target does not answer takes back only a tiny step. It has no target rate: it keeps changing for as long as the two cells still fire together.',
    where: 'cerebellum-like circuits, cortex, models of decorrelation',
    tau: 20, tauLabel: '20 ms window',
    params: { on: 'any', eta: 0.03, beta: 0.05, tau: 20, wmax: 3 },
  },
  gated: {
    kind: 'rule',
    name: 'Dopamine-gated',
    blurb: 'learns only when dopamine arrives',
    card: 'A coincidence of input and firing leaves an eligibility trace on the synapse that fades over about a second. The weight grows only if dopamine arrives while the trace lasts, in proportion to both. With no dopamine, nothing changes.',
    where: 'striatum, cortex',
    tau: 1000, tauLabel: '~1 s tag',
    params: { on: 'exc', eta: 0.0003, tau: 20, tauElig: 1000, wmax: 3 },
  },
  istdp: {
    kind: 'rule',
    name: 'Inhibitory plasticity',
    blurb: 'inhibition that learns from timing',
    card: 'Compares its target cell\'s firing with a set rate, about 10 spikes a second. At every input spike this inhibitory synapse shrinks by a fixed step, and it grows whenever input and target fire within about 20 ms of each other; the two cancel at the set rate. So it strengthens while the target fires faster than that, and weakens while it fires slower (Vogels and colleagues, 2011). In auditory cortex inhibition catches up with a change in excitation over hours (Froemke, 2007).',
    where: 'cortex, hippocampus',
    tau: 20, tauLabel: '20 ms window',
    params: { on: 'inh', eta: 0.01, tau: 20, wmax: 6, targetHz: 10 },
  },
};
