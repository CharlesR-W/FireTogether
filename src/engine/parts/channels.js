// Part definitions: ion channels a cell can carry (kind 'channel').
// See docs/INTERFACES.md §2 and the header of src/engine/spiking.js for the model.
// params: numbers read by the spiking engine. Conductances are per ms (divided by
// membrane capacitance), so g = 0.05 equals the leak of a 20 ms cell.
// params.cell (optional) overrides base cell parameters when the channel is present.

export default {
  kca: {
    kind: 'channel',
    name: 'K(Ca) channel',
    blurb: 'potassium, opened by calcium from spikes',
    card: 'A potassium channel opened by calcium. Each spike lets a little calcium in and opens a few more of these channels; the calcium is cleared over about 300 ms. While open they pull the voltage down towards −90 mV. Below threshold, with no spikes, it stays shut.',
    where: 'most neurons: cortex, hippocampus, spinal cord',
    tau: 300, tauLabel: '~300 ms',
    params: { gInc: 0.01, gMax: 0.06, tau: 300, E: -90 },
  },
  kv3: {
    kind: 'channel',
    name: 'Kv3 channel',
    blurb: 'potassium that opens and shuts very fast',
    card: 'A potassium channel that opens only near the peak of a spike and shuts again within a fraction of a millisecond. It cuts each spike short (in the game to about 0.3 ms, from 1 ms), and the sodium channels recover almost at once, so the cell can fire again about a millisecond later. Below threshold it does nothing.',
    where: 'interneurons of cortex and hippocampus, auditory brainstem, cerebellum',
    tau: 0.5, tauLabel: '<1 ms',
    params: { cell: { spikeDur: 0.3, tref: 1.0, thJump: 1, thTau: 2, Vreset: -62 } },
  },
  t: {
    kind: 'channel',
    name: 'T-type Ca channel',
    blurb: 'calcium, inactivated at rest',
    card: 'A calcium channel that opens as the voltage rises past about −60 mV and lets in a strong inward current. Near rest it is mostly inactivated (blocked). It recovers gradually while the cell is held well below rest: about 100 ms near −75 mV readies enough channels for a burst; once it opens, it inactivates again within about 20 ms.',
    where: 'thalamus, inferior olive, dendrites of many cells',
    tau: 100, tauLabel: '20–100 ms',
    params: { g: 0.1, E: 120, mVhalf: -60, mk: 3, hVhalf: -75, hk: 3, tauDe: 100, tauIn: 20 },
  },
  h: {
    kind: 'channel',
    name: 'HCN channel',
    blurb: 'opens when hyperpolarised',
    card: 'A channel that opens slowly (over about 150 ms) when the voltage falls below rest, and lets in positive ions that pull the voltage up. During inhibition it pulls the voltage part-way back up (a "sag") and can help the cell rebound afterwards. Some of it stays open even at rest: in the game, enough to lift a bare cell to threshold with no input at all.',
    where: 'the heart, thalamus, dendrites of cortical and hippocampal cells',
    tau: 150, tauLabel: '~150 ms',
    params: { g: 0.15, floor: 0.3, E: -30, Vhalf: -75, k: 5, tau: 150 },
  },
};
