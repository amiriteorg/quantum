# ADR-0005: Quantum web interface

Status / date / owner: Accepted · 2026-12-21 · owner TBD

Context and constraints:

- The `amiriteorg/quantum` workspace imported the qntm-core + Undernet codebase; the HTTP
  surface was JSON-only. To make the curated Undernet usable by people (and to deploy it as a
  public product), Quantum needs a first-class web experience: fast search, readable results,
  source discovery and an honest explanation of the method.
- Invariants that still apply: no accounts or server-side user state, no tracking/cookies,
  metadata + bounded extracted text only, polite crawling, no `unsafe`, hostile-input bounds,
  and a single deployable process with no extra services.

Decision:

1. **Embed the UI in `qntm-api`** (`src/web.rs` + `web/`): one HTML shell, CSS, vanilla JS,
   theme pre-paint script, self-hosted WOFF2 fonts, SVG/ICO/PNG brand assets and an OG card,
   compiled into the binary with `include_str!` / `include_bytes!`. No Node build step, no UI
   framework dependency, no external font/CDN requests.
2. **Design system:** monochrome glass, dark and light themes with measured WCAG AA contrast;
   charcoal, silver and frosted-white surfaces; thin translucent borders, inset glass
   highlights, chrome-gradient display accents, a subtle grain and orbital backdrop; Manrope
   display/UI type and JetBrains Mono metadata; a live interactive "index topology" hero panel
   plotting the six largest sources as labelled orbital nodes with counts, hover/focus
   tooltips and click-through into source-filtered results; native `<progress>` coverage
   meters on source cards; glass cards with restrained motion and a floating mobile bottom
   navigation dock. Fonts are
   SIL Open Font License 1.1 with license texts under `web/fonts/` (Instrument Serif remains
   licensed in the tree but is no longer loaded by the UI).
3. **Workflow and states:** home discovery with catalogue stats and suggested searches;
   result view with kind/source/tag/language facets, active-filter chips, clear-all, load more
   (12 per page), highlighted query terms in plain-text snippets, result metadata (source,
   domain, word count, freshness, tags), loading skeleton, empty state, error/retry state and
   mobile filter drawer; sources directory (`?view=sources`) and method/principles page
   (`?view=about`). All UI state is in the URL (`?q=…&kind=…&source=…&tag=…&lang=…`) and
   history; theme preference is stored only in browser `localStorage`.
4. **Accessibility:** semantic landmarks and headings, skip link, labelled search and filter
   controls, `aria-live` result summary, `aria-pressed` facet toggles, visible focus rings,
   44 px touch targets, keyboard shortcuts (`/` or Cmd/Ctrl+K focus search, Escape closes the
   mobile filter drawer), `prefers-reduced-motion` support, responsive layout down to 320 px
   and at 200% zoom. Interactive cards are built with DOM APIs and `textContent`; untrusted
   page text is never injected as HTML.
5. **Security headers:** strict CSP (`default-src 'self'; img-src 'self' data:; style-src 'self';
   script-src 'self'; font-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'self';
   frame-ancestors 'none'; object-src 'none'`), `X-Content-Type-Options: nosniff`,
   `Referrer-Policy: no-referrer`, `Permissions-Policy`, HTML `Cache-Control: no-cache`, and an
   allowlisted `/assets/{file}` route (no path traversal). External links use
   `rel="noopener noreferrer"`.
6. **API addition:** `WebIndex::facets()` aggregates exact counts by kind, source, tag, domain
   and language from the indexed pages; exposed at `GET /undernet/facets` for the filter UI and
   documented in OpenAPI. Existing search/stats/sources contracts are unchanged.
7. **Base-path-safe deployment:** assets, API calls and links are relative (`assets/…`,
   `undernet/…`), and client-side views use query parameters, so the same binary works at `/`
   or behind a reverse-proxy path prefix (for example a Tailscale Funnel mount `/quantum/`).
   HTML, CSS and JS are served from the same origin with no inline scripts or styles.
8. **Catalog refresh for the web launch:** `deploy/undernet/catalog.example.json` now lists
   nine reviewed, live-verified sources across wiki/forum/zine/blog/archive/mailing-list kinds
   with explicit scopes, and the local deployment index was crawled politely under that
   catalog. No production data is fabricated or seeded from fixtures.

Alternatives and tradeoffs:

- **Separate React/Vite SPA:** better for a large application but adds a toolchain, asset
  pipeline and dependency surface for a focused search page; rejected for now. The API remains
  clean enough to support a future SPA.
- **External font CDN:** leaks visitor IPs to a third party and conflicts with the privacy
  stance; rejected. Self-hosted WOFF2 totals ~85 KB.
- **Server-rendered HTML per query:** would work without JS but duplicates the search UI in
  Rust templates and makes facet/instant interactions heavier; rejected for the MVP. The HTML
  shell is static and crawlable, with an explicit no-JS fallback link to the JSON API.

Consequences:

- The binary carries ~0.6 MB of embedded web assets; no separate static server or CDN is
  required. Changing assets requires rebuilding `qntm` (the `?v=4` query is bumped on changes).
- UI copy is English only; results need JavaScript; there is no service-worker offline mode
  or server-side rendering beyond the shell. These are recorded in `docs/GAPS.md`.
- The local preview uses the Mac mini data directory behind the Tailscale Funnel at
  `/quantum/`; production is deployed on `ultra` behind the existing Coolify Traefik proxy at
  **https://qntm.sh/quantum/** using `deploy/coolify-quantum-web.yml` (path route strips
  `/quantum`, leaving the existing quantum-stremio addon at the root).

Verification / rollback checks:

- Rust tests cover `/` HTML, CSP/nosniff headers, allowlisted assets (CSS/JS/font/image),
  favicon/manifest/robots, unknown asset 404, `/undernet/facets`, and OpenAPI coverage.
- Browser checks in this session (Playwright Chromium): light/dark home, search “zines”,
  facet filter, load more, sources, method, keyboard focus/search, mobile width; console has
  no errors; screenshots are stored in `docs/screenshots/`.
- Rollback: remove the `/`, `/assets/{file}`, favicon, manifest and robots routes from
  `qntm-api` and drop `src/web.rs` + `web/`; the JSON API and Undernet crawler are unaffected.
  At the deployment layer, remove the `/quantum` Funnel path / stop the `quantum-web` service.
- Production deploy on `ultra`/Traefik at `https://qntm.sh/quantum/` was verified on
  2026-12-21: TLS/headers/redirects, public Playwright UI/Atlas/search/mobile checks, container
  health/hardening, and the existing addon deep smoke 12/12. Still not verified: live Tor
  crawl, a scheduled crawl refresh, and a browser screen-reader pass on a physical AT device
  (focus order and ARIA were exercised in Chromium).
