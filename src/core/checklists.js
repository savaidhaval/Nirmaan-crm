// core/checklists.js — Phase 2D: the handoff checklists.
//
// The first version of the booking file checklist is a JSON column on the booking (no task table).
// Each item names the desk that owns it, so the booking shows not only what is missing but who has
// to close it. The loan item is optional: a cash buyer should not be shown as incomplete forever.

export const BOOKING_FILE_ITEMS = [
  { key: 'kyc', label: 'KYC of the buyer and co-applicants', owner: 'sales', hint: 'PAN, photo ID and address proof.' },
  { key: 'cost_sheet', label: 'Cost sheet signed by the buyer', owner: 'sales' },
  { key: 'token', label: 'Token amount received and receipt issued', owner: 'accounts' },
  { key: 'booking_form', label: 'Booking form signed', owner: 'sales' },
  { key: 'afs_draft', label: 'Agreement for Sale draft shared', owner: 'sales' },
  { key: 'afs_registered', label: 'Agreement registered and Index-II filed', owner: 'accounts' },
  { key: 'loan', label: 'Home loan application or sanction', owner: 'sales', optional: true },
  { key: 'parking', label: 'Parking allotted and recorded', owner: 'sales' },
  { key: 'possession', label: 'Possession documents signed', owner: 'pm' },
];

export const fileItemLabel = (key) => (BOOKING_FILE_ITEMS.find((d) => d.key === key) || {}).label || key;

function parse(raw) {
  if (!raw) return {};
  try {
    const v = JSON.parse(raw);
    return v && typeof v === 'object' ? v : {};
  } catch (e) {
    return {};
  }
}

// The stored JSON is sparse: only ticked items are written. This puts it back into the item order the
// page expects and works out completion over the required items.
export function bookingFileChecklist(raw) {
  const saved = parse(raw);
  const items = BOOKING_FILE_ITEMS.map((d) => {
    const s = saved[d.key] || {};
    return { ...d, done: !!s.done, by_name: s.by_name || '', at: s.at || '', note: s.note || '' };
  });
  const required = items.filter((i) => !i.optional);
  const done = required.filter((i) => i.done).length;
  return { items, done, total: required.length, percent: required.length ? Math.round((done * 100) / required.length) : 0 };
}

// Returns the new JSON value, or null when the key is not one of ours.
export function setFileChecklistItem(raw, key, done, user, now) {
  if (!BOOKING_FILE_ITEMS.some((d) => d.key === key)) return null;
  const saved = parse(raw);
  saved[key] = done
    ? { done: true, by: user.user_id, by_name: user.name || '', at: now }
    : { done: false, by: user.user_id, by_name: user.name || '', at: now };
  return saved;
}
