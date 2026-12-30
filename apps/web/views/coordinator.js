import { api } from '../api.js?v=7';
import { esc, fmtIst, timeAgo } from '../state.js';
import { icon } from '../icons.js';
import { kpiCard, badge, stateBadge, statusBadge, openModal, closeModal, toast, debounce } from '../components.js';

const REASONS = ['Refreshment', 'Washroom', 'Medical', 'Personal', 'Other'];

let selectedAssignmentId = null;

export async function renderCoordinatorPortal(el, section, user, ctx) {
  const qs = selectedAssignmentId ? `?assignmentId=${encodeURIComponent(selectedAssignmentId)}` : '';
  const data = await api(`/api/v1/my/coordinator${qs}`);
  const assign = data.activeAssignment;

  if (!assign) {
    el.innerHTML = `<div class="alert alert-amber">${icon('alert', 18)}<div>No lab duty assignment published for your account yet. Contact Event Admin.</div></div>`;
    return;
  }

  if (section === 'scanner') return renderScannerDesk(el, data, ctx);
  if (section === 'participants') return renderLabParticipants(el, data, ctx);
  if (section === 'history') return renderHistory(el, data);
  if (section === 'notifications') return renderNotifications(el, data);

  const st = data.labStats || {};
  el.innerHTML = `
    <div class="card" style="background:linear-gradient(125deg,var(--navy-900),var(--navy-700));color:#fff;border:0">
      <div class="card-body">
        <div class="row-between">
          <div>
            <div class="row" style="gap:8px;margin-bottom:6px">
              ${badge(assign.coordinator_code, 'blue')}
              ${badge(assign.status.toUpperCase(), assign.status === 'active' ? 'green' : 'amber', true)}
            </div>
            <h2 style="font-size:22px">${esc(assign.lab_code)} — ${esc(assign.lab_name)}</h2>
            <p style="color:#e2d1b8;margin-top:4px;font-size:13.5px">${esc(assign.venue)} • ${esc(assign.duty_date)} • ${esc(assign.shift_label)} (Report: ${esc(assign.reporting_time)})</p>
          </div>
          <div class="row" style="gap:8px">
            ${(data.assignments?.length || 0) > 1 ? `
              <select id="coord-shift-switcher" class="select" aria-label="Switch assigned lab shift" style="width:auto;min-height:32px;font-size:12.5px">
                ${data.assignments.map((a) => `<option value="${esc(a.id)}" ${a.id === assign.id ? 'selected' : ''}>${esc(a.lab_code)} — ${esc(a.coordinator_code)} (${esc(a.status)})</option>`).join('')}
              </select>
            ` : ''}
            <div class="badge badge-navy" style="border:1px solid rgba(255,255,255,0.25);padding:6px 12px">Lab-Only Scope</div>
          </div>
        </div>
      </div>
    </div>

    <div class="kpi-grid">
      ${kpiCard({ label: 'Seat Capacity', value: `${st.allocatedSeats || 0}/${st.capacity || 0}`, meta: 'Allocated participant seats', iconName: 'lab', tone: 'navy' })}
      ${kpiCard({ label: 'Inside Lab (IN)', value: st.inCount || 0, meta: `${st.checkedInCount || 0} checked in`, iconName: 'check', tone: 'green' })}
      ${kpiCard({ label: 'Outside Lab (OUT)', value: st.outCount || 0, meta: 'Campus presence not inferred', iconName: 'movement', tone: 'amber' })}
      ${kpiCard({ label: 'Assigned Teams', value: data.teams?.length || 0, meta: 'Scoped strictly to this lab', iconName: 'teams' })}
    </div>

    <div class="grid-sidebar-split">
      <div class="card">
        <div class="card-header">
          <div>
            <h2 class="card-title">Team-Wise Presence Breakdown</h2>
            <p class="card-subtitle">Critical Rule: Movement is tracked per participant even though lab allocation is team-wise</p>
          </div>
        </div>
        <div class="card-body stack-sm">
          ${(data.teams || []).map((t) => `
            <div style="border:1px solid var(--border);border-radius:var(--radius-md);padding:13px" class="row-between">
              <div>
                <strong>${esc(t.teamCode)} — ${esc(t.teamName)}</strong>
                <div style="font-size:12px;color:var(--text-muted)">${t.total} members • ${t.checkedIn} checked in</div>
              </div>
              <div class="row" style="gap:6px">
                ${badge(`${t.inCount} IN`, 'green', true)}
                ${badge(`${t.outCount} OUT`, t.outCount > 0 ? 'amber' : 'slate', t.outCount > 0)}
              </div>
            </div>
          `).join('')}
        </div>
      </div>

      <div class="card">
        <div class="card-header"><h2 class="card-title">Quick IN / OUT Action</h2></div>
        <div class="card-body stack-sm">
          <form id="quick-move-form" class="stack-sm">
            <div class="field"><label for="qm-code">Participant ID or QR Token</label><input id="qm-code" class="input" placeholder="e.g., SH27-P101" required /></div>
            <div class="field"><label for="qm-dir">Action</label>
              <select id="qm-dir" class="select">
                <option value="OUT">Mark OUT (Leaving Lab)</option>
                <option value="IN">Mark IN (Returned to Lab)</option>
              </select>
            </div>
            <div class="field" id="qm-reason-wrap"><label for="qm-reason">Reason (required for OUT)</label>
              <select id="qm-reason" class="select">${REASONS.map((r) => `<option>${r}</option>`).join('')}</select>
            </div>
            <div class="field"><label for="qm-rem">Optional Remarks</label><input id="qm-rem" class="input" placeholder="Short note…" /></div>
            <button type="submit" class="btn btn-primary btn-block">${icon('movement', 16)} Record Movement</button>
          </form>
          <div id="qm-msg"></div>
        </div>
      </div>
    </div>
  `;

  el.querySelector('#coord-shift-switcher')?.addEventListener('change', (e) => {
    selectedAssignmentId = e.target.value;
    ctx.refresh();
  });

  const dirSel = el.querySelector('#qm-dir');
  const reasonWrap = el.querySelector('#qm-reason-wrap');
  dirSel.addEventListener('change', () => { reasonWrap.hidden = dirSel.value === 'IN'; });

  el.querySelector('#quick-move-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const msg = el.querySelector('#qm-msg');
    msg.innerHTML = '';
    try {
      const r = await api('/api/v1/movements', {
        method: 'POST',
        body: {
          code: el.querySelector('#qm-code').value.trim(),
          direction: dirSel.value,
          reason: dirSel.value === 'OUT' ? el.querySelector('#qm-reason').value : 'Returned to lab',
          remarks: el.querySelector('#qm-rem').value.trim(),
          assignmentId: assign.id,
        },
      });
      toast(`${r.participantName} marked ${r.direction}`, 'success');
      ctx.refresh();
    } catch (err) {
      msg.innerHTML = `<div class="alert alert-red">${icon('alert', 16)}<span>${esc(err.message)}</span></div>`;
    }
  });
}

function renderScannerDesk(el, data, ctx) {
  const assign = data.activeAssignment;
  let mediaStream = null;
  let scanning = false;

  el.innerHTML = `
    <div class="grid-sidebar-split">
      <div class="card">
        <div class="card-header">
          <div><h2 class="card-title">QR Scanner & Manual Lookup — ${esc(assign.lab_code)}</h2><p class="card-subtitle">Camera uses native BarcodeDetector where available, with instant ID fallback</p></div>
          <button type="button" class="btn btn-secondary btn-sm" id="scan-toggle-btn">Start Camera</button>
        </div>
        <div class="card-body stack-sm">
          <div class="scanner-box" id="scanner-box">
            <div style="text-align:center;padding:20px">${icon('qr', 38)}<p style="margin-top:8px;font-size:13px">Click “Start Camera” on mobile/laptop or type an ID below</p></div>
          </div>
          <div class="search-box" style="max-width:none">${icon('search', 16)}<input id="scan-search" class="input" placeholder="Search assigned participant by name, Reg ID, team, or QR token…" /></div>
          <div id="scan-matches" class="stack-sm"></div>
        </div>
      </div>

      <div class="card">
        <div class="card-header"><h2 class="card-title">Lab Scope Guardrails</h2></div>
        <div class="card-body stack-sm" style="font-size:13px;color:var(--text-secondary)">
          <div class="alert alert-blue"><strong>Assigned Lab:</strong> ${esc(assign.lab_code)} (${esc(assign.building)}, ${esc(assign.floor)})</div>
          <p>• Only checked-in participants belonging to <strong>${esc(assign.lab_code)}</strong> can be marked OUT or IN.</p>
          <p>• Attempting to scan a participant from another lab is automatically rejected by the backend API.</p>
          <p>• Duplicate transitions (e.g., OUT when already OUT) are blocked to preserve accurate live counts.</p>
        </div>
      </div>
    </div>
  `;

  const renderMatches = (q = '') => {
    const ql = q.trim().toLowerCase();
    const list = (data.participants || []).filter((p) => {
      if (!ql) return true;
      return `${p.full_name} ${p.registration_code} ${p.team_name} ${p.qr_token}`.toLowerCase().includes(ql);
    }).slice(0, 12);

    el.querySelector('#scan-matches').innerHTML = list.map((p) => `
      <div style="border:1px solid var(--border);border-radius:var(--radius-md);padding:11px" class="row-between">
        <div>
          <div class="row" style="gap:7px"><strong>${esc(p.full_name)}</strong> ${stateBadge(p.movement_state)}</div>
          <div style="font-size:12px;color:var(--text-muted)">${esc(p.registration_code)} • ${esc(p.team_name)}</div>
        </div>
        <div class="row" style="gap:6px">
          ${p.movement_state === 'IN' ? `<button type="button" class="btn btn-danger-outline btn-sm" data-mv="OUT" data-pid="${esc(p.id)}" data-pname="${esc(p.full_name)}">Mark OUT</button>` : ''}
          ${p.movement_state === 'OUT' ? `<button type="button" class="btn btn-success btn-sm" data-mv="IN" data-pid="${esc(p.id)}" data-pname="${esc(p.full_name)}">Mark IN</button>` : ''}
          ${p.movement_state === 'NOT_CHECKED_IN' ? badge('Needs Check-in', 'slate') : ''}
        </div>
      </div>
    `).join('') || `<p style="color:var(--text-muted);font-size:13px">No matching participant in ${esc(assign.lab_code)}.</p>`;

    el.querySelectorAll('[data-mv]').forEach((b) => b.addEventListener('click', () => {
      if (b.dataset.mv === 'OUT') {
        openOutModal({ id: b.dataset.pid, name: b.dataset.pname, assignId: assign.id }, ctx.refresh);
      } else {
        submitIn(b.dataset.pid, assign.id, ctx.refresh);
      }
    }));
  };
  renderMatches();
  const debouncedSearch = debounce((v) => renderMatches(v), 300);
  el.querySelector('#scan-search').addEventListener('input', (e) => debouncedSearch(e.target.value));

  el.querySelector('#scan-toggle-btn').addEventListener('click', async (e) => {
    const btn = e.target;
    const box = el.querySelector('#scanner-box');
    if (scanning && mediaStream) {
      mediaStream.getTracks().forEach((t) => t.stop());
      scanning = false;
      btn.textContent = 'Start Camera';
      box.innerHTML = `<div style="padding:20px;text-align:center">${icon('qr', 36)}<p>Camera stopped</p></div>`;
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      toast('Camera not available in this browser context; use manual search below.', 'warning');
      return;
    }
    try {
      mediaStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
      scanning = true;
      btn.textContent = 'Stop Camera';
      box.innerHTML = `<video autoplay playsinline muted></video>`;
      const video = box.querySelector('video');
      video.srcObject = mediaStream;
      if ('BarcodeDetector' in window) {
        const detector = new window.BarcodeDetector({ formats: ['qr_code'] });
        const tick = async () => {
          if (!scanning) return;
          try {
            const codes = await detector.detect(video);
            if (codes.length && codes[0].rawValue) {
              el.querySelector('#scan-search').value = codes[0].rawValue;
              renderMatches(codes[0].rawValue);
              toast('QR scanned!', 'success');
            }
          } catch {}
          setTimeout(tick, 450);
        };
        tick();
      } else {
        toast('Camera started (BarcodeDetector unsupported; type ID if needed).', 'info');
      }
    } catch (err) {
      toast(`Camera access denied: ${err.message}`, 'error');
    }
  });
}

function renderLabParticipants(el, data, ctx) {
  const assign = data.activeAssignment;
  el.innerHTML = `
    <div class="card">
      <div class="card-header">
        <div><h2 class="card-title">${esc(assign.lab_code)} Participant Roster (${data.participants.length})</h2><p class="card-subtitle">Only participants allocated to your assigned lab appear here</p></div>
      </div>
      <div tabindex="0" role="region" aria-label="Lab participants" class="table-wrapper">
        <table class="data-table stack-mobile">
          <thead><tr><th>Reg ID</th><th>Participant</th><th>Team</th><th>State</th><th>Last Movement</th><th>Quick Action</th></tr></thead>
          <tbody>
            ${data.participants.map((p) => `
              <tr>
                <th scope="row">${esc(p.registration_code)}</th>
                <td data-label="Participant"><strong>${esc(p.full_name)}</strong> ${p.is_leader ? badge('Leader', 'indigo') : ''}</td>
                <td data-label="Team">${esc(p.team_name)}</td>
                <td data-label="State">${stateBadge(p.movement_state)}</td>
                <td data-label="Last Move">${esc(timeAgo(p.last_movement_at))}</td>
                <td data-label="Action">
                  ${p.movement_state === 'IN' ? `<button type="button" class="btn btn-danger-outline btn-sm" data-row-out="${esc(p.id)}" data-row-name="${esc(p.full_name)}">Mark OUT</button>` : ''}
                  ${p.movement_state === 'OUT' ? `<button type="button" class="btn btn-success btn-sm" data-row-in="${esc(p.id)}">Mark IN</button>` : ''}
                </td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    </div>
  `;
  el.querySelectorAll('[data-row-out]').forEach((b) => b.addEventListener('click', () => openOutModal({ id: b.dataset.rowOut, name: b.dataset.rowName, assignId: assign.id }, ctx.refresh)));
  el.querySelectorAll('[data-row-in]').forEach((b) => b.addEventListener('click', () => submitIn(b.dataset.rowIn, assign.id, ctx.refresh)));
}

function renderHistory(el, data) {
  el.innerHTML = `
    <div class="card">
      <div class="card-header"><h2 class="card-title">Movement History — ${esc(data.activeAssignment.lab_code)}</h2></div>
      <div tabindex="0" role="region" aria-label="History" class="table-wrapper">
        <table class="data-table stack-mobile">
          <thead><tr><th>Time (IST)</th><th>Participant</th><th>Team</th><th>State</th><th>Reason & Remarks</th><th>By</th></tr></thead>
          <tbody>
            ${(data.history || []).map((m) => `
              <tr>
                <th scope="row">${esc(fmtIst(m.recorded_at))}</th>
                <td data-label="Participant">${esc(m.participant_name)}</td>
                <td data-label="Team">${esc(m.team_name)}</td>
                <td data-label="State">${stateBadge(m.direction)} ${m.is_correction ? badge('Correction', 'indigo') : ''}</td>
                <td data-label="Reason">${esc(m.reason || '')} ${m.remarks ? `— ${esc(m.remarks)}` : ''}</td>
                <td data-label="By">${esc(m.actor_name)}</td>
              </tr>
            `).join('') || `<tr><td colspan="6" style="text-align:center;color:var(--text-muted);padding:24px">No movements recorded yet.</td></tr>`}
          </tbody>
        </table>
      </div>
    </div>
  `;
}

function renderNotifications(el, data) {
  el.innerHTML = `
    <div class="card">
      <div class="card-header"><h2 class="card-title">Coordinator Notifications</h2></div>
      <div class="card-body stack-sm">
        ${(data.notifications || []).map((n) => `
          <div style="border:1px solid var(--border);border-radius:var(--radius-md);padding:13px">
            <div class="row-between"><strong>${esc(n.title)}</strong>${statusBadge(n.priority)}</div>
            <p style="font-size:13px;color:var(--text-secondary);margin-top:4px">${esc(n.message)}</p>
            <span style="font-size:11.5px;color:var(--text-muted)">${esc(fmtIst(n.created_at))}</span>
          </div>
        `).join('') || '<p style="color:var(--text-muted)">No notifications.</p>'}
      </div>
    </div>
  `;
}

function openOutModal({ id, name, assignId }, onDone) {
  openModal({
    title: `Mark OUT: ${name}`,
    bodyHtml: `
      <form id="out-form" class="stack-sm">
        <div class="field"><label for="of-r">Reason *</label><select id="of-r" class="select">${REASONS.map((r) => `<option>${r}</option>`).join('')}</select></div>
        <div class="field"><label for="of-m">Remarks (optional)</label><input id="of-m" class="input" placeholder="e.g., First-aid desk / Tea break" /></div>
      </form>
    `,
    footerHtml: `<button type="button" class="btn btn-secondary" data-close-modal>Cancel</button><button type="submit" form="out-form" class="btn btn-danger">Confirm OUT</button>`,
    onMount(d) {
      d.querySelector('#out-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        try {
          await api('/api/v1/movements', {
            method: 'POST',
            body: { participantId: id, direction: 'OUT', reason: d.querySelector('#of-r').value, remarks: d.querySelector('#of-m').value.trim(), assignmentId: assignId },
          });
          closeModal();
          toast(`${name} marked OUT`, 'success');
          onDone();
        } catch (err) { toast(err.message, 'error'); }
      });
    },
  });
}

async function submitIn(participantId, assignmentId, onDone) {
  try {
    const r = await api('/api/v1/movements', {
      method: 'POST',
      body: { participantId, direction: 'IN', assignmentId },
    });
    toast(`${r.participantName} marked IN`, 'success');
    onDone();
  } catch (err) { toast(err.message, 'error'); }
}
