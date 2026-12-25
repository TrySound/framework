import { batch, effect, signal, Signal, untracked } from "@preact/signals-core";

const pathPattern = /^[$A-Z_a-z][$\w]*(?:\.[$A-Z_a-z][$\w]*)*$/;
const blockedNames = new Set(["__proto__", "prototype", "constructor"]);

const parsePath = (instruction: string): string[] | undefined => {
  const path = instruction.trim();
  const segments = path.split(".");

  if (!pathPattern.test(path) || segments.some((segment) => blockedNames.has(segment))) {
    return undefined;
  }

  return segments;
};

type EachHeader = {
  source: string[];
  item: string;
  index: string | undefined;
  key: string[] | undefined;
};

const parseEach = (data: string): EachHeader | undefined => {
  const match =
    /^(.+?)\s+as\s+([$A-Z_a-z][$\w]*)(?:\s*,\s*([$A-Z_a-z][$\w]*))?(?:\s*\(([^()]*)\))?\s*$/.exec(
      data.trim(),
    );
  if (!match) return undefined;

  const [, sourceText = "", item = "", index, keyText] = match;
  const source = parsePath(sourceText);
  const key = keyText === undefined ? undefined : parsePath(keyText);
  if (
    !source ||
    blockedNames.has(item) ||
    (index && (blockedNames.has(index) || index === item)) ||
    (keyText !== undefined && !key)
  ) {
    return undefined;
  }

  return { source, item, index, key };
};

type Scope = Record<string, unknown>;

const resolve = (app: unknown, segments: string[], scopes: Scope[] = []) => {
  let value = scopes.find((scope) => Object.hasOwn(scope, segments[0]!)) ?? app;

  for (const segment of segments) {
    if (value instanceof Signal) {
      value = value.value;
    }

    if (value == null || !Object.hasOwn(value, segment)) {
      return undefined;
    }

    value = (value as Record<string, unknown>)[segment];
  }

  if (value instanceof Signal) {
    value = value.value;
  }

  return value;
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
type Branch = { condition: string[] | undefined; content: DocumentFragment };

const invalid: (node: Node) => never = (node) => {
  throw new Error(
    `Invalid block marker "${node.nodeValue}". Check paths, nesting, and shared parent; ` +
      "use explicit tbody and closing tags.",
  );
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
  branches: Branch[],
  app: unknown,
  scopes: Scope[],
  { source: sourcePath, item: itemName, index: indexName, key: keyPath }: EachHeader,
): Cleanup => {
  let rows = new Map<unknown, Iteration>();
  let disposeEmpty: Cleanup | undefined;

  const clear = () => {
    for (const row of rows.values()) row.dispose();
    rows.clear();
    disposeEmpty?.();
    disposeEmpty = undefined;
    while (start.nextSibling && start.nextSibling !== end) start.nextSibling.remove();
  };

  const stop = effect(() => {
    try {
      const source = resolve(app, sourcePath, scopes);
      const items: unknown[] = Array.isArray(source) ? source : [];
      const keys =
        keyPath &&
        items.map((item, index) => {
          const local = { [itemName]: item, ...(indexName ? { [indexName]: index } : {}) };
          return resolve(app, keyPath, [local, ...scopes]);
        });
      if (keys && new Set(keys).size !== keys.length) {
        throw new Error("Duplicate each keys: keys must be unique within their loop.");
      }

      // Only the source and key paths subscribe this effect, not row bindings.
      untracked(() =>
        batch(() => {
          if (!items.length) {
            if (disposeEmpty) return;
            clear();
            if (branches[1]) {
              const fragment = branches[1].content.cloneNode(true) as DocumentFragment;
              disposeEmpty = bindTemplate(fragment, app, scopes);
              end.before(fragment);
            }
            return;
          }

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
              const local = {
                [itemName]: localItem,
                ...(indexName ? { [indexName]: localIndex } : {}),
              };
              const fragment = branches[0]!.content.cloneNode(true) as DocumentFragment;
              const dispose = bindTemplate(fragment, app, [local, ...scopes]);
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

          let anchor: Node = end;
          for (const row of [...rows.values()].reverse()) {
            if (row.end.nextSibling !== anchor) {
              const parent = end.parentNode!;
              for (let node: Node | null = row.start; node;) {
                const following: Node | null = node.nextSibling;
                if (typeof parent.moveBefore === "function") {
                  parent.moveBefore(node, anchor);
                } else {
                  parent.insertBefore(node, anchor);
                }
                if (node === row.end) break;
                node = following;
              }
            }
            anchor = row.start;
          }
        }),
      );
    } catch (error) {
      untracked(clear);
      throw error;
    }
  });

  return () => {
    stop();
    clear();
  };
};

export const bindTemplate = (
  root: DocumentFragment,
  app: unknown,
  scopes: Scope[] = [],
): Cleanup => {
  const disposers: Cleanup[] = [];
  const dispose = () => {
    for (const cleanup of disposers.splice(0)) {
      cleanup();
    }
  };

  const visit = (parent: Node) => {
    for (let node = parent.firstChild; node;) {
      let next = node.nextSibling;
      const [kind, data = ""] = parseMarker(node) ?? [];

      if (kind === "if" || kind === "each") {
        const start = node;
        const blockKind = kind;
        const header = kind === "each" ? parseEach(data) : undefined;
        const condition = kind === "if" ? parsePath(data) : undefined;

        if (kind === "each" ? !header : !condition) {
          invalid(start);
        }

        let branch: Branch = { condition, content: document.createDocumentFragment() };
        const branches = [branch];
        const stack: string[] = [];
        let hasElse = false;
        let end = next;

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

            if (
              hasElse ||
              (operand && (blockKind === "each" || !/^if\s/.test(operand) || !condition))
            ) {
              invalid(end);
            }

            hasElse = !operand;
            branch = { condition, content: document.createDocumentFragment() };
            branches.push(branch);
            end.remove();
          } else {
            branch.content.append(end);
          }

          end = following;
        }

        if (!end) {
          invalid(start);
        }

        const closer = end;
        next = closer.nextSibling;
        if (header) {
          disposers.push(bindEach(start, closer, branches, app, scopes, header));
          node = next;
          continue;
        }

        let active: Branch | undefined;
        let disposeBranch: Cleanup | undefined;

        const clear = () => {
          disposeBranch?.();
          disposeBranch = undefined;

          while (start.nextSibling && start.nextSibling !== closer) {
            start.nextSibling.remove();
          }
        };

        const stop = effect(() => {
          // No condition means "else"; find() selects the first match in template order.
          const selected = branches.find(
            (branch) => !branch.condition || resolve(app, branch.condition, scopes),
          );

          if (selected === active) {
            return;
          }

          clear();
          active = selected;

          if (selected) {
            const fragment = selected.content.cloneNode(true) as DocumentFragment;
            disposeBranch = bindTemplate(fragment, app, scopes);
            closer.before(fragment);
          }
        });

        disposers.push(() => {
          stop();
          clear();
        });
      } else if (kind === "bind") {
        const path = parsePath(data);

        if (path) {
          const text = document.createTextNode("");
          parent.replaceChild(text, node);
          disposers.push(
            effect(() => {
              text.data = String(resolve(app, path, scopes) ?? "");
            }),
          );
        } else {
          console.warn(`Invalid binding path "${data.trim()}". Use a dot-separated property path.`);
        }
      } else if (kind === "else" || kind === "endif" || kind === "endeach") {
        invalid(node);
      } else if (node.nodeType === Node.ELEMENT_NODE && !(node instanceof HTMLTemplateElement)) {
        visit(node);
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
