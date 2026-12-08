import type { BlockChildPlacement } from "../components/block-layout/block-item-context";
import { BlockNode } from "../components/block-layout/block-node";
import { BlockRootPlacementContext } from "./block-root-placements";
import { useCallback, useContext, useSyncExternalStore, memo } from "react";
import { useBlockEditorController } from "../hooks/use-block-editor-controller";
import { BlockDropItem } from "./block-drop-item";

/** One displayed root, which need not share a parent with other displayed roots. */
export interface BlockRootNodeProps {
  readonly blockId: string;
}

/**
 * Observes actual sibling order for a projected root and declares its boundaries.
 *
 * Hidden neighbors retain their canonical IDs. Document roots borrow one shared
 * occurrence subscription; projected children observe only their actual parent.
 * The view owns those subscriptions and their cleanup;
 * unmounting a virtual root removes its regions without creating spacer targets.
 *
 * @param props - Stable identity of the displayed subtree.
 * @param props.blockId - Root whose actual parent supplies insertion neighbors.
 * @returns One addressed subtree with live ordinary outline boundaries.
 */
export const BlockRootNode = memo(function BlockRootNode({ blockId }: BlockRootNodeProps) {
  const placement = useBlockRootPlacement(blockId);
  if (!placement) {
    return <BlockNode blockId={blockId} />;
  }
  return <BlockRootNodeView {...placement} />;
});

/**
 * Retains a root's mounted regions and node when other roots change their order.
 *
 * Primitive neighbor fields are compared by React.memo, independently of the
 * occurrence's root-map identity. Only changed placements render new regions.
 *
 * @param props - Real root placement supplied by the shared occurrence snapshot.
 * @param props.blockId - The single node rendered inside these insertion regions.
 * @returns One canonical node surrounded by ordinary outline boundaries.
 */
const BlockRootNodeView = memo(function BlockRootNodeView(props: BlockChildPlacement) {
  return (
    <BlockDropItem placement={props} axis="vertical" outline>
      <BlockNode blockId={props.blockId} />
    </BlockDropItem>
  );
});

/* <NO-COMMIT>
 * Ребёнок контейнера может быть верхней строкой представления. Чтобы перетащить
 * блок рядом с ним, нужны соседи его настоящего родителя, включая строки,
 * которых в текущем представлении не видно.
 * </NO-COMMIT> */
/**
 * Observes the actual neighbors of a displayed root without requiring its DOM node.
 *
 * Document roots and projected siblings borrow the shared occurrence store. Each
 * canonical parent has one child-order subscription. React releases subscriptions
 * on identity changes and unmount; unchanged placement snapshots retain identity.
 *
 * Undefined identity disables addressed reads and subscriptions while retaining hook order.
 *
 * @param blockId - Existing displayed root, including a virtualized root; undefined for an empty trailing host.
 * @returns Canonical placement, or undefined for an empty identity or a block absent from its parent's children.
 * @throws If outside an editor or delegated adapter reads fail.
 */
export function useBlockRootPlacement(
  blockId: string | undefined,
): BlockChildPlacement | undefined {
  const { blocks } = useBlockEditorController().adapter;
  const parentId = blockId === undefined ? null : (blocks.getParentId(blockId) ?? null);
  const roots = useContext(BlockRootPlacementContext);
  const subscribe = useCallback(
    (listener: () => void) => {
      /* <NO-COMMIT>
       * У пустой зоны после списка нет блока и нет соседей. Сохраняем порядок
       * вызовов хуков, но для такой зоны не открываем подписку на весь список
       * корней.
       * </NO-COMMIT> */
      if (blockId === undefined) {
        return () => {};
      }
      /* <NO-COMMIT>
       * Используем родителя как адрес общего списка, а ID строки — как адрес её
       * собственных соседей. После локальной перестановки соседняя строка
       * обновится, даже если её собственный узел не менялся.
       * </NO-COMMIT> */
      return roots?.subscribe(parentId, blockId, listener) ?? (() => {});
    },
    /* <NO-COMMIT>
     * После переноса из контейнера в корень документа ID строки прежний, но
     * соседей теперь задаёт другой список. Зависимость от parentId переводит
     * подписку со старого родителя на корни.
     * </NO-COMMIT> */
    [parentId, roots, blockId],
  );
  /* <NO-COMMIT>
   * Когда React перечитывает строку, нужно одно обращение к карте её родителя.
   * Отдельный линейный поиск соседей каждой строкой привёл бы к повторным
   * обходам одного и того же большого списка.
   * </NO-COMMIT> */
  const read = useCallback(
    () => (blockId === undefined ? undefined : roots?.get(parentId, blockId)),
    [parentId, roots, blockId],
  );
  /* <NO-COMMIT>
   * React сравнивает ссылку на размещение. Если порядок изменился далеко от
   * этой строки и оба её соседа прежние, хранилище вернёт тот же объект и
   * строке не потребуется обновление.
   * </NO-COMMIT> */
  return useSyncExternalStore(subscribe, read, read);
}
