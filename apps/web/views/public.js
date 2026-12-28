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

const TRACK_ACCENTS = [
  { tone: 'gold', tag: 'AI & GEN-AI' },
  { tone: 'crimson', tag: 'SECURITY & WEB3' },
  { tone: 'blue', tag: 'IOT & CLIMATE' },
  { tone: 'emerald', tag: 'MEDTECH & IMPACT' },
  { tone: 'gold', tag: 'FINTECH & EDTECH' },
  { tone: 'blue', tag: 'OPEN TRACK' },
];

let activeScrollCleanup = null;

function mountScrollMotion(root) {
  if (activeScrollCleanup) {
    activeScrollCleanup();
    activeScrollCleanup = null;
  }
  const reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const reveals = Array.from(root.querySelectorAll('[data-3d-reveal]'));

  if (reduceMotion) {
    reveals.forEach((el) => el.classList.add('is-visible'));
    return;
  }

  // Smooth scroll-linked 3D perspective stage for Hero & Track Wall
  const heroStage = root.querySelector('[data-hero-3d]');
  const wallGrid = root.querySelector('[data-wall-3d]');
  const wallItems = Array.from(root.querySelectorAll('[data-wall-card]'));
  const ribbonA = root.querySelector('[data-marquee-tilt="a"]');
  const ribbonB = root.querySelector('[data-marquee-tilt="b"]');

  let rafId = 0;
  let active = true;

  const updateFrame = () => {
    rafId = 0;
    if (!active || !root.querySelector('.mq-landing')) {
      cleanup();
      return;
    }

    const vh = window.innerHeight || 800;
    const scrollY = window.scrollY || 0;

    // 1. Hero subtle 3D pullback as user scrolls down
    if (heroStage) {
      const hp = Math.min(1, Math.max(0, scrollY / (vh * 0.9)));
      const tiltX = hp * 10;
      const scale = 1 - hp * 0.055;
      const shiftY = hp * -26;
      heroStage.style.transform = `perspective(1200px) translate3d(0, ${shiftY.toFixed(1)}px, 0) rotateX(${tiltX.toFixed(2)}deg) scale(${scale.toFixed(3)})`;
      heroStage.style.opacity = String((1 - hp * 0.35).toFixed(3));
    }

    // 2. Dual marquee ribbons subtly counter-drift horizontally on scroll
    if (ribbonA) {
      ribbonA.style.transform = `rotate(-1.6deg) translate3d(${Math.min(120, scrollY * -0.09).toFixed(1)}px, 0, 0)`;
    }
    if (ribbonB) {
      ribbonB.style.transform = `rotate(1.1deg) translate3d(${Math.max(-120, scrollY * 0.075 - 40).toFixed(1)}px, 0, 0)`;
    }

    // 3. Signature 3D Track Wall: straightens from angled perspective wall into flat crisp grid on scroll
    if (wallGrid) {
      const rect = wallGrid.getBoundingClientRect();
      // progress 0 when wall enters bottom, 0.5 centered, 1 past top
      const raw = (vh - rect.top) / (vh + rect.height * 0.7);
      const p = Math.min(1, Math.max(0, raw));
      const centered = 0.5 - p; // +0.5 entering, 0 center, -0.5 exiting
      const rotX = Math.max(-16, Math.min(20, centered * 32));
      const rotY = Math.max(-10, Math.min(10, centered * -10));
      const tz = -Math.abs(centered) * 70;
      wallGrid.style.transform = `perspective(1300px) translateZ(${tz.toFixed(1)}px) rotateX(${rotX.toFixed(2)}deg) rotateY(${rotY.toFixed(2)}deg)`;

      // Individual staggered column depth inside the 3D wall
      wallItems.forEach((card, i) => {
        const col = i % 3;
        const depthShift = (col - 1) * centered * 24;
        const yDrift = (col === 1 ? -1 : 1) * centered * 26;
        card.style.setProperty('--wall-y', `${yDrift.toFixed(1)}px`);
        card.style.setProperty('--wall-z', `${depthShift.toFixed(1)}px`);
      });
    }
  };

  const onScroll = () => {
    if (!rafId) rafId = window.requestAnimationFrame(updateFrame);
  };

  // Interactive 3D pointer-tilt on Track cards (desktop mouse only)
  const pointerCleanups = [];
  wallItems.forEach((card) => {
    const onMove = (e) => {
      if (e.pointerType !== 'mouse') return;
      const r = card.getBoundingClientRect();
      const px = (e.clientX - r.left) / r.width - 0.5;
      const py = (e.clientY - r.top) / r.height - 0.5;
      card.style.setProperty('--rx', `${(-py * 10).toFixed(2)}deg`);
      card.style.setProperty('--ry', `${(px * 12).toFixed(2)}deg`);
      card.style.setProperty('--gx', `${((px + 0.5) * 100).toFixed(1)}%`);
      card.style.setProperty('--gy', `${((py + 0.5) * 100).toFixed(1)}%`);
    };
    const onLeave = () => {
      card.style.setProperty('--rx', '0deg');
      card.style.setProperty('--ry', '0deg');
    };
    card.addEventListener('pointermove', onMove);
    card.addEventListener('pointerleave', onLeave);
    pointerCleanups.push(() => {
      card.removeEventListener('pointermove', onMove);
      card.removeEventListener('pointerleave', onLeave);
    });
  });

  // 3D scroll reveal observer for bento cards, schedule & closing CTA
  const io = new IntersectionObserver(
    (entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) {
          entry.target.classList.add('is-visible');
          io.unobserve(entry.target);
        }
      });
    },
    { threshold: 0.14, rootMargin: '0px 0px -40px 0px' }
  );
  reveals.forEach((el) => io.observe(el));

  function cleanup() {
    active = false;
    if (rafId) window.cancelAnimationFrame(rafId);
    window.removeEventListener('scroll', onScroll);
    window.removeEventListener('resize', onScroll);
    io.disconnect();
    pointerCleanups.forEach((fn) => fn());
  }

  window.addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener('resize', onScroll, { passive: true });
  updateFrame();
  activeScrollCleanup = cleanup;
}

function marqueeStrip(items, className = '') {
  const chunk = items
    .map((label) => `<span class="mq-item">${esc(label)}</span><span class="mq-sep" aria-hidden="true">✦</span>`)
    .join('');
  return `
    <div class="mq-track ${className}">
      <div class="mq-group">${chunk}</div>
      <div class="mq-group" aria-hidden="true">${chunk}</div>
    </div>
  `;
}

export async function renderPublicLanding(container, { onOpenLogin }) {
  container.innerHTML = `<div style="padding:80px;text-align:center;color:var(--cb-muted)">Loading SHASTRA 2027 portal…</div>`;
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

  const tracks = Array.isArray(data.tracks) && data.tracks.length ? data.tracks : OFFICIAL_TRACKS;
  const teamsCount = data.stats?.teamsCount ?? 0;
  const labsCount = data.stats?.labsCount ?? 6;

  const goldRibbonItems = [
    'SHASTRA 2027',
    'MIND OVER WEAPON',
    '24-HOUR HACKATHON',
    '6 OFFICIAL TRACKS',
    'CODEZEN',
    'CGC UNIVERSITY MOHALI',
  ];

  const strokeRibbonItems = tracks.map((t) => t.name.toUpperCase());

  container.innerHTML = `
    <div class="mq-landing">
      <div class="mq-grain" aria-hidden="true"></div>
      <div class="mq-aurora" aria-hidden="true"><i></i><i></i><i></i></div>

      <header class="mq-nav">
        <div class="mq-nav-inner">
          <a href="#top" class="mq-brand">
            <img src="/assets/shastra-logo.jpg?v=2" alt="SHASTRA logo" class="brand-logo-img" />
            <span>
              <strong>SHASTRA 2027</strong>
              <small>by Code<em class="codezen-accent">Zen</em></small>
            </span>
          </a>
          <nav class="mq-links" aria-label="Primary">
            <a href="#wall">3D Tracks</a>
            <a href="#architecture">Operations</a>
            <a href="#schedule">Schedule</a>
            <a href="#updates">Updates</a>
          </nav>
          <button type="button" class="mq-cta-sm" id="pub-login-btn">
            ${icon('login', 14)} Portal Sign In
          </button>
        </div>
      </header>

      <main id="main-content">
        <!-- 1. EDITORIAL HERO WITH 3D SCROLL DEPTH -->
        <section class="mq-hero" id="top">
          <div class="mq-hero-stage" data-hero-3d>
            <div class="mq-eyebrow">
              <span class="mq-live-dot" aria-hidden="true"></span>
              ${esc(ev.organiser)} &nbsp;•&nbsp; FEB 20–21, 2027
            </div>

            <div class="mq-hero-logo">
              <img src="/assets/shastra-logo.jpg?v=2" alt="SHASTRA — Mind Over Weapon, 24 Hour Hackathon by CodeZen" />
            </div>

            <h1 class="mq-display">
              <span>MIND OVER</span>
              <span class="mq-display-italic">Weapon.</span>
            </h1>

            <p class="mq-hero-sub">
              A 24-hour flagship hackathon built for sharp minds, real-time lab operations,
              uniform <strong>6×10</strong> judging, and <strong>1,000+</strong> builders at ${esc(ev.venue)}.
            </p>

            <div class="mq-hero-actions">
              <button type="button" class="mq-btn-gold" id="hero-login-btn">
                Open Command Portal ${icon('arrowRight', 17)}
              </button>
              <a href="#wall" class="mq-btn-ghost">
                Explore 6 Tracks ↓
              </a>
            </div>

            <div class="mq-stat-dock" role="region" aria-label="Event Operations Baseline">
              <div class="mq-stat-cell">
                <strong>1,000+</strong>
                <span>Participant Target</span>
              </div>
              <div class="mq-stat-cell">
                <strong>24 HRS</strong>
                <span>Continuous Build</span>
              </div>
              <div class="mq-stat-cell">
                <strong>${esc(teamsCount)}</strong>
                <span>Imported Teams</span>
              </div>
              <div class="mq-stat-cell">
                <strong>${esc(labsCount)}</strong>
                <span>Active Labs</span>
              </div>
              <div class="mq-stat-status">
                <span class="mq-live-dot" aria-hidden="true"></span>
                <span>Live DB Sync</span>
              </div>
            </div>
          </div>

          <a href="#marquee-band" class="mq-scroll-cue" aria-label="Scroll to explore">
            <span>SCROLL</span>
            <i></i>
          </a>
        </section>

        <!-- 2. DUAL OPPOSITE-DIRECTION KINETIC MARQUEE BANDS -->
        <section class="mq-bands" id="marquee-band" aria-label="Event highlights marquee">
          <div class="mq-ribbon mq-ribbon-gold" data-marquee-tilt="a">
            ${marqueeStrip(goldRibbonItems)}
          </div>
          <div class="mq-ribbon mq-ribbon-stroke" data-marquee-tilt="b">
            ${marqueeStrip(strokeRibbonItems, 'is-reverse')}
          </div>
        </section>

        <!-- 3. SIGNATURE 3D SCROLL WALL — 6 OFFICIAL TRACKS -->
        <section class="mq-section mq-wall-section" id="wall">
          <div class="mq-section-head" data-3d-reveal>
            <div class="mq-kicker"><span>01</span> Tracks &amp; Themes • 3D Showcase</div>
            <h2 class="mq-h2">
              Six arenas.<br />
              <em>One standard of excellence.</em>
            </h2>
            <p class="mq-section-lead">
              Scroll through the tilted track wall or hover any card to inspect the six official innovation themes.
              Every track crowns its own champion alongside the grand overall top three.
            </p>
          </div>

          <div class="wall3d-stage" id="tracks">
            <div class="wall3d-grid" data-wall-3d>
              ${tracks.map((t, i) => {
                const num = String(t.number || i + 1).padStart(2, '0');
                const meta = TRACK_ACCENTS[i % TRACK_ACCENTS.length];
                return `
                  <article class="wall3d-card tone-${meta.tone}" data-wall-card tabindex="0">
                    <div class="wall3d-glow" aria-hidden="true"></div>
                    <div class="wall3d-card-top">
                      <span class="wall3d-tag">${esc(meta.tag)}</span>
                      <span class="wall3d-num" aria-hidden="true">${num}</span>
                    </div>
                    <div class="wall3d-card-body">
                      <h3>${esc(t.name)}</h3>
                      <p>${esc(t.description || t.desc || '')}</p>
                    </div>
                    <div class="wall3d-card-foot">
                      <span>Track ${t.number || i + 1} Winner</span>
                      <span class="wall3d-score">6×10 Rubric</span>
                    </div>
                  </article>
                `;
              }).join('')}
            </div>
          </div>

          <div class="mq-awards-strip" data-3d-reveal>
            <div class="mq-awards-copy">
              <div class="mq-kicker" style="margin-bottom:6px"><span>02</span> Awards &amp; Podium</div>
              <h3>Winner in Every Track + Overall Top 3</h3>
              <p>Grand podium across all 6 tracks, evaluated uniformly out of <strong>60 marks</strong> (6 criteria × 10 max each).</p>
            </div>
            <div class="winner-pill-row">
              <span class="winner-pill gold">1st Overall</span>
              <span class="winner-pill silver">2nd Overall</span>
              <span class="winner-pill bronze">3rd Overall</span>
              <span class="winner-pill track">6 Track Winners</span>
            </div>
          </div>
        </section>

        <!-- 4. OPERATIONS BENTO WITH 3D SCROLL REVEAL -->
        <section class="mq-section" id="architecture">
          <div class="mq-section-head" data-3d-reveal>
            <div class="mq-kicker"><span>03</span> Operating Architecture</div>
            <h2 class="mq-h2">
              Four role-scoped portals.<br />
              <em>Zero clutter.</em>
            </h2>
          </div>

          <div class="mq-bento">
            ${[
              { num: '01', ic: 'dashboard', span: 'is-wide', title: 'Admin Command Centre', desc: 'Live check-in, idempotent CSV import, team-wise lab capacity, coordinator shifts, judge progress, volunteers, incidents & append-only audit logs.' },
              { num: '02', ic: 'movement', span: '', title: 'Lab-Only Movement', desc: 'Coordinators record participant IN/OUT strictly inside their assigned lab shift. Zero campus-gate or GPS tracking.' },
              { num: '03', ic: 'judge', span: '', title: 'Judge Evaluation Portal', desc: 'Team-level isolation with uniform 6×10 = 60 rubric across every track, locked submissions & approved correction trail.' },
              { num: '04', ic: 'qr', span: '', title: 'Participant My Venue Slip', desc: 'Strict venue-only access with manual refresh & 30-second cache — built to stay fast during Opening Ceremony spikes.' },
              { num: '05', ic: 'users', span: '', title: 'Volunteers & Live Ops', desc: 'Standalone shift-based volunteer attendance, priority announcements, schedule control & incident escalation.' },
              { num: '06', ic: 'cloud', span: 'is-wide', title: 'Zero-Card Cloud Stack', desc: 'Edge CDN frontend on Vercel, Node.js API & staff SSE on Render, and pooled PostgreSQL on Supabase (ap-south-1 Mumbai) with strict RLS lockdown.' },
            ].map((f, idx) => `
              <article class="mq-bento-card ${f.span}" data-3d-reveal style="--reveal-delay:${idx * 55}ms">
                <div class="mq-bento-top">
                  <span class="mq-bento-ic">${icon(f.ic, 19)}</span>
                  <span class="mq-bento-idx">${f.num}</span>
                </div>
                <h3>${esc(f.title)}</h3>
                <p>${esc(f.desc)}</p>
              </article>
            `).join('')}
          </div>
        </section>

        <!-- 5. SCHEDULE TIMELINE & LIVE ANNOUNCEMENTS -->
        <section class="mq-section" id="schedule">
          <div class="mq-section-head" data-3d-reveal>
            <div class="mq-kicker"><span>04</span> Run of Show • IST</div>
            <h2 class="mq-h2">
              24 hours,<br />
              <em>choreographed.</em>
            </h2>
          </div>

          <div class="mq-split">
            <div class="mq-panel" data-3d-reveal>
              <div class="mq-panel-head">
                <div>
                  <h3>Event Schedule</h3>
                  <p>Stored in UTC, displayed in Asia/Kolkata</p>
                </div>
                ${badge('24-Hour Run', 'navy')}
              </div>
              <div class="timeline mq-timeline">
                ${(data.schedule || []).map((s) => `
                  <div class="timeline-item">
                    <div class="timeline-time">${esc(s.day_label)}<br /><span style="color:var(--cb-faint);font-weight:500">${esc(fmtIst(s.starts_at, false))}</span></div>
                    <div>
                      <div class="row" style="gap:8px;flex-wrap:wrap"><strong>${esc(s.title)}</strong>${badge(s.category, 'slate')}</div>
                      <p style="font-size:12.5px;color:var(--cb-muted);margin-top:4px">${esc(s.description || '')}</p>
                      <p style="font-size:11.5px;color:var(--cb-faint);margin-top:4px">${icon('lab', 12)} ${esc(s.venue)}</p>
                    </div>
                  </div>
                `).join('') || '<p style="color:var(--cb-muted)">Schedule coming soon.</p>'}
              </div>
            </div>

            <div class="mq-panel" id="updates" data-3d-reveal style="--reveal-delay:90ms">
              <div class="mq-panel-head">
                <div>
                  <h3>Announcements</h3>
                  <p>Official updates from CodeZen leadership</p>
                </div>
                <span class="mq-pill-live"><span class="mq-live-dot" aria-hidden="true"></span> Live</span>
              </div>
              <div class="stack-sm">
                ${(data.announcements || []).map((a) => `
                  <div class="mq-notice">
                    <div class="row-between" style="margin-bottom:5px;gap:8px">
                      <strong style="font-size:13.5px">${esc(a.title)}</strong>
                      ${a.priority === 'urgent' ? badge('Urgent', 'red') : a.priority === 'important' ? badge('Important', 'amber') : ''}
                    </div>
                    <p style="font-size:12.5px;color:var(--cb-muted)">${esc(a.message)}</p>
                    <p style="font-size:11px;color:var(--cb-faint);margin-top:6px">${esc(fmtIst(a.created_at))}</p>
                  </div>
                `).join('') || '<p style="color:var(--cb-muted)">No announcements yet.</p>'}
              </div>
            </div>
          </div>
        </section>

        <!-- 6. MASSIVE CLOSING KINETIC CTA -->
        <section class="mq-finale" data-3d-reveal>
          <div class="mq-finale-kicker">FEBRUARY 20–21, 2027 • CGC UNIVERSITY MOHALI</div>
          <h2 class="mq-finale-title">
            <span class="mq-stroke">READY TO</span>
            <span class="mq-gold-text">BUILD?</span>
          </h2>
          <p>
            Registration runs externally. Imported participants, coordinators, judges, and CodeZen leadership sign in below.
          </p>
          <button type="button" class="mq-btn-gold mq-btn-xl" id="finale-login-btn">
            Open Command Portal ${icon('arrowRight', 18)}
          </button>
        </section>
      </main>

      <footer class="mq-footer">
        <div class="mq-footer-inner">
          <div>
            <strong>SHASTRA COMMAND • SHASTRA 2027</strong>
            <p>Organised by Code<span class="codezen-accent">Zen</span>, CGC University Mohali • Multi-edition event platform</p>
          </div>
          <div class="mq-footer-meta">Mind Over Weapon &nbsp;•&nbsp; Vercel + Render + Supabase</div>
        </div>
      </footer>
    </div>
  `;

  container.querySelector('#pub-login-btn')?.addEventListener('click', onOpenLogin);
  container.querySelector('#hero-login-btn')?.addEventListener('click', onOpenLogin);
  container.querySelector('#finale-login-btn')?.addEventListener('click', onOpenLogin);
  mountScrollMotion(container);
}

export function renderLoginPage(container, { onBack, onLoggedIn }) {
  if (activeScrollCleanup) {
    activeScrollCleanup();
    activeScrollCleanup = null;
  }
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
