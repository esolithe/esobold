---
name: character-manager-architecture
description: "Architecture and decision register for library character management across frontend manager, server-side-saving utilities, encryption helpers, klite storage hooks, and KoboldCpp /api/data backend contracts. Use before changing sync/load/delete/migration behavior."
argument-hint: "<flow-or-risk-area>"
---

# Character Manager Architecture

Use this skill before changing library behavior in these areas:

- Local storage or metadata behavior in embd_res/js/characterManager.js.
- Server save utilities in embd_res/js/serverSideSaving.js.
- Encryption/decryption wrappers in embd_res/js/encryptUtils.js.
- Core storage primitives in embd_res/klite.embd.
- Backend data API behavior in koboldcpp.py.

## Architecture Boundaries

1. Server-side save DB is the source of truth for remote persistence.
   - Why: the backend controls existence, authorization, and type/group validation.
   - Evidence: koboldcpp.py /api/data/list|get|put|delete endpoints and doesSaveExist checks.

2. Local browser storage is a working cache and offline workspace, not authoritative for remote state.
   - Why: browser state can drift from server state (failed syncs, deletes, concurrent clients).
   - Evidence: character manager loads from local first, then optionally hydrates from server.

3. remoteSyncState is optimization metadata only.
   - Why: it stores hashes for incremental sync; it must not decide semantic truth like remote encryption mode.
   - Evidence: normalizeRemoteSyncState contains hash fields only.

## Ownership Map

1. embd_res/js/characterManager.js
   - Orchestrates library UI actions, remote sync, migration, thumbnail stores, load and delete flows.

2. embd_res/js/serverSideSaving.js
   - Provides endpoint resolution, endpoint validation, auth header construction, and shared server popup flows.

3. embd_res/js/encryptUtils.js
   - Defines encrypt/decrypt envelopes, pending encrypt UI state, and crypto backend behavior.

4. embd_res/klite.embd
   - Defines indexeddb_save/indexeddb_load, canonical metadata update behavior, and getCharacterData fallback/hydration path.

5. koboldcpp.py
   - Defines /api/data contract, DB schema/view metadata, and auth gate behavior.

## Decision Register

### D1. Normalize user-facing names before key derivation
- Decision: normalize names for storage and lookup using the same sanitization class.
- Why: avoids split identity and collision bugs from punctuation/spacing differences.

### D2. Prefer stable id over display name for storage keys
- Decision: use character_<id> when id exists; fallback to normalized name only when needed.
- Why: name edits should not orphan data.

### D3. Maintain allCharacterNames as metadata index, not payload store
- Decision: keep compact metadata in allCharacterNames and fetch payloads from indexeddb/data API.
- Why: keeps list rendering cheap and avoids repeated large payload parsing.

### D4. Store thumbnails by hash in block manifests
- Decision: dedupe thumbnails through thumbnailManifest + thumbnailStoreBlock_* entries.
- Why: prevents metadata bloat and repeated base64 payload duplication.

### D5. Sync thumbnail stores before manager item payloads
- Decision: thumbnail blocks are uploaded before library entries in full sync.
- Why: metadata references thumbnail hashes; block availability should precede metadata publication.

### D6. Treat backend PUT as create-only
- Decision: overwrite semantics require explicit delete-then-put at caller level.
- Why: backend /api/data/put rejects existing names by design.
- Implementation pattern: removeFileFromServer or deleteRemoteFileByFilename before putRemoteDataFile.

### D7. Keep delete idempotent on missing remote file
- Decision: delete flow ignores "does not exist" server errors and continues metadata repair.
- Why: delete should converge state even when remote file is already absent.

### D8. Encryption mode for an operation comes from current user input, not cached markers
- Decision: operation-level encryption behavior is selected by promptForSavePassword result.
- Why: local caches cannot prove remote mode or password validity.

### D9. Migration decisions must come from remote descriptors and explicit password-difference intent
- Decision: detect encrypted/plain remote mix from getServerSaves metadata; only re-encrypt already-encrypted payloads when the user explicitly provides a different previous password.
- Why: keeps migration user-controlled and avoids expensive decrypt probes on large encrypted payloads.

### D10. Prompt for old password only on explicit password-change migration paths
- Decision: for encrypted-to-plain migration, old password is required; for encrypted-to-encrypted migration, old password remains optional and only triggers encrypted payload rewrap when it differs from the new password.
- Why: prevents unnecessary decrypt/reencrypt work while preserving an explicit key-rotation path.

### D11. Keep incremental sync hash-based, with explicit reset on migration
- Decision: remoteSyncState.itemHashes and metadataHash are used for change detection; clear them when migration rewrites remote payload encoding.
- Why: post-migration payload fingerprints are no longer comparable to prior state.

### D12. Merge remote load into local cache on demand
- Decision: getCharacterData can hydrate from server if local entry is missing and server saving is enabled.
- Why: maintains local-first UX while recovering missing entries.

### D13. Preserve schema compatibility in metadata payloads
- Decision: allCharacterMetadata carries schemaVersion and compact entries; list loader accepts legacy array or entries object.
- Why: backward compatibility across previous payload shapes.

### D14. Keep type system explicit
- Decision: Manager and ThumbnailBlock are internal management types; user-facing loaders filter these out.
- Why: prevents system rows from appearing as normal scenarios/saves.

### D15. Enforce backend metadata constraints client-side by passing valid type/group/isEncrypted
- Decision: payloads include type/group/isEncrypted aligned with backend validation expectations.
- Why: backend rejects unknown type/group and invalid encrypted flags.

### D16. Keep auth handling bearer-token based and centralized
- Decision: getAuthHeaders composes Authorization from lastUsedAdminPassword.
- Why: avoids distributed auth state and inconsistent header creation.

### D17. Keep endpoint selection centralized
- Decision: getRemoteDataEndpoint resolves remoteDataSettings override or custom_kobold_endpoint.
- Why: a single resolution policy avoids mismatched endpoint calls.

### D18. Keep endpoint capability checks asynchronous and cached
- Decision: validateRemoteDataEndpoint sets lastEndpointValidatedForRemoteSaving and feature gates usage.
- Why: avoid repeating capability probes on every call.

### D19. Keep encryption wrappers transport-agnostic
- Decision: encrypt/decrypt normalize inputs and support v2 AES-GCM envelope or legacy envelope.
- Why: live systems may contain mixed historical payloads.

### D20. Keep encrypt UI state reference-counted
- Decision: pending_encrypt increments/decrements with begin/end operations.
- Why: concurrent encrypt/decrypt tasks should not hide waiting UI prematurely.

### D21. Keep uploads bounded by concurrency limit
- Decision: runWithConcurrencyLimit drives entry uploads with LIBRARY_SYNC_CONCURRENCY_LIMIT.
- Why: balances throughput against browser/network pressure and UI responsiveness.

### D22. Keep server sync fail-fast for unexpected write failures
- Decision: item upload errors bubble to outer sync handler.
- Why: partial remote rewrites without operator visibility are riskier than explicit failure.

### D23. Keep deletion transactional from user perspective
- Decision: delete action updates remote entry, rewrites allCharacterMetadata, updates local metadata list and storage key in one flow.
- Why: avoids ghost entries and metadata/data divergence.

### D24. Keep autosave behavior as separate type path
- Decision: autosaves can sync via type Autosave and are handled separately from manager metadata sync.
- Why: autosave lifecycle and retention policy differ from normal library entries.

### D25. Preserve favorite ordering and metadata merge behavior
- Decision: updateCharacterListFromAll merges by id and sorts favorites first.
- Why: avoids duplicate rows and keeps stable UX ordering.

### D26. Keep name reservation behavior for concurrent imports
- Decision: reserveCharacterMetadata claims names before async writes and releases on failure.
- Why: prevents parallel import collisions overwriting each other.

### D27. Keep migration awaitability strict
- Decision: import/migration save helpers (`saveCharacterDataToIndexDB`, `saveDocumentToIndexDB`, `saveLorebookToIndexDB`, `saveKLiteSaveToIndexDB`, `saveKLiteScenarioToIndexDB`) return Promises; callers await them before marking completion.
- Why: prevents false completion and race conditions.

### D28. Keep manager metadata compact (no inline thumbnail blobs)
- Decision: buildCompactMetadataEntries strips thumbnail data and retains thumbnailHash.
- Why: metadata file should stay small and stable for sync/hash checks.

### D29. Keep local/remote thumbnail stores repairable
- Decision: prune/rebuild flow reconstructs manifest from live hashes and can optionally reconcile remote.
- Why: allows recovery from corruption and stale blocks.

### D30. Keep UI reopen gated on active background operations
- Decision: isLibraryLoadingPending combines upload/encrypt/waiting state before reopening library.
- Why: prevents user actions against half-finished state transitions.

### D31. All replacement writes must be explicit delete-then-put
- Decision: any flow that replaces existing remote content must remove the target filename first, then call /api/data/put.
- Why: backend PUT is create-only and will fail with "already exists" without pre-delete.
- Required coverage: manager item writes, allCharacterMetadata writes, migration rewrites, thumbnail block writes (including type fallback attempts), thumbnail manifest writes, and server save submit flow.

### D32. Persistent architecture decisions must live in repo skill/instruction files
- Decision: long-lived architecture and policy decisions must be recorded in this skill and, when enforceable, in matching instruction files.
- Why: chat/session/repo memory systems are supplemental and non-authoritative; in-repo policy must remain durable and reviewable.

### D33. Full library sync thumbnail pre-stage uses prune/rebuild flow
- Decision: `putAllCharacterManagerData` must stage thumbnails via `pruneThumbnailStoresDeep({ includeRemote: true })` before manager item uploads.
- Why: prune/rebuild path is the known-correct convergence flow for block linkage and avoids historical block over-selection seen in direct sync-only pre-stage.

### D34. Library thumbnail reads must be on-demand by block, not all-in-memory by hash
- Decision: thumbnail rendering must resolve needed hashes to manifest block ids, read block payloads from IndexedDB on demand, and only hydrate missing blocks from server when required for visible items.
- Why: retaining all thumbnails in a global hash->data cache causes unbounded RAM growth on large libraries and defeats paged thumbnail loading intent.

## User-Confirmed Policy Locks (2026-12-11)

These are explicit user decisions and are defaults unless the user asks to change them:

1. Delete encryption authority:
   - Use current prompt selection as authoritative for metadata encryption in delete flow.

2. Migration old-password behavior:
   - Do not decrypt-probe encrypted payloads during encrypted-to-encrypted sync; only re-encrypt existing encrypted payloads when the user explicitly provides a different previous password.

3. Full sync failure strategy:
   - Keep fail-fast behavior on first unexpected item write failure.

4. Metadata load decrypt policy:
   - Keep user-selected decrypt mode only (no auto-detect fallback attempts).

5. Replacement write semantics:
   - Every remote replacement path must use explicit delete-then-put, including thumbnail type fallback attempts.

6. Persistence of architecture rules:
   - Persistent architecture rules and policy locks must be captured in this skill/instruction set, not only in transient memory notes.

7. Thumbnail pre-stage strategy:
   - Full library sync must use prune/rebuild thumbnail pre-stage (`pruneThumbnailStoresDeep` with remote reconciliation) rather than direct sync-only staging, unless explicitly changed by user request.

8. Thumbnail runtime memory strategy:
   - Do not keep all thumbnail payloads in an always-growing in-memory hash cache; load thumbnail blocks on demand from IndexedDB and fetch missing blocks from server only when needed by visible items.

## Backend Contract Rules (Must Not Be Violated)

1. /api/data/put is create-only for filename.
2. /api/data/delete fails if name is missing or not present.
3. /api/data/get returns {} when missing or unauthorized.
4. /api/data/list applies auth-based visibility filters.
5. type/group names must exist in metadata tables.
6. isEncrypted must be "0" or "1".
7. encrypted payloads cannot be saved into public groups.

## Non-Negotiable Invariants For Future Edits

1. Never use local cache values as the source of truth for remote encryption semantics.
2. Never assume /api/data/put overwrites.
3. Never bypass promptForAdminPassword on remote mutate operations.
4. Never silently swallow write failures in full library sync.
5. Never mix thumbnail inline blobs into manager metadata payload when thumbnailHash is available.
6. Never perform a replacement remote write with /api/data/put unless the target filename has been removed first.
7. Never store authoritative architecture/policy decisions only in memory files.
8. Never switch full library sync thumbnail pre-stage back to direct sync-only flow without explicit user approval.
9. Never reintroduce an unbounded global thumbnail hash->data cache for normal library rendering.

## Doubt Escalation Prompts (Ask User Before Changing Behavior)

If a requested change conflicts with the policy locks above, stop and ask for explicit confirmation:

1. Should operation-level encryption mode always follow the current password prompt, even if it creates mixed-mode remote data until a full sync?
2. When encrypted remote data exists in encrypted-to-encrypted sync, should encrypted payload rewrap require explicit user-provided previous-password difference?
3. Should full sync remain fail-fast on the first write error, or switch to best-effort with per-item error reporting?
4. For missing remote files during delete, should behavior remain idempotent-success or surface as hard failure?
5. Should loadAllCharacterManagerData keep user-selected decrypt mode only, or attempt auto-detect/fallback parsing?

## Change Checklist

1. Verify frontend change still respects backend create-only PUT semantics.
2. Verify delete flow updates both remote payload and local metadata index coherently.
3. Verify encrypted and non-encrypted flows for: sync, load, delete, migration.
4. Verify thumbnail manifest/block references remain consistent after sync and prune.
5. Verify no use of remoteSyncState for semantic truth decisions.
6. Verify syntax diagnostics for touched files.
7. If a durable behavior/policy changed, update this skill and the corresponding instruction file in the same change.
8. Verify upload/import completion waits for save helper promises before clearing pending upload state.

## Fast Entry Points

1. Primary orchestration: embd_res/js/characterManager.js
2. Server utility contract: embd_res/js/serverSideSaving.js
3. Encryption contract: embd_res/js/encryptUtils.js
4. Core storage/load primitives: embd_res/klite.embd
5. Server API contract: koboldcpp.py
