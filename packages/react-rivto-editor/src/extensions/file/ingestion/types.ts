import type { PreparedFile } from "../../../attachments";
import type { ReactPanelApi } from "../../../panels/types";
import type {
  FileDestination,
  FileDestinationEditor,
  FileDestinationPanel,
} from "./file-destination";

/** Editor operations borrowed while committing prepared files. */
interface FileIngestionEditor extends FileDestinationEditor {
  /** Block operations used to commit prepared representations. */
  readonly blocks: Pick<
    ReactPanelApi["editor"]["blocks"],
    "getBlock" | "setBlockType" | "updateBlock" | "canMove"
  >;
}

/** Panel operations borrowed to validate and commit prepared file batches. */
export interface FileIngestionPanel extends FileDestinationPanel {
  /** Borrowed editor operations for the destination document. */
  readonly editor: FileIngestionEditor;
  /** Block lookup and insertion operations. */
  readonly blocks: Pick<
    ReactPanelApi["blocks"],
    | "getBlock"
    | "getBlockNode"
    | "hasChildren"
    | "hasBlock"
    | "getRootIds"
    | "getChildIds"
    | "insertBlock"
    | "getInsertionDestinationAfter"
  >;
  /** Element lookup and insertion operations. */
  readonly elements: Pick<ReactPanelApi["elements"], "getElements" | "insertElement">;
  /** Selection operations used while committing a batch. */
  readonly selection: Pick<
    ReactPanelApi["selection"],
    "readDOM" | "get" | "set" | "scheduleIfSelectionUnchanged" | "restoreDOM"
  >;
  /**
   * Groups synchronous file insertions in one document history batch.
   *
   * Mutations made before an error are not rolled back.
   *
   * @param operation - Synchronous insertion work.
   * @returns The operation's result.
   * @throws If the insertion callback fails.
   */
  readonly batchUpdates: ReactPanelApi["batchUpdates"];
}

/** Editor operations needed while accepting file input. */
interface FileInputPanelEditor extends FileIngestionEditor {
  /**
   * Reads the document that receives file uploads.
   *
   * @returns The active document associated with this editor.
   */
  readonly getDocument: ReactPanelApi["editor"]["getDocument"];
}

/** Panel operations borrowed while preparing and inserting file input. */
export interface FileInputPanel extends FileIngestionPanel {
  /** Editor operations needed to identify the receiving document. */
  readonly editor: FileInputPanelEditor;
}

/** Panel document access needed when a file is stored. */
interface FileUploadPanel {
  /** Document lookup for the upload context. */
  readonly editor: Pick<ReactPanelApi["editor"], "getDocument">;
}

/** Context for storing one file during a batch attempt. */
export interface FileUploadContext {
  /** Panel owning the receiving document. */
  readonly panel: FileUploadPanel;
  /** Display name supplied to the provider. */
  readonly name: string;
}

/** Host notifications shared by file and image input extensions. */
export interface FileIngestionOptions {
  /**
   * Receives file or image input, preparation and insertion failures without displaying an error card.
   * The host chooses how to report them. Without a handler, failures are silent.
   * Check for partial insertion before repeating a failed batch.
   *
   * @param error - Failure reported while the extension is active.
   * @returns Completes the host notification.
   */
  readonly onError?: (error: unknown) => void;
  /**
   * Reports storage progress for each file written by this extension.
   *
   * The original File distinguishes simultaneous uploads with the same name.
   * A write starts at zero. Providers can report intermediate fractions.
   * The final null clears progress on success, failure or cancellation.
   * Completion of storage does not guarantee insertion into the document.
   *
   * @param file - Browser file passed to the storage provider.
   * @param progress - Fraction from zero to one, or null when tracking ends.
   * @returns Updates the host's progress display.
   */
  readonly onUploadProgress?: (file: File, progress: number | null) => void;
}

/** Inputs and callbacks for one asynchronous file ingestion batch. */
export interface FileIngestionBatch<TInput> {
  /** Panel receiving the prepared files. */
  readonly panel: FileIngestionPanel;
  /** Destination captured when the batch starts. */
  readonly destination: FileDestination;
  /** Inputs prepared for insertion in their original order. */
  readonly items: readonly TInput[];
  /**
   * Prepares one input for insertion.
   *
   * @param item - Input being prepared.
   * @param destination - Insertion destination captured when the input was received.
   * @returns Promise resolving to the representation for that destination.
   * @throws If preparation fails or is cancelled.
   */
  readonly prepare: (item: TInput, destination: FileDestination) => Promise<PreparedFile>;
  /** Error reported to the host when the destination is no longer usable. */
  readonly staleMessage: string;
}
