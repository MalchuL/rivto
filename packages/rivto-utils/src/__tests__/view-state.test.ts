import { ViewStateStore, type ViewState } from "../view-state";

it.each([1, 1000])(
  "replaces snapshots and notifies only the addressed ID among %i other IDs",
  (count) => {
    const store = new ViewStateStore(() => true);
    const notifyOther = jest.fn();
    for (let index = 0; index < count; index++) {
      store.subscribe(String(index), notifyOther);
      store.set(String(index), { index });
    }
    notifyOther.mockClear();
    const empty = store.get("item");
    const seen: ViewState[] = [];
    const dispose = store.subscribe("item", () => seen.push(store.get("item")));
    const first = { size: 10, label: "small" };
    const second = { size: 10 };

    expect(empty).toEqual({});
    expect(store.get("missing")).toBe(empty);
    store.set("item", first);
    store.set("item", first);
    store.set("item", (previous) => previous);
    store.set("item", (previous) => {
      expect(previous).toBe(first);
      return second;
    });
    expect(store.get("item")).toBe(second);
    store.set("item", {});
    store.set("item", {});
    expect(store.get("item")).toBe(empty);

    expect(seen).toEqual([first, second, empty]);
    expect(seen[0]).toBe(first);
    expect(seen[1]).toBe(second);
    expect(seen[2]).toBe(empty);
    expect(notifyOther).not.toHaveBeenCalled();
    dispose();
    dispose();
    store.set("item", first);
    expect(seen).toHaveLength(3);
  },
);

it("starts an owner removal observer only for populated state and releases it even with listeners", () => {
  const release = jest.fn();
  const subscribeRemoval = jest.fn((_id: string, _remove: () => void) => release);
  const store = new ViewStateStore(() => true, subscribeRemoval);
  const notify = jest.fn();
  const dispose = store.subscribe("item", notify);
  const empty = store.get("item");

  store.remove("item");
  store.set("item", {});
  expect(subscribeRemoval).not.toHaveBeenCalled();
  expect(notify).not.toHaveBeenCalled();
  store.set("item", { size: 10, label: "small" });
  store.set("item", { size: 10 });
  expect(subscribeRemoval).toHaveBeenCalledTimes(1);
  expect(release).not.toHaveBeenCalled();
  store.set("item", {});
  expect(release).toHaveBeenCalledTimes(1);
  expect(store.get("item")).toBe(empty);
  store.set("item", { size: 20 });
  subscribeRemoval.mock.calls[1][1]();
  expect(release).toHaveBeenCalledTimes(2);
  expect(store.get("item")).toBe(empty);
  expect(notify).toHaveBeenCalledTimes(5);
  dispose();
  expect(store).toHaveProperty("listeners.size", 0);
});

it("ignores missing writes while an idle observer can observe a later live write", () => {
  const has = jest.fn(() => false);
  const subscribeRemoval = jest.fn(() => jest.fn());
  const store = new ViewStateStore(has, subscribeRemoval);
  const notify = jest.fn();
  store.subscribe("item", notify);
  store.remove("item");
  expect(has).not.toHaveBeenCalled();

  const update = jest.fn(() => ({ size: 10 }));
  store.set("item", update);
  expect(update).not.toHaveBeenCalled();
  expect(notify).not.toHaveBeenCalled();
  expect(subscribeRemoval).not.toHaveBeenCalled();
  has.mockReturnValue(true);
  store.set("item", update);
  expect(update).toHaveBeenCalledWith(store.get("missing"));
  expect(notify).toHaveBeenCalledTimes(1);
});

it("ignores a write if the owner destroys the store during its membership check", () => {
  const subscribeRemoval = jest.fn(() => jest.fn());
  const store = new ViewStateStore(() => {
    store.destroy();
    return true;
  }, subscribeRemoval);

  store.set("item", { size: 10 });

  expect(store.get("item")).toBe(store.get("missing"));
  expect(subscribeRemoval).not.toHaveBeenCalled();
});

it("reuses an entry created during the first membership check for an ID", () => {
  const release = jest.fn();
  const subscribeRemoval = jest.fn(() => release);
  const has = jest
    .fn(() => true)
    .mockImplementationOnce(() => {
      store.set("item", { label: "large" });
      return true;
    });
  const store = new ViewStateStore(has, subscribeRemoval);

  store.set("item", (previous) => ({ ...previous, size: 10 }));

  expect(store.get("item")).toEqual({ size: 10, label: "large" });
  expect(subscribeRemoval).toHaveBeenCalledTimes(1);
  store.destroy();
  expect(release).toHaveBeenCalledTimes(1);
});

it("keeps the new entry if a reentrant updater replaces the addressed state", () => {
  const store = new ViewStateStore(() => true);
  store.set("item", { size: 10 });
  const replacement = { size: 20 };
  store.set("item", (previous) => {
    store.remove("item");
    store.set("item", replacement);
    return { ...previous, size: 30 };
  });
  expect(store.get("item")).toBe(replacement);
});

it("keeps a newer snapshot written to the current entry by a reentrant updater", () => {
  const store = new ViewStateStore(() => true);
  store.set("item", { size: 10 });
  const replacement = { size: 20 };
  store.set("item", () => {
    store.set("item", replacement);
    return { size: 30 };
  });
  expect(store.get("item")).toBe(replacement);
});

it("releases a removal observer that reports removal during setup without publishing state", () => {
  const release = jest.fn();
  const store = new ViewStateStore(
    () => true,
    (_id, remove) => {
      remove();
      return release;
    },
  );
  const notify = jest.fn();
  store.subscribe("item", notify);

  store.set("item", { size: 10 });

  expect(store.get("item")).toBe(store.get("missing"));
  expect(notify).not.toHaveBeenCalled();
  expect(release).toHaveBeenCalledTimes(1);
});

it("rolls back a failed subscription and ignores its stale removal callback", () => {
  const error = new Error("subscription failed");
  const release = jest.fn();
  let failedRemoval: (() => void) | undefined;
  const store = new ViewStateStore(
    () => true,
    jest
      .fn((_id: string, _remove: () => void) => release)
      .mockImplementationOnce((_id, remove) => {
        failedRemoval = remove;
        throw error;
      }),
  );

  expect(() => store.set("item", { size: 10 })).toThrow(error);
  expect(store.get("item")).toBe(store.get("missing"));
  store.set("item", { size: 20 });
  failedRemoval?.();

  expect(store.get("item")).toEqual({ size: 20 });
  expect(release).not.toHaveBeenCalled();
  store.set("item", {});
  expect(release).toHaveBeenCalledTimes(1);
});

it("attempts all addressed listeners and preserves a concurrent cleanup error", () => {
  const cleanupError = new Error("cleanup failed");
  const listenerError = new Error("listener failed");
  const store = new ViewStateStore(
    () => true,
    () => () => {
      throw cleanupError;
    },
  );
  const notify = jest.fn();
  store.subscribe("item", () => {
    throw listenerError;
  });
  store.subscribe("item", notify);

  expect(() => store.set("item", { size: 10 })).toThrow(
    expect.objectContaining({ errors: [listenerError] }),
  );
  expect(notify).toHaveBeenCalledTimes(1);

  expect(() => store.remove("item")).toThrow(
    expect.objectContaining({
      errors: [cleanupError, expect.objectContaining({ errors: [listenerError] })],
    }),
  );
  expect(notify).toHaveBeenCalledTimes(2);
  expect(store.get("item")).toBe(store.get("missing"));
});

it("preserves the setup error when rollback of a reentrant write also fails to notify", () => {
  const setupError = new Error("setup failed");
  const listenerError = new Error("listener failed after rollback");
  const store = new ViewStateStore(
    () => true,
    () => {
      store.set("item", { size: 20 });
      throw setupError;
    },
  );
  store.subscribe("item", () => {
    if (store.get("item") === store.get("missing")) {
      throw listenerError;
    }
  });
  const notify = jest.fn();
  store.subscribe("item", notify);

  expect(() => store.set("item", { size: 10 })).toThrow(
    expect.objectContaining({
      errors: [setupError, expect.objectContaining({ errors: [listenerError] })],
    }),
  );
  expect(notify).toHaveBeenCalledTimes(2);
  expect(store.get("item")).toBe(store.get("missing"));
});

it("keeps a replacement written from a removal disposer without notifying for obsolete state", () => {
  const replacement = { size: 20 };
  const store = new ViewStateStore(
    () => true,
    jest
      .fn(() => () => {})
      .mockImplementationOnce(() => () => {
        store.set("item", replacement);
      }),
  );
  const seen: ViewState[] = [];
  store.subscribe("item", () => seen.push(store.get("item")));
  const first = { size: 10 };

  store.set("item", first);
  store.remove("item");

  expect(store.get("item")).toBe(replacement);
  expect(seen).toEqual([first, replacement]);
});

it("drops owner callbacks and attempts every release even if cleanup fails", () => {
  const error = new Error("cleanup failed");
  const release = jest.fn();
  const notify = jest.fn();
  const has = jest.fn(() => true);
  const store = new ViewStateStore(has, (id) => () => {
    store.set("during-cleanup", { size: 30 });
    store.subscribe("during-cleanup", notify)();
    release(id);
    if (id === "first") {
      throw error;
    }
  });
  store.set("first", { size: 10 });
  store.set("second", { size: 20 });
  const dispose = store.subscribe("first", notify);

  expect(() => store.destroy()).toThrow(expect.objectContaining({ errors: [error] }));
  expect(release.mock.calls).toEqual([["first"], ["second"]]);
  // A retained subscriber can still reach the store, so inspect its owner references directly.
  expect(store).toHaveProperty("has", undefined);
  expect(store).toHaveProperty("subscribeRemoval", undefined);
  expect(store).toHaveProperty("listeners.size", 0);
  expect(store.get("first")).toBe(store.get("missing"));
  expect(store.get("second")).toBe(store.get("missing"));
  expect(store.get("during-cleanup")).toBe(store.get("missing"));
  expect(has).toHaveBeenCalledTimes(2);
  expect(notify).not.toHaveBeenCalled();
  dispose();
  store.destroy();
  expect(release).toHaveBeenCalledTimes(2);
});
