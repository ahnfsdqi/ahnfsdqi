import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const configPath = path.join(__dirname, 'config.json');
const outDir = path.join(__dirname, 'cards');

const W = 980;
const FONT_DISPLAY = `'Arial Black', 'Impact', 'Segoe UI Black', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif`;
const FONT_SANS = `'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif`;
const FONT_MONO = `'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace`;

const esc = (str = '') =>
  String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

const SPIDEY_LANG_COLORS = [
  '#E23636', // Spider-Red
  '#0074E4', // Web Blue
  '#FFD700', // Comic Yellow
  '#38BDF8', // Sky Blue
  '#F97316'  // Pop Orange
];

async function fetchGitHubData(username, token) {
  if (!token) {
    console.warn('[WARN] GITHUB_TOKEN tidak ditemukan. Menggunakan data fallback untuk preview lokal.');
    return buildFallbackData(username);
  }

  const query = `
    query($login: String!) {
      user(login: $login) {
        followers { totalCount }
        repositories(first: 100, ownerAffiliations: OWNER, isFork: false, privacy: PUBLIC) {
          totalCount
          nodes {
            stargazerCount
            languages(first: 5, orderBy: { field: SIZE, direction: DESC }) {
              edges {
                size
                node { name color }
              }
            }
          }
        }
        contributionsCollection {
          contributionCalendar {
            totalContributions
            weeks {
              contributionDays {
                date
                contributionCount
                weekday
              }
            }
          }
        }
      }
    }
  `;

  try {
    const res = await fetch('https://api.github.com/graphql', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        'User-Agent': 'ahnfsdqi-spidey-profile-generator'
      },
      body: JSON.stringify({ query, variables: { login: username } })
    });

    if (!res.ok) {
      throw new Error(`GitHub API HTTP ${res.status}: ${await res.text()}`);
    }

    const json = await res.json();
    if (json.errors) {
      throw new Error(`GraphQL Error: ${JSON.stringify(json.errors)}`);
    }

    const user = json.data.user;
    const repos = user.repositories.nodes || [];
    const totalRepos = user.repositories.totalCount || 0;
    const totalStars = repos.reduce((sum, r) => sum + (r.stargazerCount || 0), 0);

    // Language aggregation
    const langMap = new Map();
    for (const repo of repos) {
      for (const edge of repo.languages?.edges || []) {
        const name = edge.node.name;
        const prev = langMap.get(name) || { name, size: 0 };
        prev.size += edge.size;
        langMap.set(name, prev);
      }
    }
    const totalLangSize = Array.from(langMap.values()).reduce((s, l) => s + l.size, 0) || 1;
    const topLanguages = Array.from(langMap.values())
      .sort((a, b) => b.size - a.size)
      .slice(0, 5)
      .map((l, idx) => ({
        name: l.name,
        color: SPIDEY_LANG_COLORS[idx % SPIDEY_LANG_COLORS.length],
        percent: Math.round((l.size / totalLangSize) * 100)
      }));

    // Contribution days & streaks
    const calendar = user.contributionsCollection.contributionCalendar;
    const weeks = calendar.weeks || [];
    const days = weeks.flatMap(w => w.contributionDays || []);

    let longestStreak = 0;
    let running = 0;
    let currentStreak = 0;

    for (const d of days) {
      if (d.contributionCount > 0) {
        running++;
        if (running > longestStreak) longestStreak = running;
      } else {
        running = 0;
      }
    }

    for (let i = days.length - 1; i >= 0; i--) {
      if (days[i].contributionCount > 0) {
        currentStreak++;
      } else if (i === days.length - 1) {
        continue;
      } else {
        break;
      }
    }

    // Monthly totals (last 12 months)
    const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const now = new Date();
    const monthlyLabels = [];
    for (let i = 11; i >= 0; i--) {
      const dt = new Date(now.getFullYear(), now.getMonth() - i, 1);
      monthlyLabels.push({
        key: `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`,
        label: monthNames[dt.getMonth()],
        count: 0
      });
    }
    const labelMap = new Map(monthlyLabels.map(m => [m.key, m]));
    for (const d of days) {
      const key = d.date.slice(0, 7);
      if (labelMap.has(key)) labelMap.get(key).count += d.contributionCount;
    }

    const bestMonth = monthlyLabels.reduce((best, cur) => (cur.count > best.count ? cur : best), monthlyLabels[0]);

    return {
      totalContributions: calendar.totalContributions,
      longestStreak,
      currentStreak,
      totalStars,
      totalRepos,
      followers: user.followers.totalCount,
      bestMonth,
      monthly: monthlyLabels,
      topLanguages: topLanguages.length ? topLanguages : buildFallbackData(username).topLanguages,
      weeks: weeks.slice(-26),
      updatedAt: new Date().toISOString().slice(0, 10)
    };
  } catch (err) {
    console.warn(`[WARN] Gagal fetch GitHub API (${err.message}). Menggunakan data fallback.`);
    return buildFallbackData(username);
  }
}

function buildFallbackData() {
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const counts = [14, 18, 12, 22, 34, 16, 20, 26, 28, 31, 24, 29];
  const monthly = months.map((label, i) => ({ key: `2026-${String(i + 1).padStart(2, '0')}`, label, count: counts[i] }));
  const weeks = [];
  for (let w = 0; w < 26; w++) {
    const contributionDays = [];
    for (let d = 0; d < 7; d++) {
      const val = (w * 7 + d) % 6 === 0 ? 6 : (w + d) % 4 === 0 ? 4 : (w * d) % 3 === 0 ? 2 : (w + d) % 2 === 0 ? 1 : 0;
      contributionDays.push({ date: `2026-W${w}-D${d}`, contributionCount: val, weekday: d });
    }
    weeks.push({ contributionDays });
  }
  return {
    totalContributions: 274,
    longestStreak: 16,
    currentStreak: 6,
    totalStars: 11,
    totalRepos: 18,
    followers: 8,
    bestMonth: { label: 'May', count: 34 },
    monthly,
    topLanguages: [
      { name: 'JavaScript', color: '#E23636', percent: 38 },
      { name: 'TypeScript', color: '#0074E4', percent: 26 },
      { name: 'Python', color: '#FFD700', percent: 19 },
      { name: 'Dart', color: '#38BDF8', percent: 12 },
      { name: 'CSS', color: '#F97316', percent: 5 }
    ],
    weeks,
    updatedAt: new Date().toISOString().slice(0, 10)
  };
}

function cornerWeb(x, y, scaleX = 1, scaleY = 1, color = '#FFFFFF', opacity = 0.14) {
  return `
  <g transform="translate(${x}, ${y}) scale(${scaleX}, ${scaleY})" opacity="${opacity}" fill="none" stroke="${color}" stroke-width="1.8" stroke-linecap="round">
    <line x1="0" y1="0" x2="155" y2="0"/>
    <line x1="0" y1="0" x2="142" y2="52"/>
    <line x1="0" y1="0" x2="108" y2="108"/>
    <line x1="0" y1="0" x2="52" y2="142"/>
    <line x1="0" y1="0" x2="0" y2="155"/>
    <path d="M 38 0 Q 28 22 35 13 Q 24 30 27 27 Q 18 36 13 35 Q 10 38 0 38"/>
    <path d="M 74 0 Q 62 18 69 25 Q 50 44 52 52 Q 34 62 25 69 Q 16 66 0 74"/>
    <path d="M 112 0 Q 95 28 105 38 Q 76 66 79 79 Q 52 94 38 105 Q 24 98 0 112"/>
    <path d="M 148 0 Q 126 38 139 51 Q 102 88 106 106 Q 68 126 51 139 Q 32 130 0 148"/>
  </g>`;
}

function commonStyles(t) {
  return `
  <style>
    @keyframes spiderSense {
      0%, 100% { opacity: 1; transform: scale(1); }
      50% { opacity: 0.25; transform: scale(1.12); }
    }
    @keyframes webFloat {
      0%, 100% { transform: translateY(0px) rotate(var(--r, 0deg)); }
      50% { transform: translateY(-6px) rotate(var(--r, 0deg)); }
    }
    @keyframes webSwing {
      0%, 100% { transform: translateY(0px); }
      50% { transform: translateY(5px); }
    }
    @keyframes barPulse {
      0%, 100% { opacity: 1; }
      50% { opacity: 0.78; }
    }
    @keyframes gaugeGlow {
      0%, 100% { filter: brightness(1); }
      50% { filter: brightness(1.18); }
    }
    .sense-pulse {
      transform-box: fill-box;
      transform-origin: center;
      animation: spiderSense 1.45s ease-in-out infinite;
    }
    .sense-pulse-delay {
      transform-box: fill-box;
      transform-origin: center;
      animation: spiderSense 1.45s ease-in-out 0.45s infinite;
    }
    .float-slow {
      animation: webSwing 3.6s ease-in-out infinite;
    }
    .float-alt {
      animation: webSwing 4.2s ease-in-out 0.8s infinite;
    }
    .bar-anim {
      animation: barPulse 2.8s ease-in-out infinite;
    }
    .gauge-anim {
      animation: gaugeGlow 3s ease-in-out infinite;
    }
  </style>`;
}

function comicPanel(x, y, w, h, fill, stroke = '#F8FAFC', shadow = '#E23636', sx = 5, sy = 5) {
  return `
    <rect x="${x + sx}" y="${y + sy}" width="${w}" height="${h}" rx="4" fill="${shadow}"/>
    <rect x="${x}" y="${y}" width="${w}" height="${h}" rx="4" fill="${fill}" stroke="${stroke}" stroke-width="2.5"/>
  `;
}

function renderHero(cfg, data) {
  const t = cfg.theme;
  const H = 350;

  return `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" fill="none" xmlns="http://www.w3.org/2000/svg">
  <defs>
    <pattern id="halftone" width="14" height="14" patternUnits="userSpaceOnUse">
      <circle cx="3" cy="3" r="1.4" fill="${t.webBlue}" opacity="0.22"/>
      <circle cx="10" cy="10" r="1.1" fill="${t.spiderRed}" opacity="0.18"/>
    </pattern>
    <linearGradient id="headRed" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#F24B4B"/>
      <stop offset="55%" stop-color="${t.spiderRed}"/>
      <stop offset="100%" stop-color="#9B1C1C"/>
    </linearGradient>
    <linearGradient id="torsoBlue" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#1D8CFF"/>
      <stop offset="100%" stop-color="#004C99"/>
    </linearGradient>
    <clipPath id="heroClip">
      <rect x="0" y="0" width="${W - 8}" height="${H - 8}" rx="8"/>
    </clipPath>
    <clipPath id="legoHeadClip">
      <rect x="0" y="18" width="112" height="96" rx="26"/>
    </clipPath>
  </defs>

  ${commonStyles(t)}

  <!-- Outer Comic Frame with solid shadow -->
  <rect x="8" y="8" width="${W - 8}" height="${H - 8}" rx="8" fill="${t.spiderRed}"/>
  <g clip-path="url(#heroClip)">
    <rect x="0" y="0" width="${W - 8}" height="${H - 8}" rx="8" fill="${t.bg}"/>
    <rect x="0" y="0" width="${W - 8}" height="${H - 8}" fill="url(#halftone)"/>

    <!-- Dynamic diagonal pop-art slash on right -->
    <polygon points="650,0 972,0 972,342 560,342" fill="${t.panel}" opacity="0.92"/>
    <polygon points="668,0 688,0 598,342 578,342" fill="${t.webBlue}" opacity="0.35"/>
    <polygon points="694,0 704,0 614,342 604,342" fill="${t.comicYellow}" opacity="0.45"/>

    <!-- Corner Spider Webs -->
    ${cornerWeb(0, 0, 1, 1, '#FFFFFF', 0.16)}
    ${cornerWeb(972, 0, -1, 1, '#FFFFFF', 0.22)}
  </g>
  <rect x="1.25" y="1.25" width="${W - 10.5}" height="${H - 10.5}" rx="8" fill="none" stroke="${t.borderLight}" stroke-width="2.5"/>

  <!-- Left Content Area -->
  <!-- Active Status Badge with Spider-Sense lightning -->
  <g transform="translate(38, 36)">
    <!-- Mini Spider-Sense sparks -->
    <path d="M -14 6 L -5 10 L -11 16 L -3 19" stroke="${t.comicYellow}" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" fill="none" class="sense-pulse"/>
    <path d="M 278 4 L 269 10 L 276 15 L 267 21" stroke="${t.spiderRed}" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" fill="none" class="sense-pulse-delay"/>

    <rect x="4" y="4" width="262" height="36" rx="4" fill="${t.ink}"/>
    <rect x="0" y="0" width="262" height="36" rx="4" fill="${t.comicYellow}" stroke="${t.ink}" stroke-width="2.5"/>
    <circle cx="20" cy="18" r="5.5" fill="${t.spiderRed}" stroke="${t.ink}" stroke-width="1.8" class="sense-pulse"/>
    <text x="36" y="23" fill="${t.ink}" font-family="${FONT_DISPLAY}" font-size="13" font-weight="900" letter-spacing="0.04em">${esc(cfg.status.badgeText)}</text>
  </g>

  <!-- Handle tag -->
  <g transform="translate(332, 42)">
    <rect x="0" y="0" width="122" height="24" rx="3" fill="${t.webBlue}" stroke="${t.ink}" stroke-width="2"/>
    <text x="61" y="16" text-anchor="middle" fill="#FFFFFF" font-family="${FONT_MONO}" font-size="11.5" font-weight="700">@${esc(cfg.username)}</text>
  </g>

  <!-- Main Comic Title -->
  <text x="42" y="142" fill="${t.ink}" font-family="${FONT_DISPLAY}" font-size="48" font-weight="900" letter-spacing="-0.02em">${esc(cfg.displayName)}</text>
  <text x="38" y="138" fill="${t.textPrimary}" font-family="${FONT_DISPLAY}" font-size="48" font-weight="900" letter-spacing="-0.02em">${esc(cfg.displayName)}</text>

  <!-- Role Sticker Badge -->
  <g transform="translate(38, 160) rotate(-1.2)">
    <rect x="4" y="4" width="380" height="36" rx="3" fill="${t.ink}"/>
    <rect x="0" y="0" width="380" height="36" rx="3" fill="${t.spiderRed}" stroke="${t.borderLight}" stroke-width="2.2"/>
    <text x="190" y="23.5" text-anchor="middle" fill="#FFFFFF" font-family="${FONT_DISPLAY}" font-size="14" font-weight="900" letter-spacing="0.06em">${esc(cfg.role)}</text>
  </g>

  <text x="40" y="228" fill="${t.comicYellow}" font-family="${FONT_MONO}" font-size="12.5" font-weight="700">&ldquo;${esc(cfg.tagline)}&rdquo;</text>

  <!-- Bottom Meta Chips -->
  <g transform="translate(38, 250)">
    <rect x="3" y="3" width="298" height="36" rx="4" fill="${t.ink}"/>
    <rect x="0" y="0" width="298" height="36" rx="4" fill="${t.panelAlt}" stroke="${t.borderLight}" stroke-width="2"/>
    <text x="16" y="22.5" fill="${t.textSecondary}" font-family="${FONT_MONO}" font-size="11.5">${esc(cfg.university)}</text>

    <rect x="317" y="3" width="206" height="36" rx="4" fill="${t.ink}"/>
    <rect x="314" y="0" width="206" height="36" rx="4" fill="${t.panelAlt}" stroke="${t.borderLight}" stroke-width="2"/>
    <text x="330" y="22.5" fill="${t.textSecondary}" font-family="${FONT_MONO}" font-size="11.5">${esc(cfg.location)}</text>
  </g>

  <text x="40" y="318" fill="${t.textMuted}" font-family="${FONT_MONO}" font-size="10.5" letter-spacing="0.05em">SPIDEY-VERSE // COMIC BENTO  •  SYNC ${esc(data.updatedAt)}</text>

  <!-- Right Panel: Repos & Stars Comic Mini-Cards + Custom LEGO Spider-Man -->
  <!-- Repos Badge -->
  <g transform="translate(626, 206)">
    ${comicPanel(0, 0, 96, 86, t.panelAlt, t.borderLight, t.webBlue, 4, 4)}
    <text x="48" y="26" text-anchor="middle" fill="${t.comicYellow}" font-family="${FONT_MONO}" font-size="10.5" font-weight="700">REPOS</text>
    <text x="48" y="64" text-anchor="middle" fill="${t.textPrimary}" font-family="${FONT_DISPLAY}" font-size="30" font-weight="900">${data.totalRepos}</text>
  </g>

  <!-- Stars Badge -->
  <g transform="translate(626, 98)">
    ${comicPanel(0, 0, 96, 86, t.panelAlt, t.borderLight, t.spiderRed, 4, 4)}
    <text x="48" y="26" text-anchor="middle" fill="${t.comicYellow}" font-family="${FONT_MONO}" font-size="10.5" font-weight="700">STARS</text>
    <text x="48" y="64" text-anchor="middle" fill="${t.textPrimary}" font-family="${FONT_DISPLAY}" font-size="30" font-weight="900">${data.totalStars}</text>
  </g>

  <!-- Floating Comic Stickers -->
  <g class="float-slow" transform="translate(646, 34)">
    <g transform="rotate(-7)">
      <rect x="3" y="3" width="66" height="30" rx="15" fill="${t.ink}"/>
      <rect x="0" y="0" width="66" height="30" rx="15" fill="${t.webBlue}" stroke="${t.borderLight}" stroke-width="2.2"/>
      <text x="33" y="20" text-anchor="middle" fill="#FFFFFF" font-family="${FONT_DISPLAY}" font-size="12" font-weight="900">${esc(cfg.status.stickerText)}</text>
    </g>
  </g>

  <g class="float-alt" transform="translate(866, 26)">
    <g transform="rotate(8)">
      <path d="M 0 0 L 82 0 L 82 30 L 30 30 L 18 42 L 22 30 L 0 30 Z" fill="${t.ink}" transform="translate(3,3)"/>
      <path d="M 0 0 L 82 0 L 82 30 L 30 30 L 18 42 L 22 30 L 0 30 Z" fill="${t.comicYellow}" stroke="${t.ink}" stroke-width="2.2"/>
      <text x="41" y="20" text-anchor="middle" fill="${t.ink}" font-family="${FONT_DISPLAY}" font-size="11" font-weight="900">${esc(cfg.status.shippedText)}</text>
    </g>
  </g>

  <!-- Spider-Sense Zig-Zag Lightning Bolts around LEGO Spider-Man -->
  <g transform="translate(768, 86)">
    <!-- Left bolts -->
    <path d="M -22 14 L -6 28 L -18 36 L 0 50" stroke="${t.comicYellow}" stroke-width="4" stroke-linecap="round" stroke-linejoin="round" fill="none" class="sense-pulse"/>
    <path d="M -30 58 L -10 62 L -20 74 L -2 78" stroke="${t.spiderRed}" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round" fill="none" class="sense-pulse-delay"/>
    <!-- Right bolts -->
    <path d="M 134 12 L 118 28 L 130 36 L 112 50" stroke="${t.spiderRed}" stroke-width="4" stroke-linecap="round" stroke-linejoin="round" fill="none" class="sense-pulse"/>
    <path d="M 142 60 L 122 64 L 132 76 L 114 80" stroke="${t.comicYellow}" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round" fill="none" class="sense-pulse-delay"/>

    <!-- Custom Vector LEGO Spider-Man Minifigure Bust -->
    <g transform="translate(0, 12)">
      <!-- LEGO Stud -->
      <rect x="33" y="0" width="46" height="22" rx="5" fill="url(#headRed)" stroke="${t.ink}" stroke-width="3"/>
      <rect x="39" y="4" width="12" height="12" rx="2" fill="#FFFFFF" opacity="0.22"/>

      <!-- LEGO Head -->
      <g clip-path="url(#legoHeadClip)">
        <rect x="0" y="18" width="112" height="96" rx="26" fill="url(#headRed)"/>
        <!-- Highlight sheen -->
        <path d="M 18 30 Q 12 66 20 100" stroke="#FFFFFF" stroke-width="7" stroke-linecap="round" opacity="0.18" fill="none"/>
        <!-- Web lines on head -->
        <g stroke="${t.ink}" stroke-width="1.6" fill="none" opacity="0.88">
          <line x1="56" y1="18" x2="56" y2="114"/>
          <line x1="56" y1="68" x2="0" y2="34"/>
          <line x1="56" y1="68" x2="112" y2="34"/>
          <line x1="56" y1="68" x2="0" y2="74"/>
          <line x1="56" y1="68" x2="112" y2="74"/>
          <line x1="56" y1="68" x2="22" y2="114"/>
          <line x1="56" y1="68" x2="90" y2="114"/>
          <circle cx="56" cy="68" r="20"/>
          <circle cx="56" cy="68" r="38"/>
          <circle cx="56" cy="68" r="56"/>
        </g>
        <!-- Left Eye (Black outline + white comic lens) -->
        <path d="M 12 48 Q 34 46 50 76 Q 34 90 16 80 Q 10 64 12 48 Z" fill="${t.ink}"/>
        <path d="M 19 56 Q 34 55 44 74 Q 34 83 22 76 Q 17 65 19 56 Z" fill="#F8FAFC"/>
        <!-- Right Eye -->
        <path d="M 100 48 Q 78 46 62 76 Q 78 90 96 80 Q 102 64 100 48 Z" fill="${t.ink}"/>
        <path d="M 93 56 Q 78 55 68 74 Q 78 83 90 76 Q 95 65 93 56 Z" fill="#F8FAFC"/>
      </g>
      <rect x="0" y="18" width="112" height="96" rx="26" fill="none" stroke="${t.ink}" stroke-width="3.2"/>

      <!-- Neck connector -->
      <rect x="28" y="112" width="56" height="10" fill="#7F1D1D" stroke="${t.ink}" stroke-width="2.5"/>

      <!-- Torso / Shoulders -->
      <path d="M -14 122 L 126 122 L 146 218 L -34 218 Z" fill="url(#torsoBlue)" stroke="${t.ink}" stroke-width="3.2" stroke-linejoin="round"/>
      <!-- Red chest panel -->
      <path d="M 12 122 L 100 122 L 94 218 L 18 218 Z" fill="url(#headRed)" stroke="${t.ink}" stroke-width="2.8"/>
      <!-- Torso Web Lines -->
      <g stroke="${t.ink}" stroke-width="1.3" opacity="0.72" fill="none">
        <line x1="56" y1="122" x2="56" y2="218"/>
        <line x1="22" y1="122" x2="30" y2="218"/>
        <line x1="90" y1="122" x2="82" y2="218"/>
        <path d="M 14 148 Q 56 164 98 148"/>
        <path d="M 16 178 Q 56 196 96 178"/>
      </g>
      <!-- Center Black Spider Emblem -->
      <g transform="translate(56, 166)" fill="${t.ink}" stroke="${t.ink}" stroke-width="2.2" stroke-linecap="round">
        <ellipse cx="0" cy="-6" rx="6" ry="7"/>
        <ellipse cx="0" cy="8" rx="8" ry="11"/>
        <!-- Spider legs -->
        <path d="M -5 -8 L -18 -20 L -14 -28" fill="none"/>
        <path d="M 5 -8 L 18 -20 L 14 -28" fill="none"/>
        <path d="M -7 -2 L -22 -10 L -24 2" fill="none"/>
        <path d="M 7 -2 L 22 -10 L 24 2" fill="none"/>
        <path d="M -7 6 L -22 14 L -18 26" fill="none"/>
        <path d="M 7 6 L 22 14 L 18 26" fill="none"/>
      </g>
      <!-- Blue Arm Highlights -->
      <path d="M -4 134 L -18 206" stroke="#FFFFFF" stroke-width="5" stroke-linecap="round" opacity="0.16"/>
      <path d="M 116 134 L 130 206" stroke="#002B5C" stroke-width="6" stroke-linecap="round" opacity="0.4"/>
    </g>
  </g>
</svg>`;
}

function renderMetrics(cfg, data) {
  const t = cfg.theme;
  const H = 290;
  const maxMonth = Math.max(...data.monthly.map(m => m.count), 1);
  const barColors = [t.spiderRed, t.webBlue, t.comicYellow];

  const bars = data.monthly.map((m, i) => {
    const barW = 30;
    const gap = 14;
    const x = 52 + i * (barW + gap);
    const maxH = 88;
    const h = Math.max(10, Math.round((m.count / maxMonth) * maxH));
    const y = 216 - h;
    const isBest = m.label === data.bestMonth.label && m.count === data.bestMonth.count;
    const fill = isBest ? t.comicYellow : barColors[i % barColors.length];
    return `
      <g class="${isBest ? 'bar-anim' : ''}">
        <rect x="${x + 3}" y="${y + 3}" width="${barW}" height="${h}" rx="3" fill="${t.ink}"/>
        <rect x="${x}" y="${y}" width="${barW}" height="${h}" rx="3" fill="${fill}" stroke="${t.ink}" stroke-width="2"/>
        ${isBest ? `<text x="${x + barW / 2}" y="${y - 8}" text-anchor="middle" fill="${t.comicYellow}" font-family="${FONT_DISPLAY}" font-size="10" font-weight="900">TOP</text>` : ''}
        <text x="${x + barW / 2}" y="236" text-anchor="middle" fill="${isBest ? t.comicYellow : t.textSecondary}" font-family="${FONT_MONO}" font-size="10.5" font-weight="700">${esc(m.label.charAt(0))}</text>
      </g>
    `;
  }).join('');

  return `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" fill="none" xmlns="http://www.w3.org/2000/svg">
  <defs>
    <pattern id="halftoneM" width="14" height="14" patternUnits="userSpaceOnUse">
      <circle cx="3" cy="3" r="1.3" fill="${t.comicYellow}" opacity="0.16"/>
    </pattern>
  </defs>
  ${commonStyles(t)}

  <!-- Outer Frame -->
  <rect x="8" y="8" width="${W - 8}" height="${H - 8}" rx="8" fill="${t.webBlue}"/>
  <rect x="1.25" y="1.25" width="${W - 10.5}" height="${H - 10.5}" rx="8" fill="${t.bg}" stroke="${t.borderLight}" stroke-width="2.5"/>
  <rect x="2" y="2" width="${W - 12}" height="${H - 12}" rx="8" fill="url(#halftoneM)"/>

  <!-- Left Large Comic Panel: 12M Contributions -->
  ${comicPanel(26, 26, 578, 232, t.panel, t.borderLight, t.spiderRed, 6, 6)}
  <text x="52" y="60" fill="${t.comicYellow}" font-family="${FONT_MONO}" font-size="11.5" font-weight="700" letter-spacing="0.08em">TOTAL CONTRIBUTIONS // 12M</text>
  <text x="55" y="112" fill="${t.ink}" font-family="${FONT_DISPLAY}" font-size="52" font-weight="900">${data.totalContributions}</text>
  <text x="52" y="108" fill="${t.textPrimary}" font-family="${FONT_DISPLAY}" font-size="52" font-weight="900">${data.totalContributions}</text>
  <g transform="translate(230, 74)">
    <rect x="0" y="0" width="128" height="26" rx="3" fill="${t.webBlue}" stroke="${t.ink}" stroke-width="2"/>
    <text x="64" y="17" text-anchor="middle" fill="#FFFFFF" font-family="${FONT_MONO}" font-size="10.5" font-weight="700">COMIC VELOCITY</text>
  </g>
  ${bars}

  <!-- Right 2x2 Bento Stat Panels -->
  <!-- Current Streak -->
  ${comicPanel(626, 26, 154, 104, t.panel, t.borderLight, t.spiderRed, 5, 5)}
  <text x="646" y="54" fill="${t.textMuted}" font-family="${FONT_MONO}" font-size="10.5" font-weight="700" letter-spacing="0.06em">CURRENT STREAK</text>
  <text x="646" y="96" fill="${t.spiderRed}" font-family="${FONT_DISPLAY}" font-size="38" font-weight="900">${data.currentStreak}<tspan font-size="16" fill="${t.textPrimary}"> d</tspan></text>
  <text x="646" y="116" fill="${t.textSecondary}" font-family="${FONT_MONO}" font-size="10">active run</text>

  <!-- Longest Streak -->
  ${comicPanel(798, 26, 150, 104, t.panel, t.borderLight, t.webBlue, 5, 5)}
  <text x="818" y="54" fill="${t.textMuted}" font-family="${FONT_MONO}" font-size="10.5" font-weight="700" letter-spacing="0.06em">LONGEST STREAK</text>
  <text x="818" y="96" fill="${t.webBlue}" font-family="${FONT_DISPLAY}" font-size="38" font-weight="900">${data.longestStreak}<tspan font-size="16" fill="${t.textPrimary}"> d</tspan></text>
  <text x="818" y="116" fill="${t.textSecondary}" font-family="${FONT_MONO}" font-size="10">all-time high</text>

  <!-- Best Month -->
  ${comicPanel(626, 154, 154, 104, t.comicYellow, t.ink, t.ink, 5, 5)}
  <text x="646" y="182" fill="${t.ink}" font-family="${FONT_MONO}" font-size="10.5" font-weight="700" letter-spacing="0.06em">BEST MONTH</text>
  <text x="646" y="224" fill="${t.ink}" font-family="${FONT_DISPLAY}" font-size="32" font-weight="900">${esc(data.bestMonth.label.toUpperCase())}</text>
  <text x="646" y="244" fill="${t.ink}" font-family="${FONT_MONO}" font-size="10.5" font-weight="700">${data.bestMonth.count} commits</text>

  <!-- Followers -->
  ${comicPanel(798, 154, 150, 104, t.panel, t.borderLight, t.comicYellow, 5, 5)}
  <text x="818" y="182" fill="${t.textMuted}" font-family="${FONT_MONO}" font-size="10.5" font-weight="700" letter-spacing="0.06em">FOLLOWERS</text>
  <text x="818" y="224" fill="${t.textPrimary}" font-family="${FONT_DISPLAY}" font-size="34" font-weight="900">${data.followers}</text>
  <text x="818" y="244" fill="${t.comicYellow}" font-family="${FONT_MONO}" font-size="10.5" font-weight="700">${data.totalStars} stars</text>
</svg>`;
}

function renderStack(cfg, data) {
  const t = cfg.theme;
  const H = 304;
  const barX = 52;
  const barW = 870;

  let cursor = barX;
  const segments = data.topLanguages.map((lang) => {
    const w = Math.max(12, Math.round((lang.percent / 100) * barW));
    const seg = `<rect x="${cursor}" y="76" width="${w}" height="24" fill="${lang.color}" stroke="${t.ink}" stroke-width="1.8"/>`;
    cursor += w;
    return seg;
  }).join('');

  const legend = data.topLanguages.map((lang, i) => {
    const x = 52 + i * 176;
    return `
      <rect x="${x}" y="114" width="14" height="14" rx="2" fill="${lang.color}" stroke="${t.ink}" stroke-width="1.8"/>
      <text x="${x + 22}" y="125" fill="${t.textPrimary}" font-family="${FONT_MONO}" font-size="11.5" font-weight="700">${esc(lang.name)} <tspan fill="${t.comicYellow}">${lang.percent}%</tspan></text>
    `;
  }).join('');

  const renderGroup = (title, items, startX, badgeColor, textColor = '#FFFFFF') => {
    const chips = items.map((item, idx) => {
      const col = idx % 2;
      const row = Math.floor(idx / 2);
      const cx = startX + col * 142;
      const cy = 192 + row * 38;
      return `
        <rect x="${cx + 3}" y="${cy + 3}" width="130" height="28" rx="3" fill="${t.ink}"/>
        <rect x="${cx}" y="${cy}" width="130" height="28" rx="3" fill="${t.panelAlt}" stroke="${t.borderLight}" stroke-width="1.8"/>
        <text x="${cx + 65}" y="${cy + 18}" text-anchor="middle" fill="${t.textPrimary}" font-family="${FONT_MONO}" font-size="11" font-weight="600">${esc(item)}</text>
      `;
    }).join('');
    return `
      <rect x="${startX}" y="156" width="194" height="24" rx="3" fill="${badgeColor}" stroke="${t.ink}" stroke-width="2"/>
      <text x="${startX + 97}" y="172" text-anchor="middle" fill="${textColor}" font-family="${FONT_DISPLAY}" font-size="10.5" font-weight="900" letter-spacing="0.05em">${esc(title)}</text>
      ${chips}
    `;
  };

  return `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" fill="none" xmlns="http://www.w3.org/2000/svg">
  <defs>
    <pattern id="halftoneS" width="14" height="14" patternUnits="userSpaceOnUse">
      <circle cx="4" cy="4" r="1.3" fill="${t.spiderRed}" opacity="0.18"/>
    </pattern>
    <clipPath id="gaugeClip">
      <rect x="${barX}" y="76" width="${barW}" height="24" rx="4"/>
    </clipPath>
  </defs>
  ${commonStyles(t)}

  <!-- Outer Frame -->
  <rect x="8" y="8" width="${W - 8}" height="${H - 8}" rx="8" fill="${t.comicYellow}"/>
  <rect x="1.25" y="1.25" width="${W - 10.5}" height="${H - 10.5}" rx="8" fill="${t.bg}" stroke="${t.borderLight}" stroke-width="2.5"/>
  <rect x="2" y="2" width="${W - 12}" height="${H - 12}" rx="8" fill="url(#halftoneS)"/>

  <!-- Inner Comic Panel -->
  ${comicPanel(26, 26, 922, 246, t.panel, t.borderLight, t.ink, 5, 5)}

  <text x="52" y="58" fill="${t.comicYellow}" font-family="${FONT_MONO}" font-size="11.5" font-weight="700" letter-spacing="0.08em">POWER GAUGE // LANGUAGE ALLOCATION</text>
  <text x="922" y="58" text-anchor="end" fill="${t.spiderRed}" font-family="${FONT_DISPLAY}" font-size="14" font-weight="900">MAIN: ${esc((data.topLanguages[0]?.name || 'JavaScript').toUpperCase())}</text>

  <!-- Power Gauge Bar -->
  <rect x="${barX + 4}" y="80" width="${barW}" height="24" rx="4" fill="${t.ink}"/>
  <g clip-path="url(#gaugeClip)" class="gauge-anim">
    <rect x="${barX}" y="76" width="${barW}" height="24" fill="${t.panelAlt}"/>
    ${segments}
  </g>
  <rect x="${barX}" y="76" width="${barW}" height="24" rx="4" fill="none" stroke="${t.borderLight}" stroke-width="2.5"/>

  ${legend}

  <line x1="52" y1="142" x2="922" y2="142" stroke="${t.border}" stroke-width="2" stroke-dasharray="6 4"/>

  ${renderGroup('FRONTEND & UI/UX', cfg.techStack.frontend.slice(0, 4), 52, t.spiderRed, '#FFFFFF')}
  ${renderGroup('BACKEND & API', cfg.techStack.backend.slice(0, 4), 350, t.webBlue, '#FFFFFF')}
  ${renderGroup('MOBILE & DATA', cfg.techStack.mobileData.slice(0, 4), 648, t.comicYellow, t.ink)}
</svg>`;
}

function renderSpotlight(cfg, data) {
  const t = cfg.theme;
  const H = 418;
  const accents = [t.spiderRed, t.webBlue, t.comicYellow];

  const projectCards = cfg.spotlight.slice(0, 3).map((proj, idx) => {
    const cardW = 296;
    const gap = 18;
    const x = 26 + idx * (cardW + gap);
    const y = 66;
    const shadowColor = accents[idx % accents.length];

    const tags = proj.tags.slice(0, 3).map((tag, ti) => {
      const tx = x + 18 + ti * 88;
      return `
        <rect x="${tx + 2}" y="${y + 130}" width="80" height="24" rx="3" fill="${t.ink}"/>
        <rect x="${tx}" y="${y + 128}" width="80" height="24" rx="3" fill="${t.panelAlt}" stroke="${t.borderLight}" stroke-width="1.5"/>
        <text x="${tx + 40}" y="${y + 143.5}" text-anchor="middle" fill="${t.textPrimary}" font-family="${FONT_MONO}" font-size="9.5" font-weight="600">${esc(tag)}</text>
      `;
    }).join('');

    // Wrap description cleanly across 2 lines
    const words = proj.desc.split(' ');
    let line1 = '';
    let line2 = '';
    for (const w of words) {
      if ((line1 + ' ' + w).trim().length <= 40) line1 = (line1 + ' ' + w).trim();
      else line2 = (line2 + ' ' + w).trim();
    }
    if (line2.length > 42) line2 = line2.slice(0, 39) + '...';

    return `
      ${comicPanel(x, y, cardW, 174, t.panel, t.borderLight, shadowColor, 5, 5)}
      <!-- Top color ribbon -->
      <rect x="${x + 1.25}" y="${y + 1.25}" width="${cardW - 2.5}" height="8" fill="${shadowColor}"/>

      <!-- Title -->
      <text x="${x + 18}" y="${y + 42}" fill="${t.textPrimary}" font-family="${FONT_DISPLAY}" font-size="16.5" font-weight="900">${esc(proj.name)}</text>

      <!-- Comic Status Badge -->
      <rect x="${x + cardW - 68}" y="${y + 22}" width="52" height="24" rx="3" fill="${proj.statusBg}" stroke="${t.ink}" stroke-width="2"/>
      <text x="${x + cardW - 42}" y="${y + 38}" text-anchor="middle" fill="${proj.statusText}" font-family="${FONT_DISPLAY}" font-size="10.5" font-weight="900">${esc(proj.status)}</text>

      <!-- Description -->
      <text x="${x + 18}" y="${y + 78}" fill="${t.textSecondary}" font-family="${FONT_SANS}" font-size="12">${esc(line1)}</text>
      <text x="${x + 18}" y="${y + 98}" fill="${t.textSecondary}" font-family="${FONT_SANS}" font-size="12">${esc(line2)}</text>

      ${tags}
    `;
  }).join('');

  // 26-week Activity Heatmap (Spidey Red-Yellow-Blue scale)
  const cell = 15;
  const cgap = 6;
  const gridStartX = 330;
  const gridStartY = 278;

  const spideyHeat = (count) => {
    if (count === 0) return '#1E2433';
    if (count === 1) return '#004C99';
    if (count <= 3) return t.webBlue;
    if (count <= 5) return t.comicYellow;
    return t.spiderRed;
  };

  let heatCells = '';
  data.weeks.slice(-26).forEach((w, wi) => {
    w.contributionDays.forEach((d, di) => {
      const cx = gridStartX + wi * (cell + cgap);
      const cy = gridStartY + di * (cell + cgap);
      heatCells += `<rect x="${cx}" y="${cy}" width="${cell}" height="${cell}" rx="2.5" fill="${spideyHeat(d.contributionCount)}" stroke="${t.ink}" stroke-width="1"/>`;
    });
  });

  return `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" fill="none" xmlns="http://www.w3.org/2000/svg">
  <defs>
    <pattern id="halftoneP" width="14" height="14" patternUnits="userSpaceOnUse">
      <circle cx="4" cy="4" r="1.3" fill="${t.webBlue}" opacity="0.18"/>
    </pattern>
  </defs>
  ${commonStyles(t)}

  <!-- Outer Frame -->
  <rect x="8" y="8" width="${W - 8}" height="${H - 8}" rx="8" fill="${t.spiderRed}"/>
  <rect x="1.25" y="1.25" width="${W - 10.5}" height="${H - 10.5}" rx="8" fill="${t.bg}" stroke="${t.borderLight}" stroke-width="2.5"/>
  <rect x="2" y="2" width="${W - 12}" height="${H - 12}" rx="8" fill="url(#halftoneP)"/>

  <!-- Section Title Sticker -->
  <g transform="translate(26, 20)">
    <rect x="3" y="3" width="224" height="30" rx="3" fill="${t.ink}"/>
    <rect x="0" y="0" width="224" height="30" rx="3" fill="${t.comicYellow}" stroke="${t.ink}" stroke-width="2.2"/>
    <text x="112" y="20" text-anchor="middle" fill="${t.ink}" font-family="${FONT_DISPLAY}" font-size="13" font-weight="900" letter-spacing="0.06em">FEATURED MISSIONS</text>
  </g>
  <text x="948" y="40" text-anchor="end" fill="${t.textMuted}" font-family="${FONT_MONO}" font-size="11" font-weight="700">SELECTED WORKS // 01–03</text>

  ${projectCards}

  <!-- Bottom Heatmap Strip -->
  ${comicPanel(26, 260, 924, 134, t.panel, t.borderLight, t.webBlue, 5, 5)}

  <text x="50" y="294" fill="${t.comicYellow}" font-family="${FONT_MONO}" font-size="11" font-weight="700" letter-spacing="0.08em">ACTIVITY HEATMAP</text>
  <text x="50" y="320" fill="${t.textPrimary}" font-family="${FONT_DISPLAY}" font-size="20" font-weight="900">Last 26 Weeks</text>
  <text x="50" y="344" fill="${t.textSecondary}" font-family="${FONT_MONO}" font-size="11">${data.totalContributions} contributions/yr</text>

  <g transform="translate(50, 360)">
    <text x="0" y="11" fill="${t.textMuted}" font-family="${FONT_MONO}" font-size="10" font-weight="700">LESS</text>
    <rect x="34" y="0" width="12" height="12" rx="2" fill="#1E2433" stroke="${t.ink}"/>
    <rect x="50" y="0" width="12" height="12" rx="2" fill="#004C99" stroke="${t.ink}"/>
    <rect x="66" y="0" width="12" height="12" rx="2" fill="${t.webBlue}" stroke="${t.ink}"/>
    <rect x="82" y="0" width="12" height="12" rx="2" fill="${t.comicYellow}" stroke="${t.ink}"/>
    <rect x="98" y="0" width="12" height="12" rx="2" fill="${t.spiderRed}" stroke="${t.ink}"/>
    <text x="116" y="11" fill="${t.textMuted}" font-family="${FONT_MONO}" font-size="10" font-weight="700">MORE</text>
  </g>

  ${heatCells}
</svg>`;
}

async function main() {
  const cfg = JSON.parse(await fs.readFile(configPath, 'utf-8'));
  const token = process.env.GITHUB_TOKEN || process.env.GH_TOKEN || '';
  const data = await fetchGitHubData(cfg.username, token);

  await fs.mkdir(outDir, { recursive: true });
  await Promise.all([
    fs.writeFile(path.join(outDir, 'hero.svg'), renderHero(cfg, data), 'utf-8'),
    fs.writeFile(path.join(outDir, 'metrics.svg'), renderMetrics(cfg, data), 'utf-8'),
    fs.writeFile(path.join(outDir, 'stack.svg'), renderStack(cfg, data), 'utf-8'),
    fs.writeFile(path.join(outDir, 'spotlight.svg'), renderSpotlight(cfg, data), 'utf-8')
  ]);

  console.log(`[OK] 4 kartu Spidey-Verse Comic Bento (980px) berhasil dibuat di ${outDir}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
