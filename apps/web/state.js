// Safe escaping, IST formatting, currency, and role helpers

export function esc(val) {
  return String(val ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export function fmtIst(isoUtc, includeDate = true) {
  if (!isoUtc) return '—';
  try {
    const opts = includeDate
      ? { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', hour12: true }
      : { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hour12: true };
    return new Intl.DateTimeFormat('en-IN', opts).format(new Date(isoUtc));
  } catch {
    return String(isoUtc);
  }
}

export function fmtInr(amount) {
  const n = Number(amount || 0);
  return '₹' + n.toLocaleString('en-IN');
}

export function initials(name) {
  if (!name) return '?';
  return name.trim().split(/\s+/).slice(0, 2).map((p) => p[0]).join('').toUpperCase();
}

export function timeAgo(isoUtc) {
  if (!isoUtc) return '—';
  const diffMin = Math.round((Date.now() - new Date(isoUtc).getTime()) / 60000);
  if (diffMin < 1) return 'Just now';
  if (diffMin < 60) return `${diffMin}m ago`;
  const hrs = Math.floor(diffMin / 60);
  if (hrs < 24) return `${hrs}h ${diffMin % 60}m ago`;
  return fmtIst(isoUtc);
}

export const ADMIN_ROLES = new Set(['super_admin', 'event_admin', 'president', 'vp', 'gen_sec', 'joint_sec']);

export const OFFICIAL_TRACKS = [
  {
    number: 1,
    name: 'Artificial Intelligence & Emerging Technologies',
    description: 'Building intelligent solutions using AI, Machine Learning, Generative AI, and automation to solve real-world problems.',
  },
  {
    number: 2,
    name: 'Cybersecurity, Blockchain & Digital Trust',
    description: 'Developing secure digital systems, protecting sensitive data, preventing cyber threats, and exploring blockchain-based innovations.',
  },
  {
    number: 3,
    name: 'Smart Cities, IoT & Sustainable Innovation',
    description: 'Creating smart solutions through IoT, connected devices, intelligent infrastructure, smart agriculture, and sustainable technologies.',
  },
  {
    number: 4,
    name: 'Healthcare, MedTech & Social Impact',
    description: 'Using technology to improve healthcare accessibility, digital health services, medical innovation, and societal well-being.',
  },
  {
    number: 5,
    name: 'FinTech, EdTech & Digital Transformation',
    description: 'Transforming finance and education through digital platforms, intelligent financial solutions, and innovative learning technologies.',
  },
  {
    number: 6,
    name: 'Open Innovation – Beyond Boundaries',
    description: 'An open platform where participants can identify real-world challenges and develop innovative solutions using any technology, domain, or approach. There are no restrictions on the problem statement or technology.',
  },
];

export function defaultPortalForRole(role) {
  if (ADMIN_ROLES.has(role) || role === 'checkin_coordinator') return 'admin';
  if (role === 'lab_coordinator') return 'coordinator';
  if (role === 'judge') return 'judge';
  return 'participant';
}

export function roleLabel(role) {
  const map = {
    super_admin: 'Super Admin',
    event_admin: 'Event Admin',
    president: 'President',
    vp: 'Vice President',
    gen_sec: 'General Secretary',
    joint_sec: 'Joint Secretary',
    checkin_coordinator: 'Check-in Coordinator',
    lab_coordinator: 'Lab Coordinator',
    judge: 'Judge',
    volunteer: 'Volunteer',
    security_staff: 'Security Staff',
    team_leader: 'Team Leader',
    participant: 'Participant',
    mentor: 'Mentor',
  };
  return map[role] || role;
}
