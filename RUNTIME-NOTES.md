# Reactive template framework — runtime notes

Implementation guidance supporting [the design contract](DESIGN.md). These notes do not resolve the contract's remaining implementation decisions.

## Text binding implementation

During compilation, replace a recognized `bind` instruction with a text node. A framework-owned effect updates that node's data when its dependencies change. Keep the text node as the stable update target; no separate binding marker or node replacement is needed for subsequent updates.

## Keyed DOM movement

- Use `moveBefore()` where supported and applicable to rearrange keyed nodes while preserving DOM state.
- A grouped iteration requires moving all its nodes; do not assume an atomic range move.
- Do not detach existing connected nodes through a staging fragment when state preservation is required.

The fallback policy for environments without applicable `moveBefore()` support remains unresolved. Conventional insertion/move operations preserve node identity but do not provide identical browser-managed state-preservation guarantees.

## Compatibility research and tests

Prior research recorded MDN data listing native HTML processing instructions and `<template for>` from Chrome 150, with Firefox and Safari unsupported. This is an undated research snapshot, not a verified current support claim. The referenced Chrome guide described the feature as volatile and single-engine.

Native HTML processing instructions and `<template for>` do not implement this framework's loops, conditions, subscriptions, or lifecycle cleanup.

Test marker parsing and serialization round-trips in native and fallback environments, including tables, selects, HTML minifiers, and sanitizers. These tools must preserve both native markers and their legacy comment representation. Direct SVG support remains deferred.

Compatibility research sources:

- [MDN compatibility data: ProcessingInstruction](https://github.com/mdn/browser-compat-data/blob/main/api/ProcessingInstruction.json)
- [MDN compatibility data: template](https://github.com/mdn/browser-compat-data/blob/main/html/elements/template.json)

References informing the design are listed in [the design contract](DESIGN.md#research-references).
