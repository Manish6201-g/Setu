import { api } from '../api.js';
import { esc, fmtIst, OFFICIAL_TRACKS } from '../state.js';
import { icon } from '../icons.js';
import { badge, toast } from '../components.js';

const DEMO_ACCOUNTS = [
  { label: 'Event Admin', desc: 'Command Centre & CSV Import', email: 'admin@shasthra.in', pw: 'Admin@2027' },
  { label: 'Coordinator (Lab 04)', desc: 'Lab-only IN/OUT & QR Desk', email: 'coord.lab04@shasthra.in', pw: 'Coord@2027' },
  { label: 'Judge', desc: 'Assigned Teams & 6×10 Rubric', email: 'judge.arjun@shasthra.in', pw: 'Judge@2027' },
  { label: 'Participant', desc: 'Assigned Venue Only • No Realtime', email: 'aarav@team.shasthra.in', pw: 'Part@2027' },
  { label: 'Check-in Desk', desc: 'Verify & Team-wise Allocation', email: 'checkin@shasthra.in', pw: 'Checkin@2027' },
];

export async function renderPublicLanding(container, { onOpenLogin }) {
  container.innerHTML = `<div style="padding:80px;text-align:center;color:var(--text-muted)">Loading SHASTRA 2027 portal…</div>`;
  let data = { event: null, schedule: [], announcements: [], stats: {} };
  try {
    data = await api('/api/v1/public/event');
  } catch {
    // fallback if API offline
  }
  const ev = data.event || {
    name: 'SHASTRA 2027',
    theme: 'Mind Over Weapon',
    organiser: 'CodeZen, CGC University Mohali',
    venue: 'CGC University Mohali, Landran, Punjab',
  };

  const tracks = (Array.isArray(data.tracks) && data.tracks.length ? data.tracks : OFFICIAL_TRACKS);

  container.innerHTML = `
    <header class="pub-nav">
      <div class="pub-nav-inner">
        <a href="#top" class="row" style="text-decoration:none;color:var(--gold-300);gap:10px">
          <img src="/assets/shastra-logo.jpg?v=2" alt="SHASTRA logo" class="brand-logo-img" />
          <span style="display:flex;flex-direction:column;line-height:1.15">
            <strong style="font-size:14px;letter-spacing:0.04em;color:var(--gold-300)">SHASTRA COMMAND</strong>
            <span style="font-size:11px;color:var(--text-muted)">by Code<span class="codezen-accent">Zen</span> • CGC University Mohali</span>
          </span>
        </a>
        <nav class="pub-links" aria-label="Primary">
          <a href="#tracks">Tracks</a>
          <a href="#schedule">Schedule</a>
          <a href="#architecture">Operations</a>
          <a href="#updates">Updates</a>
        </nav>
        <div class="row" style="gap:8px">
          <button type="button" class="btn btn-primary btn-sm" id="pub-login-btn">${icon('login', 15)} Portal Sign In</button>
        </div>
      </div>
    </header>

    <main id="main-content">
      <section class="hero" id="top">
        <div class="hero-inner">
          <div>
            <div class="hero-eyebrow">${icon('shield', 14)} ${esc(ev.organiser)} • Flagship 24-Hour Hackathon</div>
            <div class="hero-logo-wrap">
              <img src="/assets/shastra-logo.jpg?v=2" alt="SHASTRA — Mind Over Weapon, 24 Hour Hackathon by CodeZen" />
            </div>
            <h1 class="visually-hidden">${esc(ev.name)} — ${esc(ev.theme || 'Mind Over Weapon')}</h1>
            <p class="hero-lead">
              A focused event-operations platform for participants, teams, lab coordinators, judges,
              volunteers, and CodeZen leadership. Registrations occur on the external event website
              and enter SHASTRA COMMAND via validated admin CSV import.
            </p>
            <div class="row" style="gap:12px">
              <button type="button" class="btn btn-white btn-lg" id="hero-login-btn">Open Command Portal ${icon('arrowRight', 17)}</button>
            </div>
            <p style="margin-top:16px;font-size:12.5px;color:var(--gold-300)">
              ${icon('calendar', 14)} February 20–21, 2027 &nbsp;•&nbsp; ${icon('lab', 14)} ${esc(ev.venue)}
            </p>
          </div>
          <div class="hero-panel">
            <div class="row-between">
              <strong style="font-size:13px;letter-spacing:0.06em;text-transform:uppercase;color:var(--gold-300)">Event Operations Baseline</strong>
              ${badge('Live DB Sync', 'green', true)}
            </div>
            <div class="hero-stat-grid">
              <div class="hero-stat"><strong>1,000+</strong><span>Participant Target</span></div>
              <div class="hero-stat"><strong>24 hrs</strong><span>Continuous Build</span></div>
              <div class="hero-stat"><strong>${esc(data.stats?.teamsCount ?? 0)}</strong><span>Imported Teams</span></div>
              <div class="hero-stat"><strong>${esc(data.stats?.labsCount ?? 6)}</strong><span>Active Sample Labs</span></div>
            </div>
            <p style="margin-top:14px;font-size:11.5px;color:var(--text-secondary);line-height:1.45">
              Registration is managed externally. Admins import participants via CSV with duplicate
              detection keyed by external registration ID.
            </p>
          </div>
        </div>
      </section>

      <section class="pub-section" id="architecture">
        <div class="pub-section-head">
          <div class="kicker">Confirmed Operating Model</div>
          <h2>Four Role-Scoped Portals. Zero Clutter.</h2>
        </div>
        <div class="grid-3">
          ${[
            { ic: 'dashboard', title: 'Admin Command Centre', desc: 'Live check-in, CSV import, team-wise lab capacity, coordinator shifts, judge progress, volunteers, incidents & audit logs.' },
            { ic: 'movement', title: 'Lab-Only Movement', desc: 'Coordinators record participant IN/OUT strictly within their assigned lab shift. Zero campus-gate or GPS tracking.' },
            { ic: 'judge', title: 'Judge Evaluation Portal', desc: 'Team-level isolation with uniform rubric (max 10 marks per criterion, 60 total across every track), locked submissions & approved corrections.' },
            { ic: 'qr', title: 'Participant & Team Slip', desc: 'Imported registration profile, digital QR credential, assigned lab slip, project submission & event schedule.' },
            { ic: 'users', title: 'Volunteers & Incident Ops', desc: 'Shift-based volunteer attendance tracking, targeted live announcements, event schedule & incident escalation.' },
            { ic: 'cloud', title: 'AWS Free Tier Ready', desc: 'Ultra-light Node.js + SQLite/PostgreSQL backend designed for $0/mo EC2 t3.micro + S3/CloudFront deployment.' },
          ].map((f) => `
            <div class="card"><div class="card-body stack-sm">
              <div class="kpi-icon">${icon(f.ic, 19)}</div>
              <h3 style="font-size:15.5px">${esc(f.title)}</h3>
              <p style="color:var(--text-secondary);font-size:13px">${esc(f.desc)}</p>
            </div></div>
          `).join('')}
        </div>
      </section>

      <section class="pub-section" id="tracks" style="padding-top:12px">
        <div class="pub-section-head">
          <div class="kicker">Tracks & Themes</div>
          <h2>Build What Matters Most</h2>
        </div>
        <div class="grid-3">
          ${tracks.map((t, i) => `
            <div class="card"><div class="card-body stack-sm">
              ${badge(`Track ${t.number || i + 1}`, 'blue')}
              <h3 style="font-size:15px">${esc(t.name)}</h3>
              <p style="color:var(--text-secondary);font-size:13px">${esc(t.description || t.desc || '')}</p>
            </div></div>
          `).join('')}
        </div>
        <div class="winner-banner" style="margin-top:20px">
          <div class="winner-banner-head">
            <div>
              <div class="kicker" style="margin-bottom:4px">Awards & Winner Structure</div>
              <h3 style="font-size:18px">Winner in Every Track + Overall Top 3</h3>
              <p style="font-size:13px;color:var(--text-secondary);margin-top:4px">
                Every innovation track crowns its own champion alongside the grand overall podium across all 6 tracks.
              </p>
            </div>
            <div class="winner-pill-row">
              <span class="winner-pill gold">1st Overall</span>
              <span class="winner-pill silver">2nd Overall</span>
              <span class="winner-pill bronze">3rd Overall</span>
              <span class="winner-pill track">6 Track Winners</span>
            </div>
          </div>
        </div>
      </section>

      <section class="pub-section" id="schedule" style="padding-top:12px">
        <div class="grid-sidebar-split">
          <div class="card">
            <div class="card-header">
              <div>
                <h2 class="card-title">Event Schedule (IST)</h2>
                <p class="card-subtitle">All timestamps stored in UTC, displayed in Asia/Kolkata</p>
              </div>
              ${badge('24-Hour Run', 'navy')}
            </div>
            <div class="card-body timeline">
              ${(data.schedule || []).map((s) => `
                <div class="timeline-item">
                  <div class="timeline-time">${esc(s.day_label)}<br /><span style="color:var(--text-muted);font-weight:500">${esc(fmtIst(s.starts_at, false))}</span></div>
                  <div>
                    <div class="row" style="gap:8px"><strong>${esc(s.title)}</strong>${badge(s.category, 'slate')}</div>
                    <p style="font-size:12.5px;color:var(--text-secondary);margin-top:3px">${esc(s.description || '')}</p>
                    <p style="font-size:11.5px;color:var(--text-muted);margin-top:2px">${icon('lab', 12)} ${esc(s.venue)}</p>
                  </div>
                </div>
              `).join('') || '<p style="color:var(--text-muted)">Schedule coming soon.</p>'}
            </div>
          </div>

          <div class="card" id="updates">
            <div class="card-header">
              <div>
                <h2 class="card-title">Announcements</h2>
                <p class="card-subtitle">Official updates from CodeZen leadership</p>
              </div>
            </div>
            <div class="card-body stack-sm">
              ${(data.announcements || []).map((a) => `
                <div style="padding:12px;border:1px solid var(--border);border-radius:var(--radius-md);background:var(--bg-subtle)">
                  <div class="row-between" style="margin-bottom:4px">
                    <strong style="font-size:13px">${esc(a.title)}</strong>
                    ${a.priority === 'urgent' ? badge('Urgent', 'red') : a.priority === 'important' ? badge('Important', 'amber') : ''}
                  </div>
                  <p style="font-size:12.5px;color:var(--text-secondary)">${esc(a.message)}</p>
                  <p style="font-size:11px;color:var(--text-muted);margin-top:5px">${esc(fmtIst(a.created_at))}</p>
                </div>
              `).join('') || '<p style="color:var(--text-muted)">No announcements yet.</p>'}
            </div>
          </div>
        </div>
      </section>
    </main>

    <footer class="pub-footer">
      <div class="pub-footer-inner">
        <div>
          <strong style="color:var(--gold-300);font-size:14px">SHASTRA COMMAND • SHASTRA 2027</strong>
          <p style="color:var(--text-muted);margin-top:4px">Organised by Code<span class="codezen-accent">Zen</span>, CGC University Mohali • Reusable multi-edition platform (event_id isolated)</p>
        </div>
        <div style="color:var(--text-muted)">Mind Over Weapon • Built for reliable event operations & AWS Free Tier hosting</div>
      </div>
    </footer>
  `;

  container.querySelector('#pub-login-btn')?.addEventListener('click', onOpenLogin);
  container.querySelector('#hero-login-btn')?.addEventListener('click', onOpenLogin);
}

export function renderLoginPage(container, { onBack, onLoggedIn }) {
  container.innerHTML = `
    <div class="auth-page">
      <aside class="auth-aside">
        <div class="auth-logo-wrap">
          <img src="/assets/shastra-logo.jpg?v=2" alt="SHASTRA — Mind Over Weapon, by CodeZen" />
        </div>
        <div class="stack">
          <h1 style="font-size:30px;line-height:1.2;color:var(--gold-300)">Role-scoped access for every hackathon operator.</h1>
          <p style="color:#dfd1bc;font-size:14.5px;line-height:1.6">
            Every account uses strong salted password hashing, HttpOnly signed sessions, and backend-enforced
            RBAC with lab and team resource scopes. Coordinators only access their assigned lab; judges only
            see their assigned teams.
          </p>
        </div>
        <p style="font-size:12px;color:var(--text-muted)">by Code<span class="codezen-accent">Zen</span> • CGC University Mohali • All timestamps in UTC / IST</p>
      </aside>
      <main id="main-content" class="auth-main">
        <div class="card auth-card">
          <div class="row-between" style="margin-bottom:18px">
            <div>
              <h2 style="font-size:21px">Sign in to Portal</h2>
              <p style="font-size:13px;color:var(--text-muted);margin-top:2px">Use your individual SHASTRA account</p>
            </div>
            <button type="button" class="btn btn-ghost btn-sm" id="auth-back-btn">← Home</button>
          </div>
          <form id="login-form" class="stack-sm">
            <div class="field">
              <label for="login-email">Email address</label>
              <input id="login-email" name="email" type="email" class="input" autocomplete="email" required placeholder="you@shasthra.in" />
            </div>
            <div class="field">
              <label for="login-password">Password</label>
              <input id="login-password" name="password" type="password" class="input" autocomplete="current-password" required placeholder="Enter password" />
            </div>
            <div id="login-error" class="alert alert-red" hidden></div>
            <button type="submit" class="btn btn-primary btn-lg btn-block" id="login-submit-btn">Sign In</button>
          </form>

          <div style="margin-top:22px;padding-top:18px;border-top:1px solid var(--border)">
            <div class="row-between">
              <span style="font-size:11.5px;font-weight:700;text-transform:uppercase;letter-spacing:0.06em;color:var(--text-muted)">Quick Demo Accounts (Seeded)</span>
              ${badge('Preview', 'amber')}
            </div>
            <div class="demo-grid">
              ${DEMO_ACCOUNTS.map((a, i) => `
                <button type="button" class="demo-btn" data-demo="${i}">
                  <strong>${esc(a.label)}</strong>
                  <span>${esc(a.desc)}</span>
                </button>
              `).join('')}
            </div>
          </div>
        </div>
      </main>
    </div>
  `;

  container.querySelector('#auth-back-btn').addEventListener('click', onBack);
  const emailInput = container.querySelector('#login-email');
  const pwInput = container.querySelector('#login-password');
  const errBox = container.querySelector('#login-error');

  async function submitLogin(email, password) {
    errBox.hidden = true;
    const btn = container.querySelector('#login-submit-btn');
    btn.disabled = true;
    btn.textContent = 'Signing in…';
    try {
      const res = await api('/api/v1/auth/login', { method: 'POST', body: { email, password } });
      toast(`Welcome back, ${res.user.fullName}`, 'success');
      onLoggedIn(res.user);
    } catch (err) {
      errBox.textContent = err.message;
      errBox.hidden = false;
    } finally {
      btn.disabled = false;
      btn.textContent = 'Sign In';
    }
  }

  container.querySelector('#login-form').addEventListener('submit', (e) => {
    e.preventDefault();
    submitLogin(emailInput.value.trim(), pwInput.value);
  });
  container.querySelectorAll('[data-demo]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const acc = DEMO_ACCOUNTS[Number(btn.dataset.demo)];
      emailInput.value = acc.email;
      pwInput.value = acc.pw;
      submitLogin(acc.email, acc.pw);
    });
  });
}
