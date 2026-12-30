import { api, exportUrl } from '../api.js?v=4';
import { esc, fmtIst, roleLabel } from '../state.js';
import { icon } from '../icons.js';
import { badge, statusBadge, openModal, closeModal, toast } from '../components.js';
import { setRbacFocusUser } from './admin-rbac.js?v=1';

export async function renderAdminOpsSection(el, section, user, ctx) {
  if (section === 'volunteers') return renderVolunteers(el, ctx);
  if (section === 'schedule') return renderSchedule(el, ctx);
  if (section === 'incidents') return renderIncidents(el, ctx);
  if (section === 'announcements') return renderAnnouncements(el, ctx);
  if (section === 'reports') return renderReports(el);
  if (section === 'users') return renderUsers(el, user, ctx);
  if (section === 'audit') return renderAudit(el);
  if (section === 'settings') return renderSettings(el, ctx);
  el.innerHTML = `<div class="card"><div class="card-body">Unknown section: ${esc(section)}</div></div>`;
}

async function renderVolunteers(el, ctx) {
  const { volunteers } = await api('/api/v1/volunteers');
  el.innerHTML = `
    <div class="card">
      <div class="card-header">
        <div><h2 class="card-title">Volunteers & Shifts (${volunteers.length})</h2><p class="card-subtitle">Emergency contacts visible only to authorised Admins</p></div>
        <button type="button" class="btn btn-primary btn-sm" id="add-vol-btn">${icon('plus', 14)} Add Volunteer</button>
      </div>
      <div tabindex="0" role="region" aria-label="Volunteers" class="table-wrapper">
        <table class="data-table stack-mobile">
          <thead><tr><th>ID</th><th>Name</th><th>Group</th><th>Responsibility</th><th>Shift</th><th>Emergency</th><th>Attendance</th></tr></thead>
          <tbody>
            ${volunteers.map((v) => `
              <tr>
                <th scope="row">${esc(v.volunteer_code)}</th>
                <td data-label="Name"><strong>${esc(v.full_name)}</strong><div style="font-size:11.5px;color:var(--text-muted)">Sup: ${esc(v.supervisor)}</div></td>
                <td data-label="Group">${badge(v.team_group || 'Operations', 'slate')}</td>
                <td data-label="Role">${esc(v.responsibility)}</td>
                <td data-label="Shift">${esc(v.shift_label)}</td>
                <td data-label="Emergency" class="mono">${esc(v.emergency_contact || '—')}</td>
                <td data-label="Attendance">
                  <select class="select" style="width:auto;min-height:30px;font-size:12px" data-vol-att="${esc(v.id)}">
                    ${['scheduled', 'present', 'absent', 'completed'].map((s) => `<option ${v.attendance_status === s ? 'selected' : ''}>${s}</option>`).join('')}
                  </select>
                </td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    </div>
  `;
  el.querySelectorAll('[data-vol-att]').forEach((s) => s.addEventListener('change', async () => {
    try {
      await api(`/api/v1/volunteers/${s.dataset.volAtt}`, { method: 'PATCH', body: { attendanceStatus: s.value } });
      toast('Attendance updated', 'success');
    } catch (err) { toast(err.message, 'error'); }
  }));
  el.querySelector('#add-vol-btn').addEventListener('click', () => {
    openModal({
      title: 'Add Volunteer',
      bodyHtml: `
        <form id="vf" class="form-grid">
          <div class="field"><label for="vf-name">Full Name *</label><input id="vf-name" class="input" required /></div>
          <div class="field"><label for="vf-group">Team / Group</label><input id="vf-group" class="input" value="Operations" /></div>
          <div class="field"><label for="vf-resp">Responsibility *</label><input id="vf-resp" class="input" required /></div>
          <div class="field"><label for="vf-shift">Shift *</label><input id="vf-shift" class="input" value="Day Shift (08:00–16:00)" required /></div>
          <div class="field"><label for="vf-sup">Supervisor *</label><input id="vf-sup" class="input" required /></div>
          <div class="field"><label for="vf-ec">Emergency Contact</label><input id="vf-ec" class="input" /></div>
        </form>
      `,
      footerHtml: `<button type="button" class="btn btn-secondary" data-close-modal>Cancel</button><button type="submit" form="vf" class="btn btn-primary">Save</button>`,
      onMount(d) {
        d.querySelector('#vf').addEventListener('submit', async (e) => {
          e.preventDefault();
          try {
            await api('/api/v1/volunteers', {
              method: 'POST',
              body: {
                fullName: d.querySelector('#vf-name').value.trim(),
                teamGroup: d.querySelector('#vf-group').value.trim() || 'Operations',
                responsibility: d.querySelector('#vf-resp').value.trim(),
                shiftLabel: d.querySelector('#vf-shift').value.trim(),
                supervisor: d.querySelector('#vf-sup').value.trim(),
                emergencyContact: d.querySelector('#vf-ec').value.trim(),
              },
            });
            closeModal();
            toast('Volunteer added', 'success');
            ctx.refresh();
          } catch (err) { toast(err.message, 'error'); }
        });
      },
    });
  });
}

async function renderSchedule(el, ctx) {
  const { schedule } = await api('/api/v1/schedule');
  el.innerHTML = `
    <div class="card">
      <div class="card-header">
        <div><h2 class="card-title">Event Schedule & Timeline</h2><p class="card-subtitle">Displayed in IST (Asia/Kolkata)</p></div>
        <button type="button" class="btn btn-primary btn-sm" id="add-sched-btn">${icon('plus', 14)} Add Slot</button>
      </div>
      <div class="card-body timeline">
        ${schedule.map((s) => `
          <div class="timeline-item">
            <div class="timeline-time">${esc(s.day_label)}<br /><span style="color:var(--text-muted);font-weight:500">${esc(fmtIst(s.starts_at, false))}</span></div>
            <div>
              <div class="row" style="gap:8px"><strong>${esc(s.title)}</strong>${badge(s.category, 'blue')}</div>
              <p style="font-size:12.5px;color:var(--text-secondary);margin-top:3px">${esc(s.description || '')}</p>
              <span style="font-size:11.5px;color:var(--text-muted)">${esc(s.venue)}</span>
            </div>
          </div>
        `).join('')}
      </div>
    </div>
  `;
  el.querySelector('#add-sched-btn').addEventListener('click', () => {
    openModal({
      title: 'Add Schedule Slot',
      bodyHtml: `
        <form id="sf" class="form-grid">
          <div class="field" style="grid-column:1/-1"><label for="sf-title">Title *</label><input id="sf-title" class="input" required /></div>
          <div class="field"><label for="sf-cat">Category</label><input id="sf-cat" class="input" value="Operations" required /></div>
          <div class="field"><label for="sf-venue">Venue *</label><input id="sf-venue" class="input" required /></div>
          <div class="field"><label for="sf-day">Day Label</label><input id="sf-day" class="input" value="Day 1" required /></div>
          <div class="field"><label for="sf-start">Start (ISO UTC) *</label><input id="sf-start" class="input" value="2027-02-20T12:00:00.000Z" required /></div>
          <div class="field"><label for="sf-end">End (ISO UTC) *</label><input id="sf-end" class="input" value="2027-02-20T13:00:00.000Z" required /></div>
          <div class="field" style="grid-column:1/-1"><label for="sf-desc">Description</label><textarea id="sf-desc" class="textarea"></textarea></div>
        </form>
      `,
      footerHtml: `<button type="button" class="btn btn-secondary" data-close-modal>Cancel</button><button type="submit" form="sf" class="btn btn-primary">Add Slot</button>`,
      onMount(d) {
        d.querySelector('#sf').addEventListener('submit', async (e) => {
          e.preventDefault();
          try {
            await api('/api/v1/schedule', {
              method: 'POST',
              body: {
                title: d.querySelector('#sf-title').value.trim(),
                category: d.querySelector('#sf-cat').value.trim(),
                venue: d.querySelector('#sf-venue').value.trim(),
                dayLabel: d.querySelector('#sf-day').value.trim(),
                startsAt: d.querySelector('#sf-start').value.trim(),
                endsAt: d.querySelector('#sf-end').value.trim(),
                description: d.querySelector('#sf-desc').value.trim(),
              },
            });
            closeModal();
            toast('Schedule updated', 'success');
            ctx.refresh();
          } catch (err) { toast(err.message, 'error'); }
        });
      },
    });
  });
}

async function renderIncidents(el, ctx) {
  const { incidents } = await api('/api/v1/incidents');
  el.innerHTML = `
    <div class="card">
      <div class="card-header">
        <div><h2 class="card-title">Incidents & Escalations</h2><p class="card-subtitle">Live event-day support tracking</p></div>
        <button type="button" class="btn btn-primary btn-sm" id="add-inc-btn">${icon('plus', 14)} Report Incident</button>
      </div>
      <div tabindex="0" role="region" aria-label="Incidents" class="table-wrapper">
        <table class="data-table stack-mobile">
          <thead><tr><th>Incident</th><th>Category</th><th>Severity</th><th>Location</th><th>Owner</th><th>Status</th><th>Update</th></tr></thead>
          <tbody>
            ${incidents.map((i) => `
              <tr>
                <th scope="row" style="white-space:normal;max-width:260px">${esc(i.title)}<div style="font-weight:400;font-size:11.5px;color:var(--text-muted)">${esc(i.description)}</div></th>
                <td data-label="Category">${badge(i.category, 'slate')}</td>
                <td data-label="Severity">${statusBadge(i.severity)}</td>
                <td data-label="Location">${esc(i.location || '—')}</td>
                <td data-label="Owner">${esc(i.owner || '—')}</td>
                <td data-label="Status">${statusBadge(i.status)}</td>
                <td data-label="Update">
                  <select class="select" style="width:auto;min-height:30px;font-size:12px" data-inc-st="${esc(i.id)}">
                    ${['open', 'investigating', 'escalated', 'resolved', 'closed'].map((s) => `<option ${i.status === s ? 'selected' : ''}>${s}</option>`).join('')}
                  </select>
                </td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    </div>
  `;
  el.querySelectorAll('[data-inc-st]').forEach((s) => s.addEventListener('change', async () => {
    try {
      await api(`/api/v1/incidents/${s.dataset.incSt}`, { method: 'PATCH', body: { status: s.value } });
      toast(`Incident marked ${s.value}`, 'success');
      ctx.refresh();
    } catch (err) { toast(err.message, 'error'); }
  }));
  el.querySelector('#add-inc-btn').addEventListener('click', () => {
    openModal({
      title: 'Report Incident',
      bodyHtml: `
        <form id="incf" class="form-grid">
          <div class="field" style="grid-column:1/-1"><label for="ic-t">Title *</label><input id="ic-t" class="input" required /></div>
          <div class="field"><label for="ic-c">Category</label><select id="ic-c" class="select"><option>Network</option><option>Power</option><option>Medical</option><option>Security</option><option>Logistics</option><option>Other</option></select></div>
          <div class="field"><label for="ic-s">Severity</label><select id="ic-s" class="select"><option value="low">Low</option><option value="medium" selected>Medium</option><option value="high">High</option><option value="critical">Critical</option></select></div>
          <div class="field" style="grid-column:1/-1"><label for="ic-l">Location</label><input id="ic-l" class="input" placeholder="e.g., LAB-04" /></div>
          <div class="field" style="grid-column:1/-1"><label for="ic-d">Description *</label><textarea id="ic-d" class="textarea" required></textarea></div>
        </form>
      `,
      footerHtml: `<button type="button" class="btn btn-secondary" data-close-modal>Cancel</button><button type="submit" form="incf" class="btn btn-danger">Report</button>`,
      onMount(d) {
        d.querySelector('#incf').addEventListener('submit', async (e) => {
          e.preventDefault();
          try {
            await api('/api/v1/incidents', { method: 'POST', body: { title: d.querySelector('#ic-t').value.trim(), category: d.querySelector('#ic-c').value, severity: d.querySelector('#ic-s').value, location: d.querySelector('#ic-l').value.trim(), description: d.querySelector('#ic-d').value.trim() } });
            closeModal();
            toast('Incident reported', 'warning');
            ctx.refresh();
          } catch (err) { toast(err.message, 'error'); }
        });
      },
    });
  });
}

async function renderAnnouncements(el, ctx) {
  const { announcements } = await api('/api/v1/announcements');
  el.innerHTML = `
    <div class="grid-sidebar-split">
      <div class="card">
        <div class="card-header"><h2 class="card-title">Published Announcements</h2></div>
        <div class="card-body stack-sm">
          ${announcements.map((a) => `
            <div style="border:1px solid var(--border);border-radius:var(--radius-md);padding:14px">
              <div class="row-between" style="margin-bottom:5px">
                <strong>${esc(a.title)}</strong>
                <div class="row" style="gap:6px">${badge(a.audience, 'blue')} ${statusBadge(a.priority)}</div>
              </div>
              <p style="font-size:13px;color:var(--text-secondary)">${esc(a.message)}</p>
              <div style="font-size:11.5px;color:var(--text-muted);margin-top:6px">By ${esc(a.created_by)} • ${esc(fmtIst(a.created_at))}</div>
            </div>
          `).join('')}
        </div>
      </div>
      <div class="card">
        <div class="card-header"><h2 class="card-title">Broadcast Targeted Update</h2></div>
        <div class="card-body">
          <form id="ann-f" class="stack-sm">
            <div class="field"><label for="an-t">Title *</label><input id="an-t" class="input" required /></div>
            <div class="field"><label for="an-a">Audience *</label><select id="an-a" class="select"><option value="all">All Users</option><option value="participants">Participants</option><option value="coordinators">Coordinators</option><option value="judges">Judges</option></select></div>
            <div class="field"><label for="an-p">Priority</label><select id="an-p" class="select"><option value="normal">Normal</option><option value="important">Important</option><option value="urgent">Urgent</option></select></div>
            <div class="field"><label for="an-m">Message *</label><textarea id="an-m" class="textarea" required></textarea></div>
            <button type="submit" class="btn btn-primary">${icon('bell', 15)} Publish Live</button>
          </form>
        </div>
      </div>
    </div>
  `;
  el.querySelector('#ann-f').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await api('/api/v1/announcements', {
        method: 'POST',
        body: { title: el.querySelector('#an-t').value.trim(), audience: el.querySelector('#an-a').value, priority: el.querySelector('#an-p').value, message: el.querySelector('#an-m').value.trim() },
      });
      toast('Announcement broadcasted', 'success');
      ctx.refresh();
    } catch (err) { toast(err.message, 'error'); }
  });
}

async function renderReports(el) {
  el.innerHTML = `
    <div class="grid-2">
      ${[
        { type: 'participants', title: 'Participants & Check-in Report', desc: 'Complete roster with registration IDs, team names, labs, verification, and IST check-in timestamps.' },
        { type: 'movements', title: 'Lab-Only Movement Audit CSV', desc: 'Append-only OUT/IN log with reasons, remarks, actor, UTC + IST timestamps, and correction flags.' },
        { type: 'winners', title: 'Official Winners & Track Results CSV', desc: 'Overall 1st, 2nd & 3rd place winners plus the #1 winner in every one of the 6 official tracks.' },
        { type: 'evaluations', title: 'Judge Evaluations & Marks CSV', desc: 'Individual judge evaluations, rubric version, feedback, and submission status.' },
        { type: 'labs', title: 'Lab Capacity & Presence CSV', desc: 'Live seat capacity, allocated seats, team counts, and current IN/OUT participant counts.' },
      ].map((r) => `
        <div class="card"><div class="card-body stack-sm">
          <h3 style="font-size:15.5px">${esc(r.title)}</h3>
          <p style="font-size:13px;color:var(--text-secondary)">${esc(r.desc)}</p>
          <div><a href="${exportUrl(r.type)}" class="btn btn-primary btn-sm">${icon('download', 14)} Download CSV</a></div>
        </div></div>
      `).join('')}
    </div>
  `;
}

async function renderUsers(el, currentUser, ctx) {
  const { users } = await api('/api/v1/users');
  const isSuper = currentUser?.role === 'super_admin';
  const roleOptions = (selected) => [
    ...(isSuper ? [['super_admin', 'Super Admin']] : []),
    ['event_admin', 'Event Admin'],
    ['president', 'President'],
    ['checkin_coordinator', 'Check-in Coordinator'],
    ['lab_coordinator', 'Lab Coordinator'],
    ['judge', 'Judge'],
    ['volunteer', 'Volunteer'],
    ['security_staff', 'Security Staff'],
  ].map(([v, l]) => `<option value="${v}" ${selected === v ? 'selected' : ''}>${l}</option>`).join('');

  el.innerHTML = `
    <div class="card">
      <div class="card-header">
        <div><h2 class="card-title">Users & Role-Based Access (${users.length})</h2><p class="card-subtitle">Individual accounts • Backend-enforced RBAC + per-user overrides</p></div>
        <div class="row" style="gap:8px;flex-wrap:wrap">
          ${isSuper ? `<button type="button" class="btn btn-secondary btn-sm" id="open-rbac-btn">${icon('shield', 14)} Permissions Matrix</button>` : ''}
          <button type="button" class="btn btn-primary btn-sm" id="add-user-btn">${icon('plus', 14)} Create Account</button>
        </div>
      </div>
      <div tabindex="0" role="region" aria-label="Users" class="table-wrapper">
        <table class="data-table stack-mobile">
          <thead><tr><th>Name</th><th>Email</th><th>Role</th><th>Status</th><th>Last Login (IST)</th><th>Actions</th></tr></thead>
          <tbody>
            ${users.map((u) => `
              <tr>
                <th scope="row">${esc(u.full_name)}</th>
                <td data-label="Email">${esc(u.email)}</td>
                <td data-label="Role">${badge(roleLabel(u.role_code), u.role_code === 'super_admin' ? 'amber' : 'blue')}</td>
                <td data-label="Status">${u.is_active ? badge('Active', 'green') : badge('Disabled', 'red')}</td>
                <td data-label="Last Login">${esc(fmtIst(u.last_login_at))}</td>
                <td data-label="Actions">
                  <div class="row" style="gap:6px">
                    ${isSuper || u.role_code !== 'super_admin' ? `<button type="button" class="btn btn-ghost btn-sm" data-manage-user="${esc(u.id)}">Manage</button>` : ''}
                    ${isSuper && u.role_code !== 'super_admin' ? `<button type="button" class="btn btn-secondary btn-sm" data-user-perms="${esc(u.id)}">Permissions</button>` : ''}
                  </div>
                </td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    </div>
  `;

  el.querySelector('#open-rbac-btn')?.addEventListener('click', () => ctx.navigate?.('rbac'));
  el.querySelectorAll('[data-user-perms]').forEach((btn) =>
    btn.addEventListener('click', () => {
      setRbacFocusUser(btn.dataset.userPerms);
      ctx.navigate?.('rbac');
    })
  );

  el.querySelectorAll('[data-manage-user]').forEach((btn) =>
    btn.addEventListener('click', () => {
      const target = users.find((x) => x.id === btn.dataset.manageUser);
      if (!target) return;
      openModal({
        title: `Manage ${target.full_name}`,
        bodyHtml: `
          <form id="mu-form" class="form-grid">
            <div class="field"><label for="mu-role">Role</label>
              <select id="mu-role" class="select">${roleOptions(target.role_code)}</select>
            </div>
            <div class="field"><label for="mu-active">Account Status</label>
              <select id="mu-active" class="select">
                <option value="1" ${target.is_active ? 'selected' : ''}>Active</option>
                <option value="0" ${!target.is_active ? 'selected' : ''}>Disabled</option>
              </select>
            </div>
          </form>
        `,
        footerHtml: `<button type="button" class="btn btn-secondary" data-close-modal>Cancel</button><button type="submit" form="mu-form" class="btn btn-primary">Save Changes</button>`,
        onMount(d) {
          d.querySelector('#mu-form').addEventListener('submit', async (e) => {
            e.preventDefault();
            try {
              await api(`/api/v1/users/${encodeURIComponent(target.id)}`, {
                method: 'PATCH',
                body: {
                  roleCode: d.querySelector('#mu-role').value,
                  isActive: d.querySelector('#mu-active').value === '1',
                },
              });
              closeModal();
              toast(`Updated ${target.full_name}`, 'success');
              ctx.refresh();
            } catch (err) {
              toast(err.message, 'error');
            }
          });
        },
      });
    })
  );

  el.querySelector('#add-user-btn').addEventListener('click', () => {
    openModal({
      title: 'Create Operator / Judge Account',
      bodyHtml: `
        <form id="uf" class="form-grid">
          <div class="field"><label for="uf-n">Full Name *</label><input id="uf-n" class="input" required /></div>
          <div class="field"><label for="uf-e">Email *</label><input id="uf-e" type="email" class="input" required /></div>
          <div class="field"><label for="uf-p">Password (min 8) *</label><input id="uf-p" type="password" minlength="8" class="input" required /></div>
          <div class="field"><label for="uf-r">Role *</label>
            <select id="uf-r" class="select">${roleOptions('lab_coordinator')}</select>
          </div>
        </form>
      `,
      footerHtml: `<button type="button" class="btn btn-secondary" data-close-modal>Cancel</button><button type="submit" form="uf" class="btn btn-primary">Create Account</button>`,
      onMount(d) {
        d.querySelector('#uf').addEventListener('submit', async (e) => {
          e.preventDefault();
          try {
            await api('/api/v1/users', { method: 'POST', body: { fullName: d.querySelector('#uf-n').value.trim(), email: d.querySelector('#uf-e').value.trim(), password: d.querySelector('#uf-p').value, roleCode: d.querySelector('#uf-r').value } });
            closeModal();
            toast('Account created', 'success');
            ctx.refresh();
          } catch (err) { toast(err.message, 'error'); }
        });
      },
    });
  });
}

async function renderAudit(el) {
  const { logs } = await api('/api/v1/audit-logs');
  el.innerHTML = `
    <div class="card">
      <div class="card-header"><div><h2 class="card-title">System Audit Log (Append-Only)</h2><p class="card-subtitle">Every allocation, CSV import, movement, login, assignment, and score change retains actor & UTC/IST timestamp</p></div></div>
      <div tabindex="0" role="region" aria-label="Audit logs" class="table-wrapper">
        <table class="data-table stack-mobile">
          <thead><tr><th>Time (IST)</th><th>Action</th><th>Actor</th><th>Entity</th><th>Details / Reason</th></tr></thead>
          <tbody>
            ${logs.map((l) => `
              <tr>
                <th scope="row">${esc(fmtIst(l.recorded_at))}</th>
                <td data-label="Action" class="mono">${esc(l.action)}</td>
                <td data-label="Actor">${esc(l.actor_name)} <span style="color:var(--text-muted)">(${esc(l.actor_role)})</span></td>
                <td data-label="Entity">${esc(l.entity_type)}</td>
                <td data-label="Details" style="max-width:340px;font-size:12px;color:var(--text-secondary)">${esc(l.reason || l.after_json || '—')}</td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    </div>
  `;
}

async function renderSettings(el, ctx) {
  const { events } = await api('/api/v1/events');
  const activeId = localStorage.getItem('sc_event_id') || events[0]?.id;
  el.innerHTML = `
    <div class="card">
      <div class="card-header">
        <div><h2 class="card-title">Multi-Edition Event Management (event_id boundary)</h2><p class="card-subtitle">Reuse SHASTRA COMMAND for future CodeZen editions with isolated data</p></div>
        <button type="button" class="btn btn-primary btn-sm" id="add-ev-btn">${icon('plus', 14)} New Edition</button>
      </div>
      <div tabindex="0" role="region" aria-label="Events" class="table-wrapper">
        <table class="data-table stack-mobile">
          <thead><tr><th>Code</th><th>Event Name</th><th>Theme</th><th>Venue</th><th>Status</th><th>Active Context</th></tr></thead>
          <tbody>
            ${events.map((e) => `
              <tr>
                <th scope="row">${esc(e.code)}</th>
                <td data-label="Name"><strong>${esc(e.name)}</strong></td>
                <td data-label="Theme">${esc(e.theme || '—')}</td>
                <td data-label="Venue">${esc(e.venue)}</td>
                <td data-label="Status">${statusBadge(e.status)}</td>
                <td data-label="Context">${e.id === activeId ? badge('Viewing', 'green') : `<button type="button" class="btn btn-secondary btn-sm" data-use-ev="${esc(e.id)}">Switch</button>`}</td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    </div>
  `;
  el.querySelectorAll('[data-use-ev]').forEach((b) => b.addEventListener('click', () => {
    localStorage.setItem('sc_event_id', b.dataset.useEv);
    toast('Switched event edition', 'info');
    ctx.refresh();
  }));
  el.querySelector('#add-ev-btn').addEventListener('click', () => {
    openModal({
      title: 'Create New Event Edition',
      bodyHtml: `
        <form id="evf" class="form-grid">
          <div class="field"><label for="ev-c">Code *</label><input id="ev-c" class="input" placeholder="SHASTRA-2028" required /></div>
          <div class="field"><label for="ev-n">Name *</label><input id="ev-n" class="input" placeholder="SHASTRA 2028" required /></div>
          <div class="field" style="grid-column:1/-1"><label for="ev-t">Theme</label><input id="ev-t" class="input" placeholder="Next Edition Theme" /></div>
          <div class="field"><label for="ev-s">Starts At (ISO)</label><input id="ev-s" class="input" value="2028-02-20T03:30:00.000Z" required /></div>
          <div class="field"><label for="ev-e">Ends At (ISO)</label><input id="ev-e" class="input" value="2028-02-21T09:30:00.000Z" required /></div>
        </form>
      `,
      footerHtml: `<button type="button" class="btn btn-secondary" data-close-modal>Cancel</button><button type="submit" form="evf" class="btn btn-primary">Create Edition</button>`,
      onMount(d) {
        d.querySelector('#evf').addEventListener('submit', async (e) => {
          e.preventDefault();
          try {
            await api('/api/v1/events', {
              method: 'POST',
              body: {
                code: d.querySelector('#ev-c').value.trim(),
                name: d.querySelector('#ev-n').value.trim(),
                theme: d.querySelector('#ev-t').value.trim(),
                startsAt: d.querySelector('#ev-s').value.trim(),
                endsAt: d.querySelector('#ev-e').value.trim(),
              },
            });
            closeModal();
            toast('New edition created', 'success');
            ctx.refresh();
          } catch (err) { toast(err.message, 'error'); }
        });
      },
    });
  });
}
