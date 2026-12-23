import { PlusIcon } from "lucide-react";
import { focusCaret } from "../../../../../block-behaviors/utils/focus-ops";
import { editorControlProps } from "../../../../../constants";
import { useReactPanel } from "../../../../../hooks/editor/use-react-panel";
import { Button } from "../../../../../components/ui/button";

/** One insertion control in a page's trailing rows or an empty inline editor. */
type PageAddBlockButtonProps = {
  /** Positive number of rows through the activated control. Defaults to one. */
  readonly count?: number;
  /** Presentation supplied by the trailing extension or empty state. */
  readonly className: string;
};

/**
 * Appends writing blocks to this panel and places the caret in the last one.
 *
 * @param props - Insertion count and appearance for one button.
 * @param props.count - Number of writing blocks to append in a single history batch.
 * @param props.className - Classes for the host's insertion control.
 * @returns A keyboard-accessible button bound to the current panel.
 * @throws Outside an editor panel or if a requested block cannot be inserted.
 */
export function PageAddBlockButton({ count = 1, className }: PageAddBlockButtonProps) {
  const panel = useReactPanel();
  /**
   * Inserts consecutive siblings within the active panel's root.
   *
   * @returns Schedules local caret restoration unless the panel has detached.
   * @throws If the writing factory or a block insertion fails.
   */
  function appendBlocks() {
    const root = panel.getRoot();
    if (!root) {
      return;
    }
    const lastId = panel.batchUpdates(() => {
      let id = panel.blocks.insertBlock(
        panel.editor.defaultWritingBlockFactory.createEmptyBlock(),
      ).id;
      for (let index = 1; index < count; index++) {
        id = panel.blocks.insertBlock(
          panel.editor.defaultWritingBlockFactory.createEmptyBlock(),
          panel.blocks.getInsertionDestinationAfter(id),
        ).id;
      }
      return id;
    });
    focusCaret(panel, root, lastId, 0);
  }

  return (
    <Button
      variant="ghost"
      {...editorControlProps}
      type="button"
      className={className}
      aria-label={count === 1 ? "Add block" : `Add ${count} blocks`}
      onClick={appendBlocks}
    >
      <PlusIcon aria-hidden="true" />
      Add block
    </Button>
  );
}
