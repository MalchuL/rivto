/** Renders one mounted side note with an editor scoped to its bound document container. */
import { useCallback, useMemo, useSyncExternalStore, type CSSProperties } from "react";
import { useSideNode } from "@chulane/rivto-page";
import {
  editorControlProps,
  PageAddBlockButton,
  SideBlockEditor,
  SideBlockContent,
  useReactPanel,
  Button,
} from "@chulane/rivto-react";
import { Trash2 } from "lucide-react";
import { z } from "zod";

import {
  type SideNoteAppearance,
  sideNoteAppearanceSchema,
  getStoredSideNoteContainer,
} from "../side-note-model";

import { SideNoteSettings } from "./side-note-settings";

/** Document subtree identity associated with one demo note. */
const sideNoteDataSchema = z.object({ rootBlockId: z.string().min(1) });

/** CSS variables consumed by the note container. */
interface SideNoteStyle extends CSSProperties {
  readonly "--side-note-fill": string;
  readonly "--side-note-border": string;
}

/**
 * Resolves a selected theme color without conflating default and transparent.
 *
 * @param value - Persisted palette choice.
 * @param fallback - Theme color used by the default choice.
 * @returns A CSS color or theme variable reference.
 */
function resolveSideNoteColor(value: SideNoteAppearance["fill"], fallback: string): string {
  if (value === "default") {
    return fallback;
  }
  return value === "transparent" ? "transparent" : `var(--rivto-block-${value})`;
}

/**
 * Resolves the current side node into the demo's editable note binding.
 *
 * @param id - Stable ID of the registered note.
 * @returns Container and deletion command, undefined after deletion, or null for malformed data.
 * @throws Outside the matching side node or editor panel.
 */
function useSideNote(id: string): SideNoteViewProps | null | undefined {
  const { node, operations } = useSideNode(id);
  const panel = useReactPanel();
  if (!node) {
    return undefined;
  }
  const parsed = sideNoteDataSchema.safeParse(node.data);
  if (!parsed.success) {
    return null;
  }
  const rootBlockId = parsed.data.rootBlockId;
  /**
   * Removes the note subtree and side record in the outer panel's history batch.
   *
   * The original panel regains focus after deletion. The storage check prevents an
   * obsolete note view from deleting a container that has since moved to the authored page.
   *
   * @returns Deletes the current note, or leaves a stale reference alone.
   * @throws If the document rejects removal of the side node or its container.
   */
  const onDelete = () => {
    if (!getStoredSideNoteContainer(panel.editor.getDocument(), rootBlockId)) {
      return;
    }
    operations.remove();
    panel.getRoot()?.focus({ preventScroll: true });
  };
  return { rootBlockId, onDelete };
}

/**
 * Displays the document-owned children associated with a side note.
 *
 * @param props - Identity supplied by the mounted column.
 * @param props.id - Persisted note association used to subscribe to its current data.
 * @returns A scoped editor and note controls, an alert for invalid data, or null after removal.
 * @throws Outside the matching side node or editor panel.
 */
export function SideNote({ id }: { readonly id: string }) {
  const note = useSideNote(id);
  if (note === undefined) {
    return null;
  }
  if (!note) {
    return <div role="alert">Invalid side note data</div>;
  }
  return <SideNoteView {...note} />;
}

/** Properties for a note bound to its persisted document container. */
type SideNoteViewProps = {
  /** Document-owned root containing the editable blocks. */
  readonly rootBlockId: string;
  /**
   * Removes the document-owned container and its side association.
   *
   * @returns Restores focus to the panel that owned the note.
   */
  readonly onDelete: () => void;
};

/**
 * Displays a side note and its independently persisted appearance.
 *
 * @param props - Container identity and note removal callback.
 * @param props.rootBlockId - Document-owned root containing the note's blocks.
 * @param props.onDelete - Removes the note association and its document container.
 * @returns The styled note and its scoped editing panel, or an alert for an invalid container.
 */
function SideNoteView({ rootBlockId, onDelete }: SideNoteViewProps) {
  const appearance = useSideNoteAppearance(rootBlockId);
  if (!appearance) {
    return <div role="alert">Invalid side note data</div>;
  }
  const style: SideNoteStyle = {
    "--side-note-fill": resolveSideNoteColor(appearance.fill, "var(--rivto-background)"),
    "--side-note-border": resolveSideNoteColor(appearance.borderColor, "var(--rivto-border)"),
  };
  return (
    <SideBlockEditor rootBlockId={rootBlockId}>
      <div
        className="demo-side-note"
        data-side-note
        data-appearance={appearance.appearance}
        data-border-style={appearance.borderStyle}
        data-border-animated={appearance.animated}
        style={style}
      >
        {appearance.appearance === "card" && appearance.borderStyle === "dashed" && (
          <svg className="demo-side-note-border" aria-hidden="true">
            <rect x="1" y="1" width="calc(100% - 2px)" height="calc(100% - 2px)" rx="13" />
          </svg>
        )}
        <SideNoteControls rootBlockId={rootBlockId} appearance={appearance} onDelete={onDelete} />
        <SideBlockContent emptyContent={<SideNoteActions />} />
      </div>
    </SideBlockEditor>
  );
}

/** Toolbar inputs for the note whose container passed the current storage check. */
type SideNoteControlsProps = SideNoteViewProps & { readonly appearance: SideNoteAppearance };

/**
 * Opens settings or deletes the note from its scoped toolbar.
 *
 * @param props - Validated container binding and deletion callback.
 * @param props.rootBlockId - Persisted container edited by the settings popover.
 * @param props.appearance - Current validated settings for that container.
 * @param props.onDelete - Rechecks ownership before removing the note and restoring focus.
 * @returns The settings trigger and deletion button inside the scoped editor.
 */
function SideNoteControls({ rootBlockId, appearance, onDelete }: SideNoteControlsProps) {
  return (
    <div className="demo-side-note-controls">
      <SideNoteSettings rootBlockId={rootBlockId} appearance={appearance} />
      <Button
        {...editorControlProps}
        type="button"
        variant="ghost"
        size="icon-xs"
        aria-label="Delete note"
        title="Delete note"
        onClick={onDelete}
      >
        <Trash2 size={14} aria-hidden="true" />
      </Button>
    </div>
  );
}

/**
 * Subscribes to note appearance through the owning editor rather than the outer page panel.
 *
 * The outer panel intentionally excludes storage blocks. Every snapshot revalidates
 * the storage parent before exposing properties, so moved or replaced references
 * unmount their controls instead of mutating another page subtree.
 *
 * @param rootBlockId - Candidate note container already validated by its renderer.
 * @returns Current validated appearance, or undefined for invalid props or a stale reference.
 * @throws Outside an editor panel.
 */
function useSideNoteAppearance(rootBlockId: string): SideNoteAppearance | undefined {
  const panel = useReactPanel();
  const model = panel.editor.getDocument();
  const subscribe = useCallback(
    (listener: () => void) => {
      const releaseNode = model.blocks.subscribeBlockNode(rootBlockId, listener);
      const releaseStructure = model.blocks.subscribeStructure(listener);
      return () => {
        releaseStructure();
        releaseNode();
      };
    },
    [model, rootBlockId],
  );
  const getSnapshot = useCallback(
    () => getStoredSideNoteContainer(model, rootBlockId),
    [model, rootBlockId],
  );
  const block = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  return useMemo(() => {
    const parsed = sideNoteAppearanceSchema.safeParse(block?.props ?? {});
    return block && parsed.success ? parsed.data : undefined;
  }, [block]);
}

/**
 * Adds a writing block from the side note's empty-state control.
 *
 * The Page surface mounts the control only while this panel has no visible roots.
 *
 * @returns An add control for the current note, or null if its container is unavailable.
 */
function SideNoteActions() {
  const panel = useReactPanel();
  const rootBlockId = panel.rootBlockId;
  /**
   * Checks the persisted container both when rendering and when the add control is activated.
   *
   * @returns Whether this panel still displays a note belonging to demo side storage.
   */
  const canInsert = () =>
    Boolean(rootBlockId && getStoredSideNoteContainer(panel.editor.getDocument(), rootBlockId));
  if (!canInsert()) {
    return null;
  }
  return <PageAddBlockButton dropZone canInsert={canInsert} />;
}
