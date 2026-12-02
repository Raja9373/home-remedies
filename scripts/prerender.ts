import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const SITE_ORIGIN = 'https://www.homeremediesworld.com';

const MUDRA_KEY_ALIASES: Record<string, string> = {
  'abhaya-dhyana': 'dhyana',
  jal: 'varun',
};

interface RemedyCountry {
  country: string;
  flag: string;
  parampara: string;
  remedy: string;
  allergy: string;
}

interface RemedyItem {
  id: string;
  hindi: string;
  english: string;
  category: string;
  tier: string;
  for: string;
  countries?: RemedyCountry[];
  kabDoctor?: string[];
  kyaNahi?: string[];
  relatedGreen?: string[];
}

interface AcupressureItem {
  id: string;
  hindi: string;
  english: string;
  meridian?: string;
  category?: string;
  pointKey?: string;
  bodyPart?: string;
  pointName?: string;
  tier?: string;
  for?: string;
  pointLocation?: string;
  pointLocationExtra?: string;
  howTo?: string[];
  duration?: string;
  dontDo?: string;
  secondaryPointId?: string;
  secondaryPointName?: string;
  relatedProblemIds?: string[];
}

interface MudraItem {
  id: string;
  hindi: string;
  english: string;
  type?: string;
  category?: string;
  mudraKey?: string;
  mudraName?: string;
  tier?: string;
  infoOnly?: boolean;
  for?: string;
  howToHold?: string;
  howToHoldExtra?: string;
  steps?: string[];
  whenToDo?: string;
  dontDo?: string;
  secondaryMudraId?: string;
  secondaryMudraName?: string;
  relatedProblemIds?: string[];
}

function escapeHtml(str: unknown): string {
  return String(str == null ? '' : str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function safeJsonLd(obj: unknown): string {
  return JSON.stringify(obj).replace(/</g, '\\u003c');
}

function extractSharedAssets(
  html: string,
  cssHref: string,
  jsSrc: string,
  distDir: string,
): string {
  let out = html;

  const styleMatch = out.match(/<style>([\s\S]*?)<\/style>/);
  if (styleMatch) {
    const cssPath = path.resolve(distDir, cssHref.replace(/^\//, ''));
    fs.mkdirSync(path.dirname(cssPath), {recursive: true});
    fs.writeFileSync(cssPath, styleMatch[1].trim() + '\n', 'utf8');
    out = out.replace(
      styleMatch[0],
      `<link rel="stylesheet" href="${cssHref}" />`,
    );
  }

  // Extract ONLY the final inline page script right before <script src="site-core.js">
  const siteCoreIdx = out.indexOf('<script src="site-core.js">');
  if (siteCoreIdx !== -1) {
    const beforeSiteCore = out.slice(0, siteCoreIdx);
    const scriptStart = beforeSiteCore.lastIndexOf('<script>');
    const scriptEnd = beforeSiteCore.lastIndexOf('</script>');
    if (scriptStart !== -1 && scriptEnd > scriptStart) {
      const jsBody = beforeSiteCore.slice(scriptStart + '<script>'.length, scriptEnd).trim();
      const jsPath = path.resolve(distDir, jsSrc.replace(/^\//, ''));
      fs.mkdirSync(path.dirname(jsPath), {recursive: true});
      fs.writeFileSync(jsPath, jsBody + '\n', 'utf8');
      out =
        out.slice(0, scriptStart) +
        `<script src="${jsSrc}" defer></script>\n  ` +
        out.slice(siteCoreIdx);
    }
  }

  // Ensure root-relative data script paths work cleanly from any rewrite path
  out = out.replace(
    /<script\s+src="(?!https?:\/\/|\/)([^"]+\.js)"><\/script>/g,
    '<script src="/$1" defer></script>',
  );

  return out;
}

function patchHeadMeta(
  templateHtml: string,
  opts: {
    title: string;
    description: string;
    canonicalUrl: string;
    robots: string;
    jsonLdId: string;
    jsonLd: unknown;
    mainHtml: string;
  },
): string {
  let html = templateHtml;

  html = html.replace(/<title>[\s\S]*?<\/title>/, `<title>${escapeHtml(opts.title)}</title>`);
  html = html.replace(
    /<meta id="robotsMeta"[^>]*>/,
    `<meta id="robotsMeta" name="robots" content="${escapeHtml(opts.robots)}" />`,
  );
  html = html.replace(
    /<meta id="metaDescription"[^>]*>/,
    `<meta id="metaDescription" name="description" content="${escapeHtml(opts.description)}" />`,
  );
  html = html.replace(
    /<meta id="ogTitle"[^>]*>/,
    `<meta id="ogTitle" property="og:title" content="${escapeHtml(opts.title)}" />`,
  );
  html = html.replace(
    /<meta id="ogDescription"[^>]*>/,
    `<meta id="ogDescription" property="og:description" content="${escapeHtml(opts.description)}" />`,
  );
  html = html.replace(
    /<meta id="ogUrl"[^>]*>/,
    `<meta id="ogUrl" property="og:url" content="${escapeHtml(opts.canonicalUrl)}" />`,
  );
  html = html.replace(
    /<meta id="twitterTitle"[^>]*>/,
    `<meta id="twitterTitle" name="twitter:title" content="${escapeHtml(opts.title)}" />`,
  );
  html = html.replace(
    /<meta id="twitterDescription"[^>]*>/,
    `<meta id="twitterDescription" name="twitter:description" content="${escapeHtml(opts.description)}" />`,
  );

  // Replace the dynamic canonical bootstrap script with static canonical + JSON-LD
  const staticCanonicalAndSchema =
    `<link id="canonicalTag" rel="canonical" href="${escapeHtml(opts.canonicalUrl)}" />\n` +
    `  <script id="${opts.jsonLdId}" type="application/ld+json">${safeJsonLd(opts.jsonLd)}</script>`;

  html = html.replace(
    /<script>\s*\(function\s*\(\)\s*\{\s*var id = \(new URLSearchParams[\s\S]*?\}\)\(\);\s*<\/script>/,
    staticCanonicalAndSchema,
  );

  html = html.replace(
    '<main id="pageRoot"></main>',
    `<main id="pageRoot">${opts.mainHtml}</main>`,
  );

  return html;
}

function buildConditionMainHtml(item: RemedyItem, allRemedies: RemedyItem[]): string {
  const isRed = item.tier === 'RED';
  const isYellow = item.tier === 'YELLOW';
  const titleText = `${item.hindi} — ${item.english}`;

  if (isRed) {
    const relatedGreenItems = (item.relatedGreen || [])
      .map((gid) => allRemedies.find((r) => r.id === gid && r.tier === 'GREEN'))
      .filter((x): x is RemedyItem => Boolean(x));

    const kabHtml = (item.kabDoctor || []).map((line) => `<li>${escapeHtml(line)}</li>`).join('');
    const kyaNahiHtml = (item.kyaNahi || []).map((line) => `<li>${escapeHtml(line)}</li>`).join('');
    const relatedHtml = relatedGreenItems
      .map(
        (rel) =>
          `<a class="related-card" href="/condition.html?id=${encodeURIComponent(rel.id)}">` +
          `<span class="related-card-title">${escapeHtml(rel.hindi)} (${escapeHtml(rel.english)})</span>` +
          `<span class="related-card-sub">GREEN Page · Mild Symptom Parampara</span>` +
          `</a>`,
      )
      .join('');

    return (
      `<section class="page-header-wrap"><div class="container">` +
      `<nav class="breadcrumb" aria-label="Breadcrumb"><a href="/index.html">Home</a> <span aria-hidden="true">&gt;</span> <a href="/index.html#categoriesHeading">${escapeHtml(item.category)}</a> <span aria-hidden="true">&gt;</span> <span>${escapeHtml(item.hindi)}</span></nav>` +
      `<div class="red-header-banner"><div class="red-header-tag">⚠️ Gambhir - Turant Doctor Ke Paas Jayein</div>` +
      `<h1 class="condition-title" style="margin-bottom: 8px;">${escapeHtml(titleText)}</h1>` +
      `<p style="color: var(--text-dark); font-weight: 600;">Ye Gambhir Hai — Is sthiti me koi gharelu nuskha nahi dikhaya jata hai. Turant doctor ki dekhrekh zaroori hai.</p></div>` +
      `</div></section>` +
      `<section class="main-section"><div class="container">` +
      `<div class="red-info-card"><h2>Kab Turant Doctor Ke Paas Jayein?</h2><ol class="red-list">${kabHtml}</ol></div>` +
      `<div class="red-info-card"><h2>Kya Nahi Karna Hai</h2><ul class="red-list">${kyaNahiHtml}</ul>` +
      `<div style="margin-top: 18px;"><button type="button" id="findDoctorBtn" class="doctor-find-btn">Paas Ke Doctor Kaise Dhoondhein</button></div></div>` +
      `<div class="red-info-card"><h2>Medical Safety Overview — ${escapeHtml(item.english)} (${escapeHtml(item.hindi)})</h2>` +
      `<p style="color: var(--text-grey); margin-bottom: 10px;"><strong>${escapeHtml(item.english)}</strong> (${escapeHtml(item.hindi)}) falls under our <strong>Medical Emergency / Red Alert</strong> category (${escapeHtml(item.category)}). Unlike mild everyday discomforts, serious clinical conditions require prompt diagnosis, laboratory evaluation, and supervised treatment from a licensed physician or hospital emergency department.</p>` +
      `<p style="color: var(--text-grey);">HomeRemediesWorld.com intentionally does not publish household remedies, herbal preparations, acupressure routines, or yoga mudras as substitutes for medical care in ${escapeHtml(item.english)}. Use the warning checklist above to recognize urgent symptoms early and seek qualified clinical care without delay.</p></div>` +
      `</div></section>` +
      `<section class="related-section"><div class="container">` +
      `<h2 class="section-heading">Halke Lakshan Ke Liye Related GREEN Pages</h2>` +
      `<div class="related-grid">${relatedHtml}</div>` +
      `<a href="/index.html" class="back-home-btn">← Back to Home</a>` +
      `</div></section>`
    );
  }

  const countries = item.countries || [];
  const forLine = `For: ${item.for}`;
  const cardsHtml = countries
    .map(
      (c) =>
        `<article class="remedy-card" data-country="${escapeHtml(c.country)}">` +
        `<div class="remedy-card-top"><div class="remedy-country"><span aria-hidden="true">${c.flag}</span><span class="country-highlight">${escapeHtml(c.country)}</span><span class="country-parampara">• ${escapeHtml(c.parampara)}</span></div>` +
        `<span class="card-for-pill">${escapeHtml(forLine)}</span></div>` +
        `<div class="remedy-ingredients">${escapeHtml(c.remedy)}</div>` +
        `<p class="remedy-allergy">⚠️ Dhyaan Dein: ${escapeHtml(c.allergy)}</p>` +
        `<div class="remedy-actions"><a href="/acupressure.html?id=${encodeURIComponent(item.id)}" class="triangle-btn card-acu-btn" style="text-decoration:none;text-align:center;">Acupressure Dekho</a><a href="/mudra.html?id=${encodeURIComponent(item.id)}" class="triangle-btn card-mudra-btn" style="text-decoration:none;text-align:center;">Mudra Dekho</a></div>` +
        `</article>`,
    )
    .join('');

  const yellowTierBox = isYellow
    ? `<div class="yellow-box"><div class="yellow-box-title">⚠️ Zaroori Supportive Jaankari (Doctor Ki Salah Zaroori)</div><p class="yellow-box-text">Ye supportive jaankari hai, dawa ka badal nahi hai. Doctor ko dikhayein. Koi bhi nuskha apnane se pehle apni dawaon aur report ke hisab se doctor se salah zaroor lein.</p></div>`
    : '';

  const related = allRemedies
    .filter((r) => r.id !== item.id && r.category === item.category && r.tier !== 'RED')
    .slice(0, 6);
  const relatedHtml = related
    .map(
      (rel) =>
        `<a class="related-card" href="/condition.html?id=${encodeURIComponent(rel.id)}">` +
        `<span class="related-card-title">${escapeHtml(rel.hindi)} — ${escapeHtml(rel.english)}</span>` +
        `<span class="related-card-sub">${escapeHtml(rel.for)}</span></a>`,
    )
    .join('');

  const topCountries = countries.slice(0, 6).map((c) => escapeHtml(c.country)).join(', ');
  const topSystems = Array.from(new Set(countries.map((c) => c.parampara))).slice(0, 5).map(escapeHtml).join(', ');
  const topPairs = countries
    .slice(0, 3)
    .map((c) => `${escapeHtml(c.remedy)} (${escapeHtml(c.country)})`)
    .join('; ');
  const faqPairs = countries
    .slice(0, 4)
    .map((c) => `${escapeHtml(c.country)}: ${escapeHtml(c.remedy)}`)
    .join(' | ');

  return (
    `<section class="page-header-wrap"><div class="container">` +
    `<nav class="breadcrumb" aria-label="Breadcrumb"><a href="/index.html">Home</a> <span aria-hidden="true">&gt;</span> <a href="/index.html#categoriesHeading">${escapeHtml(item.category)}</a> <span aria-hidden="true">&gt;</span> <span>${escapeHtml(item.hindi)}</span></nav>` +
    `<h1 class="condition-title">${escapeHtml(titleText)}</h1>` +
    `<span class="for-pill">${escapeHtml(forLine)}</span>` +
    `<div class="top-triangle-row">` +
    `<a href="/acupressure.html?id=${encodeURIComponent(item.id)}" class="top-triangle-btn" style="text-decoration:none;">👆 Iska Acupressure Point Dekho</a>` +
    `<a href="/mudra.html?id=${encodeURIComponent(item.id)}" class="top-triangle-btn" style="text-decoration:none;">🤌 Iski Hast Mudra Dekho</a>` +
    `</div>${yellowTierBox}</div></section>` +
    `<section class="main-section"><div class="container">` +
    `<div class="yellow-box" style="margin-top: 0; margin-bottom: 24px; background: #FFFFFF; border: 1px solid rgba(26,122,76,0.16); border-left: 6px solid #1A7A4C;">` +
    `<div class="yellow-box-title" style="color: #0F5132;">🌍 ${escapeHtml(item.english)} (${escapeHtml(item.hindi)}) — Global Traditional Overview</div>` +
    `<p class="yellow-box-text" style="margin-bottom: 8px;">Discover how households across <strong>${topCountries}</strong> and other world regions traditionally support comfort for <strong>${escapeHtml(item.english)}</strong> (${escapeHtml(item.hindi)}) under the <em>${escapeHtml(item.category)}</em> wellness category. Across systems like ${topSystems}, families have long relied on gentle kitchen preparations such as ${topPairs}.</p>` +
    `<p class="yellow-box-text">Compare country-by-country traditions below, review allergy precautions carefully, and explore companion <a href="/acupressure.html?id=${encodeURIComponent(item.id)}" style="color:#1A7A4C;font-weight:700;">Acupressure Point guidance</a>, <a href="/mudra.html?id=${encodeURIComponent(item.id)}" style="color:#1A7A4C;font-weight:700;">Hast Mudra techniques</a>, or our <a href="/ingredients.html" style="color:#1A7A4C;font-weight:700;">20 Kitchen Ingredients Guide</a>.</p></div>` +
    `<div class="country-count-bar"><h2 class="section-heading">${escapeHtml(item.hindi)} Me Duniya Kya Leti Hai?</h2><span class="count-indicator">${countries.length} / 249 Desh</span></div>` +
    `<div class="remedy-grid">${cardsHtml}</div>` +
    `<div class="more-btn-wrap"><button type="button" id="moreCountriesBtn" class="more-btn">More Dekhein - Agle 10 Desh</button></div>` +
    `<div class="yellow-box" style="margin-top: 36px;"><div class="yellow-box-title">⚠️ Zaroori Savdhani</div><p class="yellow-box-text">Ye site parampara ki jaankari deti hai, dawa nahi bechti, ilaaj ka dawa nahi karti. Koi bhi nuskha apnane se pehle, agar aapko allergy hai, aap pregnant hai, ya bimari 2-3 din se zyada hai, to doctor se salah lein.</p></div>` +
    `<div class="yellow-box" style="margin-top: 28px; background: #FFFFFF; border: 1px solid rgba(26,122,76,0.16); border-left: 6px solid #1A7A4C;">` +
    `<div class="yellow-box-title" style="color: #0F5132;">❓ ${escapeHtml(item.hindi)} (${escapeHtml(item.english)}) — Aam Sawal-Jawab (FAQ)</div>` +
    `<p class="yellow-box-text" style="margin-bottom: 10px;"><strong>Q1. India, Nepal, UK aur Japan me ${escapeHtml(item.hindi)} ke liye kya use hota aaya hai?</strong><br>Parampara me ${faqPairs} jaise gharelu upay apnaye jate hain.</p>` +
    `<p class="yellow-box-text" style="margin-bottom: 10px;"><strong>Q2. ${escapeHtml(item.hindi)} ke liye kaunsa Acupressure Point aur Hast Mudra dekhein?</strong><br>Aap <a href="/acupressure.html?id=${encodeURIComponent(item.id)}" style="color:#1A7A4C;font-weight:700;">Acupressure Point</a> aur <a href="/mudra.html?id=${encodeURIComponent(item.id)}" style="color:#1A7A4C;font-weight:700;">Hast Mudra</a> pages par location, vidhi aur savdhani dekh sakte hain.</p>` +
    `<p class="yellow-box-text"><strong>Q3. Kab doctor ko dikhana zaroori hai?</strong><br>Agar takleef 2-3 din se zyada rahe, tej bukhar/dard ho, allergy ho, ya pregnancy ho to bina deri doctor se salah lein.</p></div>` +
    `</div></section>` +
    `<section class="related-section"><div class="container"><h2 class="section-heading">Related Conditions</h2><div class="related-grid">${relatedHtml}</div><a href="/index.html" class="back-home-btn">← Back to Home</a></div></section>`
  );
}

function buildAcupressureMainHtml(
  entry: AcupressureItem,
  isCatalog: boolean,
  allRemedies: RemedyItem[],
  buildSvg?: (key: string, label: string) => string,
): string {
  if (entry.tier === 'RED') {
    return (
      `<section class="page-header-wrap"><div class="container">` +
      `<nav class="breadcrumb" aria-label="Breadcrumb"><a href="/index.html">Home</a> <span aria-hidden="true">&gt;</span> <a href="/all-points.html">Acupressure Points</a> <span aria-hidden="true">&gt;</span> <span>${escapeHtml(entry.hindi)}</span></nav>` +
      `<h1 class="condition-title">${escapeHtml(entry.hindi)} — Doctor Jaankari</h1>` +
      `<div class="red-header-banner"><div class="red-header-tag">⚠️ Gambhir - Turant Doctor Ke Paas Jayein</div>` +
      `<p class="info-box-text" style="font-weight: 600;">Ye gambhir sthiti hai. Isme koi bhi acupressure point nahi dabaya jata hai. Bina deri kiye turant doctor ya nazdeeki hospital se sampark karein.</p></div>` +
      `<div class="top-triangle-row"><a href="/condition.html?id=${encodeURIComponent(entry.id)}" class="top-triangle-btn">🏠 Gharelu Nuskhe Dekho</a><a href="/all-points.html" class="top-triangle-btn">📍 Saare 60 Points</a></div>` +
      `</div></section>`
    );
  }

  const titleText = isCatalog
    ? `${entry.hindi} (${entry.meridian || 'Traditional'})`
    : `${entry.hindi} Ka Acupressure Point`;
  const stepsHtml = (entry.howTo || []).map((step) => `<li>${escapeHtml(step)}</li>`).join('');
  const svgHtml =
    typeof buildSvg === 'function'
      ? buildSvg(entry.pointKey || entry.bodyPart || entry.id, entry.pointName || entry.hindi)
      : '';

  const mappedLinks = isCatalog
    ? (entry.relatedProblemIds || [])
        .map((pid) => allRemedies.find((r) => r.id === pid))
        .filter((x): x is RemedyItem => Boolean(x))
        .map(
          (r) =>
            `<a href="/condition.html?id=${encodeURIComponent(r.id)}" class="related-action-btn">🏠 ${escapeHtml(r.hindi)}</a>`,
        )
        .join('')
    : `<a href="/condition.html?id=${encodeURIComponent(entry.id)}" class="related-action-btn">🏠 ${escapeHtml(entry.hindi)} Ka Nuskha</a>` +
      `<a href="/mudra.html?id=${encodeURIComponent(entry.id)}" class="related-action-btn">🤌 ${escapeHtml(entry.hindi)} Ki Hast Mudra</a>`;

  return (
    `<section class="page-header-wrap"><div class="container">` +
    `<nav class="breadcrumb" aria-label="Breadcrumb"><a href="/index.html">Home</a> <span aria-hidden="true">&gt;</span> <a href="/all-points.html">Acupressure Points</a> <span aria-hidden="true">&gt;</span> <span>${escapeHtml(entry.hindi)}</span></nav>` +
    `<h1 class="condition-title">${escapeHtml(titleText)}</h1>` +
    `<div><span class="for-pill">For: ${escapeHtml(entry.for || entry.english)}</span>${entry.meridian ? `<span class="meridian-pill">Meridian: ${escapeHtml(entry.meridian)}</span>` : ''}</div>` +
    `<div class="top-triangle-row"><a href="/all-points.html" class="top-triangle-btn">📍 Saare 60 Points Dekhein</a>${!isCatalog ? `<a href="/condition.html?id=${encodeURIComponent(entry.id)}" class="top-triangle-btn">🏠 Iske Gharelu Nuskhe Dekho</a>` : ''}</div>` +
    `</div></section>` +
    `<section class="main-section"><div class="container">` +
    `<div class="pic-card"><span class="pic-label">Photo dekh ke samjhein - Ye point yaha hai</span><div class="diagram-stage">${svgHtml}</div><p class="pic-caption">${escapeHtml(entry.pointName || entry.hindi)} — ${escapeHtml(entry.pointLocation || '')}</p></div>` +
    `<div class="boxes-grid">` +
    `<div class="info-box"><span class="info-box-num">Box 1</span><h2 class="info-box-title">Ye Point Kaha Hai?</h2><p class="info-box-text">${escapeHtml(entry.pointLocation || '')}</p><p class="info-box-text" style="color: var(--text-grey);">${escapeHtml(entry.pointLocationExtra || '')}</p></div>` +
    `<div class="info-box"><span class="info-box-num">Box 2</span><h2 class="info-box-title">Kaise Dabayein?</h2><ol class="steps-list">${stepsHtml}</ol></div>` +
    `<div class="info-box"><span class="info-box-num">Box 3</span><h2 class="info-box-title">Kitni Der?</h2><p class="info-box-text">${escapeHtml(entry.duration || '')}</p></div>` +
    `<div class="info-box"><span class="info-box-num">Box 4</span><h2 class="info-box-title">Kab Nahi Karein?</h2><p class="info-box-text">${escapeHtml(entry.dontDo || '')}</p></div>` +
    `</div>` +
    `<div class="yellow-box"><div class="yellow-box-title">⚠️ Zaroori Savdhani</div><p class="yellow-box-text">Ye parampara ki jaankari hai, ilaaj ka dawa nahi karti. Agar takleef 2-3 din se zyada hai to doctor ko dikhayein.</p></div>` +
    `</div></section>` +
    `<section class="bottom-related"><div class="container"><h2 style="font-size: 1.25rem; font-weight: 800;">Related Wellness Guides</h2><div class="related-links-row">${mappedLinks}<a href="/all-points.html" class="top-triangle-btn">📍 Saare 60 Points</a></div><a href="/index.html" class="back-home-link">← Back to Home</a></div></section>`
  );
}

function buildMudraMainHtml(
  entry: MudraItem,
  isCatalog: boolean,
  allRemedies: RemedyItem[],
  buildSvg?: (key: string, label: string) => string,
): string {
  if (entry.tier === 'RED') {
    return (
      `<section class="page-header-wrap"><div class="container">` +
      `<nav class="breadcrumb" aria-label="Breadcrumb"><a href="/index.html">Home</a> <span aria-hidden="true">&gt;</span> <a href="/all-mudras.html">Yoga Mudras</a> <span aria-hidden="true">&gt;</span> <span>${escapeHtml(entry.hindi)}</span></nav>` +
      `<h1 class="condition-title">${escapeHtml(entry.hindi)} — Doctor Jaankari</h1>` +
      `<div class="red-header-banner"><div class="red-header-tag">⚠️ Gambhir - Turant Doctor Ke Paas Jayein</div>` +
      `<p class="info-box-text" style="font-weight: 600;">Ye gambhir sthiti hai. Isme koi bhi mudra abhyas nahi bataya jata hai. Turant doctor ya nazdeeki hospital se sampark karein.</p></div>` +
      `<div class="top-triangle-row"><a href="/condition.html?id=${encodeURIComponent(entry.id)}" class="top-triangle-btn">🏠 Gharelu Nuskhe Dekho</a><a href="/all-mudras.html" class="top-triangle-btn">🧘 Saari 42 Mudrayein</a></div>` +
      `</div></section>`
    );
  }

  const titleText = isCatalog
    ? `${entry.hindi} (${entry.english})`
    : `${entry.hindi} Ki Hast Mudra`;
  const stepsHtml = (entry.steps || []).map((step) => `<li>${escapeHtml(step)}</li>`).join('');
  const svgHtml =
    typeof buildSvg === 'function'
      ? buildSvg(entry.mudraKey || entry.id, entry.mudraName || entry.hindi)
      : '';

  const mappedLinks = isCatalog
    ? (entry.relatedProblemIds || [])
        .map((pid) => allRemedies.find((r) => r.id === pid))
        .filter((x): x is RemedyItem => Boolean(x))
        .map(
          (r) =>
            `<a href="/condition.html?id=${encodeURIComponent(r.id)}" class="related-action-btn">🏠 ${escapeHtml(r.hindi)}</a>`,
        )
        .join('')
    : `<a href="/condition.html?id=${encodeURIComponent(entry.id)}" class="related-action-btn">🏠 ${escapeHtml(entry.hindi)} Ka Nuskha</a>` +
      `<a href="/acupressure.html?id=${encodeURIComponent(entry.id)}" class="related-action-btn">👆 ${escapeHtml(entry.hindi)} Ka Acupressure</a>`;

  return (
    `<section class="page-header-wrap"><div class="container">` +
    `<nav class="breadcrumb" aria-label="Breadcrumb"><a href="/index.html">Home</a> <span aria-hidden="true">&gt;</span> <a href="/all-mudras.html">Yoga Mudras</a> <span aria-hidden="true">&gt;</span> <span>${escapeHtml(entry.hindi)}</span></nav>` +
    `<h1 class="condition-title">${escapeHtml(titleText)}</h1>` +
    `<span class="for-pill">For: ${escapeHtml(entry.for || entry.english)}</span>` +
    `<div class="top-triangle-row"><a href="/all-mudras.html" class="top-triangle-btn">🧘 Saari 42 Mudrayein Dekhein</a>${!isCatalog ? `<a href="/condition.html?id=${encodeURIComponent(entry.id)}" class="top-triangle-btn">🏠 Iske Gharelu Nuskhe Dekho</a>` : ''}</div>` +
    `</div></section>` +
    `<section class="main-section"><div class="container">` +
    `<div class="pic-card"><span class="pic-label">Haath ki mudra chitra</span><div class="diagram-stage">${svgHtml}</div><p class="pic-caption">${escapeHtml(entry.mudraName || entry.hindi)} — ${escapeHtml(entry.howToHold || '')}</p></div>` +
    `<div class="boxes-grid">` +
    `<div class="info-box"><span class="info-box-num">Box 1</span><h2 class="info-box-title">Kaise Banayein?</h2><p class="info-box-text">${escapeHtml(entry.howToHold || '')}</p><p class="info-box-text" style="color: var(--text-grey);">${escapeHtml(entry.howToHoldExtra || '')}</p></div>` +
    `<div class="info-box"><span class="info-box-num">Box 2</span><h2 class="info-box-title">Abhyas Vidhi</h2><ol class="steps-list">${stepsHtml}</ol></div>` +
    `<div class="info-box"><span class="info-box-num">Box 3</span><h2 class="info-box-title">Kab Aur Kitni Der?</h2><p class="info-box-text">${escapeHtml(entry.whenToDo || '')}</p></div>` +
    `<div class="info-box"><span class="info-box-num">Box 4</span><h2 class="info-box-title">Kab Nahi Karein?</h2><p class="info-box-text">${escapeHtml(entry.dontDo || '')}</p></div>` +
    `</div>` +
    `<div class="yellow-box"><div class="yellow-box-title">⚠️ Zaroori Savdhani</div><p class="yellow-box-text">Ye parampara ki jaankari hai, ilaaj ka dawa nahi karti. Agar takleef 2-3 din se zyada hai to doctor ko dikhayein.</p></div>` +
    `</div></section>` +
    `<section class="bottom-related"><div class="container"><h2 style="font-size: 1.25rem; font-weight: 800;">Related Wellness Guides</h2><div class="related-links-row">${mappedLinks}<a href="/all-mudras.html" class="top-triangle-btn">🧘 Saari 42 Mudrayein</a></div><a href="/index.html" class="back-home-link">← Back to Home</a></div></section>`
  );
}

export function prerenderStaticPages(rootDir: string, distDir: string): void {
  const ctx: {window: Record<string, unknown>; console: {log: () => void}} = {
    window: {},
    console: {log: () => {}},
  };
  vm.createContext(ctx);

  const dataFiles = [
    'remedies-part1.js',
    'remedies-part2.js',
    'remedies.js',
    'acupressure-part1.js',
    'acupressure-part2.js',
    'acupressure.js',
    'mudra-part1.js',
    'mudra-part2.js',
    'mudra.js',
  ];
  for (const f of dataFiles) {
    const full = path.resolve(rootDir, f);
    if (fs.existsSync(full)) {
      vm.runInContext(fs.readFileSync(full, 'utf8'), ctx);
    }
  }

  const remedies = (ctx.window.REMEDIES as RemedyItem[]) || [];
  const acuCatalog = (ctx.window.ACUPRESSURE_CATALOG as AcupressureItem[]) || [];
  const acuAll = (ctx.window.ACUPRESSURE as AcupressureItem[]) || [];
  const mudraCatalog = (ctx.window.MUDRA_CATALOG as MudraItem[]) || [];
  const mudraAll = (ctx.window.MUDRA as MudraItem[]) || [];
  const buildAcuSvg = ctx.window.buildAcupressureSvg as
    | ((key: string, label: string) => string)
    | undefined;
  const buildMudraSvg = ctx.window.buildMudraSvg as
    | ((key: string, label: string) => string)
    | undefined;

  const condRaw = fs.readFileSync(path.resolve(rootDir, 'condition.html'), 'utf8');
  const acuRaw = fs.readFileSync(path.resolve(rootDir, 'acupressure.html'), 'utf8');
  const mudraRaw = fs.readFileSync(path.resolve(rootDir, 'mudra.html'), 'utf8');

  const condTemplate = extractSharedAssets(
    condRaw,
    '/assets/condition-page.css',
    '/assets/condition-page.js',
    distDir,
  );
  const acuTemplate = extractSharedAssets(
    acuRaw,
    '/assets/acupressure-page.css',
    '/assets/acupressure-page.js',
    distDir,
  );
  const mudraTemplate = extractSharedAssets(
    mudraRaw,
    '/assets/mudra-page.css',
    '/assets/mudra-page.js',
    distDir,
  );

  // Store fallback templates under dist/templates/ so Vercel rewrites can match /condition.html?id=...
  const templatesDir = path.resolve(distDir, 'templates');
  fs.mkdirSync(templatesDir, {recursive: true});
  fs.writeFileSync(path.resolve(templatesDir, 'condition.html'), condTemplate, 'utf8');
  fs.writeFileSync(path.resolve(templatesDir, 'acupressure.html'), acuTemplate, 'utf8');
  fs.writeFileSync(path.resolve(templatesDir, 'mudra.html'), mudraTemplate, 'utf8');

  // Remove root dist/{condition,acupressure,mudra}.html so Vercel evaluates vercel.json rewrites first
  for (const name of ['condition.html', 'acupressure.html', 'mudra.html']) {
    const p = path.resolve(distDir, name);
    if (fs.existsSync(p)) {
      fs.unlinkSync(p);
    }
  }

  // 1. Pre-render all 720 condition pages
  const condOutDir = path.resolve(distDir, 'prerender/condition');
  fs.mkdirSync(condOutDir, {recursive: true});
  for (const item of remedies) {
    const canonicalUrl = `${SITE_ORIGIN}/condition.html?id=${encodeURIComponent(item.id)}`;
    const isRed = item.tier === 'RED';
    const title = isRed
      ? `${item.english} (${item.hindi}) — Medical Warning & Care Info | HomeRemediesWorld.com`
      : `${item.hindi} (${item.english}) Ke Gharelu Nuskhe — 10+ Desh | HomeRemediesWorld.com`;
    const c0 = item.countries && item.countries[0] ? item.countries[0].remedy : 'paramparik dekhbhal';
    const description = isRed
      ? `Medical awareness for ${item.english} (${item.hindi}): warning signs, what not to do, and when to seek emergency doctor care.`
      : `${item.hindi} (${item.english}) ke liye duniya ke 10+ deshon ki parampara jaise ${c0}, acupressure aur hast mudra dekhein.`;
    const cTop = (item.countries || [])
      .slice(0, 4)
      .map((c) => `${c.country}: ${c.remedy}`)
      .join(' | ');

    const jsonLd = {
      '@context': 'https://schema.org',
      '@graph': [
        {
          '@type': 'WebPage',
          name: title,
          description,
          url: canonicalUrl,
          about: {'@type': 'Thing', name: item.category},
        },
        {
          '@type': 'BreadcrumbList',
          itemListElement: [
            {'@type': 'ListItem', position: 1, name: 'Home', item: `${SITE_ORIGIN}/`},
            {'@type': 'ListItem', position: 2, name: item.category, item: `${SITE_ORIGIN}/#azSection`},
            {'@type': 'ListItem', position: 3, name: `${item.hindi} (${item.english})`, item: canonicalUrl},
          ],
        },
        {
          '@type': 'FAQPage',
          mainEntity: [
            {
              '@type': 'Question',
              name: `${item.hindi} (${item.english}) ke liye duniya bhar me kaunse gharelu nuskhe use hote hain?`,
              acceptedAnswer: {'@type': 'Answer', text: cTop || c0},
            },
            {
              '@type': 'Question',
              name: `${item.hindi} ke liye kaunsa Acupressure Point aur Hast Mudra hai?`,
              acceptedAnswer: {
                '@type': 'Answer',
                text: `Acupressure: ${SITE_ORIGIN}/acupressure.html?id=${item.id} | Hast Mudra: ${SITE_ORIGIN}/mudra.html?id=${item.id}`,
              },
            },
          ],
        },
      ],
    };

    const html = patchHeadMeta(condTemplate, {
      title,
      description,
      canonicalUrl,
      robots: 'index, follow, max-image-preview:large, max-snippet:-1',
      jsonLdId: 'conditionJsonLd',
      jsonLd,
      mainHtml: buildConditionMainHtml(item, remedies),
    });
    fs.writeFileSync(path.resolve(condOutDir, `${item.id}.html`), html, 'utf8');
  }

  // 2. Pre-render 60 canonical acupressure catalog pages + 720 condition-mapped acupressure pages
  const acuOutDir = path.resolve(distDir, 'prerender/acupressure');
  fs.mkdirSync(acuOutDir, {recursive: true});
  const acuCatById = new Map(acuCatalog.map((c) => [c.id, c]));

  const writeAcuPage = (entry: AcupressureItem, isCatalog: boolean) => {
    const isRed = entry.tier === 'RED';
    const normKey = String(entry.pointKey || '').replace(/_/g, '-');
    const matchedCat = !isCatalog && normKey ? acuCatById.get(normKey) : undefined;
    const canonicalId = isCatalog ? entry.id : matchedCat ? matchedCat.id : entry.id;
    const canonicalUrl = `${SITE_ORIGIN}/acupressure.html?id=${encodeURIComponent(canonicalId)}`;

    const title = isRed
      ? `${entry.hindi} (${entry.english}) — Doctor Info | HomeRemediesWorld.com`
      : isCatalog
        ? `${entry.hindi} (${entry.english}) — Acupressure Guide | HomeRemediesWorld.com`
        : `${entry.hindi} Ka Acupressure Point (${entry.pointName || ''}) | HomeRemediesWorld.com`;
    const description = isRed
      ? `Gambhir sthiti: ${entry.hindi} (${entry.english}) me koi acupressure point nahi dabaya jata hai. Turant doctor ke paas jayein.`
      : isCatalog
        ? `${entry.hindi} (${entry.english}) — For: ${entry.for || ''}. Location: ${entry.pointLocation || ''}`
        : `${entry.hindi} (${entry.english}) ke liye paramparik acupressure point ${entry.pointName || ''} — ${entry.pointLocation || ''}.`;

    const steps = (entry.howTo || []).map((s, idx) => ({
      '@type': 'HowToStep',
      position: idx + 1,
      text: s,
    }));
    const jsonLd = {
      '@context': 'https://schema.org',
      '@graph': [
        {
          '@type': steps.length ? 'HowTo' : 'WebPage',
          name: title,
          description,
          url: canonicalUrl,
          step: steps.length ? steps : undefined,
        },
        {
          '@type': 'BreadcrumbList',
          itemListElement: [
            {'@type': 'ListItem', position: 1, name: 'Home', item: `${SITE_ORIGIN}/`},
            {'@type': 'ListItem', position: 2, name: 'All 60 Acupressure Points', item: `${SITE_ORIGIN}/all-points.html`},
            {'@type': 'ListItem', position: 3, name: entry.pointName || entry.hindi, item: canonicalUrl},
          ],
        },
      ],
    };

    const html = patchHeadMeta(acuTemplate, {
      title,
      description,
      canonicalUrl,
      robots: !isCatalog && isRed ? 'noindex, follow' : 'index, follow, max-image-preview:large, max-snippet:-1',
      jsonLdId: 'acupressureJsonLd',
      jsonLd,
      mainHtml: buildAcupressureMainHtml(entry, isCatalog, remedies, buildAcuSvg),
    });
    fs.writeFileSync(path.resolve(acuOutDir, `${entry.id}.html`), html, 'utf8');
  };

  for (const p of acuCatalog) writeAcuPage(p, true);
  for (const a of acuAll) writeAcuPage(a, false);

  // 3. Pre-render 42 canonical mudra catalog pages + 720 condition-mapped mudra pages
  const mudraOutDir = path.resolve(distDir, 'prerender/mudra');
  fs.mkdirSync(mudraOutDir, {recursive: true});
  const mudraCatById = new Map(mudraCatalog.map((c) => [c.id, c]));

  const writeMudraPage = (entry: MudraItem, isCatalog: boolean) => {
    const isRed = entry.tier === 'RED';
    const rawKey = String(entry.mudraKey || '').replace(/_/g, '-');
    const normKey = MUDRA_KEY_ALIASES[rawKey] || rawKey;
    const matchedCat = !isCatalog && normKey ? mudraCatById.get(normKey) : undefined;
    const canonicalId = isCatalog ? entry.id : matchedCat ? matchedCat.id : entry.id;
    const canonicalUrl = `${SITE_ORIGIN}/mudra.html?id=${encodeURIComponent(canonicalId)}`;

    const title = isRed
      ? `${entry.hindi} (${entry.english}) — Doctor Info | HomeRemediesWorld.com`
      : isCatalog
        ? `${entry.hindi} (${entry.english}) — Yoga Mudra Guide | HomeRemediesWorld.com`
        : `${entry.hindi} Ki Hast Mudra (${entry.mudraName || ''}) | HomeRemediesWorld.com`;
    const description = isRed
      ? `Gambhir sthiti: ${entry.hindi} (${entry.english}) me koi mudra abhyas nahi bataya jata. Turant doctor ke paas jayein.`
      : isCatalog
        ? `${entry.hindi} (${entry.english}) — For: ${entry.for || ''}. ${entry.howToHold || ''}`
        : `${entry.hindi} (${entry.english}) ke liye paramparik hast mudra ${entry.mudraName || ''} — ${entry.howToHold || ''}.`;

    const jsonLd = {
      '@context': 'https://schema.org',
      '@graph': [
        {'@type': 'WebPage', name: title, description, url: canonicalUrl},
        {
          '@type': 'BreadcrumbList',
          itemListElement: [
            {'@type': 'ListItem', position: 1, name: 'Home', item: `${SITE_ORIGIN}/`},
            {'@type': 'ListItem', position: 2, name: 'All 42 Yoga Mudras', item: `${SITE_ORIGIN}/all-mudras.html`},
            {'@type': 'ListItem', position: 3, name: entry.mudraName || entry.hindi, item: canonicalUrl},
          ],
        },
      ],
    };

    const html = patchHeadMeta(mudraTemplate, {
      title,
      description,
      canonicalUrl,
      robots: !isCatalog && isRed ? 'noindex, follow' : 'index, follow, max-image-preview:large, max-snippet:-1',
      jsonLdId: 'mudraJsonLd',
      jsonLd,
      mainHtml: buildMudraMainHtml(entry, isCatalog, remedies, buildMudraSvg),
    });
    fs.writeFileSync(path.resolve(mudraOutDir, `${entry.id}.html`), html, 'utf8');
  };

  for (const m of mudraCatalog) writeMudraPage(m, true);
  for (const m of mudraAll) writeMudraPage(m, false);

  // 4. Statically pre-render grids inside dist/all-points.html and dist/all-mudras.html
  const distAllPoints = path.resolve(distDir, 'all-points.html');
  if (fs.existsSync(distAllPoints)) {
    const cards = acuCatalog
      .map((p) => {
        const badgeHtml = p.tier === 'YELLOW' ? '<span class="tier-badge-yellow">Supportive Info</span>' : '';
        const svgHtml = typeof buildAcuSvg === 'function' ? buildAcuSvg(p.pointKey || p.id, p.pointName || p.hindi) : '';
        return (
          `<article class="point-card">` +
          `<div class="point-card-head"><span class="meridian-badge">${escapeHtml(p.meridian)} Point</span>${badgeHtml}</div>` +
          `<div class="card-diagram">${svgHtml}</div>` +
          `<h2 class="point-name">${escapeHtml(p.hindi)}</h2>` +
          `<p class="point-meridian-sub">${escapeHtml(p.english)}</p>` +
          `<p class="point-for">For: ${escapeHtml(p.for)}</p>` +
          `<a href="acupressure.html?id=${encodeURIComponent(p.id)}" class="card-cta">Poora Dekhein →</a>` +
          `</article>`
        );
      })
      .join('');
    const srcHtml = fs.readFileSync(distAllPoints, 'utf8');
    fs.writeFileSync(
      distAllPoints,
      srcHtml.replace('<div id="pointsGrid" class="points-grid"></div>', `<div id="pointsGrid" class="points-grid">${cards}</div>`),
      'utf8',
    );
  }

  const distAllMudras = path.resolve(distDir, 'all-mudras.html');
  if (fs.existsSync(distAllMudras)) {
    const typeLabel = (t?: string) =>
      t === 'Hast' ? 'Hast Mudra' : t === 'Kaya' ? 'Kaya Mudra' : t === 'Mana' ? 'Mana / Shirsh Mudra' : 'Bandha';
    const cards = mudraCatalog
      .map((m) => {
        const svgHtml = typeof buildMudraSvg === 'function' ? buildMudraSvg(m.mudraKey || m.id, m.mudraName || m.hindi) : '';
        return (
          `<article class="mudra-card">` +
          `<div class="mudra-card-head"><span class="type-badge">${escapeHtml(typeLabel(m.type))}</span></div>` +
          `<div class="card-diagram">${svgHtml}</div>` +
          `<h2 class="mudra-name">${escapeHtml(m.hindi)}</h2>` +
          `<p class="mudra-for">For: ${escapeHtml(m.for)}</p>` +
          `<a href="mudra.html?id=${encodeURIComponent(m.id)}" class="card-cta">Poora Dekhein →</a>` +
          `</article>`
        );
      })
      .join('');
    const srcHtml = fs.readFileSync(distAllMudras, 'utf8');
    fs.writeFileSync(
      distAllMudras,
      srcHtml.replace('<div id="mudraGrid" class="mudra-grid"></div>', `<div id="mudraGrid" class="mudra-grid">${cards}</div>`),
      'utf8',
    );
  }
}
