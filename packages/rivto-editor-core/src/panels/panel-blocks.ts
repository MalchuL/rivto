import { BlockManager, type BlockManagerEditor } from "../managers/block-manager/block-manager";
import type { BlockDestination } from "@chulane/document-model";
import type {
  BlockImportOptions,
  BlockMoveRequest,
  DocumentEditorAPI,
  EditorBlock,
  EditorBlockInput,
  EditorBlockPatch,
  EditorBlockUpdate,
} from "..";

type PanelBlocksEditor = BlockManagerEditor & {
  readonly blocks: Pick<
    DocumentEditorAPI["blocks"],
    | "revision"
    | "hasBlock"
    | "getBlock"
    | "getBlockNode"
    | "getRootIds"
    | "getChildIds"
    | "getParentId"
    | "getOrderedIds"
    | "getInsertionDestinationAfter"
    | "insertBlock"
    | "importForest"
    | "updateBlock"
    | "updateBlocks"
    | "deleteListProps"
    | "deleteListPropsBatch"
    | "clearBlock"
    | "setBlockType"
    | "setBlockProp"
    | "setBlockPluginData"
    | "mergeBlocks"
    | "canMove"
    | "moveBlocks"
  >;
};

const EMPTY_IDS: readonly string[] = [];

/* <NO-COMMIT>
 * На каждый вызов подписки создаём отдельную запись, даже если на тот же ID уже
 * смотрят другие слушатели. Например, строка может следить за узлом, а меню —
 * за всем его поддеревом.
 * </NO-COMMIT> */
/** One keyed block subscription and its last known panel membership. */
type PanelBlockObserver = {
  /* <NO-COMMIT>
   * Для каждого предка храним ID его ребёнка на пути к наблюдаемому узлу. После
   * переноса старый путь уже нельзя восстановить из модели, но с запомненных
   * ветвей всё ещё надо снять подписку.
   * </NO-COMMIT> */
  readonly ancestors: Map<string, string>;
  /* <NO-COMMIT>
   * Потомок может сменить область вместе с целой группой, не меняя собственной
   * записи. По его ID заново проверяем доступность через панель.
   * </NO-COMMIT> */
  readonly id: string;
  /* <NO-COMMIT>
   * Слушателю достаточно сигнала перечитать блок через панель. При уходе ветви
   * он получит undefined, хотя сам блок по-прежнему может существовать в
   * документе.
   * </NO-COMMIT> */
  readonly listener: () => void;
  /* <NO-COMMIT>
   * Здесь запоминается доступность через границу панели. Она нужна и для
   * существующего во внешнем дереве ID, чтобы его последующий вход вызвал
   * первое уведомление.
   * </NO-COMMIT> */
  present: boolean;
};

/* <NO-COMMIT>
 * Два наблюдаемых потомка могут иметь общий путь до границы панели. На каждом
 * общем предке достаточно одной подписки на его собственную запись, независимо
 * от глубины этих потомков.
 * </NO-COMMIT> */
/** Shared direct-child tracker for observers below one panel ancestor. */
type PanelAncestorObserver = {
  /* <NO-COMMIT>
   * Под одним ребёнком предка может лежать целая группа наблюдаемых строк. Если
   * эта ветвь ушла, по её ID найдём всех затронутых слушателей, не перебирая
   * другие ветви предка.
   * </NO-COMMIT> */
  readonly branches: Map<string, Set<PanelBlockObserver>>;
  /* <NO-COMMIT>
   * Уведомление записи говорит только о том, что её надо перечитать. Сохраняем
   * прежних детей, чтобы отличить перестановку соседей от исчезновения ветви с
   * подписчиками.
   * </NO-COMMIT> */
  childIds: readonly string[];
  /* <NO-COMMIT>
   * Отписка принадлежит предку целиком. Уход одной наблюдаемой ветви оставляет
   * канал открытым, пока он нужен хотя бы одной другой ветви того же предка.
   * </NO-COMMIT> */
  readonly unsubscribe: () => void;
};

/**
 * Block operations bound to one panel; actual writes retain the document's
 * validation and transactions.
 *
 * Membership is resolved from current ancestry on each call. A selected container
 * may expose only its children or include its protected root. The shared document
 * editor remains accessible separately and is not constrained by this facade.
 */
export class PanelBlocks extends BlockManager<PanelBlocksEditor> {
  /* <NO-COMMIT>
   * Полный набор нужен при изменении границы всей панели. Во время обычной
   * рассылки по нему также проверяем, что предыдущий слушатель не снял
   * следующего.
   * </NO-COMMIT> */
  /** Mounted keyed observers sharing this panel's hierarchy subscriptions. */
  private readonly blockObservers = new Set<PanelBlockObserver>();
  /* <NO-COMMIT>
   * Общий узел пути хранится один раз. Поэтому монтаж ещё одной соседней строки
   * не добавляет второго слушателя записи её родителя.
   * </NO-COMMIT> */
  /** Shared child-list subscriptions keyed by ancestors of mounted observers. */
  private readonly ancestorObservers = new Map<string, PanelAncestorObserver>();
  /* <NO-COMMIT>
   * Здесь и существующие блоки за границей, и ещё не созданные ID. Вставка
   * такого блока снаружи оставляет подписку тихой, а перенос внутрь одного его
   * предка уже должен сообщить о появлении.
   * </NO-COMMIT> */
  /** Observers that must inspect every hierarchy edit to detect entry into this panel. */
  private readonly outsideBlockObservers = new Set<PanelBlockObserver>();
  /* <NO-COMMIT>
   * Корень внутренней панели может выйти из внешней области вместе со своим
   * предком. Свой список детей у него не изменится, но прежняя доступность всех
   * этих детей уже недействительна.
   * </NO-COMMIT> */
  /** Whether the fixed boundary is currently visible through the source editor. */
  private observerBoundaryPresent = true;
  /* <NO-COMMIT>
   * Ссылка существует только пока у панели есть наблюдатели. После последней
   * отписки вставка в соседнее хранилище уже не должна вызывать даже проверку
   * доступности корня.
   * </NO-COMMIT> */
  /** Shared document hierarchy subscription, installed while keyed observers exist. */
  private unsubscribeObserverStructure: (() => void) | undefined;
  /**
   * Binds block operations to a fixed subtree and visibility policy.
   *
   * A null boundary exposes all document roots. Including a boundary root makes
   * it readable but prevents its removal, movement, and outdent through this panel.
   *
   * @param panelEditor - Editor whose block manager and document are borrowed.
   * @param rootBlockId - Fixed boundary or null for document roots.
   * @param includeRoot - Whether the boundary block itself is displayed and protected; ignored for a null boundary.
   * @throws If the editor does not expose the standard block manager.
   */
  constructor(
    panelEditor: PanelBlocksEditor,
    readonly rootBlockId: string | null,
    readonly includeRoot: boolean,
  ) {
    // Panel commands borrow the document manager's processing pipeline.
    const manager = panelEditor.blocks;
    if (!(manager instanceof BlockManager)) {
      throw new Error("Panel requires the editor block manager");
    }
    super(panelEditor, manager);
  }

  /**
   * Reads the shared block revision, including changes outside this panel.
   *
   * @returns Document block revision, used to invalidate panel membership checks.
   */
  get revision() {
    return this.editor.blocks.revision;
  }
  /**
   * Evaluates movement only when local source records and the destination are within this panel.
   *
   * Detached records from another document remain eligible for the shared behavior checks.
   * Each source panel resolves its root so the policy sees the actual receiving parent.
   *
   * @param request - Source records and panel-relative destination.
   * @returns False for a protected or outside local source, invalid destination, or behavior veto.
   */
  canMove(request: BlockMoveRequest): boolean {
    if (
      request.sources.some(
        ({ id }) => this.editor.getDocument().blocks.hasBlock(id) && !this.canRemove(id),
      )
    ) {
      return false;
    }
    const destination = this.resolveDestination(request.destination);
    return (
      typeof destination !== "string" &&
      this.editor.blocks.canMove({ sources: request.sources, destination })
    );
  }
  /**
   * Checks current document ancestry against the fixed panel boundary.
   *
   * @param id - Candidate identity.
   * @returns Whether it is currently inside the panel.
   */
  hasBlock(id: string): boolean {
    const blocks = this.editor.blocks;
    if (!blocks.hasBlock(id)) {
      return false;
    }
    if (this.rootBlockId === null) {
      return true;
    }
    if (id === this.rootBlockId) {
      return this.includeRoot;
    }
    if (this.isSourceRoot()) {
      return true;
    }
    let parent = blocks.getParentId(id);
    while (parent) {
      if (parent === this.rootBlockId) {
        return true;
      }
      parent = blocks.getParentId(parent);
    }
    return false;
  }
  /**
   * Reads a flat block record without materializing its descendants.
   *
   * @param id - Identity to read.
   * @returns Own fields or undefined outside the panel.
   */
  getBlockNode(id: string) {
    return this.hasBlock(id) ? this.editor.blocks.getBlockNode(id) : undefined;
  }
  /**
   * Reads a block and its complete recursive subtree.
   *
   * @param id - Identity to read.
   * @returns Recursive snapshot or undefined outside the panel.
   */
  getBlock(id: string) {
    return this.hasBlock(id) ? this.editor.blocks.getBlock(id) : undefined;
  }
  private rootIds: readonly string[] = EMPTY_IDS;
  /**
   * Reads the ordered IDs displayed at the top level of this panel.
   *
   * The returned array retains its identity while its contents are unchanged.
   *
   * @returns Stable top-level IDs of this panel, empty while its selected root is absent.
   */
  getRootIds(): readonly string[] {
    let ids: readonly string[];
    if (this.rootBlockId === null) {
      ids = this.editor.blocks.getRootIds();
    } else if (
      this.isSourceRoot() &&
      !this.includeRoot &&
      !this.editor.blocks.hasBlock(this.rootBlockId)
    ) {
      ids = this.editor.blocks.getRootIds();
    } else if (!this.editor.blocks.hasBlock(this.rootBlockId)) {
      ids = EMPTY_IDS;
    } else if (this.includeRoot) {
      ids = [this.rootBlockId];
    } else {
      ids = this.editor.blocks.getChildIds(this.rootBlockId);
    }
    if (ids === this.rootIds) {
      return ids;
    }
    if (ids.length !== this.rootIds.length || ids.some((id, i) => id !== this.rootIds[i])) {
      this.rootIds = ids;
    }
    return this.rootIds;
  }
  /**
   * Reads the recursive snapshots of the displayed roots in sibling order.
   *
   * @returns Recursive snapshots of this panel's current roots.
   */
  getBlocks(): EditorBlock[] {
    return this.getRootIds().flatMap((id) => this.editor.blocks.getBlock(id) ?? []);
  }
  /**
   * Reads direct children of an included block without recursive snapshots.
   *
   * @param id - Local parent.
   * @returns Its direct children or empty outside the panel.
   */
  getChildIds(id: string): readonly string[] {
    return this.getBlockNode(id)?.childIds ?? EMPTY_IDS;
  }
  /**
   * Checks whether an included block has direct children.
   *
   * @param id - Local parent.
   * @returns Whether it has children.
   */
  hasChildren(id: string): boolean {
    return this.getChildIds(id).length > 0;
  }
  /**
   * Resolves parentage relative to the displayed panel tree.
   *
   * @param id - Candidate block.
   * @returns Local parent, null at the panel's top level, or undefined outside.
   */
  getParentId(id: string): string | null | undefined {
    if (!this.hasBlock(id)) {
      return undefined;
    }
    if (this.includeRoot && id === this.rootBlockId) {
      return null;
    }
    const parent = this.editor.blocks.getParentId(id);
    return !this.includeRoot && parent === this.rootBlockId ? null : parent;
  }
  /**
   * Checks whether a block is displayed at the top level of this panel.
   *
   * @param id - Candidate block.
   * @returns Whether it is a displayed root.
   */
  isRootBlock(id: string): boolean {
    return this.getParentId(id) === null;
  }
  /**
   * Filters candidates to this panel and orders them using document traversal.
   *
   * @param ids - Candidate IDs.
   * @returns Local IDs in document order.
   */
  getOrderedIds(ids: Iterable<string>): string[] {
    return this.editor.blocks.getOrderedIds([...ids].filter((id) => this.hasBlock(id)));
  }
  /**
   * Observes changes to the displayed root ID list.
   *
   * Registration does not invoke the listener. The listener runs only when the
   * ordered IDs change, rather than for payload edits to unchanged roots.
   *
   * @param listener - Root-list observer.
   * @returns Cleanup; payload edits do not notify unchanged roots.
   */
  subscribeRootIds(listener: () => void): () => void {
    let previous = this.getRootIds();
    const notify = () => {
      const next = this.getRootIds();
      if (next !== previous) {
        previous = next;
        listener();
      }
    };
    if (this.rootBlockId === null) {
      return super.subscribeRootIds(notify);
    }
    return super.subscribeBlockNode(this.rootBlockId, notify);
  }
  /**
   * Observes shared document structure changes.
   *
   * Notifications are not filtered to this panel; consumers must reread membership.
   *
   * @param listener - Structural observer.
   * @returns Cleanup for document placement changes affecting membership.
   */
  subscribeStructure(listener: () => void): () => void {
    return super.subscribeStructure(listener);
  }
  /**
   * Observes a recursive subtree while tracking its panel membership.
   *
   * An absent or outside ID can be observed. Entry into or exit from the panel
   * notifies the listener, as do subtree changes while the ID is included.
   *
   * @param id - Candidate subtree.
   * @param listener - Observer.
   * @returns Cleanup, including entry/exit notifications.
   */
  subscribeBlock(id: string, listener: () => void): () => void {
    return this.observe(id, listener, false);
  }
  /**
   * Observes one flat record while tracking its panel membership.
   *
   * Entry into or exit from the panel notifies the listener; descendant payload
   * changes alone do not notify this node subscription.
   *
   * @param id - Candidate node.
   * @param listener - Observer.
   * @returns Cleanup; descendant payload changes do not notify.
   */
  subscribeBlockNode(id: string, listener: () => void): () => void {
    return this.observe(id, listener, true);
  }
  /**
   * Checks whether an included block may be structurally removed or moved.
   *
   * @param id - Candidate identity.
   * @returns Whether deletion/movement is allowed by the panel boundary.
   */
  canRemove(id: string): boolean {
    return this.hasBlock(id) && !(this.includeRoot && id === this.rootBlockId);
  }
  /**
   * Checks whether a block can move up one level without leaving the panel.
   *
   * @param id - Candidate identity.
   * @returns Whether outdent stays within the panel.
   */
  canOutdent(id: string): boolean {
    return (
      this.canRemove(id) &&
      this.editor.blocks.getParentId(id) !== this.rootBlockId &&
      this.getParentId(id) !== null
    );
  }
  /**
   * Resolves a sibling anchor into an explicit destination within the panel.
   *
   * @param afterId - Local sibling, null to prepend, or omitted to append.
   * @returns Explicit panel destination.
   * @throws If insertion would escape the panel.
   */
  getInsertionDestinationAfter(afterId?: string | null): BlockDestination {
    if (afterId === undefined) {
      return { parentId: null };
    }
    if (afterId === null) {
      return {
        parentId: null,
        beforeId:
          this.rootBlockId === null ||
          (this.isSourceRoot() && !this.editor.blocks.hasBlock(this.rootBlockId))
            ? this.getRootIds()[0]
            : this.editor.blocks.getChildIds(this.rootBlockId)[0],
      };
    }
    if (this.includeRoot && afterId === this.rootBlockId && this.hasBlock(afterId)) {
      return { parentId: afterId, beforeId: this.getChildIds(afterId)[0] };
    }
    this.require(afterId, true);
    const result = this.editor.blocks.getInsertionDestinationAfter(afterId);
    if (result.parentId === this.rootBlockId) {
      return { parentId: null, beforeId: result.beforeId };
    }
    return result;
  }
  /**
   * Inserts a prepared subtree at a panel-relative destination.
   *
   * The default destination appends to the selected container or document roots.
   * Document commands retain responsibility for processing, validation, and transactions.
   *
   * @param input - Validated creation input.
   * @param destination - Panel root or local parent.
   * @returns Inserted subtree.
   * @throws Before writes for an invalid destination or input.
   */
  insertBlock(
    input: EditorBlockInput,
    destination: BlockDestination = { parentId: null },
  ): EditorBlock {
    return this.editor.blocks.insertBlock(input, this.destination(destination));
  }
  /**
   * Imports copied subtrees at a panel-relative destination.
   *
   * The default destination appends to panel roots. Preparation and identity
   * remapping are delegated to the shared document commands.
   *
   * @param input - Copied forest.
   * @param destination - Local parent or panel root.
   * @param options - Optional recovery, preallocated identities, and identity requirements.
   * @param options.onError - Optional preparation recovery.
   * @param options.ids - Preallocated import identities.
   * @param options.preserveIds - Whether every source identity must be preserved.
   * @returns Imported subtrees and their ID map.
   * @throws Before writes for an invalid panel destination.
   */
  importForest(
    input: readonly (EditorBlock | EditorBlockInput)[],
    destination: BlockDestination = { parentId: null },
    options?: BlockImportOptions,
  ) {
    return this.editor.blocks.importForest(input, this.destination(destination), options);
  }
  /**
   * Patches one included block through the document commands.
   *
   * @param id - Local block.
   * @param patch - Mutable fields.
   * @returns Updated node.
   * @throws Before writing outside the panel.
   */
  updateBlock(id: string, patch: EditorBlockPatch) {
    this.require(id);
    return this.editor.blocks.updateBlock(id, patch);
  }
  /**
   * Checks every target before delegating the ordered patch batch.
   *
   * @param updates - Ordered local patches.
   * @returns Updated nodes.
   * @throws Before writes if any target is outside.
   */
  updateBlocks(updates: readonly EditorBlockUpdate[]) {
    updates.forEach(({ id }) => this.require(id));
    return this.editor.blocks.updateBlocks(updates);
  }
  /**
   * Removes selected list-property keys from an included block.
   *
   * @param id - Local block.
   * @param keys - List keys to remove.
   * @returns Whether anything changed.
   * @throws If a required block is outside the panel or document validation fails.
   */
  deleteListProps(id: string, keys: readonly string[]) {
    this.require(id);
    return this.editor.blocks.deleteListProps(id, keys);
  }
  /**
   * Checks every target before removing list-property keys in a batch.
   *
   * @param updates - Local list-property removals.
   * @throws Before writing for any outside target, or if document validation fails.
   */
  deleteListPropsBatch(updates: readonly { id: string; keys: readonly string[] }[]) {
    updates.forEach(({ id }) => this.require(id));
    this.editor.blocks.deleteListPropsBatch(updates);
  }
  /**
   * Clears an included block through the document commands, preserving its ID.
   *
   * @param id - Local block whose content is cleared while preserving identity.
   * @throws If a required block is outside the panel or document validation fails.
   */
  clearBlock(id: string) {
    this.require(id);
    this.editor.blocks.clearBlock(id);
  }
  /**
   * Changes the type of an included block through the document commands.
   *
   * @param id - Local block.
   * @param type - Registered destination type.
   * @throws If a required block is outside the panel or document validation fails.
   */
  setBlockType(id: string, type: string) {
    this.require(id);
    this.editor.blocks.setBlockType(id, type);
  }
  /**
   * Sets or removes one property on an included block.
   *
   * @param id - Local block.
   * @param key - Property key.
   * @param value - Validated value or undefined to remove.
   * @throws If a required block is outside the panel or document validation fails.
   */
  setBlockProp(id: string, key: string, value: unknown) {
    this.require(id);
    this.editor.blocks.setBlockProp(id, key, value);
  }
  /**
   * Writes plugin data in one namespace on an included block.
   *
   * @param id - Local block.
   * @param pluginId - Namespace.
   * @param value - Portable plugin data.
   * @throws If a required block is outside the panel or document validation fails.
   */
  setBlockPluginData(id: string, pluginId: string, value: unknown) {
    this.require(id);
    this.editor.blocks.setBlockPluginData(id, pluginId, value);
  }
  /**
   * Validates all selected subtree roots before deleting them together.
   *
   * @param ids - Local subtrees.
   * @throws Before any write if a target is outside or protected.
   */
  removeBlocks(ids: readonly string[]): boolean {
    ids.forEach((id) => this.require(id, true));
    return super.removeBlocks(ids);
  }
  /**
   * Replaces text and removes trailing blocks within this panel's boundary.
   *
   * @param firstId - Local block receiving the replacement content.
   * @param trailingIds - Local removable blocks covered by the selection.
   * @param content - Replacement content for the surviving block.
   * @returns The replacement and permitted removals have been applied.
   * @throws If a block is outside the panel, a removed root is protected, or a mutation fails.
   */
  replaceTextSelection(firstId: string, trailingIds: readonly string[], content: string): void {
    this.require(firstId);
    trailingIds.forEach((id) => this.require(id, true));
    super.replaceTextSelection(firstId, trailingIds, content);
  }
  /**
   * Merges a removable source block into an included surviving block.
   *
   * @param targetId - Surviving local block.
   * @param sourceId - Removed local block.
   * @returns Caret offset after merging.
   * @throws If a required block is outside the panel, a structural target is protected, or document validation fails.
   */
  mergeBlocks(targetId: string, sourceId: string) {
    this.require(targetId);
    this.require(sourceId, true);
    return this.editor.blocks.mergeBlocks(targetId, sourceId);
  }
  /**
   * Moves one subtree relative to an included target.
   *
   * The default placement is after the target; null selects the current sibling-list start.
   *
   * @param id - Local subtree.
   * @param targetId - Local destination or current sibling-list start.
   * @param position - Placement relative to target.
   * @throws If a required block is outside the panel, a structural target is protected, or document validation fails.
   */
  moveBlock(
    id: string,
    targetId: string | null,
    position: "before" | "after" | "inside" = "after",
  ) {
    this.moveBlocks([id], targetId, position);
  }
  /**
   * Checks source and target boundaries before moving selected subtrees.
   *
   * The default placement is after the target. A protected root may receive children
   * but cannot be moved or used as a before/after target. The hidden boundary of a
   * children-only panel also accepts inside moves through the same insertion validation.
   *
   * @param ids - Local subtrees.
   * @param targetId - Local destination or current sibling-list start.
   * @param position - Placement.
   * @throws Before writes for an outside or protected target.
   */
  moveBlocks(
    ids: readonly string[],
    targetId: string | null,
    position: "before" | "after" | "inside" = "after",
  ) {
    ids.forEach((id) => this.require(id, true));
    if (targetId !== null) {
      if (position === "inside") {
        this.destination({ parentId: targetId });
      } else {
        this.require(targetId, true);
      }
    }
    this.editor.blocks.moveBlocks([...ids], targetId, position);
  }
  /**
   * Indents selected sibling roots without adopting an outside sibling.
   *
   * @param ids - Local sibling roots.
   * @throws If indent could adopt an outside sibling.
   */
  indentBlocks(ids: readonly string[]): boolean {
    ids.forEach((id) => this.require(id, true));
    return super.indentBlocks([...ids]);
  }

  /**
   * Checks all selected roots before delegating an outdent to document commands.
   *
   * @param ids - Local sibling roots.
   * @throws Before mutation if any outdent crosses the boundary.
   */
  outdentBlocks(ids: readonly string[]): boolean {
    ids.forEach((id) => {
      this.require(id, true);
      if (!this.canOutdent(id)) {
        throw new Error("Cannot outdent outside panel");
      }
    });
    return super.outdentBlocks([...ids]);
  }

  /* <NO-COMMIT>
   * Сбрасываем таблицы этой панели до освобождения подписок базовым менеджером.
   * Если уничтожение началось посреди рассылки, оставшиеся слушатели уже не
   * считаются активными.
   * </NO-COMMIT> */
  /**
   * Releases panel block subscriptions and observer callbacks without affecting the borrowed manager.
   *
   * @returns No value after all subscriptions owned by this manager are inactive.
   */
  destroy(): void {
    this.blockObservers.clear();
    this.ancestorObservers.clear();
    this.outsideBlockObservers.clear();
    this.unsubscribeObserverStructure = undefined;
    super.destroy();
  }

  /**
   * Observes a block and its membership in the panel, notifying when the block changes or enters or leaves scope.
   *
   * @param id - Stable block ID to observe within this panel.
   * @param listener - Callback invoked for record changes while present or when panel membership changes.
   * @param node - Whether to observe a shallow block node instead of its recursive subtree.
   * @returns Cleanup that removes both record and hierarchy subscriptions.
   */
  private observe(id: string, listener: () => void, node: boolean): () => void {
    /* <NO-COMMIT>
     * Для одной и той же подписки события записи и иерархии используют общее
     * последнее состояние. Так уведомление о видимости учитывает и перенос,
     * который не трогал текст самого блока.
     * </NO-COMMIT> */
    const observer: PanelBlockObserver = {
      ancestors: new Map(),
      id,
      listener,
      present: this.hasBlock(id),
    };
    const notify = () => {
      /* <NO-COMMIT>
       * Во время рассылки один слушатель может снять другого или уничтожить
       * панель. Пропускаем уже снятую запись до проверки видимости, иначе могли
       * бы вернуть ей подписки на предков.
       * </NO-COMMIT> */
      if (!this.blockObservers.has(observer)) {
        return;
      }
      const next = this.hasBlock(id);
      /* <NO-COMMIT>
       * При редактировании видимого узла слушатель должен сработать и без смены
       * границы. При выходе нужен ещё один сигнал об исчезновении, а следующие
       * правки уже внешнего блока для панели не видны.
       * </NO-COMMIT> */
      const changed = observer.present || next;
      this.setObserverPresence(observer, next);
      if (changed) {
        listener();
      }
    };
    /* <NO-COMMIT>
     * Подписка на узел пропускает изменение текста его ребёнка, рекурсивная
     * подписка на того же родителя его получает. Вход или выход всего поддерева
     * из области важен для обеих.
     * </NO-COMMIT> */
    const unsubscribeRecord = node
      ? super.subscribeBlockNode(id, notify)
      : super.subscribeBlock(id, notify);
    this.blockObservers.add(observer);
    /* <NO-COMMIT>
     * У видимого блока есть путь до корня, который можно отслеживать сразу. Для
     * отсутствующего такой путь неизвестен: он может появиться в панели позднее
     * вместе с родителем или после Undo.
     * </NO-COMMIT> */
    if (!observer.present) {
      this.outsideBlockObservers.add(observer);
    } else {
      this.trackObserverAncestors(observer);
    }
    /* <NO-COMMIT>
     * Сколько бы строк ни было смонтировано, новые записи пользуются одной
     * подпиской на структуру. Не нужен отдельный общий обход при каждом
     * уведомлении для каждого видимого ID.
     * </NO-COMMIT> */
    this.startObserverStructureTracking();
    return () => {
      /* <NO-COMMIT>
       * Убираем и подписку на данные блока, и его участие в ветвях предков.
       * После последнего слушателя снимаем также проверку внешних ID, иначе
       * будущий Undo через структуру мог бы снова вызвать снятую подписку.
       * </NO-COMMIT> */
      unsubscribeRecord();
      this.untrackObserverAncestors(observer);
      this.outsideBlockObservers.delete(observer);
      if (this.blockObservers.delete(observer) && this.blockObservers.size === 0) {
        this.stopObserverStructureTracking();
      }
    };
  }

  /* <NO-COMMIT>
   * Общий канал замечает вход блока, который прежде лежал снаружи и не имел
   * пути внутри панели. Уход уже видимой ветви можно обнаружить точнее по
   * списку детей её прежнего предка.
   * </NO-COMMIT> */
  /**
   * Installs the shared hierarchy subscriptions used by all keyed block observers.
   *
   * Shared ancestor-node channels reconcile removed branches directly. The global
   * structure channel checks only absent or outside observers and boundary visibility,
   * without walking every mounted observer.
   *
   * @returns No value after the subscriptions are installed or confirmed active.
   */
  private startObserverStructureTracking(): void {
    if (this.unsubscribeObserverStructure) {
      return;
    }
    /* <NO-COMMIT>
     * Запоминаем, видит ли внешний редактор корень этой панели до первой
     * правки. Сравнение после транзакции обнаружит как потерю корня, так и его
     * возврат при Undo.
     * </NO-COMMIT> */
    this.observerBoundaryPresent = this.isObserverBoundaryPresent();
    this.unsubscribeObserverStructure = super.subscribeStructure(() => {
      const boundaryPresent = this.isObserverBoundaryPresent();
      const boundaryChanged = boundaryPresent !== this.observerBoundaryPresent;
      this.observerBoundaryPresent = boundaryPresent;
      /* <NO-COMMIT>
       * Если из внешней панели ушла внутренняя граница, перечитываем даже
       * неизменившихся потомков. При вставке в соседнее хранилище прежняя
       * граница на месте: обходить видимые строки страницы не требуется.
       * </NO-COMMIT> */
      if (boundaryChanged) {
        this.reconcileObservers(this.blockObservers, true);
      } else {
        this.reconcileObservers(this.outsideBlockObservers, false);
      }
    });
  }

  /* <NO-COMMIT>
   * Здесь проверяем членство в области, а не ревизию текста. При обычном
   * переносе набор ограничен потомками ушедшей ветви или ранее внешними ID, и
   * правка соседнего блока не требует опроса всей панели.
   * </NO-COMMIT> */
  /**
   * Rechecks membership for a stable snapshot of the supplied observers.
   *
   * @param observers - Observers whose membership may have changed.
   * @param refreshAncestors - Whether present observers may have moved to another ancestor chain.
   * @returns No value after changed memberships have synchronously notified their listeners.
   */
  private reconcileObservers(
    observers: ReadonlySet<PanelBlockObserver>,
    refreshAncestors: boolean,
  ): void {
    if (observers.size === 0) {
      return;
    }
    /* <NO-COMMIT>
     * Снимок набора позволяет слушателю менять подписки во время обхода.
     * Повторно проверяем каждую запись в живом наборе, иначе второй слушатель
     * мог бы получить событие уже после отписки из первого.
     * </NO-COMMIT> */
    [...observers].forEach((observer) => {
      if (!this.blockObservers.has(observer)) {
        return;
      }
      const next = this.hasBlock(observer.id);
      if (next === observer.present) {
        /* <NO-COMMIT>
         * При переносе между группами внутри той же панели блок остаётся
         * видимым. Обновляем путь без сигнала об исчезновении, чтобы следующий
         * перенос новой группы наружу всё же дошёл до её потомка.
         * </NO-COMMIT> */
        if (next && refreshAncestors) {
          this.untrackObserverAncestors(observer);
          this.trackObserverAncestors(observer);
        }
        return;
      }
      /* <NO-COMMIT>
       * До вызова слушателя уже должно быть известно новое членство и
       * установлен новый путь. Слушатель вправе синхронно отписаться, в том
       * числе от только что построенной цепочки.
       * </NO-COMMIT> */
      this.setObserverPresence(observer, next);
      observer.listener();
    });
  }

  /* <NO-COMMIT>
   * Видимый блок наблюдаем по предкам, а вышедший переносим в набор ожидания
   * входа. За счёт этого Undo переноса снова обнаружит блок, даже если его
   * собственный текст не менялся.
   * </NO-COMMIT> */
  /**
   * Updates one observer's membership and its participation in global entry checks.
   *
   * @param observer - Observer whose last known membership changed or was confirmed.
   * @param present - Whether its block is currently inside this panel.
   * @returns No value after both membership stores agree.
   */
  private setObserverPresence(observer: PanelBlockObserver, present: boolean): void {
    if (observer.present === present) {
      return;
    }
    /* <NO-COMMIT>
     * Сначала снимаем прежний путь из сохранённого индекса. После смены
     * родителя текущие данные документа описывают уже другую цепочку.
     * </NO-COMMIT> */
    this.untrackObserverAncestors(observer);
    observer.present = present;
    if (present) {
      this.outsideBlockObservers.delete(observer);
      this.trackObserverAncestors(observer);
    } else {
      this.outsideBlockObservers.add(observer);
    }
  }

  /* <NO-COMMIT>
   * Обходим реальную цепочку родителей до границы. Если переместят не
   * наблюдаемую строку, а предка её родителя, исчезновение соответствующей
   * ветви всё равно приведёт к проверке строки.
   * </NO-COMMIT> */
  /**
   * Tracks direct-child removals along one present observer's scoped ancestor chain.
   *
   * @param observer - Present observer whose current ancestors should be indexed.
   * @returns No value after every ancestor up to the fixed boundary is shared and indexed.
   */
  private trackObserverAncestors(observer: PanelBlockObserver): void {
    /* <NO-COMMIT>
     * Для панели всего документа перенос между родителями не меняет область. У
     * включённого в панель корня также нет внутреннего предка, а удаление и
     * Undo самого корня по-прежнему видны по подписке.
     * </NO-COMMIT> */
    if (this.rootBlockId === null || observer.id === this.rootBlockId) {
      return;
    }
    const blocks = this.editor.getDocument().blocks;
    let childId = observer.id;
    let ancestorId = blocks.getParentId(childId);
    while (ancestorId !== null && ancestorId !== undefined) {
      this.addAncestorObserver(ancestorId, childId, observer);
      /* <NO-COMMIT>
       * Выше корня принадлежность определяется видимостью границы во внешней
       * панели. Так внутренняя подписка не привязывает каждого потомка ко всем
       * узлам внешнего редактора.
       * </NO-COMMIT> */
      if (ancestorId === this.rootBlockId) {
        return;
      }
      childId = ancestorId;
      ancestorId = blocks.getParentId(ancestorId);
    }
  }

  /* <NO-COMMIT>
   * Строки, чей путь проходит через одного предка, делят подписку на его
   * запись. ID ребёнка отличает затронутую ветвь от остальных, когда у предка
   * меняется список детей.
   * </NO-COMMIT> */
  /**
   * Adds one observer below an ancestor branch, sharing the ancestor's node subscription.
   *
   * @param ancestorId - Ancestor whose direct child list can detach the observer's branch.
   * @param childId - Direct child leading from that ancestor to the observer.
   * @param observer - Present observer indexed below the branch.
   * @returns No value after the shared branch index contains the observer.
   */
  private addAncestorObserver(
    ancestorId: string,
    childId: string,
    observer: PanelBlockObserver,
  ): void {
    let tracked = this.ancestorObservers.get(ancestorId);
    if (!tracked) {
      const branches = new Map<string, Set<PanelBlockObserver>>();
      tracked = {
        branches,
        /* <NO-COMMIT>
         * Запоминаем непосредственных детей модели. После переноса группы
         * именно прежний список подскажет, какая ветвь исчезла, хотя её ребёнок
         * уже числится в другом месте.
         * </NO-COMMIT> */
        childIds: this.editor.getDocument().blocks.getChildIds(ancestorId),
        /* <NO-COMMIT>
         * Для границы важны изменения списка детей предка. Подписка на его узел
         * не вызывает переобход всей цепочки при каждом вводе текста в глубине
         * заметки.
         * </NO-COMMIT> */
        unsubscribe: super.subscribeBlockNode(ancestorId, () => {
          this.recordRemovedObserverBranches(ancestorId);
        }),
      };
      this.ancestorObservers.set(ancestorId, tracked);
    }
    let branch = tracked.branches.get(childId);
    if (!branch) {
      branch = new Set();
      tracked.branches.set(childId, branch);
    }
    /* <NO-COMMIT>
     * Индекс по ребёнку находит слушателей ушедшей ветви. Обратная запись у
     * подписчика позволяет снять его со старого пути после переноса и оставить
     * остальных подписанными.
     * </NO-COMMIT> */
    branch.add(observer);
    observer.ancestors.set(ancestorId, childId);
  }

  /* <NO-COMMIT>
   * Исчезновение непосредственного ребёнка может означать выход всех
   * наблюдателей его поддерева. Новая строка рядом или перестановка детей при
   * том же составе такого выхода не создают.
   * </NO-COMMIT> */
  /**
   * Reconciles observers below direct children removed from one tracked ancestor.
   *
   * @param ancestorId - Ancestor whose node notification indicates a possible child-list change.
   * @returns No value after its child snapshot and affected memberships are current.
   */
  private recordRemovedObserverBranches(ancestorId: string): void {
    const tracked = this.ancestorObservers.get(ancestorId);
    if (!tracked) {
      return;
    }
    const next = this.editor.getDocument().blocks.getChildIds(ancestorId);
    const nextIds = new Set(next);
    const affected = new Set<PanelBlockObserver>();
    /* <NO-COMMIT>
     * Из прежних ветвей выбираем только исчезнувшие. Если ветвь нашлась среди
     * новых детей на другой позиции, чтение доступности всех её потомков было
     * бы лишним.
     * </NO-COMMIT> */
    tracked.childIds.forEach((childId) => {
      if (!nextIds.has(childId)) {
        tracked.branches.get(childId)?.forEach((observer) => {
          affected.add(observer);
        });
      }
    });
    /* <NO-COMMIT>
     * Следующее изменение может начаться из самого слушателя. Устанавливаем
     * новый список детей заранее, чтобы при таком входе не принять уже
     * обработанный уход ветви за ещё один.
     * </NO-COMMIT> */
    tracked.childIds = next;
    this.reconcileObservers(affected, true);
  }

  /* <NO-COMMIT>
   * Для отписки используем путь, запомненный до изменения. Даже если группу
   * удалили из документа целиком, можно освободить её наблюдателей без обхода
   * уже исчезнувшего дерева.
   * </NO-COMMIT> */
  /**
   * Removes one observer from every shared ancestor branch it currently uses.
   *
   * @param observer - Observer whose prior ancestry is no longer needed.
   * @returns No value after empty branches and ancestor subscriptions are released.
   */
  private untrackObserverAncestors(observer: PanelBlockObserver): void {
    observer.ancestors.forEach((childId, ancestorId) => {
      const tracked = this.ancestorObservers.get(ancestorId);
      const branch = tracked?.branches.get(childId);
      branch?.delete(observer);
      if (branch?.size === 0) {
        tracked?.branches.delete(childId);
      }
      /* <NO-COMMIT>
       * Пока у предка остаётся хоть одна наблюдаемая ветвь, сохраняем его
       * канал. Как только исчезнет последняя, удаляем и подписку на модель, и
       * запись этого предка из карты панели.
       * </NO-COMMIT> */
      if (tracked?.branches.size === 0) {
        tracked.unsubscribe();
        this.ancestorObservers.delete(ancestorId);
      }
    });
    observer.ancestors.clear();
  }

  /* <NO-COMMIT>
   * Внутреннему редактору важна видимость его корня через внешнюю панель.
   * Например, вынос контейнера с этим корнем оставляет корень в модели, но
   * лишает внутреннюю панель доступа сразу ко всем его детям.
   * </NO-COMMIT> */
  /**
   * Checks whether this panel's fixed boundary remains visible through its source editor.
   *
   * @returns True for a document-wide panel or a currently visible fixed boundary.
   */
  private isObserverBoundaryPresent(): boolean {
    return this.rootBlockId === null || this.editor.blocks.hasBlock(this.rootBlockId);
  }

  /* <NO-COMMIT>
   * Пока слушателей нет, корень может исчезнуть или вернуться. Следующая
   * подписка возьмёт видимость заново, без сравнения с состоянием прежнего
   * набора слушателей.
   * </NO-COMMIT> */
  /**
   * Removes shared hierarchy subscriptions when the panel has no keyed observers.
   *
   * @returns No value after the shared subscription and boundary state are cleared.
   */
  private stopObserverStructureTracking(): void {
    this.unsubscribeObserverStructure?.();
    this.unsubscribeObserverStructure = undefined;
    this.observerBoundaryPresent = true;
  }
  /**
   * Guards block access and optionally disallows structural changes to a protected panel root.
   *
   * @param id - Stable block ID that must belong to this panel.
   * @param structural - Whether to reject structural changes to a protected panel root; defaults to false.
   * @throws If the block is outside the panel or a structural operation targets the panel root.
   */
  private require(id: string, structural = false): void {
    if (!this.hasBlock(id)) {
      throw new Error(`Block ${id} not found in panel`);
    }
    if (structural && !this.canRemove(id)) {
      throw new Error(`Panel root ${id} is protected`);
    }
  }
  /**
   * Converts a panel-local insertion destination to document coordinates after checking parent and anchor membership.
   *
   * @param destination - Panel-local parent or root and optional insertion anchor.
   * @returns Validated document insertion destination.
   * @throws If the destination is malformed, its parent is missing or outside the panel, or its anchor belongs to another parent.
   */
  private destination(destination: BlockDestination): BlockDestination {
    const resolved = this.resolveDestination(destination);
    if (typeof resolved === "string") {
      throw new Error(resolved);
    }
    return resolved;
  }

  /**
   * Resolves one level of panel-relative placement for both move checks and writes.
   *
   * A nested panel passes its result to its source panel for the next boundary check.
   *
   * @param destination - The local parent and optional sibling insertion anchor.
   * @returns The source editor's placement, or the reason the placement is inaccessible.
   */
  private resolveDestination(destination: BlockDestination): BlockDestination | string {
    if (destination.parentId !== null && typeof destination.parentId !== "string") {
      return "Panel destination requires parentId: null or a parent ID";
    }
    const parentId = destination.parentId === null ? this.rootBlockId : destination.parentId;
    const sourceRoot = this.isSourceRoot() && parentId === this.rootBlockId;
    if (parentId !== null) {
      if (parentId === this.rootBlockId) {
        if (
          !(sourceRoot
            ? this.editor.getDocument().blocks.hasBlock(parentId)
            : this.editor.blocks.hasBlock(parentId))
        ) {
          return `Panel root ${parentId} not found`;
        }
      } else if (!this.hasBlock(parentId)) {
        return `Block ${parentId} not found in panel`;
      }
    }
    if (destination.beforeId !== undefined) {
      if (!this.hasBlock(destination.beforeId)) {
        return `Block ${destination.beforeId} not found in panel`;
      }
      const sourceParent = this.editor.blocks.getParentId(destination.beforeId);
      if (sourceParent !== parentId && !(sourceRoot && sourceParent === null)) {
        return "Insertion anchor belongs to another parent";
      }
    }
    return { parentId: sourceRoot ? null : parentId, beforeId: destination.beforeId };
  }

  /**
   * Checks whether this panel uses its source panel's block root.
   *
   * @returns True when that root is already represented by the source panel.
   */
  private isSourceRoot(): boolean {
    return (
      this.rootBlockId !== null &&
      this.editor.blocks instanceof PanelBlocks &&
      this.rootBlockId === this.editor.blocks.rootBlockId
    );
  }
}
