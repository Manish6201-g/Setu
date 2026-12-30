import { api } from '../api.js?v=6';
import { esc, fmtIst } from '../state.js';
import { icon } from '../icons.js';
import { badge } from '../components.js';

/**
 * Participant Portal — STRICT Venue-Only View (per SHASTRA 2027 Hosting & Deployment Plan).
 * - Fetches ONLY GET /api/v1/my/venue (identity resolved strictly from session on server).
 * - Shows ONLY assigned venue/lab information, or "Venue not assigned yet".
 * - ZERO team-wide roster, judge, coordinator, marks, or admin data.
 * - ZERO Realtime / SSE / polling — refreshes ONLY on page load or manual Refresh click.
 */
export async function renderParticipantPortal(el, _section, _user, ctx) {
  const data = await api('/api/v1/my/venue');
  const venue = data?.venue || null;

  el.innerHTML = `
    <div class="card" style="max-width:680px">
      <div class="card-header">
        <div>
          <h2 class="card-title">My Assigned Venue</h2>
          <p class="card-subtitle">Loaded on demand • Press Refresh if your venue allocation changes</p>
        </div>
        <button type="button" class="btn btn-secondary btn-sm" id="venue-refresh-btn">
          ${icon('refresh', 15)} Refresh Venue
        </button>
      </div>
      <div class="card-body">
        ${data?.assigned && venue ? `
          <div class="stack-sm">
            <div class="row" style="gap:8px">
              ${badge('Assigned', 'green')}
              ${badge(venue.labCode, 'blue')}
            </div>
            <div>
              <span style="font-size:12px;color:var(--text-muted)">Venue / Lab</span>
              <h3 style="font-size:24px;margin-top:2px;color:var(--gold-300)">${esc(venue.labCode)} — ${esc(venue.labName)}</h3>
            </div>
            <div class="grid-2" style="padding-top:10px;border-top:1px solid var(--cb-line)">
              <div>
                <span style="font-size:12px;color:var(--text-muted)">Building</span>
                <div style="font-size:15px;font-weight:600;margin-top:2px">${esc(venue.building || '—')}</div>
              </div>
              <div>
                <span style="font-size:12px;color:var(--text-muted)">Floor</span>
                <div style="font-size:15px;font-weight:600;margin-top:2px">${esc(venue.floor || '—')}</div>
              </div>
            </div>
            ${venue.locationInstructions ? `
              <div style="padding:12px 14px;border-radius:12px;border:1px solid var(--cb-line);background:var(--cb-surface-2)">
                <span style="font-size:11.5px;font-weight:700;text-transform:uppercase;letter-spacing:0.05em;color:var(--text-muted)">Location Instructions</span>
                <p style="font-size:13.5px;margin-top:4px;color:var(--text-secondary)">${esc(venue.locationInstructions)}</p>
              </div>
            ` : ''}
            ${venue.allocatedAt ? `
              <p style="font-size:12px;color:var(--text-muted)">Last updated: ${esc(fmtIst(venue.allocatedAt))}</p>
            ` : ''}
          </div>
        ` : `
          <div class="alert alert-amber" role="status">
            ${icon('clock', 18)}
            <div>
              <strong>Venue not assigned yet</strong>
              <p style="margin-top:4px;font-size:13px">Your lab assignment has not been finalized. Please check again later using the Refresh Venue button.</p>
            </div>
          </div>
        `}
      </div>
    </div>
  `;

  el.querySelector('#venue-refresh-btn')?.addEventListener('click', () => ctx.refresh());
}
