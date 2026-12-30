import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const configPath = path.join(__dirname, 'config.json');
const assetsDir = path.join(__dirname, 'assets');
const outDir = path.join(__dirname, 'cards');

const W = 980;
const FONT_SANS = `'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif`;
const FONT_SERIF = `'Georgia', 'Times New Roman', Times, serif`;
const FONT_DISPLAY = `'Arial Black', 'Impact', 'Segoe UI Black', -apple-system, BlinkMacSystemFont, sans-serif`;
const FONT_MONO = `'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace`;

/**
 * Strict XML escaper to prevent "Invalid image source" errors on GitHub.
 */
function escapeXml(str = '') {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

const MIME_MAP = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif'
};

/**
 * Load an optional local asset from profile/assets/ as a Base64 Data URI.
 * Returns null if file doesn't exist so caller falls back to inline SVG vector.
 */
async function loadAssetDataUri(filename) {
  if (!filename) return null;
  const fullPath = path.join(assetsDir, filename);
  try {
    const buf = await fs.readFile(fullPath);
    const ext = path.extname(filename).toLowerCase();
    const mime = MIME_MAP[ext] || 'image/png';
    return `data:${mime};base64,${buf.toString('base64')}`;
  } catch {
    return null;
  }
}

async function fetchGitHubData(username, token) {
  if (!token) {
    console.warn('[WARN] GITHUB_TOKEN tidak ditemukan. Menggunakan data fallback.');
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
        'User-Agent': 'ahnfsdqi-spidey-denim-profile'
      },
      body: JSON.stringify({ query, variables: { login: username } })
    });

    if (!res.ok) throw new Error(`HTTP ${res.status}: ${await res.text()}`);
    const json = await res.json();
    if (json.errors) throw new Error(`GraphQL: ${JSON.stringify(json.errors)}`);

    const user = json.data.user;
    const repos = user.repositories.nodes || [];
    const totalRepos = user.repositories.totalCount || 0;
    const totalStars = repos.reduce((s, r) => s + (r.stargazerCount || 0), 0);

    const langMap = new Map();
    for (const repo of repos) {
      for (const edge of repo.languages?.edges || []) {
        const name = edge.node.name;
        const prev = langMap.get(name) || { name, size: 0 };
        prev.size += edge.size;
        langMap.set(name, prev);
      }
    }

    const palette = ['#C82323', '#FACC15', '#1D4ED8', '#38BDF8'];
    const totalLangSize = Array.from(langMap.values()).reduce((s, l) => s + l.size, 0) || 1;
    const topLanguages = Array.from(langMap.values())
      .sort((a, b) => b.size - a.size)
      .slice(0, 4)
      .map((l, i) => ({
        name: l.name,
        color: palette[i % palette.length],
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
      if (days[i].contributionCount > 0) currentStreak++;
      else if (i === days.length - 1) continue;
      else break;
    }

    const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const now = new Date();
    const monthly = [];
    for (let i = 11; i >= 0; i--) {
      const dt = new Date(now.getFullYear(), now.getMonth() - i, 1);
      monthly.push({
        key: `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`,
        label: monthNames[dt.getMonth()],
        count: 0
      });
    }
    const labelMap = new Map(monthly.map((m) => [m.key, m]));
    for (const d of days) {
      const key = d.date.slice(0, 7);
      if (labelMap.has(key)) labelMap.get(key).count += d.contributionCount;
    }
    const bestMonth = monthly.reduce((b, c) => (c.count > b.count ? c : b), monthly[0]);

    return {
      totalContributions: calendar.totalContributions,
      longestStreak,
      currentStreak,
      totalStars,
      totalRepos,
      followers: user.followers.totalCount,
      bestMonth,
      monthly,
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
  const counts = [2, 3, 2, 4, 3, 5, 4, 6, 5, 8, 16, 53];
  const monthly = months.map((label, i) => ({
    key: `2026-${String(i + 1).padStart(2, '0')}`,
    label,
    count: counts[i]
  }));
  const weeks = [];
  for (let w = 0; w < 26; w++) {
    const contributionDays = [];
    for (let d = 0; d < 7; d++) {
      let val = 0;
      if (w >= 20 && (w + d) % 2 === 0) val = ((w * 3 + d) % 6) + 1;
      else if (w === 5 && d === 1) val = 4;
      else if (w === 16 && d === 2) val = 2;
      else if (w === 19 && d === 1) val = 1;
      contributionDays.push({ date: `2026-W${w}-D${d}`, contributionCount: val, weekday: d });
    }
    weeks.push({ contributionDays });
  }
  return {
    totalContributions: 111,
    longestStreak: 5,
    currentStreak: 5,
    totalStars: 11,
    totalRepos: 11,
    followers: 1,
    bestMonth: { label: 'Dec', count: 53 },
    monthly,
    topLanguages: [
      { name: 'Jupyter Notebook', color: '#C82323', percent: 29 },
      { name: 'Dart', color: '#FACC15', percent: 27 },
      { name: 'JavaScript', color: '#1D4ED8', percent: 22 },
      { name: 'HTML', color: '#38BDF8', percent: 11 }
    ],
    weeks,
    updatedAt: new Date().toISOString().slice(0, 10)
  };
}

/**
 * Realistic SVG dark blue denim twill fabric pattern (used if denim-bg.jpg is absent).
 */
function denimPatternDefs(idPrefix, t) {
  return `
    <pattern id="${idPrefix}DenimTwill" width="12" height="12" patternUnits="userSpaceOnUse" patternTransform="rotate(-42)">
      <rect width="12" height="12" fill="${escapeXml(t.denimDark)}"/>
      <line x1="0" y1="2" x2="12" y2="2" stroke="#22426E" stroke-width="2.2" opacity="0.65"/>
      <line x1="0" y1="6" x2="12" y2="6" stroke="#1B355B" stroke-width="2" opacity="0.72"/>
      <line x1="0" y1="10" x2="12" y2="10" stroke="#2C5286" stroke-width="1.6" opacity="0.48"/>
      <line x1="2" y1="0" x2="2" y2="12" stroke="#0B1628" stroke-width="1.1" opacity="0.5"/>
      <line x1="8" y1="0" x2="8" y2="12" stroke="#3B6AA6" stroke-width="0.9" opacity="0.28"/>
    </pattern>
    <radialGradient id="${idPrefix}DenimVignette" cx="50%" cy="45%" r="65%">
      <stop offset="0%" stop-color="#274E82" stop-opacity="0.28"/>
      <stop offset="100%" stop-color="#070E1A" stop-opacity="0.58"/>
    </radialGradient>
  `;
}

function commonAnimations() {
  return `
    <style>
      @keyframes senseFlash {
        0%, 100% { opacity: 1; transform: scale(1); }
        50% { opacity: 0.35; transform: scale(1.07); }
      }
      @keyframes stickerFloat {
        0%, 100% { transform: translateY(0px); }
        50% { transform: translateY(-5px); }
      }
      .sense-anim {
        transform-box: fill-box;
        transform-origin: center;
        animation: senseFlash 1.7s ease-in-out infinite;
      }
      .sense-anim-delay {
        transform-box: fill-box;
        transform-origin: center;
        animation: senseFlash 1.7s ease-in-out 0.55s infinite;
      }
      .float-anim {
        animation: stickerFloat 3.6s ease-in-out infinite;
      }
      .float-anim-delay {
        animation: stickerFloat 4.2s ease-in-out 0.8s infinite;
      }
    </style>
  `;
}

function fallbackLegoSwing() {
  return `
    <g transform="translate(650, 26)">
      <!-- Web shooting line to top edge -->
      <path d="M 48 64 L -62 -28" stroke="#E2E8F0" stroke-width="5" stroke-linecap="round" opacity="0.9"/>
      <path d="M 48 64 L -62 -28" stroke="#94A3B8" stroke-width="1.5" stroke-dasharray="4 4" stroke-linecap="round"/>

      <!-- Bottom swinging web curve -->
      <path d="M 40 212 Q 20 250 112 246 Q 210 242 252 222" stroke="#E2E8F0" stroke-width="4.5" stroke-linecap="round" fill="none" opacity="0.88"/>

      <!-- Raised Left Arm -->
      <path d="M 96 126 L 44 62 L 62 50 L 116 112 Z" fill="#1D4ED8" stroke="#0A0D14" stroke-width="3" stroke-linejoin="round"/>
      <circle cx="52" cy="56" r="10" fill="#C82323" stroke="#0A0D14" stroke-width="2.5"/>

      <!-- Legs bent in swinging pose -->
      <path d="M 88 216 L 146 206 L 166 266 L 108 278 Z" fill="#1D4ED8" stroke="#0A0D14" stroke-width="3" stroke-linejoin="round"/>
      <path d="M 152 204 L 210 198 L 228 258 L 172 268 Z" fill="#1E40AF" stroke="#0A0D14" stroke-width="3" stroke-linejoin="round"/>
      <!-- Leg boots/highlights -->
      <path d="M 108 262 L 164 252 L 166 266 L 108 278 Z" fill="#60A5FA" opacity="0.35"/>
      <path d="M 172 252 L 226 244 L 228 258 L 172 268 Z" fill="#60A5FA" opacity="0.35"/>

      <!-- Torso -->
      <path d="M 98 112 L 168 98 L 194 186 L 102 206 Z" fill="#1D4ED8" stroke="#0A0D14" stroke-width="3" stroke-linejoin="round"/>
      <path d="M 114 109 L 156 101 L 174 188 L 122 200 Z" fill="#C82323" stroke="#0A0D14" stroke-width="2.5"/>
      <!-- Torso spider emblem -->
      <ellipse cx="144" cy="146" rx="5" ry="6" fill="#0A0D14"/>
      <ellipse cx="146" cy="158" rx="6" ry="9" fill="#0A0D14"/>
      <g stroke="#0A0D14" stroke-width="1.8" fill="none">
        <path d="M 140 144 L 128 136"/><path d="M 148 143 L 158 132"/>
        <path d="M 139 152 L 126 150"/><path d="M 150 150 L 162 146"/>
        <path d="M 140 160 L 128 168"/><path d="M 151 158 L 164 162"/>
      </g>

      <!-- Right Arm -->
      <path d="M 164 114 L 208 148 L 196 164 L 154 134 Z" fill="#1E40AF" stroke="#0A0D14" stroke-width="3" stroke-linejoin="round"/>
      <circle cx="204" cy="158" r="10" fill="#C82323" stroke="#0A0D14" stroke-width="2.5"/>

      <!-- Head tilted playfully -->
      <g transform="translate(86, 18) rotate(12 40 40)">
        <rect x="28" y="-8" width="28" height="14" rx="3" fill="#C82323" stroke="#0A0D14" stroke-width="2.5"/>
        <rect x="0" y="4" width="84" height="72" rx="20" fill="#C82323" stroke="#0A0D14" stroke-width="3"/>
        <g stroke="#0A0D14" stroke-width="1.2" opacity="0.65" fill="none">
          <line x1="42" y1="4" x2="42" y2="76"/>
          <line x1="0" y1="40" x2="84" y2="40"/>
          <circle cx="42" cy="40" r="16"/>
          <circle cx="42" cy="40" r="30"/>
        </g>
        <path d="M 10 24 Q 26 24 38 46 Q 26 56 12 48 Z" fill="#0A0D14"/>
        <path d="M 15 29 Q 25 29 33 44 Q 25 50 17 45 Z" fill="#F8FAFC"/>
        <path d="M 74 24 Q 58 24 46 46 Q 58 56 72 48 Z" fill="#0A0D14"/>
        <path d="M 69 29 Q 59 29 51 44 Q 59 50 67 45 Z" fill="#F8FAFC"/>
      </g>
    </g>
  `;
}

function fallbackLegoHanging() {
  return `
    <g transform="translate(390, -2) rotate(180 62 78)">
      <!-- Torso visible at top -->
      <path d="M 12 0 L 112 0 L 122 52 L 2 52 Z" fill="#1D4ED8" stroke="#0A0D14" stroke-width="3"/>
      <path d="M 28 0 L 96 0 L 92 52 L 32 52 Z" fill="#C82323" stroke="#0A0D14" stroke-width="2.5"/>
      <ellipse cx="62" cy="28" rx="6" ry="9" fill="#0A0D14"/>
      <g stroke="#0A0D14" stroke-width="1.8" fill="none">
        <path d="M 56 20 L 42 12"/><path d="M 68 20 L 82 12"/>
        <path d="M 55 28 L 40 28"/><path d="M 69 28 L 84 28"/>
        <path d="M 56 36 L 42 44"/><path d="M 68 36 L 82 44"/>
      </g>
      <!-- Head hanging upside down -->
      <rect x="16" y="54" width="92" height="80" rx="22" fill="#C82323" stroke="#0A0D14" stroke-width="3"/>
      <g stroke="#0A0D14" stroke-width="1.4" opacity="0.65" fill="none">
        <line x1="62" y1="54" x2="62" y2="134"/>
        <line x1="16" y1="94" x2="108" y2="94"/>
        <circle cx="62" cy="94" r="18"/>
        <circle cx="62" cy="94" r="34"/>
      </g>
      <!-- Eyes -->
      <path d="M 26 78 Q 44 76 56 102 Q 44 114 28 104 Z" fill="#0A0D14"/>
      <path d="M 32 84 Q 44 83 51 100 Q 44 108 34 101 Z" fill="#F8FAFC"/>
      <path d="M 98 78 Q 80 76 68 102 Q 80 114 96 104 Z" fill="#0A0D14"/>
      <path d="M 92 84 Q 80 83 73 100 Q 80 108 90 101 Z" fill="#F8FAFC"/>
      <!-- Bottom Stud -->
      <rect x="44" y="132" width="36" height="16" rx="4" fill="#C82323" stroke="#0A0D14" stroke-width="2.5"/>
    </g>
  `;
}

function fallbackStickerEyes() {
  return `
    <g class="float-anim" transform="translate(26, 224)">
      <!-- Yellow Exclamation Comic Tag -->
      <g transform="rotate(-14)">
        <rect x="0" y="0" width="36" height="44" rx="4" fill="#FACC15" stroke="#0A0D14" stroke-width="2.8"/>
        <text x="18" y="32" text-anchor="middle" fill="#C82323" font-family="${FONT_DISPLAY}" font-size="28" font-weight="900">!</text>
      </g>
      <!-- Red Spidey Eyes -->
      <g transform="translate(14, 28) rotate(8)">
        <circle cx="28" cy="24" r="26" fill="#C82323" stroke="#0A0D14" stroke-width="3"/>
        <ellipse cx="16" cy="22" rx="10" ry="12" fill="#FFFFFF" stroke="#0A0D14" stroke-width="2.5" transform="rotate(-12 16 22)"/>
        <ellipse cx="40" cy="24" rx="10" ry="12" fill="#FFFFFF" stroke="#0A0D14" stroke-width="2.5" transform="rotate(12 40 24)"/>
      </g>
    </g>
  `;
}

function fallbackStickerPixel() {
  return `
    <g class="float-anim-delay" transform="translate(544, 344)">
      <!-- Mini pixel-style Spidey head -->
      <rect x="14" y="2" width="44" height="58" rx="14" fill="#C82323" stroke="#0A0D14" stroke-width="2.8"/>
      <rect x="20" y="34" width="32" height="22" rx="8" fill="#F8FAFC" stroke="#0A0D14" stroke-width="2.2"/>
      <rect x="25" y="40" width="8" height="9" rx="2" fill="#0A0D14"/>
      <rect x="39" y="40" width="8" height="9" rx="2" fill="#0A0D14"/>
      <g stroke="#0A0D14" stroke-width="1.2" opacity="0.65">
        <line x1="36" y1="2" x2="36" y2="34"/>
        <line x1="14" y1="18" x2="58" y2="18"/>
      </g>
    </g>
  `;
}

function fallbackStickerMask() {
  return `
    <g class="float-anim" transform="translate(822, 266)">
      <circle cx="52" cy="52" r="46" fill="#C82323" stroke="#F8FAFC" stroke-width="3"/>
      <circle cx="52" cy="52" r="42" fill="none" stroke="#0A0D14" stroke-width="3"/>
      <g stroke="#0A0D14" stroke-width="1.6" fill="none" opacity="0.72">
        <line x1="52" y1="10" x2="52" y2="94"/>
        <line x1="10" y1="52" x2="94" y2="52"/>
        <line x1="22" y1="22" x2="82" y2="82"/>
        <line x1="82" y1="22" x2="22" y2="82"/>
        <circle cx="52" cy="52" r="20"/>
        <circle cx="52" cy="52" r="34"/>
      </g>
      <path d="M 18 42 Q 36 42 46 64 Q 32 72 20 62 Z" fill="#0A0D14"/>
      <path d="M 24 47 Q 36 48 42 61 Q 32 66 25 59 Z" fill="#FFFFFF"/>
      <path d="M 86 42 Q 68 42 58 64 Q 72 72 84 62 Z" fill="#0A0D14"/>
      <path d="M 80 47 Q 68 48 62 61 Q 72 66 79 59 Z" fill="#FFFFFF"/>
    </g>
  `;
}

function fallbackStickerChibi() {
  return `
    <g class="float-anim-delay" transform="translate(696, 804)">
      <circle cx="46" cy="40" r="36" fill="#C82323" stroke="#F8FAFC" stroke-width="3.5"/>
      <circle cx="46" cy="40" r="33" fill="none" stroke="#0A0D14" stroke-width="2.5"/>
      <path d="M 22 32 Q 36 32 43 48 Q 31 54 22 46 Z" fill="#0A0D14"/>
      <path d="M 26 36 Q 35 37 40 46 Q 31 50 26 44 Z" fill="#FFFFFF"/>
      <path d="M 70 32 Q 56 32 49 48 Q 61 54 70 46 Z" fill="#0A0D14"/>
      <path d="M 66 36 Q 57 37 52 46 Q 61 50 66 44 Z" fill="#FFFFFF"/>
      <rect x="26" y="72" width="40" height="22" rx="10" fill="#1D4ED8" stroke="#F8FAFC" stroke-width="2.5"/>
      <rect x="34" y="72" width="24" height="22" rx="6" fill="#C82323"/>
    </g>
  `;
}

function renderHero(cfg, data, assets) {
  const t = cfg.theme;
  const H = 310;

  const bgLayer = assets.denimBg
    ? `<image href="${assets.denimBg}" x="0" y="0" width="${W}" height="${H}" preserveAspectRatio="xMidYMid slice"/>`
    : `<rect x="0" y="0" width="${W}" height="${H}" fill="url(#heroDenimTwill)"/>
       <rect x="0" y="0" width="${W}" height="${H}" fill="url(#heroDenimVignette)"/>`;

  const logoLayer = assets.logoSpiderman
    ? `<image href="${assets.logoSpiderman}" x="396" y="28" width="150" height="62" preserveAspectRatio="xMidYMid meet"/>`
    : `<g transform="translate(466, 62) rotate(-14)">
         <text x="2" y="2" text-anchor="middle" fill="${escapeXml(t.ink)}" font-family="${FONT_DISPLAY}" font-size="25" font-weight="900" letter-spacing="-0.03em">SPIDER-MAN</text>
         <text x="0" y="0" text-anchor="middle" fill="${escapeXml(t.yellow)}" stroke="${escapeXml(t.red)}" stroke-width="1.2" font-family="${FONT_DISPLAY}" font-size="25" font-weight="900" letter-spacing="-0.03em">SPIDER-MAN</text>
       </g>`;

  const legoSwingLayer = assets.legoSwing
    ? `<image href="${assets.legoSwing}" x="612" y="8" width="330" height="296" preserveAspectRatio="xMidYMid meet"/>`
    : fallbackLegoSwing();

  return `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" fill="none" xmlns="http://www.w3.org/2000/svg">
  <defs>
    ${denimPatternDefs('hero', t)}
    <clipPath id="heroClip">
      <rect x="0" y="0" width="${W}" height="${H}" rx="28"/>
    </clipPath>
  </defs>
  ${commonAnimations()}

  <g clip-path="url(#heroClip)">
    ${bgLayer}

    <!-- Top-left Spider-Sense Blue-Red Lightning Bolts -->
    <g transform="translate(22, 14)" class="sense-anim">
      <path d="M 10 26 L 2 42 L 16 40 L 8 58 L 28 38 L 14 40 Z" fill="${escapeXml(t.red)}" stroke="#FFFFFF" stroke-width="1.4"/>
      <path d="M 42 4 L 30 34 L 46 32 L 36 58 L 58 28 L 42 30 Z" fill="${escapeXml(t.red)}" stroke="${escapeXml(t.blue)}" stroke-width="1.6"/>
      <path d="M 76 18 L 62 40 L 78 38 L 68 60 L 92 34 L 76 36 Z" fill="${escapeXml(t.red)}" stroke="#FFFFFF" stroke-width="1.4"/>
      <path d="M 108 10 L 96 32 L 112 30 L 102 52 L 126 26 L 110 28 Z" fill="${escapeXml(t.red)}" stroke="${escapeXml(t.blue)}" stroke-width="1.5"/>
    </g>

    <!-- Comic SPIDER-MAN logo -->
    ${logoLayer}

    <!-- Top-right Yellow Badge -->
    <text x="908" y="34" text-anchor="end" fill="${escapeXml(t.yellow)}" font-family="${FONT_DISPLAY}" font-size="13.5" font-weight="900" letter-spacing="0.06em">${escapeXml(cfg.badge)}</text>

    <!-- Right Spider-Sense Red Bolts -->
    <g transform="translate(838, 66)" class="sense-anim-delay">
      <path d="M 22 0 L 0 42 L 22 38 L 8 84 L 44 30 L 20 34 Z" fill="${escapeXml(t.red)}" stroke="#FFFFFF" stroke-width="1.6"/>
      <path d="M 78 12 L 50 54 L 74 50 L 58 92 L 102 42 L 76 46 Z" fill="${escapeXml(t.red)}" stroke="#FFFFFF" stroke-width="1.6"/>
    </g>

    <!-- Left 3-Line Big Typography -->
    <text x="64" y="130" fill="${escapeXml(t.white)}" font-family="${FONT_SANS}" font-size="58" font-weight="800" letter-spacing="-0.02em">${escapeXml(cfg.heroLine1)}</text>
    <text x="64" y="188" fill="${escapeXml(t.yellow)}" font-family="${FONT_SANS}" font-size="58" font-weight="800" letter-spacing="-0.02em">${escapeXml(cfg.heroLine2)}</text>
    <text x="64" y="246" fill="${escapeXml(t.white)}" font-family="${FONT_SANS}" font-size="58" font-weight="800" letter-spacing="-0.02em">${escapeXml(cfg.heroLine3)}</text>

    <!-- Red Subtitle -->
    <text x="72" y="278" fill="#EF4444" font-family="${FONT_SANS}" font-size="15.5" font-weight="800">${escapeXml(cfg.subtitle)}</text>

    <!-- LEGO Spider-Man Swinging -->
    ${legoSwingLayer}
  </g>
</svg>`;
}

function renderMetrics(cfg, data, assets) {
  const t = cfg.theme;
  const H = 916;

  const bgLayer = assets.denimBg
    ? `<image href="${assets.denimBg}" x="0" y="0" width="${W}" height="${H}" preserveAspectRatio="xMidYMid slice"/>`
    : `<rect x="0" y="0" width="${W}" height="${H}" fill="url(#metricsDenimTwill)"/>
       <rect x="0" y="0" width="${W}" height="${H}" fill="url(#metricsDenimVignette)"/>`;

  const legoHangingLayer = assets.legoHanging
    ? `<image href="${assets.legoHanging}" x="368" y="0" width="166" height="170" preserveAspectRatio="xMidYMid meet"/>`
    : fallbackLegoHanging();

  const stickerEyesLayer = assets.stickerEyes
    ? `<image href="${assets.stickerEyes}" x="14" y="220" width="102" height="90" preserveAspectRatio="xMidYMid meet" class="float-anim"/>`
    : fallbackStickerEyes();

  const stickerPixelLayer = assets.stickerPixel
    ? `<image href="${assets.stickerPixel}" x="530" y="336" width="84" height="84" preserveAspectRatio="xMidYMid meet" class="float-anim-delay"/>`
    : fallbackStickerPixel();

  const stickerMaskLayer = assets.stickerMask
    ? `<image href="${assets.stickerMask}" x="816" y="258" width="112" height="112" preserveAspectRatio="xMidYMid meet" class="float-anim"/>`
    : fallbackStickerMask();

  const stickerChibiLayer = assets.stickerChibi
    ? `<image href="${assets.stickerChibi}" x="686" y="790" width="120" height="118" preserveAspectRatio="xMidYMid meet" class="float-anim-delay"/>`
    : fallbackStickerChibi();

  const marvelStarboyLayer = assets.logoMarvelStarboy
    ? `<image href="${assets.logoMarvelStarboy}" x="172" y="810" width="380" height="92" preserveAspectRatio="xMidYMid meet"/>`
    : `<g transform="translate(174, 814)">
         <rect x="0" y="0" width="144" height="44" rx="3" fill="${escapeXml(t.red)}"/>
         <text x="72" y="33" text-anchor="middle" fill="#FFFFFF" font-family="${FONT_DISPLAY}" font-size="31" font-weight="900" letter-spacing="-0.03em">MARVEL</text>
         <rect x="0" y="42" width="378" height="48" rx="3" fill="${escapeXml(t.red)}"/>
         <text x="189" y="79" text-anchor="middle" fill="${escapeXml(t.yellow)}" font-family="${FONT_DISPLAY}" font-size="43" font-weight="900" letter-spacing="0.04em">STARBOY</text>
       </g>`;

  // 12-month bars inside Contributions box
  const maxMonth = Math.max(...data.monthly.map((m) => m.count), 1);
  const bars = data.monthly.map((m, i) => {
    const bw = 28;
    const bgap = 12;
    const bx = 76 + i * (bw + bgap);
    const maxH = 42;
    const bh = Math.max(5, Math.round((m.count / maxMonth) * maxH));
    const by = 248 - bh;
    const isBest = m.label === data.bestMonth.label && m.count === data.bestMonth.count;
    return `
      <rect x="${bx}" y="${by}" width="${bw}" height="${bh}" rx="3" fill="${isBest ? '#0A0D14' : '#9E1B1B'}"/>
      <text x="${bx + bw / 2}" y="266" text-anchor="middle" fill="#FFFFFF" font-family="${FONT_MONO}" font-size="11.5" font-weight="700">${escapeXml(m.label.charAt(0))}</text>
    `;
  }).join('');

  // Top Languages horizontal bar
  const barX = 48;
  const barW = 884;
  let cursor = barX;
  const langSegments = data.topLanguages.map((l) => {
    const sw = Math.max(18, Math.round((l.percent / 100) * barW));
    const rect = `<rect x="${cursor}" y="534" width="${sw}" height="18" fill="${escapeXml(l.color)}"/>`;
    cursor += sw;
    return rect;
  }).join('');

  const langLegend = data.topLanguages.map((l, i) => {
    const lx = 48 + i * 214;
    return `
      <circle cx="${lx + 6}" cy="574" r="6" fill="${escapeXml(l.color)}"/>
      <text x="${lx + 18}" y="579" fill="#FFFFFF" font-family="${FONT_SERIF}" font-size="14" font-weight="700">${escapeXml(l.name.toUpperCase())}  ${l.percent}%</text>
    `;
  }).join('');

  // 26-week Activity Heatmap
  const cell = 14;
  const cgap = 8;
  const gridStartX = 296;
  const gridStartY = 636;
  const heatColor = (c) => {
    if (c === 0) return '#222A3A';
    if (c === 1) return '#1D4ED8';
    if (c <= 3) return '#3B82F6';
    if (c <= 5) return '#FACC15';
    return '#E23636';
  };
  let heatCells = '';
  data.weeks.slice(-26).forEach((w, wi) => {
    w.contributionDays.forEach((d, di) => {
      const cx = gridStartX + wi * (cell + cgap);
      const cy = gridStartY + di * (cell + cgap);
      heatCells += `<rect x="${cx}" y="${cy}" width="${cell}" height="${cell}" rx="3" fill="${heatColor(d.contributionCount)}"/>`;
    });
  });

  return `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" fill="none" xmlns="http://www.w3.org/2000/svg">
  <defs>
    ${denimPatternDefs('metrics', t)}
    <clipPath id="metricsClip">
      <rect x="0" y="0" width="${W}" height="${H}" rx="28"/>
    </clipPath>
    <clipPath id="langBarClip">
      <rect x="${barX}" y="534" width="${barW}" height="18" rx="9"/>
    </clipPath>
  </defs>
  ${commonAnimations()}

  <g clip-path="url(#metricsClip)">
    ${bgLayer}

    <!-- ROW 1: Contributions (Red) + Longest Streak (Blue) -->
    <rect x="44" y="64" width="546" height="222" rx="22" fill="${escapeXml(t.red)}"/>
    <text x="80" y="112" fill="#FFFFFF" font-family="${FONT_SERIF}" font-size="23">Contributions</text>
    <text x="88" y="212" fill="#FFFFFF" font-family="${FONT_SERIF}" font-size="94" font-weight="700" letter-spacing="-0.02em">${data.totalContributions}</text>
    ${bars}

    <!-- Longest Streak (Blue) - high contrast readable text -->
    <rect x="614" y="64" width="322" height="222" rx="22" fill="${escapeXml(t.blue)}"/>
    <text x="646" y="112" fill="#FFFFFF" font-family="${FONT_SERIF}" font-size="21">LONGEST STREAK</text>
    <text x="646" y="204" fill="#FACC15" font-family="${FONT_SANS}" font-size="88" font-weight="900">${data.longestStreak}</text>
    <text x="646" y="242" fill="#FFFFFF" font-family="${FONT_SANS}" font-size="21" font-weight="700">days in a row</text>
    <text x="646" y="266" fill="#DBEAFE" font-family="${FONT_SERIF}" font-size="13" font-weight="700">CURRENT : ${data.currentStreak} DAYS</text>

    <!-- ROW 2: 3 Equal Color Blocks -->
    <!-- Best Month (Blue) -->
    <rect x="44" y="314" width="276" height="156" rx="20" fill="${escapeXml(t.blue)}"/>
    <text x="70" y="348" fill="#FFFFFF" font-family="${FONT_SERIF}" font-size="17">BEST MONTH</text>
    <text x="70" y="416" fill="#FACC15" font-family="${FONT_SANS}" font-size="58" font-weight="900">${escapeXml(data.bestMonth.label.toUpperCase())}</text>
    <text x="70" y="448" fill="#DBEAFE" font-family="${FONT_SERIF}" font-size="13" font-weight="700">${data.bestMonth.count} CONTRIBUTIONS</text>

    <!-- Public Repos (Yellow) -->
    <rect x="346" y="314" width="276" height="156" rx="20" fill="${escapeXml(t.yellow)}"/>
    <text x="372" y="348" fill="${escapeXml(t.ink)}" font-family="${FONT_SERIF}" font-size="17">PUBLIC REPOS</text>
    <text x="372" y="416" fill="#C82323" font-family="${FONT_SANS}" font-size="60" font-weight="900">${data.totalRepos}</text>
    <text x="372" y="448" fill="${escapeXml(t.ink)}" font-family="${FONT_SERIF}" font-size="13" font-weight="700">${data.followers} FOLLOWERS</text>

    <!-- Total Stars (Dark Red-Brown) - high contrast readable text -->
    <rect x="648" y="314" width="288" height="156" rx="20" fill="${escapeXml(t.brown)}"/>
    <text x="674" y="348" fill="#FFFFFF" font-family="${FONT_SERIF}" font-size="17">TOTAL STARS</text>
    <text x="674" y="416" fill="#FACC15" font-family="${FONT_SANS}" font-size="60" font-weight="900">${data.totalStars}</text>
    <text x="674" y="448" fill="#FEE2E2" font-family="${FONT_SERIF}" font-size="12.5" font-weight="700">ACROSS ${data.totalRepos} PUBLIC REPOS</text>

    <!-- Stickers & Hanging LEGO Spider-Man overlaying boxes -->
    ${legoHangingLayer}
    ${stickerEyesLayer}
    ${stickerPixelLayer}
    ${stickerMaskLayer}

    <!-- ROW 3: Top Languages -->
    <text x="48" y="516" fill="#FFFFFF" font-family="${FONT_SERIF}" font-size="19" font-weight="700">TOP LANGUAGES</text>
    <text x="932" y="516" text-anchor="end" fill="#FFFFFF" font-family="${FONT_SERIF}" font-size="25" font-weight="700">${escapeXml(data.topLanguages[0]?.name || 'Jupyter Notebook')}</text>
    <g clip-path="url(#langBarClip)">
      <rect x="${barX}" y="534" width="${barW}" height="18" fill="#1E293B"/>
      ${langSegments}
    </g>
    ${langLegend}

    <!-- ROW 4: Activity 26 Weeks Heatmap -->
    <rect x="44" y="616" width="892" height="176" rx="18" fill="${escapeXml(t.navyPanel)}"/>
    <text x="80" y="654" fill="#94A3B8" font-family="${FONT_MONO}" font-size="11.5" font-weight="700" letter-spacing="0.08em">ACTIVITY</text>
    <text x="80" y="688" fill="#FFFFFF" font-family="${FONT_SANS}" font-size="24" font-weight="900">26 Weeks</text>
    <text x="80" y="716" fill="#CBD5E1" font-family="${FONT_MONO}" font-size="12">${data.totalContributions} / yr</text>

    <g transform="translate(80, 750)">
      <text x="0" y="10" fill="#94A3B8" font-family="${FONT_MONO}" font-size="10" font-weight="700">LESS</text>
      <rect x="34" y="0" width="11" height="11" rx="2.5" fill="#222A3A"/>
      <rect x="49" y="0" width="11" height="11" rx="2.5" fill="#1D4ED8"/>
      <rect x="64" y="0" width="11" height="11" rx="2.5" fill="#3B82F6"/>
      <rect x="79" y="0" width="11" height="11" rx="2.5" fill="#FACC15"/>
      <rect x="94" y="0" width="11" height="11" rx="2.5" fill="#E23636"/>
      <text x="112" y="10" fill="#94A3B8" font-family="${FONT_MONO}" font-size="10" font-weight="700">MORE</text>
    </g>

    ${heatCells}

    <!-- ROW 5: Footer Stickers -->
    ${marvelStarboyLayer}
    ${stickerChibiLayer}
  </g>
</svg>`;
}

async function main() {
  const cfg = JSON.parse(await fs.readFile(configPath, 'utf-8'));
  const token = process.env.GITHUB_TOKEN || process.env.GH_TOKEN || '';
  const data = await fetchGitHubData(cfg.username, token);

  const assetEntries = await Promise.all(
    Object.entries(cfg.assets || {}).map(async ([k, fname]) => [k, await loadAssetDataUri(fname)])
  );
  const assets = Object.fromEntries(assetEntries);

  await fs.mkdir(outDir, { recursive: true });
  await Promise.all([
    fs.writeFile(path.join(outDir, 'hero.svg'), renderHero(cfg, data, assets), 'utf-8'),
    fs.writeFile(path.join(outDir, 'metrics.svg'), renderMetrics(cfg, data, assets), 'utf-8')
  ]);

  console.log(`[OK] 2 kartu Spidey Denim (hero.svg & metrics.svg) berhasil dibuat di ${outDir}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
