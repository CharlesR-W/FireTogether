// Part definitions: drugs (kind 'drug'), for the rate engine (chapter 6).
// See the header of src/engine/rate.js for what each class does.
//
// params:
//   class    'agonist' | 'antagonist' | 'partial' | 'pam' | 'reuptake' |
//            'enzyme' | 'precursor' | 'releaser' | 'channel'
//   targets  receptor ids (agonist, antagonist, partial, pam), transmitter ids
//            (reuptake, enzyme, precursor, releaser: 'da', 'ne', '5ht', 'ach')
//            or 'nav' (channel)
//   dose     default 1 (build.drugs may give { id, dose })
//   potency  multiplies the dose (default 1)
// A drug acts everywhere its target exists in the build: on every edge and
// every population that carries the receptor, on every nucleus that releases
// the transmitter.

const drug = (o) => ({ kind: 'drug', ...o, params: { dose: 1, potency: 1, ...o.params } });

export default {
  levodopa: drug({
    name: 'Dopamine precursor',
    blurb: 'more dopamine per spike',
    card: 'Levodopa (L-DOPA) is the molecule dopamine cells make dopamine from. Given as a drug, it lets the surviving dopamine cells release more with every spike. The mainstay treatment of Parkinson\'s disease since the 1960s.',
    where: 'acts on dopamine cells',
    sign: +1, transmitter: 'da',
    params: { class: 'precursor', targets: ['da'] },
  }),
  d2block: drug({
    name: 'D2 antagonist',
    blurb: 'blocks D2 receptors everywhere',
    card: 'An antipsychotic, for example haloperidol. It blocks D2 dopamine receptors wherever they are: in the nucleus accumbens (the intended effect), in the dorsal striatum (stiffness and tremor, like Parkinson\'s), on dopamine cells\' autoreceptors and in the pituitary.',
    where: 'every D2 receptor',
    sign: -1, transmitter: 'da',
    params: { class: 'antagonist', targets: ['d2'] },
  }),
  d2partial: drug({
    name: 'D2 partial agonist',
    blurb: 'holds D2 at a middling level',
    card: 'An antipsychotic that is a partial agonist, for example aripiprazole. It competes with dopamine but only weakly activates the receptor, so it lowers the signal where dopamine is high and leaves it almost unchanged where dopamine is normal. That is why it causes less stiffness and less prolactin rise than a full blocker.',
    where: 'every D2 receptor',
    sign: 0, transmitter: 'da',
    params: { class: 'partial', targets: ['d2'] },
  }),
  daagonist: drug({
    name: 'Dopamine agonist',
    blurb: 'acts like dopamine at D2',
    card: 'A drug that activates dopamine receptors itself, for example pramipexole (D2 and D3). It does not need dopamine cells to work, so it helps in Parkinson\'s disease. It acts at every D2 receptor, including those of the reward system.',
    where: 'every D2 receptor',
    sign: +1, transmitter: 'da',
    params: { class: 'agonist', targets: ['d2'] },
  }),
  ssri: drug({
    name: 'Serotonin reuptake blocker',
    blurb: 'serotonin lingers longer',
    card: 'An SSRI, for example fluoxetine. It blocks the transporter that pumps serotonin back into the cells that released it, so each release lasts longer. Serotonin rises within hours, but the mood effect takes weeks.',
    where: 'serotonin transporter',
    sign: +1, transmitter: '5ht',
    params: { class: 'reuptake', targets: ['5ht'] },
  }),
  ht1ablock: drug({
    name: '5-HT1A antagonist',
    blurb: 'blocks 5-HT1A receptors',
    card: 'A 5-HT1A antagonist, for example pindolol (better known as a beta-blocker, and not selective). Given with an SSRI it takes the brake off the serotonin cells, which is why it was tried as a way of hurrying antidepressants along. It blocks the same receptor in the forebrain too, and the trials were mixed.',
    where: 'every 5-HT1A receptor',
    sign: +1, transmitter: '5ht',
    params: { class: 'antagonist', targets: ['5ht1a'], potency: 4 },
  }),
  maob: drug({
    name: 'MAO-B inhibitor',
    blurb: 'slows dopamine breakdown',
    card: 'An enzyme inhibitor, for example selegiline or rasagiline. It blocks monoamine oxidase B, which breaks dopamine down, so dopamine lasts a little longer. A mild treatment for early Parkinson\'s disease.',
    where: 'monoamine oxidase B',
    sign: +1, transmitter: 'da',
    params: { class: 'enzyme', targets: ['da'] },
  }),
  achei: drug({
    name: 'Cholinesterase inhibitor',
    blurb: 'slows acetylcholine breakdown',
    card: 'An enzyme inhibitor, for example donepezil. It blocks the enzyme that destroys acetylcholine, so what the surviving cholinergic cells release lasts longer. Used for memory in Alzheimer\'s disease.',
    where: 'acetylcholinesterase',
    sign: +1, transmitter: 'ach',
    params: { class: 'enzyme', targets: ['ach'], potency: 2.5 },
  }),
  benzo: drug({
    name: 'GABA-A positive modulator',
    blurb: 'makes GABA-A inhibition stronger',
    card: 'A benzodiazepine, for example diazepam. It binds GABA-A receptors and makes each opening by GABA more effective. It does nothing without GABA, which is why it is much safer than drugs that open the channel directly. Calming, anticonvulsant and sedating.',
    where: 'every GABA-A synapse',
    sign: -1, transmitter: 'gaba',
    params: { class: 'pam', targets: ['gabaa'] },
  }),
  nablock: drug({
    name: 'Sodium-channel blocker',
    blurb: 'damps fast firing most',
    card: 'An anticonvulsant, for example carbamazepine or phenytoin. It binds sodium channels in their inactivated state, which they reach often only when a cell fires fast. So it cuts high-frequency firing (a seizure) much more than normal firing.',
    where: 'voltage-gated sodium channels, every cell',
    sign: -1,
    params: { class: 'channel', targets: ['nav'] },
  }),
  morphine: drug({
    name: 'μ-opioid agonist',
    blurb: 'activates μ-opioid receptors',
    card: 'Morphine (from the opium poppy), and heroin, fentanyl and others. It activates μ-opioid receptors: pain relief, euphoria through disinhibition of dopamine cells, slowed breathing. With daily use the cells adapt: tolerance, then withdrawal when it stops.',
    where: 'every μ-opioid receptor',
    sign: -1, transmitter: 'opi',
    params: { class: 'agonist', targets: ['mu'] },
  }),
  naloxone: drug({
    name: 'μ-opioid antagonist',
    blurb: 'blocks μ-opioid receptors',
    card: 'Naloxone (Narcan) displaces opioids from μ receptors and blocks them. It reverses an overdose within minutes, and in someone who has adapted to opioids it brings on withdrawal at once.',
    where: 'every μ-opioid receptor',
    sign: +1, transmitter: 'opi',
    params: { class: 'antagonist', targets: ['mu'], potency: 4 },
  }),
  caffeine: drug({
    name: 'Adenosine antagonist',
    blurb: 'blocks adenosine receptors',
    card: 'Caffeine blocks A1 and A2A adenosine receptors, so the sleep pressure that has built up cannot be felt. The adenosine is still there, which is why the tiredness returns when the caffeine wears off.',
    where: 'A1 and A2A receptors',
    sign: +1, transmitter: 'ado',
    params: { class: 'antagonist', targets: ['a1', 'a2a'] },
  }),
  amphetamine: drug({
    name: 'Dopamine releaser',
    blurb: 'releases dopamine without spikes',
    card: 'Amphetamine enters dopamine and noradrenaline terminals through their transporters and makes them run backwards, pushing transmitter out whether or not the cell fires. Used for ADHD; at high doses, a drug of abuse.',
    where: 'dopamine and noradrenaline terminals',
    sign: +1, transmitter: 'da',
    params: { class: 'releaser', targets: ['da', 'ne'] },
  }),
  cocaine: drug({
    name: 'Monoamine reuptake blocker',
    blurb: 'blocks dopamine reuptake',
    card: 'Cocaine blocks the transporters that clear dopamine, noradrenaline and serotonin, so each release lingers. It only amplifies what the cells release; it does not release anything itself, unlike amphetamine.',
    where: 'dopamine, noradrenaline and serotonin transporters',
    sign: +1, transmitter: 'da',
    params: { class: 'reuptake', targets: ['da', 'ne', '5ht'] },
  }),
  antimusc: drug({
    name: 'Muscarinic antagonist',
    blurb: 'blocks muscarinic ACh receptors',
    card: 'Scopolamine or atropine, from nightshade plants. It blocks muscarinic acetylcholine receptors: dry mouth, wide pupils, and in the brain confusion and poor memory. Before levodopa it was the main treatment for Parkinson\'s disease.',
    where: 'every muscarinic receptor',
    sign: -1, transmitter: 'ach',
    params: { class: 'antagonist', targets: ['m1'] },
  }),
  orxblock: drug({
    name: 'Orexin antagonist',
    blurb: 'blocks orexin receptors',
    card: 'A sleeping pill, for example suvorexant. It blocks orexin receptors, so the arousal nuclei lose their steady push and sleep comes more easily: a mild, drug-induced version of narcolepsy.',
    where: 'orexin receptors',
    sign: -1, transmitter: 'orx',
    params: { class: 'antagonist', targets: ['ox'] },
  }),
  antihist: drug({
    name: 'H1 antagonist',
    blurb: 'blocks histamine H1 receptors',
    card: 'An older antihistamine, for example diphenhydramine. It treats allergy, but it also crosses into the brain and blocks the H1 receptors of the wake-promoting histamine system, so it makes people drowsy.',
    where: 'every H1 receptor',
    sign: -1, transmitter: 'ha',
    params: { class: 'antagonist', targets: ['h1'] },
  }),
};
