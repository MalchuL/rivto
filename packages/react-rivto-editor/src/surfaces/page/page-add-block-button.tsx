import { cn } from "cn";
import { PlusIcon } from "lucide-react";
import { focusCaret } from "../../block-behaviors/utils/focus-ops";
import { Button } from "../../components/ui/button";
import { editorControlProps } from "../../constants";
import { useReactPanel } from "../../hooks/editor/use-react-panel";

/** Keep the hint readable in narrow panels and the full empty field keyboard-accessible. */
const dropZoneClassName =
  "h-auto min-h-14 w-full cursor-pointer flex-wrap gap-y-0.5 rounded-lg bg-primary/5 text-center text-[0.8125rem] leading-snug whitespace-normal transition-none hover:bg-primary/10 hover:text-foreground";

/** Presentation and insertion options for a writing panel's add control. */
export type PageAddBlockButtonProps = {
  /** Number of consecutive writing blocks to append in one history batch. Defaults to one. */
  readonly count?: number;
  /** Host styling for the button. */
  readonly className?: string;
  /** Show the empty Page's drop hint and highlight its active drop destination. */
  readonly dropZone?: boolean;
  /**
   * Checks host-owned constraints immediately before insertion.
   *
   * @returns False to ignore activation, for example if the host detached the note.
   */
  readonly canInsert?: () => boolean;
};

/**
 * Appends default writing blocks and places the caret in the last one.
 *
 * Both keyboard and pointer activation use the nearest mounted panel. Its selection
 * scheduler restores DOM focus after rendering while that selection is still current.
 *
 * @param props - Insertion count, presentation and optional host check.
 * @param props.count - Positive safe integer; defaults to a single block.
 * @param props.className - Styles for the control in its host layout.
 * @param props.dropZone - Present the button as a drop zone inside an empty Page surface.
 * @param props.canInsert - Optional check evaluated on activation before any writes.
 * @returns A keyboard-accessible button bound to this panel.
 * @throws If outside a panel, the count is invalid, or the document rejects insertion.
 */
export function PageAddBlockButton(props: PageAddBlockButtonProps) {
  const { count = 1, className, dropZone, canInsert } = props;
  const panel = useReactPanel();
  if (!Number.isSafeInteger(count) || count < 1) {
    throw new RangeError("PageAddBlockButton count must be a positive integer");
  }
  /**
   * Appends at this panel's root and keeps each subsequent block beside its predecessor.
   *
   * @returns After scheduling caret restoration, or immediately if insertion is unavailable.
   */
  function appendBlocks(): void {
    const root = panel.getRoot();
    if (!root || canInsert?.() === false) {
      return;
    }
    const lastId = panel.batchUpdates(() => {
      let id = panel.blocks.insertBlock(
        panel.editor.defaultWritingBlockFactory.createEmptyBlock(),
      ).id;
      for (let index = 1; index < count; index += 1) {
        id = panel.blocks.insertBlock(
          panel.editor.defaultWritingBlockFactory.createEmptyBlock(),
          panel.blocks.getInsertionDestinationAfter(id),
        ).id;
      }
      return id;
    });
    focusCaret(panel, root, lastId, 0);
  }
  const addLabel = count === 1 ? "Add block" : `Add ${count} blocks`;
  return (
    <Button
      {...editorControlProps}
      type="button"
      variant="ghost"
      className={cn(dropZone && dropZoneClassName, className)}
      data-page-add-drop-zone={dropZone || undefined}
      aria-label={dropZone ? undefined : addLabel}
      onClick={appendBlocks}
    >
      <PlusIcon aria-hidden="true" />
      {dropZone ? renderDropZoneLabel(count) : "Add block"}
    </Button>
  );
}

/**
 * Describes both actions on the empty panel's button.
 *
 * @param count - Number of writing blocks created by pressing the button.
 * @returns Visible text that also supplies the button's accessible name.
 */
function renderDropZoneLabel(count: number) {
  return (
    <span>
      Press to add {count === 1 ? "a block" : `${count} blocks`}
      <small className="block text-xs font-normal text-muted-foreground">
        or drop a block or file here
      </small>
    </span>
  );
}
