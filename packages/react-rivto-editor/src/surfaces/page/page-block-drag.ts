import { createStructuralSelection } from "@chulane/rivto";
import {
  BlockDragRouter,
  type BlockDragAdapter,
  type BlockDragPreviewRow,
  type BlockDropDestination,
  type BlockDragTargetScope,
  type BlockDropTargetsApi,
  type ResolvedBlockDropTarget,
} from "@chulane/rivto-page";
import type { BlockDragOperations } from "../../extensions/block-drag/block-drag-operations";
import { transferBlocksBetweenDocuments } from "../../block-transfer/cross-document-block-transfer";
import { crossDocumentPageRootControllers } from "../../extensions/block-drag/cross-document/target";
import type { CrossDocumentPageRootController } from "../../extensions/block-drag/types";
import { PageDragOccurrence } from "./page-drag-occurrence";
import { dispatchBlockSurfaceDrop } from "../block-surface-drop";

/** One borrowed child-ID list in a bounded preview traversal; no descendants are copied. */
interface PagePreviewCursor {
  readonly ids: readonly string[];
  readonly depth: number;
  index: number;
}

/** Validated translation into the existing grouped command's anchor syntax. */
interface PageBlockMove {
  readonly targetId: string | null;
  readonly receiver: BlockDragOperations;
  readonly position: "before" | "after" | "inside";
  /** Whether the receiver shows the source's document, as the same model or a declared replica. */
  readonly sameDocument: boolean;
}

/** Validates live Page destinations against panel access and host movement rules. */
export class PageBlockDrag implements BlockDragAdapter {
  private occurrence: PageDragOccurrence | undefined;
  private router: BlockDragRouter<CrossDocumentPageRootController> | undefined;
  /**
   * Borrows the panel's model boundary without storing selection or attaching input.
   *
   * @param panel - Source occurrence and bounded grouped commands.
   * @param documentIdentity - Host-declared logical document shown by this panel. A
   * receiving attachment declaring the same value is a replica of this document even
   * when its model object differs; undefined compares model objects only.
   */
  constructor(
    private readonly panel: BlockDragOperations,
    private readonly documentIdentity?: string,
  ) {}

  /**
   * Offers an unclaimed release to a surface in this occurrence and reports acceptance.
   *
   * The selected surface handler may move blocks and create elements before this
   * method returns. No handler is called after this occurrence is detached.
   *
   * @param ids - Captured source roots from the active drag gesture.
   * @param x - Release client X coordinate in CSS pixels.
   * @param y - Release client Y coordinate in CSS pixels.
   * @returns The surface handler's result, or false when the occurrence is detached or no surface accepts the release.
   * @throws Propagates hit-testing or surface handler failures.
   */
  dropOutsideTargets(ids: readonly string[], x: number, y: number): boolean {
    return this.occurrence ? dispatchBlockSurfaceDrop(this.occurrence.root, ids, x, y) : false;
  }

  /**
   * Registers one receiving Page attachment shared by both surface implementations.
   *
   * @param root - Mounted occurrence root; registration identity survives only this attachment.
   * @param targets - Local canonical geometry, borrowed without another input installation.
   * @returns Disposer releasing this exact registry entry and foreign feedback.
   * @throws If already attached or registration cleanup fails.
   */
  attach(root: HTMLElement, targets: Pick<BlockDropTargetsApi, "resolve">): () => void {
    if (this.occurrence) {
      throw new Error("Page drag is already attached");
    }
    const occurrence = new PageDragOccurrence(this.panel, root, targets, this.documentIdentity);
    this.occurrence = occurrence;
    this.router = new BlockDragRouter(root, crossDocumentPageRootControllers, targets, this);
    return () => {
      if (this.occurrence === occurrence) {
        this.occurrence = undefined;
        this.router = undefined;
      }
      occurrence.destroy();
    };
  }

  /**
   * Routes one native hit through the shared Page and Edgeless receiving registry.
   *
   * @param x - Viewport pointer X in CSS pixels.
   * @param y - Viewport pointer Y in CSS pixels.
   * @param excluded - Captured roots in the source model, including unmounted selection.
   * @param nativeHit - Element under the current pointer; otherwise geometry is refreshed once.
   * @returns Local or scoped foreign target, or undefined outside a registered destination.
   */
  resolve(
    x: number,
    y: number,
    excluded: ReadonlySet<string>,
    nativeHit?: Element,
  ): ResolvedBlockDropTarget | undefined {
    const ids = [...excluded];
    return this.router?.resolve(x, y, excluded, nativeHit, (destination) =>
      this.canMove(ids, destination),
    );
  }

  /**
   * Converts a foreign host's accepted placement into canonical Page geometry.
   *
   * Source snapshots and document identity stay in the host. Both writing pages
   * and canvas receivers supply the same canonical Page geometry. A receiver that
   * shares this document, including a replica with the same declared identity,
   * excludes the moving roots from its neighbors; another document receives no
   * exclusions because its blocks are unrelated to the captured sources.
   *
   * @param receiver - Current registered receiving host.
   * @param x - Viewport X in CSS pixels.
   * @param y - Viewport Y in CSS pixels.
   * @param excluded - Captured source model roots.
   * @param hit - Current element under the pointer supplied by Page routing.
   * @returns Accepted geometry, or undefined when the receiving host rejects the drop.
   * @throws Propagates source reads, receiving policy, and DOM lookup failures.
   */
  resolveForeign(
    receiver: CrossDocumentPageRootController,
    x: number,
    y: number,
    excluded: ReadonlySet<string>,
    hit: Element | undefined,
  ): ResolvedBlockDropTarget | undefined {
    const sources = [...excluded].flatMap((id) => {
      const block = this.panel.blocks.getBlock(id);
      return block ? [block] : [];
    });
    const placement = receiver.resolvePlacement(
      x,
      y,
      sources,
      this.sharesDocument(receiver) ? excluded : new Set(),
      hit,
    );
    return placement ?? undefined;
  }

  /**
   * Reads only a prefix of visible nodes for the gesture's detached text preview.
   *
   * Traversal retains child-ID lists rather than copying or flattening subtrees.
   * Missing nodes consume the read budget; collapsed or behavior-hidden children
   * are skipped. Content is truncated before returning and no omitted nodes are counted.
   *
   * @param ids - Captured roots in selection order, independent of DOM mounting.
   * @param limit - Positive integer node-read budget; invalid values return no rows.
   * @returns At most limit inert text rows with relative depth; no subscriptions are created.
   * @throws Delegated model and child-visibility failures propagate to gesture cancellation.
   */
  getPreview(ids: readonly string[], limit: number): readonly BlockDragPreviewRow[] {
    if (!Number.isSafeInteger(limit) || limit <= 0) {
      return [];
    }
    const rows: BlockDragPreviewRow[] = [];
    const stack: PagePreviewCursor[] = [{ ids, depth: 0, index: 0 }];
    let reads = 0;
    while (stack.length && reads < limit) {
      const cursor = stack[stack.length - 1]!;
      const id = cursor.ids[cursor.index++];
      if (id === undefined) {
        stack.pop();
        continue;
      }
      reads += 1;
      const node = this.panel.blocks.getBlockNode(id);
      if (!node) {
        continue;
      }
      rows.push({ text: (node.content || node.type).slice(0, 240), depth: cursor.depth });
      if (
        reads < limit &&
        node.childIds.length &&
        this.panel.editor.blockBehaviors.childrenVisible(node)
      ) {
        stack.push({ ids: node.childIds, depth: cursor.depth + 1, index: 0 });
      }
    }
    return rows;
  }

  /**
   * Checks current sources, destination adjacency, panel boundaries and semantic policy.
   *
   * @param ids - Captured roots, including roots outside the mounted viewport.
   * @param destination - Actual parent and insertion neighbors, never display-root IDs.
   * @param scope - Foreign receiving attachment; omitted for the source occurrence.
   * @returns Whether a current command destination exists and host policy permits it.
   */
  canMove(
    ids: readonly string[],
    destination: BlockDropDestination,
    scope?: BlockDragTargetScope,
  ): boolean {
    return this.resolveMove(ids, destination, scope) !== undefined;
  }

  /**
   * Revalidates the destination and commits the group through the panel command.
   *
   * Core canonicalizes source order, excludes selected descendants and validates
   * the complete group before writing. Selection is published only after success.
   * Another panel of the same model moves through the source document. A replica
   * with the same declared identity moves through the receiving model, which was
   * validated above; block IDs are preserved, the change is one undo item in the
   * receiving view's history, and the host's synchronization updates the source.
   * Only a different document uses cross-document transfer.
   *
   * @param ids - Captured source identities; sources must still belong to this panel.
   * @param destination - Current canonical destination to validate again.
   * @param scope - Foreign receiving attachment whose registration must remain current.
   * @returns False for a stale or forbidden destination; true after the move.
   * @throws Propagates model validation and transaction failures without publishing selection.
   */
  moveBlocks(
    ids: readonly string[],
    destination: BlockDropDestination,
    scope?: BlockDragTargetScope,
  ): boolean {
    const move = this.resolveMove(ids, destination, scope);
    if (!move) {
      return false;
    }
    const receiver = move.receiver;
    if (receiver === this.panel) {
      this.panel.blocks.moveBlocks(ids, move.targetId, move.position);
    } else if (receiver.document.getDocument() === this.panel.document.getDocument()) {
      this.panel.document.blocks.moveBlocks([...ids], move.targetId, move.position);
    } else if (move.sameDocument) {
      receiver.document.blocks.moveBlocks([...ids], move.targetId, move.position);
    } else {
      transferBlocksBetweenDocuments(this.panel, receiver, ids, move);
    }
    if (receiver !== this.panel) {
      this.panel.selection.clear();
    }
    const selected = new Set(ids);
    const siblings =
      destination.parentId === null
        ? receiver.blocks.getRootIds()
        : receiver.document.blocks.getChildIds(destination.parentId);
    receiver.selection.set(createStructuralSelection(siblings.filter((id) => selected.has(id))));
    return true;
  }

  /**
   * Reads addressed sources and the receiving sibling list before choosing an anchor.
   *
   * Null parents denote real document roots. A bounded panel cannot escape its
   * hidden root. Selected roots are removed from neighbor checks, matching the
   * list that will remain after their removal. Destination reads do not scan the
   * document recursively. Cross-document moves additionally check every captured
   * source subtree identity for collisions in the receiving document. A replica with
   * the same declared identity is validated as the same document against its own
   * hierarchy, including own-selection and ancestor rejection, and must already
   * contain every captured root.
   *
   * @param ids - Sources to validate without mutation.
   * @param destination - Canonical Page destination.
   * @param scope - Receiving attachment identity, or undefined for local movement.
   * @returns Command translation, or undefined for invalid and anchorless no-op moves.
   */
  private resolveMove(
    ids: readonly string[],
    destination: BlockDropDestination,
    scope?: BlockDragTargetScope,
  ): PageBlockMove | undefined {
    const entry = scope && crossDocumentPageRootControllers.get(scope.root);
    if (scope && (entry !== scope || !scope.root.isConnected)) {
      return;
    }
    const receiver = entry?.reactPanel ?? this.panel;
    const sameDocument = !entry || this.sharesDocument(entry);
    const { blocks, rootBlockId } = receiver;
    if (!ids.length || ids.some((id) => !this.panel.blocks.canRemove(id))) {
      return;
    }
    const parent = destination.parentId;
    if (
      parent === null
        ? rootBlockId !== undefined
        : parent !== rootBlockId && !blocks.hasBlock(parent)
    ) {
      return;
    }
    const selected = new Set(sameDocument ? ids : []);
    for (
      let ancestor = parent;
      ancestor !== null;
      ancestor = receiver.document.blocks.getParentId(ancestor) ?? null
    ) {
      if (selected.has(ancestor)) {
        return;
      }
    }
    const siblings = (
      parent === null ? blocks.getRootIds() : receiver.document.blocks.getChildIds(parent)
    ).filter((id) => !selected.has(id));
    if (destination.kind === "between") {
      // Siblings may change during the drag. Both neighbors must still bound the captured gap.
      const index =
        destination.previousId === null ? 0 : siblings.indexOf(destination.previousId) + 1;
      if (
        (destination.previousId !== null && index === 0) ||
        (siblings[index] ?? null) !== destination.nextId
      ) {
        return undefined;
      }
    }
    const sources = ids.flatMap((id) => {
      const block = this.panel.blocks.getBlock(id);
      return block ? [block] : [];
    });
    const beforeId = destination.kind === "between" ? (destination.nextId ?? undefined) : undefined;
    if (sources.length !== ids.length) {
      return undefined;
    }
    // A cross-document drop preserves descendant IDs. Reject collisions before showing feedback.
    if (!sameDocument) {
      const pending = [...sources];
      while (pending.length) {
        const block = pending.pop()!;
        if (receiver.document.blocks.hasBlock(block.id)) {
          return undefined;
        }
        for (const child of block.children) {
          pending.push(child);
        }
      }
    } else if (entry && ids.some((id) => !receiver.document.blocks.hasBlock(id))) {
      // A replica that has not yet received a source cannot move it in place.
      return undefined;
    }
    if (
      !receiver.editor.blocks.canMove({
        sources,
        destination: { parentId: parent, beforeId },
      })
    ) {
      return;
    }
    if (beforeId) {
      return { targetId: beforeId, position: "before", receiver, sameDocument };
    }
    if (parent !== null) {
      return { targetId: parent, position: "inside", receiver, sameDocument };
    }
    const last = siblings.at(-1);
    if (last) {
      return { targetId: last, position: "after", receiver, sameDocument };
    }
    return sameDocument ? undefined : { targetId: null, position: "after", receiver, sameDocument };
  }

  /**
   * Decides whether a receiving attachment shows the same logical document as this source.
   *
   * The same document model object always qualifies. Different model objects qualify
   * only when both sides declare the same host identity; a missing identity on either
   * side keeps cross-document semantics.
   *
   * @param receiver - Registered receiving attachment and its declared identity.
   * @returns True for the same model or a declared replica; false for another document.
   */
  private sharesDocument(
    receiver: Pick<CrossDocumentPageRootController, "reactPanel" | "documentIdentity">,
  ): boolean {
    if (receiver.reactPanel.document.getDocument() === this.panel.document.getDocument()) {
      return true;
    }
    return (
      this.documentIdentity !== undefined && receiver.documentIdentity === this.documentIdentity
    );
  }
}
