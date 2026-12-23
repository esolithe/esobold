---
name: klite-override-first
description: "Use when changing behavior currently implemented in embd_res/klite.embd. Enforces external override/shadow strategy first and treats direct klite edits as last resort. Keywords: klite, override, shadow, hook point, bundled file, upstream merge, maintenance."
argument-hint: "<target-function-or-flow>"
---

# Klite Override-First

Use this skill when a requested behavior touches logic that currently lives in embd_res/klite.embd.

## Primary Rule

- Default to external JS override/shadow in embd_res/js/*.js.
- Treat direct edits to embd_res/klite.embd as last resort.
- If a klite edit is unavoidable, restrict it to minimal hook-point wiring.

## Why

- klite.embd is a large bundled file that is frequently merged from upstream.
- Large local rewrites in klite create costly merge conflicts and regressions.
- External overrides keep behavior changes maintainable and reviewable.

## Workflow

1. Identify whether the target symbol can be overridden after klite loads.
2. Implement the behavioral change in an external JS file.
3. Use guard checks before overriding and preserve fallback to the original behavior.
4. Touch klite only if no external override can solve the requirement.
5. Keep klite diff small and limited to injection/hook points.

## Override Pattern

- Guard and preserve original:

```javascript
if (typeof window.someFunction === "function") {
  const originalSomeFunction = window.someFunction;
  window.someFunction = function (...args) {
    // custom behavior
    return originalSomeFunction.apply(this, args);
  };
}
```

- Optional capability gate:

```javascript
if (!window.myOverrideInstalled) {
  window.myOverrideInstalled = true;
  // install override once
}
```

## Klite Last-Resort Criteria

Direct klite edits are allowed only when all are true:

1. The behavior cannot be safely overridden externally.
2. The change can be expressed as a narrow hook/cut point.
3. The klite diff remains minimal and localized.
4. A note is added in the PR/change summary explaining why external override was insufficient.

## Required Validation

1. Verify behavior using both normal flow and edge flow for the target feature.
2. Confirm no unintended regressions in adjacent klite-managed features.
3. Confirm external override still works after a clean reload.
4. Confirm klite diff size remains minimal.

## Prohibited Patterns

- Large function rewrites inside klite when external override is possible.
- Broad refactors in klite for convenience.
- Introducing parallel implementations in klite and external JS without a clear handoff.

## Notes for This Repository

- For library sync and upload behavior, prefer embd_res/js/characterManager.js and dedicated override helpers.
- Keep docs/ untouched directly (generated output).
