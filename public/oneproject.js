// oneproject.js — one project at a time (Dhaval, Dec 2026: "never mix two project details"). Loaded last.
// After sign-in the person chooses a project. Inside it, the menu holds only that project's screens (its dashboard,
// tasks and approvals sit at the top); company screens (people, library, admin, the Companies panel) stay on the
// project list page. ui.js narrows every read to the chosen project, and the server keeps it to that project.

(function () {
  const PROJECT_TOP = ['dashboard', 'tasks', 'approve', 'insights'];   // used to be company-wide; now per project
  const COMPANY_ONLY = COMPANY_SCREENS;   // ui.js
  const isModule = (g) => !!g && /^\d\./.test(g);

  const _items53 = sidebarItems;
  sidebarItems = function (role) {
    if (!scopeProject) {
      // the project list page: company screens only, nothing that adds up several projects
      return _items53(role).filter(([g]) => !isModule(g))
        .map(([g, items]) => [g, items.filter((i) => !PROJECT_TOP.includes(i.route))])
        .filter(([g, items]) => !g || items.length);
    }
    // which of the per-project top screens this role has (they are listed in the company menu by the older files)
    const keep = scopeProject; let org;
    scopeProject = 0; try { org = _items53(role); } finally { scopeProject = keep; }
    const have = new Map(); org.forEach(([, items]) => items.forEach((i) => have.set(i.route, i)));
    const groups = _items53(role);   // after the company call, so the "project not started" lock is worked out for this project
    const top = [{ label: 'Project home', route: 'home', icon: 'home' },
      ...PROJECT_TOP.map((r) => have.get(r)).filter(Boolean).map((i) => (i.route === 'dashboard' ? { ...i, label: 'Dashboard' } : i)),
      { label: 'Choose another project', route: 'welcome', icon: 'welcome' }];
    const mods = groups.filter(([g]) => isModule(g))
      .map(([g, items]) => [g, items.filter((i) => !COMPANY_ONLY.has(i.route) && !PROJECT_TOP.includes(i.route))])
      .filter(([, items]) => items.length);
    return [[null, top], ...mods];
  };

  // Inside a project, every project list (form drop-downs, filters) holds only that project. The project list page and
  // the switcher use getAllProjects().
  const _getProjects53 = getProjects;
  window.getAllProjects = (force) => _getProjects53(force);
  getProjects = async function (force) {
    const all = await _getProjects53(force);
    return scopeProject > 0 && !onCompanyScreen() && all.some((p) => p.id === scopeProject) ? all.filter((p) => p.id === scopeProject) : all;
  };

  // Screens that add up several projects are opened only inside a project.
  const _navigate53 = navigate;
  navigate = function (route) {
    if (!scopeProject && PROJECT_TOP.includes(route)) { toast('Choose a project first.', 3000); route = 'home'; }
    return _navigate53(route);
  };
})();
