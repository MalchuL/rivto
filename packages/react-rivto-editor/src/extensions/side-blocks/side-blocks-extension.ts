/** Registers the document containers used by editable side blocks. */
import type { ReactEditorExtension } from "../../managers";
import { SIDE_BLOCK_PAGE_TYPE, SIDE_BLOCK_STORAGE_TYPE } from "./document/constants";

/**
 * Leaves extension-owned topology containers contentless when rendered directly.
 *
 * Their ordinary block children remain owned by the shared Page layout.
 *
 * @returns No custom content for the hidden structural container.
 */
function SideBlockTopologyContainer() {
  return null;
}

/**
 * Installs the authored Page and storage block types for editable side blocks.
 *
 * The extension manager captures both registrations during setup, rolls them back
 * on a conflict, and releases their definitions and renderers on removal. The host
 * chooses when to prepare the document with prepareSideBlockPage.
 *
 * @returns Extension providing both topology types for one editor runtime.
 */
export function sideBlocksExtension(): ReactEditorExtension {
  return {
    id: "editor.side-blocks",
    /**
     * Registers both hidden containers for the lifetime of this extension.
     *
     * @param editor - Editor providing the setup-scoped block type registry.
     * @returns Installs the authored and storage root renderers.
     * @throws If either reserved block type is already registered.
     */
    setup: ({ blockTypes }) => {
      blockTypes.register({
        definition: { type: SIDE_BLOCK_PAGE_TYPE, title: "Side-block page" },
        render: SideBlockTopologyContainer,
      });
      blockTypes.register({
        definition: { type: SIDE_BLOCK_STORAGE_TYPE, title: "Side-block storage" },
        render: SideBlockTopologyContainer,
      });
    },
  };
}
