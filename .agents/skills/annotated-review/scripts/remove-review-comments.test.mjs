import assert from "node:assert/strict";
import test from "node:test";
import { removeReviewComments } from "./remove-review-comments.mjs";

const block = "/* <NO-COMMIT>\n * Review only.\n * </NO-COMMIT> */";
const html = "<!-- <NO-COMMIT> пояснение </NO-COMMIT> -->";
const examples = [
  ["x.ts", "const s = \x60\n" + block + "\n\x60;\n", block, "/** Docs. */\nlet x: number;"],
  ["x.jsx", "const view = <section>\n", "  {" + block + "}", "  <p />\n</section>;\n"],
  ["x.js", "if (active)\n", "// <NO-COMMIT> 日本語 </NO-COMMIT>", "  run();\n"],
  ["x.css", ".note {\n", "  " + block, '  content: "/* <NO-COMMIT> literal </NO-COMMIT> */";\n}'],
  ["x.md", "\x60\x60\x60html\n" + html + "\n\x60\x60\x60\n\n", html, "# Title\n"],
];

for (const [file, before, annotation, after] of examples) {
  test(file + " removes only the complete comment", async () => {
    const input = "\uFEFF" + (before + annotation + "\n" + after).replaceAll("\n", "\r\n");
    const expected = "\uFEFF" + (before + after).replaceAll("\n", "\r\n");
    assert.deepEqual(await removeReviewComments(input, file), { text: expected, count: 1 });
    assert.deepEqual(await removeReviewComments(expected, file), { text: expected, count: 0 });
  });
}

test("refuses partial, nested or inline review comments", async () => {
  for (const comment of [
    "// <NO-COMMIT> unfinished",
    "// orphan </NO-COMMIT>",
    "/* <NO-COMMIT> <NO-COMMIT> </NO-COMMIT> */",
    "const count = 1; // <NO-COMMIT> comment </NO-COMMIT>",
    "if (active)\n{/* <NO-COMMIT> a real JS block </NO-COMMIT> */}\nrun();",
  ]) {
    await assert.rejects(removeReviewComments(comment, "file.js"), /границы/);
  }
});
