import { BlockDropFeedback } from "../block-drop-feedback";

it("outlines the receiving shell across its header and child-list append regions", () => {
  const root = document.createElement("div");
  root.dataset.rivtoBlockEditor = "true";
  root.innerHTML =
    '<section data-block-id="parent"><header></header><div class="children"></div></section>';
  const shell = root.querySelector("section")!;
  const header = root.querySelector("header")!;
  const children = root.querySelector<HTMLElement>(".children")!;
  const feedback = new BlockDropFeedback(root);
  const destination = { kind: "inside" as const, parentId: "parent" };
  for (const element of [header, children, header]) {
    feedback.update({ element, destination, outlineElement: shell });
    expect(shell.getAttribute("data-block-drop-active")).toBe("true");
    expect(root.querySelectorAll("[data-block-drop-active]")).toHaveLength(1);
    expect(element.hasAttribute("data-block-drop-active")).toBe(false);
  }
  feedback.clear();
  expect(root.querySelectorAll("[data-block-drop-active]")).toHaveLength(0);
});

it("paints the supplied region without inferring a shell from DOM ancestry", () => {
  const root = document.createElement("div");
  root.dataset.rivtoBlockEditor = "true";
  root.innerHTML =
    '<section data-block-id="parent"><div data-rivto-block-editor><header></header></div></section>';
  const shell = root.querySelector("section")!;
  const header = root.querySelector("header")!;
  const feedback = new BlockDropFeedback(root);
  const destination = { kind: "inside" as const, parentId: "parent" };
  feedback.update({ element: header, destination });
  expect(header.getAttribute("data-block-drop-active")).toBe("true");
  expect(shell.hasAttribute("data-block-drop-active")).toBe(false);
  shell.append(header);
  feedback.update({
    element: header,
    destination: { kind: "between", parentId: "parent", previousId: null, nextId: "child" },
    indicator: { left: 0, top: 0, width: 50, height: 2 },
  });
  expect(header.getAttribute("data-block-drop-active")).toBe("between");
  expect(shell.hasAttribute("data-block-drop-active")).toBe(false);
  feedback.clear();
  expect(root.querySelectorAll("[data-block-drop-active]")).toHaveLength(0);
});

it("switches between body outline and boundary line for the same receiving parent", () => {
  const root = document.createElement("div");
  root.innerHTML = "<section><header></header><main></main></section>";
  const shell = root.querySelector("section")!;
  const header = root.querySelector("header")!;
  const feedback = new BlockDropFeedback(root);
  const destination = { kind: "inside" as const, parentId: "parent" };
  feedback.update({ element: header, destination, outlineElement: shell });
  expect(shell.getAttribute("data-block-drop-active")).toBe("true");
  feedback.update({
    element: header,
    destination,
    outlineElement: shell,
    indicator: { left: 24, top: 100, width: 76, height: 2 },
  });
  expect(shell.hasAttribute("data-block-drop-active")).toBe(false);
  expect(header.getAttribute("data-block-drop-active")).toBe("between");
  const line = root.querySelector<HTMLElement>(".rivto-block-drop-line")!;
  expect(line.hidden).toBe(false);
  expect(line.style.transform).toBe("translate(24px, 100px)");
  feedback.update({ element: header, destination, outlineElement: shell });
  expect(shell.getAttribute("data-block-drop-active")).toBe("true");
  expect(header.hasAttribute("data-block-drop-active")).toBe(false);
  expect(line.hidden).toBe(true);
  feedback.clear();
});

it("keeps one boundary line with the current receiving attachment", () => {
  const root = document.createElement("div");
  const foreign = document.createElement("div");
  const anchor = document.createElement("section");
  const marker = document.createElement("span");
  const feedback = new BlockDropFeedback(root);
  const target = {
    element: anchor,
    destination: {
      kind: "between" as const,
      parentId: "parent",
      previousId: null,
      nextId: "child",
    },
    indicator: { left: 10, top: 20, width: 80, height: 2 },
  };
  feedback.update(target);
  const line = root.querySelector<HTMLElement>(".rivto-block-drop-line")!;
  expect(line.parentElement).toBe(root);

  const scope = { root: foreign, onDetach: () => () => {} };
  feedback.update({ ...target, scope });
  expect(line.parentElement).toBe(foreign);
  foreign.append(marker);
  feedback.update({
    ...target,
    scope,
    indicator: { left: 30, top: 40, width: 60, height: 2 },
  });
  expect([...foreign.children]).toEqual([line, marker]);
  expect(line.style.transform).toBe("translate(30px, 40px)");

  feedback.update(target);
  expect(line.parentElement).toBe(root);
  feedback.clear();
  expect(line.parentNode).toBeNull();
  expect(anchor.hasAttribute("data-block-drop-active")).toBe(false);
});
