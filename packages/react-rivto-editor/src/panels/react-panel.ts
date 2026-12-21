import type { BlockFactory } from "../block-factories";
import { Listeners } from "@chulane/rivto-utils";
import { PAGE_SELECTION_BINDINGS } from "../surfaces/page/page-selection-extension";
import { PageNavigationController } from "../surfaces/page/page-navigation-controller";
import { PanelBlockContextMenuManager } from "./managers/block-context-menu/panel-block-context-menu-manager";
import {
  BlockEditorController,
  BlockSelectionExtensions,
  SideColumnsController,
} from "@chulane/rivto-page";
import { PageBlocks } from "../surfaces/page/page-blocks";
import { PageSelection } from "../surfaces/page/page-selection";
import { PageSurfaceRegistrations } from "../surfaces/page/page-surface-registrations";
import { UnknownBlock } from "../blocks/unknown-block/unknown-block";
import type { DocumentModel } from "@chulane/document-model";
import {
  ModeManager,
  type PanelAPI,
  type EditorSnapshot,
  type EditorSnapshotUpdate,
  type ModeManagerApi,
  type EditorMode,
} from "@chulane/rivto";
import type { ReactEditorApi } from "../editor/types";
import { PanelClipboardManager } from "./managers/clipboard/panel-clipboard-manager";
import { PANEL_ATTRIBUTE } from "./panel-dom";
import { PanelEventManager } from "./managers/events/panel-event-manager";
import { PanelKeyboardManager } from "./managers/keyboard/panel-keyboard-manager";
import { PanelSelectionManager } from "./managers/selection/panel-selection-manager";
import { PanelSlashCommandManager } from "./managers/slash/panel-slash-command-manager";
import type { PanelOptions, PanelSnapshot, ReactPanelApi } from "./types";
import { isReactPanelApi } from "./is-react-panel-api";

/**
 * Connects one EditorPanel or EditorEmbed component to its document, DOM root, and local managers.
 *
 * Each mounted component has its own panel, including repeated panels of the
 * same document and embedded subtrees. Blocks, history, extension registrations,
 * and document lifetime belong to the supplied ReactEditorApi and its owner.
 * The panel exposes ReactPanelApi to components and event handlers while
 * keeping mount, DOM registrations, and local cleanup inside the React panel lifecycle.
 *
 * Creating the panel does not acquire a document. With EditorStorage, the caller
 * retains the acquisition; without storage the caller keeps owning the React editor.
 * The panel's rootBlockId limits selection and navigation to one subtree.
 * Its registered DOM root determines which panel receives local events and shortcuts.
 * Selection get/snapshot reads are empty when another registered panel owns the current selection.
 * Whole-block coverage remains visible through isBlockSelected in every occurrence.
 *
 * Manager methods and subscriptions keep using their original document after a
 * focus change. Transaction callbacks are synchronous: after awaiting external work,
 * call the same panel's managers again rather than expecting a global editing context.
 * Closing this panel cancels pending DOM work and local registrations, then releases
 * its local subscriptions. Other panels keep their bindings and shared React editor.
 *
 * React StrictMode may replay the owning hook effect after cleanup. The hook
 * destroys the previous panel and creates a fresh instance with fresh selection
 * managers and local bindings. Shared editor ownership never changes during this replay.
 *
 * Creates and connects the panel only after the owning React hook commits.
 * React integrations must use EditorPanel or EditorEmbed, never construct this
 * instance manually or during render. Server-side rendering and the first client
 * render show loading without creating a panel or acquiring local resources.
 * Block boundaries and root protection are configured by the concrete panel.
 * The independent element root selects document elements when null.
 * Construction connects local resources; destroy() releases them permanently.
 * A destroyed instance is never reused by a later mount of the hook.
 */
export class ReactPanel implements ReactPanelApi {
  /** Shared React runtime that owns registrations and browser transport. */
  readonly editor: ReactEditorApi;
  /** Occurrence-owned Page runtime; the mounted surface borrows only its attachment. */
  readonly page: BlockEditorController;
  /** This panel keeps temporary side items across Page unmounts and mode changes. */
  readonly sideColumns: SideColumnsController;
  /** Optional feature coordinator shared by this occurrence's independent selection extensions. */
  readonly pageSelectionFeatures = new BlockSelectionExtensions(PAGE_SELECTION_BINDINGS);
  private readonly pageSelection: PageSelection;
  private readonly pageNavigation: PageNavigationController;
  private readonly pageRegistrations: PageSurfaceRegistrations;
  readonly mode: ModeManagerApi;
  readonly events: PanelEventManager;
  readonly keyboard: PanelKeyboardManager;
  readonly clipboard: PanelClipboardManager;
  /** Menu actions bound to this panel and captured structural targets. */
  readonly blockContextMenu: PanelBlockContextMenuManager;
  readonly slashCommands: PanelSlashCommandManager;
  readonly id = crypto.randomUUID();
  /** Occurrence-local DOM adapter for the shared selection. */
  readonly selection: PanelSelectionManager;
  private root: HTMLElement | null = null;
  private enabled = true;
  private snapshot: PanelSnapshot = { status: "loading" };
  private readonly listeners = new Listeners<{ availability: void; deactivation: void }>();
  private readonly registrations = new Set<() => void>();
  private unregisterRoot: (() => void) | undefined;
  private unsubscribeBlock: (() => void) | undefined;
  private unsubscribeMode: (() => void) | undefined;
  private destroyed = false;
  private hasSeenRootBlock = false;

  /**
   * Creates local managers, retains the block-card projection, and connects panel subscriptions.
   *
   * Internal construction is owned by the EditorPanel/EditorEmbed hook effect.
   * React callers must use those components rather than instantiate this class
   * manually. Construction may reconcile document elements through the projection.
   * The Page and its side columns use the same block adapter so a note can
   * only be added to a block within this panel's readable scope. Observation
   * of an anchor starts when the first item is added, even before Page mounts.
   * Partial setup is released before a construction failure is rethrown.
   *
   * @param editor - Shared React editor permanently bound to this panel's document.
   * @param corePanel - Fixed core panel supplying independent block and element boundaries, bounded operations and root protection rules.
   * @param options - Optional shared presentation mode for this displayed occurrence, independent of document ownership.
   * @throws If the core panel belongs to another editor, the shared editor is destroyed, or resource setup fails.
   */
  constructor(
    editor: ReactEditorApi,
    private readonly corePanel: PanelAPI,
    options: PanelOptions = {},
  ) {
    if (
      corePanel.document.getDocument() !== editor.getDocument() ||
      corePanel.document.blocks !== editor.blocks
    ) {
      throw new Error("Panel and React editor must use the same document editor");
    }
    while (isReactPanelApi(editor)) {
      editor = editor.editor;
    }
    this.editor = editor;
    this.mode = options.mode ?? new ModeManager();
    this.events = new PanelEventManager(editor.events, this);
    this.keyboard = new PanelKeyboardManager(editor.keyboard, this);
    this.selection = new PanelSelectionManager(this, corePanel.selection);
    this.clipboard = new PanelClipboardManager(editor.clipboard, this);
    this.blockContextMenu = new PanelBlockContextMenuManager(this);
    this.slashCommands = new PanelSlashCommandManager(editor.slashCommands, this);
    try {
      const blocks = new PageBlocks(this, editor.blockBehaviors);
      this.pageSelection = new PageSelection(this, blocks);
      this.page = new BlockEditorController({
        adapter: { blocks, selection: this.pageSelection },
        fallbackRenderer: editor.renderers.fallback ?? UnknownBlock,
      });
      this.sideColumns = new SideColumnsController(blocks);
      this.pageNavigation = new PageNavigationController(this.page.adapter);
      this.pageRegistrations = new PageSurfaceRegistrations(
        editor.surfaces,
        editor.renderers,
        this.page,
        this.blocks,
        this.mode,
      );
      this.connectPanelSubscriptions();
    } catch (error) {
      try {
        this.destroy();
      } catch (cleanupError) {
        throw new AggregateError([error, cleanupError], "Panel construction and cleanup failed");
      }
      throw error;
    }
  }

  /** @inheritdoc PanelAPI.document */
  get document(): PanelAPI["document"] {
    return this.corePanel.document;
  }
  /** @inheritdoc PanelAPI.documentId */
  get documentId(): PanelAPI["documentId"] {
    return this.corePanel.documentId;
  }
  /** @inheritdoc PanelAPI.rootBlockId */
  get rootBlockId(): PanelAPI["rootBlockId"] {
    return this.corePanel.rootBlockId;
  }
  /** @inheritdoc PanelAPI.rootElementId */
  get rootElementId(): PanelAPI["rootElementId"] {
    return this.corePanel.rootElementId;
  }
  /** @inheritdoc PanelAPI.blocks */
  get blocks(): PanelAPI["blocks"] {
    return this.corePanel.blocks;
  }
  /** @inheritdoc PanelAPI.elements */
  get elements(): PanelAPI["elements"] {
    return this.corePanel.elements;
  }
  /**
   * Reads the elementTypes capability owned by the shared React runtime.
   *
   * @returns The existing shared capability; its lifecycle remains with the runtime.
   */
  get elementTypes(): ReactEditorApi["elementTypes"] {
    return this.editor.elementTypes;
  }
  /**
   * Reads the edgelessToolbar capability owned by the shared React runtime.
   *
   * @returns The existing shared capability; its lifecycle remains with the runtime.
   */
  get edgelessToolbar(): ReactEditorApi["edgelessToolbar"] {
    return this.editor.edgelessToolbar;
  }
  /**
   * Reads the defaultWritingBlockFactory capability owned by the shared React runtime.
   *
   * @returns The existing shared capability; its lifecycle remains with the runtime.
   */
  get defaultWritingBlockFactory(): ReactEditorApi["defaultWritingBlockFactory"] {
    return this.editor.defaultWritingBlockFactory;
  }
  /**
   * Reads the renderers capability owned by the shared React runtime.
   *
   * @returns The existing shared capability; its lifecycle remains with the runtime.
   */
  get renderers(): ReactEditorApi["renderers"] {
    return this.editor.renderers;
  }
  /**
   * Reads the blockBehaviors capability owned by the shared React runtime.
   *
   * @returns The existing shared capability; its lifecycle remains with the runtime.
   */
  get blockBehaviors(): ReactEditorApi["blockBehaviors"] {
    return this.editor.blockBehaviors;
  }
  /**
   * Reads the blockTypes capability owned by the shared React runtime.
   *
   * @returns The existing shared capability; its lifecycle remains with the runtime.
   */
  get blockTypes(): ReactEditorApi["blockTypes"] {
    return this.editor.blockTypes;
  }
  /**
   * Reads the clipboardFormats capability owned by the shared React runtime.
   *
   * @returns The existing shared capability; its lifecycle remains with the runtime.
   */
  get clipboardFormats(): ReactEditorApi["clipboardFormats"] {
    return this.editor.clipboardFormats;
  }
  /**
   * Reads the attachments capability owned by the shared React runtime.
   *
   * @returns The existing shared capability; its lifecycle remains with the runtime.
   */
  get attachments(): ReactEditorApi["attachments"] {
    return this.editor.attachments;
  }
  /**
   * Reads the pasteStrategies capability owned by the shared React runtime.
   *
   * @returns The existing shared capability; its lifecycle remains with the runtime.
   */
  get pasteStrategies(): ReactEditorApi["pasteStrategies"] {
    return this.editor.pasteStrategies;
  }
  /**
   * Reads the surfaces capability owned by the shared React runtime.
   *
   * @returns The existing shared capability; its lifecycle remains with the runtime.
   */
  get surfaces(): ReactEditorApi["surfaces"] {
    return this.editor.surfaces;
  }
  /**
   * Reads the extensions capability owned by the shared React runtime.
   *
   * @returns The existing shared capability; its lifecycle remains with the runtime.
   */
  get extensions(): ReactEditorApi["extensions"] {
    return this.editor.extensions;
  }
  /**
   * Reads the panels capability owned by the shared React runtime.
   *
   * @returns The existing shared capability; its lifecycle remains with the runtime.
   */
  get panels(): ReactEditorApi["panels"] {
    return this.editor.panels;
  }
  /**
   * Reads the blockElements capability owned by the shared React runtime.
   *
   * @returns The existing shared capability; its lifecycle remains with the runtime.
   */
  get blockElements(): ReactEditorApi["blockElements"] {
    return this.editor.blockElements;
  }
  /**
   * Installs writing-block factories on the shared React runtime.
   *
   * @param factory - Factory and predicates used by writing interactions.
   * @returns Disposer restoring the previous shared factories.
   */
  installDefaultWriting(factory: BlockFactory): () => void {
    return this.editor.installDefaultWriting(factory);
  }
  /**
   * Reads the shared element definitions.
   *
   * @returns The current value owned by the source editor.
   */
  get elementRegistry(): PanelAPI["elementRegistry"] {
    return this.corePanel.elementRegistry;
  }
  /**
   * Reads the shared list-property policy.
   *
   * @returns The current value owned by the source editor.
   */
  get blockListProps(): ReactEditorApi["blockListProps"] {
    return this.editor.blockListProps;
  }
  /**
   * Reads the shared block definitions.
   *
   * @returns The current value owned by the source editor.
   */
  get blockRegistry(): PanelAPI["blockRegistry"] {
    return this.corePanel.blockRegistry;
  }
  /**
   * Reads the shared named commands.
   *
   * @returns The current value owned by the source editor.
   */
  get commands(): PanelAPI["commands"] {
    return this.corePanel.commands;
  }
  /**
   * Reads the shared document history.
   *
   * @returns The current value owned by the source editor.
   */
  get history(): PanelAPI["history"] {
    return this.corePanel.history;
  }
  /**
   * Reads the shared document revision.
   *
   * @returns The current value owned by the source editor.
   */
  get revision(): number {
    return this.corePanel.revision;
  }
  /**
   * Reads the complete document model underlying this occurrence.
   *
   * @returns The source panel's borrowed document model.
   */
  getDocument(): DocumentModel {
    return this.corePanel.getDocument();
  }
  /**
   * Loads snapshot sections into the complete source document.
   *
   * @param snapshot - Document-wide snapshot sections to load.
   * @returns After loading and clearing the shared history baseline.
   * @throws If snapshot validation or the underlying document update fails.
   */
  load(snapshot: EditorSnapshotUpdate): void {
    this.corePanel.load(snapshot);
  }
  /**
   * Materializes a snapshot of the complete source document.
   *
   * @returns Detached document-wide snapshot.
   */
  dump(): EditorSnapshot {
    return this.corePanel.dump();
  }
  /** @inheritdoc PanelAPI.subscribe */
  readonly subscribe = (listener: () => void): (() => void) => this.corePanel.subscribe(listener);
  /** @inheritdoc PanelAPI.batchUpdates */
  batchUpdates<Result>(operation: () => Result): Result {
    return this.corePanel.batchUpdates(operation);
  }
  /** @inheritdoc PanelAPI.batchUpdatesWithoutHistory */
  batchUpdatesWithoutHistory<Result>(operation: () => Result): Result {
    return this.corePanel.batchUpdatesWithoutHistory(operation);
  }

  /**
   * Returns the current snapshot without allocating a new object on each read.
   * @returns The same snapshot object until document, availability, or retention changes.
   */
  readonly getSnapshot = (): PanelSnapshot => this.snapshot;

  /**
   * Returns the DOM root currently available to this panel's interaction handlers.
   *
   * @returns The assigned root, or null when no root is assigned or the panel is disabled.
   */
  readonly getRoot = (): HTMLElement | null => (this.enabled ? this.root : null);

  /**
   * Reads the rendered surface of this panel without changing shared document mode.
   * Unlike the panel's declared `mode.get()`, this reads markers on the mounted
   * root to describe the receiving DOM surface: a page embedding returns `block` even
   * when its document's core mode is `edgeless`. No additional mode is stored.
   * Event dispatch captures this value in `event.mode`; handlers should use that
   * snapshot. Use this method for panel-specific commands outside event handlers,
   * and the core mode manager for document-wide presentation choices.
   *
   * @returns Mounted panel's surface type, or the panel's declared mode when unmounted.
   * Unrecognized mounted roots use the registry's panel-mode fallback.
   */
  getSurfaceType(): EditorMode {
    const root = this.getRoot();
    return root ? this.editor.panels.getSurfaceType(root) : this.mode.get();
  }

  /** Observes availability changes. @param listener - Loading-state observer. @returns Unsubscribe callback. */
  readonly subscribeAvailability = (listener: () => void): (() => void) => {
    return this.listeners.subscribe("availability", listener);
  };

  /**
   * Replaces the DOM root used by this panel's events and selection operations.
   *
   * The old root is unregistered first, cancelling its pending selection work.
   * A new root receives the document-panel attribute and reflects the enabled state
   * through inert. Subtree roots also receive the block-editor accessibility label.
   * The root is registered for events when the panel has a document and is enabled.
   * @param nextRoot - Surface element supplied by useEditorRoot, or null when detached.
   * @returns Nothing; other panels keep their own roots and registrations.
   */
  readonly setRoot = (nextRoot: HTMLElement | null): void => {
    if (nextRoot === this.root) {
      return;
    }
    this.unregisterRoot?.();
    this.unregisterRoot = undefined;
    this.root = nextRoot;
    this.pageNavigation.setRoot(nextRoot);
    if (this.root) {
      this.root.inert = !this.enabled;
      // Event routing and DOM queries use this marker to recognize a nested panel.
      this.root.setAttribute(PANEL_ATTRIBUTE, "");
      if (this.corePanel.rootBlockId) {
        this.root.setAttribute("role", "region");
        this.root.setAttribute("aria-label", "Block editor");
      }
    }
    this.registerCurrentDOMRoot();
  };

  /** @param listener - Closes transient UI when another panel becomes active. @returns Unsubscribe callback. */
  readonly subscribeDeactivation = (listener: () => void): (() => void) => {
    return this.listeners.subscribe("deactivation", listener);
  };

  /**
   * Retains cleanup for an event or keyboard registration made by this panel.
   * @param dispose - Removes one local registration without destroying the shared manager.
   * @returns An idempotent disposer; destroy() also calls it if it is still retained.
   * @throws If panel destruction has started, or if the returned disposer's cleanup fails.
   */
  readonly registerCleanup = (dispose: () => void): (() => void) => {
    if (this.destroyed) {
      throw new Error("React panel is destroyed");
    }
    let active = true;
    const release = () => {
      if (!active) {
        return;
      }
      active = false;
      this.registrations.delete(release);
      dispose();
    };
    this.registrations.add(release);
    return release;
  };

  /**
   * Permanently releases local panel bindings and root availability observers.
   *
   * The loading owner retains the shared editor before creating any panel. This
   * panel never acquires a second consumer from ambient storage. Cancelling
   * a load and releasing late results belong to that owner, while this panel
   * observes whether its selected block is currently available.
   *
   * Cleanup removes local projections, root subscriptions, pending DOM selection,
   * and local registrations, and leaves release of the shared editor to its explicit owner.
   * The owner reports asynchronous release failures because React cannot await cleanup.
   * StrictMode effect replay creates a new panel after destroying the previous
   * instance, with fresh selection managers and subscriptions; cancelled DOM work
   * from this instance is never revived. Repeated destruction cannot dispose a
   * later panel created by the same hook or another occurrence of the document.
   * Releasing the side columns detaches their handles and removes the panel's
   * block removal subscriptions. Other panels keep their own side items even
   * when they follow the same document blocks.
   * Every retained cleanup is attempted even when another cleanup throws.
   *
   * @returns An already-resolved promise after synchronous cleanup; repeated calls are harmless and a destroyed panel cannot be reattached.
   * @throws After all cleanup has run if one or more retained cleanup callbacks fail.
   */
  readonly destroy = (): Promise<void> => {
    if (this.destroyed) {
      // The first destruction already released this panel’s resources.
      return Promise.resolve();
    }
    this.destroyed = true;
    const errors: unknown[] = [];
    const cleanups = [
      () => this.pageRegistrations?.destroy(),
      () => this.sideColumns?.destroy(),
      () => this.page?.destroy(),
      () => this.pageSelection?.destroy(),
      () => this.pageNavigation?.setRoot(null),
      this.unsubscribeMode,
      this.unsubscribeBlock,
      this.unregisterRoot,
      () => this.selection.destroy(),
      ...this.registrations,
    ];
    this.unsubscribeMode = undefined;
    this.unsubscribeBlock = undefined;
    this.unregisterRoot = undefined;
    this.root = null;
    for (const cleanup of cleanups) {
      try {
        cleanup?.();
      } catch (error) {
        errors.push(error);
      }
    }
    this.registrations.clear();
    this.listeners.clear("deactivation");
    try {
      this.publishSnapshot({ status: "loading" });
    } catch (error) {
      errors.push(error);
    }
    this.listeners.clear();
    if (errors.length === 1) {
      throw errors[0];
    }
    if (errors.length > 1) {
      throw new AggregateError(errors, "Panel cleanup failed");
    }
    return Promise.resolve();
  };

  /**
   * Suspends hidden-tab interaction without changing the owner’s document retention.
   * @param nextEnabled - Whether this occurrence and its UI can receive editing events.
   * @returns Nothing; reacquiring the model is never necessary for activation.
   */
  readonly setEnabled = (nextEnabled: boolean): void => {
    if (nextEnabled === this.enabled) {
      return;
    }
    this.enabled = nextEnabled;
    if (this.root) {
      this.root.inert = !this.enabled;
    }
    if (!this.enabled) {
      this.unregisterRoot?.();
      this.unregisterRoot = undefined;
      this.deactivate();
    } else {
      this.registerCurrentDOMRoot();
    }
  };

  /**
   * Retains block-card maintenance and observes root availability and mode changes.
   *
   * These subscriptions last until the panel closes, including while its surface
   * is detached. Each disposer is saved as soon as its registration succeeds so
   * the constructor can release earlier subscriptions if a later one throws.
   *
   * @returns Publishes the initial panel snapshot and connects the panel subscriptions.
   * @throws If projection setup, the initial snapshot or a subscription fails.
   */
  private connectPanelSubscriptions(): void {
    const { editor, corePanel } = this;
    // Every React panel retains card maintenance, including Page-only views.
    // The block parent below selects a card projection scope; it does not change
    // which blocks the panel displays or whether its root is protected.
    let blockCardParentId: string | null;
    if (corePanel.blocks.includeRoot) {
      // The projection accepts a parent ID, not an included root: passing this root
      // would create cards for its children and exclude the root itself. It cannot
      // express a single included root, so use the existing document-wide scope.
      // null selects all document roots, not only the panel root, and does not disable
      // maintenance. With a null element root it reuses the editor's projection;
      // with an element container it reconciles document-root cards in that container.
      // Edgeless only renders cards at the panel's top level, so child cards created
      // by passing this root would not represent the panel's included root there.
      blockCardParentId = null;
    } else {
      // Project the selected parent's children, or document roots when no parent is selected.
      blockCardParentId = corePanel.rootBlockId ?? null;
    }
    /** Connects the concrete panel's block-card projection and retains its release callback for cleanup. */
    this.registrations.add(
      editor.blockElements.maintainBlockCards(blockCardParentId, corePanel.rootElementId),
    );
    this.updateSnapshot();
    // A subtree root can disappear and return through undo while its document remains retained.
    if (corePanel.rootBlockId) {
      this.unsubscribeBlock = editor.blocks.subscribeBlockNode(
        corePanel.rootBlockId,
        this.updateSnapshot,
      );
    }
    // Keep edits made in different presentation modes out of the same undo capture.
    this.unsubscribeMode = this.mode.subscribe(() => corePanel.document.history.stopCapturing());
  }

  /** @returns Nothing after notifying local transient UI that this panel lost focus. */
  private readonly deactivate = (): void => {
    this.listeners.emit("deactivation");
  };

  /**
   * Registers the current DOM surface for panel event routing and focus tracking.
   *
   * Called after root assignment or reactivation of the connected panel. Does nothing
   * while the panel is disabled, its root or document is unavailable, or the
   * current root is already registered. Unlike construction, this method does not
   * acquire projections or connect panel subscriptions: the DOM surface can be
   * replaced, including when switching page and edgeless modes, while those
   * resources remain connected.
   *
   * Retains the registry's cleanup callback for root replacement, disabling, and
   * unmounting. Registration also supplies callbacks that notify transient UI
   * when the panel is deactivated and cancel pending DOM selection work when
   * the root is removed or the shared editor begins destruction.
   *
   * @returns Nothing; a successful registration is retained in unregisterRoot.
   * @throws If registration is attempted after the shared editor's registration owner has started destruction.
   */
  private readonly registerCurrentDOMRoot = (): void => {
    // Root assignment and reactivation can arrive separately; register only when ready and only once.
    if (
      this.destroyed ||
      !this.enabled ||
      !this.root ||
      !this.snapshot.document ||
      this.unregisterRoot
    ) {
      return;
    }
    // Route events to this occurrence and retain cleanup for root replacement, deactivation, or unmount.
    this.unregisterRoot = this.editor.panels.registerPanel(
      this.root,
      this.snapshot.document,
      this.corePanel.rootBlockId,
      this.snapshot.api,
      this.deactivate,
      // Cancels pending caret work for this occurrence, including runtime shutdown and root removal.
      () => this.selection.destroy(),
    );
  };

  /**
   * Updates the state read by EditorPanel or EditorEmbed without acquiring or replacing its runtime.
   *
   * A subtree is loading until its root block has been observed in this panel.
   * If that root later disappears, the state becomes missing so the document can stay
   * retained and undo can restore the block. A full-document panel is always available
   * once its document is supplied. Subscribers are notified only when the document,
   * status, or retention flag changes; ordinary content edits use block subscriptions.
   *
   * The bound core supplies the same document throughout this panel's lifetime.
   * This callback runs after installing the panel's local bindings and on root changes.
   *
   * @returns Nothing; publishes this panel as the panel API when state changes.
   */
  private readonly updateSnapshot = (): void => {
    const document = this.corePanel.document.getDocument();
    let status: PanelSnapshot["status"] = "available";
    if (this.corePanel.rootBlockId) {
      if (document.blocks.hasBlock(this.corePanel.rootBlockId)) {
        this.hasSeenRootBlock = true;
      } else {
        status = this.hasSeenRootBlock ? "missing" : "loading";
      }
    }
    if (this.snapshot.retained && this.snapshot.status === status) {
      // Keep the snapshot identity stable for edits that leave root availability unchanged.
      return;
    }
    this.publishSnapshot({ status, document, api: this, retained: true });
  };

  /**
   * Replaces the panel snapshot and notifies subscribers synchronously.
   *
   * @param nextSnapshot - Immutable panel snapshot received from the core panel subscription.
   */
  private readonly publishSnapshot = (nextSnapshot: PanelSnapshot): void => {
    this.snapshot = nextSnapshot;
    this.listeners.emit("availability");
  };
}
