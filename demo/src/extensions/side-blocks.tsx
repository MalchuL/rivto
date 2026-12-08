import {
  COMMENT_SIDE_BLOCK_TYPE,
  commentsExtension,
  createCommentSideBlockRenderer,
  createCommentThread,
  createEditableSideBlock,
  getSideBlockPage,
  ContainerBlockBehavior,
  editorControlProps,
  PageAddBlockButton,
  SideBlockEditor,
  SideBlockContent,
  SideLayoutConnectorModeContext,
  SideLayoutRegistry,
  sideLayoutExtension,
  useReactPanel,
  useBlockSelectionAnchor,
  type ReactEditorExtension,
  type ReactEditorApi,
  type SideBlockRendererProps,
  type SideBlockPage,
  type SideLayoutConnectorMode,
} from "@chulane/rivto-react";
import { BlockColorPalette, BLOCK_BACKGROUND_COLORS } from "./block-color-palette";
import type { BlockInput, BlockNode, DocumentModel } from "@chulane/document-model";
import { Trash2, Settings2 } from "lucide-react";
import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type ReactNode,
} from "react";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "../../../packages/react-rivto-editor/src/components/ui/popover";
import { Button } from "../../../packages/react-rivto-editor/src/components/ui/button";
import { z } from "zod";

/** Document subtree identity associated with one demo note. */
const sideNoteDataSchema = z.object({ rootBlockId: z.string().min(1) });
const SIDE_NOTE_CONTAINER_TYPE = "demo.side-note-container";
/** Theme palette shared by the note's fill and border selectors. */
const COLORS = ["default", "transparent", ...BLOCK_BACKGROUND_COLORS.slice(1)] as const;
const appearanceSchema = z.object({
  fill: z.enum(COLORS).default("default"),
  borderColor: z.enum(COLORS).default("default"),
  borderStyle: z.enum(["solid", "dashed"]).default("solid"),
  animated: z.boolean().default(false),
  appearance: z.enum(["card", "editor"]).default("card"),
});
type SideNoteAppearance = z.infer<typeof appearanceSchema>;
const sideBlockConnectorModeSchema = z.enum(["all", "none", "first", "center"]);
const DEFAULT_DEMO_SIDE_BLOCK_CONNECTOR_MODE: SideLayoutConnectorMode = "first";

/** Shares the host setter with the demo's toolbar occurrences. */
const DemoSideLayoutConnectorModeSetterContext = createContext<
  ((mode: SideLayoutConnectorMode) => void) | null
>(null);

/**
 * Owns the demo's session-only side-block connector override.
 *
 * The extension configuration remains effective until the user selects a mode.
 * Updates flow through the public presentation provider without replacing editors.
 *
 * @param props - Existing demo application content.
 * @param props.children - Demo routes and editor panels rendered unchanged.
 * @returns The demo subtree with host state available to controls and side layouts.
 */
export function DemoSideLayoutConnectorModeProvider({
  children,
}: {
  readonly children: ReactNode;
}) {
  const [override, setOverride] = useState<SideLayoutConnectorMode>();
  return (
    <DemoSideLayoutConnectorModeSetterContext.Provider value={setOverride}>
      <SideLayoutConnectorModeContext.Provider value={override}>
        {children}
      </SideLayoutConnectorModeContext.Provider>
    </DemoSideLayoutConnectorModeSetterContext.Provider>
  );
}

/**
 * Displays the demo's compact native connector-mode setting.
 *
 * @returns A labeled select bound to the host override, or null outside its provider.
 */
export function DemoSideLayoutConnectorModeControl() {
  const mode = useContext(SideLayoutConnectorModeContext);
  const setMode = useContext(DemoSideLayoutConnectorModeSetterContext);
  if (!setMode) {
    return null;
  }
  return (
    <label className="demo-block-id-toggle">
      Side block wires
      <select
        value={mode ?? DEFAULT_DEMO_SIDE_BLOCK_CONNECTOR_MODE}
        onChange={(event) => setMode(sideBlockConnectorModeSchema.parse(event.target.value))}
      >
        <option value="first">First block</option>
        <option value="all">All blocks</option>
        <option value="center">Center of blocks</option>
        <option value="none">None</option>
      </select>
    </label>
  );
}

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

/** Applies shared container behavior to the document root of a side note. */
class SideNoteContainerBehavior extends ContainerBlockBehavior {
  /**
   * Selects the registered side-note container for shared container behavior.
   *
   * @param context - Block being evaluated by the behavior registry.
   * @returns Whether this block is a side-note container.
   */
  isAvailable(context: BlockInput): boolean {
    return context.type === SIDE_NOTE_CONTAINER_TYPE;
  }
}

/**
 * Provides selectable content when a side-note container is displayed directly.
 *
 * Normal side-note panels display the container's children instead of the root.
 *
 * @param props - Identity of the container being rendered.
 * @param props.blockId - Persisted container block ID.
 * @returns A selection anchor for the container's content region.
 */
function SideNoteContainer({ blockId }: { readonly blockId: string }) {
  const anchor = useBlockSelectionAnchor(blockId);
  return <div {...anchor}>Side note</div>;
}

/**
 * Displays the document-owned children associated with a side note.
 *
 * @param props - Side record and its removal callback.
 * @param props.block - Persisted note association.
 * @param props.remove - Removes the note association.
 * @returns A scoped editor and note controls, or an error for invalid data.
 */
function SideNote({ block, remove }: SideBlockRendererProps) {
  const parsed = sideNoteDataSchema.safeParse(block.data);
  if (!parsed.success) {
    return <div role="alert">Invalid side note data</div>;
  }
  return <SideNoteView rootBlockId={parsed.data.rootBlockId} remove={remove} />;
}

/**
 * Resolves a renderer reference only while side storage still owns its note.
 *
 * @param document - Document containing topology and the referenced block.
 * @param rootBlockId - Candidate note-container identity from side-block data.
 * @returns The stable note node, or undefined outside the demo side storage.
 */
function getStoredSideNoteContainer(
  document: Parameters<typeof getSideBlockPage>[0],
  rootBlockId: string,
): BlockNode | undefined {
  const topology = getSideBlockPage(document);
  const block = document.blocks.getBlockNode(rootBlockId);
  return topology &&
    document.blocks.getParentId(rootBlockId) === topology.storageRootId &&
    block?.type === SIDE_NOTE_CONTAINER_TYPE
    ? block
    : undefined;
}

/** Properties for a note bound to its persisted document container. */
interface SideNoteViewProps {
  /** Document-owned root containing the editable blocks. */
  readonly rootBlockId: string;
  /** Removes the containing note. */
  readonly remove: SideBlockRendererProps["remove"];
}

/**
 * Displays a side note and its independently persisted appearance.
 *
 * @param props - Container identity and note removal callback.
 * @param props.rootBlockId - Document-owned root containing the note's blocks.
 * @param props.remove - Removes the note association.
 * @returns The styled note and its scoped editing panel.
 */
function SideNoteView({ rootBlockId, remove }: SideNoteViewProps) {
  const panel = useReactPanel();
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
        <div className="demo-side-note-controls">
          <Popover>
            <PopoverTrigger asChild>
              <Button
                {...editorControlProps}
                type="button"
                variant="ghost"
                size="icon-xs"
                aria-label="Side note settings"
                title="Side note settings"
              >
                <Settings2 size={14} aria-hidden="true" />
              </Button>
            </PopoverTrigger>
            <PopoverContent align="end" role="dialog" aria-label="Side note settings">
              <SideNoteSettings rootBlockId={rootBlockId} appearance={appearance} />
            </PopoverContent>
          </Popover>
          <Button
            {...editorControlProps}
            type="button"
            variant="ghost"
            size="icon-xs"
            aria-label="Delete note"
            title="Delete note"
            onClick={() => {
              if (!getStoredSideNoteContainer(panel.editor.getDocument(), rootBlockId)) {
                return;
              }
              panel.batchUpdates(() => {
                panel.editor.blocks.removeBlock(rootBlockId);
                return remove();
              });
              panel.getRoot()?.focus({ preventScroll: true });
            }}
          >
            <Trash2 size={14} aria-hidden="true" />
          </Button>
        </div>
        <SideBlockContent emptyContent={<SideNoteActions />} />
      </div>
    </SideBlockEditor>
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
 * @returns Current validated appearance, or undefined when the reference becomes stale.
 */
function useSideNoteAppearance(rootBlockId: string): SideNoteAppearance | undefined {
  const panel = useReactPanel();
  const document = panel.editor.getDocument();
  const subscribe = useCallback(
    (listener: () => void) => {
      const releaseNode = document.blocks.subscribeBlockNode(rootBlockId, listener);
      const releaseStructure = document.blocks.subscribeStructure(listener);
      return () => {
        releaseStructure();
        releaseNode();
      };
    },
    [document, rootBlockId],
  );
  const getSnapshot = useCallback(
    () => getStoredSideNoteContainer(document, rootBlockId),
    [document, rootBlockId],
  );
  const block = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  return useMemo(() => {
    const parsed = appearanceSchema.safeParse(block?.props ?? {});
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

/** Props for settings bound to the document-owned container. */
interface SideNoteSettingsProps {
  /** Stable container identity. */
  readonly rootBlockId: string;
  /** Current validated appearance settings. */
  readonly appearance: SideNoteAppearance;
}

/**
 * Updates the side note's appearance through the document block manager.
 *
 * @param props - Current container identity and appearance.
 * @param props.rootBlockId - Document block receiving changes.
 * @param props.appearance - Current appearance used by the controls.
 * @returns Accessible appearance controls with immediate persisted updates.
 */
function SideNoteSettings({ rootBlockId, appearance }: SideNoteSettingsProps) {
  const panel = useReactPanel();
  // The scoped panel protects its hidden root; its owner edits container settings.
  /**
   * Persists one appearance change on the document-owned container.
   *
   * @param patch - Validated appearance fields to update.
   * @returns The updated container node.
   */
  const update = (patch: Partial<SideNoteAppearance>) => {
    if (!getStoredSideNoteContainer(panel.editor.getDocument(), rootBlockId)) {
      throw new Error("Side note container is outside side-block storage");
    }
    return panel.editor.blocks.updateBlock(rootBlockId, { props: patch });
  };
  return (
    <div className="demo-side-note-settings">
      <div className="demo-side-note-settings-heading">
        <span>Side note</span>
        <strong>Appearance</strong>
      </div>
      <label>
        Appearance
        <select
          aria-label="Appearance"
          value={appearance.appearance}
          onChange={(event) =>
            update({ appearance: appearanceSchema.shape.appearance.parse(event.target.value) })
          }
        >
          <option value="card">Bento card</option>
          <option value="editor">Borderless editor</option>
        </select>
      </label>
      <div className="demo-side-note-color-field">
        <span>Fill color</span>
        <BlockColorPalette
          label="Fill color"
          value={appearance.fill === "default" ? "" : appearance.fill}
          onChange={(value) =>
            update({ fill: appearanceSchema.shape.fill.parse(value || "default") })
          }
        />
      </div>
      <div className="demo-side-note-color-field">
        <span>Border color</span>
        <BlockColorPalette
          label="Border color"
          value={appearance.borderColor === "default" ? "" : appearance.borderColor}
          onChange={(value) =>
            update({ borderColor: appearanceSchema.shape.borderColor.parse(value || "default") })
          }
        />
      </div>
      <label>
        Border style
        <select
          aria-label="Border style"
          value={appearance.borderStyle}
          onChange={(event) =>
            update({ borderStyle: appearanceSchema.shape.borderStyle.parse(event.target.value) })
          }
        >
          <option value="solid">Solid</option>
          <option value="dashed">Dashed</option>
        </select>
      </label>
      <label className="demo-side-note-toggle">
        <input
          type="checkbox"
          checked={appearance.animated}
          disabled={appearance.borderStyle !== "dashed"}
          onChange={(event) => update({ animated: event.target.checked })}
        />{" "}
        Animate dashes
      </label>
    </div>
  );
}

/** Editor contract already required by general editable side-block creation. */
type EditableSideBlockEditor = Parameters<typeof createEditableSideBlock>[0];
/** Operations used to create the note association and its document subtree. */
type SideBlockDemoEditor = EditableSideBlockEditor &
  Pick<ReactEditorApi, "defaultWritingBlockFactory"> & {
    /** Combines editable creation with the page-child read used by demo seeding. */
    readonly blocks: Pick<ReactEditorApi["blocks"], "getChildIds">;
  };

/**
 * Creates a note association and its independent document subtree together.
 *
 * @param editor - Editor owning the document and block creation policy.
 * @param anchorId - Document block that anchors the note.
 * @param placement - Requested position relative to its anchor.
 * @param spacing - Whether the note reserves space in the page layout.
 * @param content - Optional initial text for its first block.
 * @returns Creates the note and its subtree in one history batch.
 */
function createSideNote(
  editor: SideBlockDemoEditor,
  anchorId: string,
  placement: "left" | "right" | "full",
  spacing: "flow" | "reserve",
  content?: string,
): void {
  const input = editor.defaultWritingBlockFactory.createEmptyBlock();
  createEditableSideBlock(editor, {
    anchorId,
    type: "note",
    placement,
    spacing,
    container: {
      type: SIDE_NOTE_CONTAINER_TYPE,
      children: [{ ...input, content: content ?? input.content }],
    },
  });
}

/** Panel identity needed to distinguish the prepared page from nested occurrences. */
interface SideBlockPagePanel {
  /** Hidden root selected by the current panel, when scoped. */
  readonly rootBlockId?: string;
  /** Editor whose document owns the side-block topology. */
  readonly editor: {
    /**
     * Returns topology capabilities borrowed from the panel's fixed document.
     *
     * @returns Document reads needed to validate the prepared roots.
     */
    getDocument(): Parameters<typeof getSideBlockPage>[0];
  };
}

/**
 * Reports whether extension creation menus belong to the current page occurrence.
 *
 * Prepared documents use their explicit page root. Unprepared documents retain
 * the original unscoped top-level behavior used by lightweight side renderers.
 *
 * @param panel - Current panel and its fixed document editor.
 * @returns Whether side-block creation UI may appear in this occurrence.
 */
function isSideBlockPagePanel(panel: SideBlockPagePanel): boolean {
  const topology = getSideBlockPage(panel.editor.getDocument());
  return topology ? panel.rootBlockId === topology.pageRootId : panel.rootBlockId === undefined;
}

/**
 * Adds comments and example note renderers to the optional side-block demo.
 *
 * @param includeComments - Whether to install the comments example and canvas sidebar.
 * @param registry - Shared registry for this demo editor, created by default.
 * @returns Shared side layout, optional comments, and note-creation commands.
 */
export function demoSideBlockExtensions(
  includeComments: boolean,
  registry = new SideLayoutRegistry(),
): ReactEditorExtension[] {
  return [
    sideLayoutExtension({
      registry,
      defaultWidth: 220,
      layout: { connectors: DEFAULT_DEMO_SIDE_BLOCK_CONNECTOR_MODE },
    }),
    ...(includeComments
      ? [commentsExtension({ author: { id: "demo-user", name: "Demo User" } })]
      : []),
    demoSideNoteCommands(registry),
    demoCommentMenu(registry),
  ];
}

/**
 * Registers the comment renderer and its creation action in the demo's page block menu.
 *
 * @param registry - Registration capability shared with the side-block view.
 * @returns The extension that owns the menu registration.
 */
function demoCommentMenu(registry: Pick<SideLayoutRegistry, "register">): ReactEditorExtension {
  return {
    id: "demo.comment-menu",
    setup: (editor) => {
      editor.extensions.registerCleanup(
        registry.register({
          type: COMMENT_SIDE_BLOCK_TYPE,
          render: createCommentSideBlockRenderer({
            author: { id: "demo-user", name: "Demo User" },
          }),
          layout: { alignment: "top", layers: ["comments"], offset: 0 },
        }),
      );
      return editor.blockContextMenu.register({
        id: "demo.add-comment",
        title: "Add comment",
        order: 18,
        /**
         * Limits comments to document blocks in the main page panel.
         *
         * @param context - Clicked block and its panel.
         * @returns Whether the block can anchor a visible comment.
         */
        isAvailable: ({ reactPanel, blockId }) =>
          reactPanel.getSurfaceType() === "block" &&
          isSideBlockPagePanel(reactPanel) &&
          reactPanel.editor.getDocument().blocks.hasBlock(blockId),
        /**
         * Creates a right-side comment that reserves space for its thread.
         *
         * @param context - Clicked block and its owning panel.
         * @returns Creates the persisted comment thread.
         * @throws If the anchor or comment data cannot be stored.
         */
        execute: ({ reactPanel, blockId }) => {
          createCommentThread(reactPanel.editor.getDocument(), blockId, "block");
        },
      });
    },
  };
}

/**
 * Registers demo commands and menu actions that create side notes.
 *
 * @param registry - Registration capability shared with the side-block view.
 * @returns The extension owning the note command and menu registrations.
 */
function demoSideNoteCommands(
  registry: Pick<SideLayoutRegistry, "register">,
): ReactEditorExtension {
  return {
    id: "demo.side-notes",
    setup: (editor) => {
      editor.extensions.registerCleanup(
        registry.register({
          type: "note",
          render: SideNote,
          layout: { layers: ["notes"], offset: 0 },
        }),
      );
      const removeContainer = editor.blockTypes.register({
        definition: {
          type: SIDE_NOTE_CONTAINER_TYPE,
          title: "Side note",
          propSchema: appearanceSchema,
        },
        render: SideNoteContainer,
        behavior: new SideNoteContainerBehavior(),
      });
      const removeFlow = editor.slashCommands.register({
        id: "side-note.flow",
        title: "Side note (flow)",
        group: "Actions",
        isAvailable: ({ reactPanel, blockId }) =>
          isSideBlockPagePanel(reactPanel) &&
          reactPanel.editor.getDocument().blocks.hasBlock(blockId),
        execute: ({ reactPanel, blockId }) => {
          createSideNote(reactPanel.editor, blockId, "right", "flow");
        },
      });
      const removeFull = editor.slashCommands.register({
        id: "side-note.full",
        title: "Full-width note",
        group: "Actions",
        isAvailable: ({ reactPanel, blockId }) =>
          isSideBlockPagePanel(reactPanel) &&
          reactPanel.editor.getDocument().blocks.hasBlock(blockId),
        execute: ({ reactPanel, blockId }) => {
          createSideNote(reactPanel.editor, blockId, "full", "reserve");
        },
      });
      const removeMenuActions = (["left", "right"] as const).map((placement) =>
        editor.blockContextMenu.register({
          id: `side-note.${placement}`,
          title: `Add note to ${placement}`,
          order: 16,
          /**
           * Restricts note creation to document blocks in the page panel.
           *
           * @param context - Panel and clicked block captured when the menu opened.
           * @returns Whether the clicked block can anchor a visible note.
           */
          isAvailable: ({ reactPanel, blockId }) =>
            reactPanel.getSurfaceType() === "block" &&
            isSideBlockPagePanel(reactPanel) &&
            reactPanel.editor.getDocument().blocks.hasBlock(blockId),
          /**
           * Creates an editable note beside the clicked block.
           *
           * @param context - Panel and clicked block captured when the menu opened.
           * @returns Creates a flowing note in the invoking document.
           * @throws If the document rejects the side-block data.
           */
          execute: ({ reactPanel, blockId }) => {
            createSideNote(reactPanel.editor, blockId, placement, "flow");
          },
        }),
      );
      const removeMenuSeparator = editor.blockContextMenu.register({
        id: "separator.side-notes",
        title: "Side notes",
        kind: "separator",
        order: 17,
        /**
         * Shows the separator only when the note actions are available.
         *
         * @param context - Panel and clicked block captured when the menu opened.
         * @returns Whether the clicked block can anchor a visible note.
         */
        isAvailable: ({ reactPanel, blockId }) =>
          reactPanel.getSurfaceType() === "block" &&
          isSideBlockPagePanel(reactPanel) &&
          reactPanel.editor.getDocument().blocks.hasBlock(blockId),
      });
      return () => {
        removeMenuSeparator();
        removeMenuActions.forEach((remove) => remove());
        removeFull();
        removeFlow();
        removeContainer();
      };
    },
  };
}

/**
 * Adds one editable flow note on each side of the first journal block.
 *
 * @param editor - Borrowed editor whose journal has already been seeded.
 * @returns Creates the example records when a root block exists.
 */
export function seedDemoSideBlocks(editor: SideBlockDemoEditor): void {
  const topology = getSideBlockPage(editor.getDocument());
  if (!topology) {
    throw new Error("Prepare the side-block page before seeding demo side blocks");
  }
  const anchorId = editor.blocks.getChildIds(topology.pageRootId)[0];
  if (!anchorId) {
    return;
  }
  createSideNote(editor, anchorId, "left", "flow", "A note on the left.");
  createSideNote(editor, anchorId, "right", "flow", "A note on the right.");
}

/**
 * Waits for the synchronized initializer to publish a valid side-block page.
 *
 * The follower never creates competing roots and removes both listeners when
 * the topology arrives or the owning sync demo is cancelled.
 *
 * @param document - Follower model receiving updates from the synchronized initializer.
 * @param signal - Host lifetime that cancels an incomplete synchronization.
 * @returns A promise resolving to the validated topology published by the initializer.
 * @throws If the host aborts before a valid topology arrives.
 */
export function waitForSideBlockPage(
  document: DocumentModel,
  signal: AbortSignal,
): Promise<SideBlockPage> {
  const existing = getSideBlockPage(document);
  if (existing) {
    return Promise.resolve(existing);
  }
  return new Promise((resolve, reject) => {
    let unsubscribe: () => void = () => undefined;
    const finish = () => {
      unsubscribe();
      signal.removeEventListener("abort", abort);
    };
    const refresh = () => {
      const page = getSideBlockPage(document);
      if (page) {
        finish();
        resolve(page);
      }
    };
    const abort = () => {
      finish();
      reject(signal.reason);
    };
    unsubscribe = document.subscribe(refresh);
    signal.addEventListener("abort", abort, { once: true });
    if (signal.aborted) {
      abort();
    } else {
      refresh();
    }
  });
}
