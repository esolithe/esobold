---
description: >
  Enforce override-first strategy for work related to embd_res/klite.embd and
  associated frontend behavior.
applyTo:
  - "embd_res/klite.embd"
  - "embd_res/js/**"
---

# Klite Override-First Instruction

## Required Strategy

- Default to implementing behavior changes in external JS files under embd_res/js/.
- Treat direct modifications to embd_res/klite.embd as last resort.
- When klite edits are unavoidable, only add narrow hook or delegation points.

## Decision Checklist (must satisfy before editing klite)

1. Confirm the target function or flow cannot be safely overridden from external JS.
2. Confirm a minimal hook-point change in klite can unlock the external implementation.
3. Confirm the klite patch is localized and does not rewrite broad logic.
4. Document in the change summary why direct klite editing was necessary.

## Implementation Expectations

- Prefer wrapper or shadow patterns that preserve original behavior by default.
- Use existence checks before installing overrides.
- Keep compatibility defaults unchanged when adding optional behavior controls.
- Avoid introducing duplicate logic paths between klite and external JS.

## Validation Expectations

- Verify baseline behavior still works when override path is inactive.
- Verify target behavior works when override path is active.
- Confirm no broad klite drift was introduced.

## Prohibited

- Large rewrites in embd_res/klite.embd when equivalent external override is possible.
- Convenience refactors in klite not required for hook-point exposure.
