import { api, clearApiCache, prefetchGet, setApiCacheOwner, connectRealtime, disconnectRealtime } from './api.js?v=6';
import { esc, initials, defaultPortalForRole, roleLabel, ADMIN_ROLES } from './state.js';
import { icon } from './icons.js';
import { toast, skeletonDashboard } from './components.js?v=3';
import { renderPublicLanding, renderLoginPage } from './views/public.js?v=44';
import { ADMIN_NAV, renderAdminSection } from './views/admin.js?v=20';
import { renderCoordinatorPortal } from './views/coordinator.js?v=8';
import { renderJudgePortal } from './views/judge.js?v=7';
import { renderParticipantPortal } from './views/participant.js?v=7';

const appEl = document.getElementById('app');

const PALETTES = [
  { id: 'studio', label: 'Studio', sw: ['#ffffff', '#f3f4f7', '#4c4d61', '#16161a'] },
  { id: 'gold', label: 'SHASTRA', sw: ['#f0c473', '#171412', '#b91c1c', '#38bdf8'] },
  { id: 'mono', label: 'Mono', sw: ['#121212', '#ffffff', '#e2e2de', '#a6a6a1'] },
  { id: 'pastel', label: 'Pastel', sw: ['#a9d2f1', '#a7e1ca', '#f1e08f', '#f6b4a3'] },
  { id: 'ocean', label: 'Ocean', sw: ['#173f5f', '#9fcbef', '#9fdce0', '#8fc6d6'] },
  { id: 'sage', label: 'Sage', sw: ['#234a3a', '#bfe0c4', '#ece2a8', '#e9c9a7'] },
];

const state = {
  user: null,
  route: 'landing', // landing | login | portal
  portal: 'admin',
  section: 'overview',
  theme: localStorage.getItem('sc_theme') || 'light',
  palette: localStorage.getItem('sc_palette') || 'studio',
  liveCount: null,
  refreshFn: null,
};

let appearancePersistTimer = null;
let lastPersistedAppearance = null;

function persistAppearanceGlobal() {
  if (!state.user || !ADMIN_ROLES.has(state.user.role)) return;
  const sig = `${state.theme}:${state.palette}`;
  if (sig === lastPersistedAppearance) return;
  clearTimeout(appearancePersistTimer);
  appearancePersistTimer = setTimeout(() => {
    const nextSig = `${state.theme}:${state.palette}`;
    if (nextSig === lastPersistedAppearance) return;
    lastPersistedAppearance = nextSig;
    api('/api/v1/event/appearance', {
      method: 'PUT',
      body: { theme: state.theme, palette: state.palette },
      skipInvalidate: true,
    })
      .then((res) => {
        try {
          const raw = localStorage.getItem('sc_public_cache_v1');
          if (raw && res?.appearance) {
            const parsed = JSON.parse(raw);
            parsed.appearance = res.appearance;
            localStorage.setItem('sc_public_cache_v1', JSON.stringify(parsed));
          }
        } catch {}
      })
      .catch(() => {
        // Allow retry if network blipped
        if (lastPersistedAppearance === nextSig) lastPersistedAppearance = null;
      });
  }, 600);
}

function applyTheme() {
  document.documentElement.dataset.theme = state.theme;
  document.documentElement.dataset.palette = state.palette;
  localStorage.setItem('sc_theme', state.theme);
  localStorage.setItem('sc_palette', state.palette);
}
applyTheme();

function ensureMesh() {
  if (!document.querySelector('.cb-mesh')) {
    const mesh = document.createElement('div');
    mesh.className = 'cb-mesh';
    mesh.setAttribute('aria-hidden', 'true');
    mesh.innerHTML = '<i></i><i></i><i></i>';
    document.body.prepend(mesh);
  }
}
ensureMesh();

function getNavForPortal(portal, role) {
  if (portal === 'admin') {
    if (role === 'checkin_coordinator') {
      return [
        { section: 'Operations', items: [{ id: 'checkin', label: 'Check-in & QR Desk', icon: 'checkin' }, { id: 'participants', label: 'Participants', icon: 'users' }, { id: 'teams', label: 'Teams', icon: 'teams' }, { id: 'labs', label: 'Labs & Allocation', icon: 'lab' }] },
      ];
    }
    return ADMIN_NAV;
  }
  if (portal === 'coordinator') {
    return [
      { section: 'My Duty', items: [{ id: 'overview', label: 'Dashboard', icon: 'dashboard' }, { id: 'scanner', label: 'QR & IN/OUT', icon: 'qr' }, { id: 'participants', label: 'Lab Roster', icon: 'users' }, { id: 'history', label: 'History', icon: 'movement' }, { id: 'notifications', label: 'Alerts', icon: 'bell' }] },
    ];
  }
  if (portal === 'judge') {
    return [
      { section: 'Evaluation', items: [{ id: 'overview', label: 'Dashboard', icon: 'dashboard' }, { id: 'teams', label: 'Assigned Teams', icon: 'teams' }, { id: 'rubric', label: 'Rubric', icon: 'eval' }, { id: 'notifications', label: 'Alerts', icon: 'bell' }] },
    ];
  }
  return [
    { section: 'My Venue', items: [{ id: 'overview', label: 'My Venue', icon: 'lab' }] },
  ];
}

function getPageTitle(portal, section) {
  const groups = getNavForPortal(portal, state.user?.role);
  for (const g of groups) {
    const found = g.items.find((i) => i.id === section);
    if (found) return found.label;
  }
  return 'SHASTRA COMMAND';
}

function isParticipantRole(role) {
  return role === 'participant' || role === 'team_leader';
}

function startRealtime() {
  // Per Hosting & Deployment Plan: participants NEVER connect to Realtime.
  if (!state.user || isParticipantRole(state.user.role)) {
    disconnectRealtime();
    return;
  }
  connectRealtime(
    (evName, payload) => {
      if (evName === 'announcement.published') toast(`Announcement: ${payload.title}`, 'info');
      if (typeof state.refreshFn === 'function') state.refreshFn(evName, payload);
    },
    (status) => {
      const odo = appEl.querySelector('#live-odo-val');
      if (!odo || isParticipantRole(state.user?.role) || state.portal === 'participant') return;
      if (status === 'reconnecting') odo.textContent = 'Reconnecting…';
      else if (odo.textContent === 'Reconnecting…') odo.textContent = state.liveCount != null ? `${state.liveCount} live` : 'Live sync';
    }
  );
}

async function renderApp() {
  applyTheme();
  ensureMesh();

  if (state.route === 'landing') {
    document.title = 'SHASTRA COMMAND | SHASTRA 2027 — CodeZen';
    disconnectRealtime();
    await renderPublicLanding(appEl, {
      onOpenLogin: () => { state.route = 'login'; renderApp(); },
      onLoggedIn: handleLoggedIn,
    });
    return;
  }
  if (state.route === 'login') {
    document.title = 'Sign In | SHASTRA COMMAND';
    await renderLoginPage(appEl, {
      onBack: () => { state.route = 'landing'; renderApp(); },
      onLoggedIn: handleLoggedIn,
    });
    return;
  }

  const user = state.user;
  if (!user) {
    state.route = 'login';
    renderApp();
    return;
  }

  const navGroups = getNavForPortal(state.portal, user.role);
  const allItems = navGroups.flatMap((g) => g.items);
  if (!allItems.some((i) => i.id === state.section)) {
    state.section = allItems[0]?.id || 'overview';
  }

  // Primary top pill bar shows first 5 sections; the rest live neatly inside "More ▾"
  const primaryTabs = allItems.slice(0, Math.min(allItems.length, 5));
  const overflowIds = new Set(allItems.slice(5).map((i) => i.id));
  const activeInMore = overflowIds.has(state.section);

  const title = getPageTitle(state.portal, state.section);
  document.title = `${title} | SHASTRA COMMAND`;

  const portalLabel = {
    admin: 'Command Centre',
    coordinator: 'Coordinator Portal',
    judge: 'Judge Portal',
    participant: 'Participant Portal',
  }[state.portal];

  const switcher = ADMIN_ROLES.has(user.role)
    ? `
      <select id="portal-switcher" class="select" aria-label="Switch portal preview" style="width:auto;min-height:34px;padding:2px 10px;font-size:12.5px;border-radius:999px">
        <option value="admin" ${state.portal === 'admin' ? 'selected' : ''}>Admin Centre</option>
        <option value="coordinator" ${state.portal === 'coordinator' ? 'selected' : ''}>Coordinator</option>
        <option value="judge" ${state.portal === 'judge' ? 'selected' : ''}>Judge</option>
        <option value="participant" ${state.portal === 'participant' ? 'selected' : ''}>Participant</option>
      </select>
    `
    : '';

  const quickDockItems = allItems.slice(0, 3);

  appEl.innerHTML = `
    <div class="cb-shell">
      <!-- Corbel Floating Vertical Pill Dock (Left on desktop, Bottom bar on mobile) -->
      <div class="cb-dock-wrap">
        <nav class="cb-dock" aria-label="Quick navigation and appearance">
          ${quickDockItems.map((it) => `
            <button type="button" class="cb-dock-btn" data-nav="${esc(it.id)}" ${state.section === it.id ? 'aria-current="page"' : ''} aria-label="${esc(it.label)}">
              ${icon(it.icon, 18)}
              <span class="cb-dock-tip">${esc(it.label)}</span>
            </button>
          `).join('')}
          ${overflowIds.size > 0 ? `
            <button type="button" class="cb-dock-btn" id="dock-more-btn" aria-label="All pages" aria-expanded="false">
              ${icon('more', 18)}
              <span class="cb-dock-tip">All Modules</span>
            </button>
          ` : ''}
          <span class="cb-dock-sep" aria-hidden="true"></span>
          <button type="button" class="cb-dock-btn" id="dock-palette-btn" aria-label="Appearance & palette" aria-expanded="false">
            ${icon('palette', 18)}
            <span class="cb-dock-tip">Palette</span>
          </button>
          <button type="button" class="cb-dock-btn" id="dock-theme-btn" aria-label="Toggle light or dark theme">
            ${icon(state.theme === 'dark' ? 'sun' : 'moon', 18)}
            <span class="cb-dock-tip">${state.theme === 'dark' ? 'Light mode' : 'Dark mode'}</span>
          </button>
          <button type="button" class="cb-dock-btn" id="dock-logout-btn" aria-label="Sign out">
            ${icon('logout', 17)}
            <span class="cb-dock-tip">Sign Out</span>
          </button>

          <!-- Palette & Theme Popover -->
          <div class="cb-popover" id="appearance-pop" hidden>
            <div class="cb-pop-title"><span>Appearance</span><button type="button" class="btn btn-ghost btn-sm" id="pop-close-btn" aria-label="Close appearance menu">${icon('x', 15)}</button></div>
            <div class="row" style="gap:6px">
              <button type="button" class="btn btn-sm ${state.theme === 'dark' ? 'btn-primary' : 'btn-secondary'} grow" data-set-theme="dark">${icon('moon', 14)} Dark</button>
              <button type="button" class="btn btn-sm ${state.theme === 'light' ? 'btn-primary' : 'btn-secondary'} grow" data-set-theme="light">${icon('sun', 14)} Light</button>
            </div>
            <div class="cb-pal-grid">
              ${PALETTES.map((p) => `
                <button type="button" class="cb-pal-btn ${state.palette === p.id ? 'active' : ''}" data-set-pal="${p.id}">
                  <span class="cb-pal-swatch">${p.sw.map((c) => `<i style="background:${c}"></i>`).join('')}</span>
                  <span>${esc(p.label)}</span>
                </button>
              `).join('')}
            </div>
          </div>
        </nav>
      </div>

      <!-- Corbel Top Header with Floating Glass Pill Tabs -->
      <header class="cb-header">
        <button type="button" class="cb-brand" id="brand-home-btn" aria-label="SHASTRA 2027 home">
          <img src="/assets/shastra-logo.webp?v=1" width="680" height="383" decoding="async" alt="SHASTRA logo" class="brand-logo-img" />
          <span class="cb-brand-text">
            <strong>SHASTRA 2027</strong>
            <span>${esc(portalLabel)}</span>
          </span>
        </button>

        <div class="cb-pillnav-wrap">
          <nav class="cb-pillnav" aria-label="Primary navigation">
            ${primaryTabs.map((it) => `
              <button type="button" class="cb-pill-btn" data-nav="${esc(it.id)}" ${state.section === it.id ? 'aria-current="page"' : ''}>
                ${esc(it.label)}
              </button>
            `).join('')}
            ${overflowIds.size > 0 ? `
              <button type="button" class="cb-pill-btn" id="more-menu-btn" ${activeInMore ? 'aria-current="page"' : ''} aria-expanded="false" aria-haspopup="menu">
                More ${icon('chevronDown', 14)}
              </button>
            ` : ''}
          </nav>

          ${overflowIds.size > 0 ? `
            <div class="cb-more-menu" id="more-menu" role="menu" hidden>
              ${navGroups.map((g) => {
                const rest = g.items.filter((i) => overflowIds.has(i.id));
                if (!rest.length) return '';
                return `
                  <div class="cb-more-group">${esc(g.section)}</div>
                  ${rest.map((it) => `
                    <button type="button" class="cb-more-item" role="menuitem" data-nav="${esc(it.id)}" ${state.section === it.id ? 'aria-current="page"' : ''}>
                      ${icon(it.icon, 16)}<span>${esc(it.label)}</span>
                    </button>
                  `).join('')}
                `;
              }).join('')}
            </div>
          ` : ''}
        </div>

        <div class="cb-header-right">
          ${switcher}
          <button type="button" class="btn btn-ghost btn-sm" id="topbar-refresh-btn" aria-label="Refresh latest data" title="Refresh latest data">${icon('refresh', 16)}</button>
          <span class="avatar" title="${esc(`${user.fullName} — ${roleLabel(user.role)}`)}">${esc(initials(user.fullName))}</span>
        </div>
      </header>

      <!-- Main Workspace -->
      <main id="main-content" class="cb-main">
        <div class="cb-pagehead">
          <h1 class="cb-pagetitle">${esc(title)}</h1>
          ${state.portal === 'participant' || isParticipantRole(user.role)
            ? `<div class="cb-live-odo" style="background:var(--cb-well);color:var(--cb-muted)" title="Realtime disabled for participants — use Refresh"><span>Manual refresh</span></div>`
            : `<div class="cb-live-odo" title="Selective live SSE connection active (staff only)"><span class="cb-ping" aria-hidden="true"></span><span id="live-odo-val">${state.liveCount != null ? `${state.liveCount} live` : 'Live sync'}</span></div>`
          }
        </div>
        <div id="section-content" class="stack"></div>
      </main>
    </div>
  `;

  // Wire navigation
  const moreMenu = appEl.querySelector('#more-menu');
  const moreBtn = appEl.querySelector('#more-menu-btn');
  const dockMoreBtn = appEl.querySelector('#dock-more-btn');
  const appearPop = appEl.querySelector('#appearance-pop');
  const palBtn = appEl.querySelector('#dock-palette-btn');

  const closeMenus = () => {
    if (moreMenu) moreMenu.hidden = true;
    moreBtn?.setAttribute('aria-expanded', 'false');
    dockMoreBtn?.setAttribute('aria-expanded', 'false');
    if (appearPop) appearPop.hidden = true;
    palBtn?.setAttribute('aria-expanded', 'false');
  };

  appEl.querySelectorAll('[data-nav]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.section = btn.dataset.nav;
      closeMenus();
      renderApp();
    });
  });

  appEl.querySelector('#brand-home-btn')?.addEventListener('click', () => {
    state.section = allItems[0]?.id || 'overview';
    renderApp();
  });

  moreBtn?.addEventListener('click', (e) => {
    e.stopPropagation();
    const open = moreMenu.hidden;
    closeMenus();
    moreMenu.hidden = !open;
    moreBtn.setAttribute('aria-expanded', String(open));
  });

  dockMoreBtn?.addEventListener('click', (e) => {
    e.stopPropagation();
    // On mobile/narrow, show a quick modal listing every module in this portal!
    if (moreMenu && window.innerWidth >= 1024) {
      const open = moreMenu.hidden;
      closeMenus();
      moreMenu.hidden = !open;
      dockMoreBtn.setAttribute('aria-expanded', String(open));
    } else {
      import('./components.js').then(({ openModal, closeModal }) => {
        openModal({
          title: 'All Modules',
          bodyHtml: navGroups.map((g) => `
            <div class="cb-more-group">${esc(g.section)}</div>
            <div class="stack-sm" style="gap:4px">
              ${g.items.map((it) => `
                <button type="button" class="cb-more-item" data-modal-nav="${esc(it.id)}" ${state.section === it.id ? 'aria-current="page"' : ''}>
                  ${icon(it.icon, 16)}<span>${esc(it.label)}</span>
                </button>
              `).join('')}
            </div>
          `).join(''),
          onMount(d) {
            d.querySelectorAll('[data-modal-nav]').forEach((b) => b.addEventListener('click', () => {
              state.section = b.dataset.modalNav;
              closeModal();
              renderApp();
            }));
          },
        });
      });
    }
  });

  palBtn?.addEventListener('click', (e) => {
    e.stopPropagation();
    const open = appearPop.hidden;
    closeMenus();
    appearPop.hidden = !open;
    palBtn.setAttribute('aria-expanded', String(open));
  });
  appEl.querySelector('#pop-close-btn')?.addEventListener('click', closeMenus);

  appEl.querySelectorAll('[data-set-theme]').forEach((b) => b.addEventListener('click', () => {
    const next = b.dataset.setTheme;
    if (next === state.theme) return;
    state.theme = next;
    applyTheme();
    persistAppearanceGlobal();
    renderApp();
  }));
  appEl.querySelectorAll('[data-set-pal]').forEach((b) => b.addEventListener('click', () => {
    const next = b.dataset.setPal;
    if (next === state.palette) return;
    state.palette = next;
    applyTheme();
    persistAppearanceGlobal();
    renderApp();
  }));
  appEl.querySelector('#dock-theme-btn')?.addEventListener('click', () => {
    state.theme = state.theme === 'dark' ? 'light' : 'dark';
    applyTheme();
    persistAppearanceGlobal();
    renderApp();
  });

  document.onclick = (e) => {
    if (!e.target.closest('.cb-pillnav-wrap') && !e.target.closest('#appearance-pop') && !e.target.closest('#dock-palette-btn') && !e.target.closest('#dock-more-btn')) {
      closeMenus();
    }
  };

  appEl.querySelector('#portal-switcher')?.addEventListener('change', (e) => {
    state.portal = e.target.value;
    state.section = 'overview';
    renderApp();
  });

  appEl.querySelector('#dock-logout-btn').addEventListener('click', async () => {
    cancelPrefetch();
    try { await api('/api/v1/auth/logout', { method: 'POST' }); } catch {}
    clearApiCache();
    setApiCacheOwner(null);
    localStorage.removeItem('sc_has_session');
    disconnectRealtime();
    state.user = null;
    state.refreshFn = null;
    state.route = 'landing';
    toast('Signed out safely', 'info');
    renderApp();
  });

  const contentEl = appEl.querySelector('#section-content');
  const setLiveBadge = (label) => {
    const odo = appEl.querySelector('#live-odo-val');
    if (odo) odo.textContent = label;
  };

  const renderSection = async ({ forceFresh = false } = {}) => {
    if (forceFresh) clearApiCache();
    const skTimer = setTimeout(() => {
      contentEl.innerHTML = skeletonDashboard();
    }, 90);
    try {
      const ctx = {
        refresh: () => renderSection({ forceFresh: false }),
        navigate: (sec) => { state.section = sec; renderApp(); },
        setLiveBadge,
      };
      if (state.portal === 'admin') {
        await renderAdminSection(contentEl, state.section, user, ctx);
      } else if (state.portal === 'coordinator') {
        await renderCoordinatorPortal(contentEl, state.section, user, ctx);
      } else if (state.portal === 'judge') {
        await renderJudgePortal(contentEl, state.section, user, ctx);
      } else {
        await renderParticipantPortal(contentEl, state.section, user, ctx);
      }
      clearTimeout(skTimer);
    } catch (err) {
      clearTimeout(skTimer);
      contentEl.innerHTML = `<div class="alert alert-red">${icon('alert', 18)}<div><strong>Unable to load view:</strong> ${esc(err.message)}</div></div>`;
    }
  };

  state.refreshFn = renderSection;
  const refreshBtn = appEl.querySelector('#topbar-refresh-btn');
  refreshBtn.addEventListener('click', async () => {
    if (refreshBtn.disabled) return;
    refreshBtn.disabled = true;
    refreshBtn.style.opacity = '0.6';
    try {
      await renderSection({ forceFresh: true });
      toast('Latest data loaded', 'info');
    } finally {
      refreshBtn.disabled = false;
      refreshBtn.style.opacity = '';
    }
  });
  await renderSection();
}

let prefetchRunToken = 0;

function cancelPrefetch() {
  prefetchRunToken += 1;
}

function getPrefetchQueueForUser(user) {
  if (!user) return [];
  const role = user.role;
  const perms = new Set(Array.isArray(user.permissions) ? user.permissions : []);
  const has = (p) => role === 'super_admin' || perms.has(p);

  if (ADMIN_ROLES.has(role)) {
    const queue = [
      '/api/v1/overview',
      '/api/v1/teams',
      '/api/v1/labs',
      '/api/v1/participants',
      '/api/v1/lab-allocations/history',
      '/api/v1/coordinator-assignments',
      '/api/v1/coordinators',
      '/api/v1/movements',
      '/api/v1/judges',
      '/api/v1/evaluations',
      '/api/v1/rubrics',
      '/api/v1/volunteers',
      '/api/v1/schedule',
      '/api/v1/announcements',
      '/api/v1/events',
    ];
    if (has('users.view')) queue.push('/api/v1/users');
    if (has('audit.view')) queue.push('/api/v1/audit-logs');
    if (role === 'super_admin') queue.push('/api/v1/rbac');
    return queue;
  }
  if (role === 'checkin_coordinator') {
    return ['/api/v1/teams', '/api/v1/labs', '/api/v1/participants', '/api/v1/lab-allocations/history'];
  }
  if (role === 'lab_coordinator') {
    return ['/api/v1/my/coordinator'];
  }
  if (role === 'judge') {
    return ['/api/v1/my/judge', '/api/v1/rubrics'];
  }
  return ['/api/v1/my/venue'];
}

function scheduleRolePrefetch(user) {
  cancelPrefetch();
  const token = prefetchRunToken;
  const queue = getPrefetchQueueForUser(user);
  if (!queue.length) return;

  const startWarm = async () => {
    for (const path of queue) {
      if (token !== prefetchRunToken || !state.user || state.route !== 'portal') return;
      if (document.visibilityState === 'hidden') return;
      await prefetchGet(path);
      if (token !== prefetchRunToken) return;
      await new Promise((r) => setTimeout(r, 220));
    }
  };

  if (typeof window.requestIdleCallback === 'function') {
    window.requestIdleCallback(() => {
      if (token === prefetchRunToken) startWarm();
    }, { timeout: 1500 });
  } else {
    setTimeout(() => {
      if (token === prefetchRunToken) startWarm();
    }, 650);
  }
}

function handleLoggedIn(user) {
  localStorage.setItem('sc_has_session', '1');
  setApiCacheOwner(user?.id);
  state.user = user;
  state.portal = defaultPortalForRole(user.role);
  state.section = state.user.role === 'checkin_coordinator' ? 'checkin' : 'overview';
  state.route = 'portal';
  startRealtime();
  renderApp();
  scheduleRolePrefetch(user);
}

(async function boot() {
  if ('serviceWorker' in navigator && location.protocol === 'https:') {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  }
  // Only hit /api/v1/auth/me when a previous login set the non-secret hint flag
  // (avoids blocking initial landing render and prevents guest 401 console errors).
  if (localStorage.getItem('sc_has_session') === '1') {
    try {
      const res = await api('/api/v1/auth/me');
      if (res?.user) {
        handleLoggedIn(res.user);
        return;
      }
    } catch {
      clearApiCache();
      setApiCacheOwner(null);
      localStorage.removeItem('sc_has_session');
    }
  }
  renderApp();
})();
