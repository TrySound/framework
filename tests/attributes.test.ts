import { signal } from "@preact/signals-core";
import { afterEach, assert, beforeEach, describe, expect, it, vi } from "vitest";
import { defineApp, onDestroy } from "../src/app";

describe("attribute bindings", () => {
  let host: HTMLDivElement;
  let app: ReturnType<typeof defineApp> | undefined;

  const mount = (html: string, values: object) => {
    host.innerHTML = `<template data-app="attributes">${html}</template>`;
    app = defineApp("attributes", () => values);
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

  it("reactively binds attributes and preserves the source template", () => {
    const title = signal("Ada");
    mount('<p :title="user.profile.title" :data-name="user.profile.title"></p>', {
      user: signal({ profile: signal({ title }) }),
    });
    const element = host.querySelector("p");
    assert(element);

    expect(element.title).toBe("Ada");
    expect(element.dataset.name).toBe("Ada");
    expect(element.hasAttribute(":title")).toBe(false);
    expect(host.querySelector("template")?.content.querySelector("p")?.getAttribute(":title")).toBe(
      "user.profile.title",
    );
    title.value = "Grace";
    expect(element.title).toBe("Grace");
    expect(host.querySelector("p")).toBe(element);
  });

  it("normalizes nullish properties to null and removes missing attributes", () => {
    const value = signal<unknown>(false);
    mount('<p title="old" :title="value" :aria-expanded="value" :data-missing="missing"></p>', {
      value,
      missing: undefined,
    });
    const element = host.querySelector("p");
    assert(element);

    expect(element.getAttribute("title")).toBe("false");
    expect(element.getAttribute("aria-expanded")).toBe("false");
    expect(element.hasAttribute("data-missing")).toBe(false);
    for (const next of [0, "", true, null, undefined, "restored"]) {
      value.value = next;
      expect(element.title).toBe(String(next ?? null));
    }
  });

  it.each(["popover", "role"])("uses native %s property semantics", (name) => {
    const value = signal<unknown>(undefined);
    mount(`<div :${name}="value"></div>`, { value });
    const element = host.querySelector("div");
    assert(element);
    expect(element.hasAttribute(name)).toBe(false);
    for (const next of ["auto", "manual", "", true, false, null, "dialog", undefined]) {
      value.value = next;
      expect(element.getAttribute(name)).toBe(next == null ? null : String(next));
    }
  });

  it("uses native enumerated properties and preserves ARIA false", () => {
    mount(
      '<p :contenteditable="value" :draggable="value" :spellcheck="value" :aria-hidden="value"></p>',
      { value: false },
    );
    const element = host.querySelector("p");
    assert(element);

    expect(element.hasAttribute("contenteditable")).toBe(false);
    expect(element.draggable).toBe(false);
    expect(element.spellcheck).toBe(false);
    expect(element.getAttribute("aria-hidden")).toBe("false");
  });

  it("uses literal paths, inherited lookup, and null-safe traversal", () => {
    const user = signal<{ name: string } | null>(null);
    mount(
      '<p :title="user.name" :data-literal="count + 1" :data-inherited="inherited"></p>',
      Object.assign(Object.create({ inherited: "yes" }), { user, "count + 1": "literal" }),
    );
    const element = host.querySelector("p");
    assert(element);

    expect(element.title).toBe("null");
    expect(element.dataset.literal).toBe("literal");
    expect(element.dataset.inherited).toBe("yes");
    user.value = { name: "Ada" };
    expect(element.title).toBe("Ada");
  });

  it("treats class and style as replacement strings, without merging or object interpretation", () => {
    const classes = signal<unknown>("new");
    const styles = signal<string | null>("color: red");
    mount('<p class="old" style="display: none" :class="classes" :style="styles"></p>', {
      classes,
      styles,
    });
    const element = host.querySelector("p");
    assert(element);

    expect(element.className).toBe("new");
    expect(element.style.display).toBe("");
    expect(element.style.color).toBe("red");
    classes.value = { active: true };
    expect(element.className).toBe("[object Object]");
    classes.value = ["a", "b"];
    expect(element.className).toBe("a,b");
    classes.value = null;
    styles.value = null;
    expect(element.hasAttribute("class")).toBe(false);
    expect(element.hasAttribute("style")).toBe(false);
  });

  it.each([
    ["input", "disabled"],
    ["button", "disabled"],
    ["input", "readonly"],
    ["select", "multiple"],
    ["input", "required"],
    ["details", "open"],
    ["form", "novalidate"],
    ["div", "hidden"],
    ["div", "inert"],
    ["input", "autofocus"],
    ["div", "itemscope"],
  ])("uses boolean presence semantics for %s :%s", (tag, name) => {
    const enabled = signal<unknown>(false);
    mount(`<${tag} ${name} :${name}="enabled"></${tag}>`, { enabled });
    const element = host.querySelector(tag);
    assert(element);

    expect(element.hasAttribute(name)).toBe(false);
    for (const value of [true, false, null, undefined]) {
      enabled.value = value;
      expect(element.hasAttribute(name)).toBe(Boolean(value));
    }
  });

  it("keeps unmatched lowercase names on the attribute path", () => {
    mount('<div :disabled="no" :value="value" :scrolltop="value"></div>', {
      no: false,
      value: "42",
    });
    const element = host.querySelector("div");
    assert(element);

    expect(element.hasAttribute("disabled")).toBe(false);
    expect(element.getAttribute("value")).toBe("42");
    expect(element.getAttribute("scrolltop")).toBe("42");
    expect(element.scrollTop).toBe(0);
  });

  it.each(["input", "textarea"])("updates the current %s value, not its default", (tag) => {
    const value = signal<unknown>("first");
    mount(`<${tag} :value="value"></${tag}>`, { value });
    const element = host.querySelector<HTMLInputElement | HTMLTextAreaElement>(tag);
    assert(element);

    expect(element.value).toBe("first");
    element.value = "user edit";
    expect(value.value).toBe("first");
    value.value = 42;
    expect(element.value).toBe("42");
    expect(element.defaultValue).toBe("");
    value.value = null;
    expect(element.value).toBe("");
    value.value = undefined;
    expect(element.value).toBe("");
  });

  it.each(["input", "textarea"])(
    "avoids redundant %s value writes that disturb selection",
    (tag) => {
      const value = signal({ text: "123" });
      mount(`<${tag} :value="value.text"></${tag}>`, { value });
      const input = host.querySelector<HTMLInputElement | HTMLTextAreaElement>(tag);
      assert(input);

      input.focus();
      input.setSelectionRange(1, 2);
      const setter = vi.spyOn(input, "value", "set");
      value.value = { text: "123" };
      expect(setter).not.toHaveBeenCalled();
      expect(input.selectionStart).toBe(1);
      expect(input.selectionEnd).toBe(2);
      value.value = { text: "changed" };
      expect(setter).toHaveBeenCalledExactlyOnceWith("changed");
    },
  );

  it.each(["checked", "indeterminate"])("updates input %s as current boolean state", (property) => {
    const value = signal<unknown>(true);
    mount(`<input type="checkbox" :${property}="value">`, { value });
    const input = host.querySelector("input");
    assert(input);

    const name = property as "checked" | "indeterminate";
    expect(input[name]).toBe(true);
    expect(input.hasAttribute(property)).toBe(false);
    input[name] = false;
    value.value = "truthy";
    expect(input[name]).toBe(true);
    value.value = null;
    expect(input[name]).toBe(false);
  });

  it("initializes select value after bound options and updates native selection", () => {
    const value = signal<string | null>("b");
    mount(
      '<select :value="value"><option :value="first">A</option><option :value="second">B</option></select>',
      { value, first: "a", second: "b" },
    );
    const select = host.querySelector("select");
    assert(select);

    expect(select.value).toBe("b");
    expect(select.selectedIndex).toBe(1);
    value.value = "a";
    expect(select.selectedIndex).toBe(0);
    value.value = null;
    expect(select.value).toBe("");
    expect(select.selectedIndex).toBe(-1);
  });

  it("initializes a select after options rendered by an each block", () => {
    mount(
      '<select :value="value"><?each items as item><option :value="item.id"><?bind item.label></option><?endeach></select>',
      {
        value: "b",
        items: [
          { id: "a", label: "A" },
          { id: "b", label: "B" },
        ],
      },
    );
    expect(host.querySelector("select")?.value).toBe("b");
    expect(host.querySelector("select")?.selectedIndex).toBe(1);
  });

  it("falls back to an attribute when a native file input rejects a value", () => {
    const value = signal<string | null>(null);
    mount('<input type="file" :value="value">', { value });
    const input = host.querySelector("input");
    assert(input);

    expect(input.value).toBe("");
    value.value = "not-a-file";
    expect(input.value).toBe("");
    expect(input.getAttribute("value")).toBe("not-a-file");
    value.value = "";
    expect(input.value).toBe("");
  });

  it("supports option selected state as a property", () => {
    const selected = signal<unknown>(true);
    mount('<select multiple><option :selected="selected">A</option></select>', { selected });
    const option = host.querySelector("option");
    assert(option);

    expect(option.selected).toBe(true);
    expect(option.defaultSelected).toBe(false);
    selected.value = undefined;
    expect(option.selected).toBe(false);
  });

  it("uses native null coercion for reflected option and button values", () => {
    const value = signal<string | null>("a");
    mount(
      '<button :value="value"></button><select><option :value="value">Label</option></select>',
      { value },
    );
    expect(host.querySelector("button")?.getAttribute("value")).toBe("a");
    expect(host.querySelector("option")?.getAttribute("value")).toBe("a");
    value.value = null;
    expect(host.querySelector("button")?.getAttribute("value")).toBe("null");
    expect(host.querySelector("option")?.getAttribute("value")).toBe("null");
  });

  it("infers native properties beyond the former form allowlist", () => {
    const progress = signal<number | null>(0.5);
    mount('<progress :value="progress"></progress><div :id="id"></div>', {
      progress,
      id: "bound-id",
    });
    const element = host.querySelector("progress");
    assert(element);

    expect(element.value).toBe(0.5);
    expect(host.querySelector("#bound-id")).not.toBeNull();
    progress.value = null;
    expect(element.value).toBe(0);
  });

  it("passes objects to custom-element properties and falls back on rejected assignments", () => {
    class BindingProbe extends HTMLElement {
      payload: unknown;
      value: unknown;
      get rejected() {
        return "read-only";
      }
    }
    customElements.define("attribute-binding-probe", BindingProbe);
    const payload = signal<unknown>({ id: 1 });
    const visible = signal(false);
    const items = signal<number[]>([]);
    mount(
      `
      <attribute-binding-probe :payload="payload" :value="payload" :rejected="label"></attribute-binding-probe>
      <?if visible><attribute-binding-probe :payload="payload"></attribute-binding-probe><?endif>
      <?each items as item><attribute-binding-probe :payload="payload"></attribute-binding-probe><?endeach>
      <template><attribute-binding-probe :payload="payload"></attribute-binding-probe></template>
    `,
      {
        payload,
        visible,
        items,
        label: "fallback",
      },
    );
    const element = host.querySelector<BindingProbe>("attribute-binding-probe");
    assert(element);

    expect(element.payload).toBe(payload.value);
    expect(element.value).toBe(payload.value);
    expect(element.hasAttribute("payload")).toBe(false);
    expect(element.rejected).toBe("read-only");
    expect(element.getAttribute("rejected")).toBe("fallback");
    visible.value = true;
    items.value = [1];
    payload.value = { id: 2 };
    const probes = host.querySelectorAll<BindingProbe>("attribute-binding-probe");
    expect(probes.length).toBe(3);
    for (const probe of probes) {
      expect(probe.payload).toBe(payload.value);
    }

    expect(element.value).toBe(payload.value);
    const nested = host.querySelectorAll("template")[1];
    assert(nested);
    const inert = nested.content.firstElementChild;
    assert(inert);
    expect(inert).not.toBeInstanceOf(BindingProbe);
    expect(inert.getAttribute(":payload")).toBe("payload");
  });

  it("does not string-coerce custom-element values when comparing them", () => {
    class ValueProbe extends HTMLElement {
      value: unknown = "[object Object]";
    }
    customElements.define("custom-value-probe", ValueProbe);
    const value = signal<unknown>({ id: 1 });
    mount('<custom-value-probe :value="value"></custom-value-probe>', { value });
    const element = host.querySelector<ValueProbe>("custom-value-probe");
    assert(element);

    expect(element.value).toBe(value.value);
    element.value = "123";
    value.value = 123;
    expect(element.value).toBe(123);
    value.value = undefined;
    expect(element.value).toBeNull();
    value.value = { id: 2 };
    value.value = null;
    expect(element.value).toBeNull();
  });

  it("serializes false only for data/ARIA attributes on the attribute path", () => {
    const value = signal<unknown>(false);
    mount('<div :data-value="value" :aria-hidden="value" :unknown="value"></div>', { value });
    const element = host.querySelector("div");
    assert(element);

    expect(element.getAttribute("data-value")).toBe("false");
    expect(element.getAttribute("aria-hidden")).toBe("false");
    expect(element.hasAttribute("unknown")).toBe(false);
    value.value = 0;
    expect(element.getAttribute("unknown")).toBe("0");
    value.value = null;
    expect(element.hasAttribute("data-value")).toBe(false);
    expect(element.hasAttribute("aria-hidden")).toBe(false);
    expect(element.hasAttribute("unknown")).toBe(false);
  });

  it("falls back for read-only native properties and preserves attribute exceptions", () => {
    const form = signal<string | null>("my-form");
    const list = signal<string | null>("suggestions");
    mount(
      `
      <form id="my-form"></form><datalist id="suggestions"></datalist>
      <input :form="form" :list="list"><a :download="no" :href="no"></a><img :width="no">
    `,
      { form, list, no: false },
    );
    const input = host.querySelector("input");
    assert(input);

    expect(input.form).toBe(host.querySelector("form"));
    expect(input.list).toBe(host.querySelector("datalist"));
    form.value = "other-form";
    list.value = "other-list";
    expect(input.getAttribute("form")).toBe("other-form");
    expect(input.getAttribute("list")).toBe("other-list");
    form.value = null;
    list.value = null;
    expect(input.hasAttribute("form")).toBe(false);
    expect(input.hasAttribute("list")).toBe(false);
    expect(host.querySelector("a")?.hasAttribute("download")).toBe(false);
    expect(host.querySelector("a")?.hasAttribute("href")).toBe(false);
    expect(host.querySelector("img")?.hasAttribute("width")).toBe(false);
  });

  it("supports keyed loop locals and disposes removed bindings", () => {
    const removedName = signal("A");
    const items = signal([
      { id: "a", name: removedName },
      { id: "b", name: signal("B") },
    ]);
    mount(
      '<?each items as item, index (item.id)><input :value="item.name" :data-index="index"><?endeach>',
      { items },
    );
    const [first, second] = [...host.querySelectorAll("input")];
    assert(first && second);
    const retained = items.value[0];
    assert(retained);
    const updated = { id: "b", name: signal("Updated") };
    items.value = [updated, retained];
    expect([...host.querySelectorAll("input")]).toEqual([second, first]);
    expect(second.value).toBe("Updated");
    expect(first.dataset.index).toBe("1");
    items.value = [updated];
    removedName.value = "detached update";
    expect(first.value).toBe("A");
    expect(first.isConnected).toBe(false);
  });

  it("disposes branch and app attribute effects", () => {
    const visible = signal(true);
    const value = signal("first");
    const read = vi.fn(() => value.value);
    mount('<?if visible><p :title="value"></p><?endif>', {
      visible,
      get value() {
        return read();
      },
    });
    const first = host.querySelector("p");
    assert(first);

    visible.value = false;
    value.value = "second";
    expect(first.title).toBe("first");
    expect(read).toHaveBeenCalledTimes(1);
    visible.value = true;
    const second = host.querySelector("p");
    assert(second);
    expect(second.title).toBe("second");
    assert(app);
    app.destroy();
    value.value = "third";
    expect(second.title).toBe("second");
    expect(read).toHaveBeenCalledTimes(2);
  });

  it("leaves nested templates and their attribute bindings inert", () => {
    mount('<template :title="value"><p :title="value"></p></template>', { value: "bound" });
    const nested = host.querySelectorAll("template")[1];
    assert(nested);

    expect(nested.hasAttribute("title")).toBe(false);
    expect(nested.getAttribute(":title")).toBe("value");
    expect(nested.content.querySelector("p")?.getAttribute(":title")).toBe("value");
  });

  it.each(["innerHTML", "outerHTML", "textContent"])(
    "binds parsed :%s as an ordinary attribute without replacing DOM",
    (name) => {
      const value = signal("<b>replacement</b>");
      const title = signal("first");
      mount(`<div :${name}="value"><span :title="title">Original</span></div>`, { value, title });
      const element = host.querySelector("div");
      assert(element);
      const child = element.querySelector("span");
      assert(child);
      expect(element.getAttribute(name.toLowerCase())).toBe(value.value);
      expect(element.textContent).toBe("Original");
      expect(element.querySelector("b")).toBeNull();
      value.value = "updated";
      title.value = "second";
      expect(element.getAttribute(name.toLowerCase())).toBe("updated");
      expect(element.firstElementChild).toBe(child);
      expect(child.title).toBe("second");
    },
  );

  it("rolls back initial mount when resolving a binding throws", () => {
    const warning = vi.spyOn(console, "warn").mockImplementation(() => {});
    const value = signal("first");
    const read = vi.fn(() => value.value);
    const cleanup = vi.fn();
    host.innerHTML =
      '<template data-app="attributes"><p :title="value"></p><div :title="broken"></div></template>';
    app = defineApp("attributes", () => {
      onDestroy(cleanup);
      return {
        get value() {
          return read();
        },
        get broken() {
          throw new Error("Binding failed");
        },
      };
    });
    expect(warning).toHaveBeenCalledWith(
      expect.stringContaining('App "attributes"'),
      expect.objectContaining({ message: "Binding failed" }),
    );
    expect(host.querySelector("p")).toBeNull();
    expect(cleanup).toHaveBeenCalledOnce();
    value.value = "second";
    expect(read).toHaveBeenCalledTimes(1);
  });

  it("fails a newly activated invalid branch without affecting siblings and can recover", () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const invalid = signal(false);
    const title = signal("first");
    mount(
      '<p :title="title"></p><?if invalid><div :title="broken"></div><?else><span :title="title"></span><?endif>',
      {
        invalid,
        title,
        get broken() {
          throw new Error("Binding failed");
        },
      },
    );
    expect(() => {
      invalid.value = true;
    }).toThrow("Binding failed");
    expect(host.querySelector("div")).toBeNull();
    title.value = "second";
    expect(host.querySelector("p")?.title).toBe("second");
    invalid.value = false;
    expect(host.querySelector("span")?.title).toBe("second");
  });
});
