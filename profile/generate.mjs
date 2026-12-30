import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const configPath = path.join(__dirname, 'config.json');
const outDir = path.join(__dirname, 'cards');

const W = 980;
const PAD = 40;
const GAP = 20;

const FONT_DISPLAY = `'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif`;
const FONT_MONO = `'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace`;

/**
 * Strict XML escaper so every generated SVG is 100% valid on GitHub.
 * Never use HTML-only named entities (&ldquo;, &rdquo;, &nbsp;, etc.).
 */
function escapeXml(str = '') {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

const SPIDEY_LANG_COLORS = [
  '#E23636', // Spider-Red
  '#FACC15', // Comic Yellow
  '#3B82F6', // Web Blue Bright
  '#38BDF8', // Sky
  '#94A3B8'  // Slate
];

async function fetchGitHubData(username, token) {
  if (!token) {
    console.warn('[WARN] GITHUB_TOKEN tidak ditemukan. Menggunakan data fallback untuk preview lokal.');
    return buildFallbackData();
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
        'User-Agent': 'ahnfsdqi-spidey-flat-bento'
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
      .slice(0, 4)
      .map((l, idx) => ({
        name: l.name,
        color: SPIDEY_LANG_COLORS[idx % SPIDEY_LANG_COLORS.length],
        percent: Math.round((l.size / totalLangSize) * 100)
      }));

    const calendar = user.contributionsCollection.contributionCalendar;
    const weeks = calendar.weeks || [];
    const days = weeks.flatMap((w) => w.contributionDays || []);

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
    const labelMap = new Map(monthlyLabels.map((m) => [m.key, m]));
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
      topLanguages: topLanguages.length ? topLanguages : buildFallbackData().topLanguages,
      weeks: weeks.slice(-26),
      updatedAt: new Date().toISOString().slice(0, 10)
    };
  } catch (err) {
    console.warn(`[WARN] Gagal fetch GitHub API (${err.message}). Menggunakan data fallback.`);
    return buildFallbackData();
  }
}

function buildFallbackData() {
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const counts = [14, 18, 12, 22, 34, 16, 20, 26, 28, 31, 24, 29];
  const monthly = months.map((label, i) => ({
    key: `2026-${String(i + 1).padStart(2, '0')}`,
    label,
    count: counts[i]
  }));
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
      { name: 'JavaScript', color: '#E23636', percent: 42 },
      { name: 'TypeScript', color: '#FACC15', percent: 26 },
      { name: 'Python', color: '#3B82F6', percent: 20 },
      { name: 'Dart', color: '#38BDF8', percent: 12 }
    ],
    weeks,
    updatedAt: new Date().toISOString().slice(0, 10)
  };
}

function renderHero(cfg, data) {
  const t = cfg.theme;
  const H = 370;

  return `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" fill="none" xmlns="http://www.w3.org/2000/svg">
  <defs>
    <linearGradient id="royalBg" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="${escapeXml(t.heroTop)}"/>
      <stop offset="65%" stop-color="#0E1A47"/>
      <stop offset="100%" stop-color="${escapeXml(t.heroBottom)}"/>
    </linearGradient>
    <radialGradient id="spideyGlow" cx="76%" cy="52%" r="36%">
      <stop offset="0%" stop-color="#3B82F6" stop-opacity="0.32"/>
      <stop offset="100%" stop-color="#0A0E1F" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="legoRed" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#EF4444"/>
      <stop offset="55%" stop-color="${escapeXml(t.spiderRed)}"/>
      <stop offset="100%" stop-color="#991B1B"/>
    </linearGradient>
    <linearGradient id="legoBlue" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#2563EB"/>
      <stop offset="100%" stop-color="#1E3A8A"/>
    </linearGradient>
    <clipPath id="heroFrame">
      <rect x="0" y="0" width="${W}" height="${H}" rx="28"/>
    </clipPath>
    <clipPath id="headClip">
      <rect x="0" y="22" width="124" height="106" rx="30"/>
    </clipPath>
  </defs>

  <style>
    @keyframes sensePulse {
      0%, 100% { opacity: 1; transform: scale(1); }
      50% { opacity: 0.3; transform: scale(1.08); }
    }
    @keyframes floatSoft {
      0%, 100% { transform: translateY(0px); }
      50% { transform: translateY(-7px); }
    }
    .sense-1 { transform-box: fill-box; transform-origin: center; animation: sensePulse 1.6s ease-in-out infinite; }
    .sense-2 { transform-box: fill-box; transform-origin: center; animation: sensePulse 1.6s ease-in-out 0.35s infinite; }
    .sense-3 { transform-box: fill-box; transform-origin: center; animation: sensePulse 1.6s ease-in-out 0.7s infinite; }
    .sticker-a { animation: floatSoft 3.8s ease-in-out infinite; }
    .sticker-b { animation: floatSoft 4.4s ease-in-out 0.8s infinite; }
  </style>

  <g clip-path="url(#heroFrame)">
    <rect x="0" y="0" width="${W}" height="${H}" fill="url(#royalBg)"/>
    <rect x="0" y="0" width="${W}" height="${H}" fill="url(#spideyGlow)"/>

    <!-- Left Content: clean, bold, generous 40px padding -->
    <text x="${PAD + 14}" y="72" fill="${escapeXml(t.comicYellow)}" font-family="${FONT_MONO}" font-size="13" font-weight="700" letter-spacing="0.12em">${escapeXml(cfg.badge)}</text>

    <text x="${PAD + 14}" y="152" fill="${escapeXml(t.textLight)}" font-family="${FONT_DISPLAY}" font-size="64" font-weight="900" letter-spacing="-0.03em">${escapeXml(cfg.firstName)}</text>
    <text x="${PAD + 14}" y="220" fill="${escapeXml(t.textLight)}" font-family="${FONT_DISPLAY}" font-size="58" font-weight="900" letter-spacing="-0.03em">${escapeXml(cfg.lastName)}</text>

    <text x="${PAD + 14}" y="268" fill="${escapeXml(t.textMuted)}" font-family="${FONT_DISPLAY}" font-size="17" font-weight="500">${escapeXml(cfg.bio)}</text>

    <text x="${PAD + 14}" y="318" fill="#93C5FD" font-family="${FONT_MONO}" font-size="13" font-weight="600" letter-spacing="0.04em">${escapeXml(cfg.socialText)}</text>

    <!-- Right Side: Comic Stickers (floating gently) -->
    <g class="sticker-a" transform="translate(612, 84)">
      <g transform="rotate(-10)">
        <polygon points="10,0 32,8 48,0 56,16 78,14 68,30 82,42 62,48 64,62 44,54 28,64 22,50 2,52 14,36 0,24 18,16" fill="${escapeXml(t.comicYellow)}"/>
        <text x="41" y="37" text-anchor="middle" fill="${escapeXml(t.spiderRed)}" font-family="${FONT_DISPLAY}" font-size="15" font-weight="900" letter-spacing="0.03em">BANG!</text>
      </g>
    </g>

    <g class="sticker-b" transform="translate(866, 62)">
      <g transform="rotate(9)">
        <rect x="0" y="0" width="68" height="32" rx="16" fill="${escapeXml(t.spiderRed)}"/>
        <text x="34" y="21" text-anchor="middle" fill="#FFFFFF" font-family="${FONT_DISPLAY}" font-size="13" font-weight="900" letter-spacing="0.05em">DEV!</text>
      </g>
    </g>

    <!-- Right Side: LEGO Spider-Man Vector Bust + 3 Red Spider-Sense Lightning Lines -->
    <g transform="translate(718, 92)">
      <!-- 3 Spider-Sense Red Lightning Bolts around head -->
      <path d="M -28 24 L -10 38 L -22 46 L -4 62" stroke="${escapeXml(t.spiderRed)}" stroke-width="5.5" stroke-linecap="round" stroke-linejoin="round" fill="none" class="sense-1"/>
      <path d="M 148 16 L 130 32 L 144 40 L 126 56" stroke="${escapeXml(t.spiderRed)}" stroke-width="5.5" stroke-linecap="round" stroke-linejoin="round" fill="none" class="sense-2"/>
      <path d="M 160 72 L 138 74 L 148 86 L 126 90" stroke="${escapeXml(t.spiderRed)}" stroke-width="5" stroke-linecap="round" stroke-linejoin="round" fill="none" class="sense-3"/>

      <!-- LEGO Head Stud -->
      <rect x="37" y="0" width="50" height="24" rx="6" fill="url(#legoRed)"/>
      <rect x="44" y="5" width="12" height="14" rx="3" fill="#FFFFFF" opacity="0.2"/>

      <!-- LEGO Head -->
      <g clip-path="url(#headClip)">
        <rect x="0" y="22" width="124" height="106" rx="30" fill="url(#legoRed)"/>
        <path d="M 20 38 Q 14 74 22 110" stroke="#FFFFFF" stroke-width="8" stroke-linecap="round" opacity="0.16" fill="none"/>
        <!-- Minimalist Web Lines -->
        <g stroke="#111827" stroke-width="1.8" fill="none" opacity="0.72">
          <line x1="62" y1="22" x2="62" y2="128"/>
          <line x1="62" y1="76" x2="0" y2="42"/>
          <line x1="62" y1="76" x2="124" y2="42"/>
          <line x1="62" y1="76" x2="0" y2="82"/>
          <line x1="62" y1="76" x2="124" y2="82"/>
          <circle cx="62" cy="76" r="24"/>
          <circle cx="62" cy="76" r="46"/>
        </g>
        <!-- Left Eye -->
        <path d="M 14 54 Q 38 52 56 84 Q 38 100 18 89 Q 12 72 14 54 Z" fill="#0B0C10"/>
        <path d="M 22 63 Q 38 62 49 82 Q 38 92 25 84 Q 20 72 22 63 Z" fill="#F8FAFC"/>
        <!-- Right Eye -->
        <path d="M 110 54 Q 86 52 68 84 Q 86 100 106 89 Q 112 72 110 54 Z" fill="#0B0C10"/>
        <path d="M 102 63 Q 86 62 75 82 Q 86 92 99 84 Q 104 72 102 63 Z" fill="#F8FAFC"/>
      </g>

      <!-- Neck -->
      <rect x="32" y="126" width="60" height="12" fill="#7F1D1D"/>

      <!-- Torso / Shoulders extending cleanly past bottom -->
      <path d="M -22 138 L 146 138 L 170 286 L -46 286 Z" fill="url(#legoBlue)"/>
      <path d="M 12 138 L 112 138 L 106 286 L 18 286 Z" fill="url(#legoRed)"/>
      <!-- Chest Web Lines -->
      <g stroke="#111827" stroke-width="1.5" fill="none" opacity="0.55">
        <line x1="62" y1="138" x2="62" y2="286"/>
        <path d="M 14 170 Q 62 188 110 170"/>
        <path d="M 16 206 Q 62 226 108 206"/>
      </g>
      <!-- Spider Chest Emblem -->
      <g transform="translate(62, 192)" fill="#0B0C10" stroke="#0B0C10" stroke-width="2.6" stroke-linecap="round">
        <ellipse cx="0" cy="-7" rx="7" ry="8"/>
        <ellipse cx="0" cy="10" rx="9" ry="13"/>
        <path d="M -6 -9 L -22 -24 L -16 -34" fill="none"/>
        <path d="M 6 -9 L 22 -24 L 16 -34" fill="none"/>
        <path d="M -8 -2 L -26 -12 L -28 2" fill="none"/>
        <path d="M 8 -2 L 26 -12 L 28 2" fill="none"/>
        <path d="M -8 7 L -26 16 L -22 30" fill="none"/>
        <path d="M 8 7 L 26 16 L 22 30" fill="none"/>
      </g>
    </g>
  </g>
</svg>`;
}

function renderMetrics(cfg, data) {
  const t = cfg.theme;
  const H = 480;

  // Row 1: Contributions (Spider-Red, wide) + Streak (Web Blue)
  const c1W = 556;
  const c2W = W - PAD * 2 - GAP - c1W; // 324
  const row1Y = PAD;
  const row1H = 216;

  // Row 2: Best Month (Comic Yellow) + Public Repos (Dark Navy) + Stars (Dark Navy)
  const colW = (W - PAD * 2 - GAP * 2) / 3; // ~286.6
  const row2Y = row1Y + row1H + GAP;
  const row2H = 164;

  // 12-month flat bars inside Spider-Red block
  const maxMonth = Math.max(...data.monthly.map((m) => m.count), 1);
  const bars = data.monthly.map((m, i) => {
    const bw = 28;
    const bgap = 12;
    const bx = PAD + 40 + i * (bw + bgap);
    const maxH = 62;
    const bh = Math.max(8, Math.round((m.count / maxMonth) * maxH));
    const by = row1Y + row1H - 38 - bh;
    const isBest = m.label === data.bestMonth.label && m.count === data.bestMonth.count;
    return `
      <rect x="${bx}" y="${by}" width="${bw}" height="${bh}" rx="6" fill="${isBest ? '#0B0C10' : '#991B1B'}"/>
      <text x="${bx + bw / 2}" y="${row1Y + row1H - 18}" text-anchor="middle" fill="${isBest ? '#FFFFFF' : '#FECACA'}" font-family="${FONT_MONO}" font-size="10.5" font-weight="700">${escapeXml(m.label.charAt(0))}</text>
    `;
  }).join('');

  return `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" fill="none" xmlns="http://www.w3.org/2000/svg">
  <rect x="0" y="0" width="${W}" height="${H}" rx="28" fill="${escapeXml(t.bg)}"/>

  <!-- Contributions (Spider-Red solid block) -->
  <rect x="${PAD}" y="${row1Y}" width="${c1W}" height="${row1H}" rx="24" fill="${escapeXml(t.spiderRed)}"/>
  <text x="${PAD + 40}" y="${row1Y + 46}" fill="#FEE2E2" font-family="${FONT_MONO}" font-size="12" font-weight="700" letter-spacing="0.1em">CONTRIBUTIONS</text>
  <text x="${PAD + 40}" y="${row1Y + 104}" fill="#FFFFFF" font-family="${FONT_DISPLAY}" font-size="60" font-weight="900" letter-spacing="-0.03em">${data.totalContributions}</text>
  ${bars}

  <!-- Streak (Web Blue solid block) -->
  <rect x="${PAD + c1W + GAP}" y="${row1Y}" width="${c2W}" height="${row1H}" rx="24" fill="${escapeXml(t.webBlue)}"/>
  <text x="${PAD + c1W + GAP + 40}" y="${row1Y + 46}" fill="#DBEAFE" font-family="${FONT_MONO}" font-size="12" font-weight="700" letter-spacing="0.1em">LONGEST STREAK</text>
  <text x="${PAD + c1W + GAP + 40}" y="${row1Y + 114}" fill="#FFFFFF" font-family="${FONT_DISPLAY}" font-size="64" font-weight="900" letter-spacing="-0.03em">${data.longestStreak}</text>
  <text x="${PAD + c1W + GAP + 40}" y="${row1Y + 152}" fill="#FFFFFF" font-family="${FONT_DISPLAY}" font-size="22" font-weight="700">days in a row</text>
  <text x="${PAD + c1W + GAP + 40}" y="${row1Y + 186}" fill="#93C5FD" font-family="${FONT_MONO}" font-size="12" font-weight="600">CURRENT: ${data.currentStreak} DAYS</text>

  <!-- Best Month (Comic Yellow solid block) -->
  <rect x="${PAD}" y="${row2Y}" width="${colW.toFixed(1)}" height="${row2H}" rx="24" fill="${escapeXml(t.comicYellow)}"/>
  <text x="${PAD + 36}" y="${row2Y + 44}" fill="#3F3F46" font-family="${FONT_MONO}" font-size="12" font-weight="700" letter-spacing="0.1em">BEST MONTH</text>
  <text x="${PAD + 36}" y="${row2Y + 104}" fill="${escapeXml(t.textDark)}" font-family="${FONT_DISPLAY}" font-size="48" font-weight="900" letter-spacing="-0.02em">${escapeXml(data.bestMonth.label)}</text>
  <text x="${PAD + 36}" y="${row2Y + 136}" fill="#27272A" font-family="${FONT_MONO}" font-size="12" font-weight="700">${data.bestMonth.count} CONTRIBUTIONS</text>

  <!-- Public Repos (Dark Navy solid block) -->
  <rect x="${(PAD + colW + GAP).toFixed(1)}" y="${row2Y}" width="${colW.toFixed(1)}" height="${row2H}" rx="24" fill="${escapeXml(t.darkNavy)}"/>
  <text x="${(PAD + colW + GAP + 36).toFixed(1)}" y="${row2Y + 44}" fill="#94A3B8" font-family="${FONT_MONO}" font-size="12" font-weight="700" letter-spacing="0.1em">PUBLIC REPOS</text>
  <text x="${(PAD + colW + GAP + 36).toFixed(1)}" y="${row2Y + 104}" fill="#FFFFFF" font-family="${FONT_DISPLAY}" font-size="48" font-weight="900">${data.totalRepos}</text>
  <text x="${(PAD + colW + GAP + 36).toFixed(1)}" y="${row2Y + 136}" fill="#3B82F6" font-family="${FONT_MONO}" font-size="12" font-weight="700">${data.followers} FOLLOWERS</text>

  <!-- Stars (Dark Navy solid block) -->
  <rect x="${(PAD + (colW + GAP) * 2).toFixed(1)}" y="${row2Y}" width="${colW.toFixed(1)}" height="${row2H}" rx="24" fill="${escapeXml(t.darkNavy)}"/>
  <text x="${(PAD + (colW + GAP) * 2 + 36).toFixed(1)}" y="${row2Y + 44}" fill="#94A3B8" font-family="${FONT_MONO}" font-size="12" font-weight="700" letter-spacing="0.1em">TOTAL STARS</text>
  <text x="${(PAD + (colW + GAP) * 2 + 36).toFixed(1)}" y="${row2Y + 104}" fill="${escapeXml(t.comicYellow)}" font-family="${FONT_DISPLAY}" font-size="48" font-weight="900">${data.totalStars}</text>
  <text x="${(PAD + (colW + GAP) * 2 + 36).toFixed(1)}" y="${row2Y + 136}" fill="#E23636" font-family="${FONT_MONO}" font-size="12" font-weight="700">ACROSS GITHUB</text>
</svg>`;
}

function renderSpotlight(cfg, data) {
  const t = cfg.theme;
  const H = 640;

  // Section 1: 3 Spacious Solid Color-Block Project Cards
  const cardW = (W - PAD * 2 - GAP * 2) / 3; // ~286.6
  const projY = PAD;
  const projH = 216;

  const projectBlocks = cfg.spotlight.slice(0, 3).map((proj, idx) => {
    const x = PAD + idx * (cardW + GAP);
    const pills = proj.tags.slice(0, 3).map((tag, ti) => {
      const px = x + 32 + ti * 78;
      return `
        <rect x="${px}" y="${projY + 158}" width="70" height="26" rx="13" fill="${escapeXml(proj.pillBg)}"/>
        <text x="${px + 35}" y="${projY + 175}" text-anchor="middle" fill="${escapeXml(proj.pillText)}" font-family="${FONT_MONO}" font-size="10.5" font-weight="700">${escapeXml(tag)}</text>
      `;
    }).join('');

    return `
      <rect x="${x.toFixed(1)}" y="${projY}" width="${cardW.toFixed(1)}" height="${projH}" rx="24" fill="${escapeXml(proj.bg)}"/>
      <text x="${(x + 32).toFixed(1)}" y="${projY + 46}" fill="${escapeXml(proj.subText)}" font-family="${FONT_MONO}" font-size="11.5" font-weight="700" letter-spacing="0.1em">${escapeXml(proj.status)}</text>
      <text x="${(x + 32).toFixed(1)}" y="${projY + 90}" fill="${escapeXml(proj.text)}" font-family="${FONT_DISPLAY}" font-size="22" font-weight="900" letter-spacing="-0.02em">${escapeXml(proj.name)}</text>
      <text x="${(x + 32).toFixed(1)}" y="${projY + 122}" fill="${escapeXml(proj.subText)}" font-family="${FONT_DISPLAY}" font-size="13" font-weight="500">${escapeXml(proj.desc)}</text>
      ${pills}
    `;
  }).join('');

  // Section 2: Dark Navy solid block for Top Languages + 26-Week Heatmap
  const bottomY = projY + projH + GAP;
  const bottomH = H - bottomY - PAD; // 344
  const barX = PAD + 40;
  const barW = W - PAD * 2 - 80; // 820

  let cursor = barX;
  const segments = data.topLanguages.map((lang) => {
    const w = Math.max(12, Math.round((lang.percent / 100) * barW));
    const seg = `<rect x="${cursor}" y="${bottomY + 76}" width="${w}" height="18" fill="${escapeXml(lang.color)}"/>`;
    cursor += w;
    return seg;
  }).join('');

  const legend = data.topLanguages.map((lang, i) => {
    const lx = barX + i * 204;
    return `
      <rect x="${lx}" y="${bottomY + 112}" width="12" height="12" rx="3" fill="${escapeXml(lang.color)}"/>
      <text x="${lx + 20}" y="${bottomY + 122}" fill="#E2E8F0" font-family="${FONT_MONO}" font-size="12" font-weight="600">${escapeXml(lang.name.toUpperCase())}  ${lang.percent}%</text>
    `;
  }).join('');

  // 26-week Activity Heatmap (Spidey palette)
  const cell = 16;
  const cgap = 7;
  const totalGridW = 26 * cell + 25 * cgap; // 591
  const gridStartX = PAD + 40 + (barW - totalGridW);
  const gridStartY = bottomY + 162;

  const heatColor = (count) => {
    if (count === 0) return '#1F2937';
    if (count === 1) return '#1E40AF';
    if (count <= 3) return '#3B82F6';
    if (count <= 5) return '#FACC15';
    return '#E23636';
  };

  let heatCells = '';
  data.weeks.slice(-26).forEach((w, wi) => {
    w.contributionDays.forEach((d, di) => {
      const cx = gridStartX + wi * (cell + cgap);
      const cy = gridStartY + di * (cell + cgap);
      heatCells += `<rect x="${cx}" y="${cy}" width="${cell}" height="${cell}" rx="4" fill="${heatColor(d.contributionCount)}"/>`;
    });
  });

  return `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" fill="none" xmlns="http://www.w3.org/2000/svg">
  <defs>
    <clipPath id="langBarClip">
      <rect x="${barX}" y="${bottomY + 76}" width="${barW}" height="18" rx="9"/>
    </clipPath>
  </defs>

  <rect x="0" y="0" width="${W}" height="${H}" rx="28" fill="${escapeXml(t.bg)}"/>

  <!-- 3 Solid Color-Block Featured Projects -->
  ${projectBlocks}

  <!-- Dark Navy Block: Top Languages + 26-Week Heatmap -->
  <rect x="${PAD}" y="${bottomY}" width="${W - PAD * 2}" height="${bottomH}" rx="24" fill="${escapeXml(t.darkNavy)}"/>

  <text x="${barX}" y="${bottomY + 48}" fill="#94A3B8" font-family="${FONT_MONO}" font-size="12" font-weight="700" letter-spacing="0.1em">TOP LANGUAGES</text>
  <text x="${barX + barW}" y="${bottomY + 48}" text-anchor="end" fill="#FFFFFF" font-family="${FONT_DISPLAY}" font-size="22" font-weight="900">${escapeXml(data.topLanguages[0]?.name || 'JavaScript')}</text>

  <g clip-path="url(#langBarClip)">
    <rect x="${barX}" y="${bottomY + 76}" width="${barW}" height="18" fill="#1F2937"/>
    ${segments}
  </g>
  ${legend}

  <!-- Heatmap Label Left -->
  <text x="${barX}" y="${bottomY + 194}" fill="#94A3B8" font-family="${FONT_MONO}" font-size="11.5" font-weight="700" letter-spacing="0.1em">ACTIVITY</text>
  <text x="${barX}" y="${bottomY + 226}" fill="#FFFFFF" font-family="${FONT_DISPLAY}" font-size="24" font-weight="900">26 Weeks</text>
  <text x="${barX}" y="${bottomY + 254}" fill="#94A3B8" font-family="${FONT_MONO}" font-size="11.5">${data.totalContributions} / yr</text>

  <g transform="translate(${barX}, ${bottomY + 286})">
    <text x="0" y="10" fill="#64748B" font-family="${FONT_MONO}" font-size="10" font-weight="700">LESS</text>
    <rect x="34" y="0" width="12" height="12" rx="3" fill="#1F2937"/>
    <rect x="50" y="0" width="12" height="12" rx="3" fill="#1E40AF"/>
    <rect x="66" y="0" width="12" height="12" rx="3" fill="#3B82F6"/>
    <rect x="82" y="0" width="12" height="12" rx="3" fill="#FACC15"/>
    <rect x="98" y="0" width="12" height="12" rx="3" fill="#E23636"/>
    <text x="116" y="10" fill="#64748B" font-family="${FONT_MONO}" font-size="10" font-weight="700">MORE</text>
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
    fs.writeFile(path.join(outDir, 'spotlight.svg'), renderSpotlight(cfg, data), 'utf-8')
  ]);

  console.log(`[OK] 3 kartu Spidey Flat Color-Block Bento (980px, XML valid) dibuat di ${outDir}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
