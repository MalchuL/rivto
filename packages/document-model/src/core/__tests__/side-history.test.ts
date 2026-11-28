import { YjsDoc } from "@chulane/crdt-doc";
import { DocumentModelImpl } from "../document-model";

it("restores a block moved between additional roots", async () => {
  const doc = new YjsDoc("side-history");
  const model = new DocumentModelImpl(doc);
  model.blocks.insertBlock(
    { id: "left", type: "paragraph", children: [{ id: "a", type: "paragraph" }] },
    { parentId: null, additional: true },
  );
  model.blocks.insertBlock(
    { id: "right", type: "paragraph", children: [{ id: "b", type: "paragraph" }] },
    { parentId: null, additional: true },
  );
  model.history.clear();
  model.blocks.moveBlock("a", "b", "before");
  expect(model.blocks.getParentId("a")).toBe("right");
  model.history.undo();
  expect(model.blocks.getParentId("a")).toBe("left");
  await model.destroy();
});
