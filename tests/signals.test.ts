import { expect, it } from "vitest";
import { batch, computed, defineApp, effect, onDestroy, signal, untracked } from "../src/hayloft";
import type { ReadonlySignal, Signal } from "../src/hayloft";

it("exposes reactive utilities that work with template bindings and app cleanup", () => {
  const host = document.createElement("div");
  host.innerHTML = '<template data-app="signals"><p><?bind doubled></p></template>';
  document.body.append(host);
  const count: Signal<number> = signal(1);
  const ignored = signal(0);
  const doubled: ReadonlySignal<number> = computed(() => count.value * 2);
  const seen: number[] = [];
  const app = defineApp("signals", () => {
    onDestroy(
      effect(() => {
        seen.push(doubled.value + untracked(() => ignored.value));
      }),
    );
    return { doubled };
  });

  try {
    expect(host.querySelector("p")?.textContent).toBe("2");
    ignored.value = 10;
    expect(seen).toEqual([2]);
    batch(() => {
      count.value = 2;
      count.value = 3;
    });
    expect(host.querySelector("p")?.textContent).toBe("6");
    expect(seen).toEqual([2, 16]);
    app.destroy();
    count.value = 4;
    expect(seen).toEqual([2, 16]);
    expect(host.querySelector("p")).toBeNull();
  } finally {
    app.destroy();
    host.remove();
  }
});
