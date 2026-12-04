import type { DocumentModel } from "@chulane/document-model";
import { assertSideBlockWidth, isSideBlockWidth } from "./side-block-width-value";

/** Prefix for independently collaborative side-block plugin namespaces. */
const SIDE_BLOCKS_PLUGIN_ID = "rivto.side-blocks.";

/** Keeps resized widths independent of content writes, including after portable snapshot restore. */
const SIDE_BLOCK_WIDTHS_PLUGIN_ID = "rivto.side-block-widths.";

/** How a side block affects the vertical position of following content. */
export type SideBlockSpacing = "reserve" | "flow";

/** Where the side-block component is displayed relative to the page. */
export type SideBlockPlacement = "left" | "right" | "full";

/** Persisted, flat side content associated with one document object. */
export interface SideBlock {
  /** Stable record identity. */
  readonly id: string;
  /** Document object ID; missing anchors retain their data until restored or removed. */
  readonly anchorId: string;
  /** Document object family containing the anchor. */
  readonly anchorType: "block" | "element";
  /** Renderer registration selected by the owning extension. */
  readonly type: string;
  /** Whether the block reserves vertical space. */
  readonly spacing: SideBlockSpacing;
  /** Left or right side, or full available editor width. */
  readonly placement: SideBlockPlacement;
  /** Preferred side-column width in CSS pixels; full-width placement ignores it. */
  readonly width?: number;
  /** Creation timestamp in Unix milliseconds, used with ID for stable ordering. */
  readonly createdAt: number;
  /** Portable data interpreted by the registered renderer. */
  readonly data: unknown;
}

/** Fields required to create a side block. */
export interface CreateSideBlockInput {
  /** Existing document block to associate with the side content. */
  readonly anchorId: string;
  /** Anchor family; defaults to block. */
  readonly anchorType?: "block" | "element";
  /** Registered renderer type. */
  readonly type: string;
  /** Side content data accepted by the document's portable-value validation. */
  readonly data: unknown;
  /** Vertical spacing policy; defaults to reserve. */
  readonly spacing?: SideBlockSpacing;
  /** Layout placement; defaults to right. */
  readonly placement?: SideBlockPlacement;
  /** Preferred side-column width in CSS pixels. */
  readonly width?: number;
}

/** Namespace reads borrowed by side-block consumers. */
export interface SideBlockReader {
  /** Reads detached plugin namespaces for side-block listing. */
  readonly pluginData: Pick<DocumentModel["pluginData"], "getAll">;
}

/** Namespace read borrowed by a single-record lookup. */
interface SideBlockLookup {
  /** Reads a detached record by its namespace. */
  readonly pluginData: Pick<DocumentModel["pluginData"], "get">;
}

/** Reads and replaces a side-block record in document history. */
interface SideBlockWriter {
  /** Reads and replaces individual namespaces. */
  readonly pluginData: Pick<DocumentModel["pluginData"], "get" | "set">;
  /** Groups each operation with the document's local history. */
  readonly history: Pick<DocumentModel["history"], "batchUpdates">;
}

/** Removes a side-block record in document history. */
interface SideBlockDeleter {
  /** Deletes one namespace. */
  readonly pluginData: Pick<DocumentModel["pluginData"], "delete">;
  /** Groups removal with the document's local history. */
  readonly history: Pick<DocumentModel["history"], "batchUpdates">;
}

/** Persistence capabilities borrowed by renderers; the caller owns the document. */
export interface SideBlockStorage extends SideBlockWriter {
  /** Reads, replaces, and deletes individual namespaces. */
  readonly pluginData: Pick<DocumentModel["pluginData"], "get" | "set" | "delete">;
}

/** Anchor lookup and persistence needed to create a side block. */
interface SideBlockDocument extends SideBlockWriter {
  /** Checks whether a block anchor exists. */
  readonly blocks: Pick<DocumentModel["blocks"], "hasBlock">;
  /** Checks whether an element anchor exists. */
  readonly elements: Pick<DocumentModel["elements"], "hasElement">;
}

/**
 * Reads one valid side-block record and its current width by stable identity.
 *
 * Malformed records and records whose stored identity differs from the requested
 * identity remain in plugin data and are not returned.
 *
 * @param document - Document containing the side-block namespace.
 * @param id - Stable side-block identity to look up.
 * @returns Detached side-block record, or undefined when it is missing or invalid.
 */
export function getSideBlock(document: SideBlockLookup, id: string): SideBlock | undefined {
  const block = getSideBlockRecord(document, id);
  if (!block) {
    return undefined;
  }
  const width = document.pluginData.get<unknown>(`${SIDE_BLOCK_WIDTHS_PLUGIN_ID}${id}`);
  return isSideBlockWidth(width) ? { ...block, width } : block;
}

/**
 * Reads a side-block association without its independent resize override.
 *
 * Content writes preserve the initial width so undoing a resize reveals the original value.
 *
 * @param document - Document containing the side-block namespace.
 * @param id - Stable side-block identity to look up.
 * @returns Detached association, or undefined when it is missing or invalid.
 */
function getSideBlockRecord(document: SideBlockLookup, id: string): SideBlock | undefined {
  const block = document.pluginData.get<unknown>(`${SIDE_BLOCKS_PLUGIN_ID}${id}`);
  return isSideBlock(block) && block.id === id ? block : undefined;
}

/**
 * Reads valid side-block records from detached plugin data in stable order.
 *
 * Unknown or malformed records remain in plugin data and are omitted from this view.
 *
 * @param document - Document containing the side-block namespace.
 * @returns Detached side blocks ordered by creation time and ID.
 */
export function getSideBlocks(document: SideBlockReader): SideBlock[] {
  const namespaces = document.pluginData.getAll();
  return Object.entries(namespaces)
    .flatMap(([key, value]) => {
      const id = key.startsWith(SIDE_BLOCKS_PLUGIN_ID)
        ? key.slice(SIDE_BLOCKS_PLUGIN_ID.length)
        : undefined;
      if (!id || !isSideBlock(value) || value.id !== id) {
        return [];
      }
      const width = namespaces[`${SIDE_BLOCK_WIDTHS_PLUGIN_ID}${id}`];
      return [isSideBlockWidth(width) ? { ...value, width } : value];
    })
    .sort((left, right) => left.createdAt - right.createdAt || left.id.localeCompare(right.id));
}

/**
 * Creates one independent plugin-data record as a document history operation.
 *
 * @param document - Document owning the anchor, history, and plugin data.
 * @param input - Anchor, renderer type, data, and optional layout policies.
 * @returns The detached newly created side block.
 * @throws If the anchor or type is invalid, or the data is not portable.
 */
export function createSideBlock(
  document: SideBlockDocument,
  input: CreateSideBlockInput,
): SideBlock {
  const anchorType = input.anchorType ?? "block";
  const exists =
    anchorType === "block"
      ? document.blocks.hasBlock(input.anchorId)
      : document.elements.hasElement(input.anchorId);
  if (!exists || !input.type.trim()) {
    throw new Error("Side blocks require an existing anchor and a nonempty type");
  }
  const block: SideBlock = {
    id: crypto.randomUUID(),
    anchorId: input.anchorId,
    anchorType,
    type: input.type,
    spacing: input.spacing ?? "reserve",
    placement: input.placement ?? "right",
    ...(input.width === undefined ? {} : { width: input.width }),
    createdAt: Date.now(),
    data: input.data,
  };
  if (!isSideBlock(block)) {
    throw new Error("Invalid side-block layout");
  }
  const key = `${SIDE_BLOCKS_PLUGIN_ID}${block.id}`;
  document.history.batchUpdates(() => document.pluginData.set(key, block));
  return document.pluginData.get<SideBlock>(key)!;
}

/**
 * Replaces the portable content of an existing side block.
 *
 * @param document - Document owning the record and history.
 * @param id - Stable side-block ID.
 * @param data - New portable renderer data.
 * @returns Whether the record existed and was updated.
 * @throws If the data cannot be stored as a portable value.
 */
export function updateSideBlockData(document: SideBlockWriter, id: string, data: unknown): boolean {
  const key = `${SIDE_BLOCKS_PLUGIN_ID}${id}`;
  const block = getSideBlockRecord(document, id);
  if (!block) {
    return false;
  }
  document.history.batchUpdates(() => document.pluginData.set(key, { ...block, data }));
  return true;
}

/**
 * Replaces one side block's preferred column width without changing its current content.
 *
 * A resize writes a separate namespace so data and layout fields can change
 * concurrently on another peer or while a gesture is active. The record is read
 * inside the history batch and equal widths avoid a history write.
 *
 * @param document - Document owning the record and history.
 * @param id - Stable side-block ID.
 * @param width - Preferred width in CSS pixels within the supported range.
 * @returns Whether the record still existed; missing records are not recreated.
 * @throws If width is not a finite supported CSS-pixel value or persistence rejects the record.
 */
export function updateSideBlockWidth(
  document: SideBlockWriter,
  id: string,
  width: number,
): boolean {
  assertSideBlockWidth(width, "Side-block width");
  const key = `${SIDE_BLOCK_WIDTHS_PLUGIN_ID}${id}`;
  return document.history.batchUpdates(() => {
    const block = getSideBlock(document, id);
    if (!block) {
      return false;
    }
    if (block.width !== width) {
      document.pluginData.set(key, width);
    }
    return true;
  });
}

/**
 * Removes one side block and its width override without affecting its anchor or neighboring records.
 *
 * @param document - Document owning the record and history.
 * @param id - Stable side-block ID.
 * @returns Whether a record was removed.
 */
export function deleteSideBlock(document: SideBlockDeleter, id: string): boolean {
  return document.history.batchUpdates(() => {
    const removed = document.pluginData.delete(`${SIDE_BLOCKS_PLUGIN_ID}${id}`);
    document.pluginData.delete(`${SIDE_BLOCK_WIDTHS_PLUGIN_ID}${id}`);
    return removed;
  });
}

/**
 * Checks the structural fields required to safely render a stored record.
 *
 * @param value - Detached, untrusted plugin-data value.
 * @returns Whether the value has the supported side-block structure.
 */
function isSideBlock(value: unknown): value is SideBlock {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return false;
  }
  const block = value as Record<string, unknown>;
  return (
    typeof block.id === "string" &&
    !!block.id &&
    typeof block.anchorId === "string" &&
    !!block.anchorId &&
    (block.anchorType === "block" || block.anchorType === "element") &&
    typeof block.type === "string" &&
    !!block.type.trim() &&
    (block.spacing === "reserve" || block.spacing === "flow") &&
    (block.placement === "left" || block.placement === "right" || block.placement === "full") &&
    (block.width === undefined || isSideBlockWidth(block.width)) &&
    typeof block.createdAt === "number" &&
    Number.isFinite(block.createdAt) &&
    "data" in block
  );
}
