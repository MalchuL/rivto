/** @jest-environment ./jest-browser-environment.mjs */
import { createTestCoreEditor } from "../../../../test-utils";
import { createLocalHtmlPermissions } from "../permissions";

const jestApi = (import.meta as ImportMeta & { jest: typeof jest }).jest;

test("grants are isolated by document and block and malformed storage denies access", async () => {
  const first = await createTestCoreEditor();
  const second = await createTestCoreEditor();
  const request = { blockId: "same", source: "ok", permission: "editorAccess" } as const;
  const local = createLocalHtmlPermissions(first.getDocument());
  const other = createLocalHtmlPermissions(second.getDocument());
  try {
    first.getDocument().blocks.insertBlock({ id: "same", type: "unsafe-html", content: "ok" });
    local.write(request, true);
    expect(local.read(request)).toBe("block");
    expect(other.read(request)).toBe("denied");
    expect(local.read({ ...request, blockId: "copy" })).toBe("denied");
    expect(local.read({ ...request, source: "changed" })).toBe("denied");
    const key = Object.keys(localStorage).find(
      (entry) => localStorage.getItem(entry) === JSON.stringify("ok"),
    );
    expect(key).toBeDefined();
    localStorage.setItem(key!, '{"version":999}');
    expect(local.read(request)).toBe("denied");
    localStorage.setItem(key!, "bad json");
    expect(local.read(request)).toBe("denied");
  } finally {
    local.dispose();
    other.dispose();
    localStorage.clear();
    await first.destroy();
    await second.destroy();
  }
});

test("removes the storage listener when enumerating saved approvals fails", () => {
  const storage = localStorage;
  const keys = Object.keys;
  const failure = new Error("storage enumeration failed");
  const addListener = jestApi.spyOn(window, "addEventListener");
  const removeListener = jestApi.spyOn(window, "removeEventListener");
  jestApi.spyOn(Object, "keys").mockImplementation((value) => {
    if (value === storage) {
      throw failure;
    }
    return keys(value);
  });
  try {
    expect(() =>
      createLocalHtmlPermissions({
        id: "test-enumeration",
        blocks: { getBlockNode: () => undefined, subscribeBlockNode: () => () => {} },
      }),
    ).toThrow(failure);
    expect(removeListener).toHaveBeenCalledWith("storage", addListener.mock.calls[0][1]);
  } finally {
    jestApi.restoreAllMocks();
  }
});

test("failed restoration releases the storage listener and every previously restored block observer", () => {
  const storageKey = "rivto:html-permissions:v1:test-restore:editorAccess:";
  const addListener = jestApi.spyOn(window, "addEventListener");
  const removeListener = jestApi.spyOn(window, "removeEventListener");
  const releaseFirst = jestApi.fn(() => {
    throw new Error("block observer release failed");
  });
  const releaseSecond = jestApi.fn();
  const restoreFailure = new Error("block observer restoration failed");
  const subscribeBlockNode = jestApi
    .fn()
    .mockReturnValueOnce(releaseFirst)
    .mockReturnValueOnce(releaseSecond)
    .mockImplementationOnce(() => {
      throw restoreFailure;
    });
  for (const id of ["first", "second", "third"]) {
    localStorage.setItem(storageKey + id, JSON.stringify("<p>approved</p>"));
  }
  try {
    expect(() =>
      createLocalHtmlPermissions({
        id: "test-restore",
        blocks: { getBlockNode: () => undefined, subscribeBlockNode },
      }),
    ).toThrow(
      expect.objectContaining({
        errors: [
          restoreFailure,
          expect.objectContaining({ message: "block observer release failed" }),
        ],
      }),
    );
    expect(releaseFirst).toHaveBeenCalledTimes(1);
    expect(releaseSecond).toHaveBeenCalledTimes(1);
    expect(removeListener).toHaveBeenCalledWith("storage", addListener.mock.calls[0][1]);
  } finally {
    jestApi.restoreAllMocks();
    localStorage.clear();
  }
});
