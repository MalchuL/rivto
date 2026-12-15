/** Binds a React snapshot and history edits to a single collaborative plugin path. */
import { useMemo, useSyncExternalStore } from "react";
import { usePanel } from "../editor/use-panel";

/** A detached plugin value and field edits bound to the same document path. */
export type UsePluginDataResult<Data> = {
  /** Undefined for a missing namespace or field. Treat snapshots as read-only. */
  readonly data: Data | undefined;
  /** Commands retain the document and path that supplied this snapshot. */
  readonly operations: {
    /**
     * Writes one child field in a history batch, preserving sibling fields.
     *
     * @param key - Direct child name relative to the selected record.
     * @param value - Portable value to store for this field.
     * @returns Commits the field to the original panel's document.
     * @throws For invalid keys, unsupported values or missing nested parent maps.
     */
    setField<Key extends keyof Data & string>(key: Key, value: Data[Key]): void;
  };
};

/**
 * Observes a plugin namespace or one nested field in the nearest panel's document.
 *
 * Inline path arrays are compared by their keys without serializing any document data.
 * React checks the snapshot again after subscribing, including writes between render and mount.
 * Only changes to the selected path, its ancestors or its descendants invalidate
 * the snapshot. Reading an absent value never initializes storage. A field write
 * at the namespace root can create that namespace. Owners must explicitly create
 * nested records before editing them so stale callbacks cannot revive deletions.
 *
 * @param pluginId - Document plugin namespace.
 * @param path - Map key or sequence of keys, relative to the namespace. Omit for the entire value.
 * @returns Stable data until invalidated and operations bound to this path. The
 * generic describes the expected shape without validating stored values.
 * @throws Outside a panel or for an invalid namespace or field path.
 */
export function usePluginData<Data = Record<string, unknown>>(
  pluginId: string,
  path?: string | readonly string[],
): UsePluginDataResult<Data> {
  const { pluginData, history } = usePanel().getDocument();
  const pathKey = JSON.stringify(typeof path === "string" ? [path] : path);
  const source = useMemo(() => {
    const keys: string[] | undefined = pathKey === undefined ? undefined : JSON.parse(pathKey);
    let cached: { value: Data | undefined } | undefined;
    /**
     * Caches the detached manager read for React's repeated snapshot checks.
     *
     * @returns The selected value, including a cached absence until invalidation.
     */
    const getSnapshot = () => {
      cached ??= {
        value: keys ? pluginData.getField<Data>(pluginId, keys) : pluginData.get<Data>(pluginId),
      };
      return cached.value;
    };
    /**
     * Invalidates the snapshot when either path is a prefix of the other.
     *
     * @param notify - React listener for the selected path.
     * @returns Disposer for this hook's namespace subscription.
     */
    const subscribe = (notify: () => void) => {
      cached = undefined;
      return pluginData.subscribe(pluginId, ({ paths }) => {
        if (!keys || paths.some((changed) => pathsOverlap(keys, changed))) {
          cached = undefined;
          notify();
        }
      });
    };
    /**
     * Extends the captured path with one child key for a history-tracked edit.
     *
     * @param key - Direct child name under the selected record.
     * @param value - Portable replacement for this field alone.
     * @returns Commits the edit through the original document's history manager.
     * @throws If the path or value is invalid or a nested parent no longer exists.
     */
    const setField = (key: string, value: unknown) =>
      history.batchUpdates(() => pluginData.setField(pluginId, keys ? [...keys, key] : key, value));
    return { getSnapshot, subscribe, operations: { setField } };
  }, [pluginData, history, pluginId, pathKey]);
  const data = useSyncExternalStore(source.subscribe, source.getSnapshot, source.getSnapshot);
  return { data, operations: source.operations };
}

/**
 * Checks whether a plugin change replaces, contains or falls under the selected field.
 *
 * @param selected - Map keys captured by the hook.
 * @param changed - Relative plugin path, empty for an entire namespace replacement.
 * @returns Whether the two paths agree up to the end of the shorter path.
 */
function pathsOverlap(selected: readonly string[], changed: readonly (string | number)[]): boolean {
  const length = Math.min(selected.length, changed.length);
  for (let index = 0; index < length; index++) {
    if (selected[index] !== changed[index]) {
      return false;
    }
  }
  return true;
}
