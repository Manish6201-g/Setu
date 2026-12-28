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

const JOURNEY_STEPS = [
  {
    n: 1,
    label: 'External Registration',
    title: 'Register externally & get imported',
    desc: 'Participants register on the official event website. CodeZen admins import the validated CSV into SHASTRA COMMAND with duplicate detection keyed by registration ID and automatic QR credential generation.',
    meta: 'Zero public self-registration • Idempotent CSV import',
  },
  {
    n: 2,
    label: 'Check-in & QR Desk',
    title: 'Verify identity in seconds',
    desc: 'At arrival, the Check-in Desk verifies each team and scans or matches QR tokens. Status updates sync instantaneously to the Command Centre across live staff dashboards.',
    meta: 'Individual QR credential • Timestamped UTC / IST',
  },
  {
    n: 3,
    label: 'Lab Allocation',
    title: 'Team-wise seats with zero overbooking',
    desc: 'Every active team member is assigned to a single lab inside a strict atomic database transaction — preventing capacity overruns and keeping full allocation history.',
    meta: 'Strict lab capacity • Participant sees My Venue only',
  },
  {
    n: 4,
    label: '24h Build & Ops',
    title: 'Lab-only movement & real-time ops',
    desc: 'Lab coordinators manage IN/OUT movement strictly inside their assigned shift with zero campus-gate or GPS tracking. Announcements, schedules, volunteers, and incidents stay live for staff.',
    meta: 'Shift-scoped coordinators • Append-only movement logs',
  },
  {
    n: 5,
    label: 'Judging & Podium',
    title: '6×10 uniform rubric & winners',
    desc: 'Judges evaluate only their assigned teams using 6 criteria × 10 max marks = 60 total across every track. Submissions lock cleanly and crown 6 Track Winners plus 1st, 2nd, and 3rd Overall.',
    meta: 'Judge isolation • Approved correction trail',
  },
];

const HIGHLIGHTS = [
  {
    quote: 'Every innovation track crowns its own champion — plus 1st, 2nd & 3rd Overall winners across the entire 24-hour hackathon.',
    by: 'Winner Structure',
    role: '6 Track Winners + Overall Top 3',
  },
  {
    quote: 'Uniform scoring across all 6 tracks: 6 judging criteria capped at 10 marks each (60 total). Final submissions lock with full audit history.',
    by: 'Evaluation Standard',
    role: 'Isolated Judge Portal',
  },
  {
    quote: 'Participants open a calm, venue-only slip with manual refresh backed by a 30-second cache — built to absorb Opening Ceremony spikes.',
    by: 'Scale & Privacy',
    role: 'My Venue • Zero Realtime Load',
  },
  {
    quote: 'Static edge delivery on Vercel, Node.js API & staff SSE on Render, and pooled PostgreSQL on Supabase (ap-south-1 Mumbai).',
    by: 'Cloud Architecture',
    role: 'Zero-Card Production Stack',
  },
];

const FAQ_ITEMS = [
  {
    q: 'How do participants register for SHASTRA 2027?',
    a: 'Registration happens on the external event website. Once confirmed, CodeZen admins import participant records via validated CSV directly into SHASTRA COMMAND and assign individual QR credentials.',
  },
  {
    q: 'How are winners selected across the 6 tracks?',
    a: 'Every track has its own Track Winner (6 Track Winners total), and the highest-scoring teams across all tracks also win 1st, 2nd, and 3rd Overall.',
  },
  {
    q: 'What is the judging rubric for SHASTRA 2027?',
    a: 'All 6 tracks share the exact same rubric: 6 criteria with a maximum of 10 marks each, totaling 60 marks. Judges only see their assigned teams and cannot view other judges’ scores.',
  },
  {
    q: 'What can participants see inside the portal?',
    a: 'Participant accounts have strict venue-only access (My Venue) with manual refresh — keeping private admin, team movement, judge, and marks data completely isolated.',
  },
  {
    q: 'How does lab IN/OUT movement tracking work?',
    a: 'Movement is tracked strictly inside each team’s assigned lab by its active shift coordinator. There is no campus-gate or GPS tracking.',
  },
  {
    q: 'Where can staff get login credentials?',
    a: 'Super Admins issue individual role-scoped accounts for Presidents, Check-in Coordinators, Lab Coordinators, and Judges. All sessions use salted scrypt hashes and HttpOnly cookies.',
  },
];

let activeCleanup = null;

function teardownLanding() {
  if (activeCleanup) {
    activeCleanup();
    activeCleanup = null;
  }
}

function initHalftoneCanvas(canvas, reduced) {
  if (!canvas) return () => {};
  const ctx = canvas.getContext('2d');
  if (!ctx) return () => {};
  let raf = 0;
  let scrollP = 0;
  let w = 0;
  let h = 0;

  const resize = () => {
    const rect = canvas.parentElement.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    w = Math.max(1, rect.width);
    h = Math.max(1, rect.height);
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    draw();
  };

  const draw = () => {
    ctx.clearRect(0, 0, w, h);
    const gap = 16;
    const cols = Math.ceil(w / gap) + 1;
    const rows = Math.ceil(h / gap) + 1;
    const cx = w * (0.28 + Math.sin(scrollP * 2.2) * 0.14);
    const cy = h * (0.48 + Math.cos(scrollP * 1.8) * 0.12);
    const cx2 = w * (0.76 - Math.sin(scrollP * 1.7) * 0.12);
    const cy2 = h * 0.34;
    ctx.fillStyle = '#c8cbd8';

    for (let r = 0; r < rows; r++) {
      const y = r * gap;
      for (let c = 0; c < cols; c++) {
        const x = c * gap;
        const d1 = Math.hypot(x - cx, y - cy);
        const d2 = Math.hypot(x - cx2, y - cy2);
        const wave = Math.max(0, 1 - d1 / (w * 0.42)) + Math.max(0, 0.8 - d2 / (w * 0.36));
        const pulse = reduced ? 0 : Math.sin(x * 0.015 + y * 0.012 + scrollP * 6) * 0.22;
        const radius = Math.max(0.7, Math.min(4.6, (wave * 2.6 + pulse) * 1.05));
        if (wave + pulse < 0.16) continue;
        ctx.globalAlpha = Math.min(0.68, 0.18 + wave * 0.36);
        ctx.beginPath();
        ctx.arc(x, y, radius, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.globalAlpha = 1;
  };

  const onScroll = () => {
    if (reduced || raf) return;
    raf = requestAnimationFrame(() => {
      raf = 0;
      const rect = canvas.parentElement.getBoundingClientRect();
      const vh = window.innerHeight || 800;
      scrollP = Math.min(1.5, Math.max(-0.5, (vh - rect.top) / (vh + rect.height)));
      draw();
    });
  };

  resize();
  window.addEventListener('resize', resize, { passive: true });
  window.addEventListener('scroll', onScroll, { passive: true });
  return () => {
    if (raf) cancelAnimationFrame(raf);
    window.removeEventListener('resize', resize);
    window.removeEventListener('scroll', onScroll);
  };
}

function mountLandingInteractions(root, { tracks, onOpenLogin }) {
  teardownLanding();
  const reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const cleanups = [];

  // 1. Halftone dot-matrix canvas (mirrors reference .rl dot field)
  const dotCanvas = root.querySelector('[data-dot-canvas]');
  cleanups.push(initHalftoneCanvas(dotCanvas, reduced));

  // 2. Scroll-linked hero fade/drift & tilted 3D highlight card
  const heroCopy = root.querySelector('[data-fd-hero]');
  const tiltCard = root.querySelector('[data-fd-tilt]');
  const bottomDock = root.querySelector('[data-fd-dock]');
  const darkCurtain = root.querySelector('[data-fd-curtain]');
  const floatingCols = Array.from(root.querySelectorAll('[data-float-col]'));

  let raf = 0;
  const updateScroll = () => {
    raf = 0;
    if (!root.querySelector('.fd-landing')) {
      teardownLanding();
      return;
    }
    const y = window.scrollY || 0;
    const vh = window.innerHeight || 800;

    if (!reduced && heroCopy) {
      const p = Math.min(1, y / (vh * 0.85));
      heroCopy.style.transform = `translate3d(0, ${(-p * 34).toFixed(1)}px, 0) scale(${(1 - p * 0.04).toFixed(3)})`;
      heroCopy.style.opacity = String(Math.max(0.15, 1 - p * 0.72).toFixed(3));
    }

    if (!reduced && tiltCard) {
      const r = tiltCard.getBoundingClientRect();
      const mid = (vh * 0.5 - (r.top + r.height * 0.5)) / vh;
      const rx = Math.max(-10, Math.min(12, mid * 14));
      const ry = Math.max(-12, Math.min(12, 8 - mid * 8));
      tiltCard.style.transform = `perspective(1100px) rotateX(${rx.toFixed(2)}deg) rotateY(${ry.toFixed(2)}deg) rotateZ(-2.2deg)`;
    }

    // 3D parallax columns in the dark closing curtain
    if (!reduced && darkCurtain && floatingCols.length) {
      const cr = darkCurtain.getBoundingClientRect();
      const p = Math.min(1.2, Math.max(-0.2, (vh - cr.top) / (vh + cr.height)));
      floatingCols.forEach((col, i) => {
        const dir = i % 2 === 0 ? -1 : 1;
        const shift = (p - 0.5) * dir * (58 + i * 14);
        col.style.transform = `translate3d(0, ${shift.toFixed(1)}px, 0)`;
      });
    }

    // Hide floating bottom dock cleanly once the dark finale curtain enters view
    if (bottomDock && darkCurtain) {
      const cr = darkCurtain.getBoundingClientRect();
      const nearEnd = cr.top < vh * 0.88;
      bottomDock.classList.toggle('is-dimmed', nearEnd);
    }
  };

  const onScroll = () => {
    if (!raf) raf = requestAnimationFrame(updateScroll);
  };
  window.addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener('resize', onScroll, { passive: true });
  cleanups.push(() => {
    if (raf) cancelAnimationFrame(raf);
    window.removeEventListener('scroll', onScroll);
    window.removeEventListener('resize', onScroll);
  });
  updateScroll();

  // 3. Soft reveal observer
  const reveals = Array.from(root.querySelectorAll('[data-fd-reveal]'));
  if (reduced) {
    reveals.forEach((el) => el.classList.add('is-in'));
  } else {
    const io = new IntersectionObserver(
      (entries) => {
        entries.forEach((e) => {
          if (e.isIntersecting) {
            e.target.classList.add('is-in');
            io.unobserve(e.target);
          }
        });
      },
      { threshold: 0.12, rootMargin: '0px 0px -30px 0px' }
    );
    reveals.forEach((el) => io.observe(el));
    cleanups.push(() => io.disconnect());
  }

  // 4. Highlights carousel (1 of 4)
  let hIdx = 0;
  const hQuote = root.querySelector('[data-hl-quote]');
  const hBy = root.querySelector('[data-hl-by]');
  const hRole = root.querySelector('[data-hl-role]');
  const hCount = root.querySelector('[data-hl-count]');
  const renderHl = () => {
    const item = HIGHLIGHTS[hIdx];
    if (hQuote) hQuote.textContent = `“${item.quote}”`;
    if (hBy) hBy.textContent = item.by;
    if (hRole) hRole.textContent = item.role;
    if (hCount) hCount.textContent = `${hIdx + 1} of ${HIGHLIGHTS.length}`;
  };
  root.querySelector('[data-hl-prev]')?.addEventListener('click', () => {
    hIdx = (hIdx - 1 + HIGHLIGHTS.length) % HIGHLIGHTS.length;
    renderHl();
  });
  root.querySelector('[data-hl-next]')?.addEventListener('click', () => {
    hIdx = (hIdx + 1) % HIGHLIGHTS.length;
    renderHl();
  });

  // 5. Interactive 5-Step Ruler
  const rulerBtns = Array.from(root.querySelectorAll('[data-step-btn]'));
  const stepNum = root.querySelector('[data-step-num]');
  const stepTitle = root.querySelector('[data-step-title]');
  const stepDesc = root.querySelector('[data-step-desc]');
  const stepMeta = root.querySelector('[data-step-meta]');
  rulerBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      const idx = Number(btn.dataset.stepBtn);
      const step = JOURNEY_STEPS[idx];
      if (!step) return;
      rulerBtns.forEach((b, i) => {
        b.classList.toggle('is-active', i === idx);
        b.setAttribute('aria-pressed', i === idx ? 'true' : 'false');
      });
      if (stepNum) stepNum.textContent = `0${step.n} / 0${JOURNEY_STEPS.length}`;
      if (stepTitle) stepTitle.textContent = step.title;
      if (stepDesc) stepDesc.textContent = step.desc;
      if (stepMeta) stepMeta.textContent = step.meta;
    });
  });

  // 6. All portal login buttons
  root.querySelectorAll('[data-open-login]').forEach((el) => {
    el.addEventListener('click', onOpenLogin);
  });

  // 7. Smooth scroll-to-top on dock emblem
  root.querySelector('[data-dock-top]')?.addEventListener('click', () => {
    window.scrollTo({ top: 0, behavior: reduced ? 'auto' : 'smooth' });
  });

  activeCleanup = () => cleanups.forEach((fn) => fn());
}

export async function renderPublicLanding(container, { onOpenLogin }) {
  teardownLanding();
  container.innerHTML = `<div style="min-height:100dvh;display:grid;place-items:center;background:#fff;color:#70728f;font-family:'DM Sans',sans-serif;font-size:14px">Loading SHASTRA 2027…</div>`;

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

  // Build 3D tilted floating preview cards for the bottom dark marquee curtain
  const curtainCards = [
    { k: 'SHASTRA 2027', v: 'Mind Over Weapon', img: true },
    { k: 'TRACK 01', v: tracks[0]?.name || 'AI & Emerging Tech' },
    { k: 'TRACK 02', v: tracks[1]?.name || 'Cybersecurity & Web3' },
    { k: 'RUBRIC', v: '6 × 10 = 60 Marks' },
    { k: 'TRACK 03', v: tracks[2]?.name || 'Smart Cities & IoT' },
    { k: 'AWARDS', v: '6 Track Winners + Top 3' },
    { k: 'TRACK 04', v: tracks[3]?.name || 'Healthcare & MedTech' },
    { k: 'BUILD', v: '24 Continuous Hours' },
    { k: 'TRACK 05', v: tracks[4]?.name || 'FinTech & EdTech' },
    { k: 'TRACK 06', v: tracks[5]?.name || 'Open Innovation' },
    { k: 'SCALE', v: '1,000+ Target' },
    { k: 'HOSTING', v: 'Vercel · Render · Supabase' },
  ];

  const colOf = (indices) =>
    indices
      .map((i) => {
        const c = curtainCards[i % curtainCards.length];
        if (c.img) {
          return `
            <div class="fd-float-card is-logo">
              <img src="/assets/shastra-logo.jpg?v=2" alt="" />
            </div>
          `;
        }
        return `
          <div class="fd-float-card">
            <span>${esc(c.k)}</span>
            <strong>${esc(c.v)}</strong>
          </div>
        `;
      })
      .join('');

  container.innerHTML = `
    <div class="fd-landing" id="top">
      <div class="fd-sheet">
        <main id="main-content">
          <!-- 1. MINIMAL CENTERED HERO (floo.design style) -->
          <section class="fd-hero">
            <div class="fd-hero-inner" data-fd-hero>
              <div class="fd-emblem" aria-hidden="true">
                <img src="/assets/shastra-logo.jpg?v=2" alt="" />
              </div>

              <div class="fd-brand-row">
                <span class="fd-brand-name">SHASTRA 2027</span>
                <span class="fd-status-pill">
                  <i class="fd-lamp" aria-hidden="true"></i>
                  Live DB Sync
                </span>
              </div>

              <h1 class="fd-h1">
                Mind Over Weapon<br />
                24-hour hackathon
              </h1>

              <div class="fd-hero-ctas">
                <button type="button" class="fd-btn-dark" data-open-login>
                  ${icon('login', 15)} Portal Sign In
                </button>
                <a href="#tracks" class="fd-btn-soft">
                  Explore tracks ${icon('arrowRight', 15)}
                </a>
              </div>

              <p class="fd-mono-note">CodeZen • CGC University Mohali • Feb 20–21, 2027</p>
            </div>

            <div class="fd-intro-bio" data-fd-reveal>
              <p>
                Built for <strong>1,000+ participants</strong> across 24 continuous hours of building —
                a calm, role-scoped command platform for teams, lab coordinators, judges, and CodeZen leadership.
              </p>
            </div>

            <nav class="fd-quick-links" aria-label="Section links" data-fd-reveal>
              <a href="#tracks">Tracks</a>
              <a href="#highlights">Highlights</a>
              <a href="#process">Process</a>
              <a href="#schedule">Schedule</a>
              <a href="#faq">FAQ</a>
              <button type="button" data-open-login>Portal</button>
            </nav>
          </section>

          <!-- 2. FEATURED 6 OFFICIAL TRACKS (clean #f3f4f7 rounded showcase cards) -->
          <section class="fd-wrap fd-section" id="tracks">
            <div class="fd-section-top" data-fd-reveal>
              <div>
                <p class="fd-eyebrow-mono">Tracks &amp; Themes • 06 Arenas</p>
                <h2 class="fd-h2">Build what matters most.</h2>
              </div>
              <p class="fd-sub">
                Every track crowns its own champion alongside <strong>1st, 2nd &amp; 3rd Overall</strong> —
                all scored uniformly on a <strong>6×10 = 60</strong> rubric.
              </p>
            </div>

            <div class="fd-tracks-grid">
              ${tracks.map((t, i) => {
                const num = String(t.number || i + 1).padStart(2, '0');
                return `
                  <article class="fd-track-card" data-fd-reveal style="--d:${i * 45}ms">
                    <div class="fd-track-head">
                      <span class="fd-mono-tag">Track ${num}</span>
                      <span class="fd-mono-muted">Winner Crowned</span>
                    </div>
                    <h3>${esc(t.name)}</h3>
                    <p>${esc(t.description || t.desc || '')}</p>
                    <div class="fd-track-foot">
                      <span class="fd-chip">6 × 10 Rubric</span>
                      <span class="fd-chip is-dark">60 Total</span>
                    </div>
                  </article>
                `;
              }).join('')}
            </div>

            <div class="fd-podium-bar" data-fd-reveal>
              <div class="fd-podium-copy">
                <strong>Winner in Every Track + Overall Top 3</strong>
                <span>Grand overall podium plus 6 dedicated track champions</span>
              </div>
              <div class="fd-podium-pills">
                <span class="fd-award is-gold">1st Overall</span>
                <span class="fd-award">2nd Overall</span>
                <span class="fd-award">3rd Overall</span>
                <span class="fd-award is-mint">6 Track Winners</span>
              </div>
            </div>
          </section>

          <!-- 3. HALFTONE DOT-MATRIX FIELD + 3D TILTED CARD + CAROUSEL (floo.design .rl band) -->
          <section class="fd-rl" id="highlights" aria-label="Event highlights">
            <canvas class="fd-dot-canvas" data-dot-canvas aria-hidden="true"></canvas>
            <div class="fd-wrap fd-rl-inner">
              <div class="fd-tilt-frame" data-fd-tilt>
                <div class="fd-tilt-logo">
                  <img src="/assets/shastra-logo.jpg?v=2" alt="SHASTRA — Mind Over Weapon, by CodeZen" />
                </div>
                <div class="fd-tilt-stats">
                  <div><strong>1,000+</strong><span>Target</span></div>
                  <div><strong>24h</strong><span>Build</span></div>
                  <div><strong>${esc(teamsCount)}</strong><span>Teams</span></div>
                  <div><strong>${esc(labsCount)}</strong><span>Labs</span></div>
                </div>
                <div class="fd-tilt-foot">
                  <span class="fd-mono-muted">Event Operations Baseline</span>
                  <span class="fd-status-pill is-sm"><i class="fd-lamp" aria-hidden="true"></i>Live</span>
                </div>
              </div>

              <div class="fd-hl-box">
                <blockquote class="fd-hl-quote" data-hl-quote>“${esc(HIGHLIGHTS[0].quote)}”</blockquote>
                <div class="fd-hl-meta">
                  <strong data-hl-by>${esc(HIGHLIGHTS[0].by)}</strong>
                  <span data-hl-role>${esc(HIGHLIGHTS[0].role)}</span>
                </div>
                <div class="fd-hl-controls">
                  <span class="fd-mono-muted" data-hl-count>1 of ${HIGHLIGHTS.length}</span>
                  <div class="fd-hl-btns">
                    <button type="button" data-hl-prev aria-label="Previous highlight">←</button>
                    <button type="button" data-hl-next aria-label="Next highlight">→</button>
                  </div>
                </div>
              </div>
            </div>
          </section>

          <!-- 4. 5-STEP INTERACTIVE RULER PROCESS (floo.design #services ruler) -->
          <section class="fd-wrap fd-section" id="process">
            <div class="fd-center-head" data-fd-reveal>
              <h2 class="fd-h2-split">
                <strong>5 steps</strong> <span>from registration to winners</span>
              </h2>
            </div>

            <div class="fd-ruler-wrap" data-fd-reveal>
              <div class="fd-ruler" role="group" aria-label="Hackathon flow steps">
                ${JOURNEY_STEPS.map((s, i) => `
                  <button
                    type="button"
                    class="fd-ruler-step ${i === 0 ? 'is-active' : ''}"
                    data-step-btn="${i}"
                    aria-pressed="${i === 0 ? 'true' : 'false'}"
                  >
                    <span class="fd-ruler-num">${s.n}</span>
                    <span class="fd-ruler-lbl">${esc(s.label)}</span>
                  </button>
                `).join('')}
              </div>

              <div class="fd-step-card">
                <div class="fd-step-meta-row">
                  <span class="fd-mono-tag" data-step-num>01 / 05</span>
                  <span class="fd-mono-muted" data-step-meta>${esc(JOURNEY_STEPS[0].meta)}</span>
                </div>
                <h3 data-step-title>${esc(JOURNEY_STEPS[0].title)}</h3>
                <p data-step-desc>${esc(JOURNEY_STEPS[0].desc)}</p>
              </div>
            </div>
          </section>

          <!-- 5. OPERATIONS IN PRACTICE (hairline rows like floo.design #experience) -->
          <section class="fd-wrap fd-section" id="operations">
            <div class="fd-section-top" data-fd-reveal>
              <div>
                <p class="fd-eyebrow-mono">Platform Architecture</p>
                <h2 class="fd-h2">Operations, in practice.</h2>
              </div>
              <p class="fd-sub">Four role-scoped portals with zero clutter and strict backend isolation.</p>
            </div>

            <div class="fd-exp-list" data-fd-reveal>
              ${[
                { name: 'Admin Command Centre', role: 'Super Admin · President', desc: 'Live check-in, idempotent CSV import, team-wise lab capacity, coordinator shifts, judge progress, volunteers, incidents & audit logs.' },
                { name: 'Lab Coordinator Desk', role: 'Lab-Only Scope', desc: 'Tracks individual participant IN/OUT strictly inside the assigned lab shift. Zero campus-gate or GPS tracking.' },
                { name: 'Judge Evaluation Portal', role: 'Assigned Teams Only', desc: 'Uniform 6×10 = 60 rubric across all 6 tracks, hidden peer scores, locked submissions & approved correction trail.' },
                { name: 'Participant My Venue', role: 'Manual Refresh · 30s Cache', desc: 'Calm venue-only slip for participants with Realtime disabled (HTTP 403) so 1,000+ users never spike the database.' },
                { name: 'Volunteers & Live Ops', role: 'Shift Attendance', desc: 'Standalone volunteer groups, targeted announcements, schedule updates, and incident escalation.' },
              ].map((item) => `
                <div class="fd-exp-row">
                  <div class="fd-exp-left">
                    <strong>${esc(item.name)}</strong>
                    <span>${esc(item.role)}</span>
                  </div>
                  <p>${esc(item.desc)}</p>
                </div>
              `).join('')}
            </div>

            <div class="fd-pills-wrap" data-fd-reveal>
              <span class="fd-mono-muted">Stack &amp; Safeguards</span>
              <div class="fd-mono-pills">
                <span>Vercel Edge CDN</span>
                <span>Render Node.js</span>
                <span>Supabase PostgreSQL (ap-south-1)</span>
                <span>RLS Lockdown</span>
                <span>scrypt Auth</span>
                <span>HttpOnly Cookies</span>
                <span>30s In-Memory Cache</span>
                <span>Staff-Only SSE</span>
              </div>
            </div>
          </section>

          <!-- 6. SCHEDULE (IST) & LIVE ANNOUNCEMENTS -->
          <section class="fd-wrap fd-section" id="schedule">
            <div class="fd-section-top" data-fd-reveal>
              <div>
                <p class="fd-eyebrow-mono">Run of Show • Asia/Kolkata</p>
                <h2 class="fd-h2">24-hour schedule.</h2>
              </div>
              <p class="fd-sub">All timestamps stored in UTC and displayed live in IST.</p>
            </div>

            <div class="fd-sched-split">
              <div class="fd-clean-card" data-fd-reveal>
                <div class="fd-clean-head">
                  <strong>Event Timeline</strong>
                  <span class="fd-mono-tag">24-Hour Run</span>
                </div>
                <div class="fd-tl">
                  ${(data.schedule || []).map((s) => `
                    <div class="fd-tl-row">
                      <div class="fd-tl-time">
                        <strong>${esc(s.day_label)}</strong>
                        <span>${esc(fmtIst(s.starts_at, false))}</span>
                      </div>
                      <div class="fd-tl-body">
                        <div class="fd-tl-title">
                          <strong>${esc(s.title)}</strong>
                          <span class="fd-mono-tag is-subtle">${esc(s.category)}</span>
                        </div>
                        <p>${esc(s.description || '')}</p>
                        <small>${esc(s.venue)}</small>
                      </div>
                    </div>
                  `).join('') || '<p class="fd-sub">Schedule coming soon.</p>'}
                </div>
              </div>

              <div class="fd-clean-card" id="updates" data-fd-reveal style="--d:80ms">
                <div class="fd-clean-head">
                  <strong>Announcements</strong>
                  <span class="fd-status-pill is-sm"><i class="fd-lamp" aria-hidden="true"></i>Live</span>
                </div>
                <div class="fd-notices">
                  ${(data.announcements || []).map((a) => `
                    <div class="fd-notice-item">
                      <div class="fd-notice-top">
                        <strong>${esc(a.title)}</strong>
                        ${a.priority === 'urgent' ? badge('Urgent', 'red') : a.priority === 'important' ? badge('Important', 'amber') : ''}
                      </div>
                      <p>${esc(a.message)}</p>
                      <small>${esc(fmtIst(a.created_at))}</small>
                    </div>
                  `).join('') || '<p class="fd-sub">No announcements yet.</p>'}
                </div>
              </div>
            </div>
          </section>

          <!-- 7. FAQ ACCORDION (floo.design #faq) -->
          <section class="fd-wrap fd-section" id="faq">
            <div class="fd-faq-layout">
              <div data-fd-reveal>
                <p class="fd-eyebrow-mono">Before we start</p>
                <h2 class="fd-h2">FAQ.</h2>
                <p class="fd-sub" style="margin-top:10px">Quick answers for participants, coordinators, and judges.</p>
              </div>
              <div class="fd-faq-list" data-fd-reveal>
                ${FAQ_ITEMS.map((item, i) => `
                  <details class="fd-faq-item" ${i === 0 ? 'open' : ''}>
                    <summary>${esc(item.q)}</summary>
                    <p>${esc(item.a)}</p>
                  </details>
                `).join('')}
              </div>
            </div>
          </section>
        </main>

        <!-- 8. ROUNDED WHITE FOOTER BAR -->
        <footer class="fd-footer">
          <div class="fd-wrap fd-footer-inner">
            <span>SHASTRA 2027 · CodeZen, CGC University Mohali · Mind Over Weapon</span>
            <div class="fd-footer-links">
              <a href="#tracks">Tracks</a>
              <a href="#process">Process</a>
              <a href="#schedule">Schedule</a>
              <a href="#faq">FAQ</a>
              <button type="button" data-open-login>Portal</button>
            </div>
          </div>
        </footer>
      </div>

      <!-- 9. FULL-BLEED DARK 3D FLOATING MARQUEE REVEAL CURTAIN (signature bottom of floo.design!) -->
      <section class="fd-dark-curtain" data-fd-curtain aria-label="Open Command Portal">
        <div class="fd-float-grid" aria-hidden="true">
          <div class="fd-float-col" data-float-col="0">${colOf([0, 1, 2, 3])}</div>
          <div class="fd-float-col" data-float-col="1">${colOf([4, 5, 6, 0])}</div>
          <div class="fd-float-col" data-float-col="2">${colOf([7, 8, 9, 10])}</div>
          <div class="fd-float-col" data-float-col="3">${colOf([11, 3, 5, 1])}</div>
        </div>
        <div class="fd-curtain-vignette" aria-hidden="true"></div>

        <div class="fd-curtain-center">
          <p class="fd-curtain-kicker">Let’s build yours</p>
          <button type="button" class="fd-curtain-pill" data-open-login>
            <span class="fd-curtain-emblem" aria-hidden="true">
              <img src="/assets/shastra-logo.jpg?v=2" alt="" />
            </span>
            <span class="fd-curtain-text">
              <strong>Open Command Portal</strong>
              <small>One portal, every hackathon role</small>
            </span>
          </button>
        </div>
      </section>

      <!-- 10. FLOATING BOTTOM GOOEY PILL NAV (signature floo.design dock!) -->
      <nav class="fd-dock" data-fd-dock aria-label="Floating navigation">
        <button type="button" class="fd-dock-logo" data-dock-top aria-label="Back to top">
          <img src="/assets/shastra-logo.jpg?v=2" alt="" />
        </button>
        <div class="fd-dock-links">
          <a href="#tracks">Tracks</a>
          <span aria-hidden="true">|</span>
          <a href="#process">Process</a>
          <span aria-hidden="true">|</span>
          <a href="#schedule">Schedule</a>
        </div>
        <button type="button" class="fd-dock-cta" data-open-login>
          ${icon('login', 13)} Sign In
        </button>
      </nav>
    </div>
  `;

  mountLandingInteractions(container, { tracks, onOpenLogin });
}

export function renderLoginPage(container, { onBack, onLoggedIn }) {
  teardownLanding();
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
