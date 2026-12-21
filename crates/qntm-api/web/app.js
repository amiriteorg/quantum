/* Quantum — Undernet search interface.
   Progressive, accessible vanilla JS: no build step, no tracking, no dependencies. */
(() => {
  "use strict";

  const scriptEl = document.querySelector('script[src*="assets/app.js"]');
  const baseUrl = new URL("../", scriptEl ? scriptEl.src : location.href);
  const PAGE_SIZE = 12;

  const KIND_META = {
    forum: { label: "Forum", icon: "forum" },
    wiki: { label: "Wiki", icon: "wiki" },
    zine: { label: "Zine", icon: "zine" },
    archive: { label: "Archive", icon: "archive" },
    "mailing-list": { label: "Mailing list", icon: "mail" },
    blog: { label: "Blog", icon: "blog" },
    other: { label: "Other", icon: "other" },
  };

  const FILTER_KEYS = ["kind", "source", "tag", "lang"];

  const ORBIT_LABELS = {
    occrp: "OCCRP",
    "global-initiative": "GI-TOC",
    icij: "ICIJ",
    unodc: "UNODC",
    "rust-forum": "Rust Forum",
    "archiveteam-wiki": "ArchiveTeam",
    "debian-lists": "Debian Lists",
    "python-forum": "Python Forum",
    "anarchist-library": "Anarchist Library",
    "stolen-sharpie": "Stolen Sharpie",
    "zine-library": "Zine Library",
    "openlibrary-subjects": "Open Library",
    "project-gutenberg": "Gutenberg",
    "standard-ebooks": "Standard Ebooks",
  };

  const state = {
    view: "home",
    query: "",
    kind: "",
    source: "",
    tag: "",
    lang: "",
    hits: [],
    total: 0,
    lastTookMs: null,
    loading: false,
    loadingMore: false,
    error: null,
    searchSeq: 0,
    abort: null,
    sources: [],
    facets: null,
    webStats: null,
    indexStats: null,
    shellLoaded: false,
    shellError: null,
    atlas: { loaded: false, loading: false },
  };

  const ATLAS_DOSSIERS = [
    { key: "scams", query: "scam" },
    { key: "counterfeits", query: "counterfeit" },
    { key: "pills", query: "opioid medicine" },
    { key: "organs", query: "surrogacy" },
    { key: "enablers", query: "money laundering shell companies" },
  ];

  const dom = {
    views: {
      home: document.getElementById("view-home"),
      results: document.getElementById("view-results"),
      atlas: document.getElementById("view-atlas"),
      sources: document.getElementById("view-sources"),
      about: document.getElementById("view-about"),
    },
    searchInput: document.getElementById("search-input"),
    searchForm: document.getElementById("search-form"),
    resultsSearchInput: document.getElementById("results-search-input"),
    resultsSearchForm: document.getElementById("results-search-form"),
    resultsTitle: document.getElementById("results-title"),
    resultsSummary: document.getElementById("results-summary"),
    resultsList: document.getElementById("results-list"),
    resultsEmpty: document.getElementById("results-empty"),
    resultsEmptyMessage: document.getElementById("results-empty-message"),
    resultsError: document.getElementById("results-error"),
    resultsErrorMessage: document.getElementById("results-error-message"),
    resultsLoading: document.getElementById("results-loading"),
    loadMore: document.getElementById("load-more"),
    loadMoreLabel: document.getElementById("load-more-label"),
    activeFilters: document.getElementById("active-filters"),
    kindFilters: document.getElementById("kind-filters"),
    sourceFilters: document.getElementById("source-filters"),
    tagFilters: document.getElementById("tag-filters"),
    langFilter: document.getElementById("filter-lang"),
    clearFilters: document.getElementById("clear-filters"),
    filters: document.getElementById("filters"),
    filtersToggle: document.getElementById("filters-toggle"),
    filtersToggleCount: document.getElementById("filters-toggle-count"),
    homeSourcesGrid: document.getElementById("home-sources-grid"),
    sourcesGrid: document.getElementById("sources-grid"),
    sourcesError: document.getElementById("sources-error"),
    sourcesErrorMessage: document.getElementById("sources-error-message"),
    themeToggle: document.getElementById("theme-toggle"),
    toast: document.getElementById("toast"),
    aboutVersion: document.getElementById("about-version"),
    themeMeta: document.querySelector('meta[name="theme-color"]'),
    atlasReporting: document.getElementById("atlas-reporting"),
    atlasTotal: document.getElementById("atlas-total"),
    atlasSources: document.getElementById("atlas-sources"),
    atlasBrowseAll: document.getElementById("atlas-browse-all"),
    orbitNodes: document.getElementById("orbit-nodes"),
    orbitStatus: document.getElementById("orbit-status"),
    orbitCaptionText: document.getElementById("orbit-caption-text"),
  };

  /* Small DOM helpers ---------------------------------------------------- */
  function el(tag, props = {}, children = []) {
    const node = document.createElement(tag);
    for (const [key, value] of Object.entries(props)) {
      if (value === null || value === undefined || value === false) continue;
      if (key === "class") node.className = value;
      else if (key === "text") node.textContent = value;
      else if (key === "dataset") Object.assign(node.dataset, value);
      else if (key === "on") {
        for (const [event, handler] of Object.entries(value)) node.addEventListener(event, handler);
      } else if (key === "attrs") {
        for (const [attr, attrValue] of Object.entries(value)) node.setAttribute(attr, attrValue);
      } else {
        node.setAttribute(key, value === true ? "" : value);
      }
    }
    const list = Array.isArray(children) ? children : [children];
    for (const child of list) {
      if (child === null || child === undefined || child === false) continue;
      node.append(child instanceof Node ? child : document.createTextNode(String(child)));
    }
    return node;
  }

  function icon(name, cls = "") {
    const ns = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(ns, "svg");
    svg.setAttribute("class", `icon ${cls}`.trim());
    svg.setAttribute("aria-hidden", "true");
    const use = document.createElementNS(ns, "use");
    use.setAttribute("href", `#icon-${name}`);
    svg.append(use);
    return svg;
  }

  function kindMeta(kind) {
    return KIND_META[kind] || KIND_META.other;
  }

  function kindBadge(kind) {
    const meta = kindMeta(kind);
    const safeKind = KIND_META[kind] ? kind : "other";
    return el("span", { class: `kind-badge kind-${safeKind}` }, [icon(meta.icon), meta.label]);
  }

  function formatNumber(value) {
    if (value === null || value === undefined || Number.isNaN(Number(value))) return "—";
    return new Intl.NumberFormat("en").format(Number(value));
  }

  function formatRelativeTime(epochSeconds) {
    if (!epochSeconds) return "—";
    const diff = Math.max(0, Date.now() / 1000 - Number(epochSeconds));
    if (diff < 60) return "just now";
    if (diff < 3600) return `${Math.floor(diff / 60)} min ago`;
    if (diff < 86400) return `${Math.floor(diff / 3600)} h ago`;
    if (diff < 86400 * 30) return `${Math.floor(diff / 86400)} d ago`;
    return new Date(Number(epochSeconds) * 1000).toLocaleDateString("en", {
      year: "numeric",
      month: "short",
      day: "numeric",
    });
  }

  function shortUrl(raw) {
    try {
      const url = new URL(raw);
      const path = url.pathname === "/" ? "" : url.pathname;
      return `${url.host}${path}${url.search || ""}`;
    } catch (_) {
      return raw || "";
    }
  }

  function shortSourceName(name) {
    const clean = String(name || "").replace(/\s+/g, " ").trim();
    if (clean.length <= 20) return clean;
    const beforeDash = clean.split(/\s+[—–-]\s+/)[0];
    if (beforeDash && beforeDash.length <= 14) return beforeDash;
    const words = clean.split(" ");
    let short = words[0];
    for (let i = 1; i < words.length; i += 1) {
      const next = `${short} ${words[i]}`;
      if (next.length > 19) break;
      short = next;
    }
    return short === clean ? clean : `${short}…`;
  }

  function orbitLabel(source) {
    return ORBIT_LABELS[source.id] || shortSourceName(source.name);
  }

  function sourceById(id) {
    return state.sources.find((source) => source.id === id) || null;
  }

  function sourceName(id) {
    const source = sourceById(id);
    return source ? source.name : id;
  }

  function facetCount(list, value) {
    if (!Array.isArray(list)) return null;
    const found = list.find((item) => item.value === value);
    return found ? found.count : 0;
  }

  function activeFilterCount() {
    return FILTER_KEYS.filter((key) => state[key]).length;
  }

  function showToast(message) {
    if (!dom.toast) return;
    dom.toast.textContent = message;
    dom.toast.classList.add("show");
    window.clearTimeout(showToast._timer);
    showToast._timer = window.setTimeout(() => dom.toast.classList.remove("show"), 2200);
  }

  /* API ------------------------------------------------------------------ */
  async function apiJson(path, options = {}) {
    const response = await fetch(new URL(path, baseUrl), {
      ...options,
      headers: { Accept: "application/json", ...(options.headers || {}) },
    });
    if (!response.ok) {
      let message = `Request failed (${response.status})`;
      try {
        const payload = await response.json();
        if (payload && typeof payload.error === "string") message = payload.error;
      } catch (_) {
        /* keep status message */
      }
      throw new Error(message);
    }
    return response.json();
  }

  /* Theme ---------------------------------------------------------------- */
  function initTheme() {
    const root = document.documentElement;
    if (root.dataset.theme !== "light" && root.dataset.theme !== "dark") root.dataset.theme = "dark";
    const sync = () => {
      const isLight = root.dataset.theme === "light";
      if (dom.themeToggle) {
        dom.themeToggle.setAttribute("aria-pressed", String(isLight));
        dom.themeToggle.setAttribute("aria-label", isLight ? "Switch to dark theme" : "Switch to light theme");
        dom.themeToggle.title = isLight ? "Switch to dark theme" : "Switch to light theme";
      }
      if (dom.themeMeta) dom.themeMeta.setAttribute("content", isLight ? "#ecedef" : "#070708");
    };
    sync();
    if (!dom.themeToggle) return;
    dom.themeToggle.addEventListener("click", () => {
      root.dataset.theme = root.dataset.theme === "light" ? "dark" : "light";
      try {
        localStorage.setItem("quantum-theme", root.dataset.theme);
      } catch (_) {
        /* private mode: theme simply doesn't persist */
      }
      sync();
    });
  }

  /* URL + navigation ----------------------------------------------------- */
  function urlForState() {
    const url = new URL(baseUrl);
    if (state.view === "sources") url.searchParams.set("view", "sources");
    if (state.view === "about") url.searchParams.set("view", "about");
    if (state.view === "atlas") url.searchParams.set("view", "atlas");
    if (state.view === "results") {
      if (state.query.trim()) url.searchParams.set("q", state.query.trim());
      for (const key of FILTER_KEYS) {
        if (state[key]) url.searchParams.set(key, state[key]);
      }
    }
    return url;
  }

  function syncUrl(mode = "replace") {
    const url = urlForState();
    const href = `${url.pathname}${url.search}`;
    try {
      if (mode === "push") history.pushState(null, "", href);
      else history.replaceState(null, "", href);
    } catch (_) {
      /* history can be restricted in embedded contexts; search still works */
    }
  }

  function readLocation() {
    const params = new URLSearchParams(location.search);
    const viewParam = params.get("view");
    const query = (params.get("q") || "").trim();
    state.query = query;
    state.kind = params.get("kind") || "";
    state.source = params.get("source") || "";
    state.tag = params.get("tag") || "";
    state.lang = params.get("lang") || "";
    if (viewParam === "sources" || viewParam === "about" || viewParam === "atlas") {
      state.view = viewParam;
    } else if (query || FILTER_KEYS.some((key) => state[key])) {
      state.view = "results";
    } else {
      state.view = "home";
    }
    if (dom.searchInput) dom.searchInput.value = query;
    if (dom.resultsSearchInput) dom.resultsSearchInput.value = query;
  }

  function setActiveNav() {
    document.querySelectorAll("[data-route]").forEach((link) => {
      const route = link.dataset.route;
      if (route === state.view) link.setAttribute("aria-current", "page");
      else link.removeAttribute("aria-current");
    });
  }

  function setPageTitle() {
    if (state.view === "results") {
      document.title = state.query ? `${state.query} — Quantum` : "Browsing the index — Quantum";
    } else if (state.view === "atlas") {
      document.title = "The Underworld Atlas — Quantum";
    } else if (state.view === "sources") {
      document.title = "Sources — Quantum";
    } else if (state.view === "about") {
      document.title = "Method — Quantum";
    } else {
      document.title = "Quantum — The Undernet, illuminated";
    }
  }

  function showView(options = {}) {
    const { focus = false } = options;
    for (const [name, node] of Object.entries(dom.views)) {
      if (node) node.hidden = name !== state.view;
    }
    setActiveNav();
    setPageTitle();
    if (state.view === "sources") renderSourcesView();
    if (state.view === "atlas") loadAtlasData();
    if (state.view === "about" && dom.aboutVersion) dom.aboutVersion.textContent = state.webStats?.version || "0.1.0";
    if (state.view === "results") syncSearchInputs();
    if (focus) {
      const target =
        state.view === "results"
          ? dom.resultsTitle
          : state.view === "sources"
            ? document.getElementById("sources-title")
            : state.view === "about"
              ? document.getElementById("about-title")
              : state.view === "atlas"
                ? document.getElementById("atlas-title")
                : dom.searchInput;
      if (target) target.focus({ preventScroll: true });
    }
  }

  function syncSearchInputs() {
    if (dom.searchInput && dom.searchInput.value !== state.query) dom.searchInput.value = state.query;
    if (dom.resultsSearchInput && dom.resultsSearchInput.value !== state.query) dom.resultsSearchInput.value = state.query;
  }

  function navigateTo(route, options = {}) {
    if (route === "home") {
      state.query = "";
      state.kind = "";
      state.source = "";
      state.tag = "";
      state.lang = "";
      state.hits = [];
      state.total = 0;
      state.error = null;
      state.view = "home";
      syncSearchInputs();
      closeFiltersDrawer();
      syncUrl("push");
      showView({ focus: options.focus === true });
      window.scrollTo({ top: 0, behavior: "auto" });
      return;
    }
    state.view = route;
    closeFiltersDrawer();
    syncUrl("push");
    showView({ focus: options.focus !== false });
    window.scrollTo({ top: 0, behavior: "auto" });
    if (route === "sources" && !state.shellLoaded && !state.shellError) loadShellData();
  }

  function openResults({ query, kind, source, tag, lang, push = true, focus = false }) {
    if (query !== undefined) state.query = query.trim();
    if (kind !== undefined) state.kind = kind;
    if (source !== undefined) state.source = source;
    if (tag !== undefined) state.tag = tag;
    if (lang !== undefined) state.lang = lang;
    state.view = "results";
    syncSearchInputs();
    closeFiltersDrawer();
    syncUrl(push ? "push" : "replace");
    showView({ focus: false });
    window.scrollTo({ top: 0, behavior: "auto" });
    if (focus && dom.resultsTitle) dom.resultsTitle.focus({ preventScroll: true });
    runSearch({ reset: true });
  }

  function submitSearch(rawQuery, { clearFilters = false, push = true } = {}) {
    const query = String(rawQuery || "").trim();
    const kind = clearFilters ? "" : state.kind;
    const source = clearFilters ? "" : state.source;
    const tag = clearFilters ? "" : state.tag;
    const lang = clearFilters ? "" : state.lang;
    openResults({ query, kind, source, tag, lang, push, focus: true });
  }

  function openSource(sourceId) {
    openResults({ query: "", kind: "", source: sourceId, tag: "", lang: "", push: true, focus: true });
  }

  function updateFilter(key, value) {
    state[key] = state[key] === value ? "" : value;
    const focusKey = key;
    const focusValue = state[key];
    syncUrl("push");
    renderFilterOptions();
    renderActiveFilters();
    if (focusKey && focusValue) {
      const selector = `[data-filter-${focusKey}="${cssEscape(focusValue)}"]`;
      const replacement = document.querySelector(selector);
      if (replacement) replacement.focus({ preventScroll: true });
    }
    runSearch({ reset: true });
  }

  function cssEscape(value) {
    if (window.CSS && typeof window.CSS.escape === "function") return window.CSS.escape(value);
    return String(value).replace(/["\\]/g, "\\$&");
  }

  function clearAllFilters() {
    for (const key of FILTER_KEYS) state[key] = "";
    state.responseError = null;
    syncUrl("replace");
    renderFilterOptions();
    renderActiveFilters();
    runSearch({ reset: true });
  }

  /* Shell data ----------------------------------------------------------- */
  async function loadShellData() {
    state.shellError = null;
    const [statsResult, webResult, sourcesResult, facetsResult] = await Promise.allSettled([
      apiJson("stats"),
      apiJson("undernet/stats"),
      apiJson("undernet/sources"),
      apiJson("undernet/facets"),
    ]);
    if (statsResult.status === "fulfilled") state.indexStats = statsResult.value;
    if (webResult.status === "fulfilled") state.webStats = webResult.value;
    if (sourcesResult.status === "fulfilled") state.sources = sourcesResult.value.sources || [];
    if (facetsResult.status === "fulfilled") state.facets = facetsResult.value.facets || null;

    const errors = [statsResult, webResult, sourcesResult, facetsResult].filter((r) => r.status === "rejected");
    state.shellLoaded = sourcesResult.status === "fulfilled" && webResult.status === "fulfilled";
    if (errors.length) {
      state.shellError = errors[0].reason?.message || "The index is unavailable.";
    }
    updateStats();
    renderOrbit();
    renderHomeSources();
    renderFilterOptions();
    renderSourcesView();
    if (dom.aboutVersion) dom.aboutVersion.textContent = state.webStats?.version || state.indexStats?.version || "0.1.0";
    updateAtlasShellStats();
  }

  function updateAtlasShellStats() {
    if (!dom.atlasSources) return;
    if (!state.shellLoaded) {
      dom.atlasSources.textContent = "—";
      return;
    }
    const count = state.sources.filter((source) => (source.tags || []).includes("underworld-atlas")).length;
    dom.atlasSources.textContent = formatNumber(count);
  }

  function atlasSetCount(key, count) {
    document.querySelectorAll(`[data-atlas-count="${key}"]`).forEach((node) => {
      node.textContent = formatNumber(count);
    });
  }

  function atlasErrorCard(message) {
    return el("div", { class: "state-card state-subtle" }, [
      el("p", { text: message }),
      el(
        "button",
        {
          class: "button button-ghost",
          type: "button",
          on: {
            click: () => {
              state.atlas.loaded = false;
              state.atlas.loading = false;
              loadAtlasData();
            },
          },
        },
        ["Retry"],
      ),
    ]);
  }

  async function loadAtlasData() {
    if (!dom.atlasReporting || state.atlas.loaded || state.atlas.loading) return;
    state.atlas.loading = true;
    try {
      const [allResult, ...countResults] = await Promise.all([
        apiJson("undernet/search?tag=underworld-atlas&limit=6"),
        ...ATLAS_DOSSIERS.map((dossier) =>
          apiJson(`undernet/search?tag=underworld-atlas&q=${encodeURIComponent(dossier.query)}&limit=1`),
        ),
      ]);
      const total = Number(allResult.total) || 0;
      if (dom.atlasTotal) dom.atlasTotal.textContent = formatNumber(total);
      ATLAS_DOSSIERS.forEach((dossier, index) => {
        const result = countResults[index];
        atlasSetCount(dossier.key, Number(result?.total) || 0);
      });
      updateAtlasShellStats();
      dom.atlasReporting.replaceChildren();
      const hits = Array.isArray(allResult.hits) ? allResult.hits : [];
      if (!hits.length) {
        dom.atlasReporting.append(
          el("div", { class: "state-card state-subtle", text: "No Atlas reporting has been indexed yet." }),
        );
      } else {
        for (const hit of hits) dom.atlasReporting.append(resultCard(hit, ""));
      }
      state.atlas.loaded = true;
    } catch (error) {
      if (dom.atlasReporting) {
        dom.atlasReporting.replaceChildren(atlasErrorCard(error?.message || "The Atlas index is unavailable right now."));
      }
      if (dom.atlasTotal) dom.atlasTotal.textContent = "—";
    } finally {
      state.atlas.loading = false;
    }
  }

  function focusDossier(targetId) {
    const target = document.getElementById(targetId);
    if (!target) return;
    document.querySelectorAll("[data-atlas-target]").forEach((node) => {
      node.classList.toggle("is-active", node.dataset.atlasTarget === targetId);
    });
    document.querySelectorAll(".dossier-card").forEach((card) => {
      card.classList.toggle("is-active", card.id === targetId);
    });
    const reduceMotion = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    target.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "start" });
  }

  function updateStats() {
    const web = state.webStats?.undernet;
    const pages = document.getElementById("stat-pages");
    const sources = document.getElementById("stat-sources");
    const torrents = document.getElementById("stat-torrents");
    const freshness = document.getElementById("stat-freshness");
    if (pages) pages.textContent = web ? formatNumber(web.pages) : "—";
    if (sources) sources.textContent = web ? formatNumber(web.sources) : "—";
    if (torrents) torrents.textContent = state.indexStats ? formatNumber(state.indexStats.index?.torrents ?? 0) : "—";
    if (freshness) freshness.textContent = web?.last_fetched_at ? formatRelativeTime(web.last_fetched_at) : "—";
  }

  /* Live index topology -------------------------------------------------- */
  function renderOrbit() {
    if (!dom.orbitNodes) return;
    const sources = state.sources || [];
    if (!sources.length) {
      if (dom.orbitStatus) dom.orbitStatus.textContent = state.shellError ? "Offline" : "Live";
      if (dom.orbitCaptionText && state.webStats?.undernet?.pages) {
        dom.orbitCaptionText.textContent = `${formatNumber(state.webStats.undernet.pages)} pages indexed`;
      }
      return;
    }
    const pages = state.webStats?.undernet?.pages;
    if (dom.orbitStatus) dom.orbitStatus.textContent = `Live · ${formatNumber(sources.length)} sources`;
    if (dom.orbitCaptionText) {
      dom.orbitCaptionText.textContent =
        pages !== undefined
          ? `${formatNumber(pages)} pages indexed across ${formatNumber(sources.length)} sources`
          : "Indexing the slow web";
    }
    const ranked = sources
      .map((source) => ({ source, count: facetCount(state.facets?.sources, source.id) || 0 }))
      .filter((entry) => entry.count > 0)
      .sort((a, b) => b.count - a.count || a.source.name.localeCompare(b.source.name))
      .slice(0, 6);
    if (!ranked.length) return;
    dom.orbitNodes.replaceChildren();
    ranked.forEach(({ source, count }, index) => {
      const label = `${formatNumber(count)} page${count === 1 ? "" : "s"}`;
      dom.orbitNodes.append(
        el(
          "button",
          {
            class: `orbit-node orbit-pos-${index}`,
            type: "button",
            attrs: {
              "aria-label": `${source.name} — ${kindMeta(source.kind).label}, ${label}. Browse this source.`,
            },
            on: { click: () => openSource(source.id) },
          },
          [
            el("span", { class: "orbit-dot", attrs: { "aria-hidden": "true" } }),
            el("span", { class: "orbit-node-label" }, [
              el("span", { class: "orbit-node-name", text: orbitLabel(source) }),
              el("span", { class: "orbit-node-count mono", text: formatNumber(count) }),
            ]),
            el("span", { class: "orbit-node-tip", attrs: { "aria-hidden": "true" } }, [
              el("span", { class: "orbit-tip-kicker mono", text: `${kindMeta(source.kind).label} · ${label}` }),
              el("span", { class: "orbit-tip-title", text: source.name }),
              el("span", { class: "orbit-tip-action mono", text: "Browse source →" }),
            ]),
          ],
        ),
      );
    });
  }

  /* Source cards --------------------------------------------------------- */
  function sourceCard(source, maxCount = 1) {
    const count = facetCount(state.facets?.sources, source.id);
    const countLabel =
      count === null ? "not yet indexed" : `${formatNumber(count)} page${count === 1 ? "" : "s"}`;
    const coverage = count === null || !maxCount ? 0 : Math.min(100, Math.round((count / maxCount) * 100));
    const card = el("article", { class: "source-card" }, [
      el("div", { class: "source-card-top" }, [kindBadge(source.kind), el("span", { class: "source-pages", text: countLabel })]),
      el("progress", {
        class: "source-meter",
        attrs: { max: "100", value: String(coverage), "aria-hidden": "true" },
      }),
      el("h3", { class: "source-title" }, [
        el(
          "a",
          { href: source.home, target: "_blank", rel: "noopener noreferrer", title: `Open ${source.name} in a new tab` },
          [source.name, icon("arrow", "icon-xs")],
        ),
      ]),
      el("span", { class: "source-home", text: shortUrl(source.home) }),
      el("p", { class: "source-notes", text: source.notes || "A curated source on the Undernet." }),
      el(
        "div",
        { class: "source-tags" },
        (source.tags || []).map((tag) => el("span", { class: "tag", text: tag })),
      ),
      el("div", { class: "source-footer" }, [
        el("div", { class: "source-links" }, [
          el(
            "button",
            { class: "source-search", type: "button", on: { click: () => openSource(source.id) } },
            ["Search this source", icon("arrow-right", "icon-xs")],
          ),
          el(
            "a",
            { class: "source-external", href: source.home, target: "_blank", rel: "noopener noreferrer" },
            ["Visit", icon("arrow", "icon-xs")],
          ),
        ]),
      ]),
    ]);
    return card;
  }

  function renderHomeSources() {
    if (!dom.homeSourcesGrid) return;
    dom.homeSourcesGrid.replaceChildren();
    if (!state.sources.length) {
      const card = el("div", { class: "state-card state-subtle" });
      if (state.shellError) {
        card.append(
          el("p", { text: "The catalogue is taking a moment to answer." }),
          el("button", { class: "button button-ghost", type: "button", on: { click: () => loadShellData() } }, ["Retry"]),
        );
      } else {
        card.textContent = "Loading the catalogue…";
      }
      dom.homeSourcesGrid.append(card);
      return;
    }
    const sorted = [...state.sources].sort((a, b) => {
      const ca = facetCount(state.facets?.sources, a.id) || 0;
      const cb = facetCount(state.facets?.sources, b.id) || 0;
      return cb - ca;
    });
    const maxCount = Math.max(
      1,
      ...sorted.map((source) => facetCount(state.facets?.sources, source.id) || 0),
    );
    for (const source of sorted.slice(0, 6)) dom.homeSourcesGrid.append(sourceCard(source, maxCount));
  }

  function renderSourcesView() {
    if (!dom.sourcesGrid) return;
    if (dom.sourcesError) dom.sourcesError.hidden = true;
    dom.sourcesGrid.replaceChildren();
    if (!state.sources.length) {
      if (state.shellError) {
        if (dom.sourcesError) {
          dom.sourcesError.hidden = false;
          if (dom.sourcesErrorMessage) dom.sourcesErrorMessage.textContent = state.shellError;
        }
      } else if (!state.shellLoaded) {
        dom.sourcesGrid.append(el("div", { class: "state-card state-subtle", text: "Opening the catalogue…" }));
      } else {
        dom.sourcesGrid.append(
          el("div", { class: "state-card state-subtle", text: "The catalogue is empty right now." }),
        );
      }
      return;
    }
    const maxCount = Math.max(
      1,
      ...state.sources.map((source) => facetCount(state.facets?.sources, source.id) || 0),
    );
    for (const source of state.sources) dom.sourcesGrid.append(sourceCard(source, maxCount));
  }

  /* Filters -------------------------------------------------------------- */
  function renderFilterOptions() {
    if (!dom.kindFilters) return;
    renderActiveFilters();
    const kinds = state.facets?.kinds || [];
    const kindValues = kinds.map((item) => ({ value: item.value, count: item.count }));
    if (state.kind && !kindValues.some((item) => item.value === state.kind)) {
      kindValues.push({ value: state.kind, count: 0 });
    }
    dom.kindFilters.replaceChildren();
    if (!kindValues.length) {
      dom.kindFilters.append(el("span", { class: "filter-note", text: "No pages indexed yet." }));
    }
    for (const item of kindValues) {
      const meta = kindMeta(item.value);
      const active = state.kind === item.value;
      dom.kindFilters.append(
        el(
          "button",
          {
            class: "filter-option",
            type: "button",
            "aria-pressed": String(active),
            dataset: { filterKind: item.value },
            on: { click: () => updateFilter("kind", item.value) },
          },
          [
            el("span", { class: "filter-option-label" }, [icon(meta.icon), meta.label]),
            el("span", { class: "filter-option-count", text: formatNumber(item.count) }),
          ],
        ),
      );
    }

    const sourceValues = (state.facets?.sources || []).map((item) => ({ value: item.value, count: item.count }));
    if (state.source && !sourceValues.some((item) => item.value === state.source)) {
      sourceValues.push({ value: state.source, count: 0 });
    }
    dom.sourceFilters.replaceChildren();
    for (const item of sourceValues) {
      const source = sourceById(item.value);
      const meta = kindMeta(source?.kind || "other");
      const active = state.source === item.value;
      dom.sourceFilters.append(
        el(
          "button",
          {
            class: "filter-option",
            type: "button",
            "aria-pressed": String(active),
            dataset: { filterSource: item.value },
            on: { click: () => updateFilter("source", item.value) },
          },
          [
            el("span", { class: "filter-option-label" }, [icon(meta.icon), source?.name || item.value]),
            el("span", { class: "filter-option-count", text: formatNumber(item.count) }),
          ],
        ),
      );
    }

    const tagValues = (state.facets?.tags || []).slice(0, 16).map((item) => ({ value: item.value, count: item.count }));
    if (state.tag && !tagValues.some((item) => item.value === state.tag)) {
      tagValues.unshift({ value: state.tag, count: 0 });
    }
    dom.tagFilters.replaceChildren();
    for (const item of tagValues) {
      const active = state.tag === item.value;
      dom.tagFilters.append(
        el(
          "button",
          {
            class: "chip",
            type: "button",
            "aria-pressed": String(active),
            dataset: { filterTag: item.value },
            on: { click: () => updateFilter("tag", item.value) },
          },
          [el("span", { text: `#${item.value}` }), el("span", { class: "filter-option-count", text: formatNumber(item.count) })],
        ),
      );
    }

    if (dom.langFilter) {
      const languages = state.facets?.languages || [];
      const langValues = languages.map((item) => ({ value: item.value, count: item.count }));
      if (state.lang && !langValues.some((item) => item.value === state.lang)) {
        langValues.push({ value: state.lang, count: 0 });
      }
      const current = state.lang;
      dom.langFilter.replaceChildren(el("option", { value: "", text: "Any language" }));
      for (const item of langValues) {
        dom.langFilter.append(
          el("option", { value: item.value, text: `${item.value.toUpperCase()} (${formatNumber(item.count)})` }),
        );
      }
      dom.langFilter.value = current;
    }

    const count = activeFilterCount();
    if (dom.filtersToggleCount) {
      dom.filtersToggleCount.hidden = count === 0;
      dom.filtersToggleCount.textContent = String(count);
    }
    if (dom.clearFilters) dom.clearFilters.disabled = count === 0;
  }

  function activeFilterEntries() {
    const entries = [];
    if (state.kind) entries.push({ key: "kind", label: `Type: ${kindMeta(state.kind).label}`, value: state.kind });
    if (state.source) entries.push({ key: "source", label: `Source: ${sourceName(state.source)}`, value: state.source });
    if (state.tag) entries.push({ key: "tag", label: `Tag: #${state.tag}`, value: state.tag });
    if (state.lang) entries.push({ key: "lang", label: `Language: ${state.lang}`, value: state.lang });
    return entries;
  }

  function renderActiveFilters() {
    if (!dom.activeFilters) return;
    dom.activeFilters.replaceChildren();
    for (const entry of activeFilterEntries()) {
      const remove = el(
        "button",
        {
          type: "button",
          "aria-label": `Remove ${entry.label} filter`,
          on: {
            click: () => {
              state[entry.key] = "";
              syncUrl("replace");
              renderFilterOptions();
              runSearch({ reset: true });
              if (dom.resultsTitle) dom.resultsTitle.focus({ preventScroll: true });
            },
          },
        },
        [icon("close", "icon-xs")],
      );
      dom.activeFilters.append(el("span", { class: "active-filter" }, [entry.label, remove]));
    }
  }

  function closeFiltersDrawer() {
    if (!dom.filters || !dom.filtersToggle) return;
    dom.filters.classList.remove("is-open");
    dom.filtersToggle.setAttribute("aria-expanded", "false");
  }

  function toggleFiltersDrawer() {
    if (!dom.filters || !dom.filtersToggle) return;
    const open = dom.filters.classList.toggle("is-open");
    dom.filtersToggle.setAttribute("aria-expanded", String(open));
  }

  /* Search rendering ----------------------------------------------------- */
  function queryTokens(query) {
    const tokens = String(query || "")
      .toLowerCase()
      .split(/\s+/)
      .map((token) => token.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, ""))
      .filter((token) => token.length >= 2);
    return [...new Set(tokens)].slice(0, 8);
  }

  function appendHighlighted(parent, text, tokens) {
    const source = String(text || "");
    if (!tokens.length) {
      parent.append(source);
      return;
    }
    const pattern = tokens
      .map((token) => token.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
      .sort((a, b) => b.length - a.length)
      .join("|");
    if (!pattern) {
      parent.append(source);
      return;
    }
    const regex = new RegExp(`(${pattern})`, "gi");
    let last = 0;
    for (const match of source.matchAll(regex)) {
      const index = match.index ?? 0;
      if (index > last) parent.append(source.slice(last, index));
      parent.append(el("mark", { text: match[0] }));
      last = index + match[0].length;
    }
    if (last < source.length) parent.append(source.slice(last));
  }

  function resultCard(hit, query) {
    const source = sourceById(hit.source_id);
    const sourceLabel = source?.name || hit.source_id;
    const snippetText = hit.snippet || hit.description || "";
    const tokens = queryTokens(query);
    const snippet = el("p", { class: "result-snippet" });
    appendHighlighted(snippet, snippetText, tokens);

    const titleLink = el(
      "a",
      { href: hit.url, target: "_blank", rel: "noopener noreferrer" },
      [hit.title || shortUrl(hit.url), icon("arrow", "icon-xs")],
    );

    const tags = (hit.tags || []).slice(0, 4).map((tag) =>
      el(
        "button",
        {
          class: "tag",
          type: "button",
          title: `Filter by tag ${tag}`,
          on: { click: () => openResults({ query: state.query, tag, focus: true }) },
        },
        [`#${tag}`],
      ),
    );

    const metaBits = [];
    if (hit.word_count) metaBits.push(`${formatNumber(hit.word_count)} words`);
    if (hit.lang) metaBits.push(hit.lang.toUpperCase());
    if (hit.fetched_at) metaBits.push(`indexed ${formatRelativeTime(hit.fetched_at)}`);

    return el("article", { class: "result-card" }, [
      el("div", { class: "result-top" }, [
        kindBadge(hit.kind),
        el("span", { class: "result-source", text: sourceLabel }),
        el("span", { class: "result-domain", text: hit.domain || shortUrl(hit.url) }),
      ]),
      el("h3", { class: "result-title" }, [titleLink]),
      snippet,
      el("span", { class: "result-url", text: shortUrl(hit.url) }),
      el("div", { class: "result-foot" }, [
        el("span", { class: "result-meta", text: metaBits.join(" · ") }),
        el("div", { class: "result-tags" }, tags),
      ]),
    ]);
  }

  function renderResults() {
    if (!dom.resultsList) return;
    dom.resultsList.replaceChildren();
    if (state.resultsError) {
      hideSearchStates();
      if (dom.resultsError) dom.resultsError.hidden = false;
      if (dom.resultsErrorMessage) dom.resultsErrorMessage.textContent = state.resultsError;
      if (dom.resultsSummary) dom.resultsSummary.textContent = "Search could not be completed.";
      if (dom.loadMore) dom.loadMore.hidden = true;
      return;
    }
    const hasHits = state.hits.length > 0;
    hideSearchStates();
    if (hasHits) {
      for (const hit of state.hits) dom.resultsList.append(resultCard(hit, state.query));
      if (dom.resultsList) dom.resultsList.hidden = false;
    } else if (!state.loading) {
      if (dom.resultsList) dom.resultsList.hidden = true;
      if (dom.resultsEmpty) {
        dom.resultsEmpty.hidden = false;
        if (dom.resultsEmptyMessage) {
          const hasQuery = state.query.trim().length > 0;
          const hasFilters = activeFilterCount() > 0;
          if (hasQuery && hasFilters) {
            dom.resultsEmptyMessage.textContent = `Nothing in the catalogue matched “${state.query}” with those filters. Try a broader phrase or clear a filter.`;
          } else if (hasQuery) {
            dom.resultsEmptyMessage.textContent = `No page in the index matched “${state.query}”. Try another phrase, or browse the catalogue by source.`;
          } else if (hasFilters) {
            dom.resultsEmptyMessage.textContent = "Those filters returned no pages. Clear a filter to see the rest of the catalogue.";
          } else {
            dom.resultsEmptyMessage.textContent = "The index is waiting for its first pages. Try a suggested search or check the sources catalogue.";
          }
        }
      }
    }
    updateResultsHeading();
    if (dom.loadMore) {
      const remaining = state.total - state.hits.length;
      dom.loadMore.hidden = !(hasHits && remaining > 0);
      dom.loadMore.disabled = state.loadingMore;
      if (dom.loadMoreLabel) dom.loadMoreLabel.textContent = state.loadingMore ? "Loading…" : "Load more";
    }
  }

  function hideSearchStates() {
    if (dom.resultsEmpty) dom.resultsEmpty.hidden = true;
    if (dom.resultsError) dom.resultsError.hidden = true;
    if (dom.resultsLoading) dom.resultsLoading.hidden = true;
  }

  function updateResultsHeading() {
    const query = state.query.trim();
    if (dom.resultsTitle) {
      dom.resultsTitle.textContent = query ? `“${query}”` : "Browsing the index";
    }
    if (!dom.resultsSummary) return;
    if (state.resultsError) return;
    if (state.loading && !state.hits.length) {
      dom.resultsSummary.textContent = "Searching the catalogue…";
      return;
    }
    const filters = activeFilterEntries();
    const filterText = filters.length ? ` · ${filters.map((entry) => entry.label).join(" · ")}` : "";
    const took = state.lastTookMs !== null ? ` · ${Math.max(0.1, Number(state.lastTookMs)).toFixed(1)} ms` : "";
    const noun = state.total === 1 ? "page" : "pages";
    dom.resultsSummary.textContent = `${formatNumber(state.total)} ${noun}${query ? ` for “${query}”` : ""}${filterText}${took}`;
  }

  async function runSearch({ reset = true } = {}) {
    if (!dom.resultsList) return;
    if (state.abort) state.abort.abort();
    const controller = new AbortController();
    state.abort = controller;
    const seq = ++state.searchSeq;
    state.loading = true;
    state.resultsError = null;
    if (reset) {
      state.hits = [];
      state.total = 0;
      state.lastTookMs = null;
      hideSearchStates();
      if (dom.resultsList) {
        dom.resultsList.replaceChildren();
        dom.resultsList.hidden = true;
      }
      if (dom.resultsLoading) dom.resultsLoading.hidden = false;
      if (dom.loadMore) dom.loadMore.hidden = true;
      updateResultsHeading();
    } else {
      state.loadingMore = true;
      if (dom.loadMore) {
        dom.loadMore.disabled = true;
        if (dom.loadMoreLabel) dom.loadMoreLabel.textContent = "Loading…";
      }
    }

    const params = new URLSearchParams();
    if (state.query.trim()) params.set("q", state.query.trim());
    for (const key of FILTER_KEYS) if (state[key]) params.set(key, state[key]);
    params.set("limit", String(PAGE_SIZE));
    params.set("offset", String(reset ? 0 : state.hits.length));

    try {
      const data = await apiJson(`undernet/search?${params.toString()}`, { signal: controller.signal });
      if (seq !== state.searchSeq) return;
      const incoming = Array.isArray(data.hits) ? data.hits : [];
      const previousCount = state.hits.length;
      state.hits = reset ? incoming : state.hits.concat(incoming);
      state.total = Number(data.total) || state.hits.length;
      state.lastTookMs = Number(data.took_ms) || 0;
      state.loading = false;
      state.loadingMore = false;
      if (dom.resultsList) dom.resultsList.classList.remove("is-refreshing");
      if (dom.resultsList) dom.resultsList.hidden = state.hits.length === 0;
      renderResults();
      renderFilterOptions();
      renderActiveFilters();
      if (!reset && state.hits.length > previousCount) {
        const cards = dom.resultsList.querySelectorAll(".result-card");
        const firstNew = cards[previousCount];
        const link = firstNew?.querySelector(".result-title a");
        if (link) link.focus({ preventScroll: true });
      }
    } catch (error) {
      if (error && error.name === "AbortError") return;
      if (seq !== state.searchSeq) return;
      state.loading = false;
      state.loadingMore = false;
      state.resultsError = error?.message || "The search request failed.";
      state.hits = reset ? [] : state.hits;
      if (dom.resultsLoading) dom.resultsLoading.hidden = true;
      if (dom.loadMore) dom.loadMore.hidden = true;
      renderResults();
    } finally {
      if (seq === state.searchSeq) {
        state.loading = false;
        if (dom.resultsLoading) dom.resultsLoading.hidden = true;
        if (dom.resultsList) dom.resultsList.classList.remove("is-refreshing");
      }
    }
  }

  /* Event wiring --------------------------------------------------------- */
  function wireEvents() {
    document.querySelectorAll("[data-route]").forEach((link) => {
      link.addEventListener("click", (event) => {
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
        event.preventDefault();
        navigateTo(link.dataset.route, { focus: true });
      });
    });

    if (dom.searchForm) {
      dom.searchForm.addEventListener("submit", (event) => {
        event.preventDefault();
        submitSearch(dom.searchInput?.value || "", { clearFilters: state.view !== "results" });
      });
    }
    if (dom.resultsSearchForm) {
      dom.resultsSearchForm.addEventListener("submit", (event) => {
        event.preventDefault();
        submitSearch(dom.resultsSearchInput?.value || "", { clearFilters: false });
      });
    }

    let liveTimer;
    if (dom.resultsSearchInput) {
      dom.resultsSearchInput.addEventListener("input", () => {
        window.clearTimeout(liveTimer);
        liveTimer = window.setTimeout(() => {
          const next = dom.resultsSearchInput.value;
          if (next === state.query) return;
          state.query = next;
          syncUrl("replace");
          runSearch({ reset: true });
        }, 340);
      });
    }

    document.querySelectorAll("[data-suggestion]").forEach((button) => {
      button.addEventListener("click", () => submitSearch(button.dataset.suggestion || ""));
    });

    const cta = document.getElementById("cta-focus-search");
    if (cta) {
      cta.addEventListener("click", () => {
        if (dom.searchInput) {
          dom.searchInput.focus();
          const reduceMotion = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
          dom.searchInput.scrollIntoView({ block: "center", behavior: reduceMotion ? "auto" : "smooth" });
        }
      });
    }

    if (dom.loadMore) dom.loadMore.addEventListener("click", () => runSearch({ reset: false }));
    if (dom.clearFilters) dom.clearFilters.addEventListener("click", clearAllFilters);
    const emptyClear = document.getElementById("empty-clear-filters");
    if (emptyClear) {
      emptyClear.addEventListener("click", () => {
        if (activeFilterCount()) clearAllFilters();
        else openResults({ query: "", kind: "", source: "", tag: "", lang: "", push: true });
      });
    }
    const emptyZines = document.getElementById("empty-try-zines");
    if (emptyZines) {
      emptyZines.addEventListener("click", () => {
        submitSearch("zines", { clearFilters: true });
      });
    }
    const retry = document.getElementById("results-retry");
    if (retry) retry.addEventListener("click", () => runSearch({ reset: true }));
    const sourcesRetry = document.getElementById("sources-retry");
    if (sourcesRetry) sourcesRetry.addEventListener("click", () => loadShellData());

    if (dom.langFilter) {
      dom.langFilter.addEventListener("change", () => {
        state.lang = dom.langFilter.value;
        syncUrl("push");
        renderActiveFilters();
        renderFilterOptions();
        runSearch({ reset: true });
      });
    }

    if (dom.filtersToggle) dom.filtersToggle.addEventListener("click", toggleFiltersDrawer);

    document.querySelectorAll("[data-atlas-target]").forEach((button) => {
      button.addEventListener("click", () => focusDossier(button.dataset.atlasTarget || ""));
    });
    document.querySelectorAll("[data-atlas-query]").forEach((button) => {
      button.addEventListener("click", () => {
        openResults({
          query: button.dataset.atlasQuery || "",
          kind: "",
          source: "",
          tag: "underworld-atlas",
          lang: "",
          push: true,
          focus: true,
        });
      });
    });
    if (dom.atlasBrowseAll) {
      dom.atlasBrowseAll.addEventListener("click", () => {
        openResults({ query: "", kind: "", source: "", tag: "underworld-atlas", lang: "", push: true, focus: true });
      });
    }

    document.addEventListener("keydown", (event) => {
      const target = event.target;
      const typing =
        target instanceof HTMLElement &&
        (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.tagName === "SELECT" || target.isContentEditable);
      if ((event.key === "/" && !typing) || ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k")) {
        event.preventDefault();
        if (state.view === "results" && dom.resultsSearchInput) dom.resultsSearchInput.focus();
        else if (dom.searchInput) dom.searchInput.focus();
      }
      if (event.key === "Escape") {
        if (dom.filters && dom.filters.classList.contains("is-open")) closeFiltersDrawer();
      }
    });

    window.addEventListener("popstate", () => {
      readLocation();
      closeFiltersDrawer();
      showView({ focus: false });
      if (state.view === "results") {
        renderFilterOptions();
        runSearch({ reset: true });
      }
    });
  }

  function init() {
    initTheme();
    wireEvents();
    readLocation();
    showView();
    loadShellData();
    if (state.view === "results") runSearch({ reset: true });
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
