/**
 * Editor interaction contracts and operations. Browser editing context is separate from core whole-block selection; document mutations use core managers.
 */
import { useIsInSideColumn } from "@chulane/rivto-page";
import { createPortal } from "react-dom";
import { PageAddBlockButton } from "./components/page-add-block-button";
import { PAGE_END_SLOT_SELECTOR } from "../../../../constants";
import { useEditorRoot, useRootBlockIds } from "../../../../hooks";
import type { TrailingBlockProps } from "./types";

export type { TrailingBlockProps } from "./types";

const TRAILING_BLOCK_CLASS = "page-trailing-block";

/**
 * Mounts page-end controls that create every writing block up to the activated row.
 *
 * A side column only offers a way to restart an empty note. The page owns
 * the slot and determines whether the current panel permits end insertion.
 *
 * @param props - Trailing controls configured by the editor extension.
 * @param props.count - Number of insertion rows after the visible roots.
 * @returns A portal into the Page ending slot, or null when the surface omits it.
 * The portal displays no controls in a populated side column.
 * @throws Outside an editor panel.
 */
export function TrailingBlock({ count }: TrailingBlockProps) {
  const { element: root } = useEditorRoot();
  const isInSideColumn = useIsInSideColumn();
  // A nested panel may have its own slot earlier in DOM order.
  const slot = root?.querySelector<HTMLElement>(`:scope > ${PAGE_END_SLOT_SELECTOR}`);
  if (!slot) {
    return null;
  }

  if (isInSideColumn) {
    return createPortal(<EmptySideColumnAddBlockButton />, slot);
  }

  return createPortal(
    Array.from({ length: count }, (_, index) => (
      <PageAddBlockButton
        key={index}
        count={index + 1}
        className={`${TRAILING_BLOCK_CLASS} my-1 box-border flex h-(--rivto-default-block-height) w-full cursor-text items-center justify-start gap-1 rounded border-0 bg-transparent px-2 py-0 text-left [font:inherit] leading-normal text-transparent transition-colors outline-none hover:bg-primary/5 hover:text-primary focus-visible:bg-primary/5 focus-visible:text-primary focus-visible:ring-2 focus-visible:ring-ring [&_svg]:size-3.5`}
      />
    )),
    slot,
  );
}

/**
 * Observes the side panel's roots so removing its last block restores the add button.
 *
 * Keeping this subscription inside the side control avoids subscribing every
 * document's trailing rows to changes in the root list.
 *
 * @returns One insertion button while the panel is empty, otherwise null.
 * @throws Outside an editor panel.
 */
function EmptySideColumnAddBlockButton() {
  const rootIds = useRootBlockIds();
  if (rootIds.length > 0) {
    return null;
  }
  return <PageAddBlockButton className="w-full text-muted-foreground" />;
}
