import { effect, Signal } from "@preact/signals-core";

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

const resolve = (app: unknown, segments: string[]) => {
  let value = app;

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
    const match = /^\?(bind|if|else|endif)(?=\s|\?|$)\s*([\s\S]*)$/.exec(node.nodeValue ?? "");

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
    `Invalid conditional marker "${node.nodeValue}": check if/else/endif order and paths. ` +
      "Markers must share a DOM parent; add explicit containers (such as tbody) and closing tags.",
  );
};

export const bindTemplate = (root: DocumentFragment, app: unknown): Cleanup => {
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

      if (kind === "if") {
        const start = node;
        const condition = parsePath(data);

        if (!condition) {
          invalid(start);
        }

        let branch: Branch = { condition, content: document.createDocumentFragment() };
        const branches = [branch];
        let depth = 0;
        let end = next;

        // Match only sibling markers; nested regions are bound when activated.
        while (end) {
          const following: ChildNode | null = end.nextSibling;
          const [kind, data = ""] = parseMarker(end) ?? [];

          if (kind === "if") {
            depth++;
          } else if (kind === "endif") {
            if (depth === 0) {
              break;
            }

            depth--;
          }

          if (kind === "else" && depth === 0) {
            const operand = data.trim();
            // For "else if path", operand is "if path"; slice(3) removes "if ".
            const condition = operand ? parsePath(operand.slice(3)) : undefined;

            if (!branch.condition || (operand && (!/^if\s/.test(operand) || !condition))) {
              invalid(end);
            }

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
            (branch) => !branch.condition || resolve(app, branch.condition),
          );

          if (selected === active) {
            return;
          }

          clear();
          active = selected;

          if (selected) {
            const fragment = selected.content.cloneNode(true) as DocumentFragment;
            disposeBranch = bindTemplate(fragment, app);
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
              text.data = String(resolve(app, path) ?? "");
            }),
          );
        } else {
          console.warn(`Invalid binding path "${data.trim()}". Use a dot-separated property path.`);
        }
      } else if (kind === "else" || kind === "endif") {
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
