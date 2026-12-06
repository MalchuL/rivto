import type { ComponentType } from "react";
import type { SideBlock } from "../side-blocks/side-blocks-store";
import type { SideLayoutColumnOptions } from "./geometry";

/** Props received by a registered lightweight side-block component. */
export interface SideBlockRendererProps {
  /** Detached, current side-block record. */
  readonly block: SideBlock;
  /**
   * Replaces the block's portable renderer data through document history.
   *
   * @param data - New portable value for the renderer.
   * @returns Whether the side block still existed.
   * @throws If the data cannot be stored in the document.
   */
  readonly update: (data: unknown) => boolean;
  /**
   * Deletes this side block through document history.
   *
   * @returns Whether the record was removed.
   */
  readonly remove: () => boolean;
}

/** React renderer and presentation registered together for one persisted side-block type. */
export interface SideBlockRegistration {
  /** Nonblank persisted type resolved by the side-block surface. */
  readonly type: string;
  /** Component rendering each occurrence of this type. */
  readonly render: ComponentType<SideBlockRendererProps>;
  /** Presentation overrides used by all occurrences of the registered type. */
  readonly layout?: {
    /** Preferred alignment before collision handling. */
    readonly alignment?: SideLayoutColumnOptions["alignment"];
    /** Signed distance from the page edge, in CSS pixels. */
    readonly offset?: number;
    /** Nonempty collision layer names; omitted cards share the implicit layer. */
    readonly layers?: readonly string[];
  };
}
