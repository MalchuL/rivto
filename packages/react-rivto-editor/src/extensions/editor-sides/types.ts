import type { DocumentModel } from "@chulane/document-model";

/** Document reads used to resolve a Page root from persisted metadata and the block hierarchy. */
export interface PageRootReader {
  /** Reads the blocks referenced by the metadata and checks their current parents. */
  readonly blocks: Pick<DocumentModel["blocks"], "getBlockNode" | "getParentId">;
  /** Reads the host's metadata namespace containing the persisted root identity. */
  readonly pluginData: Pick<DocumentModel["pluginData"], "get">;
}

/** Namespace reads borrowed by editor-side consumers. */
export interface EditorSideReader {
  /** Reads detached plugin namespaces for editor-side listing. */
  readonly pluginData: Pick<DocumentModel["pluginData"], "getAll">;
}

/** Reads and replaces an editor-side record in document history. */
export interface EditorSideWriter {
  /** Reads and replaces individual namespaces. */
  readonly pluginData: Pick<DocumentModel["pluginData"], "get" | "set">;
  /** Groups each operation with the document's local history. */
  readonly history: Pick<DocumentModel["history"], "batchUpdates">;
}

/** Anchor lookup and persistence needed to create an editor side. */
export interface EditorSideDocument extends EditorSideWriter {
  /** Checks whether a block anchor exists. */
  readonly blocks: Pick<DocumentModel["blocks"], "hasBlock">;
  /** Checks whether an element anchor exists. */
  readonly elements: Pick<DocumentModel["elements"], "hasElement">;
}
