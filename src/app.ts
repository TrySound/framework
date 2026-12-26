import { bindTemplate, createDeferred } from "./bindings";

type Cleanup = () => void;

let currentCleanups: Cleanup[] | null = null;

export const defineApp = (name: string, factory: () => unknown) => {
  const cleanups: Cleanup[] = [];
  let start: Comment | undefined;
  let end: Comment | undefined;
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
        const range = document.createRange();
        range.setStartBefore(start);
        range.setEndAfter(end);
        range.deleteContents();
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

  const fragment = document.importNode(template.content, true);

  currentCleanups = cleanups;
  let app: unknown;

  try {
    app = factory();
  } finally {
    currentCleanups = null;
  }

  const [defer, execute] = createDeferred();
  try {
    disposeBindings = bindTemplate(fragment, app, [], defer);
  } catch (error) {
    console.warn(`App "${name}" was not mounted:`, error);
    destroy();
    return { destroy };
  }

  start = document.createComment(`?app ${name}`);
  end = document.createComment("?endapp");
  fragment.prepend(start);
  fragment.append(end);
  template.after(fragment);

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
