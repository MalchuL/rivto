import type { EditorMode } from "@chulane/rivto";
import { createContext, useCallback, useSyncExternalStore, type ReactNode } from "react";
import { useReactPanel } from "../hooks/editor/use-react-panel";

/** Presentation kind supplied by an explicit surface, never stored on an editor. */
export const SurfaceContext = createContext<EditorMode>("block");

/**
 * Composes shared extensions around one explicitly selected surface.
 *
 * Each mounted occurrence keeps its identity within this panel when neighboring
 * mounts are added or removed.
 *
 * @param props - Immutable surface kind and its rendered children.
 * @param props.type - Surface kind used to select registered editor wrappers.
 * @param props.children - Content displayed between the two extension placements.
 * @returns Surface context, registered wrappers, and local extension UI.
 * @throws If rendered outside a panel context.
 */
export function SurfaceBoundary({
  type,
  children,
}: {
  readonly type: EditorMode;
  readonly children: ReactNode;
}) {
  const panel = useReactPanel();
  const extensions = panel.editor.extensions;
  const subscribe = useCallback(
    (listener: () => void) => extensions.subscribe(listener),
    [extensions],
  );
  useSyncExternalStore(
    subscribe,
    () => extensions.revision,
    () => extensions.revision,
  );
  let content = (
    <>
      {extensions.getMounts("beforeSurface").map(({ id, component: Component }) => (
        <Component key={`${panel.id}-${id}`} />
      ))}
      {children}
      {extensions.getMounts("afterSurface").map(({ id, component: Component }) => (
        <Component key={`${panel.id}-${id}`} />
      ))}
    </>
  );
  const wrappers = panel.editor.surfaces.getEditorWrappers(type);
  for (let index = wrappers.length - 1; index >= 0; index -= 1) {
    const Wrapper = wrappers[index]!;
    content = <Wrapper>{content}</Wrapper>;
  }
  return <SurfaceContext.Provider value={type}>{content}</SurfaceContext.Provider>;
}
