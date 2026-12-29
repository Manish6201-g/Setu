import { esc } from './state.js';
import { icon } from './icons.js';

export function toast(message, type = 'info') {
  const region = document.getElementById('toast-region');
  if (!region) return;
  const el = document.createElement('div');
  el.className = `cb-toast ${type}`;
  const ic = type === 'success' ? 'check' : type === 'error' || type === 'warning' ? 'alert' : 'bell';
  el.innerHTML = `<span class="cb-toast-ic">${icon(ic, 14)}</span><span>${esc(message)}</span>`;
  region.appendChild(el);
  setTimeout(() => {
    el.style.opacity = '0';
    el.style.transform = 'translateY(8px) scale(0.98)';
    el.style.transition = 'opacity 0.24s, transform 0.24s';
    setTimeout(() => el.remove(), 260);
  }, 2800);
}

export function badge(label, tone = 'slate', dot = false) {
  return `<span class="badge badge-${tone}">${dot ? '<span class="badge-dot"></span>' : ''}${esc(label)}</span>`;
}

export function stateBadge(state) {
  if (state === 'IN') return badge('IN LAB', 'green', true);
  if (state === 'OUT') return badge('OUT', 'amber', true);
  return badge('Not Checked In', 'slate');
}

export function statusBadge(status) {
  const s = String(status || '').toLowerCase();
  if (['active', 'completed', 'approved', 'submitted', 'present', 'resolved', 'closed'].includes(s)) return badge(status, 'green');
  if (['in progress', 'investigating', 'upcoming', 'issued', 'occupied', 'scheduled', 'available'].includes(s)) return badge(status, 'blue');
  if (['under review', 'pending', 'draft', 'open', 'medium', 'shortage'].includes(s)) return badge(status, 'amber');
  if (['blocked', 'rejected', 'critical', 'escalated', 'damaged', 'absent', 'cancelled', 'high'].includes(s)) return badge(status, 'red');
  return badge(status || '—', 'slate');
}

export function kpiCard({ label, value, meta = '', iconName = 'dashboard', tone = '' }) {
  return `
    <div class="kpi-card">
      <div class="kpi-top">
        <span class="kpi-label">${esc(label)}</span>
        <span class="kpi-icon ${tone}">${icon(iconName, 17)}</span>
      </div>
      <div class="kpi-value">${esc(value)}</div>
      ${meta ? `<div class="kpi-meta">${esc(meta)}</div>` : ''}
    </div>
  `;
}

/* ── Corbel UI Signature Components ───────────────────────────────────── */

export function deltaPill(text, down = false) {
  return `<span class="cb-delta ${down ? 'is-down' : ''}">${icon('arrowUp', 11)}${esc(text)}</span>`;
}

export function corbelMiniBars(values = [4, 7, 10]) {
  const max = Math.max(1, ...values);
  return `<span class="cb-minibars" aria-hidden="true">${values
    .map((v, i) => `<span class="cb-minibar-track"><span class="cb-minibar-fill ${i === values.length - 1 ? 'is-last' : ''}" style="height:${Math.max(18, Math.round((v / max) * 100))}%"></span></span>`)
    .join('')}</span>`;
}

export function corbelSpark(values = [4, 6, 5, 8, 7, 10, 9, 12]) {
  const pts = values.length > 1 ? values : [0, ...values];
  const lo = Math.min(...pts) * 0.85;
  const hi = Math.max(lo + 1, ...pts);
  const xy = pts.map((v, i) => [4 + i * (76 / (pts.length - 1)), 34 - ((v - lo) / (hi - lo)) * 28]);
  const line = xy.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`).join(' ');
  const end = xy[xy.length - 1];
  const gradId = `sp-${Math.random().toString(36).slice(2, 8)}`;
  return `
    <svg viewBox="0 0 84 40" class="cb-spark" aria-hidden="true">
      <defs>
        <linearGradient id="${gradId}" x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" style="stop-color:var(--cb-c1);stop-opacity:0.32" />
          <stop offset="1" style="stop-color:var(--cb-c1);stop-opacity:0" />
        </linearGradient>
      </defs>
      <path d="${line} L80 40 L4 40 Z" fill="url(#${gradId})" />
      <path d="${line}" fill="none" stroke="var(--cb-c1)" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" />
      <circle cx="${end[0].toFixed(1)}" cy="${end[1].toFixed(1)}" r="3.4" fill="var(--cb-surface)" stroke="var(--cb-c1)" stroke-width="2.2" />
    </svg>
  `;
}

export function corbelMiniRing(share = 0) {
  const pct = Math.max(0, Math.min(100, Math.round(share * 100)));
  const r = 17;
  const circ = 2 * Math.PI * r;
  const off = circ * (1 - pct / 100);
  return `
    <span class="cb-miniring" aria-hidden="true">
      <svg viewBox="0 0 44 44">
        <circle cx="22" cy="22" r="${r}" fill="none" stroke="var(--cb-well)" stroke-width="5" />
        <circle cx="22" cy="22" r="${r}" fill="none" stroke="var(--cb-c3)" stroke-width="5" stroke-linecap="round"
          stroke-dasharray="${circ.toFixed(2)}" stroke-dashoffset="${off.toFixed(2)}" transform="rotate(-90 22 22)" />
      </svg>
      <b>${pct}%</b>
    </span>
  `;
}

export function corbelEqualiser(values = [0.4, 0.55, 0.5, 0.72, 0.6, 0.78, 0.66, 0.88, 0.74, 0.94]) {
  return `<span class="cb-eq" aria-hidden="true">${values
    .map((v, i) => `<span class="cb-eq-track"><span class="cb-eq-fill ${i === values.length - 1 ? 'is-last' : ''}" style="height:${Math.max(18, Math.min(100, Math.round(v * 100)))}%"></span></span>`)
    .join('')}</span>`;
}

export function corbelKpiTile({ tone = 'sky', label, tip = '', value, delta = '', deltaDown = false, sub = '', more = '', nav = '', visual = '' }) {
  return `
    <article class="cb-tile cb-${tone}">
      <div class="cb-tile-head">
        <h2>${esc(label)}</h2>
        ${tip ? `<span class="cb-infodot" title="${esc(tip)}" aria-label="${esc(tip)}">${icon('info', 13)}</span>` : ''}
      </div>
      <div class="cb-tile-body">
        <div class="cb-tile-nums">
          <p class="cb-tile-val tabular">${esc(value)}</p>
          <p class="cb-tile-meta">${delta ? deltaPill(delta, deltaDown) : ''}<span>${esc(sub)}</span></p>
        </div>
        ${visual ? `<div class="cb-tile-vis">${visual}</div>` : ''}
      </div>
      ${more ? `<button type="button" class="cb-tile-more" ${nav ? `data-tile-nav="${esc(nav)}"` : ''}>${esc(more)} ${icon('arrowRight', 13)}</button>` : ''}
    </article>
  `;
}

export function corbelGauge({ score = 0, delta = '+0', title = 'Readiness Score', noteTitle = '', noteBody = '', actionLabel = '', actionNav = '' }) {
  const clamped = Math.max(0, Math.min(100, Math.round(score)));
  const ticks = 31;
  const lit = Math.round((clamped / 100) * (ticks - 1));
  const tickLines = Array.from({ length: ticks }, (_, i) => {
    const a = Math.PI - (i / (ticks - 1)) * Math.PI;
    const r1 = 104;
    const r2 = i % 5 === 0 ? 113 : 109;
    const x1 = 120 + r1 * Math.cos(a);
    const y1 = 125 - r1 * Math.sin(a);
    const x2 = 120 + r2 * Math.cos(a);
    const y2 = 125 - r2 * Math.sin(a);
    return `<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="var(--cb-primary)" stroke-width="2" stroke-linecap="round" opacity="${i <= lit ? '0.9' : '0.18'}" />`;
  }).join('');

  const arcLen = Math.PI * 90;
  const dashOff = arcLen * (1 - clamped / 100);
  const angle = Math.PI - (clamped / 100) * Math.PI;
  const kx = 120 + 90 * Math.cos(angle);
  const ky = 125 - 90 * Math.sin(angle);
  const gid = `gg-${Math.random().toString(36).slice(2, 8)}`;

  return `
    <div class="cb-ocean cb-gauge-card">
      <div class="cb-pane-head"><h2>${esc(title)}</h2></div>
      <div class="cb-gauge-wrap">
        <svg viewBox="0 0 240 138" class="cb-gauge-svg" role="img" aria-label="${esc(title)} ${clamped} of 100">
          <defs>
            <linearGradient id="${gid}" x1="0" x2="1" y1="0" y2="0">
              <stop offset="0" style="stop-color:var(--cb-c2)" />
              <stop offset="0.55" style="stop-color:var(--cb-c1)" />
              <stop offset="1" style="stop-color:var(--cb-c4)" />
            </linearGradient>
          </defs>
          ${tickLines}
          <path d="M30 125 A90 90 0 0 1 210 125" fill="none" stroke="var(--cb-well)" stroke-width="16" stroke-linecap="round" />
          <path d="M30 125 A90 90 0 0 1 210 125" fill="none" stroke="url(#${gid})" stroke-width="16" stroke-linecap="round"
            stroke-dasharray="${arcLen.toFixed(2)}" stroke-dashoffset="${dashOff.toFixed(2)}" />
          <circle cx="${kx.toFixed(1)}" cy="${ky.toFixed(1)}" r="10" fill="var(--cb-ocean)" stroke="var(--cb-primary)" stroke-width="3" />
          <circle cx="${kx.toFixed(1)}" cy="${ky.toFixed(1)}" r="4" fill="var(--cb-primary)" />
        </svg>
        <div class="cb-gauge-center">
          <p><b class="tabular">${clamped}</b>${delta ? `<span class="cb-delta">${esc(delta)}</span>` : ''}</p>
          <small>of 100 points</small>
        </div>
      </div>
      ${noteTitle ? `<div class="cb-gauge-note"><h3>${esc(noteTitle)}</h3><p>${esc(noteBody)}</p></div>` : ''}
      ${actionLabel ? `<button type="button" class="cb-gauge-cta" ${actionNav ? `data-tile-nav="${esc(actionNav)}"` : ''}>${esc(actionLabel)} ${icon('arrowRight', 14)}</button>` : ''}
    </div>
  `;
}

export function corbelHatchedBars({ title = 'Lab Capacity', subtitle = '', items = [], maxVal = 0 }) {
  const max = maxVal || Math.max(10, ...items.map((x) => x.max || x.value));
  const avg = items.length ? items.reduce((s, x) => s + x.value, 0) / items.length : 0;
  const avgPct = Math.min(92, Math.max(8, Math.round((avg / max) * 100)));

  return `
    <div class="cb-pane cb-bars-card">
      <div class="cb-pane-head">
        <div><h2>${esc(title)}</h2>${subtitle ? `<p class="cb-sub">${esc(subtitle)}</p>` : ''}</div>
        <div class="cb-bars-legend"><span class="cb-tag-soft">avg ${Math.round(avg)} seats</span></div>
      </div>
      <div class="cb-bars-plot">
        <div class="cb-bars-grid" aria-hidden="true">
          ${[1, 0.75, 0.5, 0.25, 0].map((f) => `<div class="cb-bars-gline"><span>${Math.round(max * f)}</span><i></i></div>`).join('')}
        </div>
        <div class="cb-bars-avg" style="bottom:calc(28px + (100% - 34px) * ${avgPct / 100})" aria-hidden="true"></div>
        <div class="cb-bars-cols" role="img" aria-label="${esc(title)} bar chart">
          ${items.map((it, idx) => {
            const capH = Math.max(10, Math.round(((it.max || max) / max) * 100));
            const usedH = Math.max(6, Math.round((it.value / max) * 100));
            const isHot = idx === items.reduce((bi, cur, j) => (cur.value > (items[bi]?.value ?? -1) ? j : bi), 0);
            return `
              <div class="cb-bar-col ${isHot ? 'is-active' : ''}" tabindex="0" title="${esc(`${it.label}: ${it.value}/${it.max} seats • ${it.inCount ?? 0} IN / ${it.outCount ?? 0} OUT`)}">
                <div class="cb-bar-tip">
                  <strong>${esc(it.label)}</strong>
                  <span>${it.value}/${it.max} seats</span>
                  <span>${it.inCount ?? 0} IN • ${it.outCount ?? 0} OUT</span>
                </div>
                <div class="cb-bar-slot">
                  <span class="cb-bar-cap cb-hatch-fc" style="height:${capH}%"></span>
                  <span class="cb-bar-fill ${isHot ? 'cb-lens' : 'cb-hatch'}" style="height:${usedH}%">
                    ${isHot ? '<i class="cb-lens-dot"></i>' : ''}
                  </span>
                </div>
                <span class="cb-bar-lbl">${esc(it.short || it.label)}</span>
              </div>
            `;
          }).join('')}
        </div>
      </div>
    </div>
  `;
}

export function corbelHeatmap({ title = 'Presence & Activity Rhythm', subtitle = '', days = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'], dayparts = ['12–8 AM', '8–12 PM', '12–4 PM', '4–12 AM'], matrix = [] }) {
  const flat = matrix.flat();
  const max = Math.max(1, ...flat);
  const lvl = (v) => (v <= 0 ? 0 : Math.min(4, Math.max(1, Math.ceil((v / max) * 4))));
  return `
    <div class="cb-pane">
      <div class="cb-pane-head">
        <div><h2>${esc(title)}</h2>${subtitle ? `<p class="cb-sub">${esc(subtitle)}</p>` : ''}</div>
        <div class="cb-heat-legend" aria-hidden="true"><span>Low</span>${[0, 1, 2, 3, 4].map((l) => `<i style="background:var(--cb-heat-${l})"></i>`).join('')}<span>Peak</span></div>
      </div>
      <div class="cb-heat-grid" role="img" aria-label="${esc(title)} heatmap">
        <span></span>
        ${days.map((d) => `<span class="cb-heat-day">${esc(d)}</span>`).join('')}
        ${matrix.map((row, r) => `
          <span class="cb-heat-part">${esc(dayparts[r] || '')}</span>
          ${row.map((v, c) => `<span class="cb-heat-cell" style="background:var(--cb-heat-${lvl(v)})" title="${esc(`${days[c]}, ${dayparts[r]}: ${v} activity`)}"></span>`).join('')}
        `).join('')}
      </div>
    </div>
  `;
}

export function corbelDonut({ title = 'Presence Split', total = 0, sub = 'Live participants', parts = [] }) {
  const safeTotal = Math.max(1, total);
  const r = 60;
  const circ = 2 * Math.PI * r;
  let offset = 0;
  const gap = 3.5;
  const topPart = parts.reduce((best, p) => (p.value > best.value ? p : best), parts[0] || { label: '—', value: 0 });
  const topPct = Math.round((topPart.value / safeTotal) * 100);

  return `
    <div class="cb-pane">
      <div class="cb-pane-head"><h2>${esc(title)}</h2></div>
      <div class="cb-donut-layout">
        <div class="cb-donut-info">
          <p class="cb-donut-total tabular">${esc(total)}</p>
          <p class="cb-sub">${esc(sub)}</p>
          <ul class="cb-donut-list">
            ${parts.map((p, i) => `
              <li>
                <span class="cb-donut-dot" style="background:${p.color || `var(--cb-c${i + 1})`}"></span>
                <span class="cb-donut-lbl">${esc(p.label)}</span>
                <b class="tabular">${esc(p.value)}</b>
              </li>
            `).join('')}
          </ul>
        </div>
        <div class="cb-donut-ring">
          <svg viewBox="0 0 160 160" role="img" aria-label="${esc(title)} breakdown">
            <circle cx="80" cy="80" r="${r}" fill="none" stroke="var(--cb-well)" stroke-width="20" />
            ${parts.map((p, i) => {
              const frac = p.value / safeTotal;
              const segLen = Math.max(0, circ * frac - gap);
              const dashOffset = -offset;
              offset += circ * frac;
              if (segLen <= 0.5) return '';
              return `<circle cx="80" cy="80" r="${r}" fill="none" stroke="${p.color || `var(--cb-c${i + 1})`}" stroke-width="20"
                stroke-dasharray="${segLen.toFixed(2)} ${circ.toFixed(2)}" stroke-dashoffset="${dashOffset.toFixed(2)}"
                transform="rotate(-90 80 80)" />`;
            }).join('')}
          </svg>
          <div class="cb-donut-center">
            <b class="tabular">${topPct}%</b>
            <small>${esc(topPart.label)}</small>
          </div>
        </div>
      </div>
    </div>
  `;
}

let lastModalTrigger = null;
function onModalEsc(e) {
  if (e.key === 'Escape') closeModal();
}

export function openModal({ title, bodyHtml, footerHtml = '', large = false, onMount }) {
  const root = document.getElementById('modal-root');
  const dialog = document.getElementById('modal-dialog');
  lastModalTrigger = document.activeElement instanceof HTMLElement ? document.activeElement : null;

  dialog.className = `modal${large ? ' modal-lg' : ''}`;
  dialog.innerHTML = `
    <div class="modal-head">
      <h2>${esc(title)}</h2>
      <button type="button" class="btn btn-ghost btn-sm" data-close-modal aria-label="Close modal">${icon('x', 18)}</button>
    </div>
    <div class="modal-body">${bodyHtml}</div>
    ${footerHtml ? `<div class="modal-foot">${footerHtml}</div>` : ''}
  `;
  root.hidden = false;
  document.body.style.overflow = 'hidden';
  root.querySelectorAll('[data-close-modal]').forEach((b) => {
    b.onclick = () => closeModal();
  });
  window.removeEventListener('keydown', onModalEsc);
  window.addEventListener('keydown', onModalEsc);
  dialog.focus();
  if (typeof onMount === 'function') onMount(dialog);
  return dialog;
}

export function closeModal() {
  const root = document.getElementById('modal-root');
  if (root && !root.hidden) {
    root.hidden = true;
    document.body.style.overflow = '';
    window.removeEventListener('keydown', onModalEsc);
    if (lastModalTrigger && document.contains(lastModalTrigger)) {
      lastModalTrigger.focus();
    }
    lastModalTrigger = null;
  }
}

export function confirmAction({ title, message, confirmLabel = 'Confirm', danger = false, onConfirm }) {
  openModal({
    title,
    bodyHtml: `<p style="color:var(--text-secondary);font-size:14px">${esc(message)}</p>`,
    footerHtml: `
      <button type="button" class="btn btn-secondary" data-close-modal>Cancel</button>
      <button type="button" class="btn ${danger ? 'btn-danger' : 'btn-primary'}" id="modal-confirm-btn">${esc(confirmLabel)}</button>
    `,
    onMount(d) {
      d.querySelector('#modal-confirm-btn').addEventListener('click', async () => {
        closeModal();
        await onConfirm();
      });
    },
  });
}

export function qrSvg(token, size = 148) {
  const grid = 21;
  let hash = 2166136261;
  for (let i = 0; i < token.length; i++) {
    hash ^= token.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const rand = (x, y) => {
    let h = hash ^ Math.imul(x + 11, 374761393) ^ Math.imul(y + 17, 668265263);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) % 2 === 0;
  };
  const inFinder = (x, y, ox, oy) => {
    const dx = x - ox;
    const dy = y - oy;
    if (dx < 0 || dy < 0 || dx > 6 || dy > 6) return null;
    if (dx === 0 || dx === 6 || dy === 0 || dy === 6) return true;
    if (dx >= 2 && dx <= 4 && dy >= 2 && dy <= 4) return true;
    return false;
  };
  let rects = '';
  for (let y = 0; y < grid; y++) {
    for (let x = 0; x < grid; x++) {
      let dark = inFinder(x, y, 0, 0);
      if (dark === null) dark = inFinder(x, y, grid - 7, 0);
      if (dark === null) dark = inFinder(x, y, 0, grid - 7);
      if (dark === null) {
        if ((x === 7 && y < 8) || (y === 7 && x < 8) || (x === grid - 8 && y < 8) || (y === 7 && x > grid - 9) || (y === grid - 8 && x < 8)) {
          dark = false;
        } else {
          dark = rand(x, y);
        }
      }
      if (dark) rects += `<rect x="${x + 1}" y="${y + 1}" width="1" height="1" fill="#14100b"/>`;
    }
  }
  return `<svg width="${size}" height="${size}" viewBox="0 0 ${grid + 2} ${grid + 2}" role="img" aria-label="QR credential ${esc(token)}" style="display:block;background:#fff">${rects}</svg>`;
}

export function barChart(items) {
  if (!items.length) return '';
  return `<div class="stack-sm">${items
    .map((it) => {
      const pct = it.max > 0 ? Math.min(100, Math.round((it.value / it.max) * 100)) : 0;
      const tone = pct >= 90 ? 'red' : pct >= 70 ? 'amber' : it.tone || '';
      return `
        <div>
          <div class="row-between" style="font-size:12.5px;margin-bottom:4px">
            <strong>${esc(it.label)}</strong>
            <span class="tabular" style="color:var(--text-muted)">${esc(it.rightLabel || `${it.value}/${it.max} (${pct}%)`)}</span>
          </div>
          <div class="progress ${tone}" role="progressbar" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100" aria-label="${esc(it.label)}">
            <span style="width:${pct}%"></span>
          </div>
        </div>
      `;
    })
    .join('')}</div>`;
}

/* ── Plan Upgrades: Debounce, Layout-Matched Skeletons & Empty States ──── */
export function debounce(fn, wait = 300) {
  let timer = null;
  return (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), wait);
  };
}

export function skeletonDashboard() {
  return `
    <div class="cb-skel-wrap" role="status" aria-label="Loading view">
      <div class="cb-skel-kpis">
        <div class="cb-skel cb-skel-tile"></div>
        <div class="cb-skel cb-skel-tile"></div>
        <div class="cb-skel cb-skel-tile"></div>
        <div class="cb-skel cb-skel-tile"></div>
      </div>
      <div class="cb-skel cb-skel-card">
        <div class="cb-skel-line" style="width:32%"></div>
        <div class="cb-skel-line" style="width:94%"></div>
        <div class="cb-skel-line" style="width:88%"></div>
        <div class="cb-skel-line" style="width:76%"></div>
        <div class="cb-skel-line" style="width:82%"></div>
      </div>
    </div>
  `;
}

export function emptyState({ title = 'No records yet', message = '', actionLabel = '', actionId = '' } = {}) {
  return `
    <div class="empty-state">
      <strong>${esc(title)}</strong>
      ${message ? `<p style="font-size:13px;color:var(--cb-muted);max-width:46ch">${esc(message)}</p>` : ''}
      ${actionLabel && actionId ? `<button type="button" class="btn btn-primary btn-sm" id="${esc(actionId)}">${esc(actionLabel)}</button>` : ''}
    </div>
  `;
}
