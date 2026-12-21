# ADR-0006: The Underworld Atlas — public-record OSINT vertical

Status / date / owner: Accepted · 2026-12-21 · owner TBD

Context and constraints:

- Quantum's index can present curated editorial verticals over public, politely crawled sources.
  A request asked for **The Underworld Atlas** — an OSINT encyclopedia of the shadow economy
  (scam call centres, pill mills, counterfeit networks, grey-market organ brokers) with
  entity/graph framing and footnoted public-interest journalism.
- Product law (ADR-0004/0005) requires no accounts/cookies/tracking, bounded extracted text only,
  hostile-input bounds, polite crawling and honesty about what is implemented. Legal/ethical
  constraints for this topic are stricter than ordinary search: no leaked personal data or PII,
  no live marketplace or referral links, no sourcing/evasion/medical or operational guidance, no
  unaudited accusations against named people or organisations.

Decision:

1. **Editorial vertical, not a leaked-data product.** Add an Atlas view (`?view=atlas`) inside the
   Quantum web UI over public reporting and official material. Dossiers cover five topic clusters:
   scam call centres, counterfeit networks, pill mills, grey-market organ brokers and the
   financial plumbing/enablers behind them. Each dossier contains a clearly attributed summary,
   analytical "signals", numbered footnotes to public sources and a button that runs a scoped
   search against the live index.
2. **Four indexed public sources tagged `underworld-atlas`:** OCCRP, Global Initiative Against
   Transnational Organized Crime, ICIJ and UNODC (organized crime/trafficking/drugs), plus
   Transparency International and official records as external footnote citations (Transparency
   returned HTTP 403 to crawler fetches and was removed from the indexed catalog). The Atlas
   sources are reviewed catalog entries with same-host scope, include/exclude rules and polite
   crawl budgets. All crawled pages carry the `underworld-atlas` tag plus topic tags (fraud,
   trafficking, money-laundering, corruption, counterfeits, etc.). The general catalog is also
   expanded with The Anarchist Library (zines/essays) and holds **14 curated sources / 906
   indexed pages** total after the 2026-12-21 live crawl (445 Atlas reporting pages).
3. **Graph/map as a reading interface:** an accessible HTML/SVG "field map" links the five
   clusters visually with labelled relationships (fraud proceeds, logistics & forgery, medical
   supply, recruitment). Nodes are real buttons that jump to dossiers; page counts are live
   `/undernet/search?tag=underworld-atlas&q=...` totals, not hard-coded claims. "Latest in the
   Atlas" is rendered from the live index.
4. **Guardrails shown in the UI:** "Public record, not a how-to." No leaked personal data, no
   marketplace links, no referral or sourcing information, no operational guidance; named actors
   only as reported by linked sources; a map is not an accusation. No leaked datasets are
   ingested or stored; only bounded extracted text from public web pages already covered by
   ADR-0004 is indexed. All footnoted URLs are public source pages verified reachable during
   this change.
5. **Entity resolution scope:** the current atlas is topic-level cross-referencing using shared
   tags, source collections and live BM25 queries. A structured named-entity resolution graph
   over leaked datasets is deliberately **not** implemented — it is recorded as an explicit gap
   and would require a separate ADR with provenance, human review, defamation/PII controls and
   retention rules before any such data is ingested.

Alternatives and tradeoffs:

- **Ingest leaked datasets and auto-resolve named entities:** rejected for privacy, legal and
  defamation risk; leaked data may include victims, uninvolved people and unverified claims.
- **Host or mirror the reporting / provide live market links:** rejected; violates product law
  and could facilitate harm. Atlas links out to originals and keeps only bounded extracted text.
- **Static fabricated graph:** rejected; the interface is driven by real indexed pages and
  citations, and counts are live. Some editorial framing is necessarily summary; footnotes make
  the sourcing inspectable.

Consequences:

- The Atlas is an explanatory layer over a curated public-reporting corpus; it is not a
  comprehensive crime database and does not claim to identify criminals. Some sources change or
  block crawlers (Transparency International returned HTTP 403 to fetch attempts during the
  crawl; its public pages remain external footnote citations where needed), and coverage varies
  by source.
- Live counts use BM25 query totals (default OR semantics) and are labelled "pages", not
  confirmed incidents. New crawl data changes counts automatically.
- Rollback: remove `#view-atlas` markup/CSS/JS and the `underworld-atlas` tags/catalog entries;
  the general index and API remain unchanged.

Verification / rollback checks:

- Rust tests cover the Atlas shell markers and asset serving; OpenAPI/API contracts unchanged.
- Live gentle crawl of the Atlas catalog on 2026-12-21 (robots.txt, crawl-delay and per-host
  pacing honoured) populates real pages from OCCRP, GI-TOC, ICIJ, UNODC and The Anarchist
  Library; footnoted URLs were checked with HTTP 200 responses.
- Browser checks (Playwright Chromium): Atlas desktop/mobile dark/light, node buttons scroll to
  dossiers, live counts populate, "Explore reporting" opens tag-scoped results, no console errors,
  no horizontal overflow at 390 px. Screenshots are in `docs/screenshots/`.
- Not implemented: named-entity graph over leaked data, automated fact-checking or real-time
  sanctions/watchlist ingestion (see `docs/GAPS.md`).
