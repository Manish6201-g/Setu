import { api } from '../api.js?v=7';
import { esc, roleLabel } from '../state.js';
import { icon } from '../icons.js';
import { toast, debounce } from '../components.js';

let targetJumpUserId = null;
export function setRbacFocusUser(userId) {
  targetJumpUserId = userId || null;
}

export async function renderRbacMatrix(el, user, ctx) {
  if (user?.role !== 'super_admin') {
    el.innerHTML = `
      <div class="card"><div class="card-body empty-state">
        <strong>Super Admin Access Required</strong>
        <p style="font-size:13px;color:var(--cb-muted)">Only Executive / Super Admin accounts can view and edit the Roles &amp; Permissions matrix.</p>
      </div></div>
    `;
    return;
  }

  const data = await api('/api/v1/rbac');
  const { roles, modules, allPermissionKeys } = data;
  const rolePermissions = structuredClone(data.rolePermissions || {});
  const userOverrides = structuredClone(data.userOverrides || {});
  const users = Array.isArray(data.users) ? data.users : [];
  const nonSuperUsers = users.filter((u) => u.role_code !== 'super_admin');

  let mode = targetJumpUserId && nonSuperUsers.some((u) => u.id === targetJumpUserId) ? 'user' : 'role';
  let selectedRole = 'event_admin';
  let selectedUserId = targetJumpUserId || nonSuperUsers[0]?.id || '';
  targetJumpUserId = null;
  let search = '';
  let dirty = false;

  const getEffectiveForUser = (u) => {
    if (!u) return new Set();
    if (u.role_code === 'super_admin') return new Set(allPermissionKeys);
    const s = new Set(rolePermissions[u.role_code] || []);
    const ov = userOverrides[u.id];
    if (ov) {
      (ov.grant || []).forEach((k) => s.add(k));
      (ov.deny || []).forEach((k) => s.delete(k));
    }
    return s;
  };

  const getActiveSet = () => {
    if (mode === 'role') return new Set(rolePermissions[selectedRole] || []);
    const u = nonSuperUsers.find((x) => x.id === selectedUserId);
    return getEffectiveForUser(u);
  };

  const isLockedTarget = () => mode === 'role' && selectedRole === 'super_admin';

  const setActivePermissions = (nextSet) => {
    if (isLockedTarget()) return;
    const clean = Array.from(nextSet).filter((k) => k !== 'rbac.manage');
    if (mode === 'role') {
      rolePermissions[selectedRole] = clean;
    } else {
      const u = nonSuperUsers.find((x) => x.id === selectedUserId);
      if (!u) return;
      const base = new Set(rolePermissions[u.role_code] || []);
      const grant = clean.filter((k) => !base.has(k));
      const deny = Array.from(base).filter((k) => !nextSet.has(k));
      if (!grant.length && !deny.length) delete userOverrides[u.id];
      else userOverrides[u.id] = { grant, deny };
    }
    dirty = true;
    draw();
  };

  const draw = () => {
    const activeSet = getActiveSet();
    const locked = isLockedTarget();
    const activeRoleMeta = roles.find((r) => r.code === selectedRole);
    const activeUserMeta = nonSuperUsers.find((u) => u.id === selectedUserId);
    const targetName = mode === 'role' ? (activeRoleMeta?.label || selectedRole) : (activeUserMeta?.full_name || 'User');
    const q = search.trim().toLowerCase();

    const filteredModules = modules
      .map((mod) => {
        if (!q) return mod;
        const modMatch = mod.title.toLowerCase().includes(q) || mod.desc.toLowerCase().includes(q);
        const perms = modMatch
          ? mod.permissions
          : mod.permissions.filter(
              (p) => p.label.toLowerCase().includes(q) || p.desc.toLowerCase().includes(q) || p.key.toLowerCase().includes(q)
            );
        return perms.length ? { ...mod, permissions: perms } : null;
      })
      .filter(Boolean);

    const userBaseSet = mode === 'user' && activeUserMeta ? new Set(rolePermissions[activeUserMeta.role_code] || []) : null;

    el.innerHTML = `
      <div class="rbac-shell">
        <header class="rbac-topbar">
          <div class="rbac-title-group">
            <span class="rbac-shield">${icon('shield', 20)}</span>
            <div>
              <h2>Role-Based Access Control (RBAC)</h2>
              <p>Configure system capabilities, module privileges, and per-user permission overrides across SHASTRA 2027.</p>
            </div>
          </div>
          <div class="rbac-top-actions">
            <div class="rbac-mode-switch" role="tablist" aria-label="Permission scope">
              <button type="button" role="tab" aria-selected="${mode === 'role'}" class="${mode === 'role' ? 'is-active' : ''}" data-mode="role">By Role</button>
              <button type="button" role="tab" aria-selected="${mode === 'user'}" class="${mode === 'user' ? 'is-active' : ''}" data-mode="user">By User</button>
            </div>
            <button type="button" class="btn btn-secondary btn-sm" id="rbac-reset-btn" title="Reset to recommended defaults" ${locked ? 'disabled' : ''}>
              ${icon('refresh', 14)}
            </button>
            <button type="button" class="btn btn-primary btn-sm rbac-save-btn" id="rbac-save-btn" ${locked ? 'disabled' : ''}>
              ${icon('check', 14)} ${dirty ? 'Save Changes *' : 'Save'}
            </button>
          </div>
        </header>

        <div class="rbac-grid">
          <aside class="rbac-rail">
            <div class="rbac-card">
              <div class="rbac-rail-label">${mode === 'role' ? 'Target Ecosystem Role' : 'Target User Account'}</div>
              <div class="rbac-role-list">
                ${
                  mode === 'role'
                    ? roles
                        .map((r) => {
                          const count = (rolePermissions[r.code] || []).length;
                          const on = r.code === selectedRole;
                          return `
                            <button type="button" class="rbac-role-btn ${on ? 'is-active' : ''}" data-pick-role="${esc(r.code)}">
                              <span class="rbac-role-name">${icon(r.code === 'super_admin' ? 'lock' : 'users', 14)} ${esc(r.label)}</span>
                              <span class="rbac-grant-pill">${count} grants</span>
                            </button>
                          `;
                        })
                        .join('')
                    : nonSuperUsers.length
                    ? nonSuperUsers
                        .map((u) => {
                          const count = getEffectiveForUser(u).size;
                          const ov = userOverrides[u.id];
                          const hasOv = Boolean(ov && ((ov.grant || []).length || (ov.deny || []).length));
                          const on = u.id === selectedUserId;
                          return `
                            <button type="button" class="rbac-role-btn ${on ? 'is-active' : ''}" data-pick-user="${esc(u.id)}">
                              <span class="rbac-user-meta">
                                <strong>${esc(u.full_name)}</strong>
                                <small>${esc(roleLabel(u.role_code))}${hasOv ? ' • Custom' : ''}</small>
                              </span>
                              <span class="rbac-grant-pill">${count}</span>
                            </button>
                          `;
                        })
                        .join('')
                    : `<p style="font-size:12.5px;color:var(--cb-faint);padding:8px 4px">No non-Super Admin users yet. Create an account in <strong>Users &amp; Roles</strong> to set custom per-user permissions.</p>`
                }
              </div>
            </div>

            <div class="rbac-card">
              <div class="rbac-rail-label">Quick Actions</div>
              <div class="rbac-quick-btns">
                <button type="button" class="rbac-btn-grant" id="rbac-grant-all" ${locked || (mode === 'user' && !activeUserMeta) ? 'disabled' : ''}>Grant All Access</button>
                <button type="button" class="rbac-btn-revoke" id="rbac-revoke-all" ${locked || (mode === 'user' && !activeUserMeta) ? 'disabled' : ''}>Revoke All</button>
              </div>
              <p class="rbac-rail-note">
                ${
                  locked
                    ? 'Super Admin is locked to full access so you can never lock yourself out of RBAC.'
                    : mode === 'role'
                    ? `Editing capabilities assigned to <strong>${esc(targetName)}</strong>. Users holding this role immediately inherit these permissions.`
                    : `Customizing overrides for <strong>${esc(targetName)}</strong> on top of their <strong>${esc(roleLabel(activeUserMeta?.role_code || ''))}</strong> role.`
                }
              </p>
            </div>

            <div class="rbac-card rbac-gov">
              <div class="rbac-gov-head">${icon('shield', 14)} Security Governance</div>
              <p>Permissions are validated server-side across protected endpoints. Default is deny, and only Super Admin can modify this matrix.</p>
            </div>
          </aside>

          <section class="rbac-main">
            <div class="rbac-search-bar">
              <div class="rbac-search-wrap">
                ${icon('search', 15)}
                <input id="rbac-search" type="search" class="rbac-search-input" placeholder="Search permissions or modules…" value="${esc(search)}" />
              </div>
              <span class="rbac-active-count">${activeSet.size} Active for <strong>${esc(targetName)}</strong></span>
            </div>

            <div class="rbac-modules">
              ${
                filteredModules.length
                  ? filteredModules
                      .map((mod) => {
                        const editablePerms = mod.permissions.filter((p) => p.key !== 'rbac.manage');
                        const grantedCount = mod.permissions.filter((p) => activeSet.has(p.key)).length;
                        const allGranted = editablePerms.length > 0 && editablePerms.every((p) => activeSet.has(p.key));
                        return `
                          <article class="rbac-module">
                            <header class="rbac-mod-head">
                              <div>
                                <h3>${esc(mod.title)}</h3>
                                <p>${esc(mod.desc)}</p>
                              </div>
                              <button
                                type="button"
                                class="rbac-mod-toggle ${allGranted ? 'is-granted' : ''}"
                                data-toggle-mod="${esc(mod.id)}"
                                ${locked || (mode === 'user' && !activeUserMeta) ? 'disabled' : ''}
                              >
                                ${allGranted ? `${icon('check', 13)} Module Granted` : `Grant Module (${grantedCount}/${mod.permissions.length})`}
                              </button>
                            </header>
                            <div class="rbac-perm-grid">
                              ${mod.permissions
                                .map((p) => {
                                  const checked = activeSet.has(p.key);
                                  const permLocked = locked || p.key === 'rbac.manage' || (mode === 'user' && !activeUserMeta);
                                  let ovTag = '';
                                  if (mode === 'user' && userBaseSet && !permLocked) {
                                    const inBase = userBaseSet.has(p.key);
                                    if (checked && !inBase) ovTag = '<span class="rbac-ov is-grant">+ Granted</span>';
                                    else if (!checked && inBase) ovTag = '<span class="rbac-ov is-deny">− Denied</span>';
                                  }
                                  return `
                                    <label class="rbac-perm ${checked ? 'is-checked' : ''} ${permLocked ? 'is-locked' : ''}">
                                      <input
                                        type="checkbox"
                                        data-perm="${esc(p.key)}"
                                        ${checked ? 'checked' : ''}
                                        ${permLocked ? 'disabled' : ''}
                                      />
                                      <span class="rbac-perm-body">
                                        <span class="rbac-perm-top">
                                          <strong>${esc(p.label)}</strong>
                                          ${ovTag}
                                          ${p.key === 'rbac.manage' ? '<span class="rbac-ov is-lock">Super Admin Only</span>' : ''}
                                        </span>
                                        <small>${esc(p.desc)}</small>
                                        <code>${esc(p.key)}</code>
                                      </span>
                                    </label>
                                  `;
                                })
                                .join('')}
                            </div>
                          </article>
                        `;
                      })
                      .join('')
                  : `<div class="rbac-card" style="padding:36px;text-align:center;color:var(--cb-faint)">No permissions match “${esc(search)}”.</div>`
              }
            </div>
          </section>
        </div>
      </div>
    `;

    // Wire events
    el.querySelectorAll('[data-mode]').forEach((btn) =>
      btn.addEventListener('click', () => {
        mode = btn.dataset.mode;
        dirty = false;
        draw();
      })
    );
    el.querySelectorAll('[data-pick-role]').forEach((btn) =>
      btn.addEventListener('click', () => {
        selectedRole = btn.dataset.pickRole;
        dirty = false;
        draw();
      })
    );
    el.querySelectorAll('[data-pick-user]').forEach((btn) =>
      btn.addEventListener('click', () => {
        selectedUserId = btn.dataset.pickUser;
        dirty = false;
        draw();
      })
    );

    const searchInput = el.querySelector('#rbac-search');
    const onSearch = debounce((val) => {
      search = val;
      draw();
      const restored = el.querySelector('#rbac-search');
      if (restored) {
        restored.focus();
        restored.setSelectionRange(val.length, val.length);
      }
    }, 180);
    searchInput?.addEventListener('input', (e) => onSearch(e.target.value));

    el.querySelector('#rbac-grant-all')?.addEventListener('click', () => {
      setActivePermissions(new Set(allPermissionKeys.filter((k) => k !== 'rbac.manage')));
    });
    el.querySelector('#rbac-revoke-all')?.addEventListener('click', () => {
      setActivePermissions(new Set());
    });

    el.querySelectorAll('[data-toggle-mod]').forEach((btn) =>
      btn.addEventListener('click', () => {
        const mod = modules.find((m) => m.id === btn.dataset.toggleMod);
        if (!mod) return;
        const next = getActiveSet();
        const editable = mod.permissions.filter((p) => p.key !== 'rbac.manage');
        const allOn = editable.every((p) => next.has(p.key));
        for (const p of editable) {
          if (allOn) next.delete(p.key);
          else next.add(p.key);
        }
        setActivePermissions(next);
      })
    );

    el.querySelectorAll('[data-perm]').forEach((chk) =>
      chk.addEventListener('change', () => {
        const next = getActiveSet();
        if (chk.checked) next.add(chk.dataset.perm);
        else next.delete(chk.dataset.perm);
        setActivePermissions(next);
      })
    );

    const saveBtn = el.querySelector('#rbac-save-btn');
    const resetBtn = el.querySelector('#rbac-reset-btn');
    saveBtn?.addEventListener('click', async () => {
      if (saveBtn.disabled) return;
      saveBtn.disabled = true;
      if (resetBtn) resetBtn.disabled = true;
      try {
        if (mode === 'role') {
          await api(`/api/v1/rbac/roles/${encodeURIComponent(selectedRole)}`, {
            method: 'PUT',
            body: { permissions: rolePermissions[selectedRole] || [] },
          });
          toast(`Saved permissions for ${activeRoleMeta?.label || selectedRole}`, 'success');
        } else {
          if (!activeUserMeta) return;
          const ov = userOverrides[activeUserMeta.id] || { grant: [], deny: [] };
          await api(`/api/v1/rbac/users/${encodeURIComponent(activeUserMeta.id)}`, {
            method: 'PUT',
            body: ov,
          });
          toast(`Saved custom permissions for ${activeUserMeta.full_name}`, 'success');
        }
        dirty = false;
        draw();
      } catch (err) {
        toast(err.message, 'error');
        saveBtn.disabled = false;
        if (resetBtn) resetBtn.disabled = false;
      }
    });

    resetBtn?.addEventListener('click', async () => {
      if (resetBtn.disabled) return;
      resetBtn.disabled = true;
      if (saveBtn) saveBtn.disabled = true;
      try {
        const res = await api('/api/v1/rbac/reset', {
          method: 'POST',
          body: mode === 'role' ? { role: selectedRole } : {},
        });
        Object.assign(rolePermissions, res.config.rolePermissions);
        for (const k of Object.keys(userOverrides)) delete userOverrides[k];
        Object.assign(userOverrides, res.config.userOverrides);
        dirty = false;
        toast(mode === 'role' ? `Reset ${activeRoleMeta?.label || selectedRole} to defaults` : 'Reset all RBAC permissions to defaults', 'success');
        draw();
      } catch (err) {
        toast(err.message, 'error');
        resetBtn.disabled = false;
        if (saveBtn) saveBtn.disabled = false;
      }
    });
  };

  draw();
}
