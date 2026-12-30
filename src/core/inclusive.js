// core/inclusive.js: prices that already hold GST, stamp duty and registration (projects.price_all_inclusive = 1).
// Works out the agreement value from the total, so agreement value + taxes comes back to that total to the paisa.
// The rates always come from the caller (Settings, or typed on the sheet): nothing is built in. Confirm with your CA / advocate.

// taxesOf(agreement) returns { name: paise, ... } for that agreement value.
export function splitInclusive(total, taxesOf) {
  const sum = (t) => Object.values(t).reduce((a, b) => a + b, 0);
  let agreement = total;
  for (let i = 0; i < 40; i++) { const next = total - sum(taxesOf(agreement)); if (next === agreement) break; agreement = next; }
  const taxes = taxesOf(agreement);
  return { agreement: total - sum(taxes), taxes };
}

export async function isAllInclusive(env, projectId) {
  const p = await env.DB.prepare('SELECT price_all_inclusive AS v FROM projects WHERE id = ?').bind(projectId).first();
  return !!(p && p.v === 1);
}

// GST, stamp duty and registration for an agreement value, the way a cost sheet works them out. regFixed = a registration fee typed by hand.
export function sheetTaxes({ gstBp, stampBp, regBp, regCap, regFixed = null }) {
  return (a) => {
    let reg = regFixed;
    if (reg === null) { reg = Math.round((a * regBp) / 10000); if (regCap > 0 && reg > regCap) reg = regCap; }
    return { gst: Math.round((a * gstBp) / 10000), stamp: Math.round((a * stampBp) / 10000), reg };
  };
}
