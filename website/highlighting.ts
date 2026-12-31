import { highlightAll, type GrammarRule } from "microlighter";
import { createGrammarLoader } from "microlighter/grammar-dependencies.js";

// Use the loader so dev-server cache query strings cannot create a second
// copy of the HTML grammar separate from the one used by highlightAll.
const grammarReady = createGrammarLoader()(["html", "bash"]).then(({ languages }) => {
  // The stock Bash grammar does not classify commands such as `upm add`.
  languages.bash!.patterns.unshift({
    match: "^[ \\t]*(upm)\\b(?:[ \\t]+(add|install|run|remove)\\b)?",
    captures: {
      1: { name: "entity.name.function" },
      2: { name: "keyword.control" },
    },
  });

  const html = languages.html!;
  // Extend the same grammar object that Microlighter loads for language-html.
  html.patterns.unshift({
    begin: "(<\\?)(bind|if|else|each|endif|endeach)(?=\\s|\\??>)",
    end: "\\??>",
    beginCaptures: {
      1: { name: "punctuation.definition.processing-instruction.begin" },
      2: { name: "keyword.control.hayloft" },
    },
    endCaptures: {
      0: { name: "punctuation.definition.processing-instruction.end" },
    },
    patterns: [
      { match: "\\b(?:if|as)\\b", name: "keyword.control.hayloft" },
      {
        match: "[A-Za-z_$][\\w$]*(?:\\.[A-Za-z_$][\\w$]*)*",
        name: "variable.other.hayloft",
      },
      { match: "[(),]", name: "punctuation.hayloft" },
    ],
  });

  // HTML already supports :bindings; add Hayloft's @event and @ref attributes.
  const tags = html.repository!.tags as GrammarRule;
  tags.patterns!.unshift(
    {
      begin: "[ \\t]+(@[A-Za-z_$][\\w$:-]*)\\s*=\\s*(['\"])",
      end: "\\2",
      beginCaptures: {
        1: { name: "entity.other.attribute-name" },
        2: { name: "punctuation.definition.string.begin" },
      },
      endCaptures: {
        0: { name: "punctuation.definition.string.end" },
      },
      contentName: "string.quoted.attribute-value",
      patterns: [{ include: "#entities" }],
    },
    {
      match: "[ \\t]+(@[A-Za-z_$][\\w$:-]*)\\s*=\\s*([^\\s\"'`=<>]+)",
      captures: {
        1: { name: "entity.other.attribute-name" },
        2: { name: "string.unquoted.attribute-value" },
      },
    },
  );
});

export const highlightCode = async () => {
  if (CSS.highlights && typeof Highlight !== "undefined") {
    await grammarReady;
    return highlightAll();
  }
};
