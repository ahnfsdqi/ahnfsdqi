import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ASSETS_DIR = path.join(__dirname, "assets");
const FONTS_DIR = path.join(__dirname, "fonts");

const USERNAME = process.env.GH_USERNAME || "ahnfsdqi";
const DISPLAY_NAME = process.env.DISPLAY_NAME || "Ahnafussidqi";
const TOKEN = process.env.GH_TOKEN || process.env.GITHUB_TOKEN || "";
const YEAR = Number(process.env.WRAPPED_YEAR || new Date().getUTCFullYear());

function toDataUri(filePath, mime) {
  const buf = fs.readFileSync(filePath);
  return `data:${mime};base64,${buf.toString("base64")}`;
}

function loadAsset(filename, mime = "image/png") {
  const p = path.join(ASSETS_DIR, filename);
  if (!fs.existsSync(p)) {
    throw new Error(`Asset tidak ditemukan: ${p}`);
  }
  return toDataUri(p, mime);
}

function loadLocalFontFace(family, filename, weight = 700) {
  const p = path.join(FONTS_DIR, filename);
  if (!fs.existsSync(p)) {
    console.warn(`[warn] Font lokal belum ada: ${p}. Jalankan workflow atau letakkan .woff2 manual.`);
    return "";
  }
  const b64 = fs.readFileSync(p).toString("base64");
  return `
  @font-face {
    font-family: '${family}';
    font-style: normal;
    font-weight: ${weight};
    font-display: block;
    src: url(data:font/woff2;base64,${b64}) format('woff2');
  }`;
}

async function fetchGitHubStats() {
  const fallback = {
    contributions: 125,
    longestStreak: 5,
    currentStreak: 1,
    publicRepos: 11,
    totalStars: 2,
    bestMonth: "DEC",
    bestMonthCount: 54,
    bestDay: "SUN",
    monthly: [0, 0, 0, 0, 0, 0, 0, 14, 18, 22, 17, 54],
    languages: [
      { name: "Jupyter Notebook", pct: 46, color: "#FFD600" },
      { name: "JavaScript", pct: 32, color: "#E62429" },
      { name: "Python", pct: 22, color: "#2B6CB0" },
    ],
    activeDays: 38,
  };

  if (!TOKEN) return fallback;

  try {
    const query = `
      query($login: String!, $from: DateTime!, $to: DateTime!) {
        user(login: $login) {
          repositories(first: 100, privacy: PUBLIC, ownerAffiliations: OWNER) {
            totalCount
            nodes {
              stargazerCount
              primaryLanguage { name color }
            }
          }
          contributionsCollection(from: $from, to: $to) {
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
    const res = await fetch("https://api.github.com/graphql", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${TOKEN}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        query,
        variables: {
          login: USERNAME,
          from: `${YEAR}-01-01T00:00:00Z`,
          to: `${YEAR}-12-31T23:59:59Z`,
        },
      }),
    });
    if (!res.ok) return fallback;
    const json = await res.json();
    const user = json?.data?.user;
    if (!user) return fallback;

    const cal = user.contributionsCollection.contributionCalendar;
    const days = cal.weeks.flatMap((w) => w.contributionDays);
    const months = ["JAN","FEB","MAR","APR","MAY","JUN","JUL","AUG","SEP","OCT","NOV","DEC"];
    const monthly = new Array(12).fill(0);
    const weekdays = new Array(7).fill(0);
    const wdNames = ["SUN","MON","TUE","WED","THU","FRI","SAT"];

    let longestStreak = 0, cur = 0, activeDays = 0;
    for (const d of days) {
      const m = Number(d.date.slice(5, 7)) - 1;
      monthly[m] += d.contributionCount;
      weekdays[d.weekday] += d.contributionCount;
      if (d.contributionCount > 0) {
        activeDays++;
        cur++;
        if (cur > longestStreak) longestStreak = cur;
      } else {
        cur = 0;
      }
    }
    let currentStreak = 0;
    for (let i = days.length - 1; i >= 0; i--) {
      if (days[i].contributionCount > 0) currentStreak++;
      else if (i < days.length - 1) break;
    }

    const bestMonthIdx = monthly.indexOf(Math.max(...monthly));
    const bestDayIdx = weekdays.indexOf(Math.max(...weekdays));
    const totalStars = user.repositories.nodes.reduce((a, r) => a + (r.stargazerCount || 0), 0);

    const langCounts = {};
    for (const r of user.repositories.nodes) {
      if (r.primaryLanguage?.name) {
        langCounts[r.primaryLanguage.name] = (langCounts[r.primaryLanguage.name] || 0) + 1;
      }
    }
    const palette = ["#FFD600", "#E62429", "#2B6CB0", "#38BDF8"];
    const totalLangs = Object.values(langCounts).reduce((a, b) => a + b, 0) || 1;
    const languages = Object.entries(langCounts)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
      .map(([name, c], i) => ({
        name,
        pct: Math.max(1, Math.round((c / totalLangs) * 100)),
        color: palette[i % palette.length],
      }));

    return {
      contributions: cal.totalContributions,
      longestStreak,
      currentStreak,
      publicRepos: user.repositories.totalCount,
      totalStars,
      bestMonth: months[bestMonthIdx],
      bestMonthCount: monthly[bestMonthIdx],
      bestDay: wdNames[bestDayIdx],
      monthly,
      languages: languages.length ? languages : fallback.languages,
      activeDays,
    };
  } catch {
    return fallback;
  }
}

function buildHeroSvg(fontsCss, assets) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="400" viewBox="0 0 800 400" fill="none">
  <defs>
    <style>
      ${fontsCss}
      .title { font-family: 'Space Grotesk', system-ui, -apple-system, sans-serif; font-weight: 700; }
      .mono { font-family: 'Space Mono', ui-monospace, SFMono-Regular, monospace; font-weight: 700; letter-spacing: 0.14em; }
    </style>
    <clipPath id="cardClip">
      <rect width="800" height="400" rx="22"/>
    </clipPath>
    <linearGradient id="denimShade" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#0B1528" stop-opacity="0.72"/>
      <stop offset="55%" stop-color="#0F1F3D" stop-opacity="0.48"/>
      <stop offset="100%" stop-color="#091121" stop-opacity="0.78"/>
    </linearGradient>
    <filter id="stickerShadow" x="-20%" y="-20%" width="140%" height="140%">
      <feDropShadow dx="0" dy="6" stdDeviation="6" flood-color="#000000" flood-opacity="0.55"/>
    </filter>
  </defs>

  <g clip-path="url(#cardClip)">
    <!-- Denim background -->
    <image href="${assets.denim}" x="0" y="0" width="800" height="400" preserveAspectRatio="xMidYMid slice"/>
    <rect width="800" height="400" fill="url(#denimShade)"/>

    <!-- Comic top progress bars -->
    <g opacity="0.9">
      <rect x="28" y="16" width="128" height="4" rx="2" fill="#FFD600"/>
      <rect x="164" y="16" width="128" height="4" rx="2" fill="#FFFFFF" fill-opacity="0.28"/>
      <rect x="300" y="16" width="128" height="4" rx="2" fill="#FFFFFF" fill-opacity="0.28"/>
      <rect x="436" y="16" width="128" height="4" rx="2" fill="#FFFFFF" fill-opacity="0.28"/>
      <rect x="572" y="16" width="128" height="4" rx="2" fill="#FFFFFF" fill-opacity="0.28"/>
    </g>

    <!-- Petir biru-merah pojok kiri atas dekat Hello -->
    <image href="${assets.boltBlueRed}" x="18" y="28" width="68" height="45" preserveAspectRatio="xMidYMid meet" filter="url(#stickerShadow)"/>

    <!-- Label kapital Space Mono Bold -->
    <text x="48" y="96" class="mono" font-size="14" fill="#FFD600">SPIDEY-DEV · @${USERNAME.toUpperCase()}</text>

    <!-- Judul utama Space Grotesk Bold 700 -->
    <text x="46" y="172" class="title" font-size="78" fill="#FFFFFF">Hello</text>
    <text x="46" y="246" class="title" font-size="74" fill="#FFD600">My Name</text>
    <text x="46" y="320" class="title" font-size="68" fill="#FFFFFF">${DISPLAY_NAME}</text>

    <!-- Subtitle -->
    <text x="48" y="358" class="mono" font-size="12" fill="#E2E8F0">FULL-STACK · UI/UX · INFORMATICS ENGINEERING</text>

    <!-- Logo SPIDER-MAN miring di tengah-atas -->
    <g transform="translate(302, 28) rotate(-8)" filter="url(#stickerShadow)">
      <image href="${assets.logoSpidey}" x="0" y="0" width="178" height="84" preserveAspectRatio="xMidYMid meet"/>
    </g>

    <!-- Patch bundar Spider-Man bordir -->
    <image href="${assets.patchSpidey}" x="382" y="276" width="68" height="68" preserveAspectRatio="xMidYMid meet" filter="url(#stickerShadow)"/>

    <!-- Petir merah di sebelah kanan kepala LEGO Spider-Man -->
    <image href="${assets.boltRedAlt}" x="676" y="34" width="96" height="36" preserveAspectRatio="xMidYMid meet" filter="url(#stickerShadow)"/>

    <!-- Karakter 3D LEGO Spider-Man berayun di sisi kanan -->
    <image href="${assets.legoSwing}" x="478" y="16" width="290" height="334" preserveAspectRatio="xMidYMid meet" filter="url(#stickerShadow)"/>

    <!-- Frame border -->
    <rect x="1" y="1" width="798" height="398" rx="21" stroke="#FFFFFF" stroke-opacity="0.18" stroke-width="2"/>
  </g>
</svg>`;
}

function buildMetricsSvg(fontsCss, assets, stats) {
  const maxM = Math.max(...stats.monthly, 1);
  const monthLabels = ["J","F","M","A","M","J","J","A","S","O","N","D"];
  const barsSvg = stats.monthly
    .map((val, i) => {
      const h = val > 0 ? Math.max(8, Math.round((val / maxM) * 58)) : 6;
      const x = 52 + i * 32;
      const y = 216 - h;
      const fill = val === maxM && val > 0 ? "#111827" : "#7F1D1D";
      const op = val > 0 ? 1 : 0.45;
      return `<rect x="${x}" y="${y}" width="22" height="${h}" rx="5" fill="${fill}" fill-opacity="${op}"/>
      <text x="${x + 11}" y="232" text-anchor="middle" class="mono" font-size="10" fill="#FEE2E2">${monthLabels[i]}</text>`;
    })
    .join("\n    ");

  // Top languages bar
  let barX = 28;
  const totalW = 744;
  const langBars = stats.languages
    .map((l) => {
      const w = Math.max(24, Math.round((l.pct / 100) * totalW));
      const rect = `<rect x="${barX}" y="492" width="${w}" height="16" rx="4" fill="${l.color}"/>`;
      barX += w;
      return rect;
    })
    .join("\n    ");

  const langLegend = stats.languages
    .map((l, i) => {
      const lx = 28 + i * 240;
      return `<rect x="${lx}" y="520" width="12" height="12" rx="3" fill="${l.color}"/>
      <text x="${lx + 20}" y="531" class="mono" font-size="12" fill="#E2E8F0">${l.name.toUpperCase()} ${l.pct}%</text>`;
    })
    .join("\n    ");

  // 26-week mini contribution grid
  const cols = 38;
  const rows = 5;
  let dots = "";
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const hash = (r * 31 + c * 17 + stats.contributions) % 19;
      let fill = "#1E293B";
      if (hash === 0 || hash === 7) fill = "#FFD600";
      else if (hash === 3 || hash === 11) fill = "#E62429";
      else if (hash === 5) fill = "#2563EB";
      dots += `<rect x="${28 + c * 19.6}" y="${608 + r * 14}" width="13" height="10" rx="3" fill="${fill}" fill-opacity="0.92"/>`;
    }
  }

  const topLangName = stats.languages[0]?.name || "Jupyter Notebook";

  return `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="760" viewBox="0 0 800 760" fill="none">
  <defs>
    <style>
      ${fontsCss}
      .title { font-family: 'Space Grotesk', system-ui, -apple-system, sans-serif; font-weight: 700; }
      .mono { font-family: 'Space Mono', ui-monospace, SFMono-Regular, monospace; font-weight: 700; letter-spacing: 0.12em; }
    </style>
    <clipPath id="wrapClip">
      <rect width="800" height="760" rx="22"/>
    </clipPath>
    <linearGradient id="bgShade" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#0B1528" stop-opacity="0.82"/>
      <stop offset="100%" stop-color="#060B16" stop-opacity="0.90"/>
    </linearGradient>
    <filter id="sh" x="-20%" y="-20%" width="140%" height="140%">
      <feDropShadow dx="0" dy="5" stdDeviation="5" flood-color="#000000" flood-opacity="0.5"/>
    </filter>
  </defs>

  <g clip-path="url(#wrapClip)">
    <image href="${assets.denim}" x="0" y="0" width="800" height="760" preserveAspectRatio="xMidYMid slice"/>
    <rect width="800" height="760" fill="url(#bgShade)"/>

    <!-- Progress bars -->
    <g opacity="0.9">
      <rect x="28" y="16" width="128" height="4" rx="2" fill="#FFFFFF" fill-opacity="0.28"/>
      <rect x="164" y="16" width="128" height="4" rx="2" fill="#FFD600"/>
      <rect x="300" y="16" width="128" height="4" rx="2" fill="#FFFFFF" fill-opacity="0.28"/>
      <rect x="436" y="16" width="128" height="4" rx="2" fill="#FFFFFF" fill-opacity="0.28"/>
      <rect x="572" y="16" width="128" height="4" rx="2" fill="#FFFFFF" fill-opacity="0.28"/>
    </g>

    <!-- KOTAK MERAH: CONTRIBUTIONS -->
    <rect x="28" y="38" width="446" height="218" rx="20" fill="#DC2626"/>
    <text x="52" y="70" class="mono" font-size="13" fill="#FEE2E2">CONTRIBUTIONS</text>
    <text x="50" y="148" class="title" font-size="88" fill="#111827">${stats.contributions}</text>
    ${barsSvg}
    <!-- Stiker mata kuning pojok kiri bawah kotak merah -->
    <image href="${assets.stickerEyes}" x="8" y="192" width="76" height="75" preserveAspectRatio="xMidYMid meet" filter="url(#sh)"/>
    <!-- LEGO Spider-Man terbalik menggantung rapi di kanan atas kotak merah -->
    <image href="${assets.legoUpside}" x="348" y="14" width="124" height="164" preserveAspectRatio="xMidYMid meet" filter="url(#sh)"/>

    <!-- KOTAK BIRU: LONGEST STREAK -->
    <rect x="492" y="38" width="280" height="218" rx="20" fill="#1D4ED8"/>
    <text x="518" y="70" class="mono" font-size="13" fill="#DBEAFE">LONGEST STREAK</text>
    <text x="516" y="156" class="title" font-size="92" fill="#FFFFFF">${stats.longestStreak}</text>
    <text x="518" y="194" class="title" font-size="24" fill="#FFD600">days in a row</text>
    <text x="518" y="232" class="mono" font-size="11" fill="#DBEAFE">CURRENT STREAK: ${stats.currentStreak} DAYS</text>

    <!-- KOTAK KUNING: PUBLIC REPOS -->
    <rect x="28" y="274" width="234" height="166" rx="20" fill="#FFD600"/>
    <text x="52" y="306" class="mono" font-size="12" fill="#713F12">PUBLIC REPOS</text>
    <text x="50" y="386" class="title" font-size="78" fill="#111827">${stats.publicRepos}</text>
    <text x="52" y="420" class="mono" font-size="11" fill="#713F12">ACTIVE REPOSITORIES</text>
    <!-- Stiker kepala Spidey di kotak kuning Public Repos -->
    <image href="${assets.stickerHead}" x="192" y="334" width="66" height="101" preserveAspectRatio="xMidYMid meet" filter="url(#sh)"/>

    <!-- KOTAK MERAH MUDA/ORANGE: BEST MONTH -->
    <rect x="280" y="274" width="234" height="166" rx="20" fill="#F97316"/>
    <text x="304" y="306" class="mono" font-size="12" fill="#FFF7ED">BEST MONTH</text>
    <text x="302" y="382" class="title" font-size="68" fill="#111827">${stats.bestMonth}</text>
    <text x="304" y="420" class="mono" font-size="11" fill="#FFF7ED">${stats.bestMonthCount} CONTRIBUTIONS</text>

    <!-- KOTAK BIRU TUA: TOTAL STARS -->
    <rect x="532" y="274" width="240" height="166" rx="20" fill="#312E81"/>
    <text x="556" y="306" class="mono" font-size="12" fill="#E0E7FF">TOTAL STARS</text>
    <text x="554" y="386" class="title" font-size="78" fill="#FFFFFF">${stats.totalStars}</text>
    <text x="556" y="420" class="mono" font-size="11" fill="#C7D2FE">BEST DAY: ${stats.bestDay}</text>
    <!-- Stiker patch Spidey di kotak Total Stars -->
    <image href="${assets.patchSpidey}" x="688" y="328" width="70" height="70" preserveAspectRatio="xMidYMid meet" filter="url(#sh)"/>

    <!-- TOP LANGUAGES -->
    <text x="28" y="478" class="mono" font-size="12" fill="#CBD5E1">TOP LANGUAGES</text>
    <text x="772" y="478" text-anchor="end" class="title" font-size="26" fill="#FFFFFF">${topLangName}</text>
    ${langBars}
    ${langLegend}

    <!-- CODING PERSONALITY -->
    <rect x="28" y="550" width="744" height="44" rx="22" stroke="#FFFFFF" stroke-opacity="0.75" stroke-width="2"/>
    <text x="52" y="577" class="mono" font-size="12" fill="#CBD5E1">CODING PERSONALITY</text>
    <text x="748" y="579" text-anchor="end" class="title" font-size="22" fill="#FFD600">The Spidey Builder</text>

    <!-- Mini heatmap -->
    ${dots}

    <!-- FOOTER: MARVEL, STARBOY, CHIBI SPIDER-MAN -->
    <rect x="0" y="684" width="800" height="76" fill="#050914" fill-opacity="0.78"/>
    <image href="${assets.marvel}" x="28" y="698" width="108" height="50" preserveAspectRatio="xMidYMid meet"/>
    <image href="${assets.starboy}" x="150" y="702" width="268" height="42" preserveAspectRatio="xMidYMid meet"/>
    <text x="444" y="728" class="mono" font-size="11" fill="#94A3B8">GITHUB.COM/${USERNAME.toUpperCase()} · ${stats.activeDays} ACTIVE DAYS</text>
    <image href="${assets.chibiSpidey}" x="712" y="654" width="66" height="102" preserveAspectRatio="xMidYMid meet" filter="url(#sh)"/>

    <rect x="1" y="1" width="798" height="758" rx="21" stroke="#FFFFFF" stroke-opacity="0.18" stroke-width="2"/>
  </g>
</svg>`;
}

async function main() {
  const fontsCss = [
    loadLocalFontFace("Space Grotesk", "SpaceGrotesk-Bold.woff2", 700),
    loadLocalFontFace("Space Mono", "SpaceMono-Bold.woff2", 700),
  ].join("\n");

  const assets = {
    denim: loadAsset("denim-bg.jpg", "image/jpeg"),
    logoSpidey: loadAsset("logo-spiderman.png"),
    legoSwing: loadAsset("lego-swing.png"),
    legoUpside: loadAsset("lego-upside.png"),
    stickerEyes: loadAsset("sticker-eyes.png"),
    stickerHead: loadAsset("sticker-head.png"),
    patchSpidey: loadAsset("patch-spidey.png"),
    boltBlueRed: loadAsset("bolt-blue-red.png"),
    boltRedAlt: loadAsset("bolt-red-alt.png"),
    chibiSpidey: loadAsset("chibi-spidey.png"),
    marvel: loadAsset("marvel-pixel.png"),
    starboy: loadAsset("starboy-pixel.png"),
  };

  const stats = await fetchGitHubStats();
  fs.writeFileSync(path.join(__dirname, "hero.svg"), buildHeroSvg(fontsCss, assets), "utf-8");
  fs.writeFileSync(path.join(__dirname, "metrics.svg"), buildMetricsSvg(fontsCss, assets, stats), "utf-8");
  console.log("[ok] Generated profile/hero.svg and profile/metrics.svg");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
