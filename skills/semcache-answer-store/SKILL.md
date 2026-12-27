---
name: semcache-answer-store
description: Build and operate Semcache Enterprise Answer Store and Golden Lock change control in TypeScript (@semcache/sdk) and Python (semcache-sdk) apps. Covers separating Answer Stores from Semantic Caches, Server-Side vs. Client-Side AES-256-GCM encryption, deterministic bundleVersionFromManifest / bundle_version_from_manifest fingerprints with documents[] manifests, entry provenance and citations, scoped API keys (golden_lock:bypass, golden_lock:manage, answer_store:curate), and safe Golden Lock v1-to-v2 rollouts with opt-in stageCandidateProduce / stage_candidate_produce background staging. Use when governing canonical policy answers, locking verified AI responses, or implementing AI answer change control.
---

# Semcache Enterprise Answer Store & Golden Lock

Semcache **Enterprise Answer Store** turns repeated LLM answers over policies, SOPs, handbooks, and compliance documents into a governed system of record — without uploading source documents or calling LLMs on your behalf. **Golden Lock** pins live traffic to an approved `v1` answer set while you stage, compare, freeze, approve, or roll back `v2` revisions atomically.

For general semantic caching, observe-only rollout, and framework middleware (`@semcache/sdk/ai-sdk`, OpenAI, Anthropic, LangGraph, LlamaIndex), use [`semcache-integrate`](../semcache-integrate/SKILL.md).

## Step 1: Make the 5 Architecture Decisions

Settle these five choices before writing integration code:

1. **Separate Answer Stores from Semantic Caches:**
   - Use dedicated **Answer Store** caches (`kind: "answer_store"`) for canonical policies, SOPs, HR handbooks, security questionnaires, and strategic contracts (`10–500` bundles reused across multiple agents).
   - Use standard **Semantic Caches** (`kind: "cache"`) for high-volume transactional files (claims, customer contracts, tickets, patient records; `10K–1M+` bundles) so ephemeral cases do not clutter the curated catalog.
   - Existing standard caches can be promoted in place to an Answer Store without changing `cache_id` or API keys.

2. **Choose Encryption & Deployment Posture:**
   - **Answer Stores (default):** Use **Server-Side Encryption (SSE)** so non-engineering `Editor` users can inspect, verify, edit, and approve answers in the Console — or deploy **AWS VPC BYOC** using your own KMS key inside your cloud boundary.
   - **Transactional PII/PHI Semantic Caches:** Use **Client-Side AES-256-GCM Encryption** (`Keyring`); keys never leave your app, and SDKs automatically decrypt locked or aliased responses using `servedBundleVersion` / `served_bundle_version` and `servedBundleId` / `served_bundle_id`.

3. **Standardize `bundle_id`, `documents[]` Manifests & Deterministic Versions:**
   - Adopt an org-wide `bundle_id` prefix taxonomy (`sop/refund-policy`, `legal/msa-standard`, `grc/soc2-2026`, `hr/handbook`) so all agents address the same canonical bundle.
   - Never upload raw document contents. Describe the bundle's files with metadata-only `documents[]` entries (`filename`, `hash`, `sizeBytes`/`size_bytes`, plus optional `docId`/`doc_id`, `title`, `description`, `mimeType`/`mime_type`, `sourceUrl`/`source_url`, `createdAt`/`created_at`, `updatedAt`/`updated_at`).
   - Derive `bundleVersion` / `bundle_version` deterministically with `bundleVersionFromManifest` (TypeScript) or `bundle_version_from_manifest` (Python). Both produce the exact same order-independent `sha256:<64-hex>` digest across SDKs.
   - Attach `provenance` (`agent`, `model`, `promptVersion`/`prompt_version`, `citations`, `traceId`/`trace_id`) on writes for audit lineage.

4. **Issue Per-Agent Scoped API Keys (Separation of Duties):**
   - Create **one scoped API key per agent or service** so usage rollups attribute answers to each consuming agent.
   - **Production runtime app key:** `["cache:read", "cache:write"]` — serves locked `v1`, attaches `documents[]`/`provenance` on writes, and stages new candidate entries, but **cannot** bypass or mutate Golden Locks.
   - **Staging / eval runner key:** `["cache:read", "cache:write", "golden_lock:bypass"]` — explicitly previews candidate `v2` via `bypassGoldenLock: true` / `bypass_golden_lock=True` (always paired with an explicit `bundleVersion` / `bundle_version`).
   - **Curation / ingestion key:** adds `answer_store:curate` to call `upsertMetadata` / `upsert_bundle_metadata` (`title`, `description`, `tags`, `ownerTeam`/`owner_team`, `versionLabel`/`version_label`, `changeNote`/`change_note`).
   - **Approval / release automation key:** adds `golden_lock:manage` for `goldenLock`, `goldenFreeze`, `goldenUnfreeze`, `goldenCopyVersion`, `goldenApprove`, `goldenUnlock`, and `deleteVersion`.

5. **Plan Safe Golden Lock `v1 → v2` Rollouts & Opt-In Organic Staging:**
   - Keep locked Answer Store policies free of expiry TTLs (locking, freezing, and approving clear TTLs automatically); use bounded TTLs on transactional Semantic Caches.
   - When a bundle is Golden-Locked to `v1` and your app starts sending `v2`, normal `get` / `getOrSet` / `get_or_set` traffic keeps serving verified `v1` immediately with zero unapproved exposure.
   - **Opt-in background staging (`stageCandidateProduce` / `stage_candidate_produce`):** Pass this optional callback to asynchronously populate unfrozen `v2` candidates when live traffic hits `v1` and Semcache hints `stageCandidate.needed`. It is strictly a **silent no-op** if omitted, never blocks the live `v1` response, writes with `onlyIfNew: true` / `only_if_new=True`, and cleanly ignores `409` (`golden_locked` / `version_frozen`) or transient errors. On serverless runtimes (Next.js `after`, Cloudflare `ctx.waitUntil`), pass `waitUntil` so background staging completes before exit.

Read [references/golden-lock-and-manifests.md](references/golden-lock-and-manifests.md) for the full scope matrix, manifest/provenance schemas, `409` conflict handling, rollback steps, and encrypted-cache rules.

## Step 2: TypeScript Integration (`@semcache/sdk`)

Install: `npm install @semcache/sdk` (Node.js >= 22).

### Production Serving with Manifests, Provenance & Opt-In Organic Staging

```ts
import {
  SemcacheClient,
  bundleVersionFromManifest,
  type DocumentManifestEntry,
} from "@semcache/sdk";

// Production app key scopes: ["cache:read", "cache:write"] (never golden_lock:bypass)
const client = new SemcacheClient({ apiKey: process.env.SEMCACHE_API_KEY });
const store = client.cache(process.env.SEMCACHE_ANSWER_STORE_ID!);

export async function answerPolicyQuestion(params: {
  question: string;
  documents: DocumentManifestEntry[];
  runPolicyModel: (q: string, previousAnswer?: string) => Promise<{
    answer: string;
    section?: string;
    page?: string;
  }>;
  waitUntil?: (p: Promise<unknown>) => void;
}) {
  const version = await bundleVersionFromManifest(params.documents);
  const bundle = store.bundle("sop/refund-policy", version);

  return bundle.getOrSet(
    params.question,
    async () => {
      const out = await params.runPolicyModel(params.question);
      return {
        answer: out.answer,
        cacheable: true,
        provenance: {
          agent: "support-bot",
          model: "gpt-4o",
          promptVersion: "refund-v3",
          citations: [{ doc: params.documents[0]!.filename, section: out.section, page: out.page }],
        },
      };
    },
    {
      documents: params.documents,
      // Optional opt-in: stages unfrozen v2 candidates in the background on locked v1 hits.
      // Omit this option for a silent no-op.
      stageCandidateProduce: async (canonicalQuestion, previousAnswer) => {
        const out = await params.runPolicyModel(canonicalQuestion, previousAnswer);
        return {
          answer: out.answer,
          cacheable: true,
          provenance: { agent: "support-bot-stager", model: "gpt-4o", promptVersion: "refund-v3" },
        };
      },
      waitUntil: params.waitUntil,
    },
  );
}
```

### Manifest Registration, Golden Lock Review, Carry-Forward & Atomic Approval

```ts
// Ingestion/curation key needs `answer_store:curate`; approval key needs `golden_lock:manage`.
const bundleV2 = store.bundle("sop/refund-policy", v2);

// 1. Register human-readable catalog metadata & document manifest (scope: answer_store:curate)
await bundleV2.upsertMetadata({
  title: "Customer Refund Policy",
  description: "Canonical refund windows and exceptions across support channels",
  ownerTeam: "Support Ops",
  tags: ["support", "billing"],
  versionLabel: "Q4 2026 Amendment",
  changeNote: "Updated international return window from 14 to 30 days",
  documents: v2Documents,
});

// 2. Preview v2 explicitly with a staging/eval key (scope: golden_lock:bypass)
const preview = await evalStore
  .bundle("sop/refund-policy", v2)
  .get("What is the international refund window?", { bypassGoldenLock: true });

// 3. Freeze v2 so live staging cannot shift versionHash during review (scope: golden_lock:manage)
await bundleV2.goldenFreeze({ reason: "Compliance review COMP-412" });

// 4. Inspect document diffs, changed answers, and missing golden keys (scope: cache:read)
const review = await bundleV2.goldenReview(v2, {
  statusFilter: ["changed", "missing_in_candidate", "added_in_candidate"],
  includeAnswers: true,
  consistent: true,
});

// 5. Carry forward unchanged v1 answers if needed (unfreeze first if adding/copying into v2)
if (review.summary.missingInCandidateCount > 0) {
  await bundleV2.goldenUnfreeze({ reason: "Carry forward unchanged v1 answers" });
  await bundleV2.goldenCopyVersion(review.summary.goldenVersion, v2);
  await bundleV2.goldenFreeze({ reason: "Re-freeze after carry-forward" });
}

const finalReview = await bundleV2.goldenReview(v2, { includeAnswers: false, consistent: true });

// 6. Atomically promote v1 -> v2 using the exact reviewed candidateVersionHash
await bundleV2.goldenApprove({
  expectedVersionHash: finalReview.summary.candidateVersionHash,
  reason: "Approved by Legal (COMP-412)",
});
```

## Step 3: Python Integration (`semcache-sdk`)

Install: `uv add semcache-sdk` or `pip install semcache-sdk` *(never install the unrelated PyPI package `semcache`)*.

### Production Serving with Manifests, Provenance & Opt-In Organic Staging

```python
import os
from collections.abc import Callable
from semcache_sdk import (
    Client,
    DocumentManifestEntry,
    EntryProvenance,
    ProducedAnswer,
    SourceCitation,
    bundle_version_from_manifest,
)

# Production app key scopes: ["cache:read", "cache:write"] (never golden_lock:bypass)
client = Client(api_key=os.environ["SEMCACHE_API_KEY"])
store = client.cache(os.environ["SEMCACHE_ANSWER_STORE_ID"])


def answer_policy_question(
    question: str,
    documents: list[DocumentManifestEntry],
    run_policy_model: Callable[[str, str | None], str],
):
    version = bundle_version_from_manifest(documents)
    bundle = store.bundle("sop/refund-policy", version)

    def produce() -> ProducedAnswer:
        return ProducedAnswer(
            answer=run_policy_model(question, None),
            cacheable=True,
            provenance=EntryProvenance(
                agent="support-bot",
                model="gpt-4o",
                prompt_version="refund-v3",
                citations=(SourceCitation(doc=documents[0].filename, section="4.2"),),
            ),
        )

    # Optional opt-in: stages unfrozen v2 candidates in a background thread on locked v1 hits.
    # Omit `stage_candidate_produce` for a silent no-op.
    def stage_candidate(canonical_question: str, previous_answer: str | None) -> ProducedAnswer:
        return ProducedAnswer(
            answer=run_policy_model(canonical_question, previous_answer),
            cacheable=True,
            provenance=EntryProvenance(agent="support-bot-stager", model="gpt-4o"),
        )

    return bundle.get_or_set(
        question,
        produce,
        documents=documents,
        stage_candidate_produce=stage_candidate,
    )
```

### Manifest Registration, Golden Lock Review & Atomic Approval

```python
bundle_v2 = store.bundle("sop/refund-policy", v2)

# 1. Register catalog metadata & document manifest (scope: answer_store:curate)
bundle_v2.upsert_bundle_metadata(
    title="Customer Refund Policy",
    owner_team="Support Ops",
    tags=["support", "billing"],
    version_label="Q4 2026 Amendment",
    documents=v2_documents,
)

# 2. Preview v2 explicitly with a staging/eval key (scope: golden_lock:bypass)
preview = eval_store.bundle("sop/refund-policy", v2).get(
    "What is the international refund window?",
    bypass_golden_lock=True,
)

# 3. Freeze v2, review changes, and promote atomically (scope: golden_lock:manage)
bundle_v2.golden_freeze(reason="Compliance review COMP-412")
review = bundle_v2.golden_review(
    v2,
    status_filter=["changed", "missing_in_candidate", "added_in_candidate"],
    include_answers=True,
    consistent=True,
)

bundle_v2.golden_approve(
    v2,
    expected_version_hash=review.summary.candidate_version_hash,
    reason="Approved by Legal (COMP-412)",
)
```

Async Python uses `AsyncClient`, `AsyncCacheHandle`, and `AsyncBundleHandle` with identical method names and `async` callbacks.

## Step 4: Enforce Answer Store Guardrails

1. **Never set `bypassGoldenLock` / `bypass_golden_lock` in production user-facing code.** Gate it exclusively behind staging, evaluation, or Console review tooling using a key with `golden_lock:bypass`.
2. **Always pass `expectedVersionHash` / `expected_version_hash` from `goldenReview` / `golden_review` into `goldenApprove` / `golden_approve`.** Freeze the candidate before reviewing busy bundles so organic staging cannot trigger `409 candidate_changed`.
3. **Keep metadata free of raw PII/PHI.** `documents[]` manifest fields, `bundle_id`, `question`, and `provenance` are searchable metadata, not encrypted answer payloads.
4. **Never swallow `401`, `403`, or `421 wrong_region`.** Fix missing scopes (`golden_lock:bypass`, `golden_lock:manage`, `answer_store:curate`) or region pinning instead of falling back silently.

## Step 5: Verify Before Finishing

Add or update tests covering:
1. Deterministic `bundleVersionFromManifest` / `bundle_version_from_manifest` invariance under different document ordering and change when a document `hash` updates.
2. Production lookup on a locked bundle serving `v1` when requesting `v2`, without invoking `bypassGoldenLock` / `bypass_golden_lock`.
3. Opt-in `stageCandidateProduce` / `stage_candidate_produce` staging into `v2` only when `stageCandidate.needed` is true, and acting as a silent no-op when omitted.
4. Golden Lock approval rejecting stale `expectedVersionHash` (`409`) and missing golden keys unless carried forward or explicitly acknowledged.
5. Run the project's full test suite and typechecker.
