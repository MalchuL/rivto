/** Tests required activation and optional connections through the public runtime. */
import { ReactEditor } from "../../../editor/react-editor";
import { createTestCoreEditor } from "../../../test-utils";
import type { ReactEditorExtension } from "../types";

let core: Awaited<ReturnType<typeof createTestCoreEditor>>;
let runtime: ReactEditor;

beforeEach(async () => {
  core = await createTestCoreEditor();
  runtime = new ReactEditor({ editor: core });
});

afterEach(async () => {
  try {
    runtime.destroy();
  } finally {
    await core.destroy();
  }
});

test("reserves waiting IDs and activates dependencies in order on every provider return", () => {
  const calls: string[] = [];
  const { extensions } = runtime;
  const removeConsumer = extensions.install({
    id: "consumer",
    requires: ["middle", "other"],
    setup: (editor) => {
      expect(editor).toBe(runtime);
      calls.push("start consumer");
      return () => calls.push("stop consumer");
    },
  });
  const middle: ReactEditorExtension = {
    id: "middle",
    requires: ["provider"],
    setup: () => {
      calls.push("start middle");
      return () => calls.push("stop middle");
    },
  };
  extensions.install(middle);
  expect(calls).toEqual([]);
  expect(extensions.getMissingRequirements("consumer")).toEqual(["middle", "other"]);
  expect(() => extensions.install(middle)).toThrow(/already registered/);
  const provider: ReactEditorExtension = {
    id: "provider",
    fields: { name: "value" },
    setup: () => {
      calls.push("start provider");
      return () => calls.push("stop provider");
    },
  };
  extensions.install({ id: "other", setup: () => {} });
  const removeProvider = extensions.install(provider);
  expect(extensions.getExtension("provider")).toBe(provider);
  expect(calls).toEqual(["start provider", "start middle", "start consumer"]);
  removeProvider();
  expect(calls.slice(3)).toEqual(["stop consumer", "stop middle", "stop provider"]);
  expect(extensions.getExtension("middle")).toBeUndefined();
  expect(extensions.getMissingRequirements("consumer")).toEqual(["middle"]);
  const removeNextProvider = extensions.install(provider);
  expect(calls.slice(6)).toEqual(["start provider", "start middle", "start consumer"]);
  removeConsumer();
  removeNextProvider();
  expect(extensions.getMissingRequirements("consumer")).toBeUndefined();
});

test("rejects a late cycle without discarding existing waiting registrations", () => {
  const { extensions } = runtime;
  extensions.install({ id: "first", requires: ["second"], setup: () => {} });
  extensions.install({ id: "second", requires: ["third"], setup: () => {} });
  expect(() => extensions.install({ id: "third", requires: ["first"], setup: () => {} })).toThrow(
    "React extension dependency cycle: third -> first -> second -> third",
  );
  expect(extensions.getMissingRequirements("second")).toEqual(["third"]);
  extensions.install({ id: "third", setup: () => {} });
  expect(extensions.getExtension("first")?.id).toBe("first");
});

test("releases a failed late activation and the triggering installation", () => {
  const calls: string[] = [];
  const { extensions } = runtime;
  const staleDispose = extensions.install({
    id: "waiting",
    requires: ["provider"],
    setup: () => {
      extensions.install({ id: "owned", setup: () => () => calls.push("stop owned") });
      throw new Error("late setup");
    },
  });
  expect(() =>
    extensions.install({ id: "provider", setup: () => () => calls.push("stop provider") }),
  ).toThrow("late setup");
  expect(calls).toEqual(["stop owned", "stop provider"]);
  expect(extensions.getMissingRequirements("waiting")).toBeUndefined();
  expect(extensions.getExtension("provider")).toBeUndefined();
  extensions.install({ id: "waiting", setup: () => {} });
  staleDispose();
  expect(extensions.getExtension("waiting")).toBeDefined();
});

test("rolls back a nested registration waiting on its own parent", () => {
  const { extensions } = runtime;
  expect(() =>
    extensions.install({
      id: "parent",
      setup: () => {
        extensions.install({ id: "child", requires: ["parent"], setup: () => {} });
        expect(extensions.getExtension("child")).toBeUndefined();
        throw new Error("parent setup");
      },
    }),
  ).toThrow("parent setup");
  expect(extensions.getMissingRequirements("child")).toBeUndefined();
});

test("finishes nested setup and cleanup before releasing its stopping owner's resources", () => {
  const calls: string[] = [];
  const { extensions } = runtime;
  const removeParent = extensions.install({
    id: "parent",
    setup: () => {
      extensions.registerCleanup(() => calls.push("release parent"));
      extensions.install({
        id: "child",
        requires: ["provider"],
        setup: () => {
          removeParent();
          expect(calls).toEqual([]);
          calls.push("finish child");
          return () => calls.push("stop child");
        },
      });
      return () => calls.push("stop parent");
    },
  });
  extensions.install({ id: "provider", setup: () => {} });
  expect(calls).toEqual(["finish child", "stop child", "stop parent", "release parent"]);
  expect(extensions.getMissingRequirements("child")).toBeUndefined();
});

test("holds an ancestor's resources while an optional callback in its descendant is running", () => {
  const calls: string[] = [];
  const { extensions } = runtime;
  const removeParent = extensions.install({
    id: "parent",
    setup: () => {
      extensions.registerCleanup(() => calls.push("release parent"));
      extensions.install({
        id: "child",
        setup: () => {
          extensions.withExtension("provider", () => {
            removeParent();
            expect(calls).toEqual([]);
            calls.push("finish connection");
            return () => calls.push("disconnect");
          });
        },
      });
      return () => calls.push("stop parent");
    },
  });
  extensions.install({ id: "provider", setup: () => {} });
  expect(calls).toEqual(["finish connection", "disconnect", "stop parent", "release parent"]);
  expect(extensions.getMissingRequirements("child")).toBeUndefined();
});

test("captures optional connections per provider and disconnects before endpoint cleanup", () => {
  const calls: string[] = [];
  const { extensions } = runtime;
  const consumer = {
    id: "consumer",
    setup: () => {
      extensions.withExtension("provider", (provider) => {
        calls.push(`connect ${provider.id}`);
        extensions.install({
          id: "connected",
          setup: () => () => calls.push("stop connected"),
        });
        return () => calls.push("disconnect");
      });
      return () => calls.push("stop consumer");
    },
  };
  const provider = { id: "provider", setup: () => () => calls.push("stop provider") };
  const removeConsumer = extensions.install(consumer);
  const removeProvider = extensions.install(provider);
  removeProvider();
  const removeNextProvider = extensions.install(provider);
  removeConsumer();
  removeNextProvider();
  expect(calls).toEqual([
    "connect provider",
    "disconnect",
    "stop connected",
    "stop provider",
    "connect provider",
    "disconnect",
    "stop connected",
    "stop consumer",
    "stop provider",
  ]);
});

test("finishes a cancelled setup before disposing the provider that setup was using", () => {
  const calls: string[] = [];
  const { extensions } = runtime;
  const removeProvider = extensions.install({
    id: "provider",
    setup: () => () => calls.push("stop provider"),
  });
  extensions.install({
    id: "consumer",
    requires: ["provider"],
    setup: () => {
      removeProvider();
      expect(extensions.getExtension("provider")).toBeUndefined();
      extensions.registerCleanup(() => calls.push("release consumer"));
      return () => calls.push("stop consumer");
    },
  });
  expect(calls).toEqual(["stop consumer", "release consumer", "stop provider"]);
  expect(extensions.getMissingRequirements("consumer")).toEqual(["provider"]);
});

test.each(["provider", ["   "], [1], null, Array(1)])(
  "rejects malformed requirements without reserving the extension ID: %p",
  (requires) => {
    const { extensions } = runtime;
    expect(() =>
      // @ts-expect-error Exercise installation from untyped JavaScript.
      extensions.install({ id: "invalid", requires, setup: () => {} }),
    ).toThrow(/array of nonempty extension IDs/);
    expect(extensions.getMissingRequirements("invalid")).toBeUndefined();
    expect(() => extensions.install({ id: "invalid", setup: () => {} })).not.toThrow();
  },
);

test("reconnects to a replacement installed while retiring a provider", () => {
  const calls: string[] = [];
  const { extensions } = runtime;
  let occupied = false;
  const removeFirst = extensions.install({
    id: "provider",
    fields: "first",
    setup: () => {
      occupied = true;
      extensions.registerCleanup(() => {
        occupied = false;
      });
      return () => {
        expect(extensions.getExtension("provider")).toBeUndefined();
        extensions.install({
          id: "provider",
          fields: "second",
          setup: () => {
            expect(occupied).toBe(false);
            return () => calls.push("stop second");
          },
        });
        calls.push("stop first");
      };
    },
  });
  const dispose = extensions.withExtension("provider", ({ fields }) => {
    calls.push(`connect ${fields}`);
    if (fields === "first") {
      removeFirst();
    }
    extensions.registerCleanup(() => calls.push(`release ${fields}`));
    return () => {
      expect(occupied).toBe(fields === "first");
      calls.push(`disconnect ${fields}`);
    };
  });
  dispose();
  expect(calls).toEqual([
    "connect first",
    "disconnect first",
    "release first",
    "stop first",
    "connect second",
    "disconnect second",
    "release second",
  ]);
  runtime.destroy();
  expect(calls.at(-1)).toBe("stop second");
});

test("cancels a replacement owned by the connection that is already stopping", () => {
  const { extensions } = runtime;
  const remove = extensions.install({ id: "provider", setup: () => {} });
  let replacementActivated = false;
  extensions.withExtension("provider", () => {
    remove();
    extensions.install({
      id: "provider",
      setup: () => {
        replacementActivated = true;
      },
    });
    expect(extensions.getExtension("provider")).toBeUndefined();
  });
  expect(replacementActivated).toBe(false);
  expect(extensions.getMissingRequirements("provider")).toBeUndefined();
});

test("reconciles a replacement queued during rollback before propagating the setup failure", () => {
  const { extensions } = runtime;
  const replacement = { id: "provider", setup: () => {} };
  const removeOld = extensions.install({
    id: "provider",
    setup: () => () => {
      extensions.install(replacement);
    },
  });
  const failure = new Error("consumer setup failed");
  expect(() =>
    extensions.install({
      id: "consumer",
      requires: ["provider"],
      setup: () => {
        removeOld();
        throw failure;
      },
    }),
  ).toThrow(failure);
  expect(extensions.getMissingRequirements("consumer")).toBeUndefined();
  expect(extensions.getExtension("provider")).toBe(replacement);
});

test("reports connection failure through the outer provider installation", () => {
  const { extensions } = runtime;
  const calls: string[] = [];
  const failure = new Error("connection failed");
  extensions.withExtension("first", () => {
    throw failure;
  });
  extensions.install({ id: "first", requires: ["provider"], setup: () => {} });
  extensions.install({
    id: "second",
    requires: ["provider"],
    setup: () => {
      try {
        extensions.install({
          id: "nested",
          setup: () => {
            calls.push("start nested");
            return () => calls.push("stop nested");
          },
        });
        expect(extensions.getExtension("nested")).toBeDefined();
      } catch {
        calls.push("nested install threw");
      }
    },
  });
  expect(() => extensions.install({ id: "provider", setup: () => {} })).toThrow(failure);
  expect(calls).toEqual(["start nested", "stop nested"]);
  expect(extensions.getExtension("provider")).toBeUndefined();
  expect(extensions.getMissingRequirements("first")).toEqual(["provider"]);
  expect(extensions.getMissingRequirements("second")).toEqual(["provider"]);
  expect(extensions.getMissingRequirements("nested")).toBeUndefined();
});

test("rolls back a throwing late optional connection and retries it on provider return", () => {
  const calls: string[] = [];
  const { extensions } = runtime;
  const removeConsumer = extensions.install({
    id: "consumer",
    setup: () => {
      extensions.withExtension("provider", ({ fields }) => {
        extensions.registerCleanup(() => calls.push(`release ${fields}`));
        if (fields === "invalid") {
          throw new Error("connection failed");
        }
        calls.push(`connected ${fields}`);
      });
    },
  });
  expect(() =>
    extensions.install({
      id: "provider",
      fields: "invalid",
      setup: () => () => calls.push("stop invalid"),
    }),
  ).toThrow("connection failed");
  expect(extensions.getExtension("provider")).toBeUndefined();
  expect(extensions.getExtension("consumer")).toBeDefined();
  extensions.install({ id: "provider", fields: "valid", setup: () => {} });
  removeConsumer();
  expect(calls).toEqual(["release invalid", "stop invalid", "connected valid", "release valid"]);
});

test("cleans up an optional scope on owner suspension and reconnects only once on reactivation", () => {
  const calls: string[] = [];
  const { extensions } = runtime;
  extensions.install({ id: "optional", setup: () => {} });
  const installHard = () => extensions.install({ id: "required", setup: () => {} });
  const removeHard = installHard();
  extensions.install({
    id: "consumer",
    requires: ["required"],
    setup: () => {
      extensions.withExtension("optional", () => {
        calls.push("connect");
        return () => calls.push("disconnect");
      });
      return () => calls.push("stop consumer");
    },
  });
  removeHard();
  const removeNextHard = installHard();
  removeNextHard();
  expect(calls).toEqual([
    "connect",
    "disconnect",
    "stop consumer",
    "connect",
    "disconnect",
    "stop consumer",
  ]);
});

test("tears down a diamond of requirements once, even when sibling callbacks throw", () => {
  const calls: string[] = [];
  const { extensions } = runtime;
  const failures = [new Error("right cleanup"), new Error("left cleanup")];
  const removeProvider = extensions.install({
    id: "provider",
    setup: () => () => calls.push("stop provider"),
  });
  for (const [id, failure] of [
    ["left", failures[1]],
    ["right", failures[0]],
  ] as const) {
    extensions.install({
      id,
      requires: ["provider"],
      setup: () => () => {
        calls.push(`stop ${id}`);
        throw failure;
      },
    });
  }
  extensions.install({
    id: "diamond",
    requires: ["left", "right"],
    setup: () => () => calls.push("stop diamond"),
  });
  expect(removeProvider).toThrow(expect.objectContaining({ errors: failures }));
  expect(calls).toEqual(["stop diamond", "stop right", "stop left", "stop provider"]);
  expect(removeProvider).not.toThrow();
  expect(extensions.getMissingRequirements("diamond")).toEqual(["left", "right"]);
});

test("preserves nested and independent cleanup order at editor shutdown", () => {
  const calls: string[] = [];
  const { extensions } = runtime;
  extensions.install({ id: "first", setup: () => () => calls.push("first") });
  extensions.install({
    id: "waiting",
    requires: ["never-installed"],
    setup: () => {
      throw new Error("waiting extension activated during shutdown");
    },
  });
  extensions.install({
    id: "parent",
    setup: () => {
      extensions.registerCleanup(() => calls.push("before child"));
      extensions.install({ id: "child", setup: () => () => calls.push("child") });
      extensions.registerCleanup(() => calls.push("after child"));
      return () => calls.push("parent");
    },
  });
  extensions.install({
    id: "last",
    requires: ["first"],
    setup: () => () => calls.push("last"),
  });
  runtime.destroy();
  expect(calls).toEqual(["last", "parent", "after child", "child", "before child", "first"]);
  expect(extensions.getExtension("first")).toBeUndefined();
  expect(extensions.getMissingRequirements("waiting")).toBeUndefined();
});

test("rolls back a mounted component when a revision listener fails during setup", () => {
  const { extensions } = runtime;
  const Mounted = () => null;
  const failure = new Error("observer failed");
  const stop = extensions.subscribe(() => {
    if (extensions.getComponents().length) {
      throw failure;
    }
  });
  expect(() =>
    extensions.install({
      id: "mount",
      setup: () => extensions.mount(Mounted),
    }),
  ).toThrow(failure);
  stop();
  expect(extensions.getComponents()).toEqual([]);
  expect(extensions.getMissingRequirements("mount")).toBeUndefined();
});
