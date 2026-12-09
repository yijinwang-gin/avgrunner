# Product Atlas update contract

Site is public-readable; all catalog/media/collection mutations require the authenticated owner identity. Never change its audience as an update workaround. No recurring task is enabled; user selected manual updates.

## Data persistence

The catalog uses the Sites D1 binding DB. R2 BUCKET retains the previous catalog at atlas/catalog-v1.json and continues caching image bytes under media/. Before the first write, the signed-in owner's existing import or Steam update action migrates the R2 catalog (or bundled seed) in batches. The prior catalog stays visible during migration.

## Shared readers and writer

- GET /api/catalog?mode=page returns 24 products after applying filters and sorting to the combined live catalog. Pass nextCursor as cursor for the next page. A stale cursor receives 409.
- GET /api/catalog?mode=detail&appid=ID returns one product. Use mode=overview for filter options, mode=insights for the selected insight, and mode=export to download the complete catalog.
- The owner uploads atlas_payload.json or the local products.json array through the existing import control. The browser streams the file into requests of at most 24 products and 4 MB. The bulk endpoint checks all batches before publishing a single revision. It merges by AppID, preserving other online products and applying the existing classification, source and review quality rules. Files may contain up to 30,000 products.
- POST /api/automation/refresh with {"limit":5} discovers up to five games from Steam without calling a model. Dry-run still checks source access without writing.
- GET /api/status reads the live product count and revision. Verify the count and sample AppIDs after publishing.

An interrupted or rejected upload leaves the live revision readable. Browser writes require the signed-in owner session. Local HY continues exporting JSON for owner import and never sends model credentials to the site.

For local validation, build the Worker, apply drizzle/0000_catalog.sql to the local DB binding, and start the Worker with the same local persistence directory. Run the SQLite-backed scale smoke test with node --experimental-vm-modules scripts/test-catalog-scale.mjs.

## Internal HY

The user provided a company-only HY endpoint. The site neither accepts nor stores its token. Runner scripts use the local OS keychain or private process environment, enforce token reservations and cache results, then regenerate statistics and export for manual owner import.

Internal low-cost model availability and pricing remain unknown. Both configured tiers currently use the user-confirmed `hy4`; do not substitute a public model name or public price without confirmation. Run a single-product smoke test before a20-product trial. See docs/HY-SMOKE-TEST.md.

## Optional scheduling

User requested manual updates for now. Do not create a schedule unless they later request it. When authorized, inspect linked automations via get_site first, exercise the writer through supported unattended service access, read back persistence, then use the native Sites scheduling tools.
