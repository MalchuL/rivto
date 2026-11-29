import { TestBlockEditorAdapter } from "../../test-utils/test-block-editor-adapter";
import { BlockEditorController } from "../block-editor-controller";

it("retains one state object and one removal subscription per block across view changes", () => {
  const adapter = new TestBlockEditorAdapter();
  const editor = new BlockEditorController({ adapter });
  const otherEditor = new BlockEditorController({ adapter });
  adapter.setNode("widget");
  adapter.setBlockIds(["widget"]);
  const releaseRoot = editor.attach(document.createElement("div"));
  editor.viewState.set("widget", { size: 500 });
  editor.viewState.set("widget", { size: 620 });
  editor.viewState.set("widget", (previous) => ({ ...previous, label: "widget" }));
  releaseRoot();
  adapter.setBlockIds([]);
  adapter.setNode("widget", { content: "updated" });
  expect(editor.viewState.get("widget")).toEqual({ size: 620, label: "widget" });
  expect(otherEditor.viewState.get("widget")).toEqual({});
  expect(adapter.blocks.subscribeBlockNode).toHaveBeenCalledTimes(1);
  expect(adapter.blocks.subscribeBlockIds).not.toHaveBeenCalled();
  const read = adapter.blocks.getBlockNode;
  editor.viewState.set("widget", { label: "widget" });
  expect(editor.viewState.get("widget")).toEqual({ label: "widget" });
  editor.viewState.set("widget", {});
  read.mockClear();
  adapter.setNode("widget", { content: "updated again" });
  expect(read).not.toHaveBeenCalled();
  editor.destroy();
  otherEditor.destroy();
});

it("releases addressed subscriptions on repeated removal and editor destruction", () => {
  const adapter = new TestBlockEditorAdapter();
  const editor = new BlockEditorController({ adapter });
  const reads = adapter.blocks.getBlockNode;
  for (let cycle = 0; cycle < 4; cycle += 1) {
    adapter.setNode("widget");
    expect(editor.viewState.get("widget")).toEqual({});
    editor.viewState.set("widget", { size: 500 });
    reads.mockClear();
    adapter.deleteNode("widget");
    expect(reads).toHaveBeenCalledTimes(1);
    editor.viewState.set("widget", { size: 620 });
    expect(editor.viewState.get("widget")).toEqual({});
  }
  adapter.setNode("widget");
  editor.viewState.set("widget", { size: 500 });
  expect(adapter.blocks.subscribeBlockNode).toHaveBeenCalledTimes(5);
  editor.destroy();
  reads.mockClear();
  editor.viewState.set("widget", { size: 620 });
  adapter.deleteNode("widget");
  expect(editor.viewState.get("widget")).toEqual({});
  expect(reads).not.toHaveBeenCalled();
});

it("releases a subscription if the adapter deletes the block during setup", () => {
  const adapter = new TestBlockEditorAdapter();
  const release = jest.fn();
  const editor = new BlockEditorController({
    adapter: {
      ...adapter,
      blocks: {
        ...adapter.blocks,
        subscribeBlockRemoval: (_id, removed) => {
          adapter.deleteNode("widget");
          removed();
          return release;
        },
      },
    },
  });
  adapter.setNode("widget");
  editor.viewState.set("widget", { size: 500 });
  expect(editor.viewState.get("widget")).toEqual({});
  expect(release).toHaveBeenCalledTimes(1);
  expect(adapter.blocks.subscribeBlockNode).not.toHaveBeenCalled();
  editor.destroy();
});
