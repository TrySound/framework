import { effect, signal, Signal, untracked } from "@preact/signals-core";

const parsePath = (instruction: string): string[] => instruction.trim().split(".");

type EachHeader = [
  source: string[],
  item: string,
  index: string | undefined,
  key: string[] | undefined,
];

const parseEach = (data: string): EachHeader | undefined => {
  const match =
    /^(.+?)\s+as\s+([$A-Z_a-z][$\w]*)(?:\s*,\s*([$A-Z_a-z][$\w]*))?(?:\s*\(([^()]*)\))?\s*$/.exec(
      data.trim(),
    );
  if (!match) return undefined;

  const [, sourceText = "", item = "", index, keyText] = match;
  const source = parsePath(sourceText);
  const key = keyText === undefined ? undefined : parsePath(keyText);
  if (index === item) {
    return undefined;
  }

  return [source, item, index, key];
};

type Scope = Record<string, unknown>;

// Preserve attribute semantics for browser quirks and string styles.
const attributeOnly = new Set(["width", "height", "href", "download", "style"]);

const bindAttribute = (element: Element, name: string, value: unknown) => {
  if (
    element.namespaceURI === "http://www.w3.org/1999/xhtml" &&
    name in element &&
    !attributeOnly.has(name)
  ) {
    const properties = element as unknown as Record<string, unknown>;

    try {
      const normalized = value ?? null;

      // Apply null resets even when a read-only getter hides an unresolved attribute.
      if (normalized === null || properties[name] !== normalized) {
        properties[name] = normalized;
      }

      return;
    } catch {
      // Read-only properties and rejected values fall back to attributes.
    }
  }

  if (value == null || (value === false && !/^(aria|data)-/.test(name))) {
    element.removeAttribute(name);
  } else {
    const serialized = String(value);

    if (element.getAttribute(name) !== serialized) {
      element.setAttribute(name, serialized);
    }
  }
};

const resolve = (scopes: object[], segments: string[]) => {
  const [name = ""] = segments;
  let value: unknown = scopes.find((scope) => name in scope);

  const missing = (index: number): undefined => {
    console.error(`Binding "${segments.slice(0, index + 1).join(".")}" not found.`);

    return undefined;
  };

  if (value === undefined) {
    return missing(0);
  }

  for (const [index, segment] of segments.entries()) {
    if (value instanceof Signal) {
      value = value.value;
    }

    if (value == null) {
      return undefined;
    }

    if (!(segment in Object(value))) {
      return missing(index);
    }

    value = (value as Scope)[segment];
  }

  return value instanceof Signal ? value.value : value;
};

const parseMarker = (node: Node): [string, string] | undefined => {
  if (node.nodeType === Node.PROCESSING_INSTRUCTION_NODE) {
    const marker = node as ProcessingInstruction;

    return [marker.target, marker.data];
  } else if (node.nodeType === Node.COMMENT_NODE) {
    const match = /^\?(bind|if|each|else|endif|endeach)(?=\s|\?|$)\s*([\s\S]*)$/.exec(
      node.nodeValue ?? "",
    );

    if (match) {
      const [, kind = "", data = ""] = match;

      return [kind, data.replace(/\?$/, "")];
    }
  }

  return undefined;
};

type Cleanup = () => void;
type Defer = (callback: () => void) => void;

export const createDeferred = (
  parent: Defer = (callback) => {
    try {
      callback();
    } catch (error) {
      console.error(error);
    }
  },
) => {
  let pending: (() => void)[] | undefined = [];

  return [
    (callback: () => void) => {
      if (pending) {
        pending.push(callback);
      } else {
        parent(callback);
      }
    },
    () => {
      const callbacks = pending;
      pending = undefined;

      for (const callback of callbacks ?? []) {
        parent(callback);
      }
    },
  ] as const;
};

type Branch = [condition: string[] | undefined, content: DocumentFragment];

const invalid: (node: Node) => never = (node) => {
  throw new Error(
    `Invalid block marker "${node.nodeValue}". Check nesting and shared parent; ` +
      "use explicit tbody and closing tags.",
  );
};

const removeRegion = (start: Node, end: ChildNode) => {
  while (start.nextSibling && start.nextSibling !== end) {
    start.nextSibling.remove();
  }
};

type Iteration = {
  start: Comment;
  end: Comment;
  item: Signal<unknown>;
  index: Signal<number> | undefined;
  dispose: Cleanup;
};

const bindEach = (
  start: Node,
  end: ChildNode,
  branches: [Branch, ...Branch[]],
  scopes: object[],
  defer: Defer,
  disposers: Cleanup[],
  [sourcePath, itemName, indexName, keyPath]: EachHeader,
): void => {
  const [, rowContent] = branches[0];
  const emptyBranch = branches[1];
  let rows = new Map<unknown, Iteration>();
  let disposeEmpty: Cleanup | undefined;

  const clear = () => {
    for (const row of rows.values()) row.dispose();
    rows.clear();
    disposeEmpty?.();
    disposeEmpty = undefined;
    removeRegion(start, end);
  };

  const localScope = (item: unknown, index: unknown): Scope => ({
    [itemName]: item,
    ...(indexName ? { [indexName]: index } : {}),
  });

  disposers.push(
    effect(() => {
      try {
        // Track only the source and key paths, not row bindings.
        const source = resolve(scopes, sourcePath);
        const items: unknown[] = Array.isArray(source) ? source : [];
        let keys =
          keyPath &&
          items.map((item, index) => resolve([localScope(item, index), ...scopes], keyPath));
        if (keys && new Set(keys).size !== keys.length) {
          console.error("Duplicate each keys: keys must be unique within their loop.");
          keys = undefined;
        }

        // The enclosing effect batches retained locals; refs wait for reconciliation.
        untracked(() => {
          const [deferRefs, execute] = createDeferred(defer);

          if (!items.length) {
            if (disposeEmpty) return;
            clear();
            if (emptyBranch) {
              const [, emptyContent] = emptyBranch;
              const fragment = emptyContent.cloneNode(true) as DocumentFragment;
              disposeEmpty = bindTemplate(fragment, scopes, deferRefs);
              end.before(fragment);
            }
          } else {
            if (disposeEmpty) clear();
            const next = new Map<unknown, Iteration>();
            items.forEach((item, index) => {
              const key = keys ? keys[index] : index;
              let row = rows.get(key);
              if (row) {
                row.item.value = item;
                if (row.index) row.index.value = index;
              } else {
                const localItem = signal(item);
                const localIndex = indexName ? signal(index) : undefined;
                const fragment = rowContent.cloneNode(true) as DocumentFragment;
                const dispose = bindTemplate(
                  fragment,
                  [localScope(localItem, localIndex), ...scopes],
                  deferRefs,
                );
                row = {
                  start: document.createComment("?item"),
                  end: document.createComment("?enditem"),
                  item: localItem,
                  index: localIndex,
                  dispose,
                };
                rows.set(key, row);
                fragment.prepend(row.start);
                fragment.append(row.end);
                end.before(fragment);
              }
              next.set(key, row);
            });

            for (const [key, row] of rows) {
              if (!next.has(key)) {
                row.dispose();
                const range = document.createRange();
                range.setStartBefore(row.start);
                range.setEndAfter(row.end);
                range.deleteContents();
              }
            }
            rows = next;

            let anchor: ChildNode = end;
            for (const row of [...rows.values()].reverse()) {
              if (row.end.nextSibling !== anchor) {
                const parent = end.parentNode;
                for (let node: Node | null = row.start; node;) {
                  const following: Node | null = node.nextSibling;
                  if (typeof parent?.moveBefore === "function") {
                    parent.moveBefore(node, anchor);
                  } else {
                    anchor.before(node);
                  }
                  if (node === row.end) break;
                  node = following;
                }
              }
              anchor = row.start;
            }
          }

          execute();
        });
      } catch (error) {
        untracked(clear);
        throw error;
      }
    }),
    clear,
  );
};

const readBlock = (start: ChildNode, blockKind: "if" | "each", data: string) => {
  const header = blockKind === "each" ? parseEach(data) : undefined;
  const condition = blockKind === "if" ? parsePath(data) : undefined;

  if (blockKind === "each" && !header) {
    invalid(start);
  }

  let branch: Branch = [condition, document.createDocumentFragment()];
  const branches: [Branch, ...Branch[]] = [branch];
  const stack: string[] = [];
  let hasElse = false;
  let end = start.nextSibling;

  // Match only sibling markers; nested regions are bound when activated.
  while (end) {
    const following: ChildNode | null = end.nextSibling;
    const [kind, data = ""] = parseMarker(end) ?? [];

    if (kind === "if" || kind === "each") {
      stack.push(kind);
    } else if (kind === "endif" || kind === "endeach") {
      const opener = stack.pop();
      if (kind !== `end${opener ?? blockKind}`) {
        invalid(end);
      }
      if (!opener) {
        break;
      }
    }

    if (kind === "else" && stack.length === 0) {
      const operand = data.trim();
      // For "else if path", operand is "if path"; slice(3) removes "if ".
      const condition = operand ? parsePath(operand.slice(3)) : undefined;

      if (hasElse || (operand && (blockKind === "each" || !/^if\s/.test(operand)))) {
        invalid(end);
      }

      hasElse = !operand;
      branch = [condition, document.createDocumentFragment()];
      branches.push(branch);
      end.remove();
    } else {
      const [, content] = branch;
      content.append(end);
    }

    end = following;
  }

  if (!end) {
    invalid(start);
  }

  return [end, branches, header] as const;
};

const bindIf = (
  start: Node,
  end: ChildNode,
  branches: [Branch, ...Branch[]],
  scopes: object[],
  defer: Defer,
  disposers: Cleanup[],
): void => {
  let active: Branch | undefined;
  let disposeBranch: Cleanup | undefined;

  const clear = () => {
    disposeBranch?.();
    disposeBranch = undefined;

    removeRegion(start, end);
  };

  disposers.push(
    effect(() => {
      // No condition means "else"; find() selects the first match in template order.
      const selected = branches.find(([condition]) => !condition || resolve(scopes, condition));

      if (selected === active) {
        return;
      }

      untracked(() => {
        clear();
        active = selected;

        if (selected) {
          const [, content] = selected;
          const fragment = content.cloneNode(true) as DocumentFragment;
          const [deferRefs, execute] = createDeferred(defer);
          disposeBranch = bindTemplate(fragment, scopes, deferRefs);
          end.before(fragment);
          execute();
        }
      });
    }),
    clear,
  );
};

const bindText = (node: ChildNode, data: string, scopes: object[]): Cleanup => {
  const path = parsePath(data);
  const text = document.createTextNode("");
  node.replaceWith(text);

  return effect(() => {
    text.data = String(resolve(scopes, path) ?? "");
  });
};

const bindElement = (
  element: Element,
  scopes: object[],
  defer: Defer,
  disposers: Cleanup[],
): void => {
  for (const attribute of [...element.attributes]) {
    const prefix = attribute.name[0];
    if (prefix !== ":" && prefix !== "@") continue;

    const name = attribute.name.slice(1);
    const path = parsePath(attribute.value);
    element.removeAttributeNode(attribute);

    if (prefix === ":") {
      disposers.push(effect(() => bindAttribute(element, name, resolve(scopes, path))));
    } else {
      const handler = resolve(scopes, path);
      if (typeof handler === "function") {
        if (name === "ref") {
          defer(() => {
            const cleanup = untracked(() => handler(element));
            if (cleanup) disposers.push(cleanup);
          });
        } else {
          element.addEventListener(name, handler as EventListener);
          disposers.push(() => element.removeEventListener(name, handler as EventListener));
        }
      } else {
        console.error(`Binding "${path.join(".")}" must be a function.`);
      }
    }
  }
};

export const bindTemplate = (
  root: DocumentFragment,
  scopes: object[],
  parentDefer: Defer,
): Cleanup => {
  const disposers: Cleanup[] = [];
  let disposed = false;
  const dispose = () => {
    disposed = true;
    for (const cleanup of disposers.splice(0)) cleanup();
  };
  const defer: Defer = (callback) => {
    parentDefer(() => {
      if (!disposed) callback();
    });
  };

  const visit = (parent: Node) => {
    for (let node = parent.firstChild; node;) {
      let next = node.nextSibling;
      const [kind, data = ""] = parseMarker(node) ?? [];

      if (kind === "if" || kind === "each") {
        const [end, branches, header] = readBlock(node, kind, data);
        next = end.nextSibling;
        if (header) {
          bindEach(node, end, branches, scopes, defer, disposers, header);
        } else {
          bindIf(node, end, branches, scopes, defer, disposers);
        }
      } else if (kind === "bind") {
        disposers.push(bindText(node, data, scopes));
      } else if (kind === "else" || kind === "endif" || kind === "endeach") {
        invalid(node);
      } else if (node.nodeType === Node.ELEMENT_NODE && !(node instanceof HTMLTemplateElement)) {
        visit(node);
        bindElement(node as Element, scopes, defer, disposers);
      }

      node = next;
    }
  };

  try {
    visit(root);
  } catch (error) {
    dispose();
    throw error;
  }

  return dispose;
};
