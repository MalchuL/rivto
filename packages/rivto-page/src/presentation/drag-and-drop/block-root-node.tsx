/** Render a displayed subtree with boundaries from its canonical sibling list. */
import { memo } from "react";
import type { BlockChildPlacement } from "../components/block-layout/block-item-context";
import { BlockNode } from "../components/block-layout/block-node";
import { useBlockRootPlacement } from "./block-root-placements";
import { BlockDropItem } from "./block-drop-item";

/** One displayed root, which need not share a parent with other displayed roots. */
export interface BlockRootNodeProps {
  /** Displayed block whose canonical neighbors define its insertion boundaries. */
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
 * @returns One addressed subtree with live ordinary outline boundaries when placement is available.
 * @throws If the editor context is missing or the adapter cannot read the hierarchy.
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
