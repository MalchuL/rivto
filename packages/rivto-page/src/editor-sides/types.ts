/** Page-local side content is attached to block identities independently of DOM placement. */
import type { ReactNode } from "react";

/** One temporary contribution retained even while its anchor is outside the viewport. */
export interface SideColumnItem {
  /** Stable removal key for this item, independent of its position. */
  readonly id: string;
  /** Original block ID supplied by the extension. The model never retains a DOM node. */
  readonly blockAnchorId: string;
  /** Caller-owned content kept by reference without rendering or serialization. */
  readonly content: ReactNode;
}

/** Immutable membership of one column at the time the layout was read. */
export interface SideColumnSnapshot {
  /** Column identity within the owning Page. */
  readonly id: string;
  /** Groups in first insertion order, with list order preserved inside each block. */
  readonly items: readonly SideColumnItem[];
}
