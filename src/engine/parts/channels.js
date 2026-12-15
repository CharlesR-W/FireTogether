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
    card: 'A potassium channel opened by the calcium that enters with each spike. Calcium builds up during a long burst, so the cell fires more and more slowly: it adapts. This is what makes a regular-spiking pyramidal cell.',
    where: 'pyramidal cells, motor neurons, most cells that adapt',
    tau: 300, tauLabel: '~300 ms',
    params: { gInc: 0.01, gMax: 0.06, tau: 300, E: -90 },
  },
  kv3: {
    kind: 'channel',
    name: 'Kv3 channel',
    blurb: 'potassium that opens and shuts very fast',
    card: 'A fast potassium channel that ends each spike in a fraction of a millisecond. The sodium channels recover almost at once, so the cell can fire again within a millisecond or two and follow input above 200 Hz without tiring. Fast-spiking PV basket cells are full of it.',
    where: 'PV basket cells, auditory brainstem',
    tau: 0.5, tauLabel: '<1 ms',
    params: { cell: { spikeDur: 0.3, tref: 1.0, thJump: 1, thTau: 2, Vreset: -62 } },
  },
  t: {
    kind: 'channel',
    name: 'T-type Ca channel',
    blurb: 'calcium, inactivated at rest',
    card: 'A calcium channel that is shut (inactivated) at rest. A long stretch of hyperpolarisation, 50 to 100 ms or more, makes it ready again; when the inhibition ends it opens, gives a broad calcium spike, and the cell fires a burst on top. A brief dip does not do it.',
    where: 'thalamic relay cells, reticular nucleus, inferior olive',
    tau: 100, tauLabel: '20–100 ms',
    params: { g: 0.1, E: 120, mVhalf: -60, mk: 3, hVhalf: -75, hk: 3, tauDe: 100, tauIn: 20 },
  },
  h: {
    kind: 'channel',
    name: 'HCN channel',
    blurb: 'opens when hyperpolarised',
    card: 'A channel that opens slowly when the cell is hyperpolarised and lets in positive ions. After inhibition it drags the voltage back up (a "sag"), and after each spike it pushes the cell towards the next one, so a cell with enough of it fires by itself, like a clock.',
    where: 'pacemaker cells, thalamus, hippocampus, the heart',
    tau: 150, tauLabel: '~150 ms',
    params: { g: 0.15, floor: 0.3, E: -30, Vhalf: -75, k: 5, tau: 150 },
  },
};
