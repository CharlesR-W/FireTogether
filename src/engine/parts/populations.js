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
    card: 'The excitatory cells of the cortex, releasing glutamate. At rest they fire well under 1 Hz, and their rate rises with their input. Their axons contact other pyramidal cells nearby as well as distant targets.',
    where: 'cortex',
    sign: +1, transmitter: 'glu',
    params: { base: 0, thr: 0.1, ref: 20, max: 150, tau: 20 },
  }),
  ctxI: pop({
    name: 'Fast inhibitory interneurons',
    blurb: 'inhibit; fast, a few Hz at rest',
    card: 'Local GABA cells, including fast-spiking basket cells, whose synapses sit on and around the cell bodies of nearby pyramidal cells. They fire a few times a second at rest and follow their input within a few milliseconds. Every patch of cortex and hippocampus has them.',
    where: 'cortex, hippocampus',
    sign: -1, transmitter: 'gaba',
    params: { base: 2, ref: 40, max: 300, tau: 8 },
  }),
  // --- thalamus
  thal: pop({
    name: 'Thalamic relay cells',
    blurb: 'relay to cortex; held down at rest',
    card: 'Glutamate cells whose axons run to the cortex: sensory relays, and the motor thalamus that receives the output of the basal ganglia. Excitatory input drives them, and pallidal or reticular inhibition can hold them back.',
    where: 'thalamus',
    sign: +1, transmitter: 'glu',
    params: { base: 15, ref: 40, max: 200, tau: 10 },
  }),
  trn: pop({
    name: 'Thalamic reticular nucleus',
    blurb: 'inhibits relay cells; ~10 Hz',
    card: 'A thin shell of GABA cells wrapped around the thalamus. Axons from thalamus to cortex and from cortex to thalamus pass through it and excite it; its own axons go only to relay cells in the thalamus, which they inhibit. It fires about 10 Hz at rest.',
    where: 'thalamus (outer shell)',
    sign: -1, transmitter: 'gaba',
    params: { base: 10, ref: 50, max: 300, tau: 10 },
  }),
  // --- basal ganglia
  d1msn: pop({
    name: 'Striatal cells, direct pathway',
    blurb: 'GABA; silent until driven',
    card: 'Spiny GABA cells of the striatum. They are nearly silent at rest: only strong cortical input, arriving on many synapses at once, makes them fire. They carry D1 dopamine receptors; dopamine through them raises the cells\' response to cortex.',
    where: 'striatum (caudate, putamen)',
    sign: -1, transmitter: 'gaba',
    params: { base: 0, thr: 0.25, ref: 20, max: 60, tau: 15 },
  }),
  d2msn: pop({
    name: 'Striatal cells, indirect pathway',
    blurb: 'GABA; silent until driven',
    card: 'Spiny GABA cells of the striatum. They are nearly silent at rest: only strong cortical input, arriving on many synapses at once, makes them fire. They carry D2 dopamine receptors; dopamine through them lowers the cells\' response to cortex.',
    where: 'striatum (caudate, putamen)',
    sign: -1, transmitter: 'gaba',
    params: { base: 0, thr: 0.25, ref: 20, max: 60, tau: 15 },
  }),
  gpe: pop({
    name: 'External globus pallidus',
    blurb: 'inhibits; fires ~60 Hz at rest',
    card: 'GABA cells of the external globus pallidus. They fire steadily at about 60 Hz at rest, and inhibit the subthalamic nucleus and the internal pallidus. Inhibition from the striatum slows them.',
    where: 'basal ganglia',
    sign: -1, transmitter: 'gaba',
    params: { base: 60, ref: 100, max: 250, tau: 10 },
  }),
  gpi: pop({
    name: 'Internal pallidus and SNr',
    blurb: 'inhibits thalamus; ~70 Hz at rest',
    card: 'The output of the basal ganglia: the internal globus pallidus and the substantia nigra pars reticulata. Their GABA cells fire steadily at 60 to 80 Hz at rest and inhibit the motor thalamus and brainstem.',
    where: 'basal ganglia (output)',
    sign: -1, transmitter: 'gaba',
    params: { base: 70, ref: 100, max: 250, tau: 10 },
  }),
  stn: pop({
    name: 'Subthalamic nucleus',
    blurb: 'excites; ~20 Hz at rest',
    card: 'The only glutamate nucleus inside the basal ganglia. Its cells fire at about 20 Hz at rest and excite the internal pallidus. Cortex excites them directly (the hyperdirect pathway) and the external pallidus inhibits them.',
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
    blurb: 'parallel fibres',
    card: 'The most numerous neurons in the brain, glutamate cells. Each relays mossy-fibre input along a long parallel fibre that crosses many Purkinje cells. One idea is that different granule cells respond at different delays after an input starts, giving the cerebellum a clock.',
    where: 'cerebellar cortex',
    sign: +1, transmitter: 'glu',
    params: { base: 0, thr: 0.1, ref: 20, max: 200, tau: 10, units: 12, basis: { spacing: 40, width: 80 } },
  }),
  mli: pop({
    name: 'Basket and stellate cells',
    blurb: 'inhibit Purkinje cells',
    card: 'GABA interneurons of the cerebellar cortex\'s molecular layer. Parallel fibres excite them, and they inhibit Purkinje cells within a few milliseconds.',
    where: 'cerebellar cortex',
    sign: -1, transmitter: 'gaba',
    params: { base: 10, ref: 30, max: 200, tau: 8 },
  }),
  purkinje: pop({
    name: 'Purkinje cells',
    blurb: 'inhibit deep nuclei; ~50 Hz',
    card: 'GABA cells, the sole output of the cerebellar cortex. They fire simple spikes steadily at 50 to 100 Hz even with no input, and inhibit the deep nuclei. Each receives some 100,000 parallel fibres and a single climbing fibre.',
    where: 'cerebellar cortex',
    sign: -1, transmitter: 'gaba',
    params: { base: 70, ref: 100, max: 300, tau: 10 },
  }),
  dcn: pop({
    name: 'Deep cerebellar nuclei',
    blurb: 'cerebellar output; ~40 Hz',
    card: 'The output of the cerebellum. Their cells fire on their own at tens of Hz, and Purkinje-cell inhibition slows them: a pause in Purkinje firing lets them fire faster.',
    where: 'cerebellum (deep nuclei)',
    sign: +1, transmitter: 'glu',
    params: { base: 40, ref: 50, max: 200, tau: 10 },
  }),
  io: pop({
    name: 'Inferior olive',
    blurb: 'climbing fibres; ~1 Hz',
    card: 'A brainstem nucleus whose climbing fibres each wrap one Purkinje cell and excite it powerfully. Its cells fire about once a second at rest, and also after unexpected stimuli, such as a touch or a puff of air on the eye.',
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
    card: 'Glutamate cells, far more numerous than their entorhinal inputs. They rest well below threshold, and strong local inhibition lets only a few per cent fire at any one time. Their mossy fibres make large, powerful synapses on CA3 cells.',
    where: 'hippocampus',
    sign: +1, transmitter: 'glu',
    params: { base: 0, thr: 0.2, ref: 20, max: 100, tau: 15, sparse: 0.1 },
  }),
  ca3: pop({
    name: 'CA3 pyramidal cells',
    blurb: 'recurrent excitation',
    card: 'Glutamate pyramidal cells whose axons loop back onto other CA3 cells as well as running on to CA1: CA3 is the most recurrently connected part of the hippocampus. Its recurrent synapses change within seconds of activity.',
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
    card: 'Dopamine cells that supply the dorsal striatum. They fire steadily at about 5 Hz. In Parkinson\'s disease these cells die, and movement becomes slow and hard to start once a large part of them and of their striatal endings are gone.',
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
    card: 'Some tens of thousands of cells in the lateral hypothalamus (a few thousand in a rat) that release orexin (hypocretin) onto the arousal nuclei. They fire most during active waking and keep the sleep/wake switch stable. Their loss in type 1 narcolepsy leaves waking and sleep both unstable: abrupt, unwanted switches either way.',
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
  tida: pop({
    name: 'Arcuate dopamine cells',
    blurb: 'dopamine to the pituitary; steady',
    card: 'Dopamine cells of the arcuate nucleus of the hypothalamus. They release dopamine into the blood vessels that run down to the pituitary, where it acts as a hormone brake rather than a synaptic signal. They fire steadily or in slow rhythmic bursts, and some of them also signal within the hypothalamus itself.',
    where: 'hypothalamus (arcuate nucleus)',
    sign: 0, transmitter: 'da',
    params: { base: 5, ref: 20, max: 60, tau: 30 },
  }),
  pit: pop({
    name: 'Pituitary lactotrophs',
    blurb: 'release prolactin unless held down',
    card: 'The prolactin-releasing cells of the anterior pituitary. They are not neurons and they release steadily on their own; dopamine arriving from the hypothalamus holds them down through D2 receptors. Their "rate" here is how much prolactin they release.',
    where: 'anterior pituitary',
    tauLabel: '1 s here; minutes in the body',
    sign: 0, transmitter: 'pr',
    params: { base: 10, ref: 20, max: 40, tau: 1000 },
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
    blurb: 'weakens before a climbing-fibre signal',
    card: 'For the parallel-fibre synapse on a Purkinje cell. When a climbing fibre excites the cell, synapses that were active in the preceding tenth of a second or so weaken; active without that signal, they slowly strengthen back. This is cerebellar long-term depression.',
    where: 'cerebellum (parallel fibre to Purkinje cell)',
    tau: 100, tauLabel: '~100 ms',
    params: { on: 'exc', engine: 'rate' },
  },
};
