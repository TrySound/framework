import { computed, signal } from "@preact/signals-core";
import { afterEach, assert, beforeEach, describe, expect, it, vi } from "vitest";
import { defineApp } from "../src/app";

describe("text bindings", () => {
  let host: HTMLDivElement;
  let app: ReturnType<typeof defineApp> | undefined;

  const mount = (html: string, values: object) => {
    host.innerHTML = `<template data-app="binding-test">${html}</template>`;
    app = defineApp("binding-test", () => values);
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

  it("updates a stable text node when a signal changes", () => {
    const count = signal(0);
    mount("<p>Count: <?bind count></p>", { count });
    const paragraph = host.querySelector("p");
    assert(paragraph);
    const text = paragraph.lastChild;

    expect(paragraph.textContent).toBe("Count: 0");
    count.value = 2;

    expect(paragraph.textContent).toBe("Count: 2");
    expect(paragraph.lastChild).toBe(text);
  });

  it("supports plain values and computed signals", () => {
    const count = signal(2);
    const doubled = computed(() => count.value * 2);
    mount("<p><?bind title>: <?bind doubled></p>", { title: "Total", doubled });

    expect(host.querySelector("p")?.textContent).toBe("Total: 4");
    count.value = 3;
    expect(host.querySelector("p")?.textContent).toBe("Total: 6");
  });

  it("unwraps signals at the root, intermediate properties, and final value", () => {
    const name = signal("Ada");
    const profile = signal({ name });
    const user = signal({ profile });
    mount("<p><?bind user.profile.name></p>", { user });

    expect(host.querySelector("p")?.textContent).toBe("Ada");
    name.value = "Grace";
    expect(host.querySelector("p")?.textContent).toBe("Grace");
    user.value = { profile: signal({ name: signal("Lin") }) };
    expect(host.querySelector("p")?.textContent).toBe("Lin");
    name.value = "Old dependency";
    expect(host.querySelector("p")?.textContent).toBe("Lin");
  });

  it("renders missing and null values as empty text and recovers when data appears", () => {
    const user = signal<{ name: string | null } | null>(null);
    mount("<p><?bind user.name><?bind missing></p>", { user });

    expect(host.querySelector("p")?.textContent).toBe("");
    user.value = { name: "Ada" };
    expect(host.querySelector("p")?.textContent).toBe("Ada");
    user.value = { name: null };
    expect(host.querySelector("p")?.textContent).toBe("");
  });

  it("renders false and zero rather than treating them as missing", () => {
    mount("<p><?bind enabled>:<?bind count></p>", { enabled: false, count: 0 });
    expect(host.querySelector("p")?.textContent).toBe("false:0");
  });

  it("inserts text, never HTML", () => {
    mount("<p><?bind content></p>", { content: "<img src=x onerror=alert(1)>" });
    expect(host.querySelector("p")?.textContent).toBe("<img src=x onerror=alert(1)>");
    expect(host.querySelector("img")).toBeNull();
  });

  it("supports native processing instruction nodes", () => {
    const count = signal(1);
    host.innerHTML = '<template data-app="binding-test"></template>';
    const template = host.querySelector("template");
    assert(template);
    template.content.append(document.createProcessingInstruction("bind", "count"));
    app = defineApp("binding-test", () => ({ count }));

    expect(host.textContent).toBe("1");
  });

  it("normalizes legacy comments with either terminator and preserves unrelated comments", () => {
    mount("<p><!--?bind name--> <!--?bind name?--><!--?binding name--></p>", { name: "Ada" });
    const paragraph = host.querySelector("p");
    assert(paragraph);

    expect(paragraph.textContent).toBe("Ada Ada");
    expect(paragraph.lastChild?.nodeValue).toBe("?binding name");
  });

  it("supports the optional processing instruction terminator", () => {
    mount("<p><?bind name?></p>", { name: "Ada" });
    expect(host.querySelector("p")?.textContent).toBe("Ada");
  });

  it("keeps nested templates and text-parsing contexts inert", () => {
    const source = "<template><p><?bind name></p></template><textarea><?bind name></textarea>";
    mount(source, { name: "Ada" });
    const nested = host.querySelectorAll("template")[1];
    assert(nested);
    const paragraph = nested.content.querySelector("p");
    assert(paragraph);

    expect(paragraph.textContent).not.toContain("Ada");
    expect(host.querySelector("textarea")?.value).toBe("<?bind name>");
  });

  it("traverses inherited properties", () => {
    const user = Object.create({ name: "Inherited" });
    mount("<p><?bind user.name></p>", { user });
    expect(host.querySelector("p")?.textContent).toBe("Inherited");
  });

  it("reads inherited getters and unwraps their signals", () => {
    const name = signal("Ada");
    const user = Object.create({
      get name() {
        return name;
      },
    });
    mount("<p><?bind user.name></p>", { user });
    expect(host.querySelector("p")?.textContent).toBe("Ada");
    name.value = "Grace";
    expect(host.querySelector("p")?.textContent).toBe("Grace");
  });

  it("reads inherited root properties", () => {
    mount("<p><?bind name></p>", Object.create({ name: "Ada" }));
    expect(host.querySelector("p")?.textContent).toBe("Ada");
  });

  it.each(["__proto__", "prototype", "constructor"])("reads own property %s", (name) => {
    mount(`<p><?bind user.${name}.name></p>`, { user: { [name]: { name: "Ada" } } });
    expect(host.querySelector("p")?.textContent).toBe("Ada");
  });

  it.each(["__proto__.constructor.name", "constructor.name"])("reads inherited %s", (path) => {
    mount(`<p><?bind user.${path}></p>`, { user: {} });
    expect(host.querySelector("p")?.textContent).toBe("Object");
  });

  it.each(["count + 1", "user[0]", "first-name", "名前", "", "user..name"])(
    "reads literal path %s without validation",
    (path) => {
      mount(`<p><?bind ${path}></p>`, { [path]: "Ada", user: { "": { name: "Ada" } } });
      expect(host.querySelector("p")?.textContent).toBe("Ada");
    },
  );

  it.each(["count + 1", "user[0]", "user..name"])(
    "renders missing path %s as empty text",
    (path) => {
      const warning = vi.spyOn(console, "warn").mockImplementation(() => {});
      mount(`<p><?bind ${path}></p>`, { count: 1, user: {} });
      expect(warning).not.toHaveBeenCalled();
      expect(host.querySelector("p")?.textContent).toBe("");
    },
  );

  it("stops updating bindings when the app is destroyed", () => {
    const count = signal(1);
    const read = vi.fn(() => count.value);
    mount("<p><?bind value></p>", {
      get value() {
        return read();
      },
    });
    const paragraph = host.querySelector("p");
    assert(paragraph);
    assert(app);
    expect(read).toHaveBeenCalledTimes(1);

    app.destroy();
    count.value = 2;

    expect(paragraph.isConnected).toBe(false);
    expect(paragraph.textContent).toBe("1");
    expect(read).toHaveBeenCalledTimes(1);
  });

  it("keeps bindings in differently named apps independent", () => {
    const first = signal(1);
    const second = signal(10);
    mount("<p><?bind count></p>", { count: first });
    const template = document.createElement("template");
    template.setAttribute("data-app", "second");
    template.innerHTML = "<aside><?bind count></aside>";
    host.append(template);
    const other = defineApp("second", () => ({ count: second }));

    try {
      first.value = 2;
      expect(host.querySelector("p")?.textContent).toBe("2");
      expect(host.querySelector("aside")?.textContent).toBe("10");

      assert(app);
      app.destroy();
      second.value = 20;
      expect(host.querySelector("aside")?.textContent).toBe("20");
    } finally {
      other.destroy();
    }
  });

  it("renders and removes a top-level bound text node", () => {
    const count = signal(1);
    mount("<?bind count>", { count });
    const template = host.querySelector("template");
    assert(template);
    assert(app);
    expect(host.textContent).toBe("1");

    app.destroy();

    expect([...host.childNodes]).toEqual([template]);
  });
});
