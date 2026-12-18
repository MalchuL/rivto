const jestApi = (import.meta as ImportMeta & { jest: typeof jest }).jest;
import { createReactEditor } from "../../../editor/react-editor";
import { createTestCoreEditor } from "../../../test-utils";

declare module "../shared-parameters" {
  interface SharedParameters {
    "test.numbers": number;
    "test.labels": string;
  }
}

const labels = "test.labels";
let core: Awaited<ReturnType<typeof createTestCoreEditor>>;
let editor: ReturnType<typeof createReactEditor>;

beforeEach(async () => {
  core = await createTestCoreEditor();
  editor = createReactEditor({ editor: core });
});

afterEach(async () => {
  await editor.destroy();
  await core.destroy();
});

test("reuses readonly snapshots and counts each claim separately", () => {
  const { shared } = editor.extensions;
  const empty = shared.values(labels);
  const listener = jestApi.fn();
  const unrelated = jestApi.fn();
  shared.subscribe(labels, listener);
  shared.subscribe("test.numbers", unrelated);
  expect(shared.values(labels)).toBe(empty);

  const first = shared.contribute(labels, "controls");
  const visible = shared.values(labels);
  expect(visible).toEqual(["controls"]);
  expect(Object.isFrozen(visible)).toBe(true);
  const second = shared.contribute(labels, "controls");
  first();
  first();
  expect(shared.values(labels)).toBe(visible);
  expect(listener).toHaveBeenCalledTimes(1);

  const releaseNumber = shared.contribute("test.numbers", 1);
  expect(shared.values(labels)).toBe(visible);
  expect(listener).toHaveBeenCalledTimes(1);
  expect(unrelated).toHaveBeenCalledTimes(1);

  second();
  expect(shared.values(labels)).toBe(empty);
  expect(listener).toHaveBeenCalledTimes(2);
  expect(unrelated).toHaveBeenCalledTimes(1);
  releaseNumber();
});

test("keeps claims and subscriptions local to each editor, even with a shared core", async () => {
  const other = createReactEditor({ editor: core });
  try {
    const listener = jestApi.fn();
    other.extensions.shared.subscribe(labels, listener);
    editor.extensions.shared.contribute(labels, "controls");
    expect(other.extensions.shared.values(labels)).toEqual([]);
    expect(listener).not.toHaveBeenCalled();
  } finally {
    await other.destroy();
  }
});

test.each(["failed setup", "removal", "shutdown"])(
  "releases setup claims and subscriptions on %s",
  (ending) => {
    const { shared } = editor.extensions;
    const listener = jestApi.fn();
    const setupError = new Error("setup failed");
    const install = () =>
      editor.extensions.install({
        id: "shared-controls",
        setup: () => {
          shared.subscribe(labels, listener);
          shared.contribute(labels, "controls");
          if (ending === "failed setup") {
            throw setupError;
          }
        },
      });
    const retainedClaim = shared.contribute(labels, "controls");
    if (ending === "failed setup") {
      expect(install).toThrow(setupError);
    } else {
      const remove = install();
      if (ending === "removal") {
        remove();
      } else {
        void editor.destroy();
      }
    }

    if (ending !== "shutdown") {
      expect(shared.values(labels)).toEqual(["controls"]);
      retainedClaim();
      shared.contribute(labels, "other-controls")();
    }
    expect(shared.values(labels)).toEqual([]);
    expect(listener).not.toHaveBeenCalled();
  },
);

test("restores the previous snapshot and publishes rollback after a throwing observer", () => {
  const { shared } = editor.extensions;
  shared.contribute(labels, "existing");
  const existing = shared.values(labels);
  const failure = new Error("observer failed");
  const stopThrowing = shared.subscribe(labels, () => {
    if (shared.values(labels).includes("rejected")) {
      throw failure;
    }
  });
  const readSnapshot = jestApi.fn(() => shared.values(labels));
  shared.subscribe(labels, readSnapshot);

  expect(() => shared.contribute(labels, "rejected")).toThrow(failure);
  expect(shared.values(labels)).toBe(existing);
  expect(readSnapshot.mock.results.map(({ value }) => value)).toEqual([
    ["existing", "rejected"],
    existing,
  ]);
  stopThrowing();
  shared.contribute(labels, "rejected")();
  expect(shared.values(labels)).toEqual(existing);
});

test("rolls back only its own claim when an observer makes another contribution", () => {
  const { shared } = editor.extensions;
  const failure = new Error("observer failed");
  let nested: (() => void) | undefined;
  shared.subscribe(labels, () => {
    const snapshot = shared.values(labels);
    if (snapshot.includes("rejected") && !snapshot.includes("nested")) {
      nested = shared.contribute(labels, "nested");
      throw failure;
    }
  });

  expect(() => shared.contribute(labels, "rejected")).toThrow(failure);
  expect(shared.values(labels)).toEqual(["nested"]);
  nested?.();
  expect(shared.values(labels)).toEqual([]);
});

test("reports publication and rollback failures after releasing the claim", () => {
  const { shared } = editor.extensions;
  const publication = new Error("publication failed");
  const rollback = new Error("rollback failed");
  const stop = shared.subscribe(labels, () => {
    throw shared.values(labels).length ? publication : rollback;
  });

  expect(() => shared.contribute(labels, "rejected")).toThrow(
    expect.objectContaining({ errors: [publication, rollback] }),
  );
  expect(shared.values(labels)).toEqual([]);
  stop();
});
