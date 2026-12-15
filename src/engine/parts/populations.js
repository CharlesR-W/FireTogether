// Part definitions: populations (kind 'population'), for the rate engine
// (chapters 5-6). See docs/INTERFACES.md §2 and the header of src/engine/rate.js.
//
// params (all rates in Hz, times in ms):
//   base   tonic rate with no input at all (0 = silent at rest)
//   thr    for base 0: how far below threshold the cells rest, in drive units
//          (default 0.15, i.e. under 1 Hz at rest; higher = harder to recruit)
//   ref    a strongly driven rate; strengths are relative to it (see rate.js)
//   max    ceiling
//   tau    population time constant
//   units  default number of sub-populations (node.opts.units overrides)
//   express  modulatory receptors present with no projection (drugs reach them)
//   teacher  its projections carry an error signal for the 'cf' rule
//   basis    { spacing, width }: turns a step of input into a time basis
//   sparse   fraction of units allowed to fire (dentate gyrus; see rate.js)
//   metabolic  (adenosine) its input is the mean activity of all glutamate
//          populations in the build, not its projections
//
// Also exported: `rules`, plasticity rules that only the rate engine has.

const pop = (o) => ({ kind: 'population', ...o, tau: o.params.tau, tauLabel: o.tauLabel ?? `${o.params.tau} ms` });

export default {
  // --- cortex
  ctxE: pop({
    name: 'Cortical pyramidal cells',
    blurb: 'excite; nearly silent at rest',
    card: 'The excitatory cells of the cortex, releasing glutamate. At rest they fire well under 1 Hz and they respond in proportion to their input. They excite each other, so without inhibition a patch of cortex can run away.',
    where: 'cortex',
    sign: +1, transmitter: 'glu',
    params: { base: 0, thr: 0.1, ref: 20, max: 150, tau: 20 },
  }),
  ctxI: pop({
    name: 'Fast inhibitory interneurons',
    blurb: 'inhibit; fast, a few Hz at rest',
    card: 'Local GABA cells, mostly fast-spiking basket cells, that inhibit the pyramidal cells around them. They fire a few times a second at rest and follow their input quickly. Every patch of cortex and hippocampus has them.',
    where: 'cortex, hippocampus',
    sign: -1, transmitter: 'gaba',
    params: { base: 2, ref: 40, max: 300, tau: 8 },
  }),
  // --- thalamus
  thal: pop({
    name: 'Thalamic relay cells',
    blurb: 'relay to cortex; held down at rest',
    card: 'Glutamate cells that pass signals to the cortex: sensory relays, and the motor thalamus that receives the output of the basal ganglia. Left alone they would fire steadily, but pallidal or reticular inhibition usually holds them down.',
    where: 'thalamus',
    sign: +1, transmitter: 'glu',
    params: { base: 15, ref: 40, max: 200, tau: 10 },
  }),
  trn: pop({
    name: 'Thalamic reticular nucleus',
    blurb: 'inhibits the thalamus; a gate',
    card: 'A thin shell of GABA cells around the thalamus. It is excited by both thalamus and cortex and inhibits the relay cells, so when it is driven hard (in sleep, or by attention elsewhere) it shuts the gate between the senses and the cortex.',
    where: 'thalamus (outer shell)',
    sign: -1, transmitter: 'gaba',
    params: { base: 10, ref: 50, max: 300, tau: 10 },
  }),
  // --- basal ganglia
  d1msn: pop({
    name: 'Striatal cells, direct pathway',
    blurb: 'inhibit GPi; silent until driven',
    card: 'Spiny projection neurons of the striatum that carry D1 dopamine receptors and inhibit the internal pallidum directly. They are nearly silent and need strong, converging cortical input to fire. Dopamine through D1 makes them respond more.',
    where: 'striatum (caudate, putamen)',
    sign: -1, transmitter: 'gaba',
    params: { base: 0, thr: 0.25, ref: 20, max: 60, tau: 15 },
  }),
  d2msn: pop({
    name: 'Striatal cells, indirect pathway',
    blurb: 'inhibit GPe; silent until driven',
    card: 'Spiny projection neurons of the striatum that carry D2 dopamine receptors and inhibit the external pallidum. Nearly silent at rest. Dopamine through D2 makes them respond less; without dopamine they become overactive.',
    where: 'striatum (caudate, putamen)',
    sign: -1, transmitter: 'gaba',
    params: { base: 0, thr: 0.25, ref: 20, max: 60, tau: 15 },
  }),
  gpe: pop({
    name: 'External globus pallidus',
    blurb: 'inhibits; fires ~60 Hz at rest',
    card: 'A GABA nucleus that fires tonically at about 60 Hz. It inhibits the subthalamic nucleus and the internal pallidum. Indirect-pathway striatal cells inhibit it, which releases both of its targets.',
    where: 'basal ganglia',
    sign: -1, transmitter: 'gaba',
    params: { base: 60, ref: 100, max: 250, tau: 10 },
  }),
  gpi: pop({
    name: 'Internal pallidus and SNr',
    blurb: 'inhibits thalamus; ~70 Hz at rest',
    card: 'The output of the basal ganglia: the internal globus pallidus and the substantia nigra pars reticulata. Its GABA cells fire tonically at 60 to 80 Hz, holding the motor thalamus and brainstem under a constant brake. An action happens when its channel of this nucleus falls silent.',
    where: 'basal ganglia (output)',
    sign: -1, transmitter: 'gaba',
    params: { base: 70, ref: 100, max: 250, tau: 10 },
  }),
  stn: pop({
    name: 'Subthalamic nucleus',
    blurb: 'excites GPi broadly; ~20 Hz',
    card: 'The only glutamate nucleus inside the basal ganglia. It fires at about 20 Hz and excites the internal pallidum widely, across channels. Cortex drives it directly (the hyperdirect pathway), so a strong cortical signal first tightens the brake everywhere.',
    where: 'basal ganglia',
    sign: +1, transmitter: 'glu',
    params: { base: 20, ref: 40, max: 300, tau: 10 },
  }),
  nac: pop({
    name: 'Nucleus accumbens',
    blurb: 'ventral striatum; silent until driven',
    card: 'The ventral part of the striatum, made of the same kind of spiny GABA cells. It receives dopamine from the ventral tegmental area and helps decide which goals are worth effort. Antipsychotics act here, and drugs of abuse raise dopamine here.',
    where: 'ventral striatum',
    sign: -1, transmitter: 'gaba',
    params: { base: 0, thr: 0.15, ref: 20, max: 60, tau: 15 },
  }),
  // --- cerebellum
  granule: pop({
    name: 'Granule cells',
    blurb: 'time basis; parallel fibres',
    card: 'The most numerous neurons in the brain. Each relays mossy-fibre input through a long parallel fibre that crosses many Purkinje cells. Different granule cells respond at different delays after an input starts, so together they mark the time.',
    where: 'cerebellar cortex',
    sign: +1, transmitter: 'glu',
    params: { base: 0, thr: 0.1, ref: 20, max: 200, tau: 10, units: 12, basis: { spacing: 40, width: 80 } },
  }),
  mli: pop({
    name: 'Basket and stellate cells',
    blurb: 'inhibit Purkinje cells',
    card: 'Molecular-layer interneurons. Parallel fibres excite them and they inhibit Purkinje cells, so the same input both pushes a Purkinje cell up and pulls it down. When parallel-fibre synapses onto the Purkinje cell weaken, the inhibition wins.',
    where: 'cerebellar cortex',
    sign: -1, transmitter: 'gaba',
    params: { base: 10, ref: 30, max: 200, tau: 8 },
  }),
  purkinje: pop({
    name: 'Purkinje cells',
    blurb: 'inhibit deep nuclei; ~50 Hz',
    card: 'The sole output of the cerebellar cortex. They fire simple spikes tonically at 50 to 100 Hz, even with no input, and inhibit the deep nuclei. Each receives 100,000 parallel fibres and a single climbing fibre from the inferior olive, which teaches it.',
    where: 'cerebellar cortex',
    sign: -1, transmitter: 'gaba',
    params: { base: 70, ref: 100, max: 300, tau: 10 },
  }),
  dcn: pop({
    name: 'Deep cerebellar nuclei',
    blurb: 'cerebellar output; ~40 Hz',
    card: 'The output of the cerebellum. Their cells would fire at about 40 Hz on their own, but Purkinje cells inhibit them. A pause in the Purkinje cells lets them fire, and that drives the movement.',
    where: 'cerebellum (deep nuclei)',
    sign: +1, transmitter: 'glu',
    params: { base: 40, ref: 50, max: 200, tau: 10 },
  }),
  io: pop({
    name: 'Inferior olive',
    blurb: 'error signal; ~1 Hz',
    card: 'A brainstem nucleus whose climbing fibres wrap around Purkinje cells, one each. It fires about once a second, and more when something goes wrong (an unexpected touch, a missed target). Each climbing-fibre spike weakens the parallel-fibre synapses that were just active.',
    where: 'medulla',
    sign: +1, transmitter: 'glu',
    params: { base: 1, ref: 5, max: 20, tau: 10, teacher: true },
  }),
  // --- hippocampus
  ec: pop({
    name: 'Entorhinal cortex',
    blurb: 'input to the hippocampus',
    card: 'The gateway between neocortex and hippocampus. Its layer II cells send the perforant path to the dentate gyrus and CA3, carrying a summary of what is happening and where.',
    where: 'medial temporal lobe',
    sign: +1, transmitter: 'glu',
    params: { base: 0, thr: 0.1, ref: 20, max: 100, tau: 15 },
  }),
  dg: pop({
    name: 'Dentate gyrus granule cells',
    blurb: 'sparse; very hard to excite',
    card: 'Many more cells than their input, each with a high threshold and strong inhibition around it, so only a few per cent fire for any one situation. Two similar inputs therefore light up quite different sets of cells. Their mossy fibres excite CA3 very strongly.',
    where: 'hippocampus',
    sign: +1, transmitter: 'glu',
    params: { base: 0, thr: 0.2, ref: 20, max: 100, tau: 15, sparse: 0.1 },
  }),
  ca3: pop({
    name: 'CA3 pyramidal cells',
    blurb: 'recurrent; stores and completes',
    card: 'Pyramidal cells whose axons loop back onto each other: CA3 is the most recurrently connected region of the hippocampus. Strengthening the links among cells that fire together stores a pattern, and later part of it can reignite the whole.',
    where: 'hippocampus',
    sign: +1, transmitter: 'glu',
    params: { base: 0, thr: 0.2, ref: 20, max: 100, tau: 15 },
  }),
  ca1: pop({
    name: 'CA1 pyramidal cells',
    blurb: 'hippocampal output',
    card: 'The main output stage of the hippocampus. CA1 compares what CA3 recalls with what the entorhinal cortex reports now, and sends the result back to cortex.',
    where: 'hippocampus',
    sign: +1, transmitter: 'glu',
    params: { base: 0, thr: 0.1, ref: 20, max: 100, tau: 15 },
  }),
  // --- modulatory nuclei
  vta: pop({
    name: 'Ventral tegmental area',
    blurb: 'dopamine; ~5 Hz, bursts to reward',
    card: 'Dopamine cells of the midbrain that project to the nucleus accumbens and prefrontal cortex. They pace at about 5 Hz and burst when things turn out better than expected. Local GABA cells hold them in check.',
    where: 'midbrain',
    sign: 0, transmitter: 'da',
    params: { base: 5, ref: 20, max: 60, tau: 30 },
  }),
  snc: pop({
    name: 'Substantia nigra compacta',
    blurb: 'dopamine to the striatum; ~5 Hz',
    card: 'Dopamine cells that supply the dorsal striatum. They fire steadily at about 5 Hz. In Parkinson\'s disease these cells die; symptoms appear once roughly half the cells and most of the striatal dopamine are gone.',
    where: 'midbrain',
    sign: 0, transmitter: 'da',
    params: { base: 5, ref: 20, max: 60, tau: 30 },
  }),
  vtagaba: pop({
    name: 'VTA GABA cells',
    blurb: 'brake on dopamine cells; μ receptors',
    card: 'Inhibitory cells inside the ventral tegmental area that hold the dopamine cells in check. They carry μ-opioid receptors, so opioids silence them and so release the dopamine cells: disinhibition.',
    where: 'midbrain (ventral tegmental area)',
    sign: -1, transmitter: 'gaba',
    params: { base: 10, ref: 30, max: 100, tau: 10, express: ['mu'] },
  }),
  lc: pop({
    name: 'Locus coeruleus',
    blurb: 'noradrenaline; awake ~2 Hz',
    card: 'A small blue-grey nucleus of about 30,000 cells in the pons that sends noradrenaline to almost the whole brain. It fires a few times a second when awake, more when alert or stressed, and almost stops in REM sleep.',
    where: 'pons',
    sign: 0, transmitter: 'ne',
    params: { base: 2, ref: 10, max: 30, tau: 50 },
  }),
  raphe: pop({
    name: 'Raphe nuclei',
    blurb: 'serotonin; slow and steady',
    card: 'Serotonin cells along the midline of the brainstem, projecting everywhere. They fire slowly and regularly (1 to 3 Hz) when awake, less in sleep. Their own serotonin inhibits them through 5-HT1A autoreceptors.',
    where: 'brainstem midline',
    sign: 0, transmitter: '5ht',
    params: { base: 2, ref: 5, max: 20, tau: 50 },
  }),
  bf: pop({
    name: 'Basal forebrain',
    blurb: 'acetylcholine to cortex',
    card: 'Cholinergic cells (nucleus basalis and medial septum) that release acetylcholine across the cortex and hippocampus. They are active in waking and REM sleep, and their loss is part of Alzheimer\'s disease.',
    where: 'basal forebrain',
    sign: 0, transmitter: 'ach',
    params: { base: 5, ref: 20, max: 60, tau: 30 },
  }),
  tmn: pop({
    name: 'Tuberomammillary nucleus',
    blurb: 'histamine; wake-on',
    card: 'The brain\'s only histamine cells, in the posterior hypothalamus. They fire when awake and fall silent in sleep. Antihistamines that enter the brain make people drowsy by blocking their H1 receptors.',
    where: 'posterior hypothalamus',
    sign: 0, transmitter: 'ha',
    params: { base: 3, ref: 10, max: 30, tau: 50 },
  }),
  orexin: pop({
    name: 'Orexin cells',
    blurb: 'excite arousal nuclei; wake',
    card: 'A few thousand cells in the lateral hypothalamus that release orexin (hypocretin) onto the arousal nuclei. They keep wakefulness stable. Their loss causes narcolepsy: abrupt, unwanted switches between waking and sleep.',
    where: 'lateral hypothalamus',
    sign: 0, transmitter: 'orx',
    params: { base: 3, ref: 20, max: 60, tau: 30 },
  }),
  vlpo: pop({
    name: 'Ventrolateral preoptic nucleus',
    blurb: 'sleep-on; inhibits arousal',
    card: 'GABA and galanin cells in the anterior hypothalamus that fire during sleep and inhibit the arousal nuclei. Noradrenaline and serotonin inhibit them in turn, so sleep and waking each hold the other off.',
    where: 'anterior hypothalamus',
    sign: -1, transmitter: 'gaba',
    params: { base: 5, ref: 20, max: 60, tau: 30 },
  }),
  adenosine: pop({
    name: 'Adenosine (sleep pressure)',
    blurb: 'builds up with activity; hours',
    card: 'Not a nucleus: adenosine is left over when active brain cells use energy, and it accumulates outside them during waking and is cleared during sleep. Through A1 receptors it slows arousal cells; this is sleep pressure. Its "rate" here is its level.',
    where: 'everywhere, notably basal forebrain',
    tauLabel: '~4 h',
    sign: 0, transmitter: 'ado',
    params: { base: 5, ref: 10, max: 30, tau: 4 * 3600 * 1000, metabolic: true },
  }),
};

// Plasticity rules the rate engine adds (merge into the registry as wanted).
export const rules = {
  cf: {
    kind: 'rule',
    name: 'Climbing-fibre rule',
    blurb: 'input + error signal = weaker',
    card: 'The parallel-fibre synapse onto a Purkinje cell weakens when it is active together with a climbing-fibre signal from the inferior olive, and slowly recovers when active alone. So the inputs that were active just before each error lose their grip. This is cerebellar long-term depression.',
    where: 'cerebellum (parallel fibre to Purkinje cell)',
    tau: 100, tauLabel: '~100 ms',
    params: { on: 'exc', engine: 'rate' },
  },
};
