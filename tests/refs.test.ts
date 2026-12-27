import { signal } from "@preact/signals-core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { defineApp } from "../src/app";

describe("element refs", () => {
  let host: HTMLDivElement;
  let app: ReturnType<typeof defineApp> | undefined;
  const mount = (html: string, values: object) => {
    host.innerHTML = `<template data-app="refs">${html}</template>`;
    app = defineApp("refs", () => values);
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

  it("runs synchronously after insertion, all bindings, and listeners", () => {
    const click = vi.fn();
    const attach = vi.fn((element: HTMLButtonElement) => {
      expect(element.isConnected).toBe(true);
      expect(element.title).toBe("ready");
      expect(host.querySelector("p")?.textContent).toBe("ready");
      expect(element.hasAttribute("@ref")).toBe(false);
      element.click();
    });
    mount('<button @ref="attach" :title="label" @click="click"></button><p><?bind label></p>', {
      attach,
      click,
      label: signal("ready"),
    });
    expect(attach).toHaveBeenCalledTimes(1);
    expect(click).toHaveBeenCalledTimes(1);
  });

  it("defers deeply nested branches and rows on initial and later insertion", () => {
    const visible = signal(true);
    const items = signal(["a"]);
    const attach = vi.fn((element: Element) => {
      expect(element.isConnected).toBe(true);
      expect(host.querySelector("footer")?.textContent).toBe("ready");
    });
    mount(
      '<?if visible><section><?each items as item><?if visible><span @ref="attach"><?bind item></span><?endif><?endeach></section><?endif><footer>ready</footer>',
      {
        visible,
        items,
        attach,
      },
    );
    expect(attach).toHaveBeenCalledTimes(1);
    visible.value = false;
    visible.value = true;
    expect(attach).toHaveBeenCalledTimes(2);
    items.value = ["a", "b"];
    expect(attach).toHaveBeenCalledTimes(3);
  });

  it("releases new keyed refs after the final row order is established", () => {
    const items = signal([{ id: "a" }, { id: "b" }, { id: "c" }]);
    const orders: string[][] = [];
    const cleaned: Element[] = [];
    const attach = vi.fn((element: Element) => {
      orders.push([...host.querySelectorAll("span")].map((node) => node.textContent ?? ""));
      return () => {
        expect(element.isConnected).toBe(true);
        cleaned.push(element);
      };
    });
    mount('<?each items as item (item.id)><span @ref="attach"><?bind item.id></span><?endeach>', {
      items,
      attach,
    });
    const [a, b, c] = host.querySelectorAll("span");
    expect(orders).toEqual([
      ["a", "b", "c"],
      ["a", "b", "c"],
      ["a", "b", "c"],
    ]);
    items.value = [{ id: "c" }, { id: "a" }, { id: "d" }];
    expect(orders.at(-1)).toEqual(["c", "a", "d"]);
    expect(attach).toHaveBeenCalledTimes(4);
    expect([...host.querySelectorAll("span")].slice(0, 2)).toEqual([c, a]);
    expect(cleaned).toEqual([b]);
    app?.destroy();
    app?.destroy();
    expect(cleaned).toHaveLength(4);
  });

  it("cleans branches and empty branches once and uses fresh refs on reentry", () => {
    const visible = signal(true);
    const items = signal<string[]>([]);
    const cleanup = vi.fn();
    const attach = vi.fn(() => cleanup);
    mount(
      '<?if visible><?each items as item><i @ref="attach"></i><?else><b @ref="attach"></b><?endeach><?endif>',
      { visible, items, attach },
    );
    expect(attach).toHaveBeenCalledTimes(1);
    items.value = ["a"];
    expect(cleanup).toHaveBeenCalledTimes(1);
    expect(attach).toHaveBeenCalledTimes(2);
    visible.value = false;
    expect(cleanup).toHaveBeenCalledTimes(2);
    visible.value = true;
    expect(attach).toHaveBeenCalledTimes(3);
    app?.destroy();
    expect(cleanup).toHaveBeenCalledTimes(3);
  });

  it("resolves scoped and app callbacks, ignores invalid paths, and does not track ref reads", () => {
    const visible = signal(true);
    const read = signal(0);
    const attach = vi.fn(() => {
      read.value;
    });
    const local = vi.fn(() => {
      read.value;
    });
    mount(
      '<?if visible><?each items as actions><i @ref="actions.attach"></i><?endeach><b @ref="actions.attach"></b><b @ref="missing"></b><b @ref="value"></b><b @ref="actions.attach()"></b><?endif>',
      {
        visible,
        items: [{ attach: local }],
        actions: { attach },
        value: 42,
      },
    );
    expect(attach).toHaveBeenCalledTimes(1);
    expect(local).toHaveBeenCalledExactlyOnceWith(host.querySelector("i"));
    read.value++;
    expect(local).toHaveBeenCalledTimes(1);
    expect(attach).toHaveBeenCalledTimes(1);
    expect(host.querySelectorAll("i")).toHaveLength(1);
  });

  it("resolves enclosing loop scopes and retains callbacks for keyed replacement items", () => {
    const cleanup = vi.fn();
    const first = vi.fn(() => cleanup);
    const second = vi.fn();
    const appAttach = vi.fn();
    const groups = signal([{ id: "a", attach: first, items: [1] }]);
    mount(
      '<?each groups as group (group.id)><?each group.items as item><i @ref="group.attach"></i><?endeach><?endeach>',
      {
        groups,
        group: { attach: appAttach },
      },
    );
    const element = host.querySelector("i");
    expect(first).toHaveBeenCalledExactlyOnceWith(element);
    expect(appAttach).not.toHaveBeenCalled();
    groups.value = [{ id: "a", attach: second, items: [2] }];
    expect(host.querySelector("i")).toBe(element);
    expect(first).toHaveBeenCalledTimes(1);
    expect(second).not.toHaveBeenCalled();
    expect(cleanup).not.toHaveBeenCalled();
    groups.value = [];
    expect(cleanup).toHaveBeenCalledTimes(1);
    groups.value = [{ id: "a", attach: second, items: [3] }];
    expect(second).toHaveBeenCalledExactlyOnceWith(host.querySelector("i"));
  });

  it("skips refs disposed while waiting for the parent attachment", () => {
    const visible = signal(true);
    const remove = vi.fn(() => {
      visible.value = false;
    });
    const attach = vi.fn();
    mount('<b @ref="remove"></b><?if visible><i @ref="attach"></i><?endif>', {
      visible,
      remove,
      attach,
    });
    expect(remove).toHaveBeenCalledTimes(1);
    expect(attach).not.toHaveBeenCalled();
    expect(host.querySelector("i")).toBeNull();
  });

  it("immediately cleans a ref returned after its callback destroys the app", () => {
    const visible = signal(false);
    const cleanup = vi.fn();
    const attach = vi.fn(() => {
      app?.destroy();
      return cleanup;
    });
    mount('<?if visible><i @ref="attach"></i><?endif>', { visible, attach });

    visible.value = true;

    expect(attach).toHaveBeenCalledTimes(1);
    expect(cleanup).toHaveBeenCalledTimes(1);
    expect(host.querySelector("i")).toBeNull();
    app?.destroy();
    expect(cleanup).toHaveBeenCalledTimes(1);
  });

  it.each(["if", "each"])("keeps a later %s scope rendered when a ref throws", (kind) => {
    const report = vi.spyOn(console, "error").mockImplementation(() => {});
    const visible = signal(false);
    const items = signal<string[]>([]);
    const label = signal("initial");
    const cleanup = vi.fn();
    const attach = vi.fn(() => cleanup);
    const error = new Error("ref failed");
    const fail = () => {
      throw error;
    };
    const content = '<i @ref="attach"><?bind label></i><b @ref="fail"></b><i @ref="attach"></i>';
    mount(
      kind === "if"
        ? `<?if visible>${content}<?endif>`
        : `<?each items as item>${content}<?endeach>`,
      {
        visible,
        items,
        attach,
        fail,
        label,
      },
    );
    if (kind === "if") visible.value = true;
    else items.value = ["a"];
    expect(report).toHaveBeenCalledExactlyOnceWith(error);
    expect(host.querySelectorAll("i")).toHaveLength(2);
    expect(attach).toHaveBeenCalledTimes(2);
    expect(cleanup).not.toHaveBeenCalled();
    label.value = "updated";
    expect(host.querySelector("i")?.textContent).toBe("updated");
    if (kind === "if") visible.value = false;
    else items.value = [];
    expect(host.querySelector("i")).toBeNull();
    expect(cleanup).toHaveBeenCalledTimes(2);
  });

  it("does not run refs if binding fails before attachment", () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const attach = vi.fn();
    mount('<i @ref="attach"></i><?endif>', { attach });
    expect(attach).not.toHaveBeenCalled();
    expect(host.querySelector("i")).toBeNull();
  });

  it("reports failed mount refs and continues remaining callbacks", () => {
    const report = vi.spyOn(console, "error").mockImplementation(() => {});
    const cleanup = vi.fn();
    const attach = vi.fn(() => cleanup);
    const error = new Error("ref failed");
    const fail = () => {
      throw error;
    };
    mount('<i @ref="attach"></i><b @ref="fail"></b><i @ref="attach"></i>', { attach, fail });
    expect(attach).toHaveBeenCalledTimes(2);
    expect(cleanup).not.toHaveBeenCalled();
    expect(host.querySelectorAll("i")).toHaveLength(2);
    expect(report).toHaveBeenCalledExactlyOnceWith(error);
    app?.destroy();
    expect(cleanup).toHaveBeenCalledTimes(2);
  });
});
