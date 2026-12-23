import { createTestCoreEditor, createTestReactEditor } from "../../../test-utils";
import { paragraphBlockFactory } from "../../../block-factories";
import { fileExtension } from "../file";
import { kanbanExtension } from "../../containers/kanban/kanban";
import { FileIngestion } from "./file-ingestion";

const jestApi = (import.meta as ImportMeta & { jest: typeof jest }).jest;

/**
 * Creates a canvas file representation for ingestion tests.
 *
 * @param name - File name stored in the prepared metadata.
 * @returns A complete canvas file representation.
 */
function preparedFile(name: string) {
  return {
    kind: "element" as const,
    type: "file",
    props: { uri: `test:${name}`, name, mimeType: "text/plain" },
    width: 240,
    height: 64,
  };
}

// Supply a stable stored reference without claiming unrelated reads.
const provider = { write: async () => "test:file", read: async () => undefined };

test("inserts successful jobs in source order and reports a failed job to the host once", async () => {
  const editor = await createTestCoreEditor();
  const panel = createTestReactEditor({ editor, extensions: [fileExtension({ provider })] });
  let finishFirst: ((value: ReturnType<typeof preparedFile>) => void) | undefined;
  // Keep the first input pending while later preparations complete.
  const first = new Promise<ReturnType<typeof preparedFile>>((resolve) => {
    finishFirst = resolve;
  });
  const errors: unknown[] = [];
  const ingestion = new FileIngestion({ onError: (error) => errors.push(error) });
  ingestion.ingest({
    panel,
    destination: { kind: "element", x: 0, y: 0 },
    items: ["first", "failed", "last"],
    // Fail only the middle input to verify that the host sees one failure and both neighbors commit.
    prepare: async (item) => {
      if (item === "first") {
        return first;
      }
      if (item === "failed") {
        throw new Error("failed upload");
      }
      return preparedFile(item);
    },
    staleMessage: "Destination changed",
  });
  finishFirst!(preparedFile("first"));
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(panel.elements.getElements().map((element) => element.props.name)).toEqual([
    "first",
    "last",
  ]);
  expect(panel.elements.getElements().map((element) => element.zIndex)).toEqual([1, 2]);
  expect(errors).toEqual([new Error("failed upload")]);
  await panel.editor.destroy();
  await editor.destroy();
});

test("reports an insertion failure when a handler returns the wrong placement", async () => {
  const editor = await createTestCoreEditor();
  const panel = createTestReactEditor({ editor, extensions: [fileExtension({ provider })] });
  const errors: unknown[] = [];
  const ingestion = new FileIngestion({ onError: (error) => errors.push(error) });
  ingestion.ingest({
    panel,
    destination: { kind: "element", x: 0, y: 0 },
    items: ["file"],
    // Return the wrong representation to exercise insertion failure feedback.
    prepare: async () => ({ kind: "inline" as const, content: "file" }),
    staleMessage: "Destination changed",
  });
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(errors).toEqual([
    expect.objectContaining({ message: expect.stringContaining("does not match") }),
  ]);
  expect(panel.elements.getElements()).toHaveLength(0);
  await panel.editor.destroy();
  await editor.destroy();
});

test("refuses a file block when the receiving block rejects its type", async () => {
  const editor = await createTestCoreEditor();
  const panel = createTestReactEditor({ editor, extensions: [fileExtension({ provider })] });
  const parent = panel.blocks.insertBlock({ type: "paragraph" }, { parentId: null });
  const permission = jestApi.spyOn(panel.editor.blocks, "canMove").mockReturnValue(false);
  const errors: unknown[] = [];
  const ingestion = new FileIngestion({ onError: (error) => errors.push(error) });
  ingestion.ingest({
    panel,
    destination: { kind: "block", placement: { kind: "inside", parentId: parent.id } },
    items: ["file"],
    prepare: async () => ({ kind: "block", type: "file", props: { uri: "test:file" } }),
    staleMessage: "Destination changed",
  });
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(permission).toHaveBeenCalledWith(
    expect.objectContaining({
      destination: { parentId: parent.id, beforeId: undefined },
      sources: [expect.objectContaining({ type: "file", props: { uri: "test:file" } })],
    }),
  );
  expect(panel.blocks.getChildIds(parent.id)).toEqual([]);
  expect(errors).toEqual([
    expect.objectContaining({ message: expect.stringContaining("cannot be inserted") }),
  ]);
  await panel.editor.destroy();
  await editor.destroy();
});

test("rejects files in a Kanban board but accepts them in a column", async () => {
  const editor = await createTestCoreEditor();
  const panel = createTestReactEditor({
    editor,
    extensions: [kanbanExtension(), fileExtension({ provider })],
  });
  const board = panel.blocks.insertBlock({ type: "kanban" }, { parentId: null });
  const column = panel.blocks.insertBlock({ type: "kanban-column" }, { parentId: board.id });
  const errors: unknown[] = [];
  const ingestion = new FileIngestion({ onError: (error) => errors.push(error) });
  for (const parentId of [board.id, column.id]) {
    ingestion.ingest({
      panel,
      destination: { kind: "block", placement: { kind: "inside", parentId } },
      items: ["file"],
      prepare: async () => ({ kind: "block", type: "file", props: { uri: "test:file" } }),
      staleMessage: "Destination changed",
    });
  }
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(panel.blocks.getChildIds(board.id)).toEqual([column.id]);
  expect(panel.blocks.getChildIds(column.id)).toHaveLength(1);
  expect(errors).toEqual([
    expect.objectContaining({ message: expect.stringContaining("cannot be inserted") }),
  ]);
  await panel.editor.destroy();
  await editor.destroy();
});

test("does not insert a prepared file after its extension is destroyed", async () => {
  const editor = await createTestCoreEditor();
  const panel = createTestReactEditor({ editor, extensions: [fileExtension({ provider })] });
  let finish: ((value: ReturnType<typeof preparedFile>) => void) | undefined;
  // Allow preparation to finish after the ingestion owner has been destroyed.
  const pending = new Promise<ReturnType<typeof preparedFile>>((resolve) => {
    finish = resolve;
  });
  const ingestion = new FileIngestion();
  ingestion.ingest({
    panel,
    destination: { kind: "element", x: 0, y: 0 },
    items: ["file"],
    // Keep this preparation pending until the test destroys its owner.
    prepare: () => pending,
    staleMessage: "Destination changed",
  });
  ingestion.destroy();
  finish!(preparedFile("file"));
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(ingestion.signal.aborted).toBe(true);
  expect(panel.elements.getElements()).toHaveLength(0);
  await panel.editor.destroy();
  await editor.destroy();
});

test("reports a stale destination without overwriting subsequent edits", async () => {
  const editor = await createTestCoreEditor();
  const panel = createTestReactEditor({ editor, extensions: [fileExtension({ provider })] });
  const block = editor.blocks.insertBlock({ type: "paragraph", content: "" });
  let finish: (() => void) | undefined;
  // Hold the original block preparation until its destination becomes stale.
  const pending = new Promise<void>((resolve) => {
    finish = resolve;
  });
  const errors: unknown[] = [];
  const ingestion = new FileIngestion({ onError: (error) => errors.push(error) });
  ingestion.ingest({
    panel,
    destination: { kind: "block", afterId: block.id, replaceId: block.id, content: "" },
    items: ["file"],
    // Finish preparing the original block only after the user has edited its destination.
    prepare: async () => {
      await pending;
      return {
        kind: "block",
        type: "file",
        props: { uri: "test:file", name: "file", mimeType: "text/plain" },
      };
    },
    staleMessage: "Destination changed",
  });
  editor.blocks.updateBlock(block.id, { content: "edited" });
  finish!();
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(errors).toEqual([new Error("Destination changed")]);
  expect(editor.blocks.getBlock(block.id)?.content).toBe("edited");
  await panel.editor.destroy();
  await editor.destroy();
});

test("stores files with document context, validated URI, and bounded progress", async () => {
  const editor = await createTestCoreEditor();
  const panel = createTestReactEditor({ editor });
  // Record provider updates together with the original file identity and completion.
  const progress: Array<[File, number | null]> = [];
  const writes: Array<{
    /** Document identity supplied to the provider. */
    documentId: string;
    /** File name supplied to the provider. */
    name: string;
  }> = [];
  const ingestion = new FileIngestion({
    onUploadProgress: (file, value) => progress.push([file, value]),
  });
  const file = new File(["hello"], "note.txt", { type: "text/plain" });
  const uri = await ingestion.storeFile(
    {
      // Record the provider context and report progress outside both bounds.
      write: async (_file, context) => {
        writes.push(context);
        context.reportProgress?.(-1);
        context.reportProgress?.(0.5);
        context.reportProgress?.(2);
        return "test:note";
      },
      // Reading is unused in this storage-only case.
      read: async () => undefined,
    },
    file,
    {
      panel,
      name: "note.txt",
    },
  );
  expect(uri).toBe("test:note");
  expect(writes).toEqual([
    expect.objectContaining({
      documentId: editor.getDocument().id,
      name: "note.txt",
      mimeType: "text/plain",
    }),
  ]);
  expect(writes[0]).not.toHaveProperty("source");
  expect(writes[0]).not.toHaveProperty("destination");
  expect(writes[0]).not.toHaveProperty("mode");
  expect(progress.map(([, value]) => value)).toEqual([0, 0, 0.5, 1, null]);
  expect(progress.every(([source]) => source === file)).toBe(true);
  await panel.editor.destroy();
  await editor.destroy();
});

test("inserts an inline file at the captured range and moves the caret after it", async () => {
  const editor = await createTestCoreEditor();
  const panel = createTestReactEditor({ editor, extensions: [fileExtension({ provider })] });
  const block = editor.blocks.insertBlock({ type: "paragraph", content: "before after" });
  const ingestion = new FileIngestion();
  ingestion.ingest({
    panel,
    destination: { kind: "inline", blockId: block.id, start: 7, end: 12, content: "before after" },
    items: ["file"],
    // Return inline content for replacement of the captured range.
    prepare: async () => ({ kind: "inline", content: "[file]" }),
    staleMessage: "Destination changed",
  });
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(editor.blocks.getBlock(block.id)?.content).toBe("before [file]");
  expect(panel.selection.get()).toMatchObject({
    type: "selection",
    blocks: [{ id: block.id, start: 13, end: 13 }],
    anchorBlockId: block.id,
    focusBlockId: block.id,
  });
  await panel.editor.destroy();
  await editor.destroy();
});

test("replaces an empty block with the first file and inserts later files in order", async () => {
  const editor = await createTestCoreEditor();
  const panel = createTestReactEditor({ editor, extensions: [fileExtension({ provider })] });
  panel.editor.installDefaultWriting(paragraphBlockFactory);
  const original = editor.blocks.insertBlock({ type: "paragraph", content: "" });
  const ingestion = new FileIngestion();
  ingestion.ingest({
    panel,
    destination: { kind: "block", afterId: original.id, replaceId: original.id, content: "" },
    items: ["first", "second"],
    // Produce a block for each input while retaining its name.
    prepare: async (name) => ({
      kind: "block",
      type: "file",
      props: { uri: `test:${name}`, name, mimeType: "text/plain" },
    }),
    staleMessage: "Destination changed",
  });
  await new Promise((resolve) => setTimeout(resolve, 0));
  const blocks = editor.blocks.getBlocks();
  expect(blocks.map((block) => [block.type, block.props.name])).toEqual([
    ["file", "first"],
    ["file", "second"],
  ]);
  expect(blocks[0]?.id).toBe(original.id);
  await panel.editor.destroy();
  await editor.destroy();
});

test("places canvas files diagonally above existing elements", async () => {
  const editor = await createTestCoreEditor();
  const panel = createTestReactEditor({ editor, extensions: [fileExtension({ provider })] });
  panel.elements.insertElement({
    type: "file",
    frame: { x: 0, y: 0, width: 40, height: 40 },
    zIndex: 7,
    props: { uri: "test:existing", name: "existing", mimeType: "text/plain" },
  });
  const ingestion = new FileIngestion();
  ingestion.ingest({
    panel,
    destination: { kind: "element", x: 100, y: 200 },
    items: ["first", "second"],
    // Prepare canvas files in the order supplied to the batch.
    prepare: async (name) => preparedFile(name),
    staleMessage: "Destination changed",
  });
  await new Promise((resolve) => setTimeout(resolve, 0));
  const elements = panel.elements
    .getElements()
    .filter((element) => element.props.name !== "existing");
  expect(elements.map((element) => [element.frame.x, element.frame.y, element.zIndex])).toEqual([
    [100, 200, 8],
    [124, 224, 9],
  ]);
  await panel.editor.destroy();
  await editor.destroy();
});

test("skips an invalid insertion when no error callback is supplied", async () => {
  const editor = await createTestCoreEditor();
  const panel = createTestReactEditor({ editor, extensions: [fileExtension({ provider })] });
  const ingestion = new FileIngestion();
  ingestion.ingest({
    panel,
    destination: { kind: "element", x: 0, y: 0 },
    items: ["file"],
    // Return the wrong representation without installing an error callback.
    prepare: async () => ({ kind: "inline", content: "file" }),
    staleMessage: "Destination changed",
  });
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(panel.elements.getElements()).toHaveLength(0);
  await panel.editor.destroy();
  await editor.destroy();
});

test("does not start a batch after the owning extension is destroyed", async () => {
  const editor = await createTestCoreEditor();
  const panel = createTestReactEditor({ editor });
  const ingestion = new FileIngestion();
  let prepared = false;
  ingestion.destroy();
  ingestion.ingest({
    panel,
    destination: { kind: "element", x: 0, y: 0 },
    items: ["file"],
    // Record whether a destroyed ingestion instance incorrectly starts preparation.
    prepare: async (name) => {
      prepared = true;
      return preparedFile(name);
    },
    staleMessage: "Destination changed",
  });
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(prepared).toBe(false);
  expect(panel.elements.getElements()).toHaveLength(0);
  await panel.editor.destroy();
  await editor.destroy();
});

test("ends progress independently for concurrent writes with the same filename", async () => {
  const editor = await createTestCoreEditor();
  const panel = createTestReactEditor({ editor });
  const first = new File(["first"], "note.txt");
  const second = new File(["second"], "note.txt");
  const updates: Array<[File, number | null]> = [];
  const ingestion = new FileIngestion({
    onUploadProgress: (file, value) => updates.push([file, value]),
  });
  const failure = new Error("storage unavailable");
  let lateProgress: ((value: number) => void) | undefined;
  try {
    const failed = ingestion.storeFile(
      {
        ...provider,
        write: async (_, context) => {
          lateProgress = context.reportProgress;
          throw failure;
        },
      },
      first,
      { panel, name: first.name },
    );
    const successful = ingestion.storeFile(provider, second, { panel, name: second.name });
    await expect(failed).rejects.toBe(failure);
    await expect(successful).resolves.toBe("test:file");
    lateProgress?.(0.7);
    for (const source of [first, second]) {
      expect(updates.filter(([file]) => file === source).map(([, value]) => value)).toEqual([
        0,
        null,
      ]);
    }
  } finally {
    await panel.editor.destroy();
    await editor.destroy();
  }
});

test("ignores provider progress after destruction", async () => {
  const editor = await createTestCoreEditor();
  const panel = createTestReactEditor({ editor });
  // Record host notifications to detect late progress or duplicate completion after teardown.
  const progress: Array<number | null> = [];
  let reportProgress: ((progress: number) => void) | undefined;
  let finishWrite: ((uri: string) => void) | undefined;
  // Hold the provider write until after the owner has been destroyed.
  const pending = new Promise<string>((resolve) => {
    finishWrite = resolve;
  });
  const ingestion = new FileIngestion({ onUploadProgress: (_file, value) => progress.push(value) });
  try {
    const result = ingestion.storeFile(
      {
        // Capture progress reporting and delay completion until the test releases it.
        write: async (_content, context) => {
          reportProgress = context.reportProgress;
          return pending;
        },
        // Reading is unused in this storage-only case.
        read: async () => undefined,
      },
      new File(["hello"], "note.txt", { type: "text/plain" }),
      {
        panel,
        name: "note.txt",
      },
    );
    expect(reportProgress).toBeDefined();
    ingestion.destroy();
    expect(progress).toEqual([0, null]);
    reportProgress!(0.5);
    finishWrite!("test:file");
    await expect(result).rejects.toBeDefined();
    expect(progress).toEqual([0, null]);
  } finally {
    await panel.editor.destroy();
    await editor.destroy();
  }
});

test("does not report preparation failures after destruction", async () => {
  const editor = await createTestCoreEditor();
  const panel = createTestReactEditor({ editor });
  const errors: unknown[] = [];
  let rejectPreparation: ((reason: Error) => void) | undefined;
  // Reject preparation only after destruction to verify late failures are ignored.
  const pending = new Promise<ReturnType<typeof preparedFile>>((_resolve, reject) => {
    rejectPreparation = reject;
  });
  const ingestion = new FileIngestion({ onError: (error) => errors.push(error) });
  try {
    ingestion.ingest({
      panel,
      destination: { kind: "element", x: 0, y: 0 },
      items: ["file"],
      // Reject this pending preparation after destruction.
      prepare: () => pending,
      staleMessage: "Destination changed",
    });
    ingestion.destroy();
    rejectPreparation!(new Error("cancelled"));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(errors).toEqual([]);
    expect(panel.elements.getElements()).toHaveLength(0);
  } finally {
    await panel.editor.destroy();
    await editor.destroy();
  }
});
