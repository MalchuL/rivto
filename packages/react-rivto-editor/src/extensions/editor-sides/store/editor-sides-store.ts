/** Document persistence and history for renderer-independent editor sides. */
import type { DocumentModel } from "@chulane/document-model";
import {
  assertEditorSideWidth,
  isEditorSideWidth,
  type EditorSide,
  type EditorSideSpacing,
  type EditorSidePlacement,
} from "@chulane/rivto-page";

/** Prefix for independently collaborative editor-side plugin namespaces. */
const EDITOR_SIDES_PLUGIN_ID = "rivto.side-blocks.";

/** Keeps resized widths independent of content writes, including after portable snapshot restore. */
const EDITOR_SIDE_WIDTHS_PLUGIN_ID = "rivto.side-block-widths.";

/** Document reads used to resolve a Page root from persisted metadata and the block hierarchy. */
export interface PageRootReader {
  /** Reads the blocks referenced by the metadata and checks their current parents. */
  readonly blocks: Pick<DocumentModel["blocks"], "getBlockNode" | "getParentId">;
  /** Reads the host's metadata namespace containing the persisted root identity. */
  readonly pluginData: Pick<DocumentModel["pluginData"], "get">;
}

/** Fields required to create an editor side. */
export interface CreateEditorSideInput {
  /** Existing document block or element to associate with the side content. */
  readonly anchorId: string;
  /** Anchor family; defaults to block. */
  readonly anchorType?: EditorSide["anchorType"];
  /** Registered renderer type. */
  readonly type: string;
  /** Side content data accepted by the document's portable-value validation. */
  readonly data: unknown;
  /** Vertical spacing policy; defaults to reserve. */
  readonly spacing?: EditorSideSpacing;
  /** Layout placement; defaults to right. */
  readonly placement?: EditorSidePlacement;
  /** Preferred side-column width in CSS pixels. */
  readonly width?: number;
}

/** Namespace reads borrowed by editor-side consumers. */
export interface EditorSideReader {
  /** Reads detached plugin namespaces for editor-side listing. */
  readonly pluginData: Pick<DocumentModel["pluginData"], "getAll">;
}

/** Namespace read borrowed by a single-record lookup. */
interface EditorSideLookup {
  /** Reads a detached record by its namespace. */
  readonly pluginData: Pick<DocumentModel["pluginData"], "get">;
}

/** Reads and replaces an editor-side record in document history. */
interface EditorSideWriter {
  /** Reads and replaces individual namespaces. */
  readonly pluginData: Pick<DocumentModel["pluginData"], "get" | "set">;
  /** Groups each operation with the document's local history. */
  readonly history: Pick<DocumentModel["history"], "batchUpdates">;
}

/** Removes an editor-side record in document history. */
interface EditorSideDeleter {
  /** Deletes one namespace. */
  readonly pluginData: Pick<DocumentModel["pluginData"], "delete">;
  /** Groups removal with the document's local history. */
  readonly history: Pick<DocumentModel["history"], "batchUpdates">;
}

/** Anchor lookup and persistence needed to create an editor side. */
interface EditorSideDocument extends EditorSideWriter {
  /** Checks whether a block anchor exists. */
  readonly blocks: Pick<DocumentModel["blocks"], "hasBlock">;
  /** Checks whether an element anchor exists. */
  readonly elements: Pick<DocumentModel["elements"], "hasElement">;
}

/**
 * Reads one valid editor-side record and its current width by stable identity.
 *
 * Malformed records and records whose stored identity differs from the requested
 * identity remain in plugin data and are not returned.
 *
 * @param document - Document containing the editor-side namespace.
 * @param id - Stable editor-side identity to look up.
 * @returns Detached editor-side record, or undefined when it is missing or invalid.
 */
export function getEditorSide(document: EditorSideLookup, id: string): EditorSide | undefined {
  const side = getEditorSideRecord(document, id);
  if (!side) {
    return undefined;
  }
  const width = document.pluginData.get<unknown>(`${EDITOR_SIDE_WIDTHS_PLUGIN_ID}${id}`);
  return isEditorSideWidth(width) ? { ...side, width } : side;
}

/**
 * Reads an editor-side association without its independent resize override.
 *
 * Content writes preserve the initial width so undoing a resize reveals the original value.
 *
 * @param document - Document containing the editor-side namespace.
 * @param id - Stable editor-side identity to look up.
 * @returns Detached association, or undefined when it is missing or invalid.
 */
function getEditorSideRecord(document: EditorSideLookup, id: string): EditorSide | undefined {
  const side = document.pluginData.get<unknown>(`${EDITOR_SIDES_PLUGIN_ID}${id}`);
  return isEditorSide(side) && side.id === id ? side : undefined;
}

/**
 * Reads valid editor-side records from detached plugin data in stable order.
 *
 * Unknown or malformed records remain in plugin data and are omitted from this view.
 *
 * @param document - Document containing the editor-side namespace.
 * @returns Detached editor sides ordered by creation time and ID.
 */
export function getEditorSides(document: EditorSideReader): EditorSide[] {
  const namespaces = document.pluginData.getAll();
  return Object.entries(namespaces)
    .flatMap(([key, value]) => {
      const id = key.startsWith(EDITOR_SIDES_PLUGIN_ID)
        ? key.slice(EDITOR_SIDES_PLUGIN_ID.length)
        : undefined;
      if (!id || !isEditorSide(value) || value.id !== id) {
        return [];
      }
      const width = namespaces[`${EDITOR_SIDE_WIDTHS_PLUGIN_ID}${id}`];
      return [isEditorSideWidth(width) ? { ...value, width } : value];
    })
    .sort((left, right) => left.createdAt - right.createdAt || left.id.localeCompare(right.id));
}

/**
 * Creates one independent plugin-data record as a document history operation.
 *
 * @param document - Document owning the anchor, history, and plugin data.
 * @param input - Anchor, renderer type, data, and optional layout policies.
 * @returns The detached newly created editor side.
 * @throws If the anchor or type is invalid, or the data is not portable.
 */
export function createEditorSide(
  document: EditorSideDocument,
  input: CreateEditorSideInput,
): EditorSide {
  const anchorType = input.anchorType ?? "block";
  const exists =
    anchorType === "block"
      ? document.blocks.hasBlock(input.anchorId)
      : document.elements.hasElement(input.anchorId);
  if (!exists || !input.type.trim()) {
    throw new Error("Editor sides require an existing anchor and a nonempty type");
  }
  const side: EditorSide = {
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
  if (!isEditorSide(side)) {
    throw new Error("Invalid editor-side layout");
  }
  const key = `${EDITOR_SIDES_PLUGIN_ID}${side.id}`;
  document.history.batchUpdates(() => document.pluginData.set(key, side));
  return document.pluginData.get<EditorSide>(key)!;
}

/**
 * Replaces the portable content of an existing editor side.
 *
 * @param document - Document owning the record and history.
 * @param id - Stable editor-side ID.
 * @param data - New portable renderer data.
 * @returns Whether the record existed and was updated.
 * @throws If the data cannot be stored as a portable value.
 */
export function updateEditorSideData(
  document: EditorSideWriter,
  id: string,
  data: unknown,
): boolean {
  const key = `${EDITOR_SIDES_PLUGIN_ID}${id}`;
  const side = getEditorSideRecord(document, id);
  if (!side) {
    return false;
  }
  document.history.batchUpdates(() => document.pluginData.set(key, { ...side, data }));
  return true;
}

/**
 * Replaces one editor side's preferred column width without changing its current content.
 *
 * A resize writes a separate namespace so data and layout fields can change
 * concurrently on another peer or while a gesture is active. The record is read
 * inside the history batch and equal widths avoid a history write.
 *
 * @param document - Document owning the record and history.
 * @param id - Stable editor-side ID.
 * @param width - Preferred width in CSS pixels within the supported range.
 * @returns Whether the record still existed; missing records are not recreated.
 * @throws If width is not a finite supported CSS-pixel value or persistence rejects the record.
 */
export function updateEditorSideWidth(
  document: EditorSideWriter,
  id: string,
  width: number,
): boolean {
  assertEditorSideWidth(width, "Editor-side width");
  const key = `${EDITOR_SIDE_WIDTHS_PLUGIN_ID}${id}`;
  return document.history.batchUpdates(() => {
    const side = getEditorSide(document, id);
    if (!side) {
      return false;
    }
    if (side.width !== width) {
      document.pluginData.set(key, width);
    }
    return true;
  });
}

/**
 * Removes one editor side and its width override without affecting its anchor or neighboring records.
 *
 * @param document - Document owning the record and history.
 * @param id - Stable editor-side ID.
 * @returns Whether a record was removed.
 */
export function deleteEditorSide(document: EditorSideDeleter, id: string): boolean {
  return document.history.batchUpdates(() => {
    const removed = document.pluginData.delete(`${EDITOR_SIDES_PLUGIN_ID}${id}`);
    document.pluginData.delete(`${EDITOR_SIDE_WIDTHS_PLUGIN_ID}${id}`);
    return removed;
  });
}

/**
 * Checks the structural fields required to safely render a stored record.
 *
 * @param value - Detached, untrusted plugin-data value.
 * @returns Whether the value has the supported editor-side structure.
 */
function isEditorSide(value: unknown): value is EditorSide {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return false;
  }
  const side = value as Record<string, unknown>;
  return (
    typeof side.id === "string" &&
    !!side.id &&
    typeof side.anchorId === "string" &&
    !!side.anchorId &&
    (side.anchorType === "block" || side.anchorType === "element") &&
    typeof side.type === "string" &&
    !!side.type.trim() &&
    (side.spacing === "reserve" || side.spacing === "flow") &&
    (side.placement === "left" || side.placement === "right" || side.placement === "full") &&
    (side.width === undefined || isEditorSideWidth(side.width)) &&
    typeof side.createdAt === "number" &&
    Number.isFinite(side.createdAt) &&
    "data" in side
  );
}
