/** Ordered temporary and host-owned content placed at a Page's visible block anchors. */
import { createElement, type ComponentType, type ReactNode } from "react";
import { mergeColumnItems, type SideEntry } from "./side-column-order";
import type { SideColumnSnapshot } from "./side-layout-controller";
import type { SideNode, SideNodeStore } from "./side-node-store";
import { SideNodeContent } from "./use-side-node";

/** Geometry shared by all groups within one independent column. */
export interface SideColumnOptions {
  /** Stable storage key shared between Page occurrences. Omit for a generated, temporary-only column. */
  readonly id?: string;
  /** Physical edge of the page, or its horizontal center line. */
  readonly position: "left" | "center" | "right";
  /** CSS pixels outward from the edge or rightward from center. Defaults to zero. */
  readonly offset?: number;
  /** Default item width in CSS pixels or as a percentage of the page. Defaults to 280px. */
  readonly width?: number | `${number}%`;
  /** Minimum space between stacked components in CSS pixels. Defaults to 8. */
  readonly gap?: number;
  /** Center on the row by default. Before and after use the whole visible subtree. */
  readonly alignment?: "before" | "top" | "center" | "bottom" | "after";
  /** Reserve space around the block by default. Flow leaves page content in place. */
  readonly spacing?: "reserve" | "flow";
  /** Resolve collisions between groups by pushing later groups down by default. */
  readonly overlap?: "down" | "uniform" | "allow";
  /** No handle by default. Opt into shared column width or individually resizable registered items. */
  readonly resize?: "none" | "column" | "item";
}

/** A type resolves only inside the column where its renderer is registered. */
export interface SideNodeRegistration {
  /** Nonblank type stored on persistent nodes in this column. */
  readonly type: string;
  /** Component receiving only the stored identity. Read data with useSideNode(id). */
  readonly render: ComponentType<{ readonly id: string }>;
  /** Enable individual width controls in an item-resizable column. Defaults to false. */
  readonly resizable?: boolean;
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

type SideContent = ReactNode | Pick<SideNode, "type" | "data">;

/** Column operations borrowed by extensions, excluding owner-only teardown and snapshots. */
export type SideColumn = Pick<
  MountedSideColumn,
  "options" | "register" | "append" | "prepend" | "insert" | "remove" | "clear"
>;

/** An ordered list per block with one set of positioning rules for the column. */
export class MountedSideColumn {
  /** Validated positioning options, captured on creation and shared by all items. */
  readonly options: Required<SideColumnOptions>;
  private readonly groups = new Map<string, SideEntry[]>();
  private readonly registrations = new Map<string, SideNodeRegistration>();
  private unsubscribe?: () => void;
  private savedWidth?: number;

  /**
   * Captures a column's geometry for its entire lifetime in one layout.
   *
   * @param options - Host positioning rules with optional defaults and resolved identity.
   * @param store - Optional host storage for typed entries and shared width.
   * @param generateId - Allocates a unique identity for every new item.
   * @param publish - Invalidates the controller snapshot when membership changes.
   * @throws If the width, offset or gap is invalid or the store cannot be read or observed.
   */
  constructor(
    options: SideColumnOptions & { readonly id: string },
    private store: SideNodeStore | undefined,
    private generateId: (() => string) | undefined,
    private publish: (() => void) | undefined,
  ) {
    const {
      id,
      position,
      offset = 0,
      width = 280,
      gap = 8,
      alignment = "center",
      spacing = "reserve",
      overlap = "down",
      resize = "none",
    } = options;
    if (!Number.isFinite(offset) || !Number.isFinite(gap) || gap < 0) {
      throw new RangeError("Column offset and gap must be finite and gap must be nonnegative");
    }
    const size = typeof width === "number" ? width : parseFloat(width);
    if (
      !Number.isFinite(size) ||
      size <= 0 ||
      (typeof width === "string" && !/^\d*\.?\d+%$/.test(width))
    ) {
      throw new RangeError("Column width must be a positive number of CSS pixels or percentage");
    }
    this.options = { id, position, offset, width, gap, alignment, spacing, overlap, resize };
    if (store) {
      this.refresh(store);
      this.unsubscribe = store.subscribeColumn(id, () => {
        this.refresh(store);
        this.publish?.();
      });
    }
  }

  /**
   * Collects visible registrations and temporary nodes in their mixed list order.
   *
   * @returns A detached render list. Unknown node types stay in their original lists.
   */
  get snapshot(): SideColumnSnapshot {
    const items: SideColumnItem[] = [];
    const { resize, position, width } = this.options;
    const canResize = position !== "center" || typeof width === "number";
    for (const [blockAnchorId, entries] of this.groups) {
      for (const entry of entries) {
        if ("content" in entry) {
          items.push({ ...entry, blockAnchorId, stored: false });
          continue;
        }
        const registration = this.registrations.get(entry.type);
        if (registration && this.store) {
          const content = createElement(SideNodeContent, {
            id: entry.id,
            store: this.store,
            registration,
            resizable: canResize && resize === "item" && registration.resizable === true,
          });
          items.push({ id: entry.id, blockAnchorId, content, stored: true });
        }
      }
    }
    return {
      options:
        !canResize || this.savedWidth === undefined
          ? this.options
          : { ...this.options, width: this.savedWidth },
      items,
      setWidth: canResize && resize === "column" ? this.setWidth : undefined,
    };
  }

  /**
   * Mounts the matching stored nodes in this column, including previously unknown types.
   *
   * @param registration - Unique renderer and its opt-in item resize policy.
   * @returns An idempotent disposer hiding this renderer's nodes without deleting data.
   * @throws If detached or if the type is empty or already registered here.
   */
  register(registration: SideNodeRegistration): () => void {
    this.assertActive();
    const { type } = registration;
    if (!type.trim() || this.registrations.has(type)) {
      throw new TypeError(`Invalid or duplicate side node type "${type}"`);
    }
    this.registrations.set(type, registration);
    let active = true;
    this.publish?.();
    return () => {
      if (active && this.registrations.get(type) === registration) {
        active = false;
        this.registrations.delete(type);
        this.publish?.();
      }
    };
  }

  /**
   * Places content after the existing items at an anchor.
   *
   * @param blockAnchorId - Stable, nonblank ID of the owning block.
   * @param content - Temporary React node or persistent type and data to mount in the Page layer.
   * @returns The new identity for removal, also used in storage for persisted nodes.
   * @throws If the column has been removed, the anchor ID is blank, or the host rejects insertion.
   */
  append(blockAnchorId: string, content: SideContent): string {
    return this.insert(blockAnchorId, this.groups.get(blockAnchorId)?.length ?? 0, content);
  }

  /**
   * Places content before the existing items at an anchor.
   *
   * @param blockAnchorId - Stable, nonblank ID of the owning block.
   * @param content - Temporary React node or persistent type and data to mount in the Page layer.
   * @returns The new identity for removal, also used in storage for persisted nodes.
   * @throws If the column has been removed, the anchor ID is blank, or the host rejects insertion.
   */
  prepend(blockAnchorId: string, content: SideContent): string {
    return this.insert(blockAnchorId, 0, content);
  }

  /**
   * Inserts a component without replacing other items or changing their identities.
   *
   * @param blockAnchorId - Stable, nonblank ID of the owning block.
   * @param index - Integer position within that anchor, from zero to the list length inclusive.
   * @param content - Temporary React node or persistent type and data to mount in the Page layer.
   * @returns The new layout or document ID for removal.
   * @throws If detached, input is invalid, persistence is unavailable or notification fails.
   */
  insert(blockAnchorId: string, index: number, content: SideContent): string {
    this.assertActive();
    if (!blockAnchorId.trim()) {
      throw new TypeError("A side component requires a nonblank block anchor ID");
    }
    const items = this.groups.get(blockAnchorId) ?? [];
    if (!Number.isInteger(index) || index < 0 || index > items.length) {
      throw new RangeError("Side component index is outside the anchor's list");
    }
    const id = this.generateId!();
    if (content && typeof content === "object" && "type" in content && "data" in content) {
      if (!this.store || !content.type.trim()) {
        throw new Error(
          "A persistent side node requires a stable column ID, store and nonblank type",
        );
      }
      const persistedIndex = items.slice(0, index).filter((entry) => "type" in entry).length;
      // Remember which temporary items precede the new node even when the host notifies synchronously.
      items.splice(index, 0, { id, type: content.type });
      this.groups.set(blockAnchorId, items);
      try {
        this.store.insert(this.options.id, blockAnchorId, persistedIndex, {
          id,
          type: content.type,
          data: content.data,
        });
      } catch (error) {
        this.refresh(this.store);
        throw error;
      }
    } else {
      items.splice(index, 0, { id, content });
      this.groups.set(blockAnchorId, items);
      this.publish?.();
    }
    return id;
  }

  /**
   * Removes a component and drops the anchor's list when empty.
   *
   * @param itemId - Layout or document ID returned when the component was inserted.
   * @returns False if no such component belongs to this column.
   * @throws If the host rejects deletion or a listener fails.
   */
  remove(itemId: string): boolean {
    for (const [anchor, items] of this.groups) {
      const index = items.findIndex((item) => item.id === itemId);
      if (index !== -1) {
        if ("type" in items[index]!) {
          return this.store?.remove(itemId) ?? false;
        }
        items.splice(index, 1);
        if (!items.length) {
          this.groups.delete(anchor);
        }
        this.publish?.();
        return true;
      }
    }
    return false;
  }

  /**
   * Releases one anchor's components or all content in the column, including hidden nodes.
   *
   * @param blockAnchorId - Original block ID, omitted to clear all anchors.
   * @returns Publishes one update if any component was removed.
   * @throws If the host rejects deletion or a listener fails.
   */
  clear(blockAnchorId?: string): void {
    const selected = blockAnchorId === undefined ? [...this.groups.keys()] : [blockAnchorId];
    const removed = new Map<string, SideEntry[]>();
    let persisted = false;
    for (const anchor of selected) {
      const entries = this.groups.get(anchor);
      if (entries) {
        persisted ||= entries.some((entry) => "type" in entry);
        removed.set(anchor, entries);
        this.groups.delete(anchor);
      }
    }
    if (persisted && this.store) {
      try {
        this.store.clear(this.options.id, blockAnchorId);
      } catch (error) {
        // Keep local React nodes if deletion fails and reconcile any writes that did reach the host.
        for (const [anchor, entries] of removed) {
          this.groups.set(anchor, entries);
        }
        this.refresh(this.store);
        this.publish?.();
        throw error;
      }
    } else if (removed.size) {
      this.publish?.();
    }
  }

  /**
   * Checks a proposed identity against this column's mixed lists.
   *
   * @param id - Generated ID to check before insertion into any column in this Page.
   * @returns Whether any mounted or hidden item already owns the identity.
   */
  hasItem(id: string): boolean {
    for (const items of this.groups.values()) {
      if (items.some((item) => item.id === id)) {
        return true;
      }
    }
    return false;
  }

  /**
   * Releases the controller, subscriptions, registrations and React nodes on Page teardown.
   *
   * @returns Leaves the host's document and saved widths untouched.
   */
  detach(): void {
    this.publish = undefined;
    this.generateId = undefined;
    this.unsubscribe?.();
    this.unsubscribe = undefined;
    this.store = undefined;
    this.groups.clear();
    this.registrations.clear();
  }

  /**
   * Rejects attempts to mutate a column after the owning Page has released it.
   *
   * @returns The column is still attached.
   * @throws If detached by the controller.
   */
  private assertActive(): void {
    if (!this.publish) {
      throw new Error("Cannot insert into a detached side column");
    }
  }

  /**
   * Merges the latest stable references while retaining local React nodes.
   *
   * @param store - Host whose membership and width have changed.
   * @returns Updates the ordered lists without reading individual payloads.
   */
  private refresh(store: Pick<SideNodeStore, "getColumn">): void {
    const data = store.getColumn(this.options.id);
    this.savedWidth = data.width;
    mergeColumnItems(this.groups, data);
  }

  /**
   * Commits one shared resize gesture to the host or a local standalone layout.
   *
   * @param width - Preferred width in CSS pixels.
   * @returns Repositions every item in this column with the saved width.
   */
  private readonly setWidth = (width: number): void => {
    if (this.store) {
      this.store.setColumnWidth(this.options.id, width);
    } else {
      this.savedWidth = width;
      this.publish?.();
    }
  };
}
