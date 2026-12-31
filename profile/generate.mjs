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

function escapeXml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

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
  const buf = fs.readFileSync(p);
  const magic = buf.subarray(0, 4).toString("ascii");
  if (magic !== "wOF2") {
    console.warn(`[warn] File font bukan WOFF2 valid (${magic}): ${p}`);
    return "";
  }
  const b64 = buf.toString("base64");
  console.log(`[ok] Embedded font ${family} (${weight}) from ${filename} (${buf.length} bytes)`);
  return `
      @font-face {
        font-family: '${family}';
        font-style: normal;
        font-weight: ${weight};
        font-display: block;
        src: url("data:font/woff2;base64,${b64}") format("woff2");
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
    <style><![CDATA[
      ${fontsCss}
      .hero-title {
        font-family: 'Cal Sans', 'Plus Jakarta Sans', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
        font-weight: 600;
        letter-spacing: -0.03em;
      }
      .mono {
        font-family: 'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, monospace;
        font-weight: 600;
        letter-spacing: 0.06em;
      }
      .sub {
        font-family: 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
        font-weight: 500;
      }

      /* Staggered entrance animations */
      @keyframes riseIn {
        0% { opacity: 0; transform: translateY(18px); }
        100% { opacity: 1; transform: translateY(0); }
      }
      @keyframes popIn {
        0% { opacity: 0; transform: scale(0.8); }
        100% { opacity: 1; transform: scale(1); }
      }
      @keyframes sweepIn {
        0% { transform: scaleX(0); opacity: 0.25; }
        100% { transform: scaleX(1); opacity: 1; }
      }

      /* Ambient continuous animations */
      @keyframes spideySwing {
        0%, 100% { transform: rotate(-2deg) translateY(0px); }
        50% { transform: rotate(2deg) translateY(-6px); }
      }
      @keyframes boltPulse {
        0%, 100% { opacity: 0.78; transform: scale(0.95); }
        50% { opacity: 1; transform: scale(1.07); }
      }
      @keyframes bubbleFloat {
        0%, 100% { transform: translateY(0px); }
        50% { transform: translateY(-4px); }
      }
      @keyframes progressGlow {
        0%, 100% { opacity: 0.88; }
        50% { opacity: 1; }
      }

      .rise {
        animation: riseIn 0.7s cubic-bezier(.2,.8,.2,1) both;
      }
      .pop {
        transform-box: fill-box;
        transform-origin: center;
        animation: popIn 0.6s cubic-bezier(.3,1.4,.5,1) both;
      }
      .sweep {
        transform-box: fill-box;
        transform-origin: left center;
        animation: sweepIn 1s cubic-bezier(.2,.8,.2,1) both;
      }

      .d1 { animation-delay: 0.08s; }
      .d2 { animation-delay: 0.18s; }
      .d3 { animation-delay: 0.28s; }
      .d4 { animation-delay: 0.38s; }
      .d5 { animation-delay: 0.48s; }
      .d6 { animation-delay: 0.60s; }

      .lego-swing {
        transform-origin: 660px 16px;
        animation: spideySwing 4.8s ease-in-out infinite;
      }
      .bolt-left {
        transform-box: fill-box;
        transform-origin: center;
        animation: boltPulse 2.3s ease-in-out infinite;
      }
      .bolt-right {
        transform-box: fill-box;
        transform-origin: center;
        animation: boltPulse 2.7s ease-in-out 0.4s infinite;
      }
      .bubble-float {
        transform-box: fill-box;
        transform-origin: center;
        animation: bubbleFloat 3.6s ease-in-out infinite;
      }
      .progress-active {
        animation: progressGlow 2.8s ease-in-out infinite;
      }
    ]]></style>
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
    <filter id="boltGlow" x="-30%" y="-30%" width="160%" height="160%">
      <feDropShadow dx="0" dy="0" stdDeviation="4" flood-color="#FFD600" flood-opacity="0.65"/>
    </filter>
  </defs>

  <g clip-path="url(#cardClip)">
    <!-- Denim background -->
    <image href="${assets.denim}" x="0" y="0" width="800" height="400" preserveAspectRatio="xMidYMid slice"/>
    <rect width="800" height="400" fill="url(#denimShade)"/>

    <!-- Comic top progress bars (sweep) -->
    <g class="sweep d1" opacity="0.9">
      <rect class="progress-active" x="28" y="16" width="128" height="4" rx="2" fill="#FFD600"/>
      <rect x="164" y="16" width="128" height="4" rx="2" fill="#FFFFFF" fill-opacity="0.28"/>
      <rect x="300" y="16" width="128" height="4" rx="2" fill="#FFFFFF" fill-opacity="0.28"/>
      <rect x="436" y="16" width="128" height="4" rx="2" fill="#FFFFFF" fill-opacity="0.28"/>
      <rect x="572" y="16" width="128" height="4" rx="2" fill="#FFFFFF" fill-opacity="0.28"/>
    </g>

    <!-- Petir biru-merah pojok kiri atas (Spider-Sense pulse) -->
    <g class="bolt-left" filter="url(#boltGlow)">
      <image href="${assets.lightningLeft}" x="18" y="22" width="54" height="36" preserveAspectRatio="xMidYMid meet"/>
    </g>

    <!-- Label kapital JetBrains Mono SemiBold (digeser naik mendekati bar atas) -->
    <text x="88" y="48" class="mono rise d1" font-size="14" fill="#FFD600">SPIDEY-DEV · @${escapeXml(USERNAME.toUpperCase())}</text>

    <!-- Judul utama Cal Sans SemiBold 600 - 68px (3 baris padat: Putih - Kuning - Putih) -->
    <text x="46" y="154" class="hero-title rise d2" font-size="68" fill="#FFFFFF">Hey, I&apos;m</text>
    <text x="46" y="216" class="hero-title rise d3" font-size="68" fill="#FACC15">Naufal</text>
    <text x="46" y="278" class="hero-title rise d4" font-size="68" fill="#FFFFFF">${escapeXml(DISPLAY_NAME)}</text>

    <!-- Subtitle (digeser turun lebih dekat ke tepi bawah kartu) -->
    <text x="48" y="368" class="mono rise d5" font-size="12" fill="#E2E8F0">FULL-STACK · UI/UX · INFORMATICS ENGINEERING</text>

    <!-- Logo SPIDER-MAN miring di tengah-atas (pop) -->
    <g class="pop d4" filter="url(#stickerShadow)">
      <g transform="translate(324, 26) rotate(-8)">
        <image href="${assets.logoSpidey}" x="0" y="0" width="170" height="80" preserveAspectRatio="xMidYMid meet"/>
      </g>
    </g>

    <!-- Stiker bubble friendly neighborhood (digeser ke kanan agar tidak menabrak Ahnafussidqi) -->
    <g class="pop d5">
      <g class="bubble-float" filter="url(#stickerShadow)">
        <image href="${assets.friendlyBubble}" x="472" y="294" width="60" height="60" preserveAspectRatio="xMidYMid meet"/>
      </g>
    </g>

    <!-- Petir merah di sebelah kanan kepala LEGO Spider-Man (Spider-Sense pulse) -->
    <g class="bolt-right" filter="url(#boltGlow)">
      <image href="${assets.lightningRight}" x="692" y="28" width="88" height="34" preserveAspectRatio="xMidYMid meet"/>
    </g>

    <!-- Karakter 3D LEGO Spider-Man berayun di sisi kanan (digeser sedikit ke kanan untuk ruang aman) -->
    <g class="lego-swing" filter="url(#stickerShadow)">
      <image href="${assets.legoSwing}" x="528" y="16" width="264" height="320" preserveAspectRatio="xMidYMid meet"/>
    </g>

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
      const delay = (0.35 + i * 0.045).toFixed(2);
      return `<rect class="grow" style="animation-delay:${delay}s" x="${x}" y="${y}" width="22" height="${h}" rx="5" fill="${fill}" fill-opacity="${op}"/>
      <text x="${x + 11}" y="232" text-anchor="middle" class="mono" font-size="10" fill="#FEE2E2">${escapeXml(monthLabels[i])}</text>`;
    })
    .join("\n    ");

  // Top languages bar
  let barX = 28;
  const totalW = 744;
  const langBars = stats.languages
    .map((l) => {
      const w = Math.max(24, Math.round((l.pct / 100) * totalW));
      const rect = `<rect x="${barX}" y="492" width="${w}" height="16" rx="4" fill="${escapeXml(l.color)}"/>`;
      barX += w;
      return rect;
    })
    .join("\n    ");

  const langLegend = stats.languages
    .map((l, i) => {
      const lx = 28 + i * 240;
      return `<rect x="${lx}" y="520" width="12" height="12" rx="3" fill="${escapeXml(l.color)}"/>
      <text x="${lx + 20}" y="531" class="mono" font-size="12" fill="#E2E8F0">${escapeXml(l.name.toUpperCase())} ${escapeXml(l.pct)}%</text>`;
    })
    .join("\n    ");

  // 26-week mini contribution grid with staggered shimmer
  const cols = 38;
  const rows = 5;
  let dots = "";
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const hash = (r * 31 + c * 17 + stats.contributions) % 19;
      let fill = "#1E293B";
      let cls = "";
      let delay = ((c * 0.08 + r * 0.14) % 2.8).toFixed(2);
      if (hash === 0 || hash === 7) {
        fill = "#FFD600";
        cls = ` class="hm-active" style="animation-delay:${delay}s"`;
      } else if (hash === 3 || hash === 11) {
        fill = "#E62429";
        cls = ` class="hm-active" style="animation-delay:${delay}s"`;
      } else if (hash === 5) {
        fill = "#2563EB";
        cls = ` class="hm-active" style="animation-delay:${delay}s"`;
      }
      dots += `<rect${cls} x="${28 + c * 19.6}" y="${608 + r * 14}" width="13" height="10" rx="3" fill="${fill}" fill-opacity="0.92"/>`;
    }
  }

  const topLangName = stats.languages[0]?.name || "JavaScript";

  // Helper to build safe SVG counter tick layers (0 -> mid -> final) with static final fallback
  function counterMarkup(finalVal, x, y, fontSize, fill, delayBase = 0.25) {
    const mid1 = Math.round(finalVal * 0.35);
    const mid2 = Math.round(finalVal * 0.72);
    return `
    <g class="counter-wrap" aria-label="${escapeXml(finalVal)}">
      <text x="${x}" y="${y}" class="metric-num count-step-0" style="animation-delay:${delayBase}s" font-size="${fontSize}" fill="${fill}">0</text>
      <text x="${x}" y="${y}" class="metric-num count-step-1" style="animation-delay:${(delayBase + 0.18).toFixed(2)}s" font-size="${fontSize}" fill="${fill}">${escapeXml(mid1)}</text>
      <text x="${x}" y="${y}" class="metric-num count-step-2" style="animation-delay:${(delayBase + 0.36).toFixed(2)}s" font-size="${fontSize}" fill="${fill}">${escapeXml(mid2)}</text>
      <text x="${x}" y="${y}" class="metric-num count-final" style="animation-delay:${(delayBase + 0.54).toFixed(2)}s" font-size="${fontSize}" fill="${fill}">${escapeXml(finalVal)}</text>
    </g>`;
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="760" viewBox="0 0 800 760" fill="none">
  <defs>
    <style><![CDATA[
      ${fontsCss}
      .hero-title {
        font-family: 'Cal Sans', 'Plus Jakarta Sans', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
        font-weight: 600;
        letter-spacing: -0.02em;
      }
      .metric-num {
        font-family: 'Cal Sans', 'Archivo', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
        font-weight: 600;
        letter-spacing: -0.02em;
      }
      .mono {
        font-family: 'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, monospace;
        font-weight: 600;
        letter-spacing: 0.06em;
      }
      .sub {
        font-family: 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
        font-weight: 500;
      }

      /* Staggered entrance animations */
      @keyframes riseIn {
        0% { opacity: 0; transform: translateY(18px); }
        100% { opacity: 1; transform: translateY(0); }
      }
      @keyframes popIn {
        0% { opacity: 0; transform: scale(0.8); }
        100% { opacity: 1; transform: scale(1); }
      }
      @keyframes growBar {
        0% { transform: scaleY(0); }
        100% { transform: scaleY(1); }
      }
      @keyframes sweepIn {
        0% { transform: scaleX(0); opacity: 0.3; }
        100% { transform: scaleX(1); opacity: 1; }
      }

      /* Safe SVG counter step keyframes */
      @keyframes tickFlash {
        0% { opacity: 0; transform: translateY(6px); }
        15% { opacity: 1; transform: translateY(0); }
        85% { opacity: 1; transform: translateY(0); }
        100% { opacity: 0; transform: translateY(-6px); }
      }
      @keyframes tickFinal {
        0% { opacity: 0; transform: translateY(6px); }
        100% { opacity: 1; transform: translateY(0); }
      }

      .rise {
        animation: riseIn 0.7s cubic-bezier(.2,.8,.2,1) both;
      }
      .pop {
        transform-box: fill-box;
        transform-origin: center;
        animation: popIn 0.6s cubic-bezier(.3,1.4,.5,1) both;
      }
      .grow {
        transform-box: fill-box;
        transform-origin: center bottom;
        animation: growBar 0.8s cubic-bezier(.2,.8,.2,1) both;
      }
      .sweep {
        transform-box: fill-box;
        transform-origin: left center;
        animation: sweepIn 1s cubic-bezier(.2,.8,.2,1) both;
      }

      .count-step-0, .count-step-1, .count-step-2 {
        opacity: 0;
        animation: tickFlash 0.19s linear both;
      }
      .count-final {
        animation: tickFinal 0.32s cubic-bezier(.2,.8,.2,1) both;
      }

      .d1 { animation-delay: 0.08s; }
      .d2 { animation-delay: 0.16s; }
      .d3 { animation-delay: 0.24s; }
      .d4 { animation-delay: 0.32s; }
      .d5 { animation-delay: 0.40s; }
      .d6 { animation-delay: 0.50s; }
      .d7 { animation-delay: 0.60s; }

      /* Ambient continuous animations */
      @keyframes bobSlow {
        0%, 100% { transform: translateY(0px); }
        50% { transform: translateY(-6px); }
      }
      @keyframes floatLightA {
        0%, 100% { transform: translateY(0px) rotate(0deg); }
        50% { transform: translateY(-4px) rotate(2deg); }
      }
      @keyframes floatLightB {
        0%, 100% { transform: translateY(0px) rotate(0deg); }
        50% { transform: translateY(-5px) rotate(-2deg); }
      }
      @keyframes hmShimmer {
        0%, 100% { opacity: 0.68; }
        50% { opacity: 1; }
      }
      @keyframes barSweep {
        0% { transform: translateX(-160px); opacity: 0; }
        20% { opacity: 0.35; }
        80% { opacity: 0.35; }
        100% { transform: translateX(900px); opacity: 0; }
      }

      .lego-upside {
        animation: bobSlow 3.8s ease-in-out infinite;
      }
      .sticker-eyes {
        transform-box: fill-box;
        transform-origin: center;
        animation: floatLightA 3.4s ease-in-out infinite;
      }
      .sticker-head {
        transform-box: fill-box;
        transform-origin: center;
        animation: floatLightB 3.9s ease-in-out 0.3s infinite;
      }
      .sticker-bubble {
        transform-box: fill-box;
        transform-origin: center;
        animation: floatLightA 4.2s ease-in-out 0.6s infinite;
      }
      .hm-active {
        animation: hmShimmer 2.8s ease-in-out infinite;
      }
      .bar-shimmer {
        animation: barSweep 4.5s ease-in-out infinite;
      }
    ]]></style>
    <clipPath id="wrapClip">
      <rect width="800" height="760" rx="22"/>
    </clipPath>
    <clipPath id="langBarClip">
      <rect x="28" y="492" width="744" height="16" rx="4"/>
    </clipPath>
    <linearGradient id="bgShade" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#0B1528" stop-opacity="0.82"/>
      <stop offset="100%" stop-color="#060B16" stop-opacity="0.90"/>
    </linearGradient>
    <linearGradient id="shimmerGrad" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0%" stop-color="#FFFFFF" stop-opacity="0"/>
      <stop offset="50%" stop-color="#FFFFFF" stop-opacity="0.8"/>
      <stop offset="100%" stop-color="#FFFFFF" stop-opacity="0"/>
    </linearGradient>
    <filter id="sh" x="-20%" y="-20%" width="140%" height="140%">
      <feDropShadow dx="0" dy="5" stdDeviation="5" flood-color="#000000" flood-opacity="0.5"/>
    </filter>
  </defs>

  <g clip-path="url(#wrapClip)">
    <image href="${assets.denim}" x="0" y="0" width="800" height="760" preserveAspectRatio="xMidYMid slice"/>
    <rect width="800" height="760" fill="url(#bgShade)"/>

    <!-- Progress bars (sweep) -->
    <g class="sweep d1" opacity="0.9">
      <rect x="28" y="16" width="128" height="4" rx="2" fill="#FFFFFF" fill-opacity="0.28"/>
      <rect x="164" y="16" width="128" height="4" rx="2" fill="#FFD600"/>
      <rect x="300" y="16" width="128" height="4" rx="2" fill="#FFFFFF" fill-opacity="0.28"/>
      <rect x="436" y="16" width="128" height="4" rx="2" fill="#FFFFFF" fill-opacity="0.28"/>
      <rect x="572" y="16" width="128" height="4" rx="2" fill="#FFFFFF" fill-opacity="0.28"/>
    </g>

    <!-- KOTAK MERAH: CONTRIBUTIONS -->
    <g class="rise d1">
      <rect x="28" y="38" width="446" height="218" rx="20" fill="#DC2626"/>
      <text x="52" y="70" class="mono" font-size="13" fill="#FEE2E2">CONTRIBUTIONS</text>
      ${counterMarkup(stats.contributions, 50, 148, 86, "#111827", 0.20)}
      ${barsSvg}
      <!-- Stiker mata kuning pojok kiri bawah kotak merah (pop + float) -->
      <g class="pop d4">
        <g class="sticker-eyes" filter="url(#sh)">
          <image href="${assets.stickerEyes}" x="8" y="192" width="76" height="75" preserveAspectRatio="xMidYMid meet"/>
        </g>
      </g>
      <!-- LEGO Spider-Man terbalik menggantung rapi di kanan atas kotak merah -->
      <g class="lego-upside" filter="url(#sh)">
        <image href="${assets.legoUpside}" x="348" y="14" width="124" height="164" preserveAspectRatio="xMidYMid meet"/>
      </g>
    </g>

    <!-- KOTAK BIRU: LONGEST STREAK -->
    <g class="rise d2">
      <rect x="492" y="38" width="280" height="218" rx="20" fill="#1D4ED8"/>
      <text x="518" y="70" class="mono" font-size="13" fill="#DBEAFE">LONGEST STREAK</text>
      ${counterMarkup(stats.longestStreak, 516, 156, 90, "#FFFFFF", 0.28)}
      <text x="518" y="194" class="sub" font-size="22" fill="#FFD600">days in a row</text>
      <text x="518" y="232" class="mono" font-size="11" fill="#DBEAFE">CURRENT STREAK: ${escapeXml(stats.currentStreak)} DAYS</text>
    </g>

    <!-- KOTAK KUNING: PUBLIC REPOS -->
    <g class="rise d3">
      <rect x="28" y="274" width="234" height="166" rx="20" fill="#FFD600"/>
      <text x="52" y="306" class="mono" font-size="12" fill="#713F12">PUBLIC REPOS</text>
      ${counterMarkup(stats.publicRepos, 50, 386, 76, "#111827", 0.36)}
      <text x="52" y="420" class="mono" font-size="11" fill="#713F12">ACTIVE REPOSITORIES</text>
      <!-- Stiker kepala Spidey (pop + float) -->
      <g class="pop d5">
        <g class="sticker-head" filter="url(#sh)">
          <image href="${assets.stickerHead}" x="202" y="302" width="56" height="86" preserveAspectRatio="xMidYMid meet"/>
        </g>
      </g>
    </g>

    <!-- KOTAK ORANGE: BEST MONTH -->
    <g class="rise d4">
      <rect x="280" y="274" width="234" height="166" rx="20" fill="#F97316"/>
      <text x="304" y="306" class="mono" font-size="12" fill="#FFF7ED">BEST MONTH</text>
      <text x="302" y="382" class="metric-num" font-size="66" fill="#111827">${escapeXml(stats.bestMonth)}</text>
      <text x="304" y="420" class="mono" font-size="11" fill="#FFF7ED">${escapeXml(stats.bestMonthCount)} CONTRIBUTIONS</text>
    </g>

    <!-- KOTAK BIRU TUA: TOTAL STARS -->
    <g class="rise d5">
      <rect x="532" y="274" width="240" height="166" rx="20" fill="#312E81"/>
      <text x="556" y="306" class="mono" font-size="12" fill="#E0E7FF">TOTAL STARS</text>
      <text x="554" y="386" class="metric-num" font-size="76" fill="#FFFFFF">${escapeXml(stats.totalStars)}</text>
      <text x="556" y="420" class="mono" font-size="11" fill="#C7D2FE">BEST DAY: ${escapeXml(stats.bestDay)}</text>
      <!-- Stiker bubble friendly di kotak Total Stars (pop + float) -->
      <g class="pop d6">
        <g class="sticker-bubble" filter="url(#sh)">
          <image href="${assets.friendlyBubble}" x="688" y="328" width="70" height="70" preserveAspectRatio="xMidYMid meet"/>
        </g>
      </g>
    </g>

    <!-- TOP LANGUAGES (sweep) -->
    <text x="28" y="478" class="mono rise d5" font-size="12" fill="#CBD5E1">TOP LANGUAGES</text>
    <text x="772" y="478" text-anchor="end" class="metric-num rise d5" font-size="25" fill="#FFFFFF">${escapeXml(topLangName)}</text>
    <g class="sweep d6" clip-path="url(#langBarClip)">
      ${langBars}
      <rect class="bar-shimmer" x="28" y="492" width="140" height="16" fill="url(#shimmerGrad)"/>
    </g>
    <g class="rise d6">
      ${langLegend}
    </g>

    <!-- CODING PERSONALITY -->
    <g class="rise d7">
      <rect x="28" y="550" width="744" height="44" rx="22" stroke="#FFFFFF" stroke-opacity="0.75" stroke-width="2"/>
      <text x="52" y="577" class="mono" font-size="12" fill="#CBD5E1">CODING PERSONALITY</text>
      <text x="748" y="579" text-anchor="end" class="metric-num" font-size="22" fill="#FFD600">The Spidey Builder</text>
    </g>

    <!-- Mini heatmap 26 minggu -->
    ${dots}

    <!-- FOOTER: MARVEL, STARBOY, CHIBI SPIDER-MAN -->
    <rect x="0" y="684" width="800" height="76" fill="#050914" fill-opacity="0.78"/>
    <image href="${assets.marvelStarboy}" x="28" y="696" width="390" height="54" preserveAspectRatio="xMidYMid meet"/>
    <text x="444" y="728" class="mono" font-size="11" fill="#94A3B8">GITHUB.COM/${escapeXml(USERNAME.toUpperCase())} · ${escapeXml(stats.activeDays)} ACTIVE DAYS</text>
    <image href="${assets.chibiSpidey}" x="712" y="654" width="66" height="102" preserveAspectRatio="xMidYMid meet" filter="url(#sh)"/>

    <rect x="1" y="1" width="798" height="758" rx="21" stroke="#FFFFFF" stroke-opacity="0.18" stroke-width="2"/>
  </g>
</svg>`;
}

async function main() {
  const fontsCss = [
    loadLocalFontFace("Cal Sans", "CalSans-SemiBold.woff2", 600),
    loadLocalFontFace("JetBrains Mono", "JetBrainsMono-SemiBold.woff2", 600),
    loadLocalFontFace("Inter", "Inter-Medium.woff2", 500),
  ].join("\n");

  const assets = {
    denim: loadAsset("denim-bg.jpg", "image/jpeg"),
    logoSpidey: loadAsset("logo-spiderman.png"),
    legoSwing: loadAsset("lego-swing.png"),
    legoUpside: loadAsset("lego-upside.png"),
    lightningLeft: loadAsset("lightning-left.png"),
    lightningRight: loadAsset("lightning-right.png"),
    stickerEyes: loadAsset("sticker-eyes.png"),
    stickerHead: loadAsset("sticker-head.png"),
    marvelStarboy: loadAsset("marvel-starboy.png"),
    chibiSpidey: loadAsset("chibi-spidey.png"),
    friendlyBubble: loadAsset("friendly-bubble.png"),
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
