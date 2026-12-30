import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const configPath = path.join(__dirname, 'config.json');
const assetsDir = path.join(__dirname, 'assets');
const outDir = path.join(__dirname, 'cards');

const W = 980;

/**
 * Strict XML escaper so every generated SVG is 100% valid on GitHub.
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
 * Read local asset from profile/assets/ and encode as Base64 Data URI.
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
    console.warn(`[WARN] Asset tidak ditemukan di profile/assets/${filename}`);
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
        'User-Agent': 'ahnfsdqi-spidey-denim-v5'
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
  const counts = [2, 3, 2, 4, 3, 5, 4, 6, 5, 8, 18, 64];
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
    totalContributions: 124,
    longestStreak: 5,
    currentStreak: 5,
    totalStars: 11,
    totalRepos: 11,
    followers: 1,
    bestMonth: { label: 'Dec', count: 64 },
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

function commonStyles(fontSans, fontMono) {
  return `
    <style>
      @keyframes senseFlash {
        0%, 100% { opacity: 1; transform: scale(1); }
        50% { opacity: 0.35; transform: scale(1.06); }
      }
      @keyframes stickerFloat {
        0%, 100% { transform: translateY(0px); }
        50% { transform: translateY(-5px); }
      }
      .sense-anim {
        transform-box: fill-box;
        transform-origin: center;
        animation: senseFlash 1.8s ease-in-out infinite;
      }
      .sense-anim-delay {
        transform-box: fill-box;
        transform-origin: center;
        animation: senseFlash 1.8s ease-in-out 0.6s infinite;
      }
      .float-anim {
        animation: stickerFloat 3.6s ease-in-out infinite;
      }
      .float-anim-delay {
        animation: stickerFloat 4.2s ease-in-out 0.8s infinite;
      }
      .display-lg {
        font-family: ${fontSans};
        font-weight: 800;
        letter-spacing: -1.5px;
      }
      .label-mono {
        font-family: ${fontMono};
        font-weight: 600;
        letter-spacing: 1.5px;
      }
    </style>
  `;
}

function renderHero(cfg, data, assets) {
  const t = cfg.theme;
  const fSans = cfg.typography.sans;
  const fMono = cfg.typography.mono;
  const H = 368;

  const bgImg = assets.denimBg
    ? `<image href="${assets.denimBg}" x="0" y="0" width="${W}" height="${H}" preserveAspectRatio="xMidYMid slice"/>`
    : `<rect x="0" y="0" width="${W}" height="${H}" fill="${escapeXml(t.denimFallback)}"/>`;

  const logoImg = assets.logoSpiderman
    ? `<image href="${assets.logoSpiderman}" x="438" y="34" width="150" height="72" preserveAspectRatio="xMidYMid meet"/>`
    : '';

  const boltLeftImg = assets.lightningLeft
    ? `<image href="${assets.lightningLeft}" x="20" y="14" width="132" height="102" preserveAspectRatio="xMidYMid meet" class="sense-anim"/>`
    : '';

  const boltRightImg = assets.lightningRight
    ? `<image href="${assets.lightningRight}" x="826" y="72" width="124" height="124" preserveAspectRatio="xMidYMid meet" class="sense-anim-delay"/>`
    : '';

  const legoSwingImg = assets.legoSwing
    ? `<image href="${assets.legoSwing}" x="606" y="36" width="290" height="316" preserveAspectRatio="xMidYMid meet"/>`
    : '';

  return `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" fill="none" xmlns="http://www.w3.org/2000/svg">
  <defs>
    <clipPath id="heroClip">
      <rect x="0" y="0" width="${W}" height="${H}" rx="28"/>
    </clipPath>
  </defs>
  ${commonStyles(fSans, fMono)}

  <g clip-path="url(#heroClip)">
    ${bgImg}
    <rect x="0" y="0" width="${W}" height="${H}" fill="#0A1224" opacity="0.22"/>

    <!-- Embedded PNG Assets (Base64) -->
    ${boltLeftImg}
    ${logoImg}
    ${boltRightImg}
    ${legoSwingImg}

    <!-- Top-right Badge (gedearyarp monospace style) -->
    <text x="926" y="42" text-anchor="end" fill="${escapeXml(t.yellow)}" class="label-mono" font-size="12">${escapeXml(cfg.badge)}</text>

    <!-- 3-Line Big Geometric Sans-Serif Title (68px, weight 800, -1.5px tracking) -->
    <text x="58" y="152" fill="${escapeXml(t.white)}" class="display-lg" font-size="68">${escapeXml(cfg.heroLine1)}</text>
    <text x="58" y="220" fill="${escapeXml(t.yellow)}" class="display-lg" font-size="68">${escapeXml(cfg.heroLine2)}</text>
    <text x="58" y="288" fill="${escapeXml(t.white)}" class="display-lg" font-size="68">${escapeXml(cfg.heroLine3)}</text>

    <!-- Subtitle -->
    <text x="60" y="328" fill="#EF4444" font-family="${fSans}" font-size="15" font-weight="700">${escapeXml(cfg.subtitle)}</text>
  </g>
</svg>`;
}

function renderMetrics(cfg, data, assets) {
  const t = cfg.theme;
  const fSans = cfg.typography.sans;
  const fMono = cfg.typography.mono;
  const H = 924;

  const bgImg = assets.denimBg
    ? `<image href="${assets.denimBg}" x="0" y="0" width="${W}" height="${H}" preserveAspectRatio="xMidYMid slice"/>`
    : `<rect x="0" y="0" width="${W}" height="${H}" fill="${escapeXml(t.denimFallback)}"/>`;

  const legoUpsideImg = assets.legoUpside
    ? `<image href="${assets.legoUpside}" x="394" y="-8" width="166" height="214" preserveAspectRatio="xMidYMid meet"/>`
    : '';

  const stickerEyesImg = assets.stickerEyes
    ? `<image href="${assets.stickerEyes}" x="16" y="218" width="106" height="106" preserveAspectRatio="xMidYMid meet" class="float-anim"/>`
    : '';

  const stickerHeadImg = assets.stickerHead
    ? `<image href="${assets.stickerHead}" x="526" y="330" width="76" height="114" preserveAspectRatio="xMidYMid meet" class="float-anim-delay"/>`
    : '';

  const marvelStarboyImg = assets.marvelStarboy
    ? `<image href="${assets.marvelStarboy}" x="150" y="806" width="380" height="106" preserveAspectRatio="xMidYMid meet"/>`
    : '';

  const chibiImg = assets.chibiSpidey
    ? `<image href="${assets.chibiSpidey}" x="710" y="794" width="118" height="114" preserveAspectRatio="xMidYMid meet" class="float-anim-delay"/>`
    : '';

  // 12-month flat bars inside Contributions card (gedearyarp proportion)
  const maxMonth = Math.max(...data.monthly.map((m) => m.count), 1);
  const bars = data.monthly.map((m, i) => {
    const bw = 28;
    const bgap = 12;
    const bx = 76 + i * (bw + bgap);
    const maxH = 54;
    const bh = Math.max(6, Math.round((m.count / maxMonth) * maxH));
    const by = 248 - bh;
    const isBest = m.label === data.bestMonth.label && m.count === data.bestMonth.count;
    return `
      <rect x="${bx}" y="${by}" width="${bw}" height="${bh}" rx="5" fill="${isBest ? '#0A0D14' : '#9E1B1B'}"/>
      <text x="${bx + bw / 2}" y="268" text-anchor="middle" fill="#FFFFFF" class="label-mono" font-size="11">${escapeXml(m.label.charAt(0))}</text>
    `;
  }).join('');

  // Top Languages progress bar + well-spaced legend (no overlap!)
  const barX = 48;
  const barW = 884;
  let cursor = barX;
  const langSegments = data.topLanguages.map((l) => {
    const sw = Math.max(18, Math.round((l.percent / 100) * barW));
    const rect = `<rect x="${cursor}" y="534" width="${sw}" height="20" fill="${escapeXml(l.color)}"/>`;
    cursor += sw;
    return rect;
  }).join('');

  // Dynamic cursor spacing based on actual character length so long names like "JUPYTER NOTEBOOK 29%" never collide with "DART 27%"
  let legendX = 48;
  const langLegend = data.topLanguages.map((l) => {
    const labelText = `${l.name.toUpperCase()} ${l.percent}%`;
    const estWidth = Math.max(115, labelText.length * 8.9 + 44);
    const item = `
      <rect x="${legendX}" y="571" width="12" height="12" rx="3" fill="${escapeXml(l.color)}"/>
      <text x="${legendX + 20}" y="582" fill="#FFFFFF" class="label-mono" font-size="12">${escapeXml(labelText)}</text>
    `;
    legendX += estWidth;
    return item;
  }).join('');

  // 26-Week Activity Heatmap
  const cell = 14;
  const cgap = 8;
  const gridStartX = 296;
  const gridStartY = 640;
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
    <clipPath id="metricsClip">
      <rect x="0" y="0" width="${W}" height="${H}" rx="28"/>
    </clipPath>
    <clipPath id="langBarClip">
      <rect x="${barX}" y="534" width="${barW}" height="20" rx="10"/>
    </clipPath>
  </defs>
  ${commonStyles(fSans, fMono)}

  <g clip-path="url(#metricsClip)">
    ${bgImg}
    <rect x="0" y="0" width="${W}" height="${H}" fill="#0A1224" opacity="0.24"/>

    <!-- ROW 1: Contributions (Red) + Longest Streak (Blue) -->
    <rect x="44" y="64" width="546" height="222" rx="22" fill="${escapeXml(t.red)}"/>
    <text x="78" y="106" fill="#FEE2E2" class="label-mono" font-size="12">CONTRIBUTIONS</text>
    <text x="78" y="182" fill="#FFFFFF" class="display-lg" font-size="68">${data.totalContributions}</text>
    ${bars}

    <rect x="614" y="64" width="322" height="222" rx="22" fill="${escapeXml(t.blue)}"/>
    <text x="646" y="106" fill="#DBEAFE" class="label-mono" font-size="12">LONGEST STREAK</text>
    <text x="646" y="184" fill="#FACC15" class="display-lg" font-size="68">${data.longestStreak}</text>
    <text x="646" y="226" fill="#FFFFFF" font-family="${fSans}" font-size="22" font-weight="700">days in a row</text>
    <text x="646" y="262" fill="#DBEAFE" class="label-mono" font-size="11">CURRENT STREAK: ${data.currentStreak} DAYS</text>

    <!-- ROW 2: 3 Equal Color Blocks -->
    <rect x="44" y="314" width="276" height="156" rx="22" fill="${escapeXml(t.blue)}"/>
    <text x="72" y="348" fill="#DBEAFE" class="label-mono" font-size="12">BEST MONTH</text>
    <text x="72" y="416" fill="#FACC15" class="display-lg" font-size="62">${escapeXml(data.bestMonth.label.toUpperCase())}</text>
    <text x="72" y="448" fill="#DBEAFE" class="label-mono" font-size="11">${data.bestMonth.count} CONTRIBUTIONS</text>

    <rect x="346" y="314" width="276" height="156" rx="22" fill="${escapeXml(t.yellow)}"/>
    <text x="374" y="348" fill="#18181B" class="label-mono" font-size="12">PUBLIC REPOS</text>
    <text x="374" y="416" fill="#C82323" class="display-lg" font-size="64">${data.totalRepos}</text>
    <text x="374" y="448" fill="#18181B" class="label-mono" font-size="11">${data.followers} FOLLOWERS</text>

    <rect x="648" y="314" width="288" height="156" rx="22" fill="${escapeXml(t.brown)}"/>
    <text x="676" y="348" fill="#FEE2E2" class="label-mono" font-size="12">TOTAL STARS</text>
    <text x="676" y="416" fill="#FACC15" class="display-lg" font-size="64">${data.totalStars}</text>
    <text x="676" y="448" fill="#FEE2E2" class="label-mono" font-size="11">ACROSS ${data.totalRepos} PUBLIC REPOS</text>

    <!-- Embedded PNG Characters & Stickers (Base64) -->
    ${legoUpsideImg}
    ${stickerEyesImg}
    ${stickerHeadImg}

    <!-- ROW 3: Top Languages -->
    <text x="48" y="514" fill="#E2E8F0" class="label-mono" font-size="12">TOP LANGUAGES</text>
    <text x="932" y="516" text-anchor="end" fill="#FFFFFF" class="display-lg" font-size="26">${escapeXml(data.topLanguages[0]?.name || 'Jupyter Notebook')}</text>
    <g clip-path="url(#langBarClip)">
      <rect x="${barX}" y="534" width="${barW}" height="20" fill="#1E293B"/>
      ${langSegments}
    </g>
    ${langLegend}

    <!-- ROW 4: Activity 26 Weeks Heatmap -->
    <rect x="44" y="618" width="892" height="176" rx="20" fill="${escapeXml(t.navyPanel)}"/>
    <text x="80" y="656" fill="#94A3B8" class="label-mono" font-size="11">ACTIVITY</text>
    <text x="80" y="692" fill="#FFFFFF" class="display-lg" font-size="26">26 Weeks</text>
    <text x="80" y="720" fill="#CBD5E1" class="label-mono" font-size="11">${data.totalContributions} / YR</text>

    <g transform="translate(80, 754)">
      <text x="0" y="10" fill="#94A3B8" class="label-mono" font-size="10">LESS</text>
      <rect x="40" y="0" width="11" height="11" rx="2.5" fill="#222A3A"/>
      <rect x="55" y="0" width="11" height="11" rx="2.5" fill="#1D4ED8"/>
      <rect x="70" y="0" width="11" height="11" rx="2.5" fill="#3B82F6"/>
      <rect x="85" y="0" width="11" height="11" rx="2.5" fill="#FACC15"/>
      <rect x="100" y="0" width="11" height="11" rx="2.5" fill="#E23636"/>
      <text x="118" y="10" fill="#94A3B8" class="label-mono" font-size="10">MORE</text>
    </g>

    ${heatCells}

    <!-- ROW 5: Footer Stickers -->
    ${marvelStarboyImg}
    ${chibiImg}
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

  console.log(`[OK] 2 kartu Spidey Denim v5 (Base64 + gedearyarp font) dibuat di ${outDir}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
