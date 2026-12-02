/**
 * Demo Atelier - AI Content Workflow & Quality Assurance
 * Interactive Frontend Controller + Real-Time 8-Point QA Engine
 */

const BRAND_RULES = {
  brand_name: "Demo Atelier",
  tone: "warm, confident, simple language, no hype",
  limits: {
    description_words: [40, 90],
    caption_chars: 220,
    max_hashtags: 5,
    max_exclamations_per_caption: 1,
  },
  banned_phrases: [
    "best in the world",
    "guaranteed",
    "100%",
    "miracle",
    "life-changing",
    "cheap",
    "limited time only",
  ],
  trademark_watchlist: [
    "gucci", "prada", "chanel", "louis vuitton", "nike", "adidas",
    "hermes", "disney", "zara",
  ],
  materials_vocab: [
    "leather", "suede", "silk", "cotton", "linen", "wool", "cashmere",
    "canvas", "nylon", "polyester", "satin", "velvet", "denim", "rubber",
    "vegan leather", "patent leather",
  ],
};

// Standalone compliant fallback catalog (used when opened statically via file:// or static hosting)
const DEFAULT_PRODUCTS = [
  {
    id: "tote-001",
    name: "Marlowe Leather Tote",
    category: "handbag",
    image: "images/tote-001.jpg",
    materials: ["vegetable-tanned leather", "cotton lining"],
    colors: ["tan", "black"],
    price_usd: 120,
    features: ["zip closure", "inner pocket", "fits a 13-inch laptop"],
    provider: "dry-run",
    content: {
      description:
        "The Marlowe Leather Tote pairs vegetable-tanned leather with a soft cotton lining in a clean silhouette built for everyday use. Practical details include a zip closure, an inner pocket, and space that fits a 13-inch laptop. Offered in tan and black at $120, it transitions smoothly between workdays and relaxed weekends.",
      captions: [
        "Meet the Marlowe Leather Tote. Vegetable-tanned leather and cotton lining, kept simple. #newin #marlowe",
        "Small details, easy to carry. Zip closure and space for a 13-inch laptop. #style #everyday",
        "Your new daily go-to in tan or black. #marlowe #atelier",
      ],
      ad_concepts: [
        "A morning routine, the Marlowe Leather Tote is picked up by the door with a 13-inch laptop tucked inside.",
        "Close-up natural-light details of the vegetable-tanned leather grain and zip closure, ending on the product name.",
      ],
      image_prompt:
        "Studio product photo of the Marlowe Leather Tote on a neutral linen background, soft window light, minimal styling, no text.",
    },
  },
  {
    id: "sandal-002",
    name: "Isla Block-Heel Sandal",
    category: "footwear",
    image: "images/sandal-002.jpg",
    materials: ["suede", "rubber sole"],
    colors: ["sand", "olive"],
    price_usd: 85,
    features: ["4 cm block heel", "adjustable ankle strap", "cushioned insole"],
    provider: "dry-run",
    content: {
      description:
        "The Isla Block-Heel Sandal pairs a steady 4 cm block heel with soft suede, a durable rubber sole, and a cushioned insole. Designed for warm days on the move, the adjustable ankle strap gives a secure fit in sand or olive at $85, making it easy to dress up or keep casual.",
      captions: [
        "Warm days made easy. The Isla Block-Heel Sandal in sand and olive. #everydaystyle #sandals",
        "Step out with a steady 4 cm block heel and cushioned insole. #footwear #warmweather",
        "Soft suede and an adjustable ankle strap built for daily comfort. #isla",
      ],
      ad_concepts: [
        "Golden hour street walk highlighting the 4 cm block heel, rubber sole, and soft suede texture.",
        "Split-screen showing day-to-night styling in sand and olive with linen trousers and a summer dress.",
      ],
      image_prompt:
        "Editorial still life of the Isla Block-Heel Sandal on sun-warmed stone, crisp summer shadows, warm neutral palette, no text.",
    },
  },
  {
    id: "scarf-003",
    name: "Aria Printed Silk Scarf",
    category: "accessory",
    image: "images/scarf-003.jpg",
    materials: ["silk"],
    colors: ["blue floral", "red geometric"],
    price_usd: 45,
    features: ["70 x 70 cm", "hand-rolled edges"],
    provider: "dry-run",
    content: {
      description:
        "Crafted from pure silk with classic hand-rolled edges, the Aria Printed Silk Scarf measures 70 x 70 cm for versatile everyday styling. Available in blue floral and red geometric colorways at $45, it knots easily at the neck, wears neatly as a headband, or accents your favorite bag.",
      captions: [
        "Effortless color in pure silk. The Aria Printed Silk Scarf. #silk #details",
        "70 x 70 cm of fine silk finished with hand-rolled edges. #accessories #atelier",
        "Choose blue floral or red geometric for a bright finishing touch. #ariascarf",
      ],
      ad_concepts: [
        "Slow-motion draping of the pure silk scarf catching a gentle natural breeze in morning light.",
        "Three effortless ways to knot the 70 x 70 cm scarf around the neck, wrist, or bag handle.",
      ],
      image_prompt:
        "Close-up overhead flat lay of the Aria Printed Silk Scarf folded beside a morning coffee and brass pen, soft natural lighting, no text.",
    },
  },
];

let productsState = [];
let currentProductIndex = 0;
let apiAvailable = false;

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function escapeRegExp(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function productFactText(product) {
  const parts = [
    product.name || "",
    product.category || "",
    product.price_usd ?? "",
    ...(product.materials || []),
    ...(product.colors || []),
    ...(product.features || []),
  ];
  return parts.join(" ");
}

function phraseMatches(phrase, loweredText) {
  const p = phrase.toLowerCase().trim();
  if (!p) return false;
  if (/^[a-z0-9]/.test(p) && /[a-z0-9]$/.test(p)) {
    return new RegExp(`\\b${escapeRegExp(p)}\\b`, "i").test(loweredText);
  }
  return loweredText.includes(p);
}

// Client-side exact mirror of workflow/quality_check.py (8 checks)
function evaluateChecksClient(content, product, rules = BRAND_RULES) {
  const lim = rules.limits;
  const desc = String(content?.description || "").trim();
  const captions = Array.isArray(content?.captions) ? content.captions : [];
  const adConcepts = Array.isArray(content?.ad_concepts) ? content.ad_concepts : [];
  const imagePrompt = String(content?.image_prompt || "").trim();

  const text = [desc, ...captions, ...adConcepts].join(" ");
  const lowered = text.toLowerCase();

  const missing = ["description", "captions", "ad_concepts", "image_prompt"].filter((k) => {
    const val = content?.[k];
    return !val || (Array.isArray(val) && val.length === 0);
  });

  const words = desc ? desc.split(/\s+/).length : 0;
  const [lo, hi] = lim.description_words;

  const badCaptions = [];
  captions.forEach((cap, idx) => {
    const s = String(cap);
    if (s.length > lim.caption_chars) badCaptions.push(`caption ${idx + 1}: ${s.length}/${lim.caption_chars} chars`);
    if ((s.match(/#/g) || []).length > lim.max_hashtags) badCaptions.push(`caption ${idx + 1}: too many hashtags`);
    if ((s.match(/!/g) || []).length > lim.max_exclamations_per_caption) badCaptions.push(`caption ${idx + 1}: too many exclamations`);
  });

  const bannedHits = rules.banned_phrases.filter((p) => phraseMatches(p, lowered));
  const tmHits = rules.trademark_watchlist.filter((m) =>
    new RegExp(`\\b${escapeRegExp(m.toLowerCase())}\\b`, "i").test(lowered)
  );

  const factsLower = productFactText(product).toLowerCase();
  const inventedMaterials = rules.materials_vocab.filter(
    (m) =>
      new RegExp(`\\b${escapeRegExp(m.toLowerCase())}\\b`, "i").test(lowered) &&
      !new RegExp(`\\b${escapeRegExp(m.toLowerCase())}\\b`, "i").test(factsLower)
  );

  const factNums = new Set((productFactText(product).match(/\d+(?:\.\d+)?/g) || []));
  const outNums = Array.from(new Set(text.match(/\d+(?:\.\d+)?/g) || []));
  const extraNums = outNums.filter((n) => !factNums.has(n)).sort();

  const ipMatch = imagePrompt.toLowerCase().match(/\b(caption|logo text|with the words|slogan)\b/);

  return [
    { check: "structure", passed: missing.length === 0, detail: missing.length ? `missing: ${missing.join(", ")}` : "All required fields present" },
    { check: "description_length", passed: words >= lo && words <= hi, detail: `${words} words (allowed ${lo}-${hi})` },
    { check: "caption_limits", passed: badCaptions.length === 0, detail: badCaptions.length ? badCaptions.join("; ") : "Length, hashtag & exclamation limits respected" },
    { check: "banned_phrases", passed: bannedHits.length === 0, detail: bannedHits.length ? `flagged: ${bannedHits.join(", ")}` : "No hype or banned phrases detected" },
    { check: "trademark_risk", passed: tmHits.length === 0, detail: tmHits.length ? `flagged: ${tmHits.join(", ")}` : "No trademark conflicts detected" },
    { check: "material_accuracy", passed: inventedMaterials.length === 0, detail: inventedMaterials.length ? `not in product facts: ${inventedMaterials.join(", ")}` : "All cited materials verified against specs" },
    { check: "numbers_match_facts", passed: extraNums.length === 0, detail: extraNums.length ? `numbers not in facts: ${extraNums.join(", ")}` : "Numerical claims match product facts" },
    { check: "image_prompt_no_text", passed: !ipMatch, detail: ipMatch ? `forbidden phrase: '${ipMatch[1]}'` : "No embedded text instructions detected" },
  ];
}

function buildClientDryRunContent(product) {
  const mats = (product.materials || []).slice(0, 2).join(" and ") || "carefully selected finishes";
  const cols = (product.colors || []).slice(0, 2).join(" and ");
  const feats = (product.features || []).slice(0, 2).join(" and ");
  const colorLine = cols ? ` Available in ${cols},` : "";
  const featLine = feats ? ` Thoughtful details like ${feats} support effortless daily wear.` : "";
  const priceLine = product.price_usd ? ` Priced at $${product.price_usd}.` : "";
  const tag = (product.name.split(/\s+/)[0] || "atelier").toLowerCase().replace(/[^a-z0-9]/g, "") || "atelier";

  return {
    description: `The ${product.name} brings together ${mats} in a clean, practical silhouette built for everyday use.${colorLine} it pairs easily with weekday tailoring and relaxed weekend outfits.${featLine} Crafted with lasting care and understated balance, it keeps daily essentials organized.${priceLine}`,
    captions: [
      `Meet the ${product.name}. Crafted with ${mats} for effortless daily style. #newin #${tag}`,
      `Clean lines and practical details in the ${product.name}. #everyday #atelier`,
      `Built for real routines: ${product.name}. #${tag} #minimalstyle`,
    ],
    ad_concepts: [
      `Morning routine spotlight: picking up the ${product.name} by the doorway, highlighting ${mats}.`,
      `Close-up natural-light detail shots of the ${product.name} showing everyday versatility.`,
    ],
    image_prompt: `Studio product photograph of the ${product.name} crafted from ${mats} on a neutral linen background, soft window light, minimal styling, no text.`,
  };
}

function normalizeProductRecord(prod) {
  const checks = Array.isArray(prod.checks) && prod.checks.length === 8
    ? prod.checks
    : evaluateChecksClient(prod.content, prod);
  const passed = checks.filter((c) => c.passed).length;
  return {
    ...prod,
    image: prod.image || "images/tote-001.jpg",
    checks,
    summary: prod.summary || {
      passed,
      failed: checks.length - passed,
      total: checks.length,
      needs_review: passed < checks.length,
    },
  };
}

// Initialize Dashboard
document.addEventListener("DOMContentLoaded", async () => {
  initBrandRulesModal();
  initAddProductModal();
  initThemeToggle();
  initCopyButtons();
  initSandbox();
  initActions();
  await hydrateFromBackendOrFallback();
});

async function hydrateFromBackendOrFallback() {
  const statusText = document.getElementById("pipelineStatusText");
  const statusDot = document.querySelector("#pipelineStatusBadge .status-dot");

  try {
    if (window.location.protocol !== "file:") {
      const res = await fetch("/api/products");
      if (res.ok) {
        const data = await res.json();
        apiAvailable = true;
        productsState = (data.products || []).map(normalizeProductRecord);
        if (statusText) statusText.textContent = `API Synced (${data.active_provider || "dry-run"})`;
        if (statusDot) statusDot.style.background = "var(--success)";
      }
    }
  } catch {
    apiAvailable = false;
  }

  if (!productsState.length) {
    productsState = DEFAULT_PRODUCTS.map(normalizeProductRecord);
    if (statusText) statusText.textContent = "Standalone QA Mode";
  }

  renderAll();
}

function renderAll() {
  updateTopMetrics();
  renderProductTabs();
  populateSandboxProductSelector();
  loadProduct(Math.min(currentProductIndex, Math.max(productsState.length - 1, 0)));
}

function updateTopMetrics() {
  const totalProducts = productsState.length;
  const totalChecks = productsState.reduce((acc, p) => acc + p.checks.length, 0);
  const passedChecks = productsState.reduce(
    (acc, p) => acc + p.checks.filter((c) => c.passed).length,
    0
  );
  const failedChecks = totalChecks - passedChecks;
  const passRate = totalChecks > 0 ? Math.round((passedChecks / totalChecks) * 1000) / 10 : 100;
  const allReady = failedChecks === 0;

  document.getElementById("statTotalProducts").textContent = String(totalProducts);
  document.getElementById("statPassRate").textContent = `${passRate}%`;
  document.getElementById("statPassRateSub").textContent = `${failedChecks} compliance error${failedChecks === 1 ? "" : "s"}`;
  document.getElementById("statChecksPassed").textContent = `${passedChecks} / ${totalChecks}`;

  const compEl = document.getElementById("statCompliance");
  const compSub = document.getElementById("statComplianceSub");
  compEl.textContent = allReady ? "READY" : "REVIEW";
  compEl.style.color = allReady ? "var(--success)" : "var(--warning)";
  compSub.textContent = allReady ? "Automated signoff" : `${failedChecks} check(s) flagged`;
}

function renderProductTabs() {
  const container = document.getElementById("productTabs");
  container.innerHTML = "";

  productsState.forEach((prod, idx) => {
    const btn = document.createElement("button");
    btn.className = `tab-btn ${idx === currentProductIndex ? "active" : ""}`;
    btn.setAttribute("role", "tab");
    const hasFailures = prod.checks.some((c) => !c.passed);
    btn.innerHTML = `
      <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2">
        <circle cx="12" cy="12" r="10"></circle>
      </svg>
      <span>${escapeHtml(prod.name)}</span>
      ${hasFailures ? '<span style="color:var(--warning);font-size:0.7rem;">●</span>' : ""}
    `;
    btn.addEventListener("click", () => {
      currentProductIndex = idx;
      document.querySelectorAll(".tab-btn").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      loadProduct(idx);
    });
    container.appendChild(btn);
  });
}

function loadProduct(index) {
  const p = productsState[index];
  if (!p) return;
  currentProductIndex = index;

  // Fact Sheet
  document.getElementById("productIdDisplay").textContent = `#${p.id}`;
  document.getElementById("productNameDisplay").textContent = p.name;
  document.getElementById("productPriceDisplay").textContent = `$${p.price_usd}`;
  document.getElementById("productCategoryBadge").textContent = p.category;

  document.getElementById("productMaterialsPills").innerHTML = (p.materials || [])
    .map((m) => `<span class="pill">${escapeHtml(m)}</span>`)
    .join("");

  document.getElementById("productColorsPills").innerHTML = (p.colors || [])
    .map((c) => `<span class="pill">${escapeHtml(c)}</span>`)
    .join("");

  document.getElementById("productFeaturesList").innerHTML = (p.features || [])
    .map(
      (f) => `
    <li>
      <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2">
        <polyline points="20 6 9 17 4 12"></polyline>
      </svg>
      ${escapeHtml(f)}
    </li>
  `
    )
    .join("");

  const aiBadge = document.getElementById("aiModeBadge");
  if (aiBadge) {
    aiBadge.textContent = p.provider ? `AI Output (${p.provider})` : "AI Output";
  }

  // Description
  const desc = p.content?.description || "";
  document.getElementById("descText").textContent = desc;
  const wordCount = desc.trim() ? desc.trim().split(/\s+/).length : 0;
  document.getElementById("descWordCount").textContent = String(wordCount);

  // Captions
  const capContainer = document.getElementById("captionsStack");
  capContainer.innerHTML = (p.content?.captions || [])
    .map((cap, i) => {
      const safe = escapeHtml(cap).replace(/#(\w+)/g, '<span class="hashtag">#$1</span>');
      return `
      <div class="caption-item">
        <div class="caption-header">
          <span class="caption-index">Option ${i + 1} (${cap.length} chars)</span>
          <button class="copy-btn" data-copy-idx="${i}" data-copy-type="caption">
            <svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2">
              <rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect>
              <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path>
            </svg>
            Copy
          </button>
        </div>
        <p class="caption-text">${safe}</p>
      </div>
    `;
    })
    .join("");

  // Ad Concepts
  const adContainer = document.getElementById("adConceptsStack");
  adContainer.innerHTML = (p.content?.ad_concepts || [])
    .map(
      (ad, i) => `
    <div class="caption-item">
      <div class="caption-header">
        <span class="caption-index">Concept ${i + 1}</span>
        <button class="copy-btn" data-copy-idx="${i}" data-copy-type="ad">
          <svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2">
            <rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect>
            <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path>
          </svg>
          Copy
        </button>
      </div>
      <p class="caption-text">${escapeHtml(ad)}</p>
    </div>
  `
    )
    .join("");

  // Bind safe click listeners for dynamically rendered copy buttons
  document.querySelectorAll("[data-copy-type]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const idx = Number(btn.getAttribute("data-copy-idx"));
      const kind = btn.getAttribute("data-copy-type");
      const text =
        kind === "caption" ? p.content.captions[idx] : p.content.ad_concepts[idx];
      if (text) copyText(text, btn);
    });
  });

  // Image Prompt & Visual Preview
  document.getElementById("imagePromptText").textContent = p.content?.image_prompt || "";
  const promptImg = document.getElementById("promptImagePreview");
  if (promptImg) {
    promptImg.src = p.image;
    promptImg.alt = `Studio visual of ${p.name}`;
  }

  const imgElement = document.getElementById("productImageDisplay");
  if (imgElement) {
    imgElement.src = p.image;
    imgElement.alt = p.name;
  }
  const catLabel = document.getElementById("imageCategoryLabel");
  if (catLabel) catLabel.textContent = p.category;

  // QA Checks
  const qaContainer = document.getElementById("qaChecklist");
  const passedCount = p.checks.filter((c) => c.passed).length;
  const qaBadge = document.getElementById("qaPanelBadge");
  if (qaBadge) {
    qaBadge.textContent = `${passedCount} / ${p.checks.length} Passing`;
    qaBadge.style.background = passedCount === p.checks.length ? "var(--success-bg)" : "var(--danger-bg)";
    qaBadge.style.color = passedCount === p.checks.length ? "var(--success)" : "var(--danger)";
  }

  qaContainer.innerHTML = p.checks
    .map(
      (c) => `
    <div class="qa-item">
      <div class="qa-status-icon ${c.passed ? "" : "fail"}">
        <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.5">
          ${c.passed ? '<polyline points="20 6 9 17 4 12"></polyline>' : '<line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line>'}
        </svg>
      </div>
      <div class="qa-info">
        <div class="qa-name">
          <span>${escapeHtml(c.check.replace(/_/g, " "))}</span>
          <span style="font-size: 0.7rem; color: ${c.passed ? "var(--success)" : "var(--danger)"}; font-family: var(--font-mono);">
            ${c.passed ? "PASSED" : "FAILED"}
          </span>
        </div>
        <div class="qa-detail">${escapeHtml(c.detail)}</div>
      </div>
    </div>
  `
    )
    .join("");
}

function copyText(text, btnElement) {
  navigator.clipboard.writeText(text).then(() => {
    showToast("Copied to clipboard!");
    if (btnElement) {
      const orig = btnElement.innerHTML;
      btnElement.classList.add("copied");
      btnElement.textContent = "✓ Copied";
      setTimeout(() => {
        btnElement.classList.remove("copied");
        btnElement.innerHTML = orig;
      }, 1800);
    }
  });
}

function initCopyButtons() {
  document.getElementById("copyDescBtn")?.addEventListener("click", function () {
    const text = document.getElementById("descText").textContent;
    copyText(text, this);
  });

  document.getElementById("copyPromptBtn")?.addEventListener("click", function () {
    const text = document.getElementById("imagePromptText").textContent;
    copyText(text, this);
  });
}

function showToast(message) {
  const container = document.getElementById("toastContainer");
  const toast = document.createElement("div");
  toast.className = "toast";
  toast.innerHTML = `
    <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" style="color: var(--success);">
      <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"></path>
      <polyline points="22 4 12 14.01 9 11.01"></polyline>
    </svg>
    <span>${escapeHtml(message)}</span>
  `;
  container.appendChild(toast);
  setTimeout(() => {
    toast.style.opacity = "0";
    toast.style.transform = "translateX(100%)";
    toast.style.transition = "all 0.3s ease";
    setTimeout(() => toast.remove(), 300);
  }, 2400);
}

function initBrandRulesModal() {
  const modal = document.getElementById("brandRulesModal");
  const openBtn = document.getElementById("btnBrandRules");
  const closeBtn = document.getElementById("closeModalBtn");

  document.getElementById("bannedPhrasesContainer").innerHTML = BRAND_RULES.banned_phrases
    .map((p) => `<span class="pill" style="border-color: rgba(239, 68, 68, 0.4); color: #fca5a5;">"${escapeHtml(p)}"</span>`)
    .join("");

  document.getElementById("trademarkContainer").innerHTML = BRAND_RULES.trademark_watchlist
    .map((t) => `<span class="pill" style="border-color: rgba(245, 158, 11, 0.4); color: #fde68a;">${escapeHtml(t)}</span>`)
    .join("");

  document.getElementById("materialsContainer").innerHTML = BRAND_RULES.materials_vocab
    .map((m) => `<span class="pill">${escapeHtml(m)}</span>`)
    .join("");

  openBtn.addEventListener("click", () => modal.classList.add("active"));
  closeBtn.addEventListener("click", () => modal.classList.remove("active"));
  modal.addEventListener("click", (e) => {
    if (e.target === modal) modal.classList.remove("active");
  });
}

function initAddProductModal() {
  const modal = document.getElementById("addProductModal");
  const openBtn = document.getElementById("btnAddProduct");
  const closeBtn = document.getElementById("closeAddModalBtn");
  const form = document.getElementById("addProductForm");

  openBtn?.addEventListener("click", () => modal.classList.add("active"));
  closeBtn?.addEventListener("click", () => modal.classList.remove("active"));
  modal?.addEventListener("click", (e) => {
    if (e.target === modal) modal.classList.remove("active");
  });

  form?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const name = document.getElementById("newProdName").value.trim();
    const category = document.getElementById("newProdCategory").value.trim() || "accessory";
    const price_usd = Number(document.getElementById("newProdPrice").value) || 50;
    const materials = document
      .getElementById("newProdMaterials")
      .value.split(",")
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);
    const colors = document
      .getElementById("newProdColors")
      .value.split(",")
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);
    const features = document
      .getElementById("newProdFeatures")
      .value.split(",")
      .map((s) => s.trim())
      .filter(Boolean);

    if (!name) return;

    if (apiAvailable) {
      try {
        const res = await fetch("/api/products", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ name, category, price_usd, materials, colors, features }),
        });
        if (res.ok) {
          const data = await res.json();
          const created = normalizeProductRecord(data.product);
          productsState.push(created);
          currentProductIndex = productsState.length - 1;
          renderAll();
          modal.classList.remove("active");
          form.reset();
          showToast(`Added "${created.name}" and verified 8 QA checks!`);
          return;
        }
      } catch {
        // Fall through to client-side creation
      }
    }

    const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 20) || `item-${productsState.length + 1}`;
    const newProd = {
      id: `${slug}-${productsState.length + 1}`,
      name,
      category,
      image: "images/tote-001.jpg",
      materials,
      colors,
      price_usd,
      features,
      provider: "dry-run",
    };
    newProd.content = buildClientDryRunContent(newProd);
    productsState.push(normalizeProductRecord(newProd));
    currentProductIndex = productsState.length - 1;
    renderAll();
    modal.classList.remove("active");
    form.reset();
    showToast(`Added "${newProd.name}" in standalone mode!`);
  });
}

function initActions() {
  document.getElementById("btnRegenerateProduct")?.addEventListener("click", async () => {
    const p = productsState[currentProductIndex];
    if (!p) return;

    if (apiAvailable) {
      try {
        const res = await fetch("/api/generate", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ product_id: p.id }),
        });
        if (res.ok) {
          const data = await res.json();
          if (data.products?.[0]) {
            productsState[currentProductIndex] = normalizeProductRecord(data.products[0]);
            renderAll();
            showToast(`Regenerated ${p.name} (${data.provider})`);
            return;
          }
        }
      } catch {
        // Fallback to local regeneration
      }
    }

    p.content = buildClientDryRunContent(p);
    productsState[currentProductIndex] = normalizeProductRecord(p);
    renderAll();
    showToast(`Re-evaluated ${p.name} against all 8 QA rules`);
  });

  document.getElementById("btnExportReport")?.addEventListener("click", () => {
    const report = {
      exported_at: new Date().toISOString(),
      brand: BRAND_RULES.brand_name,
      products: productsState,
    };
    const blob = new Blob([JSON.stringify(report, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "demo-atelier-qa-report.json";
    a.click();
    URL.revokeObjectURL(url);
    showToast("Exported QA compliance report (JSON)");
  });
}

function initThemeToggle() {
  const btn = document.getElementById("themeToggleBtn");
  const savedTheme = localStorage.getItem("atelier_theme") || "dark";
  document.documentElement.setAttribute("data-theme", savedTheme);

  btn.addEventListener("click", () => {
    const current = document.documentElement.getAttribute("data-theme");
    const next = current === "light" ? "dark" : "light";
    document.documentElement.setAttribute("data-theme", next);
    localStorage.setItem("atelier_theme", next);
    showToast(`Switched to ${next} theme`);
  });
}

function populateSandboxProductSelector() {
  const select = document.getElementById("sandboxProductSelect");
  if (!select) return;
  const prev = select.value;
  select.innerHTML = productsState
    .map((p) => `<option value="${escapeHtml(p.id)}">${escapeHtml(p.name)}</option>`)
    .join("");
  if (prev && productsState.some((p) => p.id === prev)) {
    select.value = prev;
  }
}

function initSandbox() {
  const input = document.getElementById("sandboxInput");
  const results = document.getElementById("sandboxResults");
  const select = document.getElementById("sandboxProductSelect");

  const runSandbox = () => {
    const text = input.value.trim();
    if (!text) {
      results.innerHTML = `<div style="font-size: 0.85rem; color: var(--text-dim);">Live results will appear as you type...</div>`;
      return;
    }

    const selectedProd =
      productsState.find((p) => p.id === select?.value) || productsState[currentProductIndex] || {};

    const words = text.split(/\s+/).length;
    const lower = text.toLowerCase();
    const [lo, hi] = BRAND_RULES.limits.description_words;
    const isLengthOk = words >= lo && words <= hi;

    const foundBanned = BRAND_RULES.banned_phrases.filter((p) => phraseMatches(p, lower));
    const foundTm = BRAND_RULES.trademark_watchlist.filter((t) =>
      new RegExp(`\\b${escapeRegExp(t.toLowerCase())}\\b`, "i").test(lower)
    );

    const factsLower = productFactText(selectedProd).toLowerCase();
    const inventedMats = BRAND_RULES.materials_vocab.filter(
      (m) =>
        new RegExp(`\\b${escapeRegExp(m.toLowerCase())}\\b`, "i").test(lower) &&
        !new RegExp(`\\b${escapeRegExp(m.toLowerCase())}\\b`, "i").test(factsLower)
    );

    const factNums = new Set(productFactText(selectedProd).match(/\d+(?:\.\d+)?/g) || []);
    const outNums = Array.from(new Set(text.match(/\d+(?:\.\d+)?/g) || []));
    const unverifiedNums = outNums.filter((n) => !factNums.has(n)).sort();

    results.innerHTML = `
      <div style="display: flex; justify-content: space-between; align-items: center; padding-bottom: 6px; border-bottom: 1px solid var(--border-subtle);">
        <span style="font-size: 0.8rem; font-weight: 600; color: var(--text-main);">Word Count: ${words} words (${text.length} chars)</span>
        <span class="pill" style="font-size: 0.75rem; ${isLengthOk ? "color: var(--success);" : "color: var(--warning);"}">
          ${isLengthOk ? `✓ Within ${lo}-${hi} words` : words < lo ? `Need ${lo - words} more words` : `${words - hi} words over limit`}
        </span>
      </div>
      <div style="font-size: 0.825rem; margin-top: 6px;">
        <strong>Banned Phrases:</strong>
        ${foundBanned.length === 0 ? '<span style="color: var(--success);"> None detected (Clean)</span>' : `<span style="color: var(--danger);"> Flagged: "${escapeHtml(foundBanned.join('", "'))}"</span>`}
      </div>
      <div style="font-size: 0.825rem;">
        <strong>Trademark Watchlist:</strong>
        ${foundTm.length === 0 ? '<span style="color: var(--success);"> None detected (Clear)</span>' : `<span style="color: var(--warning);"> Flagged: "${escapeHtml(foundTm.join('", "'))}"</span>`}
      </div>
      <div style="font-size: 0.825rem;">
        <strong>Material Accuracy (${escapeHtml(selectedProd.name || "Product")}):</strong>
        ${inventedMats.length === 0 ? '<span style="color: var(--success);"> Verified against specs</span>' : `<span style="color: var(--danger);"> Unverified material: ${escapeHtml(inventedMats.join(", "))}</span>`}
      </div>
      <div style="font-size: 0.825rem;">
        <strong>Factual Numbers:</strong>
        ${unverifiedNums.length === 0 ? '<span style="color: var(--success);"> Match product facts</span>' : `<span style="color: var(--warning);"> Numbers not in facts: ${escapeHtml(unverifiedNums.join(", "))}</span>`}
      </div>
    `;
  };

  input?.addEventListener("input", runSandbox);
  select?.addEventListener("change", runSandbox);
}
