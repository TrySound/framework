import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { defineApp, onDestroy } from "./app";

describe("app lifecycle", () => {
  let host: HTMLDivElement;
  let definitions: ReturnType<typeof defineApp>[];

  const define = (name: string, factory: () => unknown) => {
    const definition = defineApp(name, factory);
    definitions.push(definition);
    return definition;
  };

  beforeEach(() => {
    host = document.createElement("div");
    document.body.append(host);
    definitions = [];
  });

  afterEach(() => {
    try {
      for (const definition of definitions) definition.destroy();
    } finally {
      host.remove();
      vi.restoreAllMocks();
    }
  });

  describe("defineApp", () => {
    it("immediately mounts only templates matching the app name", () => {
      host.innerHTML = `
        <template data-app="counter"><p>Counter</p></template>
        <template data-app="other"><aside>Other</aside></template>
      `;
      const factory = vi.fn(() => ({}));

      define("counter", factory);

      expect(factory).toHaveBeenCalledTimes(1);
      expect(host.querySelector("p")?.textContent).toBe("Counter");
      expect(host.querySelector("aside")).toBeNull();
    });

    it("clones the source and mounts at its position without replacing siblings", () => {
      host.innerHTML = `
        <header>Before</header>
        <template data-app="counter"><p>Counter</p><span>Details</span></template>
        <footer>After</footer>
      `;
      const template = host.querySelector("template")!;
      const header = host.querySelector("header");
      const footer = host.querySelector("footer");
      const source = template.content.querySelector("p");

      define("counter", () => ({}));

      expect(template.content.querySelector("p")).toBe(source);
      expect(host.querySelector("p")).not.toBe(source);
      expect(host.querySelector("header")).toBe(header);
      expect(host.querySelector("footer")).toBe(footer);
      expect(
        [...host.children].filter((node) => node !== template).map((node) => node.tagName),
      ).toEqual(["HEADER", "P", "SPAN", "FOOTER"]);
    });

    it("mounts raw template content without interpreting bindings or markers", () => {
      host.innerHTML = '<template data-app="raw"><p :title="title"><?bind title></p></template>';
      const source = host.querySelector("template")!.content.querySelector("p")!;

      const definition = define("raw", () => ({ title: "Not rendered" }));
      const rendered = host.querySelector("p")!;

      expect(rendered.isEqualNode(source)).toBe(true);
      definition.destroy();
      expect(host.querySelector("p")).toBeNull();
    });

    it("warns and skips the factory when no matching template exists", () => {
      const warning = vi.spyOn(console, "warn").mockImplementation(() => {});
      const factory = vi.fn(() => ({}));

      const app = define("missing", factory);

      expect(factory).not.toHaveBeenCalled();
      expect(warning).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('App "missing"'));
      expect(() => app.destroy()).not.toThrow();
    });

    it("keeps nested templates inert", () => {
      host.innerHTML = `
        <template data-app="counter">
          <p>Outer</p>
          <template data-app="inner"><aside>Inner</aside></template>
        </template>
      `;
      const factory = vi.fn(() => ({}));

      define("counter", factory);

      expect(factory).toHaveBeenCalledTimes(1);
      expect(host.querySelector("p")?.textContent).toBe("Outer");
      expect(host.querySelector("aside")).toBeNull();
      const templates = host.querySelectorAll("template");
      expect(templates).toHaveLength(2);
      expect(templates[1]!.content.querySelector("aside")?.textContent).toBe("Inner");
    });
  });

  describe("destroy", () => {
    it("removes owned DOM but retains source templates and unrelated nodes", () => {
      host.innerHTML = `
        <header>Keep</header>
        <section><template data-app="counter"><p>One</p>Text<span>Two</span></template></section>
        <section><template data-app="other"><p>Three</p></template></section>
      `;
      const header = host.querySelector("header");
      const templates = [...host.querySelectorAll("template")];
      const definition = define("counter", () => ({}));
      expect(host.querySelectorAll("p")).toHaveLength(1);
      const unrelated = document.createElement("aside");
      host.querySelector("section")!.append(unrelated);

      definition.destroy();

      expect(host.querySelectorAll("p, span")).toHaveLength(0);
      expect(host.textContent).not.toContain("Text");
      expect(host.querySelector("header")).toBe(header);
      expect(unrelated.isConnected).toBe(true);
      expect([...host.querySelectorAll("template")]).toEqual(templates);
      expect(templates[0]!.content.querySelector("p")?.textContent).toBe("One");
    });

    it("runs every cleanup exactly once, even after repeated destruction", () => {
      host.innerHTML = '<template data-app="counter"><p>One</p></template>';
      const cleanups = [vi.fn(), vi.fn()];
      const definition = define("counter", () => {
        for (const cleanup of cleanups) onDestroy(cleanup);
        return {};
      });
      for (const cleanup of cleanups) expect(cleanup).not.toHaveBeenCalled();

      definition.destroy();
      definition.destroy();

      for (const cleanup of cleanups) expect(cleanup).toHaveBeenCalledTimes(1);
    });

    it("does not destroy instances owned by another definition", () => {
      host.innerHTML = `
        <template data-app="first"><p>First</p></template>
        <template data-app="second"><aside>Second</aside></template>
      `;
      const firstCleanup = vi.fn();
      const secondCleanup = vi.fn();
      const first = define("first", () => {
        onDestroy(firstCleanup);
        return {};
      });
      define("second", () => {
        onDestroy(secondCleanup);
        return {};
      });

      first.destroy();

      expect(firstCleanup).toHaveBeenCalledTimes(1);
      expect(secondCleanup).not.toHaveBeenCalled();
      expect(host.querySelector("p")).toBeNull();
      expect(host.querySelector("aside")?.textContent).toBe("Second");
    });
  });

  describe("onDestroy", () => {
    it("logs an error and ignores registrations outside the factory", () => {
      const error = vi.spyOn(console, "error").mockImplementation(() => {});
      const ignoredCleanup = vi.fn();
      const cleanup = vi.fn();

      expect(() => onDestroy(ignoredCleanup)).not.toThrow();
      host.innerHTML = '<template data-app="counter"></template>';
      const app = define("counter", () => {
        onDestroy(cleanup);
        return {};
      });
      expect(() => onDestroy(ignoredCleanup)).not.toThrow();
      app.destroy();

      expect(error).toHaveBeenCalledTimes(2);
      expect(error).toHaveBeenCalledWith(expect.stringContaining("onDestroy()"));
      expect(ignoredCleanup).not.toHaveBeenCalled();
      expect(cleanup).toHaveBeenCalledTimes(1);
    });
  });
});
