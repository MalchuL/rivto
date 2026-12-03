/**
 * Optional responsive Bento container for ordinary editor blocks. Width
 * preferences live in block styles; content controls height by default. Tile widths are
 * previewed from left and right edges without reflowing the wrap layout, then
 * persisted once the pointer is released. Shared tree, keyboard and drag
 * extensions retain ownership of hierarchy, Enter, selection and transactions.
 *
 * @module
 */
import type { EditorBlockInput } from "@chulane/rivto";
import type { BlockLayoutProps } from "@chulane/rivto-page";
import { BLOCK_TEXT_METADATA_KEY } from "../../../managers/selection/block-text-metadata";
import { BentoLayout } from "./bento-layout";
import { BlockModal, BlockModalButton } from "../../../blocks/block-modal/block-modal";
import { type BlockWrapperProps } from "../../../blocks/block-wrapper/block-wrapper";
import { useBlockNode, useBlockSelectionAnchor } from "../../../hooks";
import {
  CONTAINER_SUMMARY_CLASS,
  CONTAINER_SUMMARY_SELECTION_ATTRIBUTES,
  ContainerSummaryTitle,
} from "../container-summary-title";
import type { ReactEditorExtension } from "../../../managers";
import { BENTO_BLOCK_TYPE, bentoBehavior, restoreBentoSize } from "./bento-behavior";

export { BENTO_BLOCK_TYPE } from "./bento-behavior";
const SUMMARY_CLASS = "rivto-bento-summary";
const SUMMARY_STATS_CLASS = "rivto-bento-count";

/**
 * Creates an empty grid ready for pasted, typed or dragged blocks.
 *
 * @returns Portable block input.
 */
export function createBentoBlockInput(): EditorBlockInput {
  return { type: BENTO_BLOCK_TYPE, content: "" };
}

/**
 * Renders a structural selection anchor and an editable collapsed board summary.
 *
 * @param props - Container identity.
 * @param props.blockId - Stable ID of the Bento board.
 * @returns Selection anchor with statistics when collapsed; the layout separately places its tile collection.
 */
export function Bento({ blockId }: BlockLayoutProps) {
  const editing = useBlockNode(blockId);
  const attributes = useBlockSelectionAnchor(blockId);
  const block = editing.block;
  if (!block) {
    return null;
  }
  const tileCount = block.childIds.length;
  return (
    <div {...attributes} className={`${SUMMARY_CLASS} ${CONTAINER_SUMMARY_CLASS}`}>
      {block.listProps.collapsed === true && (
        <>
          <ContainerSummaryTitle blockId={blockId} name="Bento" />
          <span {...CONTAINER_SUMMARY_SELECTION_ATTRIBUTES} className={SUMMARY_STATS_CLASS}>
            {tileCount} {tileCount === 1 ? "tile" : "tiles"}
          </span>
        </>
      )}
    </div>
  );
}

/**
 * Supplies the board's modal state without adding tile sizing subscriptions.
 *
 * Page layouts own tile widths and resize controls through their explicit items;
 * the same layout supplies those controls in each Page and Edgeless occurrence.
 * Both surfaces reuse this modal boundary and render its children exactly once.
 *
 * @param props - Current host block and the already composed structural subtree.
 * @param props.block - Snapshot identifying whether this occurrence is a Bento board.
 * @param props.children - Existing Page or Edgeless subtree, including any tile controls.
 * @returns An expandable board or unchanged non-board children.
 */
function BentoModalWrapper({ block, children }: BlockWrapperProps) {
  if (block.type !== BENTO_BLOCK_TYPE) {
    return children;
  }
  return (
    <BlockModal blockId={block.id} label="Bento">
      {children}
    </BlockModal>
  );
}

/**
 * Registers optional Bento presentation and insertion in both editor surfaces.
 *
 * @param options - Presentation preferences for every Bento in this editor; not saved with blocks.
 * @param options.experimentalDensePacking - Defaults to true. Each tile in document order takes the highest available space that fits, starting at the inline-start edge on ties. Pass false to keep wrapped horizontal positions and allow only upward movement.
 * @returns Extension with reversible runtime registrations.
 */
export function bentoExtension({
  experimentalDensePacking = true,
}: { readonly experimentalDensePacking?: boolean } = {}): ReactEditorExtension {
  return {
    id: "block.bento",
    /**
     * Installs Bento sizing, conversion commands and block presentation for this editor.
     *
     * @param reactEditor - Runtime that owns the extension registrations.
     * @returns Disposer that releases those registrations in reverse installation order.
     */
    setup: (reactEditor) => {
      const disposers = [
        // Normalize detached copies before their destination-specific enter hook runs.
        // The processor does not inspect the destination parent: an ID absent from
        // this document may carry Bento overrides from a copy or another document.
        // Restore its saved dimensions first; a receiving Bento reapplies its size
        // in onChildEnter. Existing blocks keep their current placement size.
        reactEditor.extensions.registerCleanup(
          reactEditor.blocks.registerProcessor({
            id: "bento.restore-detached-width",
            priority: 0,
            /**
             * Restores the saved dimensions of a detached block before its parent applies placement sizing.
             *
             * @param block - Input being prepared for insertion or update.
             * @returns Existing input for a known ID, otherwise the input with its saved size restored.
             */
            processor: (block) => {
              if (block.id && reactEditor.blocks.hasBlock(block.id)) {
                return block;
              }
              return restoreBentoSize(block);
            },
          }),
        ),
        reactEditor.blockTypes.register({
          definition: {
            type: BENTO_BLOCK_TYPE,
            title: "Bento",
            metadata: { [BLOCK_TEXT_METADATA_KEY]: true },
          },
          render: Bento,
          layout: () => <BentoLayout experimentalDensePacking={experimentalDensePacking} />,
          behavior: bentoBehavior,

          slashCommand: {
            id: "block.bento.insert",
            title: "Bento",
            group: "Turn into",
            keywords: ["grid", "tiles"],
          },
        }),
        reactEditor.surfaces.registerBlockWrapper("block", BentoModalWrapper),
        reactEditor.surfaces.registerBlockWrapper("edgeless", BentoModalWrapper),
        reactEditor.surfaces.registerBlockSlot({
          position: "right",
          component: BlockModalButton,
          when: ({ block }) => block.type === BENTO_BLOCK_TYPE,
        }),
      ];
      return () => disposers.reverse().forEach((dispose) => dispose());
    },
  };
}
