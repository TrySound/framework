import { bindText } from "./bindings";

type Cleanup = () => void;

let currentCleanups: Cleanup[] | null = null;

export const defineApp = (name: string, factory: () => unknown) => {
  const cleanups: Cleanup[] = [];
  let nodes: ChildNode[] = [];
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

      for (const node of nodes) {
        node.remove();
      }

      nodes = [];
    }
  };

  const template = document.querySelector<HTMLTemplateElement>(`template[data-app="${name}"]`);

  if (!template) {
    console.warn(
      `App "${name}" was not mounted: add <template data-app="${name}"> to the page before calling defineApp().`,
    );
    return { destroy };
  }

  currentCleanups = cleanups;
  let app: unknown;

  try {
    app = factory();
  } finally {
    currentCleanups = null;
  }

  const fragment = template.content.cloneNode(true) as DocumentFragment;
  disposeBindings = bindText(fragment, app);
  nodes = [...fragment.childNodes];
  template.after(fragment);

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
