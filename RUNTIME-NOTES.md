# Reactive template framework — runtime notes

Implementation guidance supporting [the design contract](DESIGN.md). These notes do not resolve the contract's remaining implementation decisions.

## App DOM ownership

Enclose rendered content in runtime-owned `app` / `endapp` markers. Generate them in the legacy comment representation (`<!--?app name-->` and `<!--?endapp-->`); this works independently of native HTML processing-instruction parsing. The opener includes the app name for diagnostics only. These are internal boundaries, not additional authoring syntax or parser instructions.

Retain only the two marker references, not a snapshot of rendered nodes. On destruction, dispose bindings first, then use a native DOM `Range` from before the opener to after the closer and call `deleteContents()`. This removes the current content and both markers, including nodes inserted since mounting, without retaining detached initial DOM or searching for matching marker names. Siblings outside the markers are preserved, and removing the source template does not affect ownership. Do not remove or move the boundary markers independently.

Measured with `npm run size` (including Preact Signals): app boundaries change the text-binding baseline from 2.10 to 2.16 kB Brotli, and 5.91 to 6.07 kB minified.

## Template binding structure and size

Keep block extraction (`readBlock`) separate from activation (`bindIf`, `bindEach`, `bindText`, and `bindElement`). All binders remain at module scope. `bindTemplate` owns cleanup collection and rollback, passing its disposer array to `bindElement`, `bindIf`, and `bindEach`. Elements do not allocate another cleanup scope, and structural binders register their effect disposer followed by region cleanup directly, without wrapper callbacks. Each template wraps its parent defer function to skip callbacks after scope disposal. Binders receive this ordinary defer function; `bindElement` handles untracked ref invocation and cleanup registration itself. Refs must not synchronously dispose their own scope; text bindings still return an individual cleanup function. Active branches and rows retain their own template scopes so they can be independently removed. Attribute and event bindings share prefix detection, path parsing, and authoring-attribute removal. `readBlock` returns a tuple rather than an object, consistent with the existing compact internal representations.

Measured with `npm run size -- --json`, including Preact Signals:

| Version | Minified + Brotli | Minified |
| --- | ---: | ---: |
| Before helper extraction (`5703846`) | 3,550 bytes | 9,614 bytes |
| Extracted helpers, before size optimization | 3,610 bytes | 9,801 bytes |
| Shared rollback helper, tuple block result, shared attribute parsing, if-based dispatch | 3,573 bytes | 9,664 bytes |
| Pass template disposers directly to `bindElement`; remove shared rollback helper | 3,558 bytes | 9,632 bytes |
| Pass template disposers to `bindIf`/`bindEach`; register effect and clear directly | 3,539 bytes | 9,608 bytes |
| Share template disposal state; restore nested-template exclusion | 3,577 bytes | 9,643 bytes |
| Move ref disposal checks into the template-owned defer wrapper | 3,580 bytes | 9,639 bytes |
| Remove support for synchronous scope disposal within refs | 3,548 bytes | 9,631 bytes |
| Guard ordinary defer callbacks at template scope; keep ref handling in `bindElement` | 3,573 bytes | 9,630 bytes |
| Use optional chaining in path resolution; share structural region removal | 3,554 bytes | 9,573 bytes |

Optional chaining replaces manual null checks in path resolution, and `bindIf`/`bindEach` share the same anchor-preserving DOM-removal helper. Child bindings are still disposed before region removal. Together these changes save 57 minified bytes and 19 Brotli bytes versus the preceding version. The current version is 41 minified bytes smaller and 4 Brotli bytes larger than before helper extraction. Shared template disposal state avoids per-element lifecycle allocations, and the inline nested-template exclusion preserves the existing inert-template behavior. All 186 browser tests and `tsc --noEmit` pass, including same-element binding rollback.

## Text binding implementation

While binding a cloned template, replace a recognized `bind` instruction with a text node. A framework-owned effect updates that node's data when its dependencies change. Keep the text node as the stable update target; no separate binding marker or node replacement is needed for subsequent updates.

## Attribute/property binding implementation

Binding behavior and exceptions live in [the design contract](DESIGN.md#attributes-and-properties). Each binding uses the shared path resolver and a scope-owned effect; failures use the existing scope/mount rollback path.

Bind children before parents so initial select values see bound options. Import the app template with `document.importNode()` so registered custom elements are upgraded before property detection. Normalize undefined to null and compare non-null properties strictly, without element-name checks or value stringification. Always attempt null resets so read-only property getters cannot bypass attribute fallback. Keep attribute equality checks to avoid redundant mutations and custom-element callbacks.

`npm run size` measures 3.41 kB Brotli and 9.30 kB minified, including Preact Signals, with native `role`/`popover` properties and nullish-to-null normalization. Capture/path defaults and optional-parent handling retain type safety without non-null assertions.

## Event listener implementation

Resolve each callback path once using the shared resolver during the existing element-attribute walk. Structural effects leave reactive tracking before binding their child scopes; attribute and text effects still track their own dependencies. Register function values directly with `addEventListener()`, without wrappers or extra effects. Handlers remain static for the element's lifetime, even when signals or retained loop locals change. Native event arguments and callback `this` behavior are unchanged. Each listener adds a matching `removeEventListener()` callback to its rendered scope's disposers, so branch/row removal, failed binding, and app destruction use the existing cleanup path. No delegation or new dependencies are needed. Leave `@ref` reserved for the future ref lifecycle.

`npm run size` measures 3.44 kB Brotli and 9.49 kB minified, including Preact Signals, versus 3.41 kB and 9.30 kB before event listeners (approximately +30 bytes Brotli and +190 bytes minified).

## Conditional implementation and bundle cost

Text bindings and conditions share one marker parser and path resolver. Import a deep clone of the template into the active document, invoke the app factory, then walk the clone to install bindings. Nested templates remain inert. Ordinary DOM does not get compiled into render functions.

Each conditional retains its opener and closer as region anchors, one selection effect, and cleanup for its active branch. Extract branch contents into inert document fragments. Keep the current branch when its condition stays truthy; switching branches disposes its bindings and nested regions before removing its DOM. Reentry deep-clones the selected fragment and binds it afresh. Branch cleanup also removes dynamically inserted top-level nodes during app destruction.

Check structure during branch extraction using a small sibling-marker stack to match mixed `if`/`each` nesting, without a separate validation pass. Ignore unused data after `endif` and `endeach`; strict closing-marker syntax diagnostics belong in the future static compiler. Check paths with `parsePath()` as scopes are bound. Inactive nested content is checked on activation, except for sibling-marker balance needed to find the enclosing closer. Initial binding failures dispose earlier effects and run app cleanups without mounting; failures during a reactive update dispose the failed scope's effects and propagate to the caller, leaving that region empty.

Historical measurements before app-range ownership, using `npm run size` (including Preact Signals):

| `defineApp` bundle | Text only, before conditions | Eager validation | On-demand checks |
| --- | ---: | ---: | ---: |
| Minified + Brotli | 2.10 kB | 2.60 kB | 2.53 kB |
| Minified | 5.91 kB | 7.28 kB | 6.99 kB |

On-demand checks save approximately 70 bytes compressed and 290 bytes minified versus eager validation. The integrated conditional implementation adds approximately 430 bytes compressed over text-only bindings, with no new dependencies or expression evaluator. These are measurements, not size limits.

With both on-demand conditional checks and app-range ownership, the combined runtime measures 2,585 bytes Brotli and 7,149 bytes minified.

## Iteration implementation

Each blocks reuse marker extraction and binding traversal. A small header parser keeps the source path separate from branch conditions. Resolve paths against nearest-first loop scopes, then the app object. Each row owns boundary comments, an item signal, an index signal only when declared, and binding cleanup. Reconcile rows with a single map keyed by the explicit key path or array position; update retained locals in a batch without tracking row bindings as dependencies of the list effect. Only explicitly keyed loops resolve keys and check duplicates. Duplicate keys report a console error and fall back to positional indexes for that update without throwing or clearing the loop. A later update with unique keys resumes keyed reconciliation; row identity is not guaranteed when switching between explicit keys and indexes. Empty-list branches bind in the enclosing scope.

Move retained rows directly, node by node, without a staging fragment. Use `moveBefore()` when available and `insertBefore()` otherwise. The fallback preserves node identity, not all browser-managed state. Removed rows dispose their bindings before their DOM range is deleted.

With iteration support and the header-parsing cleanup, `npm run size` measures 3.35 kB Brotli and 9.20 kB minified, including Preact Signals. Browser tests cover keyed and positional updates, nested scopes and conditions, empty rows and branches, cleanup, malformed markers, native/legacy instructions, and fallback movement.

### Iteration simplification experiment

Against the event/ref-enabled baseline, sharing loop-local scope construction between key resolution and row binding reduced `defineApp` from 3,576 to 3,571 bytes Brotli and from 9,766 to 9,746 bytes minified (`npm run size -- --json`). All 185 browser tests and `tsc --noEmit` pass.

Extracting row creation, removal, and movement helpers plus normalizing entries instead increased the baseline to 3,598 bytes Brotli / 9,851 bytes minified. Keeping those helpers without entry normalization still measured 3,590 / 9,805 bytes. Those variants were reverted; only shared local-scope construction and phase comments were retained. Empty-branch restructuring was not tested.

Using a labeled tuple for the parsed each header instead of an object further reduced the bundle to 3,561 bytes Brotli / 9,702 bytes minified (10 / 44 bytes smaller than shared local-scope construction alone). Tuple labels retain field documentation in TypeScript without emitted property names. All 185 browser tests and `tsc --noEmit` still pass.

Converting `Branch` to `[condition, content]` also reduced the bundle: 3,546 bytes Brotli / 9,630 bytes minified, another 15 / 72 bytes saved. Using local named destructuring (for example, `const [, rowContent] = branches[0]`) rather than nested parameter destructuring measures 3,563 bytes Brotli / 9,647 bytes minified (+17 bytes each versus indexed access). The minified bundle remains smaller than the object representation; Brotli is 2 bytes larger. All 185 browser tests and `tsc --noEmit` pass.

## Keyed DOM movement

- Use `moveBefore()` where supported and applicable to rearrange keyed nodes while preserving DOM state.
- A grouped iteration requires moving all its nodes; do not assume an atomic range move.
- Do not detach existing connected nodes through a staging fragment when state preservation is required.

The current fallback is `insertBefore()`. It preserves node identity but does not provide identical browser-managed state-preservation guarantees.

## Compatibility research and tests

Prior research recorded MDN data listing native HTML processing instructions and `<template for>` from Chrome 150, with Firefox and Safari unsupported. This is an undated research snapshot, not a verified current support claim. The referenced Chrome guide described the feature as volatile and single-engine.

Native HTML processing instructions and `<template for>` do not implement this framework's loops, conditions, subscriptions, or lifecycle cleanup.

Test marker parsing and serialization round-trips in native and fallback environments, including tables, selects, HTML minifiers, and sanitizers. These tools must preserve both native markers and their legacy comment representation. Direct SVG support remains deferred.

Compatibility research sources:

- [MDN compatibility data: ProcessingInstruction](https://github.com/mdn/browser-compat-data/blob/main/api/ProcessingInstruction.json)
- [MDN compatibility data: template](https://github.com/mdn/browser-compat-data/blob/main/html/elements/template.json)

References informing the design are listed in [the design contract](DESIGN.md#research-references).
