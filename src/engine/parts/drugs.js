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
    card: 'An antipsychotic, for example haloperidol. It blocks D2 dopamine receptors wherever it reaches them: in the striatum, where blockade can quieten psychosis and can also bring stiffness and tremor; on dopamine cells\' own autoreceptors; and in the pituitary, where prolactin rises. For drugs of this kind PET puts the working range at roughly 65 to 80 % of striatal D2 receptors occupied, benefit becoming likely towards the bottom of it and movement side effects towards the top. Rough guides, and partial agonists behave differently.',
    where: 'every D2 receptor',
    sign: -1, transmitter: 'da',
    params: { class: 'antagonist', targets: ['d2'] },
  }),
  d2partial: drug({
    name: 'D2 partial agonist',
    blurb: 'holds D2 at a middling level',
    card: 'An antipsychotic that is a partial agonist, for example aripiprazole. It competes with dopamine but activates the receptor only weakly, so it pulls a high signal down and props a low one up. How much it does depends on the cells and on how much dopamine they see: here it brings the overdriven pathway back into range and moves the places where dopamine is normal about a quarter, where a full blocker moves them two and a half times. Less stiffness and less prolactin rise than a full blocker, not none.',
    where: 'every D2 receptor',
    sign: 0, transmitter: 'da',
    params: { class: 'partial', targets: ['d2'] },
  }),
  daagonist: drug({
    name: 'Dopamine agonist',
    blurb: 'acts like dopamine at D2',
    card: 'A drug that activates dopamine receptors itself, for example pramipexole (D2 and D3). It needs no dopamine cells to work, which is why it still helps when they are largely gone, and why it also treats restless legs and lowers prolactin. It reaches D2 and D3 receptors wherever it is carried, the limbic ones included, where it can cause impulse-control problems.',
    where: 'every D2 receptor',
    sign: +1, transmitter: 'da',
    params: { class: 'agonist', targets: ['d2'] },
  }),
  ssri: drug({
    name: 'Serotonin reuptake blocker',
    blurb: 'serotonin lingers longer',
    card: 'An SSRI, for example fluoxetine. It blocks the transporter that pumps serotonin back into the cells that released it, so each release lasts longer. Because it works on what is released, it needs the cells to be firing. Serotonin in the forebrain rises within hours; in the rat, raphe firing recovers over one to three weeks as the 5-HT1A autoreceptor becomes less sensitive. Whether that is why the clinical effect takes weeks is still unsettled.',
    where: 'serotonin transporter',
    sign: +1, transmitter: '5ht',
    params: { class: 'reuptake', targets: ['5ht'] },
  }),
  ht1ablock: drug({
    name: '5-HT1A antagonist',
    blurb: 'blocks 5-HT1A receptors',
    card: 'A 5-HT1A antagonist; in the laboratory WAY-100635. Given with an SSRI it takes the brake off the serotonin cells, which is why pindolol - a beta-blocker that is a partial agonist at 5-HT1A, and not selective - was tried as a way of hurrying antidepressants along, with mixed results. It blocks the same receptor in the forebrain too.',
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
    card: 'An enzyme inhibitor, for example donepezil. It blocks the enzyme that destroys acetylcholine, so what the surviving cholinergic cells release lasts longer. Used for memory in Alzheimer\'s disease; it needs those cells to be firing, and it reaches the acetylcholine of the gut and heart too (nausea, a slow pulse).',
    where: 'acetylcholinesterase',
    sign: +1, transmitter: 'ach',
    params: { class: 'enzyme', targets: ['ach'], potency: 2.5 },
  }),
  benzo: drug({
    name: 'GABA-A positive modulator',
    blurb: 'makes GABA-A inhibition stronger',
    card: 'A benzodiazepine, for example diazepam. It binds at a site of its own on many kinds of GABA-A receptor and makes GABA\'s own effect bigger; at ordinary doses it needs GABA to open the channel, which is why it is safer in overdose than a drug that opens the channel itself. Those receptors are widespread, so the same dose calms, stops seizures and makes people drowsy. Taken for weeks the system adapts, so the dose does less and stopping abruptly can bring seizures.',
    where: 'every GABA-A synapse',
    sign: -1, transmitter: 'gaba',
    params: { class: 'pam', targets: ['gabaa'] },
  }),
  nablock: drug({
    name: 'Sodium-channel blocker',
    blurb: 'damps fast firing most',
    card: 'An anticonvulsant, for example carbamazepine or phenytoin. It binds inactivated sodium channels much more readily than resting ones, and fast firing leaves less time to recover between spikes, so block builds up in a cell firing at 100 Hz and hardly at all in one firing at 10 Hz.',
    where: 'voltage-gated sodium channels, every cell',
    sign: -1,
    params: { class: 'channel', targets: ['nav'] },
  }),
  morphine: drug({
    name: 'μ-opioid agonist',
    blurb: 'activates μ-opioid receptors',
    card: 'A μ-opioid agonist, for example morphine. It activates the receptor the body\'s own endorphins use: the strongest analgesia medicine has, together with slowed breathing, constipation and, through disinhibition of dopamine cells, a reinforcing effect. Kept up for days, the receptor becomes less responsive and the cells build opposing signals of their own; both blunt the drug (tolerance), and the opposing drive is what shows when the drug goes (withdrawal).',
    where: 'every μ-opioid receptor',
    sign: -1, transmitter: 'opi',
    params: { class: 'agonist', targets: ['mu'] },
  }),
  naloxone: drug({
    name: 'μ-opioid antagonist',
    blurb: 'blocks μ-opioid receptors',
    card: 'Naloxone (Narcan) displaces opioids from μ receptors and blocks them. It can restore breathing within minutes in an opioid overdose, though further doses may be needed, and in someone physically dependent on opioids it brings on sudden withdrawal.',
    where: 'every μ-opioid receptor',
    sign: +1, transmitter: 'opi',
    params: { class: 'antagonist', targets: ['mu'], potency: 4 },
  }),
  caffeine: drug({
    name: 'Adenosine antagonist',
    blurb: 'blocks adenosine receptors',
    card: 'Caffeine blocks A1 and A2A adenosine receptors, so the sleep pressure that has built up cannot be felt. The adenosine is still there, which is why the tiredness returns when the caffeine wears off. Taken daily the system adapts - in animals the A1 receptors become more numerous, which is one explanation - and stopping leaves that adaptation facing the day\'s adenosine: the headache and sleepiness of caffeine withdrawal.',
    where: 'A1 and A2A receptors',
    sign: +1, transmitter: 'ado',
    params: { class: 'antagonist', targets: ['a1', 'a2a'] },
  }),
  amphetamine: drug({
    name: 'Dopamine releaser',
    blurb: 'releases dopamine without spikes',
    card: 'A releasing agent, for example dexamfetamine, prescribed for ADHD and narcolepsy. It enters dopamine and noradrenaline terminals through their own transporters and makes them run backwards, pushing transmitter out whether or not the cell fires. That is the difference from a reuptake blocker, which can only prolong what firing has already released.',
    where: 'dopamine and noradrenaline terminals',
    sign: +1, transmitter: 'da',
    params: { class: 'releaser', targets: ['da', 'ne'] },
  }),
  cocaine: drug({
    name: 'Monoamine reuptake blocker',
    blurb: 'needs the cells to be firing',
    card: 'A monoamine reuptake blocker. Methylphenidate, prescribed for ADHD, blocks the dopamine and noradrenaline transporters; cocaine blocks those two and the serotonin transporter as well, and reaches the brain far faster. Either way the drug only amplifies what the cells release: where they are quiet, or lost, it does nothing.',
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
    card: 'A sleeping pill, for example suvorexant. It blocks orexin receptors, so the arousal nuclei lose their steady push and sleep comes more easily. Narcolepsy is what follows when those cells are lost for good; a night of the drug is a far milder and reversible nudge in the same direction.',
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
