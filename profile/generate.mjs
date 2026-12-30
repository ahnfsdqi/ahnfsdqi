import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const configPath = path.join(__dirname, 'config.json');
const outDir = path.join(__dirname, 'cards');

const FONT_SANS = `'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif`;
const FONT_MONO = `'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace`;

const esc = (str = '') =>
  String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

const LANG_COLORS = {
  TypeScript: '#3178C6',
  JavaScript: '#F1E05A',
  Python: '#3572A5',
  Dart: '#00B4AB',
  HTML: '#E34C26',
  CSS: '#563D7C',
  Other: '#818CF8'
};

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
        'User-Agent': 'ahnfsdqi-profile-generator'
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
        const prev = langMap.get(name) || { name, size: 0, color: edge.node.color || LANG_COLORS[name] || '#22D3EE' };
        prev.size += edge.size;
        langMap.set(name, prev);
      }
    }
    const totalLangSize = Array.from(langMap.values()).reduce((s, l) => s + l.size, 0) || 1;
    const topLanguages = Array.from(langMap.values())
      .sort((a, b) => b.size - a.size)
      .slice(0, 5)
      .map(l => ({
        name: l.name,
        color: l.color,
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

    // Current streak counting backwards from today (skipping today if 0)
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
    const monthTotals = Array(12).fill(0);
    const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const now = new Date();
    const monthlyLabels = [];
    for (let i = 11; i >= 0; i--) {
      const dt = new Date(now.getFullYear(), now.getMonth() - i, 1);
      monthlyLabels.push({ key: `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`, label: monthNames[dt.getMonth()], count: 0 });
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
      weeks: weeks.slice(-26), // last ~6 months for crisp heatmap
      updatedAt: new Date().toISOString().slice(0, 10)
    };
  } catch (err) {
    console.warn(`[WARN] Gagal fetch GitHub API (${err.message}). Menggunakan data fallback.`);
    return buildFallbackData(username);
  }
}

function buildFallbackData(username) {
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const counts = [6, 11, 8, 14, 24, 10, 9, 12, 16, 19, 15, 21];
  const monthly = months.map((label, i) => ({ key: `2026-${String(i + 1).padStart(2, '0')}`, label, count: counts[i] }));
  const weeks = [];
  for (let w = 0; w < 26; w++) {
    const contributionDays = [];
    for (let d = 0; d < 7; d++) {
      const val = (w * 7 + d) % 5 === 0 ? 4 : (w + d) % 3 === 0 ? 2 : (w * d) % 4 === 0 ? 1 : 0;
      contributionDays.push({ date: `2026-W${w}-D${d}`, contributionCount: val, weekday: d });
    }
    weeks.push({ contributionDays });
  }
  return {
    totalContributions: 165,
    longestStreak: 12,
    currentStreak: 4,
    totalStars: 11,
    totalRepos: 18,
    followers: 5,
    bestMonth: { label: 'May', count: 24 },
    monthly,
    topLanguages: [
      { name: 'JavaScript', color: '#22D3EE', percent: 38 },
      { name: 'TypeScript', color: '#818CF8', percent: 26 },
      { name: 'Python', color: '#10B981', percent: 19 },
      { name: 'Dart', color: '#38BDF8', percent: 12 },
      { name: 'CSS', color: '#71717A', percent: 5 }
    ],
    weeks,
    updatedAt: new Date().toISOString().slice(0, 10)
  };
}

function renderHero(cfg, data) {
  const t = cfg.theme;
  return `<svg width="840" height="270" viewBox="0 0 840 270" fill="none" xmlns="http://www.w3.org/2000/svg">
  <defs>
    <pattern id="grid" width="28" height="28" patternUnits="userSpaceOnUse">
      <path d="M 28 0 L 0 0 0 28" fill="none" stroke="${t.border}" stroke-width="0.7" opacity="0.55"/>
    </pattern>
    <radialGradient id="glowCyan" cx="85%" cy="30%" r="45%">
      <stop offset="0%" stop-color="${t.accentCyan}" stop-opacity="0.18"/>
      <stop offset="100%" stop-color="${t.bg}" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="glowEmerald" cx="50%" cy="50%" r="50%">
      <stop offset="0%" stop-color="${t.accentEmerald}" stop-opacity="0.65"/>
      <stop offset="100%" stop-color="${t.accentEmerald}" stop-opacity="0"/>
    </radialGradient>
  </defs>

  <style>
    @keyframes pulseDot {
      0%, 100% { opacity: 1; transform: scale(1); }
      50% { opacity: 0.35; transform: scale(1.65); }
    }
    .pulse-ring {
      transform-box: fill-box;
      transform-origin: center;
      animation: pulseDot 2s ease-in-out infinite;
    }
  </style>

  <!-- Outer Card -->
  <rect x="0.5" y="0.5" width="839" height="269" rx="20" fill="${t.bg}" stroke="${t.border}"/>
  <rect x="0.5" y="0.5" width="839" height="269" rx="20" fill="url(#grid)" opacity="0.7"/>
  <rect x="0.5" y="0.5" width="839" height="269" rx="20" fill="url(#glowCyan)"/>

  <!-- Right Accent Bento Decorative Panel -->
  <rect x="598" y="24" width="218" height="222" rx="14" fill="${t.surface}" stroke="${t.border}"/>
  <rect x="616" y="42" width="86" height="6" rx="3" fill="${t.accentCyan}" opacity="0.9"/>
  <rect x="616" y="56" width="54" height="6" rx="3" fill="${t.border}"/>

  <!-- Mini System Status Block -->
  <rect x="616" y="84" width="182" height="58" rx="10" fill="${t.bg}" stroke="${t.border}"/>
  <text x="630" y="106" fill="${t.textMuted}" font-family="${FONT_MONO}" font-size="10" letter-spacing="0.08em">CURRENTLY BUILDING</text>
  <text x="630" y="126" fill="${t.textPrimary}" font-family="${FONT_SANS}" font-size="12" font-weight="600">Widi Laundry &amp; Sleeply</text>

  <rect x="616" y="152" width="86" height="76" rx="10" fill="${t.bg}" stroke="${t.border}"/>
  <text x="630" y="175" fill="${t.textMuted}" font-family="${FONT_MONO}" font-size="10">REPOS</text>
  <text x="630" y="210" fill="${t.accentCyan}" font-family="${FONT_SANS}" font-size="28" font-weight="700">${data.totalRepos}</text>

  <rect x="712" y="152" width="86" height="76" rx="10" fill="${t.bg}" stroke="${t.border}"/>
  <text x="726" y="175" fill="${t.textMuted}" font-family="${FONT_MONO}" font-size="10">STARS</text>
  <text x="726" y="210" fill="${t.accentIndigo}" font-family="${FONT_SANS}" font-size="28" font-weight="700">${data.totalStars}</text>

  <!-- Active Status Badge (Option 3 touch) -->
  <g transform="translate(36, 30)">
    <rect x="0" y="0" width="272" height="30" rx="15" fill="${t.surface}" stroke="${t.accentEmerald}" stroke-opacity="0.55"/>
    <circle cx="18" cy="15" r="7" fill="url(#glowEmerald)" class="pulse-ring"/>
    <circle cx="18" cy="15" r="4" fill="${t.accentEmerald}"/>
    <text x="32" y="19" fill="${t.accentEmerald}" font-family="${FONT_MONO}" font-size="11" font-weight="600" letter-spacing="0.05em">${esc(cfg.status.badgeText)}</text>
  </g>

  <!-- Handle -->
  <text x="324" y="49" fill="${t.textMuted}" font-family="${FONT_MONO}" font-size="12">@${esc(cfg.username)}</text>

  <!-- Main Heading -->
  <text x="36" y="122" fill="${t.textPrimary}" font-family="${FONT_SANS}" font-size="44" font-weight="800" letter-spacing="-0.03em">${esc(cfg.displayName)}</text>
  <text x="36" y="158" fill="${t.accentCyan}" font-family="${FONT_SANS}" font-size="18" font-weight="600">${esc(cfg.role)}</text>

  <!-- Meta pills -->
  <g transform="translate(36, 188)">
    <rect x="0" y="0" width="278" height="32" rx="8" fill="${t.surface}" stroke="${t.border}"/>
    <text x="14" y="20" fill="${t.textSecondary}" font-family="${FONT_MONO}" font-size="11.5">${esc(cfg.university)}</text>

    <rect x="290" y="0" width="194" height="32" rx="8" fill="${t.surface}" stroke="${t.border}"/>
    <text x="304" y="20" fill="${t.textSecondary}" font-family="${FONT_MONO}" font-size="11.5">${esc(cfg.location)}</text>
  </g>

  <text x="36" y="246" fill="${t.textMuted}" font-family="${FONT_MONO}" font-size="10.5">SYSTEM // OBSIDIAN_BENTO  •  LAST SYNC ${esc(data.updatedAt)}</text>
</svg>`;
}

function renderMetrics(cfg, data) {
  const t = cfg.theme;
  const maxMonth = Math.max(...data.monthly.map(m => m.count), 1);

  const bars = data.monthly.map((m, i) => {
    const barW = 24;
    const gap = 14;
    const x = 44 + i * (barW + gap);
    const maxH = 74;
    const h = Math.max(6, Math.round((m.count / maxMonth) * maxH));
    const y = 192 - h;
    const isBest = m.label === data.bestMonth.label && m.count === data.bestMonth.count;
    const fill = isBest ? t.accentCyan : '#2D3748';
    return `
      <rect x="${x}" y="${y}" width="${barW}" height="${h}" rx="5" fill="${fill}"/>
      <text x="${x + barW / 2}" y="210" text-anchor="middle" fill="${isBest ? t.accentCyan : t.textMuted}" font-family="${FONT_MONO}" font-size="9.5">${esc(m.label.charAt(0))}</text>
    `;
  }).join('');

  return `<svg width="840" height="248" viewBox="0 0 840 248" fill="none" xmlns="http://www.w3.org/2000/svg">
  <rect x="0.5" y="0.5" width="839" height="247" rx="20" fill="${t.bg}" stroke="${t.border}"/>

  <!-- Left Bento: Contributions + 12M Chart -->
  <rect x="20" y="20" width="496" height="208" rx="14" fill="${t.surface}" stroke="${t.border}"/>
  <text x="44" y="50" fill="${t.textMuted}" font-family="${FONT_MONO}" font-size="11" letter-spacing="0.08em">TOTAL CONTRIBUTIONS</text>
  <text x="44" y="96" fill="${t.textPrimary}" font-family="${FONT_SANS}" font-size="48" font-weight="800" letter-spacing="-0.03em">${data.totalContributions}</text>
  <text x="200" y="88" fill="${t.accentCyan}" font-family="${FONT_MONO}" font-size="11">12-month velocity</text>
  ${bars}

  <!-- Top Right Bento: Current Streak -->
  <rect x="532" y="20" width="142" height="96" rx="14" fill="${t.surface}" stroke="${t.border}"/>
  <text x="550" y="46" fill="${t.textMuted}" font-family="${FONT_MONO}" font-size="10" letter-spacing="0.06em">CURRENT</text>
  <text x="550" y="84" fill="${t.accentEmerald}" font-family="${FONT_SANS}" font-size="34" font-weight="800">${data.currentStreak}<tspan font-size="14" font-weight="600" fill="${t.textSecondary}"> d</tspan></text>
  <text x="550" y="102" fill="${t.textMuted}" font-family="${FONT_MONO}" font-size="9.5">active streak</text>

  <!-- Top Far Right Bento: Longest Streak -->
  <rect x="686" y="20" width="134" height="96" rx="14" fill="${t.surface}" stroke="${t.border}"/>
  <text x="704" y="46" fill="${t.textMuted}" font-family="${FONT_MONO}" font-size="10" letter-spacing="0.06em">LONGEST</text>
  <text x="704" y="84" fill="${t.accentIndigo}" font-family="${FONT_SANS}" font-size="34" font-weight="800">${data.longestStreak}<tspan font-size="14" font-weight="600" fill="${t.textSecondary}"> d</tspan></text>
  <text x="704" y="102" fill="${t.textMuted}" font-family="${FONT_MONO}" font-size="9.5">best run</text>

  <!-- Bottom Right Bento: Best Month -->
  <rect x="532" y="132" width="142" height="96" rx="14" fill="${t.surface}" stroke="${t.border}"/>
  <text x="550" y="158" fill="${t.textMuted}" font-family="${FONT_MONO}" font-size="10" letter-spacing="0.06em">BEST MONTH</text>
  <text x="550" y="194" fill="${t.accentCyan}" font-family="${FONT_SANS}" font-size="28" font-weight="800">${esc(data.bestMonth.label)}</text>
  <text x="550" y="213" fill="${t.textSecondary}" font-family="${FONT_MONO}" font-size="10">${data.bestMonth.count} commits</text>

  <!-- Bottom Far Right Bento: Stars / Followers -->
  <rect x="686" y="132" width="134" height="96" rx="14" fill="${t.surface}" stroke="${t.border}"/>
  <text x="704" y="158" fill="${t.textMuted}" font-family="${FONT_MONO}" font-size="10" letter-spacing="0.06em">FOLLOWERS</text>
  <text x="704" y="194" fill="${t.textPrimary}" font-family="${FONT_SANS}" font-size="28" font-weight="800">${data.followers}</text>
  <text x="704" y="213" fill="${t.textSecondary}" font-family="${FONT_MONO}" font-size="10">${data.totalStars} total stars</text>
</svg>`;
}

function renderStack(cfg, data) {
  const t = cfg.theme;
  const barX = 40;
  const barW = 760;

  let cursor = barX;
  const segments = data.topLanguages.map((lang) => {
    const w = Math.max(8, Math.round((lang.percent / 100) * barW));
    const seg = `<rect x="${cursor}" y="66" width="${w}" height="12" fill="${lang.color}"/>`;
    cursor += w;
    return seg;
  }).join('');

  const legend = data.topLanguages.map((lang, i) => {
    const x = 40 + i * 150;
    return `
      <rect x="${x}" y="94" width="10" height="10" rx="3" fill="${lang.color}"/>
      <text x="${x + 16}" y="103" fill="${t.textSecondary}" font-family="${FONT_MONO}" font-size="11">${esc(lang.name)} <tspan fill="${t.textPrimary}" font-weight="600">${lang.percent}%</tspan></text>
    `;
  }).join('');

  const renderGroup = (title, items, startX, accent) => {
    const chips = items.map((item, idx) => {
      const col = idx % 2;
      const row = Math.floor(idx / 2);
      const cx = startX + col * 124;
      const cy = 160 + row * 30;
      return `
        <rect x="${cx}" y="${cy}" width="116" height="22" rx="6" fill="${t.bg}" stroke="${t.border}"/>
        <text x="${cx + 58}" y="${cy + 14.5}" text-anchor="middle" fill="${t.textSecondary}" font-family="${FONT_MONO}" font-size="10">${esc(item)}</text>
      `;
    }).join('');
    return `
      <text x="${startX}" y="146" fill="${accent}" font-family="${FONT_MONO}" font-size="10.5" font-weight="600" letter-spacing="0.06em">${esc(title)}</text>
      ${chips}
    `;
  };

  return `<svg width="840" height="270" viewBox="0 0 840 270" fill="none" xmlns="http://www.w3.org/2000/svg">
  <defs>
    <clipPath id="barClip"><rect x="${barX}" y="66" width="${barW}" height="12" rx="6"/></clipPath>
  </defs>

  <rect x="0.5" y="0.5" width="839" height="269" rx="20" fill="${t.bg}" stroke="${t.border}"/>
  <rect x="20" y="20" width="800" height="230" rx="14" fill="${t.surface}" stroke="${t.border}"/>

  <text x="40" y="50" fill="${t.textMuted}" font-family="${FONT_MONO}" font-size="11" letter-spacing="0.08em">LANGUAGE ALLOCATION &amp; CORE STACK</text>
  <text x="800" y="50" text-anchor="end" fill="${t.textPrimary}" font-family="${FONT_SANS}" font-size="13" font-weight="700">${esc(data.topLanguages[0]?.name || 'JavaScript')}</text>

  <g clip-path="url(#barClip)">
    <rect x="${barX}" y="66" width="${barW}" height="12" fill="${t.border}"/>
    ${segments}
  </g>
  ${legend}

  <line x1="40" y1="122" x2="800" y2="122" stroke="${t.border}"/>

  ${renderGroup('FRONTEND & UI/UX', cfg.techStack.frontend.slice(0, 4), 40, t.accentCyan)}
  ${renderGroup('BACKEND & DATABASE', cfg.techStack.backend.slice(0, 4), 296, t.accentIndigo)}
  ${renderGroup('MOBILE & DATA', cfg.techStack.mobileData.slice(0, 4), 552, t.accentEmerald)}
</svg>`;
}

function renderSpotlight(cfg, data) {
  const t = cfg.theme;

  const projectCards = cfg.spotlight.slice(0, 3).map((proj, idx) => {
    const cardW = 256;
    const gap = 16;
    const x = 20 + idx * (cardW + gap);
    const y = 54;

    const tags = proj.tags.slice(0, 3).map((tag, ti) => {
      const tx = x + 16 + ti * 74;
      return `
        <rect x="${tx}" y="${y + 114}" width="68" height="20" rx="5" fill="${t.bg}" stroke="${t.border}"/>
        <text x="${tx + 34}" y="${y + 127.5}" text-anchor="middle" fill="${t.textSecondary}" font-family="${FONT_MONO}" font-size="9">${esc(tag)}</text>
      `;
    }).join('');

    // Wrap description into 2 lines cleanly
    const words = proj.desc.split(' ');
    let line1 = '';
    let line2 = '';
    for (const w of words) {
      if ((line1 + ' ' + w).trim().length <= 36) line1 = (line1 + ' ' + w).trim();
      else line2 = (line2 + ' ' + w).trim();
    }
    if (line2.length > 38) line2 = line2.slice(0, 35) + '...';

    return `
      <rect x="${x}" y="${y}" width="${cardW}" height="150" rx="14" fill="${t.surface}" stroke="${t.border}"/>
      <text x="${x + 16}" y="${y + 30}" fill="${t.textPrimary}" font-family="${FONT_SANS}" font-size="15.5" font-weight="700">${esc(proj.name)}</text>
      <rect x="${x + cardW - 60}" y="${y + 14}" width="44" height="20" rx="10" fill="${t.bg}" stroke="${proj.statusColor}" stroke-opacity="0.6"/>
      <text x="${x + cardW - 38}" y="${y + 27.5}" text-anchor="middle" fill="${proj.statusColor}" font-family="${FONT_MONO}" font-size="9.5" font-weight="600">${esc(proj.status)}</text>
      <text x="${x + 16}" y="${y + 62}" fill="${t.textSecondary}" font-family="${FONT_SANS}" font-size="11.5">${esc(line1)}</text>
      <text x="${x + 16}" y="${y + 79}" fill="${t.textSecondary}" font-family="${FONT_SANS}" font-size="11.5">${esc(line2)}</text>
      ${tags}
    `;
  }).join('');

  // Mini 26-week contribution heatmap at bottom
  const cell = 11;
  const cgap = 4;
  const gridStartX = 224;
  const gridStartY = 230;

  const heatColor = (count) => {
    if (count === 0) return '#161B22';
    if (count === 1) return '#0E4429';
    if (count <= 3) return '#006D32';
    if (count <= 5) return '#0891B2';
    return t.accentCyan;
  };

  let heatCells = '';
  data.weeks.slice(-26).forEach((w, wi) => {
    w.contributionDays.forEach((d, di) => {
      const cx = gridStartX + wi * (cell + cgap);
      const cy = gridStartY + di * (cell + cgap);
      heatCells += `<rect x="${cx}" y="${cy}" width="${cell}" height="${cell}" rx="2.5" fill="${heatColor(d.contributionCount)}"/>`;
    });
  });

  return `<svg width="840" height="360" viewBox="0 0 840 360" fill="none" xmlns="http://www.w3.org/2000/svg">
  <rect x="0.5" y="0.5" width="839" height="359" rx="20" fill="${t.bg}" stroke="${t.border}"/>

  <text x="24" y="34" fill="${t.textMuted}" font-family="${FONT_MONO}" font-size="11" letter-spacing="0.08em">FEATURED PROJECTS</text>
  <text x="816" y="34" text-anchor="end" fill="${t.textMuted}" font-family="${FONT_MONO}" font-size="10.5">SELECTED WORKS</text>

  ${projectCards}

  <!-- Bottom Heatmap Strip -->
  <rect x="20" y="218" width="800" height="122" rx="14" fill="${t.surface}" stroke="${t.border}"/>
  <text x="40" y="252" fill="${t.textMuted}" font-family="${FONT_MONO}" font-size="10.5" letter-spacing="0.08em">ACTIVITY HEATMAP</text>
  <text x="40" y="274" fill="${t.textPrimary}" font-family="${FONT_SANS}" font-size="15" font-weight="700">Last 26 Weeks</text>
  <text x="40" y="294" fill="${t.textSecondary}" font-family="${FONT_MONO}" font-size="10">${data.totalContributions} contributions/yr</text>

  <g transform="translate(40, 312)">
    <text x="0" y="9" fill="${t.textMuted}" font-family="${FONT_MONO}" font-size="9">LESS</text>
    <rect x="30" y="0" width="9" height="9" rx="2" fill="#161B22"/>
    <rect x="43" y="0" width="9" height="9" rx="2" fill="#0E4429"/>
    <rect x="56" y="0" width="9" height="9" rx="2" fill="#006D32"/>
    <rect x="69" y="0" width="9" height="9" rx="2" fill="#0891B2"/>
    <rect x="82" y="0" width="9" height="9" rx="2" fill="${t.accentCyan}"/>
    <text x="97" y="9" fill="${t.textMuted}" font-family="${FONT_MONO}" font-size="9">MORE</text>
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

  console.log(`[OK] 4 kartu Obsidian Bento berhasil dibuat di ${outDir}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
