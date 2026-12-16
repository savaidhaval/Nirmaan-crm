// tests/drivefolders_unit.mjs — the Google Drive folder layout (src/core/drivefolders.js) against a pretend Drive and an
// in-memory database: where new uploads go, backups by month, archive/restore, and the "Tidy Drive folders" steps that
// move files saved under the old flat layout. No Google account or Worker needed. Run: node tests/drivefolders_unit.mjs
import { DatabaseSync } from 'node:sqlite';
import * as F from '../src/core/drivefolders.js';

let pass = 0, fail = 0;
const ok = (n, c, x = '') => { c ? pass++ : fail++; console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${c ? '' : '  ' + x}`); };

// ---- pretend database (the D1 calls the module uses: prepare/bind/first/all/run) ----
const sql = new DatabaseSync(':memory:');
sql.exec(`CREATE TABLE settings (key TEXT PRIMARY KEY, value_json TEXT NOT NULL, updated_by INTEGER, updated_at TEXT);
CREATE TABLE projects (id INTEGER PRIMARY KEY, name TEXT, code TEXT, status TEXT);
CREATE TABLE drive_folders (id INTEGER PRIMARY KEY AUTOINCREMENT, path_key TEXT NOT NULL UNIQUE, project_id INTEGER, drive_folder_id TEXT NOT NULL, created_at TEXT);
CREATE TABLE documents (id INTEGER PRIMARY KEY, project_id INTEGER, module TEXT, category TEXT, title TEXT, drive_file_id TEXT, drive_folder_id TEXT, deleted_at TEXT);`);
const DB = { prepare(q) { const st = sql.prepare(q); let args = [];
  const o = { bind(...a) { args = a; return o; }, first() { return st.get(...args) || null; }, all() { return { results: st.all(...args) }; }, run() { return st.run(...args); } };
  return o; } };
const env = { DB };

// ---- pretend Drive ----
const items = new Map(); let seq = 0; let calls = 0;
const add = (name, parent, folder = true) => { const id = 'id' + (++seq); items.set(id, { id, name, parents: parent ? [parent] : [], folder }); return id; };
const childrenNamed = (name, parent) => [...items.values()].filter((i) => i.folder && i.name === name && (!parent || i.parents.includes(parent)));
globalThis.fetch = async (url, opt = {}) => {
  calls++;
  const u = new URL(url); const m = (opt.method || 'GET').toUpperCase();
  const json = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { 'Content-Type': 'application/json' } });
  const id = decodeURIComponent((u.pathname.match(/\/files\/([^/]+)$/) || [])[1] || '');
  if (m === 'GET' && !id && /mimeType !=/.test(u.searchParams.get('q'))) { const parent = (u.searchParams.get('q').match(/'([^']+)' in parents/) || [])[1];
    const n = Number(u.searchParams.get('pageSize') || 100);
    return json({ files: [...items.values()].filter((i) => !i.folder && i.parents.includes(parent)).slice(0, n).map((i) => ({ id: i.id, name: i.name })) }); }
  if (m === 'GET' && !id) { const q = u.searchParams.get('q'); const name = (q.match(/name = '([^']*)'/) || [])[1]; const parent = (q.match(/'([^']+)' in parents/) || [])[1];
    return json({ files: childrenNamed(name, parent).map((i) => ({ id: i.id, name: i.name })) }); }
  if (m === 'POST' && !id) { const b = JSON.parse(opt.body); return json({ id: add(b.name, b.parents && b.parents[0]) }); }
  const it = items.get(id); if (!it) return json({ error: 'nf' }, 404);
  if (m === 'GET') return json({ parents: it.parents, name: it.name });
  if (m === 'PATCH') { const ap = u.searchParams.get('addParents'); const rp = u.searchParams.get('removeParents');
    if (rp) it.parents = it.parents.filter((p) => !rp.split(',').includes(p)); if (ap) it.parents.push(ap);
    const b = opt.body ? JSON.parse(opt.body) : {}; if (b.name) it.name = b.name; return json({ id }); }
  return json({}, 400);
};
const pathOf = (id) => { const out = []; let cur = items.get(id); while (cur) { out.unshift(cur.name); cur = items.get(cur.parents[0]); } return out.join(' / '); };

// ---- the old flat layout, as production had it before ----
const root = add('NirmaanCRM', null);
sql.prepare("INSERT INTO settings (key, value_json) VALUES ('storage.gdrive.root_folder_id', ?)").run(root);
sql.exec("INSERT INTO projects VALUES (2, 'Pushpak Nagar 40C', 'PC', 'construction'), (3, 'QA tower', 'QA-T1', 'archived'), (4, 'New Wing', 'NW', 'planning')");
const general = add('General', root), pc = add('PC', root), qa = add('QA-T1', root), oldBackups = add('Backups', root);
sql.prepare("INSERT INTO drive_folders (path_key, project_id, drive_folder_id) VALUES ('p:0', NULL, ?), ('p:2', 2, ?), ('p:3', 3, ?)").run(general, pc, qa);
const oldB = []; for (let d = 1; d <= 9; d++) oldB.push(add(`nirmaan-backup-2026-11-2${d % 9}-part1of3.json`, oldBackups, false));
oldB.push(add('nirmaan-backup-2026-12-15-part1of3.json', oldBackups, false));
const f1 = add('photo.jpg', pc, false), f2 = add('sale-deed.pdf', pc, false), f3 = add('note.txt', general, false), f4 = add('qa.pdf', qa, false);
sql.prepare(`INSERT INTO documents (id, project_id, module, category, title, drive_file_id, drive_folder_id) VALUES
  (1, 2, 'site', 'photo', 'Reference photo', ?, ?), (2, 2, NULL, 'legal', 'Sale deed', ?, ?), (3, NULL, NULL, 'other', 'Note', ?, ?), (4, 3, 'quality', NULL, 'QA report', ?, ?)`).run(f1, pc, f2, pc, f3, general, f4, qa);

// ---- section rules ----
ok('site files go to 04 Site & Quality', F.SECTIONS[F.sectionFor({ module: 'site' })] === '04 Site & Quality');
ok('a legal paper goes to 01 Land & Approvals', F.SECTIONS[F.sectionFor({ category: 'legal' })] === '01 Land & Approvals');
ok('module wins over category', F.sectionFor({ module: 'sales', category: 'legal' }) === 'sales');
ok('unknown files go to 09 Other', F.SECTIONS[F.sectionFor({ module: 'x' })] === '09 Other');
ok('folder names lose slashes', F.projectFolderName({ code: 'PC', name: 'Plot 40C / Wing A' }) === 'PC - Plot 40C Wing A');

// ---- tidy, step by step until nothing is left ----
let steps = 0, last;
do { calls = 0; last = await F.tidyStep(env, 'tok', 6); steps++; ok(`tidy step ${steps} stays well under 50 Drive calls`, calls <= 40, String(calls)); } while (last.remaining && steps < 10);
ok('tidy finishes', last.remaining === 0, JSON.stringify(last));
ok('General became Company', items.get(general).name === 'Company' && pathOf(general) === 'NirmaanCRM / Company');
ok('the PC folder moved under Projects with its name', pathOf(pc) === 'NirmaanCRM / Projects / PC - Pushpak Nagar 40C', pathOf(pc));
ok('the archived project went to Archive', pathOf(qa) === 'NirmaanCRM / Archive / QA-T1 - QA tower', pathOf(qa));
ok('the photo is in 04 Site & Quality', pathOf(f1) === 'NirmaanCRM / Projects / PC - Pushpak Nagar 40C / 04 Site & Quality / photo.jpg', pathOf(f1));
ok('the sale deed is in 01 Land & Approvals', pathOf(f2).endsWith('PC - Pushpak Nagar 40C / 01 Land & Approvals / sale-deed.pdf'), pathOf(f2));
ok('a file with no project is in Company / 09 Other', pathOf(f3) === 'NirmaanCRM / Company / 09 Other / note.txt', pathOf(f3));
ok('the archived project\'s file is filed inside Archive', pathOf(f4) === 'NirmaanCRM / Archive / QA-T1 - QA tower / 04 Site & Quality / qa.pdf', pathOf(f4));
ok('old backup files are filed by month', oldB.every((id) => /^NirmaanCRM \/ Backups \/ 2026-1[12] \/ nirmaan-backup/.test(pathOf(id))), oldB.map(pathOf).join(' | '));
ok('November and December backups are apart', pathOf(oldB[9]).includes('/ 2026-12 /') && pathOf(oldB[0]).includes('/ 2026-11 /'));
ok('the database knows each file\'s new folder', sql.prepare('SELECT drive_folder_id FROM documents WHERE id = 1').get().drive_folder_id === items.get(f1).parents[0]);
calls = 0; const again = await F.tidyStep(env, 'tok', 6);
ok('running tidy again changes nothing', again.moved === 0 && again.remaining === 0, JSON.stringify(again));

// ---- new uploads, backups, archive ----
const up = await F.uploadFolder(env, 'tok', 4, { module: 'drawings' });
ok('a new project gets Projects / code - name / 02 Drawings', pathOf(up) === 'NirmaanCRM / Projects / NW - New Wing / 02 Drawings', pathOf(up));
calls = 0; const up2 = await F.uploadFolder(env, 'tok', 4, { module: 'drawings' });
ok('the second upload reuses the remembered folder with no Drive call', up2 === up && calls === 0, String(calls));
const bk = await F.backupFolder(env, 'tok', '2026-12-16');
ok('backups go to Backups / 2026-12 inside the existing Backups folder', pathOf(bk) === 'NirmaanCRM / Backups / 2026-12' && items.get(bk).parents[0] === oldBackups, pathOf(bk));
sql.exec("UPDATE projects SET status = 'archived' WHERE id = 2");
await F.setProjectArchived(env, 'tok', 2, true);
ok('archiving moves the project folder to Archive', pathOf(pc) === 'NirmaanCRM / Archive / PC - Pushpak Nagar 40C', pathOf(pc));
await F.setProjectArchived(env, 'tok', 2, false);
ok('restoring moves it back to Projects', pathOf(pc) === 'NirmaanCRM / Projects / PC - Pushpak Nagar 40C', pathOf(pc));
ok('no stray folders at the top', [...items.values()].filter((i) => i.parents[0] === root).map((i) => i.name).sort().join(',') === 'Archive,Backups,Company,Projects',
  [...items.values()].filter((i) => i.parents[0] === root).map((i) => i.name).sort().join(','));

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
