# Product Atlas update contract

Site is owner-private. Never change its audience as an update workaround. No recurring task is enabled; user selected manual updates.

## Data persistence

The current catalog lives in R2 BUCKET at `atlas/catalog-v1.json`; the bundled seed is only a fallback. Image bytes are fetched from validated Steam CDN URLs and cached on demand under `media/`.

## Shared writer

- GET `/api/catalog`: current catalog, analysis snapshot, localized tags and image metadata.
- POST `/api/catalog`: replace a validated exported dataset. A runner should provide `_expected_revision` equal to the `metadata.updated_at` it previously read; conflict yields409. Never send model credentials.
- POST `/api/automation/refresh` with `{ "limit": 5 }`: discover up to5 new Steam games, fetch descriptions/ordered tags/cover/screenshots; persist them as unclassified; no model calls. Max10 per request.
- The same endpoint with `{ "limit": 1, "dry_run": true }` checks source access without writes.
- GET `/api/status`: read back counts, storage availability and last refresh.

Sites dispatch enforces the owner-private boundary. Browser requests use the signed-in owner session. An unattended agent must independently retrieve supported Site service access via get_site; if its existing siwc_bypass_bearer_token is supplied, pass it only as `OAI-Sites-Authorization: Bearer ...`. Do not print, persist, or put it in schedule prompts. Never create or rotate credentials merely to test access.

After writing, verify counts and relevant IDs with GET/catalog or GET/status. Preserve prior manual/model annotations. New source records are unclassified. Tag clusters retain their prior dated snapshot and are marked stale until recomputed; do not invent new clustering results.

## Internal HY

The user provided a company-only HY endpoint. The site neither accepts nor stores its token. Runner scripts use the local OS keychain or private process environment, enforce token reservations and cache results, then regenerate statistics and optionally upload the exported dataset.

Internal low-cost model availability and pricing remain unknown. Both configured tiers currently use the user-confirmed `hy4`; do not substitute a public model name or public price without confirmation. Run a20-product test before scaling.

## Optional scheduling

User requested manual updates for now. Do not create a schedule unless they later request it. When authorized, inspect linked automations via get_site first, exercise the writer through supported unattended service access, read back persistence, then use the native Sites scheduling tools.
