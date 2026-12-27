# Security, Multi-Tenancy, Encryption & Common Pitfalls

## 1. Multi-Tenant, Workload & Scope Isolation

- Semcache reuses answers inside `(cache_id, bundle_id, bundle_version)`.
- **Separate workloads by cache:** Put high-volume transactional files (claims, customer contracts, tickets) in **Semantic Caches** and governed canonical policies/SOPs in dedicated **Answer Store** caches (see [`semcache-answer-store`](../../semcache-answer-store/SKILL.md)).
- **Versions separate document revisions, not people.** Always run your app's authorization check *before* querying Semcache.
- Use **separate caches with cache-scoped API keys** when tenants require hard security boundaries or different data residency regions.
- **Use least-privilege API key scopes:** Grant production apps `["cache:read", "cache:write"]` (one key per agent/service). Keep `golden_lock:bypass` strictly on staging/eval keys, `answer_store:curate` on curation/ingestion pipelines, and `golden_lock:manage` on approval/release tooling.
- Use **`bundle_id`** to separate documents, workspaces, or knowledge bases inside a cache.
- Never store user-private data (account balances, personal PII answers) inside a shared bundle — pass `cacheable: false`.
- Keep question text and metadata clean: encryption protects stored answers, not `question`, `bundle_id`, `documents[]` manifest metadata, or `provenance`. Strip credentials and unnecessary personal identifiers before querying.

## 2. Encryption Modes (Server-Side vs. Client-Side AES-256-GCM)

- **Server-Side Encryption (SSE):** Default for **Answer Stores** so human `Editor` users can inspect, verify, edit, and approve canonical answers in the Console (or use Customer KMS in AWS VPC BYOC).
- **Client-Side Answer Encryption (AES-256-GCM):** Recommended for transactional **Semantic Caches** holding PII/PHI. Answers are encrypted locally before leaving your app and decrypted locally on reads, listings, and diffs, and your encryption keys never leave your app. Semcache still sees question text, bundle IDs, versions, encrypted answer size, and a per-cache equality digest (used to check whether two answers in the same cache match without reading them). TypeScript, Python, Rust, Go, and `@semcache/mcp` share one identical key format.
- **Served-bundle AAD decryption:** Client-side AES-256-GCM binds `(cache_id, bundle_id, bundle_version, question)`. When a lookup is served from a Golden-Locked version or a merged bundle alias, Semcache returns `served_bundle_version` (`servedBundleVersion`) and `served_bundle_id` (`servedBundleId`), which the official SDKs use automatically to decrypt the answer seamlessly.
- Generate a 32-byte base64 key once:
  - TypeScript: `Keyring.generateKeyBase64()`
  - Python: `Keyring.generate_key_base64()`
- Rotate keys with zero downtime by passing the new key as `current` and older keys in `previous`.

## 3. Versioned Bundles & Cross-Version Diffs

- Compute `bundleVersion([(name, content), ...])` (TS) or `bundle_version([(name, content), ...])` (Python) whenever source documents change.
- Never overwrite an older version in place — switching to the new version invalidates stale answers instantly while keeping old versions available for `bundle.diff(v1, v2, question)`.

## 4. Common Pitfalls to Avoid

1. **Wrong Python package:** Always install `semcache-sdk`, never `pip install semcache`.
2. **Mutually exclusive options:**
   - Pass either `region` or `endpoint` (never both).
   - Pass either `expireInSeconds` / `expire_in_seconds` or `expireAt` / `expire_at` (never both).
   - Pass at most one write guard (`onlyIfNew`, `ifMatch`, or `ifRevision`).
3. **Regional `421 wrong_region` errors:** Never swallow `421` in `"active"` mode. Pin `region: "eu-central-1"` (or opt in to `followRegionRedirects: true` when connecting through `https://api.semcache.io`).
4. **Stuffing entire RAG documents into `question`:** Keep `question` focused on the user's question; represent the retrieved/source document set via `(bundle_id, bundle_version)`.
5. **Caching tool calls or partial streams:** Never cache side-effecting tool outputs, truncated `length` completions, or cancelled streams.
