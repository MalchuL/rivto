import type { EditorMode } from "@chulane/rivto";
import { createContext, useCallback, useSyncExternalStore, type ReactNode } from "react";
import { useReactPanel } from "../hooks/editor/use-react-panel";

/** Presentation kind supplied by an explicit surface, never stored on an editor. */
export const SurfaceContext = createContext<EditorMode>("block");

/** Surface kind and existing panel content to compose with registered extensions. */
type SurfaceBoundaryProps = {
  readonly type: EditorMode;
  readonly children: ReactNode;
};

/**
 * Composes shared extensions around one explicitly selected surface.
 *
 * Changes to mounted extension components and to registered surface wrappers
 * are published by their respective managers and update this occurrence.
 *
 * @param props - Immutable surface kind and its rendered children.
 * @param props.type - Surface mode used to select matching wrappers.
 * @param props.children - Existing Page or canvas contents.
 * @returns Surface context, registered wrappers, and local extension UI.
 * @throws If rendered outside a panel.
 */
export function SurfaceBoundary({ type, children }: SurfaceBoundaryProps) {
  const { extensions, surfaces } = useReactPanel().editor;
  const subscribe = useCallback(
    (listener: () => void) => extensions.subscribe(listener),
    [extensions],
  );
  useSyncExternalStore(
    subscribe,
    () => extensions.revision,
    () => extensions.revision,
  );
  useSyncExternalStore(
    (listener) => surfaces.subscribe(listener),
    () => surfaces.revision,
    () => surfaces.revision,
  );
  let content = (
    <>
      {extensions.getComponents("beforeSurface").map((Component, index) => (
        <Component key={`before-${index}`} />
      ))}
      {children}
      {extensions.getComponents("afterSurface").map((Component, index) => (
        <Component key={`after-${index}`} />
      ))}
    </>
  );
  const wrappers = surfaces.getEditorWrappers(type);
  for (let index = wrappers.length - 1; index >= 0; index -= 1) {
    const Wrapper = wrappers[index]!;
    content = <Wrapper>{content}</Wrapper>;
  }
  return <SurfaceContext.Provider value={type}>{content}</SurfaceContext.Provider>;
}
