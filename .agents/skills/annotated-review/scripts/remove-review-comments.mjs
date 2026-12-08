import { execFileSync } from "node:child_process";
import { chmod, lstat, readFile, rename, rm, writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { extname, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { parsers as javascript } from "prettier/plugins/babel";
import { parsers as typescript } from "prettier/plugins/typescript";
import { parsers as css } from "prettier/plugins/postcss";
import { parsers as markdown } from "prettier/plugins/markdown";

const OPEN = "<NO-COMMIT>";
const CLOSE = "</NO-COMMIT>";
const supported = /^\.(?:[cm]?[jt]s|[jt]sx|css|md|markdown)$/i;

/**
 * Walks a parser tree in source order using that parser's child collection.
 *
 * @param node - Root of the subtree to inspect.
 * @param children - Reads the immediate children of one node.
 * @returns The root followed by its descendants.
 */
function* descendants(node, children) {
  yield node;
  for (const child of children(node)) {
    yield* descendants(child, children);
  }
}

/**
 * Locates comments in source coordinates, including braces owned by JSX.
 *
 * @param source - UTF-8 text decoded without its optional leading BOM.
 * @param file - Filename identifying the syntax for the parser.
 * @returns A promise for ordered half-open ranges, excluding quoted examples.
 * @throws When the selected parser rejects the source.
 */
async function commentRanges(source, file) {
  const extension = extname(file).toLowerCase();
  if (extension === ".css") {
    const tree = await css.css.parse(source, { parser: "css" });
    return [...descendants(tree, (n) => n.nodes ?? [])]
      .filter((n) => n.type === "css-comment")
      .map((n) => [n.source.start.offset, n.source.end.offset]);
  }
  if (extension === ".md" || extension === ".markdown") {
    const tree = await markdown.markdown.parse(source, { parser: "markdown" });
    return [...descendants(tree, (n) => n.children ?? [])]
      .filter((n) => n.type === "html" && n.value.startsWith("<!--"))
      .map((n) => [n.position.start.offset, n.position.end.offset]);
  }
  const parser = /ts[x]?$/.test(extension) ? typescript.typescript : javascript.babel;
  const tree = await parser.parse(source, { filepath: file });
  const comments = tree.comments.map((n) => n.range ?? [n.start, n.end]);
  // The braces belong to the annotation only for an empty JSX expression.
  const wrappers = new Map();
  if (source.includes("{/*")) {
    const children = (n) =>
      Object.values(n)
        .flat()
        .filter((v) => v?.type);
    for (const n of descendants(tree, children)) {
      if (n.type === "JSXExpressionContainer" && n.expression.type === "JSXEmptyExpression") {
        const [start, end] = n.range ?? [n.start, n.end];
        wrappers.set(start + 1, end - 1);
      }
    }
  }
  return comments.map(([start, end]) =>
    wrappers.get(start) === end ? [start - 1, end + 1] : [start, end],
  );
}

/**
 * Removes standalone, paired review annotations, retaining original line endings.
 *
 * @param input - Complete file text including any initial BOM.
 * @param file - Filename used to select the parser and locate ambiguous tags.
 * @returns A promise for the cleaned text and number of removed annotations.
 * @throws If parsing fails or a marked comment cannot be removed as whole lines.
 */
export async function removeReviewComments(input, file) {
  const bom = input.startsWith("\uFEFF") ? "\uFEFF" : "";
  const source = input.slice(bom.length);
  const chunks = [bom];
  let cursor = 0;
  let count = 0;
  if (!source.includes(OPEN) && !source.includes(CLOSE)) {
    return { text: input, count };
  }
  for (const [start, end] of await commentRanges(source, file)) {
    const raw = source.slice(start, end);
    const body = raw
      .replace(/^(?:\{?\/\*|\/\/|<!--)/, "")
      .replace(/(?:\*\/\}?|-->)$/, "")
      .replace(/^[ \t]*\*[ \t]?/gm, "")
      .trim();
    if (!body.startsWith(OPEN) && !body.endsWith(CLOSE)) {
      continue;
    }
    const inner = body.slice(OPEN.length, -CLOSE.length);
    const first = source.lastIndexOf("\n", start - 1) + 1;
    const newline = source.indexOf("\n", end);
    const next = newline < 0 ? source.length : newline + 1;
    if (
      !body.startsWith(OPEN) ||
      !body.endsWith(CLOSE) ||
      inner.includes(OPEN) ||
      inner.includes(CLOSE) ||
      (raw.startsWith("<!--") && raw.indexOf("-->") !== raw.length - 3) ||
      !/^[ \t]*$/.test(source.slice(first, start)) ||
      !/^[ \t]*\r?\n?$/.test(source.slice(end, next))
    ) {
      const line = source.slice(0, start).split("\n").length;
      throw new Error(file + ":" + line + " — проверьте границы пометки");
    }
    chunks.push(source.slice(cursor, first));
    cursor = next;
    count++;
  }
  return { text: chunks.join("") + source.slice(cursor), count };
}

/**
 * Collects the selected files whose working copies contain removable annotations.
 *
 * @param paths - Explicit filenames, or an empty list for Git's file selection.
 * @returns A promise for all edits, prepared before the first file is replaced.
 * @throws If Git, UTF-8 decoding, parsing or reading a selected file fails.
 */
async function collectChanges(paths) {
  const files = paths.length
    ? paths
    : execFileSync("git", ["ls-files", "-coz", "--exclude-standard"], {
        encoding: "utf8",
        maxBuffer: 64 << 20,
      })
        .split("\0")
        .filter((p) => supported.test(extname(p)));
  const changes = [];
  for (const file of new Set(files.map((p) => resolve(p)))) {
    const stat = await lstat(file).catch((error) => {
      if (error.code === "ENOENT" && !paths.length) {
        return undefined;
      }
      throw error;
    });
    if (!stat?.isFile()) {
      continue;
    }
    if (!supported.test(extname(file))) {
      throw new Error("Неподдерживаемый файл: " + file);
    }
    const before = await readFile(file);
    if (!before.includes(OPEN) && !before.includes(CLOSE)) {
      continue;
    }
    const input = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(before);
    const { text, count } = await removeReviewComments(input, file);
    if (count) {
      changes.push({ file, before, text, count, mode: stat.mode });
    }
  }
  return changes;
}

/**
 * Lists removable comments and applies the prepared edits when requested.
 *
 * @param args - CLI arguments including the optional --write flag and filenames.
 * @returns Resolves after printing counts and completing any requested writes.
 * @throws If preview preparation or replacement of a working file fails.
 */
async function main(args) {
  if (args.includes("--help")) {
    console.log("node remove-review-comments.mjs [--write] [--] [file ...]");
    return;
  }
  const write = args[0] === "--write";
  const paths = args.slice(write ? 1 : 0);
  if (paths[0] === "--") {
    paths.shift();
  } else if (paths.some((p) => p.startsWith("-"))) {
    throw new Error("Неизвестный параметр. См. --help.");
  }
  const changes = await collectChanges(paths);
  for (const { file, before, text, count, mode } of changes) {
    console.log(count + "\t" + file);
    if (write) {
      if (!before.equals(await readFile(file))) {
        throw new Error("Файл изменился: " + file);
      }
      const tmp = file + "." + randomUUID() + ".tmp";
      try {
        await writeFile(tmp, text, { flag: "wx", mode });
        await chmod(tmp, mode);
        await rename(tmp, file);
      } finally {
        await rm(tmp, { force: true });
      }
    }
  }
  console.log((write ? "Очищено файлов: " : "Будет очищено файлов: ") + changes.length);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main(process.argv.slice(2)).catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
