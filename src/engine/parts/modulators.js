// Part definitions: modulatory (G-protein-coupled) receptors, kind 'receptor'
// with params.mod = true. Used by the rate engine (chapters 5-6); see the header
// of src/engine/rate.js for the model. An edge may use one only if its
// transmitter matches the sending population's (Dale).
//
// params:
//   mod      true: a slow modulatory receptor (not a fast synapse)
//   shift    change of the target's resting drive per unit stimulation
//            (stimulation = strength factor x occupancy; 0.5 at normal level and
//            strength 2)
//   gain     change of the target's gain per unit stimulation (+0.8 = 1.4x at
//            normal level, strength 2)
//   tau      ms, how fast the effect follows the transmitter
//   adapt    0..1, how fully the receptor's signalling adapts to a sustained
//            change (tolerance; rebound when it ends)
//   adaptAuto  the same when the receptor is an autoreceptor (on cells that
//            release its transmitter); default adapt
//   tauSlow  days, time constant of that adaptation. The adaptation times in
//            this file are game values, chosen so that a run of days shows the
//            effect; real receptors desensitise within minutes, and longer
//            changes build and recover at their own different rates.
//   tone     endogenous stimulation where the receptor is expressed with no
//            projection (params.express on a population)

// The slow tick on the timescale ruler: params.tauSlow is in days, the
// top-level tauSlow the interface reads is in ms.
const DAY = 86400e3;
const slowLabel = (d) => (d >= 7 ? `~${Math.round(d / 7)} week${d >= 14 ? 's' : ''} here` : `~${d} days here`);
const slowFields = (o) => {
  const d = o.params?.tauSlow, adapts = (o.params?.adapt || o.params?.adaptAuto || 0) > 0;
  return d > 0 && adapts ? { tauSlow: d * DAY, tauSlowLabel: slowLabel(d) } : {};
};
const rec = (o) => ({ kind: 'receptor', tauLabel: o.tauLabel ?? (o.tau >= 1000 ? `~${o.tau / 1000} s` : `~${o.tau} ms`), ...slowFields(o), ...o, params: { mod: true, tau: o.tau, ...o.params } });

export default {
  d1: rec({
    name: 'D1 (dopamine)',
    blurb: 'dopamine raises excitability',
    card: 'A dopamine receptor coupled to the Gs family of G proteins, chiefly Golf in striatal projection cells: it raises cAMP and makes the cell respond more strongly to its excitatory input. Direct-pathway striatal cells carry it.',
    where: 'striatum (direct pathway), prefrontal cortex',
    tau: 500, sign: +1, transmitter: 'da',
    params: { shift: 0.15, gain: 0.8, adapt: 0.4, tauSlow: 3 },
  }),
  d2: rec({
    name: 'D2 (dopamine)',
    blurb: 'dopamine lowers excitability',
    card: 'A dopamine receptor coupled to Gi: it lowers cAMP and damps the cell\'s response. Indirect-pathway striatal cells carry it, and so do dopamine cells themselves, as an autoreceptor. Most antipsychotics block it, or partially activate it.',
    where: 'striatum (indirect pathway), dopamine cells, pituitary',
    tau: 500, sign: -1, transmitter: 'da',
    params: { shift: -0.15, gain: -0.6, adapt: 0.5, adaptAuto: 0.5, tauSlow: 3 },
  }),
  a1: rec({
    name: 'A1 (adenosine)',
    blurb: 'adenosine slows the cell',
    card: 'An inhibitory adenosine receptor (Gi). As adenosine accumulates during waking it can slow arousal-promoting cells, building sleep pressure, and that is the route this game models. Adenosine also promotes sleep through A2A receptors, which matter at least as much for caffeine\'s waking effect in mice. Caffeine blocks both.',
    where: 'cortex, basal forebrain, hippocampus',
    tau: 1000, sign: -1, transmitter: 'ado',
    params: { shift: -0.4, gain: 0, adapt: 0.9, tauSlow: 5 },
  }),
  a2a: rec({
    name: 'A2A (adenosine)',
    blurb: 'adenosine excites; opposes D2',
    card: 'An excitatory adenosine receptor (Gs family, Golf in striatal cells) that sits beside D2 receptors on indirect-pathway striatal cells and works against them. Blocking it (caffeine, or istradefylline in Parkinson\'s disease) lets dopamine act a little more strongly.',
    where: 'striatum (indirect pathway)',
    tau: 1000, sign: +1, transmitter: 'ado',
    params: { shift: 0.15, gain: 0.3, adapt: 0.3, tauSlow: 5 },
  }),
  ox: rec({
    name: 'Orexin receptor',
    blurb: 'orexin excites arousal cells',
    card: 'Receptors for orexin (hypocretin) on the arousal nuclei. They depolarise the cells for seconds to minutes, keeping waking firmly on. Suvorexant, a sleeping pill, blocks them.',
    where: 'locus coeruleus, raphe, tuberomammillary nucleus',
    tau: 1000, sign: +1, transmitter: 'orx',
    params: { shift: 0.5, gain: 0, adapt: 0.2, tauSlow: 5 },
  }),
  h1: rec({
    name: 'H1 (histamine)',
    blurb: 'histamine excites; wakefulness',
    card: 'The main histamine receptor in the brain. It excites cortical and thalamic cells and supports waking. Older antihistamines cross into the brain and block it, which is why they make people drowsy.',
    where: 'cortex, thalamus',
    tau: 500, sign: +1, transmitter: 'ha',
    params: { shift: 0.3, gain: 0, adapt: 0.3, tauSlow: 5 },
  }),
  alpha1: rec({
    name: 'α1 (noradrenaline)',
    blurb: 'noradrenaline excites',
    card: 'An excitatory noradrenaline receptor (Gq). It depolarises cortical and thalamic cells and promotes alert waking.',
    where: 'cortex, thalamus, spinal cord',
    tau: 500, sign: +1, transmitter: 'ne',
    params: { shift: 0.3, gain: 0, adapt: 0.3, tauSlow: 5 },
  }),
  alpha2: rec({
    name: 'α2 (noradrenaline)',
    blurb: 'noradrenaline inhibits',
    card: 'An inhibitory noradrenaline receptor (Gi). It is the autoreceptor that lets the locus coeruleus restrain itself, and it inhibits sleep-promoting cells of the VLPO. Clonidine and dexmedetomidine act on it.',
    where: 'locus coeruleus, VLPO, prefrontal cortex',
    tau: 500, sign: -1, transmitter: 'ne',
    params: { shift: -0.5, gain: 0, adapt: 0.3, adaptAuto: 0.6, tauSlow: 5 },
  }),
  m1: rec({
    name: 'M1 (muscarinic)',
    blurb: 'acetylcholine raises excitability',
    card: 'A muscarinic acetylcholine receptor (Gq) on cortical and hippocampal pyramidal cells. It closes potassium channels, so the cells respond more and adapt less: attention and memory encoding. Scopolamine blocks it.',
    where: 'cortex, hippocampus, striatum',
    tau: 500, sign: +1, transmitter: 'ach',
    params: { shift: 0.2, gain: 0.4, adapt: 0.3, tauSlow: 5 },
  }),
  '5ht1a': rec({
    name: '5-HT1A (serotonin)',
    blurb: 'serotonin inhibits; autoreceptor',
    card: 'An inhibitory serotonin receptor (Gi). On raphe cells it is the autoreceptor: serotonin around their own cell bodies and dendrites slows their firing, and this receptor becomes less sensitive over a couple of weeks of high serotonin. On hippocampal and cortical cells it does not. (Not every autoreceptor inhibits: some make release easier.)',
    where: 'raphe nuclei, hippocampus, cortex',
    tau: 500, sign: -1, transmitter: '5ht',
    params: { shift: -0.5, gain: 0, adapt: 0.1, adaptAuto: 0.9, tauSlow: 7 },
  }),
  '5ht2a': rec({
    name: '5-HT2A (serotonin)',
    blurb: 'serotonin excites cortex',
    card: 'An excitatory serotonin receptor (Gq) on cortical pyramidal cells. Psychedelics act on it, and many antipsychotics block it alongside D2.',
    where: 'cortex (layer 5)',
    tau: 500, sign: +1, transmitter: '5ht',
    params: { shift: 0.3, gain: 0.2, adapt: 0.5, tauSlow: 3 },
  }),
  mu: rec({
    name: 'μ-opioid receptor',
    blurb: 'opioids inhibit the cell',
    card: 'The receptor for the body\'s own endorphins and enkephalins, and for the opioid analgesics. It is inhibitory (Gi): it opens potassium channels and reduces transmitter release. Kept occupied for days, the receptor responds less and the cell builds up an opposing drive of its own; both blunt the drug (tolerance), and the opposing drive is what shows when the drug stops (withdrawal).',
    where: 'VTA GABA cells, brainstem, spinal cord, gut',
    tau: 500, sign: -1, transmitter: 'opi',
    params: { shift: -0.6, gain: 0, adapt: 0.85, tauSlow: 2, tone: 0 },
  }),
};
