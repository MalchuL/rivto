/** Ordered temporary and host-owned content placed at a Page's visible block anchors. */
import { createElement, type ComponentType, type ReactNode } from "react";
import { mergeColumnItems, type SideEntry } from "./side-column-order";
import type { SideColumnSnapshot } from "./side-layout-controller";
import type { SideNode, SideNodeStore } from "./side-node-store";
import { SideNodeContent } from "./use-side-node";

/** Identity passed to the column renderer within its own Page occurrence. */
export type SideColumnProps = { readonly id: string };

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

/** Column operations borrowed by extensions, excluding owner-only teardown and snapshots. */
export type SideColumn = Pick<
  MountedSideColumn,
  "options" | "append" | "prepend" | "insert" | "remove" | "clear"
>;

/** An ordered list per block with one column identity and an optional React renderer. */
export class MountedSideColumn {
  /** Stable identity and optional component, captured for the lifetime of the column. */
  readonly options: SideColumnOptions & { readonly id: string };
  private readonly groups = new Map<string, SideEntry[]>();
  private unsubscribe?: () => void;

  /**
   * Captures a column's identity and renderer for its entire lifetime in one layout.
   *
   * @param options - Optional React renderer with a resolved column identity.
   * @param store - Optional host storage for typed entries.
   * @param generateId - Allocates a unique identity for every new item.
   * @param publish - Invalidates the controller snapshot when membership changes.
   * @throws If the store cannot be read or observed.
   */
  constructor(
    options: SideColumnOptions & { readonly id: string },
    private store: SideNodeStore | undefined,
    private generateId: (() => string) | undefined,
    private publish: (() => void) | undefined,
  ) {
    const { id, render } = options;
    this.options = { id, render };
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
   * @param registrations - Current Page renderers borrowed for this render pass.
   * @returns A detached render list. Unknown node types stay in their original lists.
   */
  getSnapshot(registrations: ReadonlyMap<string, SideNodeRegistration>): SideColumnSnapshot {
    const items: SideColumnItem[] = [];
    for (const [blockAnchorId, entries] of this.groups) {
      for (const entry of entries) {
        if ("content" in entry) {
          items.push({ ...entry, blockAnchorId, stored: false });
          continue;
        }
        const registration = registrations.get(entry.type);
        if (registration && this.store) {
          const content = createElement(SideNodeContent, {
            id: entry.id,
            store: this.store,
            registration,
          });
          items.push({ id: entry.id, blockAnchorId, content, stored: true });
        }
      }
    }
    return {
      options: this.options,
      operations: this,
      items,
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
   * Releases the controller, subscriptions and both temporary and stored React nodes on Page teardown.
   *
   * @returns Leaves the host's document untouched.
   */
  detach(): void {
    this.publish = undefined;
    this.generateId = undefined;
    this.unsubscribe?.();
    this.unsubscribe = undefined;
    this.store = undefined;
    this.groups.clear();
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
   * @param store - Host whose membership has changed.
   * @returns Updates the ordered lists without reading individual payloads.
   */
  private refresh(store: Pick<SideNodeStore, "getColumn">): void {
    const data = store.getColumn(this.options.id);
    mergeColumnItems(this.groups, data);
  }
}
