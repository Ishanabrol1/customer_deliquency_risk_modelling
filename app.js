/**
 * Aurelia Commerce AI — Content Generation & Brand QA Studio
 * Interactive Frontend Controller + Real-Time 8-Point QA Engine
 */

const BRAND_RULES = {
  brand_name: "Aurelia Atelier",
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
        "Your new daily go-to in tan or black. #marlowe #aurelia",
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
        "70 x 70 cm of fine silk finished with hand-rolled edges. #accessories #aurelia",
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
let searchQuery = "";
let selectedMaterialFilter = "all";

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

  const factNums = new Set(productFactText(product).match(/\d+(?:\.\d+)?/g) || []);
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
  const tag = (product.name.split(/\s+/)[0] || "aurelia").toLowerCase().replace(/[^a-z0-9]/g, "") || "aurelia";

  return {
    description: `The ${product.name} brings together ${mats} in a clean, practical silhouette built for everyday use.${colorLine} it pairs easily with weekday tailoring and relaxed weekend outfits.${featLine} Crafted with lasting care and understated balance, it keeps daily essentials organized.${priceLine}`,
    captions: [
      `Meet the ${product.name}. Crafted with ${mats} for effortless daily style. #newin #${tag}`,
      `Clean lines and practical details in the ${product.name}. #everyday #aurelia`,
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
  initImageModal();
  initThemeToggle();
  initCopyButtons();
  initSandbox();
  initMaterialSearch();
  initAiAssistant();
  initCustomerBot();
  initPluginsHub();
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

function getFilteredProducts() {
  return productsState
    .map((prod, idx) => ({ prod, idx }))
    .filter(({ prod }) => {
      const matMatch =
        selectedMaterialFilter === "all" ||
        (prod.materials || []).some((m) =>
          m.toLowerCase().includes(selectedMaterialFilter.toLowerCase())
        );
      if (!matMatch) return false;
      if (!searchQuery.trim()) return true;
      const needle = searchQuery.trim().toLowerCase();
      const blob = [
        prod.id,
        prod.name,
        prod.category,
        ...(prod.materials || []),
        ...(prod.colors || []),
        ...(prod.features || []),
      ]
        .join(" ")
        .toLowerCase();
      return blob.includes(needle);
    });
}

function renderMaterialFilterChips() {
  const container = document.getElementById("materialFilterChips");
  if (!container) return;

  const baseMats = new Set();
  productsState.forEach((p) => {
    (p.materials || []).forEach((m) => {
      const clean = m.trim().toLowerCase();
      if (clean) baseMats.add(clean);
    });
  });

  // Also offer quick root material keywords when present (e.g. leather, cotton, rubber)
  const quickRoots = ["leather", "cotton", "suede", "rubber", "silk", "wool", "cashmere", "linen"];
  quickRoots.forEach((root) => {
    if (
      Array.from(baseMats).some((m) => m.includes(root)) &&
      !baseMats.has(root)
    ) {
      baseMats.add(root);
    }
  });

  const ordered = ["all", ...Array.from(baseMats).sort()];
  container.innerHTML = ordered
    .map(
      (mat) => `
      <button
        type="button"
        class="material-chip ${selectedMaterialFilter === mat ? "active" : ""}"
        data-mat-filter="${escapeHtml(mat)}"
      >
        ${mat === "all" ? "All Materials" : escapeHtml(mat)}
      </button>
    `
    )
    .join("");

  container.querySelectorAll("[data-mat-filter]").forEach((btn) => {
    btn.addEventListener("click", () => {
      selectedMaterialFilter = btn.getAttribute("data-mat-filter") || "all";
      renderAll();
      const filtered = getFilteredProducts();
      if (filtered.length > 0 && !filtered.some((x) => x.idx === currentProductIndex)) {
        loadProduct(filtered[0].idx);
        renderProductTabs();
      }
    });
  });
}

function renderAll() {
  updateTopMetrics();
  renderMaterialFilterChips();
  renderProductTabs();
  populateSandboxProductSelector();

  const filtered = getFilteredProducts();
  const countBadge = document.getElementById("searchCountBadge");
  if (countBadge) {
    countBadge.textContent = `Showing ${filtered.length} of ${productsState.length} products`;
  }

  const clearBtn = document.getElementById("btnClearSearch");
  if (clearBtn) {
    clearBtn.style.display =
      searchQuery.trim() || selectedMaterialFilter !== "all" ? "inline-flex" : "none";
  }

  if (filtered.length > 0) {
    const targetIdx = filtered.some((x) => x.idx === currentProductIndex)
      ? currentProductIndex
      : filtered[0].idx;
    loadProduct(targetIdx);
  }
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
  document.getElementById("statPassRateSub").textContent = `${failedChecks} compliance error${failedChecks === 1 ? "" : "s"} · View QA`;
  document.getElementById("statChecksPassed").textContent = `${passedChecks} / ${totalChecks}`;

  const compEl = document.getElementById("statCompliance");
  const compSub = document.getElementById("statComplianceSub");
  compEl.textContent = allReady ? "READY" : "REVIEW";
  compEl.style.color = allReady ? "var(--success)" : "var(--warning)";
  compSub.textContent = allReady ? "Click to re-verify all" : `${failedChecks} check(s) flagged`;
}

function renderProductTabs() {
  const container = document.getElementById("productTabs");
  container.innerHTML = "";

  const filtered = getFilteredProducts();
  if (filtered.length === 0) {
    container.innerHTML = `
      <div style="display:flex; align-items:center; gap:10px; font-size:0.84rem; color:var(--text-muted);">
        <span>No products matched that material/search filter.</span>
        <button type="button" class="btn btn-secondary btn-sm" id="btnResetNoMatch">Reset Search</button>
      </div>
    `;
    document.getElementById("btnResetNoMatch")?.addEventListener("click", () => {
      searchQuery = "";
      selectedMaterialFilter = "all";
      const inp = document.getElementById("materialSearchInput");
      if (inp) inp.value = "";
      renderAll();
    });
    return;
  }

  filtered.forEach(({ prod, idx }) => {
    const btn = document.createElement("button");
    btn.type = "button";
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

function loadSnippetIntoSandbox(text) {
  const input = document.getElementById("sandboxInput");
  const select = document.getElementById("sandboxProductSelect");
  const current = productsState[currentProductIndex];
  if (select && current) {
    select.value = current.id;
  }
  if (input) {
    input.value = text;
    input.dispatchEvent(new Event("input"));
    document.getElementById("sandboxSection")?.scrollIntoView({ behavior: "smooth", block: "center" });
  }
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

  const matContainer = document.getElementById("productMaterialsPills");
  matContainer.innerHTML = (p.materials || [])
    .map((m) => `<button type="button" class="pill pill-btn" data-fact-snippet="${escapeHtml(m)}">${escapeHtml(m)}</button>`)
    .join("");

  const colContainer = document.getElementById("productColorsPills");
  colContainer.innerHTML = (p.colors || [])
    .map((c) => `<button type="button" class="pill pill-btn" data-fact-snippet="${escapeHtml(c)}">${escapeHtml(c)}</button>`)
    .join("");

  const featContainer = document.getElementById("productFeaturesList");
  featContainer.innerHTML = (p.features || [])
    .map(
      (f) => `
    <li>
      <button type="button" class="feature-btn" data-fact-snippet="${escapeHtml(f)}">
        <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2">
          <polyline points="20 6 9 17 4 12"></polyline>
        </svg>
        <span>${escapeHtml(f)}</span>
      </button>
    </li>
  `
    )
    .join("");

  document.querySelectorAll("[data-fact-snippet]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const val = btn.getAttribute("data-fact-snippet");
      loadSnippetIntoSandbox(`Featuring ${val}, the ${p.name} is priced at $${p.price_usd} for everyday style.`);
      showToast(`Testing "${val}" against ${p.name} facts`);
    });
  });

  const aiBadge = document.getElementById("aiModeBadge");
  if (aiBadge) {
    aiBadge.textContent = p.provider ? `Merchandising Copy (${p.provider})` : "Merchandising Copy";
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
          <div class="btn-inline-group">
            <button type="button" class="copy-btn" data-sandbox-idx="${i}" data-sandbox-type="caption">Test</button>
            <button type="button" class="copy-btn" data-copy-idx="${i}" data-copy-type="caption">
              <svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2">
                <rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect>
                <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path>
              </svg>
              Copy
            </button>
          </div>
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
        <div class="btn-inline-group">
          <button type="button" class="copy-btn" data-sandbox-idx="${i}" data-sandbox-type="ad">Test</button>
          <button type="button" class="copy-btn" data-copy-idx="${i}" data-copy-type="ad">
            <svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2">
              <rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect>
              <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path>
            </svg>
            Copy
          </button>
        </div>
      </div>
      <p class="caption-text">${escapeHtml(ad)}</p>
    </div>
  `
    )
    .join("");

  document.querySelectorAll("[data-copy-type]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const idx = Number(btn.getAttribute("data-copy-idx"));
      const kind = btn.getAttribute("data-copy-type");
      const text = kind === "caption" ? p.content.captions[idx] : p.content.ad_concepts[idx];
      if (text) copyText(text, btn);
    });
  });

  document.querySelectorAll("[data-sandbox-type]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const idx = Number(btn.getAttribute("data-sandbox-idx"));
      const kind = btn.getAttribute("data-sandbox-type");
      const text = kind === "caption" ? p.content.captions[idx] : p.content.ad_concepts[idx];
      if (text) {
        loadSnippetIntoSandbox(text);
        showToast("Loaded snippet into Live Compliance Sandbox");
      }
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

  // QA Checks (every row is a clickable button)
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
    <button type="button" class="qa-item qa-item-btn" data-qa-check="${escapeHtml(c.check)}">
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
    </button>
  `
    )
    .join("");

  document.querySelectorAll("[data-qa-check]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const checkName = btn.getAttribute("data-qa-check");
      handleQaItemClick(checkName, p);
    });
  });
}

function handleQaItemClick(checkName, product) {
  if (checkName === "banned_phrases") {
    loadSnippetIntoSandbox(`The ${product.name} is guaranteed to be 100% life-changing for daily wear.`);
    showToast("Loaded a banned-phrase test in the Sandbox");
  } else if (checkName === "trademark_risk") {
    loadSnippetIntoSandbox(`Styled like Gucci and Prada, the ${product.name} pairs well with everyday outfits.`);
    showToast("Loaded a trademark test in the Sandbox");
  } else if (checkName === "material_accuracy") {
    const fakeMat = (product.materials || []).includes("silk") ? "leather" : "silk";
    loadSnippetIntoSandbox(`Crafted with ${fakeMat} accents, the ${product.name} is built for everyday use.`);
    showToast("Loaded an unverified-material test in the Sandbox");
  } else if (checkName === "numbers_match_facts") {
    loadSnippetIntoSandbox(`Now available for $999 with a 24-month warranty, the ${product.name} elevates your wardrobe.`);
    showToast("Loaded an unverified-number test in the Sandbox");
  } else if (checkName === "description_length") {
    loadSnippetIntoSandbox(product.content?.description || "");
    showToast("Loaded description word-count check in the Sandbox");
  } else {
    document.getElementById("brandRulesModal")?.classList.add("active");
    showToast(`Opened Brand Rules for "${checkName.replace(/_/g, " ")}"`);
  }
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

  document.getElementById("testDescSandboxBtn")?.addEventListener("click", () => {
    const text = document.getElementById("descText").textContent;
    loadSnippetIntoSandbox(text);
    showToast("Loaded description into Live Compliance Sandbox");
  });

  document.getElementById("productIdDisplay")?.addEventListener("click", function () {
    const idText = this.textContent.replace(/^#/, "");
    copyText(idText);
  });

  document.getElementById("productPriceDisplay")?.addEventListener("click", () => {
    const p = productsState[currentProductIndex];
    if (p) {
      loadSnippetIntoSandbox(`The ${p.name} is priced at $${p.price_usd}.`);
      showToast(`Testing $${p.price_usd} in Live Compliance Sandbox`);
    }
  });

  document.getElementById("productCategoryBadge")?.addEventListener("click", () => {
    const p = productsState[currentProductIndex];
    if (p) showToast(`Category: ${p.category} (${p.name})`);
  });

  document.getElementById("btnShowWordRule")?.addEventListener("click", () => {
    document.getElementById("brandRulesModal")?.classList.add("active");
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

function initImageModal() {
  const modal = document.getElementById("imagePreviewModal");
  const closeBtn = document.getElementById("closeImageModalBtn");

  const openPreview = () => {
    const p = productsState[currentProductIndex];
    if (!p) return;
    document.getElementById("imagePreviewTitle").textContent = `${p.name} — Studio Visual`;
    document.getElementById("lightboxImg").src = p.image;
    document.getElementById("lightboxPrompt").textContent = `Prompt: ${p.content?.image_prompt || ""}`;
    modal?.classList.add("active");
  };

  document.getElementById("btnPreviewHeroImg")?.addEventListener("click", openPreview);
  document.getElementById("promptImgBtn")?.addEventListener("click", openPreview);
  document.getElementById("btnZoomPromptImg")?.addEventListener("click", openPreview);

  closeBtn?.addEventListener("click", () => modal?.classList.remove("active"));
  modal?.addEventListener("click", (e) => {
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

async function regenerateSingleOrAll(productId = null) {
  if (apiAvailable) {
    try {
      const res = await fetch("/api/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(productId ? { product_id: productId } : {}),
      });
      if (res.ok) {
        const data = await res.json();
        if (productId && data.products?.[0]) {
          productsState[currentProductIndex] = normalizeProductRecord(data.products[0]);
        } else if (Array.isArray(data.products)) {
          productsState = data.products.map(normalizeProductRecord);
        }
        renderAll();
        showToast(
          productId
            ? `Regenerated & verified (${data.provider})`
            : `Re-verified all ${productsState.length} products (${data.provider})`
        );
        return;
      }
    } catch {
      // Fallback below
    }
  }

  if (productId) {
    const p = productsState[currentProductIndex];
    p.content = buildClientDryRunContent(p);
    productsState[currentProductIndex] = normalizeProductRecord(p);
    showToast(`Re-evaluated ${p.name} against all 8 QA rules`);
  } else {
    productsState = productsState.map((p) => {
      p.content = buildClientDryRunContent(p);
      return normalizeProductRecord(p);
    });
    showToast(`Re-verified all ${productsState.length} products`);
  }
  renderAll();
}

function initActions() {
  document.getElementById("btnBrandHome")?.addEventListener("click", () => {
    currentProductIndex = 0;
    renderAll();
    window.scrollTo({ top: 0, behavior: "smooth" });
    showToast("Aurelia Commerce AI Studio ready");
  });

  document.getElementById("btnRegenerateProduct")?.addEventListener("click", () => {
    const p = productsState[currentProductIndex];
    if (p) regenerateSingleOrAll(p.id);
  });

  document.getElementById("btnRunAll")?.addEventListener("click", () => regenerateSingleOrAll(null));
  document.getElementById("cardComplianceStatus")?.addEventListener("click", () => regenerateSingleOrAll(null));

  document.getElementById("cardTotalProducts")?.addEventListener("click", () => {
    document.getElementById("addProductModal")?.classList.add("active");
  });

  document.getElementById("cardPassRate")?.addEventListener("click", () => {
    document.getElementById("qaMatrixSection")?.scrollIntoView({ behavior: "smooth", block: "center" });
  });

  document.getElementById("cardQualityChecks")?.addEventListener("click", () => {
    document.getElementById("brandRulesModal")?.classList.add("active");
  });

  document.getElementById("aiModeBadge")?.addEventListener("click", () => {
    const p = productsState[currentProductIndex];
    if (p) regenerateSingleOrAll(p.id);
  });

  document.getElementById("qaPanelBadge")?.addEventListener("click", () => {
    const p = productsState[currentProductIndex];
    if (p) {
      productsState[currentProductIndex] = normalizeProductRecord({ ...p, checks: undefined });
      renderAll();
      showToast(`Re-ran 8-point QA on ${p.name}`);
    }
  });

  document.getElementById("pipelineStatusBadge")?.addEventListener("click", async () => {
    if (window.location.protocol !== "file:") {
      try {
        const res = await fetch("/api/health");
        if (res.ok) {
          const data = await res.json();
          showToast(`Backend healthy (${data.active_provider})`);
          return;
        }
      } catch {
        // ignore
      }
    }
    showToast("Running in Standalone QA Mode");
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
    a.download = "aurelia-commerce-qa-report.json";
    a.click();
    URL.revokeObjectURL(url);
    showToast("Exported QA compliance report (JSON)");
  });

  document.getElementById("btnExportMarkdown")?.addEventListener("click", () => {
    const lines = [
      "# Aurelia Commerce AI — QA Summary Report",
      "",
      "| Product ID | Name | Passed | Failed | Status |",
      "|---|---|---|---|---|",
      ...productsState.map((p) => {
        const passed = p.checks.filter((c) => c.passed).length;
        const failed = p.checks.length - passed;
        return `| ${p.id} | ${p.name} | ${passed} | ${failed} | ${failed === 0 ? "READY" : "REVIEW"} |`;
      }),
    ];
    const blob = new Blob([lines.join("\n") + "\n"], { type: "text/markdown" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "aurelia-commerce-qa-summary.md";
    a.click();
    URL.revokeObjectURL(url);
    showToast("Exported QA summary (Markdown)");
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
      results.innerHTML = `<div style="font-size: 0.85rem; color: var(--text-dim);">Live results will appear as you type or click a preset...</div>`;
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

  document.getElementById("presetPassBtn")?.addEventListener("click", () => {
    const p = productsState.find((x) => x.id === select?.value) || productsState[currentProductIndex];
    if (p?.content?.description) {
      input.value = p.content.description;
      runSandbox();
      showToast("Loaded compliant description");
    }
  });

  document.getElementById("presetBannedBtn")?.addEventListener("click", () => {
    const p = productsState.find((x) => x.id === select?.value) || productsState[currentProductIndex];
    input.value = `The ${p?.name || "product"} is guaranteed to be 100% life-changing and the best in the world for every occasion.`;
    runSandbox();
  });

  document.getElementById("presetTrademarkBtn")?.addEventListener("click", () => {
    const p = productsState.find((x) => x.id === select?.value) || productsState[currentProductIndex];
    input.value = `Inspired by Gucci and Prada runway classics, the ${p?.name || "product"} brings effortless polish to daily wear.`;
    runSandbox();
  });

  document.getElementById("presetMaterialBtn")?.addEventListener("click", () => {
    const p = productsState.find((x) => x.id === select?.value) || productsState[currentProductIndex];
    const fakeMat = (p?.materials || []).includes("silk") ? "leather" : "silk";
    input.value = `Made with ${fakeMat} detailing and priced at $999 for a 30-day seasonal release, the ${p?.name || "product"} stands out.`;
    runSandbox();
  });

  document.getElementById("presetClearBtn")?.addEventListener("click", () => {
    input.value = "";
    runSandbox();
  });
}

// Material Search & Filtering
function initMaterialSearch() {
  const input = document.getElementById("materialSearchInput");
  const clearBtn = document.getElementById("btnClearSearch");

  input?.addEventListener("input", () => {
    searchQuery = input.value;
    renderAll();
  });

  clearBtn?.addEventListener("click", () => {
    searchQuery = "";
    selectedMaterialFilter = "all";
    if (input) input.value = "";
    renderAll();
    showToast("Cleared material & search filters");
  });
}

function selectProductById(productId) {
  const idx = productsState.findIndex((p) => p.id === productId);
  if (idx === -1) return;
  searchQuery = "";
  selectedMaterialFilter = "all";
  const searchInp = document.getElementById("materialSearchInput");
  if (searchInp) searchInp.value = "";
  currentProductIndex = idx;
  renderAll();
  showToast(`Viewing ${productsState[idx].name}`);
}

function answerCustomerEnquiryClient(message) {
  const q = message.toLowerCase().trim();
  const active = productsState[currentProductIndex] || productsState[0];
  const capMatch = q.match(/(?:under|below|less than|<)\s*\$?\s*(\d+)/);
  if (capMatch) {
    const cap = Number(capMatch[1]);
    const under = productsState.filter((p) => Number(p.price_usd) <= cap);
    return {
      reply: under.length
        ? `Items at or under $${cap}: ${under.map((p) => `${p.name} ($${p.price_usd})`).join(", ")}.`
        : `No items are under $${cap}.`,
      matched_products: under,
      suggested_prompts: ["Which items use silk or suede?", "Does the tote fit a 13-inch laptop?"],
      provider: "standalone-concierge",
    };
  }

  const mats = BRAND_RULES.materials_vocab.filter((m) =>
    new RegExp(`\\b${escapeRegExp(m)}\\b`, "i").test(q)
  );
  if (mats.length) {
    const matches = productsState.filter((p) =>
      mats.some((m) => (p.materials || []).some((pm) => pm.toLowerCase().includes(m)))
    );
    return {
      reply: matches.length
        ? `Products featuring ${mats.join(", ")}: ${matches.map((p) => `${p.name} ($${p.price_usd} — ${(p.materials || []).join(", ")})`).join("; ")}.`
        : `No current catalog items use ${mats.join(", ")}.`,
      matched_products: matches,
      suggested_prompts: ["Show items under $100", "What is your quality policy?"],
      provider: "standalone-concierge",
    };
  }

  const matched = productsState.filter((p) => {
    const blob = [p.id, p.name, p.category, ...(p.materials || []), ...(p.colors || []), ...(p.features || [])]
      .join(" ")
      .toLowerCase();
    return q.split(/\s+/).some((tok) => tok.length >= 3 && blob.includes(tok));
  });
  const target = matched[0] || active;
  return {
    reply: target
      ? `${target.name} (#${target.id}) is $${target.price_usd}. Materials: ${(target.materials || []).join(", ")}. Colors: ${(target.colors || []).join(", ")}. Specs: ${(target.features || []).join(", ")}.`
      : "Ask about any product's materials, sizing, colors, or price.",
    matched_products: matched.length ? matched.slice(0, 3) : target ? [target] : [],
    suggested_prompts: ["Show items under $100", "Which products use silk?"],
    provider: "standalone-concierge",
  };
}

// Ctrl+I Customer AI Assistant
function initAiAssistant() {
  const modal = document.getElementById("aiAssistantModal");
  const openBtn = document.getElementById("btnOpenAiCtrlI");
  const closeBtn = document.getElementById("closeAiModalBtn");
  const tabEnquiry = document.getElementById("aiTabEnquiry");
  const tabDraft = document.getElementById("aiTabDraft");
  const form = document.getElementById("aiAssistForm");
  const input = document.getElementById("aiAssistInput");
  const output = document.getElementById("aiAssistOutput");
  const sendToSandboxBtn = document.getElementById("aiSendToSandboxBtn");

  let aiMode = "assist";
  let lastResultText = "";

  const openModal = () => {
    modal?.classList.add("active");
    setTimeout(() => input?.focus(), 60);
  };

  const setMode = (mode) => {
    aiMode = mode;
    tabEnquiry?.classList.toggle("active", mode === "assist");
    tabDraft?.classList.toggle("active", mode === "draft");
    if (input) {
      input.placeholder =
        mode === "draft"
          ? "Describe the compliant product copy or announcement you want Aurelia AI to draft..."
          : "Ask a customer enquiry (materials, laptop fit, pricing, care, policies)...";
    }
  };

  openBtn?.addEventListener("click", openModal);
  closeBtn?.addEventListener("click", () => modal?.classList.remove("active"));
  modal?.addEventListener("click", (e) => {
    if (e.target === modal) modal.classList.remove("active");
  });

  tabEnquiry?.addEventListener("click", () => setMode("assist"));
  tabDraft?.addEventListener("click", () => setMode("draft"));

  // Global Ctrl+I (or Cmd+I) shortcut opens Customer AI option
  document.addEventListener("keydown", (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "i") {
      e.preventDefault();
      if (modal?.classList.contains("active")) {
        modal.classList.remove("active");
      } else {
        openModal();
      }
    } else if (e.key === "Escape" && modal?.classList.contains("active")) {
      modal.classList.remove("active");
    }
  });

  const runAssist = async (promptText) => {
    const prompt = promptText.trim();
    if (!prompt || !output) return;
    const active = productsState[currentProductIndex];
    output.innerHTML = `<div style="color:var(--text-muted);">Thinking...</div>`;
    if (sendToSandboxBtn) sendToSandboxBtn.style.display = "none";

    let data = null;
    if (apiAvailable) {
      try {
        const res = await fetch("/api/ai-assist", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            prompt,
            product_id: active?.id,
            mode: aiMode,
          }),
        });
        if (res.ok) data = await res.json();
      } catch {
        data = null;
      }
    }

    if (!data) {
      if (aiMode === "draft" && active) {
        const draft = buildClientDryRunContent(active).description;
        data = {
          mode: "draft",
          result_text: draft,
          provider: "standalone-ai",
        };
      } else {
        const ans = answerCustomerEnquiryClient(prompt);
        data = {
          mode: "enquiry",
          result_text: ans.reply,
          matched_products: ans.matched_products,
          provider: ans.provider,
        };
      }
    }

    lastResultText = data.result_text || "";
    const matchedHtml = (data.matched_products || [])
      .map(
        (mp) =>
          `<button type="button" class="pill pill-btn ai-jump-prod" data-jump-id="${escapeHtml(mp.id)}">${escapeHtml(mp.name)} ($${escapeHtml(mp.price_usd)})</button>`
      )
      .join("");

    output.innerHTML = `
      <div style="display:flex; justify-content:space-between; align-items:center;">
        <strong style="color:var(--accent-primary-light); font-size:0.78rem; text-transform:uppercase;">Aurelia AI (${escapeHtml(data.provider || "ready")})</strong>
        <button type="button" class="copy-btn" id="aiCopyOutputBtn">Copy</button>
      </div>
      <div>${escapeHtml(lastResultText)}</div>
      ${matchedHtml ? `<div class="bot-product-links">${matchedHtml}</div>` : ""}
    `;

    document.getElementById("aiCopyOutputBtn")?.addEventListener("click", function () {
      copyText(lastResultText, this);
    });
    output.querySelectorAll("[data-jump-id]").forEach((btn) => {
      btn.addEventListener("click", () => {
        selectProductById(btn.getAttribute("data-jump-id"));
        modal?.classList.remove("active");
      });
    });

    if (sendToSandboxBtn && lastResultText) {
      sendToSandboxBtn.style.display = "inline-flex";
    }
  };

  form?.addEventListener("submit", (e) => {
    e.preventDefault();
    runAssist(input?.value || "");
  });

  document.querySelectorAll(".ai-chip-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      const p = btn.getAttribute("data-ai-prompt") || "";
      if (p.toLowerCase().includes("draft")) setMode("draft");
      if (input) input.value = p;
      runAssist(p);
    });
  });

  sendToSandboxBtn?.addEventListener("click", () => {
    if (lastResultText) {
      modal?.classList.remove("active");
      loadSnippetIntoSandbox(lastResultText);
      showToast("Sent AI output to Live Compliance Sandbox");
    }
  });
}

// Floating Customer Enquiry Concierge Bot
function initCustomerBot() {
  const panel = document.getElementById("botPanel");
  const toggleBtn = document.getElementById("botToggleBtn");
  const closeBtn = document.getElementById("botCloseBtn");
  const form = document.getElementById("botForm");
  const input = document.getElementById("botInput");
  const messagesEl = document.getElementById("botMessages");

  const setOpen = (open) => {
    panel?.classList.toggle("open", open);
    panel?.setAttribute("aria-hidden", String(!open));
    if (open) setTimeout(() => input?.focus(), 60);
  };

  toggleBtn?.addEventListener("click", () => setOpen(!panel?.classList.contains("open")));
  closeBtn?.addEventListener("click", () => setOpen(false));

  const appendMsg = (role, htmlContent) => {
    if (!messagesEl) return;
    const div = document.createElement("div");
    div.className = `bot-msg ${role}`;
    div.innerHTML = htmlContent;
    messagesEl.appendChild(div);
    messagesEl.scrollTop = messagesEl.scrollHeight;
  };

  const askBot = async (question) => {
    const q = question.trim();
    if (!q) return;
    appendMsg("user", escapeHtml(q));

    const active = productsState[currentProductIndex];
    let resp = null;
    if (apiAvailable) {
      try {
        const res = await fetch("/api/chat", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ message: q, product_id: active?.id }),
        });
        if (res.ok) resp = await res.json();
      } catch {
        resp = null;
      }
    }
    if (!resp) {
      resp = answerCustomerEnquiryClient(q);
    }

    const links = (resp.matched_products || [])
      .map(
        (mp) =>
          `<button type="button" class="pill pill-btn" data-bot-jump="${escapeHtml(mp.id)}">${escapeHtml(mp.name)} ($${escapeHtml(mp.price_usd)})</button>`
      )
      .join("");

    appendMsg(
      "assistant",
      `<div>${escapeHtml(resp.reply)}</div>${links ? `<div class="bot-product-links">${links}</div>` : ""}`
    );

    messagesEl?.querySelectorAll("[data-bot-jump]").forEach((btn) => {
      if (btn.getAttribute("data-bound")) return;
      btn.setAttribute("data-bound", "1");
      btn.addEventListener("click", () => {
        selectProductById(btn.getAttribute("data-bot-jump"));
      });
    });
  };

  form?.addEventListener("submit", (e) => {
    e.preventDefault();
    const val = input?.value || "";
    if (input) input.value = "";
    askBot(val);
  });

  document.querySelectorAll(".bot-quick-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      const q = btn.getAttribute("data-bot-q") || "";
      askBot(q);
    });
  });
}

// Storefront, SEO, Readability, Local Ollama & Webhook Plugins Hub
const DEFAULT_PLUGINS = [
  { id: "seo_schema", name: "Schema.org JSON-LD & SEO", category: "SEO & Discovery", version: "1.2.0", enabled: true, description: "Generates valid Google Rich Results JSON-LD Product markup and meta tags from verified catalog facts." },
  { id: "shopify_csv", name: "Shopify Catalog Exporter", category: "Storefront Sync", version: "1.1.0", enabled: true, description: "Produces RFC-4180 Shopify Admin import CSV rows with HTML body, tags, pricing, and SEO metadata." },
  { id: "readability_audit", name: "Editorial Readability Scorer", category: "Quality Assurance", version: "1.0.4", enabled: true, description: "Computes Flesch Reading Ease, sentence cadence, and editorial clarity metrics on product copy." },
  { id: "local_ollama", name: "Local Ollama Inference", category: "Model Runtime", version: "1.0.0", enabled: true, description: "Connects to on-premise Ollama (127.0.0.1:11434) for zero-egress private copy generation." },
  { id: "webhook_alert", name: "Compliance Webhook Notifier", category: "Operations", version: "1.0.2", enabled: true, description: "Formats and dispatches Slack/HTTP compliance sign-off payloads when QA completes." },
];

let pluginsState = [...DEFAULT_PLUGINS];
let lastPluginTextOutput = "";
let lastPluginDownload = null;

async function initPluginsHub() {
  document.getElementById("btnJumpPlugins")?.addEventListener("click", () => {
    document.getElementById("pluginsSection")?.scrollIntoView({ behavior: "smooth", block: "start" });
  });

  document.getElementById("btnExportShopifyAll")?.addEventListener("click", () => {
    runPluginAction("shopify_csv", true);
  });

  document.getElementById("btnCopyPluginOutput")?.addEventListener("click", function () {
    if (lastPluginTextOutput) copyText(lastPluginTextOutput, this);
  });

  document.getElementById("btnDownloadPluginOutput")?.addEventListener("click", () => {
    if (!lastPluginDownload) return;
    const blob = new Blob([lastPluginDownload.content], { type: lastPluginDownload.mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = lastPluginDownload.filename;
    a.click();
    URL.revokeObjectURL(url);
    showToast(`Downloaded ${lastPluginDownload.filename}`);
  });

  if (window.location.protocol !== "file:") {
    try {
      const res = await fetch("/api/plugins");
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data.plugins)) pluginsState = data.plugins;
      }
    } catch {
      // keep default plugins
    }
  }
  renderPluginsGrid();
}

function renderPluginsGrid() {
  const grid = document.getElementById("pluginsGrid");
  const countBadge = document.getElementById("headerPluginsCount");
  if (countBadge) {
    countBadge.textContent = String(pluginsState.filter((p) => p.enabled).length);
  }
  if (!grid) return;

  grid.innerHTML = pluginsState
    .map(
      (pl) => `
      <div class="plugin-card">
        <div class="plugin-card-top">
          <div>
            <div class="plugin-title">${escapeHtml(pl.name)}</div>
            <div class="plugin-meta">${escapeHtml(pl.category)} · v${escapeHtml(pl.version)}</div>
          </div>
          <button
            type="button"
            class="pill pill-btn"
            data-plugin-toggle="${escapeHtml(pl.id)}"
            style="font-size:0.7rem; ${pl.enabled ? "color:var(--success); border-color:var(--border-success);" : "color:var(--text-dim);"}"
          >
            ${pl.enabled ? "ACTIVE" : "DISABLED"}
          </button>
        </div>
        <p class="plugin-desc">${escapeHtml(pl.description)}</p>
        <div class="plugin-actions">
          <span style="font-size:0.72rem; color:var(--text-dim); font-family:var(--font-mono);">${escapeHtml(pl.id)}</span>
          <button
            type="button"
            class="btn btn-secondary btn-sm"
            data-plugin-run="${escapeHtml(pl.id)}"
            ${pl.enabled ? "" : "disabled"}
          >
            Run Plugin
          </button>
        </div>
      </div>
    `
    )
    .join("");

  grid.querySelectorAll("[data-plugin-toggle]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const id = btn.getAttribute("data-plugin-toggle");
      if (apiAvailable) {
        try {
          const res = await fetch(`/api/plugins/${id}/toggle`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({}),
          });
          if (res.ok) {
            const data = await res.json();
            pluginsState = data.plugins;
            renderPluginsGrid();
            showToast(`${data.plugin.name}: ${data.plugin.enabled ? "Enabled" : "Disabled"}`);
            return;
          }
        } catch {
          // fallback below
        }
      }
      pluginsState = pluginsState.map((p) => (p.id === id ? { ...p, enabled: !p.enabled } : p));
      renderPluginsGrid();
    });
  });

  grid.querySelectorAll("[data-plugin-run]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const id = btn.getAttribute("data-plugin-run");
      runPluginAction(id, false);
    });
  });
}

async function runPluginAction(pluginId, allProducts = false) {
  const active = productsState[currentProductIndex];
  if (!active) return;

  let result = null;
  if (apiAvailable) {
    try {
      const res = await fetch(`/api/plugins/${pluginId}/run`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ product_id: active.id, all_products: allProducts }),
      });
      if (res.ok) {
        result = await res.json();
      } else {
        const err = await res.json().catch(() => ({}));
        showToast(err.detail || "Plugin failed");
        return;
      }
    } catch {
      result = null;
    }
  }

  if (!result) {
    // Client-side fallback when opened statically via file://
    if (pluginId === "seo_schema") {
      const ld = {
        "@context": "https://schema.org",
        "@type": "Product",
        sku: active.id,
        name: active.name,
        brand: { "@type": "Brand", name: BRAND_RULES.brand_name },
        material: (active.materials || []).join(", "),
        description: active.content?.description || "",
        offers: { "@type": "Offer", priceCurrency: "USD", price: String(active.price_usd) },
      };
      result = { plugin: { name: "Schema.org JSON-LD & SEO" }, output: { script_tag: `<script type="application/ld+json">\n${JSON.stringify(ld, null, 2)}\n</script>` } };
    } else if (pluginId === "shopify_csv") {
      const rows = (allProducts ? productsState : [active]).map((p) =>
        `"${p.id}","${p.name}","<p>${(p.content?.description || "").replace(/"/g, '""')}</p>","${BRAND_RULES.brand_name}","${p.category}","${p.price_usd}"`
      );
      result = {
        plugin: { name: "Shopify Catalog Exporter" },
        output: {
          filename: "aurelia-shopify-catalog.csv",
          csv_content: `Handle,Title,Body (HTML),Vendor,Type,Variant Price\n${rows.join("\n")}\n`,
        },
      };
    } else {
      result = { plugin: { name: pluginId }, output: { product_id: active.id, status: "Executed in standalone mode" } };
    }
  }

  const box = document.getElementById("pluginOutputBox");
  const titleEl = document.getElementById("pluginOutputTitle");
  const contentEl = document.getElementById("pluginOutputContent");
  const dlBtn = document.getElementById("btnDownloadPluginOutput");

  if (!box || !contentEl) return;
  box.style.display = "block";
  titleEl.textContent = `${result.plugin?.name || pluginId} — ${allProducts ? "Full Catalog" : active.name}`;

  const out = result.output || {};
  lastPluginDownload = null;
  if (dlBtn) dlBtn.style.display = "none";

  if (pluginId === "shopify_csv" && out.csv_content) {
    lastPluginTextOutput = out.csv_content;
    lastPluginDownload = {
      filename: out.filename || "aurelia-shopify-catalog.csv",
      content: out.csv_content,
      mime: "text/csv",
    };
    if (dlBtn) dlBtn.style.display = "inline-flex";
    contentEl.innerHTML = `<pre class="plugin-code-pre">${escapeHtml(out.csv_content)}</pre>`;
  } else if (pluginId === "seo_schema" && out.script_tag) {
    lastPluginTextOutput = out.script_tag;
    lastPluginDownload = {
      filename: `${active.id}-schema.json`,
      content: JSON.stringify(out.json_ld || out, null, 2),
      mime: "application/json",
    };
    if (dlBtn) dlBtn.style.display = "inline-flex";
    contentEl.innerHTML = `<pre class="plugin-code-pre">${escapeHtml(out.script_tag)}</pre>`;
  } else {
    lastPluginTextOutput = JSON.stringify(out, null, 2);
    contentEl.innerHTML = `<pre class="plugin-code-pre">${escapeHtml(lastPluginTextOutput)}</pre>`;
  }

  box.scrollIntoView({ behavior: "smooth", block: "nearest" });
  showToast(`Ran ${result.plugin?.name || pluginId}`);
}
