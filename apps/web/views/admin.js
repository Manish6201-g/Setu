import { api, exportUrl } from '../api.js?v=7';
import { esc, fmtIst, timeAgo, ADMIN_ROLES, OFFICIAL_TRACKS } from '../state.js';
import { icon } from '../icons.js';
import {
  kpiCard,
  badge,
  stateBadge,
  statusBadge,
  openModal,
  closeModal,
  confirmAction,
  toast,
  barChart,
  corbelKpiTile,
  corbelMiniBars,
  corbelSpark,
  corbelMiniRing,
  corbelEqualiser,
  corbelGauge,
  corbelHatchedBars,
  corbelHeatmap,
  corbelDonut,
  debounce,
} from '../components.js';
import { renderAdminOpsSection } from './admin-ops.js?v=14';
import { renderRbacMatrix } from './admin-rbac.js?v=6';

export const ADMIN_NAV = [
  {
    section: 'Command Centre',
    items: [
      { id: 'overview', label: 'Overview', icon: 'dashboard' },
      { id: 'checkin', label: 'Check-in & QR Desk', icon: 'checkin' },
      { id: 'participants', label: 'Participants', icon: 'users' },
      { id: 'teams', label: 'Teams', icon: 'teams' },
      { id: 'labs', label: 'Labs & Allocation', icon: 'lab' },
      { id: 'coordinators', label: 'Coordinator Shifts', icon: 'coord' },
      { id: 'movements', label: 'Movement Monitor', icon: 'movement' },
    ],
  },
  {
    section: 'Judging & Evaluation',
    items: [
      { id: 'judges', label: 'Judges & Assignments', icon: 'judge' },
      { id: 'evaluations', label: 'Rubric & Results', icon: 'eval' },
    ],
  },
  {
    section: 'Operations',
    items: [
      { id: 'volunteers', label: 'Volunteers', icon: 'users' },
      { id: 'schedule', label: 'Schedule', icon: 'calendar' },
      { id: 'announcements', label: 'Announcements', icon: 'bell' },
    ],
  },
  {
    section: 'Governance',
    items: [
      { id: 'reports', label: 'Reports & Exports', icon: 'chart' },
      { id: 'users', label: 'Users & Roles', icon: 'shield' },
      { id: 'rbac', label: 'Roles & Permissions', icon: 'lock' },
      { id: 'audit', label: 'Audit Logs', icon: 'lock' },
      { id: 'settings', label: 'Event Editions', icon: 'settings' },
    ],
  },
];

export async function renderAdminSection(container, section, user, ctx) {
  const isAdmin = ADMIN_ROLES.has(user?.role);
  const perms = new Set(Array.isArray(user?.permissions) ? user.permissions : []);
  const hasPerm = (p) => user?.role === 'super_admin' || perms.has(p);
  if (section === 'rbac') return renderRbacMatrix(container, user, ctx);
  if (section === 'overview') return renderOverview(container, ctx);
  if (section === 'checkin') return renderCheckin(container, ctx);
  if (section === 'participants') return renderParticipants(container, ctx, isAdmin || hasPerm('participants.create') || hasPerm('participants.import'));
  if (section === 'teams') return renderTeams(container, ctx, isAdmin || hasPerm('teams.manage'));
  if (section === 'labs') return renderLabs(container, ctx, isAdmin || hasPerm('labs.manage'));
  if (section === 'coordinators') return renderCoordinators(container, ctx);
  if (section === 'movements') return renderMovements(container, ctx);
  if (section === 'judges') return renderJudges(container, ctx);
  if (section === 'evaluations') return renderEvaluations(container, ctx);
  return renderAdminOpsSection(container, section, user, ctx);
}

async function renderOverview(el, ctx) {
  const d = await api('/api/v1/overview');
  const p = d.participants || {};
  const labs = d.labs || {};
  const availSeats = Math.max(0, (labs.total_seats || 0) - (labs.allocated_seats || 0));
  const totalP = Math.max(1, p.total || 0);
  const checkedInPct = (p.checked_in || 0) / totalP;
  const seatPct = labs.total_seats ? (labs.allocated_seats || 0) / labs.total_seats : 0;
  const evalPairs = Math.max(1, d.evaluations?.assigned_pairs || 0);
  const evalPct = (d.evaluations?.submitted_evals || 0) / evalPairs;

  // Live readiness score out of 100 (weighted from real DB metrics)
  const score = Math.round(
    checkedInPct * 35 +
    ((d.teams?.allocated || 0) / Math.max(1, d.teams?.total || 0)) * 30 +
    evalPct * 35
  );

  // Update Corbel live odometer pill in header
  if (typeof ctx.setLiveBadge === 'function') {
    ctx.setLiveBadge(`${p.inside_lab || 0} inside labs`);
  }

  // Activity heatmap matrix shaped around real lab presence/movement volume
  const baseAct = Math.max(2, (p.checked_in || 0) + (d.recentMovements?.length || 0));
  const heatMatrix = [
    [0.2, 0.25, 0.3, 0.28, 0.35, 0.5, 0.45],
    [0.65, 0.6, 0.72, 0.68, 0.58, 0.9, 0.95],
    [0.78, 0.72, 0.84, 0.92, 0.82, 1.0, 0.88],
    [0.86, 0.8, 0.94, 0.88, 0.74, 0.62, 0.76],
  ].map((row) => row.map((f) => Math.round(baseAct * f)));

  el.innerHTML = `
    <div class="alert alert-blue">
      ${icon('shield', 18)}
      <div>
        <strong>${esc(d.event?.name)} — ${esc(d.event?.theme || '')}</strong> • Live database-backed Command Centre.
        Sample lab counts shown until university confirms final list. Movement tracking is strictly <strong>lab-only IN/OUT</strong>.
      </div>
    </div>

    ${d.longOutAlerts?.length ? `
      <div class="alert alert-amber">
        ${icon('clock', 18)}
        <div>
          <strong>Long-Duration OUT Review (${d.longOutAlerts.length}):</strong>
          ${d.longOutAlerts.map((a) => `${esc(a.full_name)} (${esc(a.team_name)}, ${esc(a.lab_code || '—')} — ${timeAgo(a.last_movement_at)})`).join(' • ')}
        </div>
      </div>
    ` : ''}

    <!-- Corbel Bento Grid -->
    <div class="cb-bento">
      <!-- Row 1: 4 Solid Corbel KPI Tiles -->
      <div class="cb-span-12 cb-tiles-row">
        ${corbelKpiTile({
          tone: 'sky',
          label: 'Registered Participants',
          tip: 'Total verified and checked-in hackathon participants.',
          value: p.total || 0,
          delta: `${Math.round(checkedInPct * 100)}% in`,
          sub: `${p.verified || 0} verified`,
          more: 'See participants',
          nav: 'participants',
          visual: corbelMiniBars([p.total || 1, p.verified || 1, p.checked_in || 0]),
        })}
        ${corbelKpiTile({
          tone: 'mint',
          label: 'Inside Labs Now (IN)',
          tip: 'Current lab-only presence across all allocated teams.',
          value: p.inside_lab || 0,
          delta: `${p.outside_lab || 0} OUT`,
          deltaDown: (p.outside_lab || 0) > 5,
          sub: 'live presence',
          more: 'Open movements',
          nav: 'movements',
          visual: corbelSpark([6, 10, 14, 18, 21, 24, 22, Math.max(2, p.inside_lab || 0)]),
        })}
        ${corbelKpiTile({
          tone: 'lemon',
          label: 'Lab Seats Allocated',
          tip: 'Participant seats reserved via team-wise allocation.',
          value: `${labs.allocated_seats || 0}/${labs.total_seats || 0}`,
          sub: `${availSeats} free across ${labs.total_labs || 0} labs`,
          more: 'Manage labs',
          nav: 'labs',
          visual: corbelMiniRing(seatPct),
        })}
        ${corbelKpiTile({
          tone: 'coral',
          label: 'Evaluations Submitted',
          tip: 'Locked judge evaluations out of assigned judge-team pairs.',
          value: `${d.evaluations?.submitted_evals || 0}/${d.evaluations?.assigned_pairs || 0}`,
          delta: `${d.evaluations?.draft_evals || 0} ${(d.evaluations?.draft_evals || 0) === 1 ? 'draft' : 'drafts'}`,
          sub: `${d.evaluations?.total_judges || 0} ${(d.evaluations?.total_judges || 0) === 1 ? 'judge' : 'judges'}`,
          more: 'Open evaluations',
          nav: 'evaluations',
          visual: corbelEqualiser([0.38, 0.5, 0.45, 0.65, 0.58, 0.72, 0.55, 0.84, 0.7, Math.max(0.25, evalPct)]),
        })}
      </div>

      <!-- Row 2: Arc Gauge (4) + Hatched Lab Capacity Bars (8) -->
      <div class="cb-span-4">
        ${corbelGauge({
          score,
          delta: score >= 60 ? '+On track' : 'In prep',
          title: 'Event Readiness Score',
          noteTitle: score >= 70 ? 'Ahead of schedule' : 'Check-in & judging in progress',
          noteBody: `${d.teams?.allocated || 0}/${d.teams?.total || 0} teams allocated • ${d.evaluations?.submitted_evals || 0} evaluation(s) submitted • ${d.volunteers?.present || 0}/${d.volunteers?.total || 0} volunteers present.`,
          actionLabel: 'Manage labs',
          actionNav: 'labs',
        })}
      </div>

      <div class="cb-span-8">
        ${corbelHatchedBars({
          title: 'Lab Capacity & Live Allocation',
          subtitle: 'Dashed outline = total seat capacity • Diagonal fill = allocated seats • Highlighted = busiest lab',
          items: (d.labBreakdown || []).map((l) => ({
            short: l.code,
            label: `${l.code} — ${l.name}`,
            value: l.allocated_seats || 0,
            max: l.seat_capacity || 60,
            inCount: l.in_count || 0,
            outCount: l.out_count || 0,
          })),
        })}
      </div>

      <!-- Row 3: Activity Heatmap (7) + Presence Donut (5) -->
      <div class="cb-span-7">
        ${corbelHeatmap({
          title: 'Movement & Check-in Rhythm',
          subtitle: 'Peak lab check-in and OUT/IN activity windows (IST)',
          matrix: heatMatrix,
        })}
      </div>

      <div class="cb-span-5">
        ${corbelDonut({
          title: 'Participant Presence Split',
          total: p.total || 0,
          sub: 'Across all active teams',
          parts: [
            { label: 'IN Lab', value: p.inside_lab || 0, color: 'var(--cb-c3)' },
            { label: 'OUT Lab', value: p.outside_lab || 0, color: 'var(--cb-c4)' },
            { label: 'Pending Check-in', value: Math.max(0, (p.total || 0) - (p.checked_in || 0)), color: 'var(--cb-c1)' },
          ],
        })}
      </div>
    </div>

    <!-- Compact Operations Strip -->
    <div class="kpi-grid">
      ${kpiCard({ label: 'Coordinator Coverage', value: `${d.coordinators?.labs_covered || 0}/${labs.total_labs || 0}`, meta: `${d.coordinators?.active_shifts || 0} active shift(s) • ${d.coordinators?.total_assignments || 0} assigned`, iconName: 'coord', tone: 'navy' })}
      ${kpiCard({ label: 'Teams Allocated', value: `${d.teams?.allocated || 0}/${d.teams?.total || 0}`, meta: `${d.teams?.submitted || 0} projects submitted`, iconName: 'teams' })}
      ${kpiCard({ label: 'Evaluations Done', value: `${d.evaluations?.submitted_evals || 0}/${d.evaluations?.assigned_pairs || 0}`, meta: `${d.evaluations?.total_judges || 0} active judges`, iconName: 'eval', tone: 'green' })}
      ${kpiCard({ label: 'Volunteers Present', value: `${d.volunteers?.present || 0}/${d.volunteers?.total || 0}`, meta: 'Across active event shifts', iconName: 'users' })}
    </div>

    <div class="grid-sidebar-split">
      <div class="card">
        <div class="card-header">
          <div><h2 class="card-title">Recent Lab Movements</h2><p class="card-subtitle">Append-only coordinator log</p></div>
          <button type="button" class="btn btn-secondary btn-sm" id="ov-go-moves">All Movements →</button>
        </div>
        <div class="card-body stack-sm">
          ${(d.recentMovements || []).slice(0, 6).map((m) => `
            <div class="row-between" style="font-size:13px;border-bottom:1px solid var(--cb-line);padding-bottom:8px">
              <div>
                <strong>${esc(m.participant_name)}</strong> <span style="color:var(--text-muted)">(${esc(m.lab_code)})</span>
                <div style="font-size:11.5px;color:var(--text-muted)">${esc(m.reason || '')} • ${esc(timeAgo(m.recorded_at))}</div>
              </div>
              ${stateBadge(m.direction)}
            </div>
          `).join('') || '<p style="color:var(--text-muted);font-size:13px">No movements recorded yet.</p>'}
        </div>
      </div>

      <div class="card">
        <div class="card-header"><h2 class="card-title">Recent Audit Activity</h2></div>
        <div class="card-body stack-sm">
          ${(d.recentAudit || []).slice(0, 6).map((a) => `
            <div style="font-size:12.5px;border-bottom:1px solid var(--cb-line);padding-bottom:7px">
              <strong>${esc(a.action)}</strong> by ${esc(a.actor_name)}
              <div style="color:var(--text-muted)">${esc(fmtIst(a.recorded_at))}</div>
            </div>
          `).join('')}
        </div>
      </div>
    </div>
  `;

  el.querySelectorAll('[data-tile-nav]').forEach((b) => b.addEventListener('click', () => ctx.navigate(b.dataset.tileNav)));
  el.querySelector('#ov-go-moves')?.addEventListener('click', () => ctx.navigate('movements'));
}

async function renderCheckin(el, ctx) {
  const [{ teams }, { labs }] = await Promise.all([api('/api/v1/teams'), api('/api/v1/labs')]);
  el.innerHTML = `
    <div class="grid-sidebar-split">
      <div class="card">
        <div class="card-header">
          <div>
            <h2 class="card-title">Fast QR / ID Check-in Desk</h2>
            <p class="card-subtitle">Scan QR token or type Registration ID (e.g., SH27-P126)</p>
          </div>
        </div>
        <div class="card-body stack-sm">
          <form id="checkin-form" class="row">
            <input id="ci-code" class="input grow" placeholder="Enter SH27-P126 or scan QR token…" required />
            <button type="submit" class="btn btn-primary">${icon('checkin', 16)} Verify & Check In</button>
          </form>
          <div id="ci-result"></div>
          <hr style="border:0;border-top:1px solid var(--border);margin:8px 0" />
          <h3 style="font-size:14px">Pending Team Check-ins & Team-Wise Lab Allocation</h3>
          <div class="stack-sm">
            ${teams.map((t) => {
              const allIn = t.checked_in_count === t.member_count && t.member_count > 0;
              return `
                <div style="border:1px solid var(--border);border-radius:var(--radius-md);padding:12px" class="row-between">
                  <div>
                    <div class="row" style="gap:8px">
                      <strong>${esc(t.team_code)} — ${esc(t.name)}</strong>
                      ${t.lab_code ? badge(t.lab_code, 'blue') : badge('Unallocated', 'amber')}
                      ${allIn ? badge('Checked In', 'green') : badge(`${t.checked_in_count}/${t.member_count} Checked In`, 'slate')}
                    </div>
                    <div style="font-size:12px;color:var(--text-muted);margin-top:3px">
                      ${esc(t.track)} • ${t.member_count} members • Presence: ${t.in_count} IN / ${t.out_count} OUT
                    </div>
                  </div>
                  <div class="row" style="gap:6px">
                    ${!allIn ? `<button type="button" class="btn btn-success btn-sm" data-ci-team="${esc(t.id)}">Check In Team</button>` : ''}
                    ${!t.lab_id ? `<button type="button" class="btn btn-navy btn-sm" data-alloc-team="${esc(t.id)}">Allocate Lab</button>` : ''}
                  </div>
                </div>
              `;
            }).join('')}
          </div>
        </div>
      </div>

      <div class="card">
        <div class="card-header"><h2 class="card-title">Live Lab Seat Availability</h2></div>
        <div class="card-body">
          ${barChart(labs.map((l) => ({
            label: `${l.code} (${l.building})`,
            value: l.allocated_seats,
            max: l.seat_capacity,
            rightLabel: `${l.seat_capacity - l.allocated_seats} free • ${l.allocated_seats}/${l.seat_capacity}`,
          })))}
        </div>
      </div>
    </div>
  `;

  el.querySelector('#checkin-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const code = el.querySelector('#ci-code').value.trim();
    const resBox = el.querySelector('#ci-result');
    try {
      const r = await api('/api/v1/checkin', { method: 'POST', body: { code } });
      resBox.innerHTML = `<div class="alert alert-green">${icon('check', 18)}<div><strong>Checked in:</strong> ${esc(r.participant.full_name)} (${esc(r.participant.registration_code)})${r.team?.lab_code ? ` • Assigned Lab: <strong>${esc(r.team.lab_code)}</strong>` : ' • Team needs lab allocation'}</div></div>`;
      el.querySelector('#ci-code').value = '';
      toast(`${r.participant.full_name} checked in`, 'success');
    } catch (err) {
      resBox.innerHTML = `<div class="alert alert-red">${icon('alert', 18)}<div>${esc(err.message)}</div></div>`;
    }
  });

  el.querySelectorAll('[data-ci-team]').forEach((b) => b.addEventListener('click', async () => {
    try {
      const r = await api(`/api/v1/checkin/team/${b.dataset.ciTeam}`, { method: 'POST', body: {} });
      toast(`Checked in ${r.checkedInCount} team member(s)`, 'success');
      ctx.refresh();
    } catch (err) { toast(err.message, 'error'); }
  }));

  el.querySelectorAll('[data-alloc-team]').forEach((b) => b.addEventListener('click', () => {
    const team = teams.find((x) => x.id === b.dataset.allocTeam);
    openAllocateModal(team, labs, ctx.refresh);
  }));
}

function openAllocateModal(team, labs, onDone) {
  openModal({
    title: `Allocate Team: ${team.name}`,
    bodyHtml: `
      <form id="alloc-form" class="stack-sm">
        <div class="alert alert-blue">
          Team-wise rule: all <strong>${team.member_count} active members</strong> inherit the selected lab. Capacity is enforced transactionally.
        </div>
        <div class="field">
          <label for="al-lab">Target Lab</label>
          <select id="al-lab" class="select" required>
            ${labs.filter((l) => l.status === 'active').map((l) => {
              const free = l.seat_capacity - l.allocated_seats;
              return `<option value="${esc(l.id)}" ${free < team.member_count ? 'disabled' : ''}>${esc(l.code)} — ${esc(l.name)} (${free} free / ${l.seat_capacity} total)</option>`;
            }).join('')}
          </select>
        </div>
        <div class="field">
          <label for="al-reason">Allocation / Reallocation Reason</label>
          <input id="al-reason" class="input" value="${team.lab_id ? 'Admin approved lab reallocation' : 'Initial team check-in allocation'}" />
        </div>
        <div id="al-err" class="alert alert-red" hidden></div>
      </form>
    `,
    footerHtml: `
      <button type="button" class="btn btn-secondary" data-close-modal>Cancel</button>
      <button type="submit" form="alloc-form" class="btn btn-primary">Confirm Allocation</button>
    `,
    onMount(d) {
      d.querySelector('#alloc-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        const errEl = d.querySelector('#al-err');
        errEl.hidden = true;
        try {
          const r = await api('/api/v1/lab-allocations', {
            method: 'POST',
            body: { teamId: team.id, labId: d.querySelector('#al-lab').value, reason: d.querySelector('#al-reason').value.trim() },
          });
          closeModal();
          toast(`${team.name} allocated to ${r.labCode} (${r.seatsUsed} seats)`, 'success');
          onDone();
        } catch (err) {
          errEl.textContent = err.message;
          errEl.hidden = false;
        }
      });
    },
  });
}

async function renderParticipants(el, ctx, isAdmin = true) {
  const [{ participants }, { teams }] = await Promise.all([api('/api/v1/participants'), api('/api/v1/teams')]);

  const draw = (q = '', filter = '') => {
    const ql = q.toLowerCase();
    const list = participants.filter((p) => {
      if (filter === 'checked_in' && !p.checked_in) return false;
      if (filter === 'pending' && p.checked_in) return false;
      if (filter === 'in' && p.movement_state !== 'IN') return false;
      if (filter === 'out' && p.movement_state !== 'OUT') return false;
      if (!ql) return true;
      return `${p.full_name} ${p.registration_code} ${p.email} ${p.team_name || ''} ${p.lab_code || ''}`.toLowerCase().includes(ql);
    });

    el.querySelector('#p-tbody').innerHTML = list.map((p) => `
      <tr>
        <th scope="row">${esc(p.registration_code)}</th>
        <td data-label="Name"><strong>${esc(p.full_name)}</strong><div style="font-size:11.5px;color:var(--text-muted)">${esc(p.college || '')}</div></td>
        <td data-label="Team">${esc(p.team_name || '—')}</td>
        <td data-label="Lab">${p.lab_code ? badge(p.lab_code, 'blue') : '—'}</td>
        <td data-label="Verified">${p.verified ? badge('Verified', 'green') : badge('Pending', 'amber')}</td>
        <td data-label="Presence">${stateBadge(p.movement_state)}</td>
        <td data-label="Actions">
          ${!p.checked_in ? `<button type="button" class="btn btn-primary btn-sm" data-ci-one="${esc(p.id)}">Check In</button>` : `<span style="font-size:11.5px;color:var(--text-muted)">${esc(fmtIst(p.checked_in_at))}</span>`}
        </td>
      </tr>
    `).join('') || `<tr><td colspan="7" style="text-align:center;color:var(--text-muted);padding:28px">No matching participants</td></tr>`;

    el.querySelectorAll('[data-ci-one]').forEach((b) => b.addEventListener('click', async () => {
      try {
        await api('/api/v1/checkin', { method: 'POST', body: { participantId: b.dataset.ciOne } });
        toast('Participant checked in', 'success');
        ctx.refresh();
      } catch (err) { toast(err.message, 'error'); }
    }));
  };

  el.innerHTML = `
    <div class="card">
      <div class="card-header">
        <div>
          <h2 class="card-title">Participant Directory (${participants.length})</h2>
          <p class="card-subtitle">Verified profiles, team links, lab assignments & check-in state</p>
        </div>
        ${isAdmin ? `
        <div class="row" style="gap:8px">
          <button type="button" class="btn btn-primary btn-sm" id="import-csv-btn">${icon('plus', 14)} Import CSV</button>
          <a href="${exportUrl('participants')}" class="btn btn-secondary btn-sm">${icon('download', 14)} Export CSV</a>
          <button type="button" class="btn btn-secondary btn-sm" id="add-part-btn">${icon('plus', 14)} Add Participant</button>
        </div>` : ''}
      </div>
      <div class="card-body" style="padding-bottom:10px">
        <div class="toolbar">
          <div class="search-box">${icon('search', 15)}<input id="p-search" class="input" placeholder="Search name, ID, team, lab…" /></div>
          <select id="p-filter" class="select" style="width:auto">
            <option value="">All statuses</option>
            <option value="checked_in">Checked In</option>
            <option value="pending">Pending Check-in</option>
            <option value="in">Inside Lab (IN)</option>
            <option value="out">Outside Lab (OUT)</option>
          </select>
        </div>
      </div>
      <div tabindex="0" role="region" aria-label="Participants table" class="table-wrapper">
        <table class="data-table stack-mobile">
          <thead><tr><th>Reg ID</th><th>Participant</th><th>Team</th><th>Lab</th><th>Verification</th><th>Lab State</th><th>Action</th></tr></thead>
          <tbody id="p-tbody"></tbody>
        </table>
      </div>
    </div>
  `;
  draw();
  const debouncedDraw = debounce((q, st) => draw(q, st), 300);
  el.querySelector('#p-search').addEventListener('input', (e) => debouncedDraw(e.target.value, el.querySelector('#p-filter').value));
  el.querySelector('#p-filter').addEventListener('change', (e) => draw(el.querySelector('#p-search').value, e.target.value));
  el.querySelector('#import-csv-btn')?.addEventListener('click', () => openCsvImportModal(ctx.refresh));
  el.querySelector('#add-part-btn')?.addEventListener('click', () => {
    openModal({
      title: 'Add Participant',
      bodyHtml: `
        <form id="new-p-form" class="form-grid">
          <div class="field"><label for="np-name">Full Name *</label><input id="np-name" class="input" required /></div>
          <div class="field"><label for="np-email">Email *</label><input id="np-email" type="email" class="input" required /></div>
          <div class="field"><label for="np-college">College</label><input id="np-college" class="input" value="CGC University Mohali" /></div>
          <div class="field"><label for="np-team">Assign to Team</label>
            <select id="np-team" class="select">
              <option value="">— No team yet —</option>
              ${teams.map((t) => `<option value="${esc(t.id)}">${esc(t.team_code)} — ${esc(t.name)}</option>`).join('')}
            </select>
          </div>
        </form>
      `,
      footerHtml: `<button type="button" class="btn btn-secondary" data-close-modal>Cancel</button><button type="submit" form="new-p-form" class="btn btn-primary">Save Participant</button>`,
      onMount(d) {
        d.querySelector('#new-p-form').addEventListener('submit', async (e) => {
          e.preventDefault();
          try {
            const r = await api('/api/v1/participants', {
              method: 'POST',
              body: {
                fullName: d.querySelector('#np-name').value.trim(),
                email: d.querySelector('#np-email').value.trim(),
                college: d.querySelector('#np-college').value.trim(),
                teamId: d.querySelector('#np-team').value || null,
                verified: true,
              },
            });
            closeModal();
            toast(`Added ${r.registrationCode}`, 'success');
            ctx.refresh();
          } catch (err) { toast(err.message, 'error'); }
        });
      },
    });
  });
}

function openCsvImportModal(onDone) {
  let lastCsv = '';
  let lastPreview = null;

  openModal({
    title: 'Import Registrations from External Website (CSV)',
    large: true,
    bodyHtml: `
      <div class="stack-sm">
        <div class="alert alert-blue">
          ${icon('shield', 17)}
          <div>
            Upload or paste the CSV exported from your external registration website.
            Re-imports match on <strong>external_registration_id</strong> (then email) so duplicates are updated instead of duplicated.
          </div>
        </div>
        <div class="row-between">
          <div class="field grow">
            <label for="csv-file">Choose CSV file</label>
            <input id="csv-file" type="file" accept=".csv,text/csv" class="input" style="padding:7px 10px" />
          </div>
          <a href="/api/v1/participants/import/template" class="btn btn-secondary btn-sm" style="margin-top:20px">${icon('download', 14)} Sample Template</a>
        </div>
        <div class="field">
          <label for="csv-text">Or paste CSV rows directly</label>
          <textarea id="csv-text" class="textarea mono" rows="5" placeholder="external_registration_id,full_name,email,phone,college,team_name,track,is_leader&#10;EXT-2027-001,Aanya Sharma,aanya@example.edu,+91 98765 43210,CGC University Mohali,Vector Minds,Artificial Intelligence &amp; Emerging Technologies,yes"></textarea>
        </div>
        <div id="csv-error" class="alert alert-red" hidden></div>
        <div id="csv-preview-box" hidden></div>
      </div>
    `,
    footerHtml: `
      <button type="button" class="btn btn-secondary" data-close-modal>Cancel</button>
      <button type="button" class="btn btn-secondary" id="csv-preview-btn">Validate &amp; Preview</button>
      <button type="button" class="btn btn-primary" id="csv-confirm-btn" disabled>Confirm Import</button>
    `,
    onMount(d) {
      const fileInp = d.querySelector('#csv-file');
      const textArea = d.querySelector('#csv-text');
      const errBox = d.querySelector('#csv-error');
      const prevBox = d.querySelector('#csv-preview-box');
      const prevBtn = d.querySelector('#csv-preview-btn');
      const confBtn = d.querySelector('#csv-confirm-btn');

      fileInp.addEventListener('change', async () => {
        const f = fileInp.files?.[0];
        if (!f) return;
        textArea.value = await f.text();
        confBtn.disabled = true;
        prevBox.hidden = true;
      });
      textArea.addEventListener('input', () => {
        confBtn.disabled = true;
        prevBox.hidden = true;
      });

      prevBtn.addEventListener('click', async () => {
        errBox.hidden = true;
        prevBox.hidden = true;
        confBtn.disabled = true;
        const csvText = textArea.value.trim();
        if (!csvText) {
          errBox.textContent = 'Upload a CSV file or paste CSV rows first.';
          errBox.hidden = false;
          return;
        }
        prevBtn.disabled = true;
        prevBtn.textContent = 'Validating…';
        try {
          const res = await api('/api/v1/participants/import/preview', { method: 'POST', body: { csvText } });
          lastCsv = csvText;
          lastPreview = res;
          const s = res.summary;
          prevBox.innerHTML = `
            <div class="stack-sm">
              <div class="row" style="gap:8px">
                ${badge(`${s.totalRows} Total`, 'slate')}
                ${badge(`${s.createCount} New`, 'green')}
                ${badge(`${s.updateCount} Update`, 'blue')}
                ${s.newTeamsCount ? badge(`${s.newTeamsCount} New Team(s)`, 'indigo') : ''}
                ${s.duplicateInFileCount ? badge(`${s.duplicateInFileCount} Duplicate(s)`, 'amber') : ''}
                ${s.invalidCount ? badge(`${s.invalidCount} Invalid`, 'red') : ''}
              </div>
              <div tabindex="0" role="region" aria-label="CSV import preview" class="table-wrapper" style="max-block-size:240px;border:1px solid var(--cb-line);border-radius:14px">
                <table class="data-table">
                  <thead><tr><th>Row</th><th>Action</th><th>Ext ID</th><th>Name &amp; Email</th><th>Team</th><th>Notes</th></tr></thead>
                  <tbody>
                    ${res.rows.map((r) => `
                      <tr>
                        <td class="tabular">${r.rowNum}</td>
                        <td>${r.action === 'create' ? badge('New', 'green') : r.action === 'update' ? badge('Update', 'blue') : r.action === 'duplicate' ? badge('Duplicate', 'amber') : badge('Invalid', 'red')}</td>
                        <td class="mono">${esc(r.externalId || '—')}</td>
                        <td><strong>${esc(r.fullName || '—')}</strong><div style="font-size:11.5px;color:var(--text-muted)">${esc(r.email || '—')}</div></td>
                        <td>${esc(r.teamName || '—')}</td>
                        <td style="font-size:11.5px;color:${r.errors.length ? 'var(--cb-down)' : 'var(--text-muted)'}">${esc(r.errors.join('; ') || (r.matchedRegCode ? `Matches ${r.matchedRegCode}` : 'Ready to import'))}</td>
                      </tr>
                    `).join('')}
                  </tbody>
                </table>
              </div>
            </div>
          `;
          prevBox.hidden = false;
          confBtn.disabled = s.validCount === 0;
          confBtn.textContent = s.validCount > 0 ? `Confirm Import (${s.validCount})` : 'Confirm Import';
        } catch (err) {
          errBox.textContent = err.message;
          errBox.hidden = false;
        } finally {
          prevBtn.disabled = false;
          prevBtn.textContent = 'Validate & Preview';
        }
      });

      confBtn.addEventListener('click', async () => {
        if (!lastCsv || !lastPreview) return;
        confBtn.disabled = true;
        confBtn.textContent = 'Importing…';
        try {
          const r = await api('/api/v1/participants/import/confirm', { method: 'POST', body: { csvText: lastCsv } });
          closeModal();
          toast(`Imported: ${r.created} new, ${r.updated} updated, ${r.teamsCreated} team(s) created`, 'success');
          if (r.warnings?.length) toast(r.warnings[0], 'warning');
          onDone();
        } catch (err) {
          errBox.textContent = err.message;
          errBox.hidden = false;
          confBtn.disabled = false;
          confBtn.textContent = 'Confirm Import';
        }
      });
    },
  });
}

async function renderTeams(el, ctx, isAdmin = true) {
  const [{ teams }, { labs }] = await Promise.all([api('/api/v1/teams'), api('/api/v1/labs')]);
  el.innerHTML = `
    <div class="card">
      <div class="card-header">
        <div>
          <h2 class="card-title">Teams (${teams.length})</h2>
          <p class="card-subtitle">Team-wise lab allocation • Individual member IN/OUT tracking (e.g., 3 IN / 2 OUT)</p>
        </div>
        ${isAdmin ? `<button type="button" class="btn btn-primary btn-sm" id="add-team-btn">${icon('plus', 14)} New Team</button>` : ''}
      </div>
      <div tabindex="0" role="region" aria-label="Teams table" class="table-wrapper">
        <table class="data-table stack-mobile">
          <thead><tr><th>Code</th><th>Team & Project</th><th>Track</th><th>Members</th><th>Presence</th><th>Lab</th><th>Action</th></tr></thead>
          <tbody>
            ${teams.map((t) => `
              <tr>
                <th scope="row">${esc(t.team_code)}</th>
                <td data-label="Team"><strong>${esc(t.name)}</strong><div style="font-size:12px;color:var(--text-muted)">${esc(t.project_title || 'No project submitted yet')}</div></td>
                <td data-label="Track">${badge(t.track || 'General', 'slate')}</td>
                <td data-label="Members" class="tabular">${t.member_count} (${t.checked_in_count} checked in)</td>
                <td data-label="Presence" class="tabular">${badge(`${t.in_count} IN`, 'green')} ${badge(`${t.out_count} OUT`, t.out_count > 0 ? 'amber' : 'slate')}</td>
                <td data-label="Lab">${t.lab_code ? badge(t.lab_code, 'blue') : badge('Unallocated', 'amber')}</td>
                <td data-label="Action">${t.lab_id && !isAdmin ? badge('Allocated', 'green') : `<button type="button" class="btn btn-secondary btn-sm" data-alloc="${esc(t.id)}">${t.lab_id ? 'Reallocate' : 'Allocate'}</button>`}</td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    </div>
  `;
  el.querySelectorAll('[data-alloc]').forEach((b) => b.addEventListener('click', () => {
    openAllocateModal(teams.find((t) => t.id === b.dataset.alloc), labs, ctx.refresh);
  }));
  el.querySelector('#add-team-btn')?.addEventListener('click', () => {
    openModal({
      title: 'Create New Team',
      bodyHtml: `
        <form id="new-team-form" class="stack-sm">
          <div class="field"><label for="nt-name">Team Name *</label><input id="nt-name" class="input" required /></div>
          <div class="field"><label for="nt-track">Track</label>
            <select id="nt-track" class="select">
              ${OFFICIAL_TRACKS.map((tr) => `<option value="${esc(tr.name)}">Track ${tr.number}: ${esc(tr.name)}</option>`).join('')}
            </select>
          </div>
          <div class="field"><label for="nt-proj">Project Title</label><input id="nt-proj" class="input" /></div>
        </form>
      `,
      footerHtml: `<button type="button" class="btn btn-secondary" data-close-modal>Cancel</button><button type="submit" form="new-team-form" class="btn btn-primary">Create Team</button>`,
      onMount(d) {
        d.querySelector('#new-team-form').addEventListener('submit', async (e) => {
          e.preventDefault();
          try {
            await api('/api/v1/teams', { method: 'POST', body: { name: d.querySelector('#nt-name').value.trim(), track: d.querySelector('#nt-track').value.trim(), projectTitle: d.querySelector('#nt-proj').value.trim() } });
            closeModal();
            toast('Team created', 'success');
            ctx.refresh();
          } catch (err) { toast(err.message, 'error'); }
        });
      },
    });
  });
}

async function renderLabs(el, ctx, isAdmin = true) {
  const [{ labs }, { history }] = await Promise.all([api('/api/v1/labs'), api('/api/v1/lab-allocations/history')]);
  el.innerHTML = `
    <div class="row-between">
      <div class="alert alert-amber" style="flex:1">
        ${icon('alert', 16)}
        <span>Earlier campus notes referenced 33 labs (~1,784 seats) and 17 proposed labs (~1,064 seats). Confirm final usable university capacities before event day.</span>
      </div>
      ${isAdmin ? `
      <div class="row">
        <a href="${exportUrl('labs')}" class="btn btn-secondary btn-sm">${icon('download', 14)} Export CSV</a>
        <button type="button" class="btn btn-primary btn-sm" id="add-lab-btn">${icon('plus', 14)} Add Lab</button>
      </div>` : ''}
    </div>

    <div class="grid-3">
      ${labs.map((l) => {
        const free = l.seat_capacity - l.allocated_seats;
        const pct = l.seat_capacity ? Math.round((l.allocated_seats / l.seat_capacity) * 100) : 0;
        return `
          <div class="card"><div class="card-body stack-sm">
            <div class="row-between">
              <strong>${esc(l.code)} — ${esc(l.name)}</strong>
              ${statusBadge(l.status)}
            </div>
            <p style="font-size:12px;color:var(--text-muted)">${esc(l.building)}, ${esc(l.floor)} • ${esc(l.venue_description || '')}</p>
            <div class="progress ${pct >= 90 ? 'red' : pct >= 70 ? 'amber' : ''}"><span style="width:${Math.min(100, pct)}%"></span></div>
            <div class="lab-tile-stats">
              <span><strong>${l.allocated_seats}</strong>/${l.seat_capacity} seats (${free} free)</span>
              <span>${l.teams_count} ${l.teams_count === 1 ? 'team' : 'teams'}</span>
            </div>
            <div class="row" style="gap:6px">
              ${badge(`${l.in_count} IN`, 'green', true)}
              ${badge(`${l.out_count} OUT`, l.out_count ? 'amber' : 'slate', l.out_count > 0)}
            </div>
          </div></div>
        `;
      }).join('')}
    </div>

    <div class="card">
      <div class="card-header"><h2 class="card-title">Allocation & Reallocation History</h2></div>
      <div tabindex="0" role="region" aria-label="Allocation history" class="table-wrapper">
        <table class="data-table stack-mobile">
          <thead><tr><th>Team</th><th>Lab</th><th>Seats</th><th>Status</th><th>Allocated By</th><th>Reason</th><th>Time (IST)</th></tr></thead>
          <tbody>
            ${history.map((h) => `
              <tr>
                <th scope="row">${esc(h.team_name)}</th>
                <td data-label="Lab">${badge(h.lab_code, 'blue')}</td>
                <td data-label="Seats" class="tabular">${h.seats_used}</td>
                <td data-label="Status">${h.is_active ? badge('Active', 'green') : badge('Released', 'slate')}</td>
                <td data-label="By">${esc(h.allocated_by)}</td>
                <td data-label="Reason">${esc(h.reason || '—')}</td>
                <td data-label="Time">${esc(fmtIst(h.allocated_at))}</td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    </div>
  `;

  el.querySelector('#add-lab-btn')?.addEventListener('click', () => {
    openModal({
      title: 'Add Lab Venue',
      bodyHtml: `
        <form id="lab-form" class="form-grid">
          <div class="field"><label for="lf-code">Lab Code *</label><input id="lf-code" class="input" placeholder="LAB-10" required /></div>
          <div class="field"><label for="lf-name">Lab Name *</label><input id="lf-name" class="input" required /></div>
          <div class="field"><label for="lf-bld">Building *</label><input id="lf-bld" class="input" placeholder="Block D" required /></div>
          <div class="field"><label for="lf-flr">Floor *</label><input id="lf-flr" class="input" placeholder="1st Floor" required /></div>
          <div class="field"><label for="lf-cap">Seat Capacity *</label><input id="lf-cap" type="number" min="1" class="input" value="60" required /></div>
          <div class="field"><label for="lf-desc">Venue Notes</label><input id="lf-desc" class="input" /></div>
        </form>
      `,
      footerHtml: `<button type="button" class="btn btn-secondary" data-close-modal>Cancel</button><button type="submit" form="lab-form" class="btn btn-primary">Create Lab</button>`,
      onMount(d) {
        d.querySelector('#lab-form').addEventListener('submit', async (e) => {
          e.preventDefault();
          try {
            await api('/api/v1/labs', {
              method: 'POST',
              body: {
                code: d.querySelector('#lf-code').value.trim(),
                name: d.querySelector('#lf-name').value.trim(),
                building: d.querySelector('#lf-bld').value.trim(),
                floor: d.querySelector('#lf-flr').value.trim(),
                seatCapacity: Number(d.querySelector('#lf-cap').value),
                venueDescription: d.querySelector('#lf-desc').value.trim(),
              },
            });
            closeModal();
            toast('Lab added', 'success');
            ctx.refresh();
          } catch (err) { toast(err.message, 'error'); }
        });
      },
    });
  });
}

async function renderCoordinators(el, ctx) {
  const [{ assignments }, { coordinators }, { labs }] = await Promise.all([
    api('/api/v1/coordinator-assignments'),
    api('/api/v1/coordinators'),
    api('/api/v1/labs'),
  ]);

  el.innerHTML = `
    <div class="card">
      <div class="card-header">
        <div>
          <h2 class="card-title">Coordinator Lab Assignments & Duty Shifts</h2>
          <p class="card-subtitle">Overlapping shift conflicts are automatically detected and prevented</p>
        </div>
        <button type="button" class="btn btn-primary btn-sm" id="assign-coord-btn">${icon('plus', 14)} Assign Shift</button>
      </div>
      <div tabindex="0" role="region" aria-label="Coordinator assignments" class="table-wrapper">
        <table class="data-table stack-mobile">
          <thead><tr><th>ID</th><th>Coordinator</th><th>Assigned Lab & Venue</th><th>Date / Shift</th><th>Reporting</th><th>Status</th><th>Action</th></tr></thead>
          <tbody>
            ${assignments.map((a) => `
              <tr>
                <th scope="row">${esc(a.coordinator_code)}</th>
                <td data-label="Coordinator"><strong>${esc(a.coordinator_name)}</strong><div style="font-size:11.5px;color:var(--text-muted)">${esc(a.coordinator_email)}</div></td>
                <td data-label="Venue">${badge(a.lab_code, 'blue')} ${esc(a.venue)}</td>
                <td data-label="Shift">${esc(a.duty_date)} • ${esc(a.shift_label)}</td>
                <td data-label="Reporting">${esc(a.reporting_time)}</td>
                <td data-label="Status">${statusBadge(a.status)} ${a.is_extended ? badge('Extended', 'indigo') : ''}</td>
                <td data-label="Action">
                  ${a.status === 'upcoming' ? `<button type="button" class="btn btn-success btn-sm" data-ca-status="active" data-ca-id="${esc(a.id)}">Activate</button>` : ''}
                  ${a.status === 'active' ? `<button type="button" class="btn btn-secondary btn-sm" data-ca-status="completed" data-ca-id="${esc(a.id)}">End Shift</button>` : ''}
                </td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    </div>
  `;

  el.querySelectorAll('[data-ca-id]').forEach((b) => b.addEventListener('click', async () => {
    try {
      await api(`/api/v1/coordinator-assignments/${b.dataset.caId}`, { method: 'PATCH', body: { status: b.dataset.caStatus } });
      toast('Shift status updated', 'success');
      ctx.refresh();
    } catch (err) { toast(err.message, 'error'); }
  }));

  el.querySelector('#assign-coord-btn').addEventListener('click', () => {
    const labCoords = coordinators.filter((c) => c.role_code === 'lab_coordinator');
    openModal({
      title: 'Assign Coordinator to Lab Shift',
      bodyHtml: `
        <form id="ca-form" class="form-grid">
          <div class="field"><label for="ca-user">Lab Coordinator *</label>
            <select id="ca-user" class="select">${labCoords.map((c) => `<option value="${esc(c.id)}">${esc(c.full_name)} (${esc(c.email)})</option>`).join('')}</select>
          </div>
          <div class="field"><label for="ca-lab">Lab *</label>
            <select id="ca-lab" class="select">${labs.map((l) => `<option value="${esc(l.id)}">${esc(l.code)} — ${esc(l.name)}</option>`).join('')}</select>
          </div>
          <div class="field"><label for="ca-date">Duty Date *</label><input id="ca-date" class="input" value="Event Day 2" required /></div>
          <div class="field"><label for="ca-shift">Shift Label *</label><input id="ca-shift" class="input" value="Morning Shift (08:00 AM–02:00 PM)" required /></div>
          <div class="field"><label for="ca-rep">Reporting Time *</label><input id="ca-rep" class="input" value="07:45 AM" required /></div>
          <div class="field"><label for="ca-stat">Status</label>
            <select id="ca-stat" class="select"><option value="upcoming">Upcoming</option><option value="active">Active Now</option></select>
          </div>
          <div class="field"><label for="ca-start">Start (ISO/UTC) *</label><input id="ca-start" class="input" value="2027-02-21T02:30:00.000Z" required /></div>
          <div class="field"><label for="ca-end">End (ISO/UTC) *</label><input id="ca-end" class="input" value="2027-02-21T08:30:00.000Z" required /></div>
        </form>
      `,
      footerHtml: `<button type="button" class="btn btn-secondary" data-close-modal>Cancel</button><button type="submit" form="ca-form" class="btn btn-primary">Publish Assignment</button>`,
      onMount(d) {
        d.querySelector('#ca-form').addEventListener('submit', async (e) => {
          e.preventDefault();
          try {
            await api('/api/v1/coordinator-assignments', {
              method: 'POST',
              body: {
                coordinatorId: d.querySelector('#ca-user').value,
                labId: d.querySelector('#ca-lab').value,
                dutyDate: d.querySelector('#ca-date').value.trim(),
                shiftLabel: d.querySelector('#ca-shift').value.trim(),
                reportingTime: d.querySelector('#ca-rep').value.trim(),
                status: d.querySelector('#ca-stat').value,
                startTime: d.querySelector('#ca-start').value.trim(),
                endTime: d.querySelector('#ca-end').value.trim(),
              },
            });
            closeModal();
            toast('Coordinator shift published', 'success');
            ctx.refresh();
          } catch (err) { toast(err.message, 'error'); }
        });
      },
    });
  });
}

async function renderMovements(el, ctx) {
  const { movements } = await api('/api/v1/movements');
  el.innerHTML = `
    <div class="card">
      <div class="card-header">
        <div>
          <h2 class="card-title">Lab-Only Movement Log (Append-Only)</h2>
          <p class="card-subtitle">No campus-gate or GPS tracking • Corrections create new auditable records without overwriting history</p>
        </div>
        <a href="${exportUrl('movements')}" class="btn btn-secondary btn-sm">${icon('download', 14)} Export CSV</a>
      </div>
      <div tabindex="0" role="region" aria-label="Movement log" class="table-wrapper">
        <table class="data-table stack-mobile">
          <thead><tr><th>Time (IST)</th><th>Participant</th><th>Team</th><th>Lab</th><th>State</th><th>Reason & Remarks</th><th>Recorded By</th><th>Action</th></tr></thead>
          <tbody>
            ${movements.map((m) => `
              <tr>
                <th scope="row">${esc(fmtIst(m.recorded_at))}</th>
                <td data-label="Participant"><strong>${esc(m.participant_name)}</strong><div style="font-size:11.5px;color:var(--text-muted)">${esc(m.registration_code)}</div></td>
                <td data-label="Team">${esc(m.team_name)}</td>
                <td data-label="Lab">${badge(m.lab_code, 'blue')}</td>
                <td data-label="State">${stateBadge(m.direction)} ${m.is_correction ? badge('Correction', 'indigo') : ''}</td>
                <td data-label="Reason"><strong>${esc(m.reason || '—')}</strong><div style="font-size:11.5px;color:var(--text-muted)">${esc(m.remarks || '')}</div></td>
                <td data-label="By">${esc(m.actor_name)}</td>
                <td data-label="Action"><button type="button" class="btn btn-ghost btn-sm" data-correct="${esc(m.id)}" data-dir="${esc(m.direction)}">Correct</button></td>
              </tr>
            `).join('') || `<tr><td colspan="8" style="text-align:center;color:var(--text-muted);padding:28px">No movements recorded yet.</td></tr>`}
          </tbody>
        </table>
      </div>
    </div>
  `;

  el.querySelectorAll('[data-correct]').forEach((b) => b.addEventListener('click', () => {
    const targetDir = b.dataset.dir === 'OUT' ? 'IN' : 'OUT';
    openModal({
      title: 'Supervisor-Approved Movement Correction',
      bodyHtml: `
        <form id="mc-form" class="stack-sm">
          <div class="alert alert-amber">Original record remains permanently preserved in the append-only log.</div>
          <div class="field"><label for="mc-dir">New Corrected State</label>
            <select id="mc-dir" class="select">
              <option value="IN" ${targetDir === 'IN' ? 'selected' : ''}>IN</option>
              <option value="OUT" ${targetDir === 'OUT' ? 'selected' : ''}>OUT</option>
            </select>
          </div>
          <div class="field"><label for="mc-reason">Approval Reason *</label><textarea id="mc-reason" class="textarea" required placeholder="Explain why this movement record requires supervisor correction…"></textarea></div>
        </form>
      `,
      footerHtml: `<button type="button" class="btn btn-secondary" data-close-modal>Cancel</button><button type="submit" form="mc-form" class="btn btn-primary">Append Correction</button>`,
      onMount(d) {
        d.querySelector('#mc-form').addEventListener('submit', async (e) => {
          e.preventDefault();
          try {
            await api(`/api/v1/movements/${b.dataset.correct}/correct`, {
              method: 'POST',
              body: { direction: d.querySelector('#mc-dir').value, reason: d.querySelector('#mc-reason').value.trim() },
            });
            closeModal();
            toast('Correction appended to audit trail', 'success');
            ctx.refresh();
          } catch (err) { toast(err.message, 'error'); }
        });
      },
    });
  }));
}

async function renderJudges(el, ctx) {
  const [{ judges }, { labs }, { teams }] = await Promise.all([
    api('/api/v1/judges'),
    api('/api/v1/labs'),
    api('/api/v1/teams'),
  ]);
  el.innerHTML = `
    <div class="card">
      <div class="card-header">
        <div>
          <h2 class="card-title">Judges & Team-Level Assignments</h2>
          <p class="card-subtitle">Lab assignment alone does not expose confidential evaluations; team assignments control access</p>
        </div>
        <button type="button" class="btn btn-primary btn-sm" id="assign-judge-btn">${icon('plus', 14)} Assign Lab / Team</button>
      </div>
      <div tabindex="0" role="region" aria-label="Judges table" class="table-wrapper">
        <table class="data-table stack-mobile">
          <thead><tr><th>ID</th><th>Judge</th><th>Expertise</th><th>Assigned Labs</th><th>Assigned Teams</th><th>Progress</th></tr></thead>
          <tbody>
            ${judges.map((j) => `
              <tr>
                <th scope="row">${esc(j.judge_code)}</th>
                <td data-label="Judge"><strong>${esc(j.full_name)}</strong><div style="font-size:11.5px;color:var(--text-muted)">${esc(j.organisation || '')}</div></td>
                <td data-label="Expertise">${esc(j.expertise || '—')}</td>
                <td data-label="Labs">${j.labAssignments.map((l) => badge(l.lab_code, 'blue')).join(' ') || '—'}</td>
                <td data-label="Teams">${j.teamAssignments.map((t) => badge(t.team_name, 'slate')).join(' ') || '—'}</td>
                <td data-label="Progress" class="tabular">${badge(`${j.submitted_count}/${j.assigned_teams_count} submitted`, 'green')} ${j.draft_count ? badge(`${j.draft_count} draft`, 'amber') : ''}</td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    </div>
  `;

  el.querySelector('#assign-judge-btn').addEventListener('click', () => {
    openModal({
      title: 'Assign Judge to Lab / Team',
      bodyHtml: `
        <form id="ja-form" class="form-grid">
          <div class="field"><label for="ja-judge">Judge *</label>
            <select id="ja-judge" class="select">${judges.map((j) => `<option value="${esc(j.id)}">${esc(j.full_name)} (${esc(j.judge_code)})</option>`).join('')}</select>
          </div>
          <div class="field"><label for="ja-round">Evaluation Round</label><input id="ja-round" class="input" value="Final Evaluation" /></div>
          <div class="field"><label for="ja-lab">Assign Lab (optional)</label>
            <select id="ja-lab" class="select"><option value="">— None —</option>${labs.map((l) => `<option value="${esc(l.id)}">${esc(l.code)} — ${esc(l.name)}</option>`).join('')}</select>
          </div>
          <div class="field"><label for="ja-team">Assign Specific Team (optional)</label>
            <select id="ja-team" class="select"><option value="">— None —</option>${teams.map((t) => `<option value="${esc(t.id)}">${esc(t.team_code)} — ${esc(t.name)}</option>`).join('')}</select>
          </div>
        </form>
      `,
      footerHtml: `<button type="button" class="btn btn-secondary" data-close-modal>Cancel</button><button type="submit" form="ja-form" class="btn btn-primary">Save Assignment</button>`,
      onMount(d) {
        d.querySelector('#ja-form').addEventListener('submit', async (e) => {
          e.preventDefault();
          try {
            await api('/api/v1/judge-assignments', {
              method: 'POST',
              body: {
                judgeId: d.querySelector('#ja-judge').value,
                roundName: d.querySelector('#ja-round').value.trim(),
                labId: d.querySelector('#ja-lab').value || null,
                teamId: d.querySelector('#ja-team').value || null,
              },
            });
            closeModal();
            toast('Judge assigned', 'success');
            ctx.refresh();
          } catch (err) { toast(err.message, 'error'); }
        });
      },
    });
  });
}

async function renderEvaluations(el, ctx) {
  const [{ evaluations, leaderboard, overallWinners = [], trackWinners = [], tracks = OFFICIAL_TRACKS, corrections }, { active }] = await Promise.all([
    api('/api/v1/evaluations'),
    api('/api/v1/rubrics'),
  ]);

  const podiumTones = ['gold', 'silver', 'bronze'];
  const podiumLabels = ['1st Place — Overall', '2nd Place — Overall', '3rd Place — Overall'];
  const podiumCards = [0, 1, 2].map((idx) => {
    const w = overallWinners[idx];
    return `
      <div class="podium-card podium-${podiumTones[idx]}">
        <div class="podium-rank">${podiumLabels[idx]}</div>
        ${w ? `
          <div class="podium-team">${esc(w.teamName)}</div>
          <div class="podium-proj">${esc(w.projectTitle || w.teamCode)}</div>
          <div class="podium-meta">
            <span>${esc(w.track || '—')}</span>
            <strong>${w.weightedAvg}/${w.maxTotal}</strong>
          </div>
        ` : `
          <div class="podium-team muted">Pending judging</div>
          <div class="podium-proj">Awaiting locked judge evaluations</div>
        `}
      </div>
    `;
  }).join('');

  el.innerHTML = `
    <div class="card">
      <div class="card-header">
        <div>
          <h2 class="card-title">Overall Winners Podium (1st, 2nd &amp; 3rd)</h2>
          <p class="card-subtitle">Grand standings across all 6 tracks ranked by weighted average of locked evaluations</p>
        </div>
        <div class="row" style="gap:8px">
          <a href="${exportUrl('winners')}" class="btn btn-primary btn-sm">${icon('download', 14)} Export Winners CSV</a>
          <a href="${exportUrl('evaluations')}" class="btn btn-secondary btn-sm">${icon('download', 14)} All Marks CSV</a>
        </div>
      </div>
      <div class="card-body">
        <div class="podium-grid">${podiumCards}</div>
      </div>
    </div>

    <div class="card">
      <div class="card-header">
        <div>
          <h2 class="card-title">Track Winners (Winner in Every Track)</h2>
          <p class="card-subtitle">Highest-scoring submitted team in each of the ${trackWinners.length || 6} official SHASTRA tracks</p>
        </div>
      </div>
      <div class="card-body">
        <div class="grid-3">
          ${(trackWinners.length ? trackWinners : tracks.map((t) => ({ trackNumber: t.number, trackName: t.name, winner: null }))).map((tw) => `
            <div class="track-win-card ${tw.winner ? 'has-winner' : ''}">
              <div class="row-between" style="gap:8px">
                ${badge(`Track ${tw.trackNumber}`, 'blue')}
                ${tw.winner ? badge('Track Winner', 'green') : badge('Pending', 'slate')}
              </div>
              <div class="track-win-title">${esc(tw.trackName)}</div>
              ${tw.winner ? `
                <div class="track-win-team">
                  <div>
                    <strong>${esc(tw.winner.teamName)}</strong>
                    <div style="font-size:11.5px;color:var(--text-muted)">${esc(tw.winner.projectTitle || tw.winner.teamCode)} • ${tw.winner.judgeCount} ${tw.winner.judgeCount === 1 ? 'judge' : 'judges'}</div>
                  </div>
                  <span class="track-win-score tabular">${tw.winner.weightedAvg}</span>
                </div>
              ` : `
                <div style="font-size:12px;color:var(--text-muted);margin-top:auto">No locked evaluation submitted in this track yet.</div>
              `}
            </div>
          `).join('')}
        </div>
      </div>
    </div>

    <div class="grid-sidebar-split">
      <div class="card">
        <div class="card-header">
          <div>
            <h2 class="card-title">Aggregated Leaderboard (Submitted Only)</h2>
            <p class="card-subtitle">Average &amp; weighted average across independent locked evaluations</p>
          </div>
          <select id="lb-track-filter" class="select" style="width:auto;max-width:260px" aria-label="Filter leaderboard by track">
            <option value="">All 6 tracks</option>
            ${tracks.map((tr) => `<option value="${esc(tr.name)}">Track ${tr.number}: ${esc(tr.name)}</option>`).join('')}
          </select>
        </div>
        <div tabindex="0" role="region" aria-label="Leaderboard" class="table-wrapper">
          <table class="data-table stack-mobile">
            <thead><tr><th>Rank</th><th>Team &amp; Track</th><th>Awards</th><th>Judges</th><th>Score</th></tr></thead>
            <tbody id="lb-tbody"></tbody>
          </table>
        </div>
      </div>

      <div class="card">
        <div class="card-header">
          <div>
            <h2 class="card-title">${esc(active?.title || 'Scoring Rubric')}</h2>
            <p class="card-subtitle">Version v${active?.version || 1} • Max 10 per criterion • Total ${active?.total_marks || 60} marks across all tracks</p>
          </div>
          <button type="button" class="btn btn-secondary btn-sm" id="new-rubric-btn">New Version</button>
        </div>
        <div class="card-body stack-sm">
          ${(active?.criteria || []).map((c) => `
            <div class="row-between" style="font-size:13px;border-bottom:1px solid var(--border);padding-bottom:7px">
              <div><strong>${esc(c.name)}</strong><div style="font-size:11.5px;color:var(--text-muted)">${esc(c.description || '')}</div></div>
              ${badge(`${c.max_marks} pts`, 'navy')}
            </div>
          `).join('')}
        </div>
      </div>
    </div>

    <div class="card">
      <div class="card-header"><h2 class="card-title">All Individual Judge Evaluations (${evaluations.length})</h2></div>
      <div tabindex="0" role="region" aria-label="Evaluations" class="table-wrapper">
        <table class="data-table stack-mobile">
          <thead><tr><th>Team</th><th>Judge</th><th>Rubric</th><th>Total</th><th>Status</th><th>Feedback</th><th>Action</th></tr></thead>
          <tbody>
            ${evaluations.map((e) => `
              <tr>
                <th scope="row">${esc(e.team_name)}</th>
                <td data-label="Judge">${esc(e.judge_name)}</td>
                <td data-label="Rubric">v${e.rubric_version}</td>
                <td data-label="Total" class="tabular"><strong>${e.total_score}/${e.max_total}</strong></td>
                <td data-label="Status">${statusBadge(e.status)} ${e.is_locked ? badge('Locked', 'navy') : ''}</td>
                <td data-label="Feedback" style="max-width:260px">${esc(e.overall_feedback || '—')}</td>
                <td data-label="Action">${e.is_locked ? `<button type="button" class="btn btn-secondary btn-sm" data-corr-eval="${esc(e.id)}">Approve Correction</button>` : '—'}</td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    </div>

    ${corrections.length ? `
      <div class="card">
        <div class="card-header"><h2 class="card-title">Authorised Evaluation Correction Audit (${corrections.length})</h2></div>
        <div class="card-body stack-sm">
          ${corrections.map((c) => `
            <div style="padding:10px;border:1px solid var(--border);border-radius:var(--radius-sm);font-size:12.5px">
              <strong>${esc(c.team_name)}</strong> (${esc(c.judge_name)}): <span class="tabular">${c.original_total} → ${c.new_total}</span>
              • Approved by <strong>${esc(c.approver_name)}</strong> (${esc(fmtIst(c.recorded_at))})
              <div style="color:var(--text-muted)">Reason: ${esc(c.reason)}</div>
            </div>
          `).join('')}
        </div>
      </div>
    ` : ''}
  `;

  const drawLeaderboard = (trackFilter = '') => {
    const rows = trackFilter
      ? leaderboard.filter((r) => (r.track || '').trim().toLowerCase() === trackFilter.toLowerCase())
      : leaderboard;
    el.querySelector('#lb-tbody').innerHTML = rows.map((r, i) => {
      const awards = [];
      if (r.overallRank === 1) awards.push(badge('1st Overall', 'amber'));
      else if (r.overallRank === 2) awards.push(badge('2nd Overall', 'slate'));
      else if (r.overallRank === 3) awards.push(badge('3rd Overall', 'red'));
      if (r.isTrackWinner) awards.push(badge('Track Winner', 'green'));
      return `
        <tr>
          <th scope="row">#${trackFilter ? i + 1 : (r.overallRank || i + 1)}</th>
          <td data-label="Team">
            <strong>${esc(r.teamName)}</strong>
            <div style="font-size:11.5px;color:var(--text-muted)">${esc(r.projectTitle || '')}</div>
            <div style="margin-top:4px">${badge(r.track || 'General', 'slate')}</div>
          </td>
          <td data-label="Awards"><div class="row" style="gap:4px">${awards.join('') || '—'}</div></td>
          <td data-label="Judges" class="tabular">${r.judgeCount}</td>
          <td data-label="Score" class="tabular"><strong>${r.weightedAvg}</strong>/${r.maxTotal}</td>
        </tr>
      `;
    }).join('') || `<tr><td colspan="5" style="text-align:center;color:var(--text-muted);padding:24px">No submitted evaluations${trackFilter ? ' in this track' : ''} yet.</td></tr>`;
  };
  drawLeaderboard();
  el.querySelector('#lb-track-filter').addEventListener('change', (e) => drawLeaderboard(e.target.value));

  el.querySelectorAll('[data-corr-eval]').forEach((b) => b.addEventListener('click', () => {
    const ev = evaluations.find((x) => x.id === b.dataset.corrEval);
    openModal({
      title: `Approved Correction: ${ev.team_name} (${ev.judge_name})`,
      bodyHtml: `
        <form id="ce-form" class="stack-sm">
          <div class="alert alert-amber">Original marks (${ev.total_score}) are permanently archived with your approval and reason.</div>
          ${ev.scores.map((s) => `
            <div class="rubric-row">
              <div><strong>${esc(s.criterion_name)}</strong><div style="font-size:11.5px;color:var(--text-muted)">Original: ${s.marks} / ${s.max_marks}</div></div>
              <input type="number" class="input tabular" name="crit_${esc(s.criterion_id)}" min="0" max="${s.max_marks}" step="0.5" value="${s.marks}" required />
            </div>
          `).join('')}
          <div class="field"><label for="ce-reason">Approval Reason *</label><textarea id="ce-reason" class="textarea" required placeholder="Document why these locked marks are being corrected…"></textarea></div>
        </form>
      `,
      footerHtml: `<button type="button" class="btn btn-secondary" data-close-modal>Cancel</button><button type="submit" form="ce-form" class="btn btn-primary">Save Correction</button>`,
      onMount(d) {
        d.querySelector('#ce-form').addEventListener('submit', async (e) => {
          e.preventDefault();
          const scores = ev.scores.map((s) => ({
            criterionId: s.criterion_id,
            marks: Number(d.querySelector(`[name="crit_${s.criterion_id}"]`).value),
          }));
          try {
            await api(`/api/v1/evaluations/${ev.id}/correct`, {
              method: 'POST',
              body: { scores, reason: d.querySelector('#ce-reason').value.trim() },
            });
            closeModal();
            toast('Authorised correction recorded', 'success');
            ctx.refresh();
          } catch (err) { toast(err.message, 'error'); }
        });
      },
    });
  }));

  el.querySelector('#new-rubric-btn').addEventListener('click', () => {
    confirmAction({
      title: 'Create New Rubric Version?',
      message: 'This creates a new versioned rubric copying the current 6 criteria so existing evaluations stay pinned to their original version. You can customise marks inside the form.',
      confirmLabel: 'Create v' + ((active?.version || 1) + 1),
      onConfirm: async () => {
        try {
          await api('/api/v1/rubrics', {
            method: 'POST',
            body: {
              title: `SHASTRA 2027 Rubric v${(active?.version || 1) + 1}`,
              criteria: (active?.criteria || []).map((c) => ({ name: c.name, description: c.description, maxMarks: c.max_marks })),
            },
          });
          toast('New rubric version published', 'success');
          ctx.refresh();
        } catch (err) { toast(err.message, 'error'); }
      },
    });
  });
}
