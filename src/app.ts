import { bindTemplate, createDeferred, parseMarker, removeRegion } from "./bindings";

type Cleanup = () => void;

let currentCleanups: Cleanup[] | null = null;

export const defineApp = (name: string, factory: () => object) => {
  const cleanups: Cleanup[] = [];
  let start: ChildNode | undefined;
  let end: ChildNode | undefined;
  let destroyed = false;
  let disposeBindings: Cleanup | undefined;

  const destroy = () => {
    if (destroyed) {
      return;
    }

    destroyed = true;

    try {
      for (const cleanup of cleanups) {
        cleanup();
      }
    } finally {
      disposeBindings?.();
      disposeBindings = undefined;
      cleanups.splice(0);

      if (start && end) {
        removeRegion(start, end);
        start.remove();
        end.remove();
        start = undefined;
        end = undefined;
      }
    }
  };

  const template = document.querySelector<HTMLTemplateElement>(`template[data-app="${name}"]`);

  if (!template) {
    console.warn(
      `App "${name}" was not mounted: add <template data-app="${name}"> to the page before calling defineApp().`,
    );
    return { destroy };
  }

  let placeholder: ChildNode | null = null;
  let placeholderEnd = template.nextSibling;

  while (placeholderEnd) {
    const [kind, data] = parseMarker(placeholderEnd) ?? [];

    if (placeholder) {
      if (kind === "endapp") {
        break;
      }
    } else if (kind === "app" && data?.trim() === name) {
      placeholder = placeholderEnd;
    }

    placeholderEnd = placeholderEnd.nextSibling;
  }

  const fragment = document.importNode(template.content, true);

  currentCleanups = cleanups;
  let app: object;

  try {
    app = factory();
  } finally {
    currentCleanups = null;
  }

  const [defer, execute] = createDeferred();
  try {
    disposeBindings = bindTemplate(fragment, [app], defer);
  } catch (error) {
    console.warn(`App "${name}" was not mounted:`, error);
    destroy();
    return { destroy };
  }

  start = (placeholderEnd && placeholder) ?? document.createComment("");
  end = placeholderEnd ?? document.createComment("");
  start.nodeValue = "";
  end.nodeValue = "";

  if (placeholderEnd) {
    removeRegion(start, end);
  } else {
    template.after(start, end);
  }

  end.before(fragment);

  execute();

  return { destroy };
};

export const onDestroy = (callback: Cleanup) => {
  if (!currentCleanups) {
    console.error(
      "Call onDestroy() inside your defineApp() callback, before any await or asynchronous callback.",
    );
    return;
  }

  currentCleanups.push(callback);
};
