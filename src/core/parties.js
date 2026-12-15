// core/parties.js - one party master across vendors, contractors, professionals and brokers.
// A party is the real-world firm or person behind those four registers. GSTIN and PAN are unique
// when present, so the same tax identifier cannot sit on two parties. Name and phone matches only
// warn, because two firms can honestly share a phone (a common accountant, for example).
import { panHash } from './pin.js';

export const GSTIN_RE = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
export const PAN_RE = /^[A-Z]{5}[0-9]{4}[A-Z]$/;

export const normGstin = (v) => String(v == null ? '' : v).toUpperCase().replace(/[^0-9A-Z]/g, '').slice(0, 15);
export const normPhone = (v) => { const d = String(v == null ? '' : v).replace(/\D/g, ''); return d.length > 10 ? d.slice(-10) : d; };
export const normName = (v) => String(v == null ? '' : v).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

export function gstinProblem(v) {
  const g = normGstin(v);
  if (!g) return null;
  return GSTIN_RE.test(g) ? null : 'The GSTIN looks wrong (15 characters, for example 27ABCDE1234F1Z5).';
}

// The four registers that feed the party master. table names are from a fixed list, never from input.
export const SOURCE_TABLES = {
  vendor: { table: 'pro_vendors', nameCol: 'name', panCol: 'pan' },
  contractor: { table: 'con_contractors', nameCol: 'name', panCol: 'pan_enc' },
  professional: { table: 'pro_professionals', nameCol: 'name', panCol: 'pan_enc' },
  broker: { table: 'sal_partners', nameCol: 'firm', panCol: 'pan_enc' },
};

const nowText = () => new Date().toISOString().replace('T', ' ').substring(0, 19);

const PLAIN_PAN = (v) => String(v == null ? '' : v).trim().toUpperCase();

// One statement. Tax identifiers are checked before phone and name, so the caller is told the
// strongest reason the party already exists.
export async function findPartyMatch(env, { gstin, pan, panHashValue, phone, name } = {}) {
  const g = normGstin(gstin);
  const hash = panHashValue || (pan ? await panHash(env, PLAIN_PAN(pan)) : '');
  const ph = normPhone(phone);
  const nm = String(name == null ? '' : name).trim().toLowerCase();
  if (!g && !hash && !ph && !nm) return null;
  const row = await env.DB.prepare(`SELECT id, name, gstin_norm, pan_last4, phone_norm,
      CASE WHEN ?1 <> '' AND gstin_norm = ?1 THEN 'gstin'
           WHEN ?2 <> '' AND pan_hash = ?2 THEN 'pan'
           WHEN ?3 <> '' AND phone_norm = ?3 THEN 'phone'
           ELSE 'name' END AS matched_on
    FROM parties
    WHERE deleted_at IS NULL AND (
      (?1 <> '' AND gstin_norm = ?1) OR (?2 <> '' AND pan_hash = ?2) OR
      (?3 <> '' AND phone_norm = ?3) OR (?4 <> '' AND lower(name) = ?4))
    ORDER BY CASE WHEN ?1 <> '' AND gstin_norm = ?1 THEN 0
                  WHEN ?2 <> '' AND pan_hash = ?2 THEN 1
                  WHEN ?3 <> '' AND phone_norm = ?3 THEN 2 ELSE 3 END
    LIMIT 1`).bind(g, hash || '', ph, nm).first();
  return row || null;
}

// Create the party if it is new, otherwise reuse it and fill only the identifiers it is missing.
// Then point the source row at it. Returns { id, created, matched }.
export async function ensureParty(env, { table, id, name, gstin, pan, phone, now } = {}) {
  const src = SOURCE_TABLES[table];
  if (!src) throw new Error('Unknown party table');
  const cleanName = String(name == null ? '' : name).trim().slice(0, 160);
  if (!cleanName) throw new Error('A party needs a name');
  const g = normGstin(gstin) || null;
  const plainPan = PLAIN_PAN(pan);
  const hash = plainPan && PAN_RE.test(plainPan) ? await panHash(env, plainPan) : null;
  const last4 = hash ? plainPan.slice(-4) : null;
  const ph = normPhone(phone) || null;

  let party = null;
  if (g) party = await env.DB.prepare('SELECT * FROM parties WHERE gstin_norm = ? AND deleted_at IS NULL').bind(g).first();
  if (!party && hash) party = await env.DB.prepare('SELECT * FROM parties WHERE pan_hash = ? AND deleted_at IS NULL').bind(hash).first();

  let created = false;
  if (!party) {
    const r = await env.DB.prepare('INSERT INTO parties (name, gstin_norm, pan_hash, pan_last4, phone_norm, created_at) VALUES (?, ?, ?, ?, ?, ?)')
      .bind(cleanName, g, hash, last4, ph, now || nowText()).run();
    party = { id: r.meta.last_row_id, name: cleanName, gstin_norm: g, pan_hash: hash, pan_last4: last4, phone_norm: ph };
    created = true;
  } else {
    const sets = []; const args = [];
    if (!party.gstin_norm && g) { sets.push('gstin_norm = ?'); args.push(g); }
    if (!party.pan_hash && hash) { sets.push('pan_hash = ?'); args.push(hash); }
    if (!party.pan_last4 && last4) { sets.push('pan_last4 = ?'); args.push(last4); }
    if (!party.phone_norm && ph) { sets.push('phone_norm = ?'); args.push(ph); }
    if (sets.length) await env.DB.prepare(`UPDATE parties SET ${sets.join(', ')} WHERE id = ?`).bind(...args, party.id).run();
  }

  await env.DB.prepare(`UPDATE ${src.table} SET party_id = ? WHERE id = ?`).bind(party.id, id).run();
  return { id: party.id, name: party.name || cleanName, created };
}

// Attach an existing source row to an existing party after checking it does not carry another
// party's GSTIN or PAN. Used by the Parties screen to merge a duplicate the user has confirmed.
export async function linkSource(env, { partyId, table, id, vendorId } = {}) {
  const src = SOURCE_TABLES[table];
  if (!src) return { error: 'Pick a vendor, contractor, professional or broker.' };
  const row = await env.DB.prepare(`SELECT id, ${src.nameCol} AS name, gstin, party_id FROM ${src.table} WHERE id = ? AND deleted_at IS NULL`).bind(id).first();
  if (!row) return { error: 'That record was not found.' };
  if (row.party_id && Number(row.party_id) !== Number(partyId)) {
    const other = await env.DB.prepare('SELECT name FROM parties WHERE id = ?').bind(row.party_id).first();
    return { error: `${row.name} is already on ${other ? other.name : 'another party'}. Merge that party into this one instead.` };
  }
  const g = normGstin(row.gstin);
  if (g) {
    const owner = await env.DB.prepare('SELECT id, name FROM parties WHERE gstin_norm = ? AND deleted_at IS NULL').bind(g).first();
    if (owner && Number(owner.id) !== Number(partyId)) return { error: `GSTIN ${g} already belongs to ${owner.name}.` };
  }
  await env.DB.prepare(`UPDATE ${src.table} SET party_id = ? WHERE id = ?`).bind(partyId, id).run();
  if (vendorId !== undefined && vendorId !== null && ['contractor', 'professional', 'broker'].includes(table)) {
    const v = await env.DB.prepare('SELECT id FROM pro_vendors WHERE id = ? AND deleted_at IS NULL').bind(vendorId).first();
    if (!v) return { error: 'That vendor record was not found.' };
    await env.DB.prepare(`UPDATE ${src.table} SET vendor_id = ? WHERE id = ?`).bind(vendorId, id).run();
  }
  return { ok: true, name: row.name };
}

// Merge one party into another after the user confirms they are the same firm. Refuses when the two
// carry different GSTINs or PANs; moves every register row and keeps the merged-away row for history.
export async function mergeParties(env, { targetId, fromId, nowStr = nowText } = {}) {
  const target = Number(targetId), from = Number(fromId);
  if (!target || !from || target === from) return { error: 'Pick two different parties.' };
  const a = await env.DB.prepare('SELECT * FROM parties WHERE id = ? AND deleted_at IS NULL').bind(target).first();
  const b = await env.DB.prepare('SELECT * FROM parties WHERE id = ? AND deleted_at IS NULL').bind(from).first();
  if (!a || !b) return { error: 'Party not found.' };
  if (b.gstin_norm && a.gstin_norm && b.gstin_norm !== a.gstin_norm) return { error: `The two parties carry different GSTINs (${a.gstin_norm} and ${b.gstin_norm}), so they cannot be the same firm.` };
  if (b.pan_hash && a.pan_hash && b.pan_hash !== a.pan_hash) return { error: 'The two parties carry different PANs, so they cannot be the same person.' };

  let moved = 0;
  for (const src of Object.values(SOURCE_TABLES)) {
    const r = await env.DB.prepare(`UPDATE ${src.table} SET party_id = ? WHERE party_id = ?`).bind(target, from).run();
    moved += Number(r.meta.changes || 0);
  }
  const sets = []; const args = [];
  if (!a.gstin_norm && b.gstin_norm) { sets.push('gstin_norm = ?'); args.push(b.gstin_norm); }
  if (!a.pan_hash && b.pan_hash) { sets.push('pan_hash = ?', 'pan_last4 = ?'); args.push(b.pan_hash, b.pan_last4); }
  if (!a.pan_last4 && b.pan_last4) { sets.push('pan_last4 = ?'); args.push(b.pan_last4); }
  if (!a.phone_norm && b.phone_norm) { sets.push('phone_norm = ?'); args.push(b.phone_norm); }
  if (sets.length) await env.DB.prepare(`UPDATE parties SET ${sets.join(', ')} WHERE id = ?`).bind(...args, target).run();
  // If the surviving party is also a vendor, point the moved contractor/professional/broker rows at it.
  const vendor = await env.DB.prepare('SELECT id FROM pro_vendors WHERE party_id = ? AND deleted_at IS NULL ORDER BY id LIMIT 1').bind(target).first();
  if (vendor) {
    for (const t of ['con_contractors', 'pro_professionals', 'sal_partners']) {
      await env.DB.prepare(`UPDATE ${t} SET vendor_id = ? WHERE party_id = ? AND (vendor_id IS NULL OR vendor_id = ?)`).bind(vendor.id, target, vendor.id).run();
    }
  }
  // Clear the identifiers on the merged-away row so the unique indexes stay free.
  await env.DB.prepare('UPDATE parties SET deleted_at = ?, gstin_norm = NULL, pan_hash = NULL, phone_norm = NULL WHERE id = ?').bind(nowStr(), from).run();
  return { ok: true, moved, name: b.name };
}
// Owner-only reconciliation. Fills the PAN hash (which needs APP_KEY, so SQL could not do it in the
// migration), links any row the migration could not match, and reports conflicts rather than merging
// two different parties that share a PAN.
// One request must stay well under the 50-statement free-plan budget: parties are read once and matched
// in memory, and the writes are capped at `budget` statements. Newest rows are handled first, so a
// partial run always finishes the records just entered; the caller repeats until `more` is false.
export async function partySync(env, { decryptSetting, nowStr = nowText, budget = 34 } = {}) {
  const out = { checked: 0, linked: 0, created: 0, pan_set: 0, conflicts: [], duplicates: [], more: false, remaining: 0 };
  const plain = async (raw) => {
    if (!raw) return '';
    const cipher = String(raw).startsWith('enc:') ? String(raw).slice(4) : String(raw);
    try { const p = await decryptSetting(env, cipher); return PLAIN_PAN(p); } catch (e) { return PLAIN_PAN(raw); }
  };

  // Every party once: matching, the PAN uniqueness check and the duplicate list then cost no statements.
  const parties = (await env.DB.prepare('SELECT id, name, gstin_norm, pan_hash, pan_last4, phone_norm FROM parties WHERE deleted_at IS NULL ORDER BY id').all()).results;
  const byId = new Map(), byGstin = new Map(), byPan = new Map(), byPhone = new Map(), byName = new Map();
  const remember = (p) => {
    p = { ...p, id: Number(p.id) };
    byId.set(p.id, p);
    if (p.gstin_norm) byGstin.set(p.gstin_norm, p);
    if (p.pan_hash) byPan.set(p.pan_hash, p);
    if (p.phone_norm) byPhone.set(p.phone_norm, p);
    const n = String(p.name || '').trim().toLowerCase();
    if (n && !byName.has(n)) byName.set(n, p);
    return p;
  };
  parties.forEach(remember);

  // Four reads, one per register, newest first.
  const rows = [];
  for (const [kind, src] of Object.entries(SOURCE_TABLES)) {
    const list = (await env.DB.prepare(`SELECT id, ${src.nameCol} AS name, gstin, phone, ${src.panCol} AS pan_raw, party_id FROM ${src.table} WHERE deleted_at IS NULL ORDER BY id DESC`).all()).results;
    for (const row of list) rows.push({ kind, src, row });
  }
  out.checked = rows.length;

  let spent = 0;
  for (let i = 0; i < rows.length; i++) {
    const { kind, src, row } = rows[i];
    const pan = await plain(row.pan_raw);
    const hash = pan && PAN_RE.test(pan) ? await panHash(env, pan) : null;
    const g = normGstin(row.gstin), ph = normPhone(row.phone);
    const nm = String(row.name == null ? '' : row.name).trim().toLowerCase();
    let party = row.party_id ? byId.get(Number(row.party_id)) || null : null;
    if (!party) party = byGstin.get(g) || byPan.get(hash) || byPhone.get(ph) || byName.get(nm) || null;
    const needCreate = !party;
    const needLink = !needCreate && Number(row.party_id) !== Number(party.id);
    const panConflict = !needCreate && hash && party.pan_hash && party.pan_hash !== hash;
    const otherPan = !needCreate && hash && !party.pan_hash ? byPan.get(hash) : null;
    const needPan = !!(hash && !needCreate && !party.pan_hash && !otherPan);
    const cost = (needCreate ? 2 : needLink ? 1 : 0) + (needPan ? 1 : 0);
    if (cost && spent + cost > budget) { out.more = true; out.remaining = rows.length - i; break; }

    if (panConflict) {
      out.conflicts.push({ kind, id: row.id, name: row.name, reason: 'This row carries a different PAN from the party it is linked to.' });
      continue;
    }
    if (otherPan) {
      out.conflicts.push({ kind, id: row.id, name: row.name, reason: `The same PAN is already on ${otherPan.name}.` });
      continue;
    }
    if (needCreate) {
      const r = await env.DB.prepare('INSERT INTO parties (name, gstin_norm, pan_hash, pan_last4, phone_norm, created_at) VALUES (?, ?, ?, ?, ?, ?)')
        .bind(String(row.name || '').trim().slice(0, 160) || kind, g || null, hash || null, hash ? pan.slice(-4) : null, ph || null, nowStr()).run();
      party = remember({ id: r.meta.last_row_id, name: String(row.name || '').trim().slice(0, 160) || kind, gstin_norm: g || null, pan_hash: hash || null, pan_last4: hash ? pan.slice(-4) : null, phone_norm: ph || null });
      out.created++;
      spent++;
    } else if (needLink) {
      out.linked++;
    }
    if (needCreate || needLink) {
      await env.DB.prepare(`UPDATE ${src.table} SET party_id = ? WHERE id = ?`).bind(party.id, row.id).run();
      spent++;
    }
    if (needPan) {
      await env.DB.prepare('UPDATE parties SET pan_hash = ?, pan_last4 = ? WHERE id = ?').bind(hash, pan.slice(-4), party.id).run();
      party.pan_hash = hash; party.pan_last4 = pan.slice(-4);
      byPan.set(hash, party);
      out.pan_set++;
      spent++;
    }
  }

  const groups = new Map();
  for (const p of byId.values()) {
    const keys = [];
    if (p.phone_norm) keys.push('phone:' + p.phone_norm);
    const n = normName(p.name);
    if (n) keys.push('name:' + n);
    for (const k of keys) {
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k).push({ id: p.id, name: p.name, gstin: p.gstin_norm || '', pan_last4: p.pan_last4 || '' });
    }
  }
  for (const [key, list] of groups) {
    if (list.length > 1) out.duplicates.push({ on: key.split(':')[0], value: key.slice(key.indexOf(':') + 1), parties: list });
  }
  return out;
}
