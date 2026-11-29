import { resolveEdgelessPointerSelection } from "./edgeless-pointer-target";

test.each([
  ["root", [], false, "root"],
  ["child", [], false, "group"],
  ["child", ["other"], false, "group"],
  ["child", ["group"], false, "child"],
  ["child", ["sibling"], false, "child"],
  ["child", ["child"], false, "child"],
  ["child", [], true, "child"],
] as const)(
  "resolves %s with selection %j and toggle %s to %s",
  (hit, current, toggle, expected) => {
    const parent = (id: string) => (id === "child" || id === "sibling" ? "group" : undefined);
    expect(resolveEdgelessPointerSelection(hit, current, toggle, parent).id).toBe(expected);
  },
);

test("preserves a multi-selection on press and toggles its members with Ctrl/Cmd", () => {
  const selected = ["group", "other"];
  const parent = (id: string) => (id === "child" ? "group" : undefined);
  expect(resolveEdgelessPointerSelection("child", selected, false, parent).items).toBe(selected);
  expect(resolveEdgelessPointerSelection("child", selected, true, parent).items).toEqual([
    "group",
    "other",
    "child",
  ]);
  expect(resolveEdgelessPointerSelection("other", selected, true, parent).items).toEqual(["group"]);
});
