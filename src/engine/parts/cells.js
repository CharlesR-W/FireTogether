// Part definitions: cells (kind 'cell'). Presets of base membrane parameters
// plus a channel list. See docs/INTERFACES.md §2-3 and the header of
// src/engine/spiking.js for what each parameter means. Unlisted params take the
// engine defaults (EL -65, Vth -50, Vreset -60, tauM 20, spikeDur 1, tref 2,
// thJump 10, thTau 15).
// params.special: 'input' | 'current' marks the two non-cell node types.
// params.inputStp: short-term plasticity given to edges onto this cell whose
//   stp is unset or 'none' (SOM: its inputs facilitate).
// params.ipscTau: GABA-A synapses made by this cell decay with this time constant (ms)
//   instead of the receptor's 10 ms (SOM: dendritic inhibition seen from the soma).
// params.da: each spike adds this much to the broadcast dopamine level mods.da.
// params.kca / params.h / ...: per-cell overrides of channel params.

export default {
  bare: {
    kind: 'cell',
    name: 'Bare cell',
    blurb: 'a leaky bag with a threshold',
    card: 'A membrane that leaks charge back to rest over about 20 ms, and fires an all-or-none spike when the voltage reaches threshold. No special channels. Add channels to give it a character.',
    where: 'a model, not a real cell type',
    tau: 20, tauLabel: '20 ms',
    sign: +1, transmitter: 'glu',
    params: { channels: [] },
  },
  pyr: {
    kind: 'cell',
    name: 'Pyramidal cell',
    blurb: 'excites, adapts to steady input',
    card: 'The main excitatory cell of the cortex and hippocampus, releasing glutamate. It fires regularly and slows down during a long input (calcium-activated potassium). Its long axon is the only way cortex talks to the rest of the brain.',
    where: 'cortex, hippocampus, amygdala',
    tau: 20, tauLabel: '20 ms',
    sign: +1, transmitter: 'glu',
    params: { channels: ['kca'] },
  },
  pv: {
    kind: 'cell',
    name: 'PV basket cell',
    blurb: 'inhibits, fast-spiking',
    card: 'An inhibitory interneuron that wraps its synapses around the cell bodies of its targets. A short membrane time constant and Kv3 channels let it fire hundreds of times a second without tiring. It provides fast, precise inhibition and paces gamma rhythms.',
    where: 'cortex, hippocampus (about 40% of interneurons)',
    tau: 8, tauLabel: '8 ms',
    sign: -1, transmitter: 'gaba',
    params: { channels: ['kv3'], tauM: 8 },
  },
  som: {
    kind: 'cell',
    name: 'SOM cell',
    blurb: 'inhibits dendrites, slow to start',
    card: 'An inhibitory interneuron (Martinotti cell) that targets the dendrites of pyramidal cells. Its excitatory inputs facilitate, so a single spike barely moves it but a sustained train recruits it more and more. It fires easily once started and adapts slowly. Because its synapses sit out on the dendrites, its inhibition reaches the cell body later and lasts longer (about 40 ms) than a basket cell\'s.',
    where: 'cortex, hippocampus (oriens)',
    tau: 25, tauLabel: '25 ms',
    sign: -1, transmitter: 'gaba',
    params: { channels: ['kca'], tauM: 25, Vth: -52, inputStp: 'fac', ipscTau: 40, kca: { gInc: 0.003 } },
  },
  vip: {
    kind: 'cell',
    name: 'VIP cell',
    blurb: 'inhibits other interneurons',
    card: 'An inhibitory interneuron that mostly inhibits other interneurons, especially SOM cells. Exciting it therefore releases pyramidal cells from inhibition: a disinhibitory gate, often opened by input from other cortical areas.',
    where: 'cortex, superficial layers',
    tau: 20, tauLabel: '20 ms',
    sign: -1, transmitter: 'gaba',
    params: { channels: ['kca'], kca: { gInc: 0.003 } },
  },
  relay: {
    kind: 'cell',
    name: 'Thalamic relay cell',
    blurb: 'relays, or bursts after inhibition',
    card: 'The thalamic cell that passes sensory input to cortex. When depolarised it relays spike for spike. After a long stretch of inhibition its T-type calcium channels are ready, and release from inhibition gives a burst: the sleep mode of the thalamus.',
    where: 'thalamus',
    tau: 20, tauLabel: '20 ms',
    sign: +1, transmitter: 'glu',
    params: { channels: ['t'] },
  },
  pace: {
    kind: 'cell',
    name: 'Pacemaker cell',
    blurb: 'fires rhythmically on its own',
    card: 'A cell whose HCN channels pull it back up after every spike, so it fires again and again with no input, like a clock. Inhibition delays the next beat; excitation hurries it. Pacemaking of this kind drives breathing rhythms and the heart.',
    where: 'brainstem, thalamus, heart (sinoatrial node)',
    tau: 150, tauLabel: '~150 ms',
    sign: +1, transmitter: 'glu',
    params: { channels: ['h', 'kca'], kca: { gInc: 0.015, tau: 200 } },
  },
  motor: {
    kind: 'cell',
    name: 'Motor neuron',
    blurb: 'drives a muscle (acetylcholine)',
    card: 'The final common path: a large neuron in the spinal cord or brainstem whose axon ends on muscle and releases acetylcholine. A strong after-hyperpolarisation keeps its firing steady and slow.',
    where: 'spinal cord ventral horn, brainstem motor nuclei',
    tau: 15, tauLabel: '15 ms',
    sign: +1, transmitter: 'ach',
    params: { channels: ['kca'], tauM: 15, kca: { gInc: 0.008, tau: 100 } },
  },
  muscle: {
    kind: 'cell',
    name: 'Muscle fibre',
    blurb: 'twitches when its motor neuron fires',
    card: 'A skeletal muscle fibre. Each spike in its motor neuron releases enough acetylcholine to make it fire and twitch. It releases nothing onto other cells.',
    where: 'skeletal muscle',
    tau: 10, tauLabel: '10 ms',
    sign: 0, transmitter: null,
    params: { channels: [], tauM: 10, EL: -85, Vth: -60, Vreset: -80 },
  },
  da: {
    kind: 'cell',
    name: 'Dopamine neuron',
    blurb: 'broadcasts dopamine when it fires',
    card: 'A midbrain neuron whose axon spreads through the striatum and cortex. In life it ticks over at a few spikes a second and bursts when things turn out better than expected; each burst raises dopamine everywhere for a fraction of a second. Here it is quiet unless driven.',
    where: 'ventral tegmental area, substantia nigra',
    tau: 500, tauLabel: '~0.5 s (dopamine)',
    sign: +1, transmitter: 'da',
    params: { channels: ['kca'], da: 0.25 },
  },
  input: {
    kind: 'cell',
    name: 'Input line',
    blurb: 'spikes arriving from elsewhere',
    card: 'Axons from another brain area. The test decides when they fire. They release glutamate: long-range connections in the brain are excitatory.',
    sign: +1, transmitter: 'glu',
    params: { special: 'input' },
  },
  current: {
    kind: 'cell',
    name: 'Electrode',
    blurb: 'injects current into a cell',
    card: 'A recording electrode that can also inject current. The test sets the current, in units of the current that just brings the cell to threshold.',
    sign: 0, transmitter: 'current',
    params: { special: 'current' },
  },
};
