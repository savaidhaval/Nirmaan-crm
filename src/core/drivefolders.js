// drivefolders.js — one tidy folder layout for every file the CRM saves in Google Drive.
//
//   NirmaanCRM/
//     Projects/
//       <CODE> - <Project name>/
//         01 Land & Approvals/   02 Drawings/   03 Sales & Buyers/   04 Site & Quality/
//         05 Purchase & Stores/  06 Accounts/   07 Possession & Handover/   09 Other/
//     Company/                   files that belong to no project, same section folders
//     Backups/<YYYY-MM>/         nightly backup parts
//     Archive/                   folders of archived projects
//
// Section folders are made only when the first file for them arrives, so nothing empty is created.
// Every folder id is remembered in drive_folders (path_key), so a folder is looked up in Drive once.
// The CRM's Drive permission is drive.file: it can see and move only what it created itself.

import * as gdrive from './gdrive.js';

export const SECTIONS = {
  land: '01 Land & Approvals',
  drawings: '02 Drawings',
  sales: '03 Sales & Buyers',
  site: '04 Site & Quality',
  purchase: '05 Purchase & Stores',
  accounts: '06 Accounts',
  possession: '07 Possession & Handover',
  other: '09 Other',
};
export const TOP = { projects: 'Projects', company: 'Company', backups: 'Backups', archive: 'Archive' };

const BY_MODULE = {
  rera: 'land', projects: 'land', redevelopment: 'land', land: 'land', approvals_authority: 'land', bd: 'land', feasibility: 'land',
  drawings: 'drawings',
  sales: 'sales', brochure: 'sales', bookings: 'sales', marketing: 'sales',
  site: 'site', quality: 'site', safety: 'site', dpr: 'site',
  procurement: 'purchase', stores: 'purchase', contractors: 'purchase', parties: 'purchase', professionals: 'purchase',
  petty: 'accounts', budget: 'accounts', statement: 'accounts', finance: 'accounts', bank: 'accounts', approvals: 'accounts', tally: 'accounts',
  possession: 'possession', dlp: 'possession', snags: 'possession', handover: 'possession',
};
const BY_CATEGORY = {
  approval: 'land', certificate: 'land', legal: 'land', society: 'land', feasibility: 'land', business_development: 'land',
  drawing: 'drawings',
  agreement: 'sales', kyc: 'sales', brochure: 'sales',
  photo: 'site', quality: 'site',
  party_doc: 'purchase',
  statement: 'accounts',
};

// Which section folder a document belongs in: its module first, then its category, else "09 Other".
export function sectionFor(doc) {
  const m = String((doc && doc.module) || '').toLowerCase();
  const c = String((doc && doc.category) || '').toLowerCase();
  return BY_MODULE[m] || BY_CATEGORY[c] || 'other';
}

// Drive folder names: no slashes or control characters, at most 100 characters.
export function cleanName(s) {
  return String(s || '').replace(/[\u0000-\u001f\\/]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 100) || 'Untitled';
}
export function projectFolderName(p) {
  return cleanName(p && p.name && p.code ? `${p.code} - ${p.name}` : (p && (p.code || p.name)) || 'Project');
}

async function remembered(env, key) {
  const r = await env.DB.prepare('SELECT drive_folder_id FROM drive_folders WHERE path_key = ?').bind(key).first();
  return r ? r.drive_folder_id : null;
}
async function remember(env, key, projectId, id) {
  await env.DB.prepare('INSERT INTO drive_folders (path_key, project_id, drive_folder_id) VALUES (?, ?, ?) ON CONFLICT(path_key) DO UPDATE SET drive_folder_id = excluded.drive_folder_id').bind(key, projectId || null, id).run();
}

// The folder for `key`: remembered, else found by name under parent, else created.
export async function ensureFolder(env, token, key, name, parentId, projectId) {
  const hit = await remembered(env, key);
  if (hit) return hit;
  const found = await gdrive.findDriveFolder(env, token, name, parentId);
  const id = (found.files && found.files[0]) ? found.files[0].id : (await gdrive.createDriveFolder(env, token, name, parentId)).id;
  await remember(env, key, projectId, id);
  return id;
}

async function rootId(env) {
  const r = await env.DB.prepare("SELECT value_json FROM settings WHERE key = 'storage.gdrive.root_folder_id'").first();
  if (!r) throw new Error('Google Drive is not connected.');
  try { const v = JSON.parse(r.value_json); return typeof v === 'string' ? v : String(v); } catch (e) { return r.value_json; }
}

export async function topFolder(env, token, which) {
  return ensureFolder(env, token, 'top:' + which, TOP[which], await rootId(env), null);
}

// Move a file or folder to a new parent (and optionally rename it) with one PATCH; parents come from one GET.
export async function moveItem(token, id, newParentId, newName) {
  const meta = await gdrive.driveFetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(id)}?fields=parents,name`, { headers: { Authorization: `Bearer ${token}` } });
  if (!meta.ok) throw new Error('Drive could not find the item (' + meta.status + ').');
  const m = await meta.json();
  const parents = (m.parents || []).filter((p) => p !== newParentId);
  const already = (m.parents || []).includes(newParentId);
  if (already && !parents.length && (!newName || m.name === newName)) return false;
  const q = new URLSearchParams({ fields: 'id' });
  if (!already) q.set('addParents', newParentId);
  if (parents.length) q.set('removeParents', parents.join(','));
  const res = await gdrive.driveFetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(id)}?${q}`, {
    method: 'PATCH', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(newName ? { name: newName } : {}),
  });
  if (!res.ok) throw new Error('Drive move failed (' + res.status + ').');
  return true;
}

// The folder of one project: Projects/<CODE - Name> (Archive/<...> while archived).
export async function projectFolder(env, token, projectId) {
  const key = 'p:' + projectId;
  const hit = await remembered(env, key);
  if (hit) return hit;
  const p = await env.DB.prepare('SELECT id, code, name, status FROM projects WHERE id = ?').bind(projectId).first();
  const parent = await topFolder(env, token, p && p.status === 'archived' ? 'archive' : 'projects');
  return ensureFolder(env, token, key, projectFolderName(p), parent, projectId);
}

// The company folder (files with no project). Older connections kept these in "General" (path_key p:0).
export async function companyFolder(env, token) {
  const legacy = await remembered(env, 'p:0');
  if (legacy) return legacy;
  return ensureFolder(env, token, 'p:0', TOP.company, await rootId(env), null);
}

// Where a new upload goes.
export async function uploadFolder(env, token, projectId, doc) {
  const section = sectionFor(doc);
  if (projectId) {
    const base = await projectFolder(env, token, projectId);
    return ensureFolder(env, token, `p:${projectId}:${section}`, SECTIONS[section], base, projectId);
  }
  const base = await companyFolder(env, token);
  return ensureFolder(env, token, `c:${section}`, SECTIONS[section], base, null);
}

// Backups/<YYYY-MM> for a backup made on `day` (YYYY-MM-DD).
export async function backupFolder(env, token, day) {
  const month = String(day).slice(0, 7);
  return ensureFolder(env, token, 'b:' + month, month, await topFolder(env, token, 'backups'), null);
}

// Archive or restore a project's folder.
export async function setProjectArchived(env, token, projectId, archived) {
  const id = await remembered(env, 'p:' + projectId);
  if (!id) return false;
  await moveItem(token, id, await topFolder(env, token, archived ? 'archive' : 'projects'));
  return true;
}

// One step of putting files saved before this layout into it. Each call does a small, fixed amount of Drive work
// (well under the 50-subrequest cap) and returns how much is left; the Storage screen repeats it until nothing is.
//   1. "General" becomes "Company".  2. Each project folder moves under Projects (or Archive) as "<CODE> - <Name>".
//   3. Each file still sitting directly in its project or company folder moves into its section folder.
export async function tidyStep(env, token, maxMoves = 6) {
  let moves = 0;
  const done = [];
  const root = await rootId(env);
  const company = await remembered(env, 'p:0');
  if (company && !(await remembered(env, 'tidy:company'))) {
    await moveItem(token, company, root, TOP.company);
    await remember(env, 'tidy:company', null, company);
    moves++; done.push('Renamed General to Company');
  }
  const projects = (await env.DB.prepare(`SELECT f.project_id, f.drive_folder_id, p.code, p.name, p.status FROM drive_folders f JOIN projects p ON p.id = f.project_id
    WHERE f.path_key = 'p:' || f.project_id AND NOT EXISTS (SELECT 1 FROM drive_folders t WHERE t.path_key = 'tidy:p:' || f.project_id) LIMIT ?`).bind(maxMoves).all()).results;
  for (const p of projects) {
    if (moves >= maxMoves) break;
    const parent = await topFolder(env, token, p.status === 'archived' ? 'archive' : 'projects');
    await moveItem(token, p.drive_folder_id, parent, projectFolderName(p));
    await remember(env, 'tidy:p:' + p.project_id, p.project_id, p.drive_folder_id);
    moves++; done.push(`Moved ${projectFolderName(p)}`);
  }
  // files whose folder is a project or company base folder (not yet in a section)
  const docs = (await env.DB.prepare(`SELECT d.id, d.project_id, d.module, d.category, d.drive_file_id, d.title FROM documents d
    WHERE d.drive_file_id IS NOT NULL AND d.deleted_at IS NULL
      AND d.drive_folder_id IN (SELECT f2.drive_folder_id FROM drive_folders f2 WHERE f2.path_key = 'p:0' OR f2.path_key = 'p:' || f2.project_id)
    ORDER BY d.id LIMIT ?`).bind(Math.max(0, maxMoves - moves)).all()).results;
  for (const d of docs) {
    if (moves >= maxMoves) break;
    const folder = await uploadFolder(env, token, d.project_id, d);
    await moveItem(token, d.drive_file_id, folder);
    await env.DB.prepare('UPDATE documents SET drive_folder_id = ? WHERE id = ?').bind(folder, d.id).run();
    moves++; done.push(`Filed ${cleanName(d.title)}`);
  }
  // backup files saved straight into Backups before the month folders existed
  let moreBackups = false;
  if (moves < maxMoves) {
    const limit = maxMoves - moves;
    const bk = await topFolder(env, token, 'backups');
    const q = encodeURIComponent(`'${bk}' in parents and mimeType != 'application/vnd.google-apps.folder' and trashed = false`);
    const res = await gdrive.driveFetch(`https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(id,name)&pageSize=${limit}`, { headers: { Authorization: `Bearer ${token}` } });
    if (!res.ok) throw new Error('Drive could not list the backups (' + res.status + ').');
    const files = (await res.json()).files || [];
    for (const f of files) {
      const day = (String(f.name).match(/\d{4}-\d{2}-\d{2}/) || [])[0];
      if (!day) continue;
      await moveItem(token, f.id, await backupFolder(env, token, day));
      moves++; done.push(`Filed backup ${cleanName(f.name)}`);
    }
    moreBackups = files.length >= limit;
  }
  const left = await env.DB.prepare(`SELECT
      (SELECT count(*) FROM drive_folders f WHERE f.path_key = 'p:' || f.project_id AND f.project_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM drive_folders t WHERE t.path_key = 'tidy:p:' || f.project_id)) +
      (SELECT count(*) FROM documents d WHERE d.drive_file_id IS NOT NULL AND d.deleted_at IS NULL AND d.drive_folder_id IN (SELECT f2.drive_folder_id FROM drive_folders f2 WHERE f2.path_key = 'p:0' OR f2.path_key = 'p:' || f2.project_id)) +
      (CASE WHEN EXISTS (SELECT 1 FROM drive_folders WHERE path_key = 'p:0') AND NOT EXISTS (SELECT 1 FROM drive_folders WHERE path_key = 'tidy:company') THEN 1 ELSE 0 END) AS n`).first();
  return { moved: moves, done, remaining: (left ? left.n : 0) + (moreBackups ? 1 : 0) };
}
