// build.drugs entries are either 'id' (standard dose) or { id, dose } when a
// level offers doses (level.palette.doses, e.g. [0.3, 1, 3]). Everything in the
// interface that reads build.drugs goes through these helpers.

export const drugId = (d) => (typeof d === 'string' ? d : d && typeof d === 'object' && typeof d.id === 'string' ? d.id : null);
export const drugDose = (d) => (d && typeof d === 'object' && Number.isFinite(d.dose) && d.dose > 0 ? d.dose : 1);

/** The drugs given, as [{ id, dose }], malformed entries skipped. */
export const givenDrugs = (build) => (Array.isArray(build?.drugs) ? build.drugs : [])
  .filter((d) => drugId(d) != null).map((d) => ({ id: drugId(d), dose: drugDose(d) }));

/** The entry stored in build.drugs for a drug at a dose. */
export const drugEntry = (id, dose = 1) => (dose === 1 ? id : { id, dose });

/** The level's dose list (ascending, containing 1), or null when it offers none. */
export function levelDoses(level) {
  const d = level?.palette?.doses;
  if (!Array.isArray(d)) return null;
  const list = [...new Set(d.filter((x) => Number.isFinite(x) && x > 0))].sort((a, b) => a - b);
  return list.length > 1 && list.includes(1) ? list : null;
}

const fmt = (x) => String(Math.round(x * 100) / 100);
/** "low / standard / high" when the level offers three doses, otherwise "×0.3". */
export function doseLabel(dose, doses) {
  if (doses?.length === 3 && doses.includes(dose)) return ['low', 'standard', 'high'][doses.indexOf(dose)];
  return `×${fmt(dose)}`;
}
/** A drug's name with its dose, for text: "Haloperidol", "Haloperidol (high dose)". */
export function drugText(name, dose, doses) {
  if (dose === 1) return name;
  const l = doseLabel(dose, doses);
  return l.startsWith('×') ? `${name} ${l}` : `${name} (${l} dose)`;
}

/** Repair a saved drug list for a level: unique ids, doses snapped to what the level offers. */
export function cleanDrugs(list, level, parts) {
  const doses = levelDoses(level), seen = new Set(), out = [];
  const known = (id) => !parts || !Object.keys(parts).length || parts[id];
  for (const d of Array.isArray(list) ? list : []) {
    const id = drugId(d);
    if (id == null || seen.has(id) || !known(id)) continue;
    seen.add(id);
    let dose = drugDose(d);
    if (!doses) dose = 1;
    else if (!doses.includes(dose)) dose = doses.reduce((a, x) => (Math.abs(Math.log(x / dose)) < Math.abs(Math.log(a / dose)) ? x : a), 1);
    out.push(drugEntry(id, dose));
  }
  return out;
}
