import { signal } from "@preact/signals-core";
import { afterEach, assert, beforeEach, describe, expect, it, vi } from "vitest";
import { defineApp } from "../src/app";

describe("iteration blocks", () => {
  let host: HTMLDivElement;
  let app: ReturnType<typeof defineApp> | undefined;

  const mount = (html: string, values: object) => {
    host.innerHTML = `<template data-app="iterations">${html}</template>`;
    app = defineApp("iterations", () => values);
  };

  beforeEach(() => {
    host = document.createElement("div");
    document.body.append(host);
  });

  afterEach(() => {
    app?.destroy();
    app = undefined;
    host.remove();
    vi.restoreAllMocks();
  });

  it("reuses positional rows and updates item and index bindings", () => {
    const items = signal(["A", "B"]);
    mount("<?each items as item, index><p><?bind index>:<?bind item></p><?endeach><b>End</b>", {
      items,
    });
    const first = host.querySelector("p");
    expect(host.textContent).toBe("0:A1:BEnd");
    items.value = ["C", "A", "B"];
    expect(host.textContent).toBe("0:C1:A2:BEnd");
    expect(host.querySelector("p")).toBe(first);
    items.value = ["D"];
    expect(host.textContent).toBe("0:DEnd");
    expect(host.querySelector("p")).toBe(first);
  });

  it("reuses unkeyed rows without declaring an index local or requiring unique items", () => {
    const items = signal(["A", "A"]);
    mount("<?each items as item><p><?bind index>:<?bind item></p><?endeach>", {
      items,
      index: "outer",
    });
    const first = host.querySelector("p");
    expect(host.textContent).toBe("outer:Aouter:A");
    items.value = ["B"];
    expect(host.querySelector("p")).toBe(first);
    expect(host.textContent).toBe("outer:B");
  });

  it("uses normal inherited lookup when selecting a loop scope", () => {
    mount("<?each items as item><?bind constructor.name><?endeach>", {
      items: [1],
      constructor: { name: "App" },
    });
    expect(host.textContent).toBe("Object");
  });

  it("allows the declared index as a key path", () => {
    const items = signal(["A", "B"]);
    mount("<?each items as item, index (index)><p><?bind item></p><?endeach>", { items });
    const first = host.querySelector("p");
    items.value = ["B", "A"];
    expect(host.querySelector("p")).toBe(first);
    expect(host.textContent).toBe("BA");
  });

  it("preserves keyed multi-node rows across replacement, insertion, removal, and reordering", () => {
    const items = signal([
      { id: 1, name: "A" },
      { id: 2, name: "B" },
    ]);
    mount(
      "<?each items as item, index (item.id)><input><p><?bind index>:<?bind item.name></p><?endeach>",
      { items },
    );
    const [first, second] = host.querySelectorAll("input");
    assert(first);
    first.value = "edited";
    items.value = [
      { id: 2, name: "Bee" },
      { id: 3, name: "C" },
      { id: 1, name: "Ay" },
    ];
    const inputs = host.querySelectorAll("input");
    expect(inputs[0]).toBe(second);
    expect(inputs[2]).toBe(first);
    expect(first.value).toBe("edited");
    expect(host.textContent).toBe("0:Bee1:C2:Ay");
    items.value = [{ id: 1, name: "A" }];
    expect(host.querySelector("input")).toBe(first);
    expect(host.textContent).toBe("0:A");
  });

  it.each([[], null, undefined, "abc", { length: 1 }, new Set([1])])(
    "renders the empty branch for %s without introducing locals",
    (value) => {
      const items = signal<unknown>(value);
      mount("<?each items as item, index><?bind item><?else><?bind item>:<?bind index><?endeach>", {
        items,
        item: "outer",
        index: "outside",
      });
      expect(host.textContent).toBe("outer:outside");
      items.value = ["A"];
      expect(host.textContent).toBe("A");
      items.value = [];
      expect(host.textContent).toBe("outer:outside");
    },
  );

  it("falls back to insertBefore when moveBefore is unavailable", () => {
    const items = signal(["A", "B"]);
    mount("<?each items as item (item)><b><?bind item></b><?endeach>", { items });
    const first = host.querySelector("b");
    Object.defineProperty(host, "moveBefore", { value: undefined });
    items.value = ["B", "A"];
    expect(host.textContent).toBe("BA");
    expect(host.querySelectorAll("b")[1]).toBe(first);
  });

  it("tracks signal-backed sources, item fields, and keys", () => {
    const name = signal("A");
    const id = signal(1);
    const items = signal([{ id, name }]);
    mount("<?each items as item (item.id)><b><?bind item.name></b><?endeach>", { items });
    const first = host.querySelector("b");
    name.value = "B";
    expect(host.textContent).toBe("B");
    expect(host.querySelector("b")).toBe(first);
    id.value = 2;
    expect(host.textContent).toBe("B");
    expect(host.querySelector("b")).not.toBe(first);
  });

  it("leaves nested templates inert and supports explicit table containers", () => {
    mount(
      "<table><tbody><?each items as item><tr><td><?bind item></td></tr><?endeach></tbody></table>" +
        "<template><?each invalid><?endeach></template>",
      { items: ["A", "B"] },
    );
    expect(host.querySelectorAll("tr")).toHaveLength(2);
    expect(host.textContent).toBe("AB");
    expect(host.querySelectorAll("template")).toHaveLength(2);
  });

  it("supports nested scopes, shadowing, and mixed conditional blocks", () => {
    const groups = signal([{ name: "A", items: ["B", "C"] }]);
    mount(
      "<?if visible><?each groups as item><?bind item.name><?each item.items as item, index><?if item><?bind item><?bind index><?endif><?endeach><?bind item.name><?endeach><?endif>",
      {
        visible: true,
        groups,
        item: "outer",
      },
    );
    expect(host.textContent).toBe("AB0C1A");
    groups.value = [{ name: "D", items: ["E"] }];
    expect(host.textContent).toBe("DE0D");
  });

  it("owns empty rows and later renders their conditional contents after reordering", () => {
    const a = { id: 1, visible: signal(false), name: "A" };
    const b = { id: 2, visible: signal(false), name: "B" };
    const items = signal([a, b]);
    mount(
      "<?each items as item (item.id)><?if item.visible><b><?bind item.name></b><?endif><?endeach>",
      { items },
    );
    items.value = [b, a];
    a.visible.value = true;
    b.visible.value = true;
    expect(host.textContent).toBe("BA");
  });

  it("disposes removed row bindings and all remaining bindings on destruction", () => {
    const count = signal(1);
    const read = vi.fn(() => count.value);
    const items = signal([1, 2]);
    mount("<?each items as item><p><?bind value></p><?endeach>", {
      items,
      get value() {
        return read();
      },
    });
    const paragraphs = [...host.querySelectorAll("p")];
    expect(read).toHaveBeenCalledTimes(2);
    items.value = [1];
    count.value = 2;
    expect(read).toHaveBeenCalledTimes(3);
    expect(paragraphs[1]?.textContent).toBe("1");
    assert(app);
    app.destroy();
    count.value = 3;
    items.value = [1, 2, 3];
    expect(read).toHaveBeenCalledTimes(3);
    expect([...host.childNodes]).toEqual([host.querySelector("template")]);
  });

  it("supports legacy markers, optional terminators, and native instructions", () => {
    mount("<!--?each items as item?--><?bind item?><!--?endeach?-->", { items: ["A"] });
    expect(host.textContent).toBe("A");
    app?.destroy();
    const template = host.querySelector("template");
    assert(template);
    template.content.replaceChildren(
      document.createProcessingInstruction("each", "items as item"),
      document.createProcessingInstruction("bind", "item"),
      document.createProcessingInstruction("endeach", ""),
    );
    app = defineApp("iterations", () => ({ items: ["B"] }));
    expect(host.textContent).toBe("B");
  });

  it("reports duplicate keys on updates, falls back to indexes, and recovers", () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const items = signal([{ id: 0 }, { id: 1 }]);
    const label = signal("Safe");
    mount("<?each items as item (item.id)><p><?bind item.id></p><?endeach><b><?bind label></b>", {
      items,
      label,
    });
    const paragraphs = [...host.querySelectorAll("p")];
    expect(() => {
      items.value = [{ id: 1 }, { id: 1 }];
    }).not.toThrow();
    expect(error).toHaveBeenCalledExactlyOnceWith(
      "Duplicate each keys: keys must be unique within their loop.",
    );
    expect(host.textContent).toBe("11Safe");
    expect([...host.querySelectorAll("p")]).toEqual(paragraphs);
    label.value = "Still working";
    expect(host.textContent).toBe("11Still working");
    items.value = [{ id: 2 }, { id: 2 }];
    expect(host.textContent).toBe("22Still working");
    expect([...host.querySelectorAll("p")]).toEqual(paragraphs);
    items.value = [{ id: 3 }];
    expect(host.textContent).toBe("3Still working");
  });

  it("reports duplicate keys on mount and renders all rows using indexes", () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const items = signal([{ id: 1 }, { id: 1 }]);
    mount("<?each items as item (item.id)><p><?bind item.id></p><?endeach><b>Safe</b>", { items });
    expect(error).toHaveBeenCalledExactlyOnceWith(
      "Duplicate each keys: keys must be unique within their loop.",
    );
    expect(host.textContent).toBe("11Safe");
    expect(host.querySelectorAll("p")).toHaveLength(2);
    items.value = [{ id: 2 }];
    expect(host.textContent).toBe("2Safe");
  });

  it("cleans up partial failed rows and recovers on a later update", () => {
    const items = signal<number[]>([]);
    const count = signal(1);
    const read = vi.fn(() => count.value);
    mount("<?each items as item><?bind value><div><?else></div><?else>Empty<?endeach><b>Safe</b>", {
      items,
      get value() {
        return read();
      },
    });
    expect(host.textContent).toBe("EmptySafe");
    expect(() => {
      items.value = [1];
    }).toThrow();
    expect(host.textContent).toBe("Safe");
    count.value = 2;
    expect(read).toHaveBeenCalledTimes(1);
    items.value = [];
    expect(host.textContent).toBe("EmptySafe");
  });

  it.each(["__proto__", "prototype", "constructor"])("accepts %s aliases and keys", (name) => {
    mount(
      `<?each items as ${name}, index (${name}.${name})><?bind ${name}.${name}>:<?bind index>;<?endeach>` +
        `<?each items as item, ${name}><?bind ${name}>;<?endeach>`,
      { items: [{ [name]: "a" }, { [name]: "b" }] },
    );
    expect(host.textContent).toBe("a:0;b:1;0;1;");
  });

  it("reads literal source and key paths", () => {
    mount("<?each items[0] as item (item.id + 1)><?bind item.name><?endeach>", {
      "items[0]": [
        { "id + 1": 1, name: "Ada" },
        { "id + 1": 2, name: "Grace" },
      ],
    });
    expect(host.textContent).toBe("AdaGrace");
  });

  it("reads an empty key path as an own property", () => {
    mount("<?each items as item ()><?bind item><?endeach>", { items: ["Ada"], "": "key" });
    expect(host.textContent).toBe("Ada");
  });

  it.each([
    "<?each items><?endeach>",
    "<?each items as item, item><?endeach>",
    "<?each items as item><?else if visible><?endeach>",
    "<?each items as item><?else><?else><?endeach>",
    "<?each items as item><?endif>",
    "<?if visible><?each items as item><?endif><?endeach>",
    "<?each items as item><div><?endeach></div>",
    "<?endeach>",
    "<?each items as item>",
  ])("rejects malformed structure: %s", (html) => {
    const warning = vi.spyOn(console, "warn").mockImplementation(() => {});
    mount(html, { items: [1], visible: true });
    expect(warning).toHaveBeenCalledOnce();
    expect([...host.childNodes]).toEqual([host.querySelector("template")]);
  });
});
