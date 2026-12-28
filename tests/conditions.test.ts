import { signal } from "@preact/signals-core";
import { afterEach, assert, beforeEach, describe, expect, it, vi } from "vitest";
import { defineApp, onDestroy } from "../src/app";

describe("conditional blocks", () => {
  let host: HTMLDivElement;
  let app: ReturnType<typeof defineApp> | undefined;

  const mount = (html: string, values: object) => {
    host.innerHTML = `<template data-app="conditions">${html}</template>`;
    app = defineApp("conditions", () => values);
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

  it("switches between ordered branches using path truthiness", () => {
    const loading = signal(true);
    const failed = signal(false);
    mount("<?if loading><p>Loading</p><?else if failed><p>Failed</p><?else><p>Ready</p><?endif>", {
      loading,
      failed,
    });
    expect(host.textContent).toBe("Loading");
    failed.value = true;
    expect(host.textContent).toBe("Loading");
    loading.value = false;
    expect(host.textContent).toBe("Failed");
    failed.value = false;
    expect(host.textContent).toBe("Ready");
  });

  it("preserves active branch DOM and recreates it after reentry", () => {
    const user = signal<{ name: string } | null>({ name: "Ada" });
    mount("<?if user><input><p><?bind user.name></p><?endif>", { user });
    const input = host.querySelector("input");
    assert(input);
    input.value = "edited";
    user.value = { name: "Grace" };
    expect(host.querySelector("input")).toBe(input);
    expect(input.value).toBe("edited");
    expect(host.querySelector("p")?.textContent).toBe("Grace");
    user.value = null;
    expect(host.textContent).toBe("");
    expect(host.querySelector("input")).toBeNull();
    user.value = { name: "Lin" };
    expect(host.querySelector("input")).not.toBe(input);
    expect(host.querySelector("p")?.textContent).toBe("Lin");
  });

  it("supports nested blocks, multiple sibling nodes, and empty branches", () => {
    const outer = signal(true);
    const inner = signal(false);
    mount(
      "before<?if outer><b>A</b><?if inner><i>B</i><?else><i>C</i><?endif><b>D</b><?else><?endif>after",
      { outer, inner },
    );
    expect(host.textContent).toBe("beforeACDafter");
    inner.value = true;
    expect(host.textContent).toBe("beforeABDafter");
    outer.value = false;
    expect(host.textContent).toBe("beforeafter");
    inner.value = false;
    outer.value = true;
    expect(host.textContent).toBe("beforeACDafter");
  });

  it("walks past extracted blocks and binds conditions inside ordinary elements", () => {
    const first = signal(true);
    const second = signal(false);
    const title = signal("A");
    mount(
      "<?if first><section><?if second><b>Nested</b><?else><i>Fallback</i><?endif></section><?endif>" +
        "<?if second><aside>Sibling</aside><?endif><footer><?bind title></footer>",
      { first, second, title },
    );
    const source = host.querySelector("template");
    assert(source);
    assert(app);
    const original = source.innerHTML;
    const footer = host.querySelector("footer");
    expect(host.textContent).toBe("FallbackA");
    second.value = true;
    expect(host.textContent).toBe("NestedSiblingA");
    first.value = false;
    title.value = "B";
    expect(host.textContent).toBe("SiblingB");
    first.value = true;
    expect(host.textContent).toBe("NestedSiblingB");
    expect(host.querySelector("footer")).toBe(footer);
    expect(source.innerHTML).toBe(original);
    app.destroy();
    expect([...host.childNodes]).toEqual([source]);
  });

  it("disposes inactive branch bindings and nested regions", () => {
    const visible = signal(true);
    const count = signal(1);
    const read = vi.fn(() => count.value);
    mount("<?if visible><?if visible><p><?bind value></p><?endif><?endif>", {
      visible,
      get value() {
        return read();
      },
    });
    const paragraph = host.querySelector("p");
    assert(paragraph);
    expect(read).toHaveBeenCalledTimes(1);
    visible.value = false;
    count.value = 2;
    expect(read).toHaveBeenCalledTimes(1);
    expect(paragraph.textContent).toBe("1");
    visible.value = true;
    expect(read).toHaveBeenCalledTimes(2);
    expect(host.textContent).toBe("2");
  });

  it("removes dynamically inserted root nodes on destroy, preserving unrelated siblings", () => {
    const visible = signal(false);
    mount("<?if visible><p><?bind visible></p><?endif>", { visible });
    const sibling = document.createElement("aside");
    host.append(sibling);
    visible.value = true;
    const paragraph = host.querySelector("p");
    assert(paragraph);
    assert(app);
    app.destroy();
    expect([...host.childNodes]).toEqual([host.querySelector("template"), sibling]);
    visible.value = false;
    expect(paragraph.textContent).toBe("true");
    app.destroy();
  });

  it("does not run app-level destruction callbacks when switching branches", () => {
    const visible = signal(true);
    const cleanup = vi.fn();
    host.innerHTML = '<template data-app="conditions"><?if visible><p>Yes</p><?endif></template>';
    app = defineApp("conditions", () => {
      onDestroy(cleanup);
      return { visible };
    });
    visible.value = false;
    expect(cleanup).not.toHaveBeenCalled();
    app.destroy();
    expect(cleanup).toHaveBeenCalledTimes(1);
  });

  it.each([undefined, null, false, 0, "", NaN])("renders no branch for falsy %s", (value) => {
    mount("<?if value><p>Yes</p><?endif>", { value });
    expect(host.querySelector("p")).toBeNull();
  });

  it("supports legacy comments, optional terminators, and whitespace in else-if", () => {
    mount(
      "<!--?if missing?-->No<!--?else if\tuser.name?--><p>Yes</p><!--?else?-->No<!--?endif?-->",
      { missing: undefined, user: { name: "Ada" } },
    );
    expect(host.textContent).toBe("Yes");
  });

  it.each(["<?endif extra>", "<?endif extra?>", "<!--?endif extra-->", "<?endif />"])(
    "ignores unused closing-marker data: %s",
    (closer) => {
      const outer = signal(false);
      const inner = signal(false);
      mount(
        `<?if outer><?if inner><p>Yes</p><?else><p>No</p>${closer}${closer}<footer>After</footer>`,
        { outer, inner },
      );
      expect(host.textContent).toBe("After");
      outer.value = true;
      expect(host.textContent).toBe("NoAfter");
      inner.value = true;
      expect(host.textContent).toBe("YesAfter");
      outer.value = false;
      expect(host.textContent).toBe("After");
      assert(app);
      app.destroy();
      expect([...host.childNodes]).toEqual([host.querySelector("template")]);
    },
  );

  it("supports native processing instruction nodes", () => {
    host.innerHTML = '<template data-app="conditions"></template>';
    const template = host.querySelector("template");
    assert(template);
    template.content.append(
      document.createProcessingInstruction("if", "visible"),
      document.createTextNode("Yes"),
      document.createProcessingInstruction("else", ""),
      document.createTextNode("No"),
      document.createProcessingInstruction("endif", "ignored data"),
    );
    const visible = signal(false);
    app = defineApp("conditions", () => ({ visible }));
    expect(host.textContent).toBe("No");
    visible.value = true;
    expect(host.textContent).toBe("Yes");
  });

  it("leaves nested templates, unrelated comments, and text-parsing contexts inert", () => {
    mount(
      "<?if visible><template><?else><?endif></template><textarea><?if value></textarea><!--?iffy value--><?endif>",
      { visible: true },
    );
    expect(host.querySelectorAll("template")).toHaveLength(2);
    expect(host.querySelector("textarea")?.value).toBe("<?if value>");
    expect([...host.childNodes].some((node) => node.nodeValue === "?iffy value")).toBe(true);
  });

  it.each(["__proto__", "prototype", "constructor"])("accepts own %s conditions", (name) => {
    mount(`<?if user.${name}>Yes<?else>No<?endif>`, { user: { [name]: true } });
    expect(host.textContent).toBe("Yes");
  });

  it.each(["count + 1", "user[0]", "!visible", ""])("reads literal condition %s", (path) => {
    mount(`<?if ${path}>Yes<?else>No<?endif>`, { [path]: true });
    expect(host.textContent).toBe("Yes");
  });

  it("reads literal else-if paths", () => {
    mount("<?if visible>No<?else if count + 1>Yes<?endif>", {
      visible: undefined,
      "count + 1": true,
    });
    expect(host.textContent).toBe("Yes");
  });

  it.each(["<?if inner><?else><?else><?endif>", "<div><?else></div>", "<div><?if inner></div>"])(
    "checks inactive nested content only when activated: %s",
    (content) => {
      const warning = vi.spyOn(console, "warn").mockImplementation(() => {});
      const visible = signal(false);
      mount(`<?if visible>${content}<?else><p>Safe</p><?endif>`, { visible, inner: true });
      expect(host.textContent).toBe("Safe");
      expect(warning).not.toHaveBeenCalled();

      expect(() => {
        visible.value = true;
      }).toThrow("Invalid block marker");
      expect(host.textContent).toBe("");
      visible.value = false;
      expect(host.textContent).toBe("Safe");

      assert(app);
      app.destroy();
      expect(() => {
        visible.value = true;
      }).not.toThrow();
    },
  );

  it("disposes effects created before a branch fails to bind", () => {
    const visible = signal(false);
    const count = signal(1);
    const read = vi.fn(() => count.value);
    mount("<?if visible><?bind value><div><?else></div><?endif><p><?bind count></p>", {
      visible,
      count,
      get value() {
        return read();
      },
    });
    const paragraph = host.querySelector("p");
    expect(read).not.toHaveBeenCalled();
    expect(() => {
      visible.value = true;
    }).toThrow("Invalid block marker");
    expect(read).toHaveBeenCalledTimes(1);
    count.value = 2;
    expect(read).toHaveBeenCalledTimes(1);
    expect(host.querySelector("p")).toBe(paragraph);
    expect(host.textContent).toBe("2");
  });

  it("cleans up factory resources and earlier bindings after a failed initial mount", () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const cleanup = vi.fn();
    const count = signal(1);
    const read = vi.fn(() => count.value);
    host.innerHTML = '<template data-app="conditions"><?bind value><?if visible></template>';
    app = defineApp("conditions", () => {
      onDestroy(cleanup);
      return {
        visible: true,
        get value() {
          return read();
        },
      };
    });
    expect(read).toHaveBeenCalledTimes(1);
    expect(cleanup).toHaveBeenCalledTimes(1);
    expect([...host.childNodes]).toEqual([host.querySelector("template")]);
    count.value = 2;
    app.destroy();
    expect(read).toHaveBeenCalledTimes(1);
    expect(cleanup).toHaveBeenCalledTimes(1);
  });

  it.each([
    "<?if visible><p>Unclosed</p>",
    "<?else><p>Stray else</p>",
    "<?endif>",
    "<?if visible><?else><?else><?endif>",
    "<?if visible><?else><?else if other><?endif>",
    "<?if visible><?else nope><?endif>",
    "<?if visible><?else if><?endif>",
    "<?if visible><div><?endif></div>",
    "<div><?if visible></div><?endif>",
    "<?if visible><?else><?if other><?endif>",
    "<?if visible><table><?if visible><tbody><tr><td>Cell</td></tr><?endif></tbody></table><?endif>",
  ])("rejects malformed active structure without mounting: %s", (html) => {
    const warning = vi.spyOn(console, "warn").mockImplementation(() => {});
    const factory = vi.fn(() => ({ visible: true }));
    host.innerHTML = `<template data-app="conditions"><?bind value>${html}</template>`;
    app = defineApp("conditions", factory);
    expect(factory).toHaveBeenCalledExactlyOnceWith();
    expect(warning).toHaveBeenCalledExactlyOnceWith(
      expect.stringContaining('App "conditions"'),
      expect.any(Error),
    );
    expect([...host.childNodes]).toEqual([host.querySelector("template")]);
  });
});
