# Hayloft — design

Status: app mounting, destruction, signal-backed text and attribute/property bindings, if/else-if/else blocks, each blocks, event listeners, and element refs implemented.

## Purpose

A small browser-side library for reactive applications authored in native HTML templates. JavaScript supplies signals and event handlers; the runtime creates and updates only the relevant DOM regions.

The framework requires no build step. Its defining constraint is that template values are **paths, not JavaScript expressions**.

## Design principles

- Use native HTML and ordinary DOM events.
- Use explicit Preact Signals for reactivity.
- Keep state and methods in one app namespace.
- Separate element bindings from structural control flow.
- Use processing-instruction syntax for text bindings, conditions, and iterations.
- Recognize binding nodes directly instead of scanning text for interpolation tokens.
- Preserve keyed DOM identity when items move.
- Make resource ownership and destruction deterministic.
- Do not require native HTML streaming support.

## Example

`defineApp(name, factory)` immediately mounts the uniquely named matching template and returns a handle with `destroy()`. The template marker below, `data-app`, is the working spelling.

```js
import { defineApp, onDestroy, signal } from 'hayloft';
const app = defineApp('todos', () => {
  const draft = signal('');
  const todos = signal([]);

  const onOnline = () => {
    // Optional instance-specific external work.
  };
  window.addEventListener('online', onOnline);
  onDestroy(() => window.removeEventListener('online', onOnline));

  return {
    draft,
    todos,

    updateDraft(event) {
      draft.value = event.currentTarget.value;
    },

    add() {
      const title = draft.value.trim();
      if (!title) return;

      todos.value = [
        ...todos.value,
        { id: crypto.randomUUID(), title },
      ];
      draft.value = '';
    },

    remove(event) {
      const id = event.currentTarget.dataset.id;
      todos.value = todos.value.filter(todo => todo.id !== id);
    },
  };
});
```

```html
<section>
  <template data-app="todos">
    <input :value="draft" @input="updateDraft">
    <button @click="add">Add</button>

    <ul>
      <?each todos as todo, index (todo.id)>
        <li>
          <span><?bind index>: <?bind todo.title></span>
          <button :data-id="todo.id" @click="remove">Remove</button>
        </li>
      <?else>
        <li>No tasks yet.</li>
      <?endeach>
    </ul>
  </template>
</section>
```

## App definition and mounting

- `defineApp(name, factory)` immediately mounts the matching template already in the document. Multiple differently named apps may coexist; each app name must identify a unique template and be compatible with direct interpolation into a quoted CSS attribute selector. These are authoring requirements; the runtime uses `querySelector` without duplicate checks or name escaping.
- Call it after the intended templates have been parsed into the document; it does not wait for DOM readiness.
- Templates inserted later are not automatically discovered. No insertion observer is included initially.
- The matching template creates one app instance by invoking its factory. With no match, log a warning with `console.warn` and do not invoke the factory.
- The returned handle owns that instance. Its `destroy()` method destroys only that app.
- Signals may be created inside the factory so they are instance-local.
- The factory returns one object containing values, signals, and methods. There are no separate `state` and `methods` namespaces.
- Methods use ordinary JavaScript closures. There is no framework-specific `this` binding.
- The application source lives inside a marked `<template>`.
- Rendered nodes mount into that template's parent at the template's position.
- An optional `<?app name>…<?endapp>` region supplies prerendered content. A single sibling scan finds the first matching opening marker after the template, then its closing marker; intervening nodes outside the region stay untouched. Its name must match the template. Both boundaries must be siblings of the template. The next sibling `<?endapp>` closes the region; app regions must not nest as siblings. An unclosed region is silently ignored: mount normally without replacing it.
- Bind the new fragment before removing prerendered content. Reuse the supplied boundaries, clear both marker values so later mounts cannot reclaim them, replace their contents, then execute deferred refs against the connected replacement. Newly created boundaries are empty comments. Native processing instructions keep their targets with empty data. A binding failure leaves the prerendered region intact. No DOM hydration or state reconciliation is performed.
- An instance owns the DOM region between its supplied or runtime-generated boundary markers, not siblings outside that region or the entire parent. Nodes inserted or replaced inside the region belong to it and are removed on destruction. The markers themselves must remain in place until destruction.
- The source template is retained separately from the rendered instance.

```js
const app = defineApp('todos', factory);
// Later, destroy this app instance.
app.destroy();
```

`onDestroy` registers per-instance cleanup; it is not itself a destruction trigger. Nested templates remain inert: neither compile their contents nor discover apps inside them.

## Path-only template values

Examples:

```html
<?bind title>
<?bind user.profile.name>
<div :title="user.profile.name"></div>
<?if todos.length>
  <p>There are tasks.</p>
<?endif>
```

A value is a dot-separated property path. The runtime:

1. Resolves the root name from the nearest loop scope containing it (including inherited properties), then enclosing scopes, then the app object.
2. Automatically unwraps signals at the root and while traversing the path, including the final value.
3. Stops safely when an intermediate value is null or undefined, yielding undefined.
4. Uses the resolved value according to the binding type.

Consequences:

- `user.profile.name` behaves like a null-safe property traversal.
- An explicitly undefined text value renders as empty text; absent properties report a binding error.
- Loop locals can shadow outer names.
- `todos.length` reads the array length; `todos.length > 0` looks up a literal `length > 0` property rather than evaluating a comparison.
- `<?bind path>` creates text, never raw HTML.

Not supported:

- Calls: `format(user.name)`.
- Operators: `!busy`, `count + 1`, or `a ?? b`.
- Bracket access: `items[0]` or `items[selected]`.
- Inline object or array literals.
- Assignments or arbitrary JavaScript evaluation.
- A framework-specific computed-property API.

Derived logic belongs in JavaScript. No `eval` or `new Function` is needed for path resolution.

## Reactivity

Use explicit Preact Signals, bundled and re-exported by `hayloft`. Import `signal`, `computed`, `effect`, `batch`, and `untracked` from `hayloft` so application state and runtime bindings share the same Signals instance.

```js
const count = signal(0);
const user = signal({ name: 'Ada' });

count.value++;
user.value = { ...user.value, name: 'Grace' };
```

- Plain values are allowed but are not independently reactive.
- Framework binding effects subscribe to the signals they read.
- Templates do not write `.value`; the resolver unwraps signals.
- Native Preact Signals semantics apply. The framework does not add deep proxies.
- Mutating `user.value.name` alone does not notify subscribers; replacing the containing signal value does.
- Arrays follow the same rule: assign a new array or otherwise perform an update that notifies the signal.

## Element bindings

### Text

```html
<p>Hello, <?bind user.name>!</p>
```

`<?bind path>` is the canonical text-binding syntax. Resolve the path, automatically unwrap signals, and bind the result to a text node. Null and undefined produce empty text; HTML is never interpreted.

Reactive updates preserve the bound text node's identity.

`bind` is a standalone instruction, not a block, and has no closing marker. It uses the same native-processing-instruction and legacy-comment normalization as structural markers.

Marker-looking text inside attributes or text-parsing contexts does not create a binding; use `:attribute` bindings where appropriate.

### Attributes and properties

```html
<input :value="draft" :disabled="busy">
<input type="checkbox" :checked="selected">
<div :hidden="hidden" :class="classes" :style="styles"></div>
```

Use Preact-style property detection: on HTML elements, bind an existing property (`name in element`) unless the name is an explicit attribute-only exception. Otherwise bind an attribute. There is no form-property allowlist or boolean-attribute table.

- Assign property values directly, normalizing undefined to null. Native setters perform their own coercion: input/textarea values clear on null, while ordinary string properties may become `"null"`. Custom-element properties receive null or objects unchanged.
- Compare non-null property values strictly against current DOM state before assigning. Always apply null resets so read-only getters returning null still reach attribute fallback (for example unresolved `form`/`list` references). Custom-element values retain their types. Changing an input binding from `"123"` to `123` may cause a redundant write; there is no special coercion-aware comparison.
- If property access or assignment throws, fall back to the attribute path.
- Attributes remove null, undefined, and false, except that `aria-*` and `data-*` serialize false as `"false"`. Other values use `String(value)`.
- Keep `width`, `height`, `href`, and `download` on the attribute path to preserve their attribute semantics. Keep `style` there for string replacement semantics. `role` and `popover` use native properties: null removes their attributes, while booleans are stringified by native setters rather than treated as presence toggles. Read-only properties such as `form` and `list` use the assignment fallback rather than explicit exceptions.

HTML parsing lowercases binding names. Thus `:readonly` falls back to an attribute rather than assigning `readOnly`; true gives presence and false gives absence. CamelCase-only properties such as `scrollTop` are not reachable through parsed `:scrolltop`. There is no casing map or separate property syntax. On the attribute path, a string `"false"` remains present; use it explicitly for enumerated attributes such as `:contenteditable` when false must not mean removal. Existing boolean properties use their native coercion instead.

Install parent element bindings after child bindings so initial select values see bound options. Bindings are one-way and do not listen for user edits. A select's value effect does not automatically rerun when only its options change. `select :value` uses the native single-value setter, not array selection. File inputs still reject nonempty live values; rejected assignments fall back to a value attribute without selecting a file.

Clone the app template into the active document using `document.importNode()` so already-defined custom elements are upgraded before property detection. Custom elements defined after binding are not automatically rebound. Bound `:name` authoring attributes are removed from the rendered clone, not the source template. Nested templates remain entirely inert.

HTML-lowercased names such as `textcontent`, `innerhtml`, and `outerhtml` bind ordinary attributes, not the camelCase DOM properties. They do not replace DOM or interpret HTML.

Class and style are ordinary string-valued attribute bindings:

```html
<div :class="appearance.classes" :style="appearance.styles"></div>
```

There is no class/style object interpretation, array handling, merging, or special directive syntax. Their update behavior is the same ordinary attribute replacement policy used for other such attributes.

Use `:hidden` for visibility and explicit property bindings with event handlers for form input.

### Events

The `@` prefix declares callbacks. Names represent ordinary DOM events except for the reserved lifecycle callback `@ref`, described below.

```html
<input :value="draft" @input="updateDraft">
<button :data-id="item.id" @click="remove">Remove</button>
```

- The binding value is a path, not an expression or call (for example `@click="actions.remove"`).
- Resolve it once when binding the element using the same path rules as attributes: nearest loop scope first, then the app object, with signal unwrapping and null-safe traversal. Resolution is untracked; handlers remain static for the element's lifetime, including retained loop rows. Non-function values (including undefined and null) log a console error and are not registered; the rest of the app continues mounting. Absent properties also report a binding error.
- Register the resolved callback directly with `addEventListener`; ordinary DOM callback `this` behavior applies (the current element).
- Remove event authoring attributes from the rendered clone, not the source template. Remove listeners when their rendered scope is disposed.
- Pass the normal DOM event, without injected arguments or loop context.
- Use bound attributes when a handler needs item-specific information.
- Do not introduce special method `this` semantics.

```js
remove(event) {
  const id = event.currentTarget.dataset.id;
}
```

Event names are lowercase, matching HTML attribute-name normalization. Case-sensitive custom event names are outside the initial scope.

Event modifiers, delegated events, and dynamic event names are not part of the initial design. A custom DOM event named `ref` cannot be bound with `@ref`; that name is reserved for element refs.

### Element refs

```html
<input @ref="attachInput" :value="draft" @input="updateDraft">
```

```js
defineApp('editor', () => {
  const draft = signal('');

  return {
    draft,

    attachInput(element) {
      element.focus();
      const observer = new ResizeObserver(() => {
        // Measure the element.
      });
      observer.observe(element);
      return () => observer.disconnect();
    },

    updateDraft(event) {
      draft.value = event.currentTarget.value;
    },
  };
});
```

- `@ref` names a callback path resolved once when the element is bound, using the same nearest-loop-scope, enclosing-scope, then app lookup as events. It is not an expression or a dynamically rebound handler. Like event handlers, refs must resolve to functions; non-function values log a console error and are skipped without stopping the app.
- Unlike event callbacks, the method receives the actual element, not an event. No framework-specific `this` binding is introduced.
- Invoke it synchronously after the rendered scope and its ancestors are inserted and its initial bindings and event listeners are installed. New iteration refs wait until row reconciliation finishes. Attachment means insertion into the owning rendered region, not an `isConnected` check.
- Invoke it outside reactive dependency tracking. Signal reads inside the callback do not subscribe the ref or cause it to rerun.
- The callback may return a cleanup function. That cleanup belongs to the element's rendered scope, not the app-level `onDestroy` registry. Synchronously disposing that scope from within its ref callback is unsupported.
- Run cleanup once before the element's DOM is removed, whether through branch removal, iteration removal, or app destruction.
- Re-entering a removed branch invokes refs again with fresh elements.
- Reordering a retained keyed iteration does not clean up or reinvoke its refs. Updating bindings or replacing the item object for a retained iteration does not reinvoke them either.
- Refs do not provide implicit element storage, ref objects, or collections. Use ordinary JavaScript closures when another handler needs access to an element.

Relative invocation order among multiple refs is not an authoring guarantee. Pending callbacks are skipped if their scope is disposed before attachment. A throwing ref is reported with `console.error`; rendering and bindings remain active, and remaining refs still run. Side effects performed before the throw are not rolled back, and the failed callback supplies no cleanup. Previously returned ref cleanups participate in scope disposal; throwing cleanups retain the runtime's existing error behavior.

## Marker syntax

Text bindings and structural directives use processing-instruction-shaped HTML:

```html
<?bind path>

<?if path>
<?else if path>
<?else>
<?endif>

<?each path as item, index (item.id)>
<?else>
<?endeach>
```

Use `>` as the canonical terminator. HTML also permits `?>`; the runtime should normalize either representation.

The marker target identifies the operation. The remaining instruction data is parsed by the framework, not as JavaScript and not as pseudo-attributes. `bind` accepts one path and does not participate in the structural block stack.

HTML processing instruction targets must start with an ASCII letter or underscore; subsequent characters may also include digits and hyphens. `bind` is valid; punctuation-only shorthand such as `<?: path>` is not a valid processing instruction and is not supported.

Use `endif` and `endeach` rather than a generic `end`. Native streaming's range matcher recognizes nested native `start`/`end` markers, not framework `if`/`each` blocks; reusing `end` could terminate a native range prematurely. Leave `start`, `end`, and `marker` to [native streaming](https://html.spec.whatwg.org/multipage/scripting.html#the-template-element).

Slash closers such as `<?/each>` are not used because `/` cannot begin an HTML processing-instruction target.

### Conditions

```html
<?if loading>
  <p>Loading…</p>
<?else if failed>
  <p>Could not load content.</p>
<?else>
  <p>Ready.</p>
<?endif>
```

- Conditions accept paths and use JavaScript truthiness.
- Evaluate branches in order and render the first matching branch, or the final else branch.
- If no branch matches and there is no else, render an empty region.
- Switching branches disposes the previous branch's bindings, listeners, and nested regions.
- Re-entering a removed branch creates fresh branch DOM.
- App-level `onDestroy` callbacks do not run on branch removal.

### Iteration

Adapt [Svelte's each-header structure](https://svelte.dev/docs/svelte/each): a source followed by an item local, optional index, and optional parenthesized key. Keep those familiar scope and identity concepts, but restrict the source and key to paths rather than JavaScript expressions:

```html
<?each items as item>
<?each items as item, index>
<?each items as item (item.id)>
<?each items as item, index (item.id)>
```

- The source is a path.
- Only arrays are iterated.
- Empty arrays, undefined values, null, and non-arrays produce zero iterations.
- The item name is a local binding.
- The optional index is zero-based and updates after insertion, removal, or reordering.
- Nested loops have independent lexical scopes.
- The optional parenthesized key is a path, not a call.
- An iteration can contain any number of sibling nodes without an additional wrapper.

Not included: destructuring, rest patterns, item-less loops, arbitrary key expressions, or iteration over general iterables/array-like objects.

### Empty-list branch

```html
<?each items as item (item.id)>
  <h2><?bind item.name></h2>
  <p><?bind item.description></p>
<?else>
  <p>Nothing here.</p>
<?endeach>
```

The else branch renders whenever the source produces zero iterations, including non-array sources. Item and index locals are not in scope in that branch.

### Keys and DOM identity

- Without a key, use positional identity: reuse iteration DOM by array position.
- With a key, preserve each item's DOM identity across reorderings.
- Keys must be unique within their loop and stable across updates. Strings and numbers are the recommended key types.
- Diagnose duplicate keys.
- An existing keyed iteration must read a replacement item object and its current index without recreating its DOM.
- Each iteration owns a DOM range, including iterations that currently render no visible nodes.

Positional rendering is suitable for simple lists, but it does not preserve item-specific DOM state across insertion, deletion, or reordering. Stable keys are recommended for mutable lists and form controls.

DOM identity does not by itself guarantee preservation of browser-managed state during moves. Supported environments and state-preservation guarantees remain to be finalized; see [runtime notes](RUNTIME-NOTES.md#keyed-dom-movement).

## Parsing and structural validation

Check structural markers while binding each rendered scope; there is no separate whole-template validation pass. Extract a conditional's branches before creating its selection effect. Inactive branch contents are checked only when activated, though their same-parent opener/closer markers must still balance for the enclosing scan to succeed.

- Track sibling-marker depth to associate nested openers, branch separators, and closers.
- Reject missing, extra, or mismatched closers.
- Ignore unused data after `endif` and `endeach` at runtime; strict authoring-syntax diagnostics belong in the future static compiler.
- Reject duplicate else branches, branches after else, and `else if` inside an each block.
- Require a block's opener, branch separators, and closer to share a DOM parent.
- Permit whole elements and nested blocks inside a region, but not blocks crossing element boundaries.
- Whitespace and comments are ordinary content, not obstacles to marker association.
- Treat nested `template` elements as inert boundaries: do not traverse or compile their contents, validate their internal markers, or discover nested apps there.
- Do not implicitly extend an unclosed framework block to the end of its parent.

Expose structural failures as developer-facing diagnostics explaining that markers must share a DOM parent and that implicit elements or omitted end tags may have changed the parsed structure. Include the relevant marker text and actionable guidance, such as adding an explicit `tbody` or closing tags. DOM parsing does not reliably preserve source line numbers, so diagnostics must not require them.

Do not guess structural repairs. If initial binding fails, dispose effects created so far, run registered app cleanups, warn with the app identity, and mount nothing. A malformed inactive branch may be discovered only when activated: dispose effects created in the failed scope, leave that region empty, and propagate the error through the triggering reactive update. Other mounted regions remain intact, and switching to a valid branch can recover.

The runtime sees the parsed DOM, not the original HTML source. [HTML parsing](https://html.spec.whatwg.org/multipage/parsing.html) can insert elements and imply end tags, changing marker placement before the framework sees it. A block that appears balanced in source may therefore cross DOM parents. Author explicit structural containers and closing tags; validate the resulting DOM rather than guessing the intended source structure.

For example:

```html
<table>
  <tbody>
    <?each rows as row (row.id)>
      <tr><td><?bind row.name></td></tr>
    <?endeach>
  </tbody>
</table>
```

Markers are unsupported in text-parsing contexts such as `script`, `style`, `textarea`, and `title`, where marker-looking source does not become an instruction node.

Structural nesting determines evaluation order.

## Lifecycle and ownership

- Framework-created effects, listeners, ref cleanups, and nested ranges belong to their rendered scope.
- Removing a conditional branch or loop iteration disposes that scope.
- Calling the app handle's `destroy()` disposes its scopes, removes its rendered DOM, and releases framework references to instance state. Other named apps are unaffected.
- `onDestroy(callback)` is importable and registers app-level cleanup during synchronous factory execution.
- Calling it outside an active factory logs a helpful message with `console.error` and does not register the callback or throw.
- Registered callbacks run once when the app is destroyed.
- Destruction is idempotent. Cleanup callbacks must not throw: a thrown error propagates and stops subsequent callbacks, but rendered DOM is still removed.
- Signals themselves do not require disposal: unreachable signals are garbage-collected.
- User-created effects, subscriptions, timers, and other external resources need explicit cleanup. Merely creating them inside the factory does not automatically make them framework-owned.

The initial implementation runs app cleanup callbacks in registration order without error aggregation. Binding failures dispose partially created framework effects; failed initial binding also runs registered app cleanups. Factory failures still have no automatic rollback: factories must clean up their own resources if initialization fails.

## Browser compatibility and native streaming

The framework must recognize both:

1. Native `ProcessingInstruction` nodes, using their target and data.
2. The comment representation produced by browsers without HTML processing instruction support.

Both representations have identical framework semantics, including for `bind`. Normalize native PI target/data and legacy comment framing into the same instruction representation before validating operands or compiling bindings.

For example, `<?bind user.name>` produces native target `bind` with data `user.name`, or legacy comment data `?bind user.name`. With the optional `?>` terminator, legacy comment data includes a final `?`; remove that framing character during normalization.

Framework keywords are lowercase; recognize exact marker prefixes and leave unrelated comments unchanged. Comments matching framework marker syntax, such as `<!--?bind user.name-->`, are reserved for framework instructions in every browser because their source origin cannot be distinguished in legacy DOMs.

Instruction data is literal: HTML character references in paths are not decoded. Do not depend on processing-instruction pseudo-attribute APIs for path operands or each headers.

No native streaming support or streaming polyfill is required. Applications using native out-of-order streaming need their own browser-support policy.

Build tools, HTML minifiers, and sanitizers must preserve framework markers, including their legacy comment representation. Parsing/serialization round-trips need tests in both native and fallback environments. The compatibility research snapshot lives in [runtime notes](RUNTIME-NOTES.md#compatibility-research-and-tests).

## Safety boundaries

- `<?bind path>` inserts text, not executable HTML.
- Template resolution does not evaluate arbitrary JavaScript.
- Paths are trimmed and split on dots, with each segment treated as a literal property name. Resolution uses normal JavaScript property lookup, including inherited properties and getters, without reserving property names or validating path syntax. Absent root or nested properties log a console error with the path only through the missing segment (for example, `Binding "user.profile" not found.`), then resolve to `undefined` without preventing the app from mounting. Existing properties set to `undefined` are valid, and nullish intermediates still yield `undefined`; expressions and bracket notation are not evaluated.
- Attribute binding is not a general sanitizer for untrusted URLs or content.
- Trusted application templates are the initial authoring model.

## Explicit non-goals for the initial version

- Arbitrary JavaScript expressions in templates.
- Mustache interpolation, shorthand text-binding aliases, or raw-HTML binding instructions.
- Framework computed-property declarations or deep reactive proxies.
- `v-model`, `v-show`, or special class/style directives.
- Attribute-based structural directives alongside marker equivalents.
- Components, transitions, hydration, or an SSR/streaming engine.
- General iterable support or full Svelte/Vue template compatibility.
- Direct SVG bindings or SVG-specific attribute/property support.
- Automatic mounting of later-inserted templates or compilation/discovery inside nested templates.
- Explicit property-binding syntax or casing maps, and DOM-replacing bindings such as `textContent`, `innerHTML`, and `outerHTML`.

## Remaining implementation decisions

These do not change the agreed authoring model:

1. Final template marker, duplicate-definition handling, and any future explicit remount behavior. Initial mounting is immediate; the handle's `destroy()` destroys its single owned instance.
2. Future changes to the property-detection exception set; current routing is pinned under Attributes and properties.
3. `moveBefore()` browser requirements and fallback guarantees.
4. Missing-method diagnostics. Text-binding paths use the literal lookup behavior specified under Safety boundaries.
5. Scheduling/batching semantics for DOM effects and a way to await completed DOM updates if needed.
6. Cleanup ordering and error reporting, including failed factory/mount cleanup, plus relative invocation order among element refs.
7. Marker compatibility tests across tables, selects, serialization, minifiers, and browsers with/without native PI support. Direct SVG support is deferred.

Implementation guidance is collected in [runtime notes](RUNTIME-NOTES.md).

## Research references

Sources informing the marker syntax, parsed-DOM constraints, iteration syntax, and DOM identity decisions:

- [HTML: processing instruction syntax](https://html.spec.whatwg.org/multipage/syntax.html#processing-instructions)
- [HTML: template elements and native marker matching](https://html.spec.whatwg.org/multipage/scripting.html#the-template-element)
- [HTML: parsing](https://html.spec.whatwg.org/multipage/parsing.html)
- [DOM: ProcessingInstruction](https://dom.spec.whatwg.org/#interface-processinginstruction)
- [DOM: moveBefore](https://dom.spec.whatwg.org/#dom-parentnode-movebefore)
- [Svelte: each blocks](https://svelte.dev/docs/svelte/each)
- [Chrome: Out-of-Order HTML Streaming](https://developer.chrome.com/docs/modern-web-guidance/guides/performance/out-of-order-html-streaming)

Browser compatibility research sources are retained with the snapshot in [runtime notes](RUNTIME-NOTES.md#compatibility-research-and-tests).
