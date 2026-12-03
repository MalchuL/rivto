import { BlockBody, BlockChildren, BlockContent, BlockRow } from "@chulane/rivto-page";
import { useLayoutEffect, useRef } from "react";
import { observeBentoPacking } from "./bento-packing";
import { BentoTileItem } from "./bento-tile";

/**
 * Composes a board header and width-aware tiles with data-only insertion edges.
 *
 * The board header participates in flow rather than covering the first tile.
 * Each item owns width and resize resources; Page alone renders its block subtree.
 * Empty boards retain the child host as a drop region, and collapse unmounts tiles.
 * Unoccupied board background beyond a 32px tile gutter appends tiles; nearby
 * gutters, native tile edges and physical seams retain their insertion actions.
 *
 * @param props - Presentation preferences supplied by the registering extension.
 * @param props.experimentalDensePacking - Whether tiles can move sideways to fill higher gaps.
 * @returns Header, body contributions and the single wrapping tile collection.
 */
export function BentoLayout({
  experimentalDensePacking,
}: {
  readonly experimentalDensePacking: boolean;
}) {
  const host = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (host.current) {
      return observeBentoPacking(host.current, experimentalDensePacking);
    }
  }, [experimentalDensePacking]);
  return (
    <>
      <BlockRow className="rivto-bento-header">
        <BlockContent />
      </BlockRow>
      <BlockBody />
      <BlockChildren
        ref={host}
        className="rivto-bento-tiles"
        targetSize={16}
        dropAxis="grid"
        dropPlacement="outline"
        item={BentoTileItem}
        controlsPlacement="inside"
        dropBackground
        dropGutterSize={32}
        dropGaps
        emptyDropTarget
      />
    </>
  );
}
