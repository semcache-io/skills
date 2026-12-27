# Golden Lock, Manifests & Scoped Access Reference

## 1. API Key Scopes & Separation of Duties

Semcache uses fine-grained `scopes[]` on API keys (with optional `cache_ids` limits) so runtime agents, evaluation pipelines, curation scripts, and approval automation follow least privilege:

| Scope | Operations Permitted |
|---|---|
| `cache:read` | `get` (normal), `diff`, `versions`, `entries`, `bundles`, `goldenStatus`, `goldenList`, `goldenReview`, `goldenHistory` |
| `cache:write` | `set` (including `provenance` and `documents[]` on write), `delete`, `deleteBundle` (blocked by Golden Lock / freeze guards) |
| `golden_lock:bypass` | Passing `bypassGoldenLock: true` / `bypass_golden_lock=True` on `get` (requires an explicit `bundleVersion` / `bundle_version`) |
| `golden_lock:manage` | `goldenLock`, `goldenFreeze`, `goldenUnfreeze`, `goldenCopyVersion`, `goldenApprove`, `goldenUnlock`, `deleteVersion` |
| `answer_store:curate` | `upsertMetadata` / `upsert_bundle_metadata`, entry verification/edits, bulk gold-set import, and bundle/entry merges |
| `analytics:read` | Usage and analytics read endpoints |
| `caches:manage` | Create, update, and delete caches |
| `keys:manage` | List, create, and revoke API keys |

**Recommended key presets:**
- **Production App (1 key per agent/service):** `["cache:read", "cache:write"]` — isolates per-agent usage metrics and guarantees production traffic cannot bypass Golden Locks.
- **Staging / Eval Runner:** `["cache:read", "cache:write", "golden_lock:bypass"]` — previews candidate `v2` answers before approval.
- **Ingestion / Metadata Pipeline:** `["cache:read", "cache:write", "answer_store:curate"]` — registers human-readable titles, tags, owner teams, and `documents[]` manifests.
- **Release / Compliance Automation:** `["cache:read", "golden_lock:bypass", "golden_lock:manage"]` — runs freeze, review, carry-forward, approve, and rollback transitions.

**Console user roles:** `Owner`/`Admin` access both Platform and Answer Store; `Editor` manages Answer Stores only (curate, verify, lock, review, approve, rollback) with no access to Platform caches, API keys, or billing; `Viewer` has read-only access to the Living FAQ and Catalog; `Auditor` has read-only access across Answer Stores, Change History, and compliance exports.

## 2. `documents[]` Manifest & Entry Provenance

### `DocumentManifestEntry` Fields

| Concept | TypeScript (`DocumentManifestEntry`) | Python (`DocumentManifestEntry`) | Required |
|---|---|---|---|
| Filename | `filename` | `filename` | Yes |
| Content hash (client-computed) | `hash` | `hash` | Yes |
| Size in bytes | `sizeBytes` | `size_bytes` | Yes |
| Stable ID across renames | `docId` | `doc_id` | No |
| Human title | `title` | `title` | No |
| Short description | `description` | `description` | No |
| MIME type | `mimeType` | `mime_type` | No |
| Source deep link (SharePoint/Drive/S3) | `sourceUrl` | `source_url` | No |
| Creation / update ISO timestamps | `createdAt`, `updatedAt` | `created_at`, `updated_at` | No |

- **Deterministic version rule:** `bundleVersionFromManifest` (TS, `async`) and `bundle_version_from_manifest` (Python, sync) sort entries by `(docId || filename, hash)` and compute one identical `sha256:<64-hex>` fingerprint across TypeScript, Python, Go, and Rust.
- **Zero document upload:** Semcache stores only manifest metadata and optional `sourceUrl` links — never raw document bodies.
- **Unencrypted metadata warning:** Keep filenames, titles, tags, `bundle_id`, `question`, and `provenance` free of raw PII/PHI or secrets.

### `EntryProvenance` & `SourceCitation` Fields

- **TypeScript:** `{ agent?, model?, promptVersion?, citations?: Array<{ doc, section?, page? }>, traceId?, custom? }`
- **Python:** `EntryProvenance(agent=..., model=..., prompt_version=..., citations=(SourceCitation(doc=..., section=..., page=...),), trace_id=..., custom=...)`

Pass `provenance` inside `ProducedAnswer` (from `getOrSet` / `get_or_set`) or directly on `set` to link stored answers back to the generating agent, model, prompt version, document citations, and external tracing tool (`traceId` / `trace_id`).

## 3. Golden Lock Lifecycle, `409` Conflicts & Rollback

When a bundle is Golden-Locked to `v1`:
- **Serving (`get`):** Normal lookups for any `bundleVersion` (`v2`, omitted, etc.) search only `v1` and return `servedBundleVersion: "v1"` (`served_bundle_version`) plus `goldenLock: { goldenVersion: "v1", bypassed: false }`. Passing `bypassGoldenLock: true` / `bypass_golden_lock=True` searches the requested version directly only when an explicit version is supplied and the key has `golden_lock:bypass`.
- **Immutability & TTLs:** `goldenLock`, `goldenFreeze`, and `goldenApprove` clear entry TTLs automatically so locked or frozen entries never expire mid-review.
- **Candidate staging:** Writes (`set`) to `v2` succeed while `v2` is unfrozen. Calling `goldenFreeze` halts mutations to `v2` during review without interrupting live `v1` serving.

### Handling `409 Conflict` Responses

| Conflict Reason | Cause | Recovery |
|---|---|---|
| `golden_locked` | Tried to `set`, `delete`, `deleteVersion`, `deleteBundle`, or `goldenCopyVersion` into locked `v1`. | Stage into a new version (`v2`), or explicitly unlock the bundle first if retiring it. |
| `version_frozen` | Tried to `set`, `delete`, `deleteVersion`, or `goldenCopyVersion` into frozen candidate `v2`. | Call `goldenUnfreeze` / `golden_unfreeze` first, apply the update or discard, then re-freeze if needed. |
| `candidate_changed` | `v2` changed after `goldenReview` and no longer matches `expectedVersionHash`. | Freeze `v2`, re-run `goldenReview` with `consistent: true`, and approve using the new `candidateVersionHash`. |
| `missing_golden_keys` | `v2` is missing one or more questions present in locked `v1`. | Carry unchanged answers forward with `goldenCopyVersion` / `golden_copy_version`, or pass `allowMissingKeys: true` / `allow_missing_keys=True` to confirm intentional removal. |
| `empty_version` | Tried to lock or approve a version with zero unexpired entries. | Populate or copy entries into the version before locking/approving. |
| `lock_conflict` | Bundle is already locked to a different version (use `goldenApprove`) or unlocked (use `goldenLock`), or `expectedGoldenVersion`/`expectedLockRevision` did not match. | Inspect `goldenStatus` / `golden_status` and retry against the current lock state. |

### 1-Click Rollback (`v2 → v1`)

Previous golden versions stay intact after promotion. To roll back immediately:
1. Read `versionHash` for `v1` from `versions()` / `goldenHistory()`.
2. Call `goldenApprove` / `golden_approve` targeting `v1` with `expectedVersionHash` (passing `allowMissingKeys: true` / `allow_missing_keys=True` if `v2` added new questions not present in `v1`) and a rollback `reason`.
3. Semcache atomically restores `v1` and records `action: "rolled_back"` in `goldenHistory`.

## 4. Opt-In Organic `v2` Staging (`stageCandidateProduce` / `stage_candidate_produce`)

- **Trigger:** Occurs during `getOrSet` / `get_or_set` in `"active"` mode when a lookup requesting unfrozen `v2` hits locked `v1` and Semcache returns `stageCandidate: { bundleVersion, canonicalQuestion, needed: true }`.
- **No-op by default:** If `stageCandidateProduce` (TS) or `stage_candidate_produce` (Python) is omitted, nothing extra runs.
- **Execution:** Runs asynchronously after returning the locked `v1` answer immediately (via `waitUntil` if provided in TS, or a background thread/task in Python). Passes `(canonicalQuestion, previousAnswer)` so your producer aligns 1-to-1 with `v1`'s canonical question and avoids unnecessary rewording drift.
- **Safe write:** Writes the candidate into `hint.bundleVersion` with `onlyIfNew: true` / `only_if_new=True` (resolving `servedBundleId` if aliased) and forwards `documents` and returned `provenance`. Any `409` (`golden_locked` / `version_frozen`) or transient error is swallowed cleanly.

## 5. Client-Side Encrypted Caches & Golden Lock

- **Automatic AAD decryption:** Client-side AES-256-GCM binds `(cacheId, bundleId, bundleVersion, question)`. Because `/get` returns `servedBundleVersion` (`served_bundle_version`) and `servedBundleId` (`served_bundle_id`), both `@semcache/sdk` and `semcache-sdk` automatically decrypt locked `v1` or merged-alias responses even when the caller requested `v2`.
- **Change Review (`goldenReview`):** Unchanged vs. changed classification uses per-cache answer digests without server plaintext access; when `includeAnswers: true` / `include_answers=True` and a `Keyring` is configured, SDKs decrypt `golden` with `summary.goldenVersion` and `candidate` with `summary.candidateVersion`.
- **Carrying forward entries on client-side encrypted caches:** Server-side `goldenCopyVersion` / `golden_copy_version` applies to standard and server-side encrypted caches only (because client-side AES-256-GCM AAD binds `bundleVersion` locally). To carry forward client-side encrypted entries from `v1` to `v2`, list/decrypt entries from `v1` locally and write them to `v2` via `set`.
