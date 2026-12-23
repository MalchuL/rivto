import { BlockDropFeedback } from "./block-drop-feedback";

it("keeps a single line in the receiving editor when crossing roots and clears it on exit", () => {
  const source = document.createElement("div");
  const receiver = document.createElement("div");
  const scope = { root: receiver, onDetach: jest.fn() };
  const feedback = new BlockDropFeedback(source);
  const destination = { kind: "between" as const, parentId: null, previousId: "a", nextId: "b" };
  const indicator = { left: 0, top: 20, width: 100, height: 2 };
  feedback.update({ element: source, destination, indicator });
  const line = source.querySelector(".rivto-block-drop-line");
  expect(line).not.toBeNull();
  feedback.update({ element: receiver, scope, destination, indicator });
  expect(receiver.firstChild).toBe(line);
  expect(source.childElementCount).toBe(0);
  feedback.update({ element: source, destination, indicator });
  expect(source.firstChild).toBe(line);
  expect(receiver.childElementCount).toBe(0);
  feedback.update({ element: receiver, scope, destination, indicator });
  feedback.clear();
  expect(receiver.childElementCount).toBe(0);
  expect(receiver.hasAttribute("data-block-drop-active")).toBe(false);
  expect(scope.onDetach).not.toHaveBeenCalled();
});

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
