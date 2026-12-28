import { signal } from "@preact/signals-core";
import { afterEach, assert, beforeEach, describe, expect, it, vi } from "vitest";
import { defineApp } from "../src/app";

describe("event listeners", () => {
  let host: HTMLDivElement;
  let app: ReturnType<typeof defineApp> | undefined;

  const mount = (html: string, values: object) => {
    host.innerHTML = `<template data-app="events">${html}</template>`;
    app = defineApp("events", () => values);
  };

  beforeEach(() => {
    host = document.createElement("div");
    document.body.append(host);
  });

  afterEach(() => {
    app?.destroy();
    host.remove();
    vi.restoreAllMocks();
  });

  it("passes native events with ordinary DOM callback context", () => {
    const draft = signal("");
    const add = vi.spyOn(Element.prototype, "addEventListener");
    const update = vi.fn(function (this: unknown, event: Event) {
      expect(this).toBe(event.currentTarget);
      draft.value = (event.currentTarget as HTMLInputElement).value;
    });
    mount('<input :value="draft" @INPUT=" update "><p><?bind draft></p>', { draft, update });
    const input = host.querySelector("input");
    assert(input);
    input.value = "edited";
    const event = new Event("input", { bubbles: true });
    input.dispatchEvent(event);

    expect(add).toHaveBeenCalledWith("input", update);
    expect(update).toHaveBeenCalledExactlyOnceWith(event);
    expect(host.querySelector("p")?.textContent).toBe("edited");
    expect(input.hasAttribute("@input")).toBe(false);
    expect(
      host.querySelector("template")?.content.querySelector("input")?.getAttribute("@input"),
    ).toBe(" update ");
  });

  it("uses native bubbling, cancellation, and custom events", () => {
    const child = vi.fn((event: Event) => event.preventDefault());
    const parent = vi.fn();
    const custom = vi.fn();
    mount('<div @click="parent"><button @click="child" @saved="custom">Save</button></div>', {
      child,
      parent,
      custom,
    });
    const button = host.querySelector("button");
    assert(button);
    const click = new MouseEvent("click", { bubbles: true, cancelable: true });
    expect(button.dispatchEvent(click)).toBe(false);
    expect(child).toHaveBeenCalledExactlyOnceWith(click);
    expect(parent).toHaveBeenCalledExactlyOnceWith(click);
    const saved = new CustomEvent("saved", { detail: { id: 1 } });
    button.dispatchEvent(saved);
    expect(custom).toHaveBeenCalledExactlyOnceWith(saved);
  });

  it("resolves nested paths and unwraps signals only when binding", () => {
    const first = vi.fn();
    const second = vi.fn();
    const handler = signal<unknown>(first);
    const actions = signal<{ handle: typeof handler } | null>({ handle: handler });
    mount('<button @click=" actions.handle ">Click</button>', { actions });
    const button = host.querySelector("button");
    assert(button);
    button.click();
    expect(first).toHaveBeenCalledTimes(1);
    handler.value = second;
    button.click();
    expect(second).not.toHaveBeenCalled();
    actions.value = null;
    button.click();
    actions.value = { handle: handler };
    handler.value = false;
    button.click();
    handler.value = first;
    button.click();
    expect(first).toHaveBeenCalledTimes(5);
    expect(second).not.toHaveBeenCalled();
  });

  it("does not subscribe branch selection to handlers while child bindings still track", () => {
    const visible = signal(true);
    const condition = vi.fn(() => visible.value);
    const first = vi.fn();
    const second = vi.fn();
    const handler = signal(first);
    const label = signal("first");
    mount('<?if visible><button @click="handler" :title="label"><?bind label></button><?endif>', {
      get visible() {
        return condition();
      },
      handler,
      label,
    });
    const button = host.querySelector("button");
    assert(button);
    expect(condition).toHaveBeenCalledTimes(1);
    handler.value = second;
    label.value = "second";
    expect(condition).toHaveBeenCalledTimes(1);
    expect(button.title).toBe("second");
    expect(button.textContent).toBe("second");
    button.click();
    expect(first).toHaveBeenCalledTimes(1);
    expect(second).not.toHaveBeenCalled();
    visible.value = false;
    visible.value = true;
    host.querySelector("button")?.click();
    expect(second).toHaveBeenCalledTimes(1);
  });

  it("resolves loop-local paths once and retains handlers for replacement items", () => {
    const outer = vi.fn();
    const first = vi.fn();
    const second = vi.fn();
    const items = signal([{ id: "a", actions: { handle: first } }]);
    mount(
      '<?each items as item (item.id)><button @click="item.actions.handle"></button><?endeach>',
      {
        items,
        item: { actions: { handle: outer } },
      },
    );
    const button = host.querySelector("button");
    assert(button);
    button.click();
    items.value = [{ id: "a", actions: { handle: second } }];
    expect(host.querySelector("button")).toBe(button);
    button.click();
    expect(first).toHaveBeenCalledTimes(2);
    expect(second).not.toHaveBeenCalled();
    expect(outer).not.toHaveBeenCalled();
    items.value = [];
    button.click();
    expect(first).toHaveBeenCalledTimes(2);
  });

  it("does not evaluate calls and reports non-function handlers", () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const handle = vi.fn();
    mount(
      '<button @click="handle()"></button><button @click="missing.handle"></button><button @click="value"></button>',
      {
        handle,
        "handle()": undefined,
        missing: undefined,
        value: 42,
      },
    );
    for (const button of host.querySelectorAll("button")) button.click();
    expect(handle).not.toHaveBeenCalled();
    expect(error.mock.calls).toEqual([
      ['Binding "handle()" must be a function.'],
      ['Binding "missing.handle" must be a function.'],
      ['Binding "value" must be a function.'],
    ]);
  });

  describe.each(["click", "ref"])("@%s callback validation", (name) => {
    it.each([undefined, null, false, 0, "callback", {}, signal(42)])(
      "reports non-function value %s without stopping other bindings",
      (invalid) => {
        const error = vi.spyOn(console, "error").mockImplementation(() => {});
        const valid = vi.fn();
        const count = signal(1);
        mount(
          `<button @${name}="invalid"></button><button @${name}="valid"></button><output><?bind count></output>`,
          { invalid, valid, count },
        );
        const buttons = host.querySelectorAll("button");
        expect(buttons).toHaveLength(2);
        if (name === "click") {
          buttons[0]!.click();
          buttons[1]!.click();
        }
        expect(valid).toHaveBeenCalledTimes(1);
        expect(error).toHaveBeenCalledExactlyOnceWith('Binding "invalid" must be a function.');
        count.value = 2;
        expect(host.querySelector("output")?.textContent).toBe("2");
      },
    );
  });

  it("keeps nested templates inert and does not treat @ref as an event", () => {
    const handle = vi.fn();
    mount(
      '<button @ref="handle">Ref</button><template><button @click="handle"></button></template>',
      {
        handle,
      },
    );
    const button = host.querySelector("button");
    assert(button);
    expect(handle).toHaveBeenCalledExactlyOnceWith(button);
    handle.mockClear();
    button.dispatchEvent(new Event("ref"));
    const nested = host.querySelectorAll("template")[1]?.content.querySelector("button");
    assert(nested);
    nested.click();
    expect(nested.getAttribute("@click")).toBe("handle");
    expect(handle).not.toHaveBeenCalled();
  });

  it("removes branch listeners and installs fresh listeners on reentry", () => {
    const visible = signal(true);
    const handle = vi.fn();
    mount('<?if visible><button @click="handle">Click</button><?endif>', { visible, handle });
    const old = host.querySelector("button");
    assert(old);
    old.click();
    visible.value = false;
    old.click();
    expect(handle).toHaveBeenCalledTimes(1);
    visible.value = true;
    const fresh = host.querySelector("button");
    assert(fresh);
    expect(fresh).not.toBe(old);
    fresh.click();
    expect(handle).toHaveBeenCalledTimes(2);
  });

  it("retains keyed listeners with updated data and disposes removed rows", () => {
    const items = signal([{ id: "a" }, { id: "b" }]);
    const seen: string[] = [];
    mount(
      '<?each items as item (item.id)><button :data-id="item.id" @click="handle"></button><?endeach>',
      {
        items,
        handle(event: Event) {
          seen.push((event.currentTarget as HTMLElement).dataset.id ?? "");
        },
      },
    );
    const [a, b] = host.querySelectorAll("button");
    assert(a && b);
    items.value = [{ id: "b" }, { id: "a" }];
    expect([...host.querySelectorAll("button")]).toEqual([b, a]);
    b.click();
    a.click();
    expect(seen).toEqual(["b", "a"]);
    items.value = [{ id: "b" }];
    a.click();
    expect(seen).toEqual(["b", "a"]);
    app?.destroy();
    b.click();
    app?.destroy();
    expect(seen).toEqual(["b", "a"]);
  });

  it("rolls back earlier attributes when binding the same element fails", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const add = vi.spyOn(Element.prototype, "addEventListener");
    const handle = vi.fn();
    const title = signal("initial");
    const readTitle = vi.fn(() => title.value);
    const error = new Error("attribute failed");
    mount('<button @click="handle" :title="title" :data-fail="fail"></button>', {
      handle,
      get title() {
        return readTitle();
      },
      get fail() {
        throw error;
      },
    });
    const index = add.mock.calls.findIndex(([name]) => name === "click");
    const button = add.mock.instances[index] as HTMLButtonElement;
    assert(button);

    button.click();
    title.value = "changed";
    expect(handle).not.toHaveBeenCalled();
    expect(readTitle).toHaveBeenCalledTimes(1);
    expect(button.title).toBe("initial");
    expect(host.querySelector("button")).toBeNull();
    expect(warn).toHaveBeenCalledWith('App "events" was not mounted:', error);
  });

  it("removes listeners from partially bound scopes on mount failure", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const add = vi.spyOn(Element.prototype, "addEventListener");
    const handle = vi.fn();
    mount('<button @click="handle"></button><?endif>', { handle });
    const index = add.mock.calls.findIndex(([name]) => name === "click");
    const button = add.mock.instances[index] as HTMLButtonElement;
    assert(button);
    button.click();
    expect(handle).not.toHaveBeenCalled();
    expect(host.querySelector("button")).toBeNull();
    expect(warn).toHaveBeenCalled();
  });
});
