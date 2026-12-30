import { api } from '../api.js';
import { esc, fmtIst, OFFICIAL_TRACKS } from '../state.js';
import { icon } from '../icons.js';
import { badge, toast } from '../components.js';

const JOURNEY_STEPS = [
  {
    n: 1,
    label: 'External Registration',
    title: 'Register externally & get confirmed',
    desc: 'Participants register on the official event website. Once verified, teams are added to SHASTRA COMMAND with individual QR credentials for seamless entry.',
    meta: 'Official registration • Personal QR pass',
    artKicker: 'STAGE 01',
    artValue: '1,000+',
    artSub: 'Verified passes ready',
    artBars: [35, 55, 78, 92],
  },
  {
    n: 2,
    label: 'Check-in & QR Desk',
    title: 'Verify identity in seconds',
    desc: 'At arrival, the Check-in Desk verifies each team and scans QR passes. Attendance updates instantly across the event desk.',
    meta: 'Fast entry check-in • All timings in IST',
    artKicker: 'STAGE 02',
    artValue: 'QR Scan',
    artSub: 'Instant arrival check-in',
    artBars: [88, 72, 95, 64],
  },
  {
    n: 3,
    label: 'Lab Allocation',
    title: 'Team-wise seats with zero overbooking',
    desc: 'Every active team member is assigned together to a single lab so squads build side by side with guaranteed seating.',
    meta: 'Dedicated team seating • Check My Venue anytime',
    artKicker: 'STAGE 03',
    artValue: '6 Labs',
    artSub: 'Guaranteed squad seating',
    artBars: [60, 84, 70, 96],
  },
  {
    n: 4,
    label: '24h Build & Ops',
    title: 'Lab-only movement & live coordination',
    desc: 'Lab coordinators manage IN/OUT check-outs right from their assigned lab with zero campus-gate or GPS tracking. Announcements, schedules, volunteers, and support stay smooth all night.',
    meta: 'Dedicated lab coordinators • 24-hour support',
    artKicker: 'STAGE 04',
    artValue: '24 Hrs',
    artSub: 'Live IN/OUT lab desk',
    artBars: [94, 80, 68, 90],
  },
  {
    n: 5,
    label: 'Judging & Podium',
    title: '6×10 uniform rubric & winners',
    desc: 'Judges evaluate only their assigned teams using 6 criteria × 10 max marks = 60 total across every track. Submissions lock fairly and crown 6 Track Winners plus 1st, 2nd, and 3rd Overall.',
    meta: 'Fair & independent judging • Transparent results',
    artKicker: 'STAGE 05',
    artValue: '6 × 10',
    artSub: '60 total • 9 trophies',
    artBars: [100, 92, 86, 98],
  },
];

const HIGHLIGHTS = [
  {
    quote: 'Every innovation track crowns its own champion — plus 1st, 2nd & 3rd Overall winners across the entire 24-hour hackathon.',
    by: 'Winner Structure',
    role: '6 Track Winners + Overall Top 3',
  },
  {
    quote: 'Uniform scoring across all 6 tracks: 6 judging criteria capped at 10 marks each (60 total). Independent reviews keep every evaluation fair.',
    by: 'Evaluation Standard',
    role: 'Independent Judge Portal',
  },
  {
    quote: 'Participants get a clean, private My Venue pass showing their exact assigned lab and event updates without clutter.',
    by: 'Participant Experience',
    role: 'Private Venue Pass',
  },
  {
    quote: 'Hosted by CodeZen at CGC University Mohali — 24 continuous hours of mentorship, innovation, and high-energy building.',
    by: 'Flagship Hackathon',
    role: 'Feb 20–21, 2027 • Landran, Punjab',
  },
];

const FAQ_ITEMS = [
  {
    q: 'How do participants register for SHASTRA 2027?',
    a: 'Registration happens on the external event website. Once confirmed, CodeZen organisers add participant records to SHASTRA COMMAND and issue individual QR entry passes.',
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
    a: 'Organisers issue individual portal accounts for Admins, Check-in Coordinators, Lab Coordinators, and Judges. Contact the CodeZen organising desk if you need access.',
  },
];

/* Hand-drawn SVG underline (exact floo.design .hl__line stroke-dashoffset mechanic) */
function hlSpan(text) {
  return `<span class="hl" data-hl-draw>${esc(text)}<svg class="hl__line" viewBox="0 0 120 14" preserveAspectRatio="none" aria-hidden="true"><path pathLength="1" d="M2 10.5C34 4.2 82 3.1 118 9.2" /></svg></span>`;
}

function wrapSlWords(text, baseDelay = 0) {
  return String(text || '')
    .split(/\s+/)
    .filter(Boolean)
    .map((word, i) => `<span class="fd-sl-word" style="--wd:${baseDelay + Math.min(i, 18) * 10}ms">${esc(word)}</span>`)
    .join(' ');
}

function wrapScrubWords(text) {
  return String(text || '')
    .split(/\s+/)
    .filter(Boolean)
    .map((word) => `<span class="fd-scrub-w" data-scrub-w>${esc(word)}</span>`)
    .join(' ');
}

let activeCleanup = null;

function teardownLanding() {
  if (activeCleanup) {
    activeCleanup();
    activeCleanup = null;
  }
}

/* Continuous animated halftone dot-matrix wave + mouse ripple (matches floo.design .rl canvas) */
function initHalftoneCanvas(canvas, reduced) {
  if (!canvas) return () => {};
  const ctx = canvas.getContext('2d');
  if (!ctx) return () => {};
  let raf = 0;
  let running = true;
  let inView = false;
  let w = 0;
  let h = 0;
  let mx = -999;
  let my = -999;
  let scrollP = 0.5;
  let t = 0;
  const section = canvas.parentElement;

  const resize = () => {
    const rect = section.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    w = Math.max(1, rect.width);
    h = Math.max(1, rect.height);
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    draw();
  };

  const draw = () => {
    const cs = getComputedStyle(canvas.closest('.fd-landing') || document.documentElement);
    const dotBaseColor = (cs.getPropertyValue('--fd-dot') || '#c6cad8').trim();
    const dotActiveColor = (cs.getPropertyValue('--fd-ink') || '#4c4d61').trim();
    ctx.clearRect(0, 0, w, h);
    const gap = 14;
    const cols = Math.ceil(w / gap) + 1;
    const rows = Math.ceil(h / gap) + 1;
    const cx1 = w * (0.24 + Math.sin(t * 0.45 + scrollP * 1.2) * 0.14);
    const cy1 = h * (0.45 + Math.cos(t * 0.36) * 0.12);
    const cx2 = w * (0.78 - Math.sin(t * 0.4) * 0.13);
    const cy2 = h * (0.34 + Math.sin(t * 0.32 + scrollP) * 0.13);

    for (let r = 0; r < rows; r++) {
      const y = r * gap;
      for (let c = 0; c < cols; c++) {
        const x = c * gap;
        const d1 = Math.hypot(x - cx1, y - cy1);
        const d2 = Math.hypot(x - cx2, y - cy2);
        const dm = mx >= 0 ? Math.hypot(x - mx, y - my) : 9999;

        const w1 = Math.max(0, 0.92 - d1 / (w * 0.44));
        const w2 = Math.max(0, 0.85 - d2 / (w * 0.38));
        const cursorBoost = Math.max(0, 1 - dm / 170);
        const ripple = reduced ? 0 : Math.sin(d1 * 0.022 - t * 1.6) * 0.12 + Math.cos(x * 0.012 + y * 0.01 + t * 0.9) * 0.08;

        const energy = w1 + w2 + ripple + cursorBoost * 0.95;
        if (energy < 0.22) continue;
        const radius = Math.max(0.65, Math.min(3.1, energy * 1.65));
        ctx.fillStyle = cursorBoost > 0.25 ? dotActiveColor : dotBaseColor;
        ctx.globalAlpha = Math.min(0.62, 0.12 + energy * 0.32);
        ctx.beginPath();
        ctx.arc(x, y, radius, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.globalAlpha = 1;
  };

  const tick = () => {
    if (!running || !inView || reduced) { raf = 0; return; }
    t += 0.02;
    draw();
    raf = requestAnimationFrame(tick);
  };

  const io = new IntersectionObserver(
    (entries) => {
      inView = entries[0]?.isIntersecting ?? false;
      if (inView && !raf && !reduced && running) raf = requestAnimationFrame(tick);
      else if (!inView && raf) { cancelAnimationFrame(raf); raf = 0; }
    },
    { threshold: 0.01 }
  );
  io.observe(section);

  const onMove = (e) => {
    if (e.pointerType !== 'mouse') return;
    const rect = section.getBoundingClientRect();
    mx = e.clientX - rect.left;
    my = e.clientY - rect.top;
  };
  const onLeave = () => { mx = -999; my = -999; };
  const onScroll = () => {
    const rect = section.getBoundingClientRect();
    const vh = window.innerHeight || 800;
    scrollP = Math.min(1.5, Math.max(-0.5, (vh - rect.top) / (vh + rect.height)));
    if (reduced) draw();
  };

  resize();
  window.addEventListener('resize', resize, { passive: true });
  window.addEventListener('scroll', onScroll, { passive: true });
  section.addEventListener('pointermove', onMove);
  section.addEventListener('pointerleave', onLeave);

  return () => {
    running = false;
    if (raf) cancelAnimationFrame(raf);
    io.disconnect();
    window.removeEventListener('resize', resize);
    window.removeEventListener('scroll', onScroll);
    section.removeEventListener('pointermove', onMove);
    section.removeEventListener('pointerleave', onLeave);
  };
}

/* Continuous rAF-driven 3D perspective marquee wall (exact Bi math: 3 lanes/side, wall 20deg, perspective 350px!) */
function initMarquee3D(stage, { reduced, baseSpeed = 52, scrollDrivenRef }) {
  if (!stage) return { update: () => {}, destroy: () => {} };
  const lanes = Array.from(stage.querySelectorAll('[data-m3d-lane]')).map((el, idx) => ({
    el,
    track: el.querySelector('[data-m3d-track]'),
    dir: idx % 2 === 0 ? -1 : 1,
    speed: baseSpeed * (0.78 + (idx % 3) * 0.22),
    offset: idx * 95,
    halfH: 1,
  }));

  const measure = () => {
    lanes.forEach((l) => {
      if (!l.track) return;
      l.halfH = Math.max(1, l.track.scrollHeight / 2);
      l.offset = ((l.offset % l.halfH) + l.halfH) % l.halfH;
    });
  };
  measure();
  requestAnimationFrame(measure);
  window.addEventListener('resize', measure, { passive: true });

  let lastTs = performance.now();
  let raf = 0;
  let active = true;
  let inView = false;

  const tick = (now) => {
    raf = 0;
    if (!active) return;
    const dt = Math.min(0.05, Math.max(0.001, (now - lastTs) / 1000));
    lastTs = now;
    const extraVel = scrollDrivenRef ? scrollDrivenRef.vel : 0;

    if (inView && !reduced) {
      lanes.forEach((l) => {
        if (!l.track) return;
        const step = (l.dir * l.speed * dt) + (l.dir * extraVel * 0.42);
        l.offset = (l.offset + step) % l.halfH;
        if (l.offset > 0) l.offset -= l.halfH;
        l.track.style.transform = `translate3d(0, ${l.offset.toFixed(1)}px, 0)`;
      });
    }
    if (inView && !reduced) raf = requestAnimationFrame(tick);
  };

  const io = new IntersectionObserver(
    (entries) => {
      inView = entries[0]?.isIntersecting ?? false;
      if (inView && !raf && active && !reduced) {
        lastTs = performance.now();
        raf = requestAnimationFrame(tick);
      }
    },
    { threshold: 0.01 }
  );
  io.observe(stage);

  return {
    wake() {
      if (!reduced && active && !raf && inView) {
        lastTs = performance.now();
        raf = requestAnimationFrame(tick);
      }
    },
    destroy() {
      active = false;
      if (raf) cancelAnimationFrame(raf);
      io.disconnect();
      window.removeEventListener('resize', measure);
    },
  };
}

function mountLandingInteractions(root, { onOpenLogin }) {
  teardownLanding();
  const reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const cleanups = [];

  // 1. Live animated halftone dot-matrix wave + cursor ripple
  cleanups.push(initHalftoneCanvas(root.querySelector('[data-dot-canvas]'), reduced));

  // Elements
  const heroPinned = root.querySelector('[data-hero-pinned]');
  const heroCopy = root.querySelector('[data-fd-hero]');
  const heroMarquee = root.querySelector('[data-hero-marquee]');
  const storyWrap = root.querySelector('[data-fd-story]');
  const scrubWords = Array.from(root.querySelectorAll('[data-scrub-w]'));
  const markerEls = Array.from(root.querySelectorAll('[data-hl-marker]'));
  const scrollProgBar = root.querySelector('[data-scroll-prog]');
  const supportsNativeScrollProg = typeof CSS !== 'undefined' && CSS.supports && CSS.supports('(animation-timeline: scroll()) and (animation-range: 0% 100%)');
  const tracksSection = root.querySelector('#tracks');
  const trackCards = Array.from(root.querySelectorAll('.fd-track-card'));
  const podiumBar = root.querySelector('.fd-podium-bar');
  const hlSection = root.querySelector('#highlights');
  const tiltCard = root.querySelector('[data-fd-tilt]');
  const bottomDock = root.querySelector('[data-fd-dock]');
  const gooBlur = root.querySelector('#fd-goo-blur');
  const revealSpacer = root.querySelector('[data-reveal-spacer]');
  const darkCurtain = root.querySelector('[data-fd-curtain]');
  const curtainMarquee = root.querySelector('[data-curtain-marquee]');
  const scrollState = { vel: 0 };
  const heroM3d = initMarquee3D(heroMarquee, { reduced, baseSpeed: 44, scrollDrivenRef: scrollState });
  const curtainM3d = initMarquee3D(curtainMarquee, { reduced, baseSpeed: 64, scrollDrivenRef: scrollState });
  cleanups.push(() => { heroM3d.destroy(); curtainM3d.destroy(); });
  const dockLinks = Array.from(root.querySelectorAll('[data-dock-link]'));
  const scrollSections = ['tracks', 'process', 'schedule'].map((id) => ({ id, el: root.querySelector(`#${id}`) }));

  // Scroll-pinned 5-step tick-mark ruler (exact floo.design .sl--ruler!)
  const rulerSection = root.querySelector('[data-ruler-scroll]');
  const rulerTrack = root.querySelector('[data-ruler-track]');
  const rulerGlider = root.querySelector('[data-ruler-glider]');
  const rulerFill = root.querySelector('[data-ruler-fill]');
  const rulerBtns = Array.from(root.querySelectorAll('[data-step-btn]'));
  const stepBody = root.querySelector('[data-step-body]');
  const stepNum = root.querySelector('[data-step-num]');
  const stepTitle = root.querySelector('[data-step-title]');
  const stepDesc = root.querySelector('[data-step-desc]');
  const stepMeta = root.querySelector('[data-step-meta]');
  const stepMobPill = root.querySelector('[data-step-mob-pill]');
  const stepArtSoft = root.querySelector('[data-sl-art-soft]');
  const stepArtSharp = root.querySelector('[data-sl-art-sharp]');

  const renderStepArtHtml = (step) => `
    <span class="fd-sl-art-kicker">${esc(step.artKicker)}</span>
    <strong class="fd-sl-art-val">${esc(step.artValue)}</strong>
    <span class="fd-sl-art-sub">${esc(step.artSub)}</span>
    <div class="fd-sl-art-bars" aria-hidden="true">
      ${step.artBars.map((h) => `<i style="--bh:${h}%"></i>`).join('')}
    </div>
  `;

  let activeStep = 0;
  let manualLockUntil = 0;

  const moveGlider = () => {};
  const setStep = (idx, animateText = true) => {
    if (idx === activeStep && animateText) return;
    const step = JOURNEY_STEPS[idx];
    if (!step) return;
    activeStep = idx;
    rulerBtns.forEach((b, i) => {
      b.classList.toggle('is-active', i === idx);
      b.classList.toggle('is-done', i < idx);
      b.setAttribute('aria-pressed', i === idx ? 'true' : 'false');
    });
    if (stepMobPill) stepMobPill.textContent = step.label;
    const apply = () => {
      if (stepNum) stepNum.textContent = `0${step.n} / 0${JOURNEY_STEPS.length}`;
      if (stepTitle) {
        if (animateText && !reduced) {
          stepTitle.innerHTML = wrapSlWords(step.title, 0);
        } else {
          stepTitle.textContent = step.title;
        }
      }
      if (stepDesc) {
        if (animateText && !reduced) {
          stepDesc.innerHTML = wrapSlWords(step.desc, 40);
        } else {
          stepDesc.textContent = step.desc;
        }
      }
      if (stepMeta) stepMeta.textContent = step.meta;
      if (stepArtSharp) stepArtSharp.innerHTML = renderStepArtHtml(step);
    };
    if (!animateText || reduced || !stepBody) { apply(); return; }
    if (stepArtSoft && stepArtSharp) {
      stepArtSoft.innerHTML = stepArtSharp.innerHTML;
      stepArtSoft.classList.add('is-fading');
      stepArtSharp.classList.remove('is-in');
    }
    stepBody.classList.add('is-swapping');
    setTimeout(() => {
      apply();
      stepBody.classList.remove('is-swapping');
      if (stepArtSharp) {
        void stepArtSharp.offsetWidth;
        stepArtSharp.classList.add('is-in');
      }
      if (stepArtSoft) {
        setTimeout(() => stepArtSoft.classList.remove('is-fading'), 340);
      }
    }, 120);
  };

  requestAnimationFrame(() => moveGlider(rulerBtns[0]));
  const onResizeRuler = () => moveGlider(rulerBtns[activeStep] || rulerBtns[0]);
  window.addEventListener('resize', onResizeRuler, { passive: true });
  cleanups.push(() => window.removeEventListener('resize', onResizeRuler));

  rulerBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      manualLockUntil = performance.now() + 1800;
      setStep(Number(btn.dataset.stepBtn), true);
    });
  });

  // Pointer tilt for 3D highlight showcase card
  let hoverRx = 0;
  let hoverRy = 0;
  if (tiltCard && !reduced) {
    const onCardMove = (e) => {
      if (e.pointerType !== 'mouse') return;
      const r = tiltCard.getBoundingClientRect();
      const px = (e.clientX - r.left) / r.width - 0.5;
      const py = (e.clientY - r.top) / r.height - 0.5;
      hoverRx = -py * 12;
      hoverRy = px * 14;
      tiltCard.style.setProperty('--mx', `${((px + 0.5) * 100).toFixed(1)}%`);
      tiltCard.style.setProperty('--my', `${((py + 0.5) * 100).toFixed(1)}%`);
    };
    const onCardLeave = () => { hoverRx = 0; hoverRy = 0; };
    tiltCard.addEventListener('pointermove', onCardMove);
    tiltCard.addEventListener('pointerleave', onCardLeave);
    cleanups.push(() => {
      tiltCard.removeEventListener('pointermove', onCardMove);
      tiltCard.removeEventListener('pointerleave', onCardLeave);
    });
  }

  // Exact Lenis-like smooth wheel physics (lerp: 0.1, smoothWheel: true) + synchronized choreography
  const srEaseOutQuart = (t) => 1 - Math.pow(1 - Math.min(1, Math.max(0, t)), 4);
  const canSmoothWheel = !reduced && window.matchMedia('(pointer: fine)').matches;
  let wheelTarget = window.scrollY || 0;
  let wheelCurrent = wheelTarget;
  let wheelActive = false;
  let targetY = window.scrollY || 0;
  let smoothY = targetY;
  let prevSmoothY = smoothY;
  let raf = 0;
  let running = true;

  const isInsideScrollable = (el) => {
    let cur = el;
    while (cur && cur !== document.body && cur !== document.documentElement) {
      if (cur.matches?.('.modal-root, .modal, dialog, textarea, select')) return true;
      const cs = getComputedStyle(cur);
      const oy = cs.overflowY;
      if ((oy === 'auto' || oy === 'scroll') && cur.scrollHeight > cur.clientHeight + 2) return true;
      cur = cur.parentElement;
    }
    return false;
  };

  const renderFrame = () => {
    raf = 0;
    if (!running || !root.querySelector('.fd-landing')) {
      teardownLanding();
      return;
    }
    const vh = window.innerHeight || 800;
    const maxScroll = Math.max(0, document.documentElement.scrollHeight - vh);

    // Lenis-style wheel smoothing (lerp: 0.1 matches reference marquee.js!)
    if (wheelActive && canSmoothWheel) {
      wheelTarget = Math.min(maxScroll, Math.max(0, wheelTarget));
      wheelCurrent += (wheelTarget - wheelCurrent) * 0.1;
      if (Math.abs(wheelTarget - wheelCurrent) < 0.4) {
        wheelCurrent = wheelTarget;
        wheelActive = false;
      }
      window.scrollTo({ top: wheelCurrent, behavior: 'instant' });
      targetY = wheelCurrent;
    } else {
      targetY = window.scrollY || 0;
      wheelTarget = targetY;
      wheelCurrent = targetY;
    }

    smoothY = reduced ? targetY : smoothY + (targetY - smoothY) * 0.12;
    if (Math.abs(targetY - smoothY) < 0.35) smoothY = targetY;
    const velocity = smoothY - prevSmoothY;
    prevSmoothY = smoothY;
    scrollState.vel = velocity;

    // 0. Fallback top scroll progress bar (native CSS animation-timeline: scroll() handles modern browsers)
    if (scrollProgBar && !supportsNativeScrollProg) {
      scrollProgBar.style.transform = `scaleX(${Math.min(1, Math.max(0, smoothY / Math.max(1, maxScroll))).toFixed(4)})`;
    }

    // A. EXACT Closing 3D Side Walls (narrow at y=0 -> pinch INWARD mid-scroll -> glide UP & dissolve!)
    if (!reduced && heroPinned && heroCopy) {
      const hr = heroPinned.getBoundingClientRect();
      const span = Math.max(1, hr.height);
      const hp = Math.min(1, Math.max(0, -hr.top / span));
      // Hero glides straight UP off the top edge cleanly
      const shiftY = Math.max(0, -hr.top) * 0.42;
      heroCopy.style.transform = `translate3d(0, ${(-shiftY).toFixed(1)}px, 0)`;
      heroCopy.style.opacity = String(Math.max(0, 1 - Math.max(0, hp - 0.14) / 0.42).toFixed(3));
      heroCopy.style.filter = 'none';
      const hideHero = hp > 0.58;
      heroCopy.style.pointerEvents = hideHero ? 'none' : 'auto';
      heroCopy.toggleAttribute('inert', hideHero);

      // Closing 3D Side Walls:
      // Phase 1 (hp 0 -> 0.34): pinch INWARD smoothly toward center & tilt steeper (rotateY ±18 -> ±32deg)
      // Phase 2 (hp 0.34 -> 0.90): glide UPWARD & dissolve softly into white right above the scrubbing bio!
      if (heroMarquee) {
        const closeP = Math.min(1, Math.max(0, hp / 0.34));
        const closeEase = srEaseOutQuart(closeP);
        const exitP = Math.min(1, Math.max(0, (hp - 0.34) / 0.56));
        const exitEase = Math.pow(exitP, 1.35);
        const wallShift = Math.max(0, -hr.top) * 0.48;
        const wallFade = Math.max(0, 1 - exitEase);
        const isMob = window.innerWidth <= 760;
        const insetStart = isMob ? -22 : -9.5;
        const insetClose = isMob ? -5.5 : -0.5;
        const currentInset = insetStart + (insetClose - insetStart) * closeEase - exitP * 4;
        const ry = (isMob ? 22 : 18) + closeEase * 12;
        heroMarquee.style.transform = `translate3d(0, ${(-wallShift).toFixed(1)}px, 0)`;
        heroMarquee.style.setProperty('--m3d-op', String(wallFade.toFixed(3)));
        heroMarquee.style.setProperty('--close-x', `${currentInset.toFixed(2)}vw`);
        heroMarquee.style.setProperty('--close-ry', `${ry.toFixed(1)}deg`);
        const vis = wallFade > 0.01 ? 'visible' : 'hidden';
        heroMarquee.style.visibility = vis;
        if (heroMarquee.parentElement) heroMarquee.parentElement.style.visibility = vis;
        if (wallFade > 0.02) heroM3d.wake();
      }
    }

    // Frame 3: Word-by-Word Scroll-Scrubbed Reveal + Yellow Marker Wipe (exact "For [7+ years] I've designed..."!)
    if (scrubWords.length && storyWrap) {
      if (reduced) {
        scrubWords.forEach((w) => { w.style.opacity = '1'; w.style.filter = 'none'; });
        markerEls.forEach((m) => m.classList.add('is-on'));
      } else {
        const sr = storyWrap.getBoundingClientRect();
        // Progress 0 when story enters bottom 76% of screen -> 1 when story reaches top 16%
        const startY = vh * 0.78;
        const endY = -sr.height * 0.42;
        const storyP = Math.min(1, Math.max(0, (startY - sr.top) / Math.max(1, startY - endY)));
        const total = scrubWords.length;
        const spread = 4.2;
        scrubWords.forEach((w, i) => {
          const wp = Math.min(1, Math.max(0, (storyP * (total + spread * 1.4) - i) / spread));
          const op = 0.08 + wp * 0.92;
          const blur = (1 - wp) * 4.5;
          w.style.opacity = op.toFixed(3);
          w.style.filter = blur > 0.15 ? `blur(${blur.toFixed(1)}px)` : 'none';
        });
        markerEls.forEach((m) => {
          const idx = Number(m.dataset.markerIdx || 2);
          const mp = Math.min(1, Math.max(0, (storyP * (total + spread * 1.4) - idx) / spread));
          m.style.backgroundSize = `${(mp * 100).toFixed(1)}% 84%`;
        });
      }
    }

    // A2. Clean Row-Aligned Scroll Lift on Tracks Grid & Podium Bar (zero crooked card offset!)
    if (!reduced && tracksSection) {
      const tr = tracksSection.getBoundingClientRect();
      if (tr.top < vh * 1.2 && tr.bottom > -vh * 0.3) {
        const tp = (vh * 0.5 - (tr.top + tr.height * 0.5)) / Math.max(1, vh);
        trackCards.forEach((card, i) => {
          const row = Math.floor(i / 2);
          card.style.setProperty('--scy', `${(tp * (row * -5)).toFixed(1)}px`);
        });
        if (podiumBar) {
          const pr = podiumBar.getBoundingClientRect();
          const pp = Math.min(1, Math.max(0, (vh - pr.top) / (vh * 0.65)));
          const pe = srEaseOutQuart(pp);
          podiumBar.style.transform = `translate3d(0, ${((1 - pe) * 24).toFixed(1)}px, 0) scale(${(0.965 + pe * 0.035).toFixed(3)})`;
        }
      }
    }

    // B. 3D Highlight Showcase Card (scroll parallax + tilt + pointer tilt; CSS rotate handles slide flip!)
    if (!reduced && tiltCard && hlSection) {
      const r = hlSection.getBoundingClientRect();
      if (r.top < vh * 1.2 && r.bottom > -vh * 0.2) {
        const mid = (vh * 0.5 - (r.top + r.height * 0.5)) / vh;
        const ty = -mid * 36;
        const rx = Math.max(-12, Math.min(12, mid * 11 + hoverRx));
        const ry = Math.max(-14, Math.min(14, 7 - mid * 8 + hoverRy));
        const sc = 0.96 + (1 - Math.min(1, Math.abs(mid) * 1.2)) * 0.04;
        tiltCard.style.transform = `perspective(1100px) translate3d(0, ${ty.toFixed(1)}px, 0) rotateX(${rx.toFixed(2)}deg) rotateY(${ry.toFixed(2)}deg) scale(${sc.toFixed(3)})`;
      }
    }

    // C. Scroll-pinned 5-Step Ruler progression + live progress bar fill
    if (rulerSection) {
      const rr = rulerSection.getBoundingClientRect();
      const scrollable = Math.max(1, rr.height - vh);
      const prog = Math.min(1, Math.max(0, -rr.top / scrollable));
      if (rulerFill) rulerFill.style.transform = `scaleX(${prog.toFixed(4)})`;
      if (performance.now() > manualLockUntil && rr.top <= 40 && rr.bottom >= vh * 0.35) {
        const idx = Math.min(JOURNEY_STEPS.length - 1, Math.floor(prog * JOURNEY_STEPS.length));
        if (idx !== activeStep) setStep(idx, true);
      }
    }

    // D. Reveal Curtain entrance (live 6-lane 3D perspective tunnel — exact Bi math!)
    if (revealSpacer && darkCurtain) {
      const sr = revealSpacer.getBoundingClientRect();
      const exposed = Math.min(1, Math.max(0, (vh - sr.top) / Math.max(1, sr.height)));
      darkCurtain.classList.toggle('is-revealed', exposed > 0.015);
      if (!reduced && curtainMarquee) {
        const eased = srEaseOutQuart(exposed);
        // Exact Bi dolly: 0.4 * perspective(350) * (1 - sr(progress)) = 140px -> 0px
        const dolly = (1 - eased) * 140;
        curtainMarquee.style.setProperty('--m3d-dolly', `${dolly.toFixed(1)}px`);
        curtainMarquee.style.setProperty('--m3d-op', String(Math.min(1, 0.25 + eased * 0.75).toFixed(3)));
        curtainMarquee.style.setProperty('--m3d-spread', `${((1 - eased) * 5).toFixed(2)}vw`);
        if (exposed > 0.015) curtainM3d.wake();
      }
      if (bottomDock) bottomDock.classList.remove('is-dimmed');
    }

    // D2. Dynamic liquid gooey SVG blur morph on dock responding to scroll velocity
    if (gooBlur && !reduced) {
      const blur = Math.min(10.5, 8.0 + Math.abs(velocity) * 0.08);
      gooBlur.setAttribute('stdDeviation', blur.toFixed(2));
    }

    // E. Dock active section spy
    let activeId = '';
    for (const s of scrollSections) {
      if (!s.el) continue;
      const rect = s.el.getBoundingClientRect();
      if (rect.top <= vh * 0.45 && rect.bottom >= vh * 0.2) activeId = s.id;
    }
    dockLinks.forEach((a) => a.classList.toggle('is-active', a.dataset.dockLink === activeId));

    if (wheelActive || Math.abs(targetY - smoothY) > 0.35 || (!reduced && Math.abs(velocity) > 0.25)) {
      raf = requestAnimationFrame(renderFrame);
    }
  };

  const kick = () => { if (!raf && running) raf = requestAnimationFrame(renderFrame); };
  const onWheel = (e) => {
    if (!canSmoothWheel || e.ctrlKey || e.metaKey) return;
    if (isInsideScrollable(e.target)) return;
    if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
    e.preventDefault();
    const dy = e.deltaMode === 1 ? e.deltaY * 32 : e.deltaMode === 2 ? e.deltaY * window.innerHeight : e.deltaY;
    if (!wheelActive) {
      wheelCurrent = window.scrollY || 0;
      wheelTarget = wheelCurrent;
      wheelActive = true;
    }
    const maxScroll = Math.max(0, document.documentElement.scrollHeight - (window.innerHeight || 800));
    wheelTarget = Math.min(maxScroll, Math.max(0, wheelTarget + dy));
    kick();
  };
  const cancelWheel = () => { wheelActive = false; };
  if (canSmoothWheel) {
    window.addEventListener('wheel', onWheel, { passive: false });
    window.addEventListener('mousedown', cancelWheel, { passive: true });
    window.addEventListener('keydown', cancelWheel, { passive: true });
  }
  window.addEventListener('scroll', kick, { passive: true });
  window.addEventListener('resize', kick, { passive: true });
  cleanups.push(() => {
    running = false;
    wheelActive = false;
    if (raf) cancelAnimationFrame(raf);
    if (canSmoothWheel) {
      window.removeEventListener('wheel', onWheel);
      window.removeEventListener('mousedown', cancelWheel);
      window.removeEventListener('keydown', cancelWheel);
    }
    window.removeEventListener('scroll', kick);
    window.removeEventListener('resize', kick);
  });
  kick();

  // 3. Staggered reveal-sharpen & hand-drawn SVG underline IntersectionObserver
  const reveals = Array.from(root.querySelectorAll('[data-fd-reveal]'));
  const hlEls = Array.from(root.querySelectorAll('[data-hl-draw]'));
  if (reduced) {
    reveals.forEach((el) => el.classList.add('is-in'));
    hlEls.forEach((el) => el.classList.add('is-on'));
  } else {
    const io = new IntersectionObserver(
      (entries) => {
        entries.forEach((e) => {
          if (e.isIntersecting) {
            e.target.classList.add('is-in');
            e.target.classList.add('is-on');
            io.unobserve(e.target);
          }
        });
      },
      { threshold: 0.14, rootMargin: '0px 0px -30px 0px' }
    );
    [...reveals, ...hlEls].forEach((el) => io.observe(el));
    cleanups.push(() => io.disconnect());
  }

  // 4. Optical Blur-Out / Sharpen Carousel (matches floo.design rl-blur-out & rl-sharpen!)
  let hIdx = 0;
  const hQuote = root.querySelector('[data-hl-quote]');
  const hBy = root.querySelector('[data-hl-by]');
  const hRole = root.querySelector('[data-hl-role]');
  const hCount = root.querySelector('[data-hl-count]');
  const switchHl = (dir) => {
    hIdx = (hIdx + dir + HIGHLIGHTS.length) % HIGHLIGHTS.length;
    const item = HIGHLIGHTS[hIdx];
    const apply = () => {
      if (hQuote) hQuote.textContent = `“${item.quote}”`;
      if (hBy) hBy.textContent = item.by;
      if (hRole) hRole.textContent = item.role;
      if (hCount) hCount.textContent = `${hIdx + 1} of ${HIGHLIGHTS.length}`;
    };
    if (reduced || !hQuote) { apply(); return; }
    hQuote.classList.remove('is-sharpen');
    hQuote.classList.add('is-blur-out');
    // Subtle card tilt bump matching transition: rotate .9s var(--ease)
    if (tiltCard) tiltCard.dataset.turn = String(hIdx % 2 === 0 ? -1 : 1);
    setTimeout(() => {
      apply();
      hQuote.classList.remove('is-blur-out');
      void hQuote.offsetWidth;
      hQuote.classList.add('is-sharpen');
    }, 220);
  };
  root.querySelector('[data-hl-prev]')?.addEventListener('click', () => switchHl(-1));
  root.querySelector('[data-hl-next]')?.addEventListener('click', () => switchHl(1));

  // 5. Magnetic hover on primary CTAs
  if (!reduced) {
    root.querySelectorAll('[data-magnetic]').forEach((btn) => {
      const onMove = (e) => {
        if (e.pointerType !== 'mouse') return;
        const r = btn.getBoundingClientRect();
        const x = ((e.clientX - r.left) / r.width - 0.5) * 9;
        const y = ((e.clientY - r.top) / r.height - 0.5) * 7;
        btn.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`;
      };
      const onLeave = () => { btn.style.transform = ''; };
      btn.addEventListener('pointermove', onMove);
      btn.addEventListener('pointerleave', onLeave);
      cleanups.push(() => {
        btn.removeEventListener('pointermove', onMove);
        btn.removeEventListener('pointerleave', onLeave);
      });
    });
  }

  // 6. Track card 3D perspective pointer tilt + radial glow
  if (!reduced) {
    root.querySelectorAll('.fd-track-card').forEach((card) => {
      const onMove = (e) => {
        if (e.pointerType !== 'mouse') return;
        const r = card.getBoundingClientRect();
        const px = (e.clientX - r.left) / r.width;
        const py = (e.clientY - r.top) / r.height;
        card.style.setProperty('--gx', `${(px * 100).toFixed(1)}%`);
        card.style.setProperty('--gy', `${(py * 100).toFixed(1)}%`);
        card.style.setProperty('--trx', `${((0.5 - py) * 7).toFixed(2)}deg`);
        card.style.setProperty('--try', `${((px - 0.5) * 8).toFixed(2)}deg`);
      };
      const onLeave = () => {
        card.style.setProperty('--trx', '0deg');
        card.style.setProperty('--try', '0deg');
      };
      card.addEventListener('pointermove', onMove);
      card.addEventListener('pointerleave', onLeave);
      cleanups.push(() => {
        card.removeEventListener('pointermove', onMove);
        card.removeEventListener('pointerleave', onLeave);
      });
    });
  }

  // Tracks fold/expand ("Show more" / "Show less" matching floo.design .fl-fold!)
  const flFold = root.querySelector('[data-fl-fold]');
  const flToggle = root.querySelector('[data-fl-toggle]');
  if (flFold && flToggle) {
    flToggle.addEventListener('click', () => {
      const folded = flFold.classList.toggle('is-folded');
      flToggle.textContent = folded ? 'Show more' : 'Show less';
      flToggle.setAttribute('aria-expanded', folded ? 'false' : 'true');
    });
  }

  // 7. Login, clean in-page anchor scrolling (keeps URL free of stale #hashes), & back-to-top
  root.querySelectorAll('[data-open-login]').forEach((el) => el.addEventListener('click', onOpenLogin));
  root.querySelectorAll('a[href^="#"]').forEach((link) => {
    link.addEventListener('click', (e) => {
      const href = link.getAttribute('href');
      if (!href || href === '#') return;
      if (href === '#top') {
        e.preventDefault();
        window.scrollTo({ top: 0, behavior: reduced ? 'auto' : 'smooth' });
        if (window.location.hash) window.history.replaceState(null, '', window.location.pathname + window.location.search);
        return;
      }
      const target = root.querySelector(href);
      if (!target) return;
      e.preventDefault();
      target.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'start' });
      if (window.location.hash) window.history.replaceState(null, '', window.location.pathname + window.location.search);
    });
  });
  root.querySelector('[data-dock-top]')?.addEventListener('click', () => {
    window.scrollTo({ top: 0, behavior: reduced ? 'auto' : 'smooth' });
    if (window.location.hash) window.history.replaceState(null, '', window.location.pathname + window.location.search);
  });

  activeCleanup = () => cleanups.forEach((fn) => fn());
}

const PUBLIC_CACHE_KEY = 'sc_public_cache_v1';

function readPublicCache() {
  try {
    const raw = localStorage.getItem(PUBLIC_CACHE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function writePublicCache(data) {
  try {
    localStorage.setItem(PUBLIC_CACHE_KEY, JSON.stringify(data));
  } catch {
    // ignore storage quota errors
  }
}

function renderScheduleHtml(schedule, settled = false) {
  const list = Array.isArray(schedule) ? schedule : [];
  if (!list.length) {
    return `<p class="fd-sub">${settled ? 'Official 24-hour schedule will be published here shortly.' : 'Syncing live schedule…'}</p>`;
  }
  return list
    .map(
      (s, i) => `
      <div class="fd-tl-row fd-tl-row-anim" style="--d:${Math.min(i * 45, 270)}ms">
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
      </div>`
    )
    .join('');
}

function renderAnnouncementsHtml(announcements) {
  const list = Array.isArray(announcements) ? announcements : [];
  if (!list.length) return '<p class="fd-sub">No announcements yet.</p>';
  return list
    .map(
      (a) => `
      <div class="fd-notice-item">
        <div class="fd-notice-top">
          <strong>${esc(a.title)}</strong>
          ${a.priority === 'urgent' ? badge('Urgent', 'red') : a.priority === 'important' ? badge('Important', 'amber') : ''}
        </div>
        <p>${esc(a.message)}</p>
        <small>${esc(fmtIst(a.created_at))}</small>
      </div>`
    )
    .join('');
}

function applyAppearance(appearance) {
  if (!appearance || typeof appearance !== 'object') return;
  if (appearance.theme === 'light' || appearance.theme === 'dark') {
    document.documentElement.dataset.theme = appearance.theme;
    localStorage.setItem('sc_theme', appearance.theme);
  }
  if (['studio', 'gold', 'mono', 'pastel', 'ocean', 'sage'].includes(appearance.palette)) {
    document.documentElement.dataset.palette = appearance.palette;
    localStorage.setItem('sc_palette', appearance.palette);
  }
}

export function renderPublicLanding(container, { onOpenLogin }) {
  teardownLanding();

  // Instant 0ms render from cached snapshot (or clean static defaults) — no blocking "Loading..." flash!
  const cached = readPublicCache();
  const data = cached && typeof cached === 'object'
    ? cached
    : { event: null, schedule: [], announcements: [], stats: {} };
  if (data.appearance) applyAppearance(data.appearance);

  const tracks = Array.isArray(data.tracks) && data.tracks.length ? data.tracks : OFFICIAL_TRACKS;
  const teamsCount = data.stats?.teamsCount ?? 0;
  const labsCount = data.stats?.labsCount ?? 6;

  // Shared SHASTRA 3D marquee deck — crisp minimal gallery tiles + ghost frames (zero text clutter!)
  const deck = [
    { kind: 'logo' },
    { kind: 'lit', k: '01', v: 'AI & ML', sub: 'Track Winner', tone: 'indigo' },
    { kind: 'ghost' },
    { kind: 'lit', k: 'RUBRIC', v: '6 × 10', sub: '60 Total Marks', tone: 'ink' },
    { kind: 'lit', k: '02', v: 'Cyber & Web3', sub: 'Track Winner', tone: 'emerald' },
    { kind: 'ghost' },
    { kind: 'lit', k: 'PODIUM', v: 'Top 3', sub: '+ 6 Track Champs', tone: 'amber' },
    { kind: 'lit', k: '03', v: 'IoT & Smart', sub: 'Track Winner', tone: 'sky' },
    { kind: 'ghost' },
    { kind: 'lit', k: '04', v: 'MedTech', sub: 'Track Winner', tone: 'rose' },
    { kind: 'lit', k: 'BUILD', v: '24 Hrs', sub: 'Non-stop Sprint', tone: 'slate' },
    { kind: 'ghost' },
    { kind: 'lit', k: '05', v: 'FinTech', sub: 'Track Winner', tone: 'violet' },
    { kind: 'lit', k: '06', v: 'Open Innov.', sub: 'No Boundaries', tone: 'teal' },
  ];

  const renderM3dLane = (indices, theme = 'dark') => {
    const cards = indices
      .map((i) => {
        const c = deck[i % deck.length];
        if (c.kind === 'ghost') return `<div class="fd-m3d-card is-ghost is-${theme}"></div>`;
        if (c.kind === 'logo') {
          return `<div class="fd-m3d-card is-logo"><img src="/assets/shastra-logo.webp?v=1" width="680" height="383" loading="lazy" decoding="async" alt="" /></div>`;
        }
        return `<div class="fd-m3d-card is-lit is-${theme} tone-${c.tone}"><span>${esc(c.k)}</span><div class="fd-m3d-bottom"><strong>${esc(c.v)}</strong><small>${esc(c.sub)}</small></div></div>`;
      })
      .join('');
    return `<div class="fd-m3d-lane" data-m3d-lane><div class="fd-m3d-track" data-m3d-track><div class="fd-m3d-chunk">${cards}</div><div class="fd-m3d-chunk" aria-hidden="true">${cards}</div></div></div>`;
  };

  const renderM3dWall = (attr, theme) => `
    <div class="fd-m3d-stage is-${theme}" ${attr} aria-hidden="true">
      <div class="fd-m3d-wall is-left">
        ${renderM3dLane([0, 1, 2, 3, 4], theme)}
        ${renderM3dLane([5, 6, 7, 8, 9], theme)}
        ${renderM3dLane([10, 11, 12, 13, 2], theme)}
      </div>
      <div class="fd-m3d-wall is-right">
        ${renderM3dLane([3, 8, 1, 11, 6], theme)}
        ${renderM3dLane([12, 2, 9, 4, 0], theme)}
        ${renderM3dLane([7, 13, 5, 10, 2], theme)}
      </div>
    </div>
  `;

  container.innerHTML = `
    <div class="fd-landing hl-armed" id="top">
      <!-- Real SVG Liquid Gooey Filter (exact floo.design thick wet liquid necks!) -->
      <svg width="0" height="0" style="position:absolute" aria-hidden="true">
        <defs>
          <filter id="fd-goo">
            <feGaussianBlur id="fd-goo-blur" in="SourceGraphic" stdDeviation="8" result="blur" />
            <feColorMatrix in="blur" mode="matrix" values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 24 -10" result="goo" />
            <feComposite in="SourceGraphic" in2="goo" operator="atop" />
          </filter>
        </defs>
      </svg>

      <!-- Razor-thin live scroll progress indicator -->
      <div class="fd-scroll-prog" aria-hidden="true"><i data-scroll-prog></i></div>

      <!-- MAIN WHITE ROUNDED SHEET (reveals fixed dark 3D curtain beneath!) -->
      <div class="fd-sheet">
        <main id="main-content">
          <!-- 1. HERO + VISIBLE 3D SIDE STRIPS (Frame 1) -> CLEAN UPWARD EXIT (Frame 2) -> FOCUS BIO (Frame 3)! -->
          <section class="fd-intro-zone" data-hero-pinned>
            <div class="fd-intro-walls" aria-hidden="true">
              ${renderM3dWall('data-hero-marquee', 'light')}
              <div class="fd-intro-walls-fade"></div>
            </div>

            <div class="fd-intro-hero">
              <div class="fd-hero-inner" data-fd-hero>
                <div class="fd-emblem fd-enter" style="--ed:0ms" aria-hidden="true">
                  <img src="/assets/shastra-logo.webp?v=1" width="680" height="383" fetchpriority="high" decoding="async" alt="" />
                </div>

                <div class="fd-brand-row fd-enter" style="--ed:80ms">
                  <span class="fd-brand-name">SHASTRA 2027</span>
                  <span class="fd-status-pill">
                    <i class="fd-lamp" aria-hidden="true"></i>
                    24-Hour Hackathon
                  </span>
                </div>

                <h1 class="fd-h1 fd-sharpen-in">
                  <span class="fd-line-mask"><span class="fd-line-rise" style="--ed:150ms">Mind Over Weapon</span></span>
                  <span class="fd-line-mask"><span class="fd-line-rise" style="--ed:240ms">24-hour hackathon</span></span>
                </h1>

                <div class="fd-hero-ctas fd-enter" style="--ed:340ms">
                  <button type="button" class="fd-btn-dark fd-btn-orbit fd-sheen" data-open-login data-magnetic>
                    <span class="fd-btn-inner">${icon('login', 15)} Portal Sign In</span>
                  </button>
                  <a href="#tracks" class="fd-btn-soft" data-magnetic>
                    Explore tracks ${icon('arrowRight', 15)}
                  </a>
                </div>

                <p class="fd-mono-note fd-enter" style="--ed:420ms">CodeZen • CGC University Mohali • Feb 20–21, 2027</p>
              </div>
            </div>

            <!-- Frame 3: Word-by-word scroll-scrubbed bio + yellow marker highlight! -->
            <div class="fd-story" data-fd-story>
              <p class="fd-story-p">
                ${wrapScrubWords('Built for')} <span class="hl-marker" data-hl-marker data-marker-idx="2"><span class="fd-scrub-w" data-scrub-w>1,000+</span> <span class="fd-scrub-w" data-scrub-w>participants</span></span> ${wrapScrubWords('across 24 continuous hours of building — bringing teams, lab coordinators, judges, and CodeZen leadership into one calm platform.')}
              </p>
              <p class="fd-story-p">
                ${wrapScrubWords('Across 6 official tracks every arena crowns its own Track Winner alongside 1st, 2nd & 3rd Overall — scored uniformly on a 6 criteria × 10 max marks rubric.')}
              </p>
              <p class="fd-story-p">
                ${wrapScrubWords('From QR check-in and team-wise lab seating to locked judging and private My Venue passes — every step stays simple, fair, and fast all night long.')}
              </p>
              <nav class="fd-quick-links" style="margin-top:24px" aria-label="Section links">
                <a href="#tracks">Tracks</a>
                <a href="#highlights">Highlights</a>
                <a href="#process">Process</a>
                <a href="#schedule">Schedule</a>
                <a href="#faq">FAQ</a>
                <button type="button" data-open-login>Portal</button>
              </nav>
            </div>
          </section>

          <!-- 2. FULL-BLEED 2x2 TRACKS SHOWCASE GRID + FOLD/EXPAND (exact floo.design #work .fl-fold!) -->
          <section class="fd-work-section" id="tracks">
            <div class="fd-wrap fd-section-top" style="margin-block-end:32px" data-fd-reveal>
              <div>
                <p class="fd-eyebrow-mono">Tracks &amp; Themes • 06 Arenas</p>
                <h2 class="fd-h2 fd-reveal-blur">Build what ${hlSpan('matters most.')}</h2>
              </div>
              <p class="fd-sub">
                Every track crowns its own champion alongside <strong>1st, 2nd &amp; 3rd Overall</strong> —
                all scored uniformly on a <strong>6×10 = 60</strong> rubric.
              </p>
            </div>

            <div class="fd-fl-fold is-folded" data-fl-fold>
              <div class="fd-fl-grid">
                ${tracks.map((t, i) => {
                  const num = String(t.number || i + 1).padStart(2, '0');
                  const tones = ['onyx', 'sky', 'sage', 'pearl', 'violet', 'ember'];
                  const shortLabels = ['AI & ML', 'Cyber', 'IoT', 'MedTech', 'FinTech', 'Open'];
                  const tone = tones[i % tones.length];
                  return `
                    <article class="fd-fl-card is-${tone}" data-fd-reveal style="--d:${Math.min(i * 45, 220)}ms">
                      <div class="fd-fl-art" aria-hidden="true">
                        <span class="fd-fl-ghost">${esc(shortLabels[i % shortLabels.length])}</span>
                        <span class="fd-fl-orb"></span>
                        <span class="fd-fl-gridlines"></span>
                      </div>
                      <button type="button" class="fd-fl-hover-pill" data-open-login>View Portal ↗</button>
                      <div class="fd-fl-overlay">
                        <div class="fd-fl-title-wrap">
                          <span class="fd-fl-num">Track ${num}</span>
                          <h3>${esc(t.name)}</h3>
                          <p>${esc(t.description || t.desc || '')}</p>
                        </div>
                        <div class="fd-fl-pills">
                          <span>Winner Crowned</span>
                          <span>6×10 = 60</span>
                        </div>
                      </div>
                    </article>
                  `;
                }).join('')}
              </div>
              <div class="fd-fl-more">
                <button type="button" class="fd-btn-soft fd-fl-toggle" data-fl-toggle aria-expanded="false">Show more</button>
              </div>
            </div>

            <div class="fd-wrap">
              <div class="fd-podium-bar" style="margin-top:42px" data-fd-reveal>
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
            </div>
          </section>

          <!-- 3. HALFTONE DOT-MATRIX WAVE + TILTED 3D CARD + OPTICAL BLUR/SHARPEN CAROUSEL -->
          <section class="fd-rl" id="highlights" aria-label="Event highlights">
            <canvas class="fd-dot-canvas" data-dot-canvas aria-hidden="true"></canvas>
            <div class="fd-wrap fd-rl-inner">
              <div class="fd-tilt-frame" data-fd-tilt>
                <div class="fd-tilt-shine" aria-hidden="true"></div>
                <div class="fd-tilt-logo">
                  <img src="/assets/shastra-logo.webp?v=1" width="680" height="383" loading="lazy" decoding="async" alt="SHASTRA — Mind Over Weapon, by CodeZen" />
                </div>
                <div class="fd-tilt-stats">
                  <div><strong>1,000+</strong><span>Target</span></div>
                  <div><strong>24h</strong><span>Build</span></div>
                  <div><strong data-stat-teams>${esc(teamsCount)}</strong><span data-lbl-teams>${teamsCount === 1 ? 'Team' : 'Teams'}</span></div>
                  <div><strong data-stat-labs>${esc(labsCount)}</strong><span data-lbl-labs>${labsCount === 1 ? 'Lab' : 'Labs'}</span></div>
                </div>
                <div class="fd-tilt-foot">
                  <span class="fd-mono-muted">Event Overview</span>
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

          <!-- 4. STICKY SCROLL-PINNED 5-STEP RULER (exact floo.design .sl__pin!) -->
          <section class="fd-ruler-scroll" id="process" data-ruler-scroll>
            <div class="fd-ruler-pin">
              <div class="fd-wrap">
                <div class="fd-center-head" data-fd-reveal>
                  <h2 class="fd-h2-split fd-reveal-blur">
                    <strong>5 steps</strong> <span>from ${hlSpan('registration to winners')}</span>
                  </h2>
                  <p class="fd-mono-note" style="margin-top:10px">Scroll or click any step</p>
                </div>

                <div class="fd-ruler-wrap">
                  <div class="fd-step-mob-pill-wrap">
                    <span class="fd-step-mob-pill" data-step-mob-pill>${esc(JOURNEY_STEPS[0].label)}</span>
                  </div>
                  <div class="fd-ruler" data-ruler-track role="group" aria-label="Hackathon flow steps">
                    <span class="fd-ruler-glider" data-ruler-glider aria-hidden="true"></span>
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
                    <div class="fd-ruler-progress" aria-hidden="true"><i data-ruler-fill></i></div>
                    <div class="fd-step-body" data-step-body>
                      <div class="fd-step-grid">
                        <div class="fd-step-copy">
                          <div class="fd-step-meta-row">
                            <span class="fd-mono-tag" data-step-num>01 / 05</span>
                            <span class="fd-mono-muted" data-step-meta>${esc(JOURNEY_STEPS[0].meta)}</span>
                          </div>
                          <h3 class="fd-step-title" data-step-title>${esc(JOURNEY_STEPS[0].title)}</h3>
                          <p data-step-desc>${esc(JOURNEY_STEPS[0].desc)}</p>
                        </div>
                        <div class="fd-sl-art-stage" aria-hidden="true">
                          <div class="fd-sl-art fd-sl-art-soft" data-sl-art-soft></div>
                          <div class="fd-sl-art fd-sl-art-sharp is-in" data-sl-art-sharp>
                            <span class="fd-sl-art-kicker">${esc(JOURNEY_STEPS[0].artKicker)}</span>
                            <strong class="fd-sl-art-val">${esc(JOURNEY_STEPS[0].artValue)}</strong>
                            <span class="fd-sl-art-sub">${esc(JOURNEY_STEPS[0].artSub)}</span>
                            <div class="fd-sl-art-bars">
                              ${JOURNEY_STEPS[0].artBars.map((h) => `<i style="--bh:${h}%"></i>`).join('')}
                            </div>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </section>

          <!-- 5. OPERATIONS, IN PRACTICE (exact floo.design #experience accordion + monogram badges + mono strip!) -->
          <section class="fd-wrap fd-section" id="operations">
            <div class="fd-center-head" data-fd-reveal>
              <h2 class="fd-h2-split fd-reveal-blur">
                <strong>Operations, in practice.</strong> <span>Every role runs inside its own clear boundary.</span>
              </h2>
            </div>

            <div class="fd-exp-acc">
              ${[
                {
                  mono: 'A', bg: '#16161a', name: 'Admin Command Centre', role: 'Organisers · Leadership', tag: 'Full Ops',
                  bullets: [
                    'Live check-in overview, participant roster & CSV import with duplicate checks',
                    'Team-wise lab seating with capacity protection and shift coordination',
                    'Judge progress tracking, winner podium export, announcements & audit trail',
                  ],
                  chips: ['Overview', 'Lab Seating', 'Reports', 'Roles & Access'],
                },
                {
                  mono: 'L', bg: '#4f46e5', name: 'Lab Coordinator Desk', role: 'Assigned Lab Only', tag: 'Lab Only',
                  bullets: [
                    'Tracks individual participant IN/OUT strictly inside the assigned lab shift',
                    'Records reason and timestamp for every exit with instant return toggle',
                    'Zero campus-gate or GPS tracking — calm, privacy-respecting floor ops',
                  ],
                  chips: ['IN/OUT Log', 'Assigned Shift', 'Team View'],
                },
                {
                  mono: 'J', bg: '#059669', name: 'Judge Evaluation Portal', role: 'Assigned Teams Only', tag: 'Assigned',
                  bullets: [
                    'Uniform 6 criteria × 10 max marks = 60 total across all 6 tracks',
                    'Judges only view and score their own assigned teams confidentially',
                    'Final submissions lock immediately to keep rankings fair and tamper-free',
                  ],
                  chips: ['6×10 Rubric', 'Confidential', 'Locked Submit'],
                },
                {
                  mono: 'P', bg: '#d97706', name: 'Participant My Venue', role: 'Private Venue Pass', tag: 'Private',
                  bullets: [
                    'Clean, distraction-free slip showing exact assigned lab and seat block',
                    'Manual refresh keeps the experience fast and lightweight during peak hours',
                    'Complete isolation from admin, movement logs, and judging scores',
                  ],
                  chips: ['My Venue', 'Fast & Light', 'Private'],
                },
                {
                  mono: 'V', bg: '#0284c7', name: 'Volunteers & Live Ops', role: 'Shift Attendance', tag: '24h Shift',
                  bullets: [
                    'Organised volunteer teams with clear reporting shifts and responsibilities',
                    'Instant on-ground incident notes and timely event announcements',
                    'Smooth coordination from morning check-in through final prize ceremony',
                  ],
                  chips: ['Shifts', 'Announcements', 'Support'],
                },
              ].map((item, i) => `
                <details class="fd-exp-acc-item" ${i === 0 ? 'open' : ''} data-fd-reveal style="--d:${i * 45}ms">
                  <summary class="fd-exp-acc-sum">
                    <span class="fd-exp-mono" style="background:${item.bg}">${item.mono}</span>
                    <span class="fd-exp-acc-meta">
                      <strong>${esc(item.name)}</strong>
                      <small>${esc(item.role)}</small>
                    </span>
                    <span class="fd-exp-acc-right">
                      <span class="fd-mono-muted">${esc(item.tag)}</span>
                      <i class="fd-plus" aria-hidden="true"></i>
                    </span>
                  </summary>
                  <div class="fd-exp-acc-body">
                    <ul>${item.bullets.map((b) => `<li>${esc(b)}</li>`).join('')}</ul>
                    <div class="fd-mono-pills">${item.chips.map((c) => `<span>${esc(c)}</span>`).join('')}</div>
                  </div>
                </details>
              `).join('')}
            </div>

            <div class="fd-skills-strip" data-fd-reveal>
              <p class="fd-mono-muted">Built for SHASTRA 2027</p>
              <div class="fd-mono-pills is-center">
                ${['6 Official Tracks', '6×10 Uniform Rubric', 'QR Check-in', 'Team-Wise Labs', 'Lab-Only IN/OUT', 'Locked Judging', '6 Track Winners', 'Overall Top 3', 'IST Timings'].map((s) => `<span>${esc(s)}</span>`).join('')}
              </div>
            </div>
          </section>

          <!-- 6. SCHEDULE (IST) & LIVE ANNOUNCEMENTS -->
          <section class="fd-wrap fd-section" id="schedule">
            <div class="fd-section-top" data-fd-reveal>
              <div>
                <p class="fd-eyebrow-mono">Run of Show • Asia/Kolkata</p>
                <h2 class="fd-h2 fd-reveal-blur">24-hour schedule.</h2>
              </div>
              <p class="fd-sub">All event timings shown in Indian Standard Time (IST).</p>
            </div>

            <div class="fd-sched-split">
              <div class="fd-clean-card" data-fd-reveal>
                <div class="fd-clean-head">
                  <strong>Event Timeline</strong>
                  <span class="fd-mono-tag">24-Hour Run</span>
                </div>
                <div class="fd-tl" data-schedule-list>
                  ${renderScheduleHtml(data.schedule)}
                </div>
              </div>

              <div class="fd-clean-card" id="updates" data-fd-reveal style="--d:80ms">
                <div class="fd-clean-head">
                  <strong>Announcements</strong>
                  <span class="fd-status-pill is-sm"><i class="fd-lamp" aria-hidden="true"></i>Live</span>
                </div>
                <div class="fd-notices" data-announcements-list>
                  ${renderAnnouncementsHtml(data.announcements)}
                </div>
              </div>
            </div>
          </section>

          <!-- 7. FAQ ACCORDION (exact floo.design centered #f3f4f7 rounded cards!) -->
          <section class="fd-wrap fd-section" id="faq">
            <div class="fd-center-head" data-fd-reveal>
              <h2 class="fd-h2-split fd-reveal-blur">
                <strong>Before we start.</strong> <span>FAQ</span>
              </h2>
            </div>
            <div class="fd-faq-cards" data-fd-reveal>
              ${FAQ_ITEMS.map((item, i) => `
                <details class="fd-faq-card" ${i === 0 ? 'open' : ''}>
                  <summary>
                    <span class="fd-faq-q">${esc(item.q)}</span>
                    <i class="fd-plus" aria-hidden="true"></i>
                  </summary>
                  <p>${esc(item.a)}</p>
                </details>
              `).join('')}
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

      <!-- TRANSPARENT SPACER: scrolling past .fd-sheet uncovers the FIXED dark 3D wall underneath! -->
      <div class="fd-reveal-spacer" data-reveal-spacer aria-hidden="true"></div>

      <!-- 9. LIVE 6-LANE 3D PERSPECTIVE DARK CURTAIN (exact Bi config + ghost frames!) -->
      <section class="fd-dark-curtain" data-fd-curtain aria-label="Open Command Portal">
        ${renderM3dWall('data-curtain-marquee', 'dark')}
        <div class="fd-curtain-vignette" aria-hidden="true"></div>

        <div class="fd-curtain-center">
          <p class="fd-curtain-kicker">Let’s build yours</p>
          <button type="button" class="fd-curtain-pill fd-sheen-dark" data-open-login data-magnetic>
            <span class="fd-curtain-emblem" aria-hidden="true">
              <img src="/assets/shastra-logo.webp?v=1" width="680" height="383" loading="lazy" decoding="async" alt="" />
            </span>
            <span class="fd-curtain-text">
              <strong>Open Command Portal</strong>
              <small>One portal, every hackathon role</small>
            </span>
          </button>
        </div>
      </section>

      <!-- 10. REAL LIQUID GOOEY BOTTOM PILL DOCK (SVG feGaussianBlur + feColorMatrix!) -->
      <nav class="fd-dock-wrap" data-fd-dock aria-label="Floating navigation">
        <div class="fd-dock-goo" aria-hidden="true">
          <span class="fd-blob is-logo"></span>
          <span class="fd-blob is-nav"></span>
          <span class="fd-blob is-cta"></span>
        </div>
        <div class="fd-dock-content">
          <button type="button" class="fd-dock-logo" data-dock-top aria-label="Back to top">
            <img src="/assets/shastra-logo.webp?v=1" width="680" height="383" loading="lazy" decoding="async" alt="" />
          </button>
          <div class="fd-dock-links">
            <a href="#tracks" data-dock-link="tracks">Tracks</a>
            <span aria-hidden="true">|</span>
            <a href="#process" data-dock-link="process">Process</a>
            <span aria-hidden="true">|</span>
            <a href="#schedule" data-dock-link="schedule">Schedule</a>
          </div>
          <button type="button" class="fd-dock-cta fd-sheen" data-open-login>
            ${icon('login', 13)} Sign In
          </button>
        </div>
      </nav>
    </div>
  `;

  mountLandingInteractions(container, { onOpenLogin });

  // Always start cleanly at the top hero on refresh (clear any leftover #updates / #schedule hash)
  if ('scrollRestoration' in window.history) window.history.scrollRestoration = 'manual';
  if (window.location.hash) {
    window.history.replaceState(null, '', window.location.pathname + window.location.search);
  }
  window.scrollTo(0, 0);

  // Non-blocking background sync — updates dynamic slots cleanly without flashing/reloading the page
  api('/api/v1/public/event')
    .then((fresh) => {
      if (!fresh || !container.querySelector('.fd-landing')) return;
      writePublicCache(fresh);
      if (fresh.appearance) applyAppearance(fresh.appearance);
      const tEl = container.querySelector('[data-stat-teams]');
      const tLbl = container.querySelector('[data-lbl-teams]');
      const lEl = container.querySelector('[data-stat-labs]');
      const lLbl = container.querySelector('[data-lbl-labs]');
      const sEl = container.querySelector('[data-schedule-list]');
      const aEl = container.querySelector('[data-announcements-list]');
      if (tEl && fresh.stats?.teamsCount !== undefined) {
        tEl.textContent = String(fresh.stats.teamsCount);
        if (tLbl) tLbl.textContent = fresh.stats.teamsCount === 1 ? 'Team' : 'Teams';
      }
      if (lEl && fresh.stats?.labsCount !== undefined) {
        lEl.textContent = String(fresh.stats.labsCount);
        if (lLbl) lLbl.textContent = fresh.stats.labsCount === 1 ? 'Lab' : 'Labs';
      }
      if (sEl && Array.isArray(fresh.schedule)) sEl.innerHTML = renderScheduleHtml(fresh.schedule, true);
      if (aEl && Array.isArray(fresh.announcements)) aEl.innerHTML = renderAnnouncementsHtml(fresh.announcements);
    })
    .catch(() => {
      const sEl = container.querySelector('[data-schedule-list]');
      if (sEl) sEl.innerHTML = renderScheduleHtml([], true);
    });
}

export function renderLoginPage(container, { onBack, onLoggedIn }) {
  teardownLanding();
  container.innerHTML = `
    <div class="fd-auth">
      <div class="fd-auth-bg" aria-hidden="true"></div>
      <main id="main-content" class="fd-auth-shell">
        <button type="button" class="fd-auth-back" id="auth-back-btn">← Back to SHASTRA 2027</button>
        <div class="fd-auth-card">
          <div class="fd-auth-brand">
            <span class="fd-auth-emblem" aria-hidden="true">
              <img src="/assets/shastra-logo.webp?v=1" width="680" height="383" fetchpriority="high" decoding="async" alt="SHASTRA — Mind Over Weapon, by CodeZen" />
            </span>
            <span class="fd-status-pill is-sm"><i class="fd-lamp" aria-hidden="true"></i>SHASTRA 2027</span>
          </div>
          <div class="fd-auth-head">
            <h1>Sign in to Portal</h1>
            <p>One calm workspace for participants, lab coordinators, judges, and CodeZen leadership.</p>
          </div>
          <form id="login-form" class="fd-auth-form">
            <div class="fd-auth-field">
              <label for="login-email">Email address</label>
              <input id="login-email" name="email" type="email" autocomplete="email" required placeholder="you@example.com" />
            </div>
            <div class="fd-auth-field">
              <label for="login-password">Password</label>
              <input id="login-password" name="password" type="password" autocomplete="current-password" required placeholder="Enter password" />
            </div>
            <div id="login-error" class="alert alert-red" hidden></div>
            <button type="submit" class="fd-auth-submit" id="login-submit-btn">Sign In</button>
          </form>
        </div>
        <p class="fd-auth-foot">CodeZen • CGC University Mohali • Feb 20–21, 2027</p>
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
}
