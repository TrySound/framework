import { afterEach, expect, it } from "vitest";
import { highlightCode } from "../website/highlighting";

let host: HTMLPreElement;

afterEach(() => {
  host?.remove();
  CSS.highlights.clear();
});

const highlight = async (source: string, language = "html") => {
  host = document.createElement("pre");
  const code = document.createElement("code");
  code.className = `language-${language}`;
  code.textContent = source;
  host.append(code);
  document.body.append(host);
  await highlightCode();
  return code;
};

const tokens = (category: string) =>
  [...(CSS.highlights.get(category) ?? [])]
    .sort((a, b) => a.startOffset - b.startOffset)
    .map((range) => range.toString());

it("highlights Hayloft instructions, paths, loop locals, and both endings", async () => {
  const source = `<?bind user.name>
<?if visible?>
<?else if failed>
<?else>
<?endif>
<?each items as item, index (item.id)?>
<?bind item.title>
<?endeach>`;
  const code = await highlight(source);

  expect(tokens("keyword")).toEqual([
    "bind",
    "if",
    "else",
    "if",
    "else",
    "endif",
    "each",
    "as",
    "bind",
    "endeach",
  ]);
  expect(tokens("variable")).toEqual([
    "user.name",
    "visible",
    "failed",
    "items",
    "item",
    "index",
    "item.id",
    "item.title",
  ]);
  expect(tokens("punctuation")).toContain("<?");
  expect(tokens("punctuation")).toContain("?>");
  expect(tokens("punctuation")).toContain(">");
  expect(tokens("punctuation")).toContain("(");
  expect(code.textContent).toBe(source);
  expect(code.children.length).toBe(0);
});

it("highlights events and refs alongside native and bound HTML attributes", async () => {
  await highlight(`<input :value="name" @input="updateName" @ref='attach' disabled>
<button @click=save title="Save">Save</button>`);

  expect(tokens("attribute-name")).toEqual([
    ":value",
    "@input",
    "@ref",
    "disabled",
    "@click",
    "title",
  ]);
  expect(tokens("attribute-value")).toEqual(["name", "updateName", "attach", "save", "Save"]);
  expect(tokens("tag")).toEqual(["input", "button", "button"]);
});

it("keeps instruction-like text in comments, raw text, and script strings in its HTML context", async () => {
  await highlight(`<!-- <?if comment> -->
<textarea><?each raw as item></textarea>
<script>const message = "<?bind example>";</script>`);

  expect(tokens("comment")).toContain("<!-- <?if comment> -->");
  expect(tokens("keyword")).not.toContain("if");
  expect(tokens("keyword")).not.toContain("each");
  expect(tokens("keyword")).not.toContain("bind");
  expect(tokens("string")).toContain('"<?bind example>"');
});

it("highlights upm commands in Bash examples", async () => {
  const code = await highlight("upm add hayloft", "bash");
  expect(tokens("function")).toEqual(["upm"]);
  expect(tokens("keyword")).toEqual(["add"]);
  expect(code.textContent).toBe("upm add hayloft");
  expect(code.children.length).toBe(0);
});
