import { effect, Signal } from "@preact/signals-core";

const pathPattern = /^[$A-Z_a-z][$\w]*(?:\.[$A-Z_a-z][$\w]*)*$/;
const blockedNames = new Set(["__proto__", "prototype", "constructor"]);

const parsePath = (instruction: string): string[] | undefined => {
  const path = instruction.trim();
  const segments = path.split(".");

  if (!pathPattern.test(path) || segments.some((segment) => blockedNames.has(segment))) {
    console.warn(`Invalid binding path "${path}". Use a dot-separated property path.`);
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

const parseMarker = (node: Node): string | undefined => {
  if (node.nodeType === Node.PROCESSING_INSTRUCTION_NODE) {
    const marker = node as ProcessingInstruction;
    if (marker.target === "bind") {
      return marker.data;
    }
  } else if (node.nodeType === Node.COMMENT_NODE) {
    const match = /^\?bind(?:\s+|$)([\s\S]*)$/.exec(node.nodeValue ?? "");
    if (match) {
      return match[1]!.replace(/\?$/, "");
    }
  }

  return undefined;
};

export const bindText = (root: DocumentFragment, app: unknown) => {
  const disposers: (() => void)[] = [];

  const visit = (parent: Node) => {
    for (const node of [...parent.childNodes]) {
      if (node instanceof HTMLTemplateElement) {
        continue;
      }

      const instruction = parseMarker(node);

      if (instruction === undefined) {
        if (node.nodeType === Node.ELEMENT_NODE) {
          visit(node);
        }
        continue;
      }

      const segments = parsePath(instruction);

      if (segments === undefined) {
        continue;
      }

      const text = document.createTextNode("");
      parent.replaceChild(text, node);
      disposers.push(
        effect(() => {
          text.data = String(resolve(app, segments) ?? "");
        }),
      );
    }
  };

  visit(root);

  return () => {
    for (const dispose of disposers.splice(0)) {
      dispose();
    }
  };
};
