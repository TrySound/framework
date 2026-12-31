# Hayloft

HTML extension that brings reactive bindings, conditions, and lists without build step.

## Install

```sh
npm install hayloft
```

JavaScript and TypeScript are supported; type declarations are included.

## Quick start

Add a template and load your app as a JavaScript module. This example assumes your toolchain resolves npm imports; in a browser without a bundler, use an import map to resolve `hayloft` to its `dist/hayloft.mjs` file.

```html
<template data-app="todos">
  <input :value="draft" @input="updateDraft">
  <button @click="add" :disabled="emptyDraft">Add</button>

  <ul>
    <?each todos as todo, index (todo.id)>
      <li><?bind index>: <?bind todo.title></li>
    <?else>
      <li>No tasks yet.</li>
    <?endeach>
  </ul>
</template>

<script type="module">
  import { defineApp, signal, computed } from 'hayloft';

  const app = defineApp('todos', () => {
    const draft = signal('');
    const todos = signal([]);
    const emptyDraft = computed(() => !draft.value.trim());

    return {
      draft, todos, emptyDraft,
      updateDraft(event) {
        draft.value = event.currentTarget.value;
      },
      add() {
        if (emptyDraft.value) return;
        todos.value = [
          ...todos.value,
          { id: crypto.randomUUID(), title: draft.value.trim() },
        ];
        draft.value = '';
      },
    };
  });
</script>
```

## Template features

| Feature | Syntax | Behavior |
| --- | --- | --- |
| Text | `<?bind user.name>` | Updates text safely; never inserts HTML. |
| Attributes and properties | `<input :value="draft" :disabled="busy">` | Uses native DOM properties where available, otherwise attributes. |
| Classes and styles | `<div :class="classes" :style="styles">` | Replaces the full class or style string. |
| Events | `<button @click="save">` | Calls a handler with the normal DOM event. |
| Element refs | `<input @ref="attachInput">` | Calls a function with the inserted element; accepts a returned cleanup. |
| Lists | `<?each items as item, index (item.id)>…<?endeach>` | Renders arrays with optional index and key. |
| Empty lists | `<?each items as item>…<?else>Empty<?endeach>` | Shows a fallback when there are no items. |

Conditions use JavaScript truthiness and render the first matching branch:

```html
<?if loading>
  <p>Loading…</p>
<?else if failed>
  <p>Something went wrong.</p>
<?else>
  <p>Ready.</p>
<?endif>
```

Blocks can nest and contain multiple sibling elements without wrappers. Loop locals shadow outer values. Stable, unique keys preserve each row's DOM identity during reordering; without keys, rows are reused by position. Non-array list values render the empty branch.

## State and paths

Import `signal`, `computed`, `effect`, `batch`, and `untracked` from `hayloft`—they are bundled Preact Signals exports.

- Read and write signals with `.value` in JavaScript; templates unwrap them automatically.
- Use `computed` for derived values, `effect` for side effects, `batch` to group updates, and `untracked` to read without subscribing.
- Plain values work, but are not independently reactive. Replace objects and arrays in signals rather than mutating them in place.
- Template values are **dot-separated paths**, such as `user.profile.name`. No calls, operators, bracket access, or inline assignments; put that logic in JavaScript.
- Nullish values render empty text; traversal stops safely at null or undefined. Missing properties produce console diagnostics.
- Form bindings are one-way: pair `:value` or `:checked` with an event handler to update state. Class/style objects and event modifiers are not supported.
- Event and ref callbacks are resolved once per element, not reactively. Use closures for state and bound `data-*` attributes for item-specific handler data.

## Mounting and cleanup

`defineApp(name, factory)` immediately mounts one matching `<template data-app="name">` into its parent. Call it after the template exists, give each app a unique name, and return values and handlers from the factory. Multiple named apps can coexist; later-inserted templates are not mounted automatically.

To show prerendered HTML before JavaScript loads, place an optional named sibling region after the template:

```html
<template data-app="counter"><p><?bind count></p></template>
<?app counter>
  <p>0</p>
<?endapp>
```

Once the template is bound, the app replaces everything between these markers, reusing the boundaries. Both marker values are cleared so later mounts cannot reclaim a live instance. Newly created boundaries are empty comments; reused native processing instructions keep their targets with empty data. Match the prerendered layout to the template to avoid layout shift. This is replacement, not hydration: existing DOM identity, listeners, and user edits are not preserved. Both markers must share the template's parent; the next sibling `<?endapp>` closes the region, so app regions must not nest as siblings. An unclosed region is silently ignored; the app mounts normally without replacing it. The app finds the first matching opening marker among the template's following siblings, leaving intervening nodes untouched. Without a matching region, mounting works as before.

`app.destroy()` removes that app's rendered DOM and disposes its bindings, listeners, and ref cleanups. It is safe to call more than once. Removing branches or list rows also cleans up their scopes; retained keyed rows keep their refs.

Use `onDestroy` synchronously inside the factory for resources you create yourself:

```js
import { defineApp, signal, onDestroy } from 'hayloft';

defineApp('clock', () => {
  const now = signal(new Date().toLocaleTimeString());
  const timer = setInterval(() => {
    now.value = new Date().toLocaleTimeString();
  }, 1000);
  onDestroy(() => clearInterval(timer));
  return { now };
});
```

For element-specific work, `@ref="attachInput"` can point to a function like `element => { element.focus(); return () => { /* cleanup */ }; }`. Ref cleanup runs before its scope's DOM is removed. User-created effects also need explicit disposal.

## Boundaries

- Use trusted templates. Text bindings escape HTML, but attribute bindings do not sanitize URLs or content.
- Keep each block's markers under the same DOM parent. Use explicit closing tags and `<tbody>` in tables.
- Preserve `<?…>` markers in HTML tooling. Both native processing instructions and their browser comment fallback work; `?>` endings work too.
- Nested `<template>` contents stay inert. Markers do not work inside `script`, `style`, `textarea`, or `title`.
- No components, raw-HTML bindings, deep reactive proxies, hydration, SSR engine, or SVG-specific bindings.

See [DESIGN.md](DESIGN.md) for detailed semantics and design decisions.
