/** Presentation and content contracts shared by the Page, its columns and node renderers. */
import type { ComponentType, ReactNode } from "react";
import type { SideNode } from "./nodes/side-node-store";

/** Connector presentation shared by every left and right column in one Page occurrence. */
export type EditorSideConnectorMode = "all" | "none" | "first" | "center";

/** Identity passed to the column renderer within its own Page occurrence. */
export type SideColumnProps = {
  /** Resolved identity of the enclosing column, including generated IDs. */
  readonly id: string;
};

/** Identity and presentation chosen by the host for one independent column. */
export interface SideColumnOptions {
  /** Stable storage key shared between Page occurrences. Omit for a generated, temporary-only column. */
  readonly id?: string;
  /** Replaces the default SideColumn wrapper. Mount SideColumnContent once to display the items. */
  readonly render?: ComponentType<SideColumnProps>;
}

/** A type resolves across every current and future column of one Page. */
export interface SideNodeRegistration {
  /** Nonblank type stored on persistent nodes in this Page. */
  readonly type: string;
  /** Component receiving only the stored identity. Read data with useSideNode(id). */
  readonly render: ComponentType<{ readonly id: string }>;
}

/** One mounted layout identity. Temporary items never enter the document. */
export interface SideColumnItem {
  /** Stable ID for this item, shared with the host for persistent nodes. */
  readonly id: string;
  /** Stable document block ID retained even while its DOM element is missing. */
  readonly blockAnchorId: string;
  /** React content supplied by the extension, with no required props for temporary nodes. */
  readonly content: ReactNode;
  /** True when the host owns a corresponding persisted record. */
  readonly stored: boolean;
}

/** A temporary React child or a persistent description interpreted by the host. */
export type SideContent = ReactNode | Pick<SideNode, "type" | "data">;
