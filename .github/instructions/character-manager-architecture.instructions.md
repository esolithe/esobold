---
description: >
  Enforce server-truth architecture and decision invariants for character
  management across frontend manager flows, server-side saving utilities,
  encryption wrappers, klite storage hooks, and KoboldCpp data API endpoints.
applyTo:
  - "embd_res/js/characterManager.js"
  - "embd_res/js/serverSideSaving.js"
  - "embd_res/js/encryptUtils.js"
  - "embd_res/klite.embd"
  - "koboldcpp.py"
---

# Character Manager Architecture Instruction

## Required Source-Of-Truth Rules

1. Treat server state as authoritative for remote data semantics.
2. Treat local cache and sync-state hashes as optimization data only.
3. Do not derive encryption semantics from local marker/cache state.

## Required API Contract Rules

1. Respect create-only semantics of /api/data/put.
2. Use delete-then-put when overwrite semantics are needed.
3. Keep delete behavior idempotent on missing remote files unless explicitly changed by user request.
4. Preserve backend validation compatibility for type/group/isEncrypted fields.

## Required Encryption Rules

1. Operation-level encryption mode must follow current user password input.
2. Migration decisions must be based on actual remote payload state plus explicit user-provided password-change intent; do not auto-probe decrypt encrypted payloads for encrypted-to-encrypted sync.
3. Keep encrypt/decrypt compatibility across envelope versions unless explicitly dropping support.

## Required Workflow

1. Read and apply .github/skills/character-manager-architecture/SKILL.md before making behavior changes.
2. If any architecture decision is ambiguous, ask the user explicit prompt questions before changing behavior.
3. Validate encrypted and unencrypted sync/load/delete paths after edits.
4. If behavior/policy semantics change, update the in-repo skill/instruction files in the same change; do not rely on memory-only notes.
5. For full library sync thumbnail staging, use prune/rebuild reconciliation flow (`pruneThumbnailStoresDeep` with remote reconciliation) unless the user explicitly requests a different strategy.
6. For runtime thumbnail rendering, use on-demand block loading (manifest -> block -> hash) and avoid unbounded global in-memory thumbnail payload caches.

## Prohibited

1. Reintroducing local marker-based truth for remote encryption state.
2. Assuming /api/data/put performs overwrite.
3. Silent best-effort partial sync behavior unless user explicitly requests it.
4. Keeping authoritative architecture decisions only in transient memory notes without updating the in-repo skill/instruction set.
5. Switching full library sync thumbnail pre-stage to direct sync-only mode without explicit user approval.
6. Reintroducing always-growing hash->data thumbnail caches that keep the full library in browser memory during normal rendering.
