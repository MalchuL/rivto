import { createCaretSelection, type PanelDestination } from "@chulane/rivto";
import { validateBinaryUri, type BinaryProvider, type PreparedFile } from "../../../attachments";
import { isFileDestinationCurrent } from "./file-destination";
import type { FileIngestionBatch, FileIngestionOptions, FileUploadContext } from "./types";

/** Diagonal spacing in canvas units between inserted elements. */
const INSERTED_ELEMENT_OFFSET = 24;

/** Owns local state and cancellation for batches started by one extension. */
export class FileIngestion {
  /** Shared cancellation for operations started by this instance. */
  private readonly abort = new AbortController();
  /** Failure notification borrowed from the installing extension. */
  private readonly onError: FileIngestionOptions["onError"];
  /** Optional progress notification for the host's own upload UI. */
  private readonly onUploadProgress: FileIngestionOptions["onUploadProgress"];

  /**
   * Creates ingestion state for an extension without retaining its provider or view options.
   *
   * @param options - Host callbacks for the lifetime of this extension.
   * @param options.onError - Reports input, preparation or insertion failures.
   * @param options.onUploadProgress - Reports provider writes and their completion.
   */
  constructor({ onError, onUploadProgress }: FileIngestionOptions = {}) {
    this.onError = onError;
    this.onUploadProgress = onUploadProgress;
  }

  /**
   * Provides the cancellation signal shared by this extension's operations.
   *
   * @returns A signal aborted when the ingestion instance is destroyed.
   */
  get signal(): AbortSignal {
    return this.abort.signal;
  }

  /**
   * Cancels pending work when the owning extension is destroyed.
   *
   * @returns Signals cancellation to in-flight operations.
   */
  destroy(): void {
    this.abort.abort();
  }

  /**
   * Stores a file and validates the URI while publishing bounded progress.
   *
   * Cancellation is checked before and after the provider's asynchronous write. Progress
   * reported after cancellation or settlement is ignored. The host can clear progress
   * immediately on cancellation even if the provider has not settled yet.
   *
   * @param provider - Storage provider selected for this file.
   * @param file - Browser file to store.
   * @param context - Receiving panel for document lookup and display name for storage.
   * @returns A promise resolving to the validated URI.
   * @throws If cancelled, storage fails, the host callback throws during the write,
   * or the returned URI is invalid.
   */
  async storeFile(
    provider: BinaryProvider,
    file: File,
    context: FileUploadContext,
  ): Promise<string> {
    const { signal, onUploadProgress } = this;
    signal.throwIfAborted();
    let active = true;
    /**
     * Ends tracking once even when the provider settles after cancellation.
     *
     * @returns Clears the host indicator and ignores subsequent progress.
     */
    const finish = () => {
      if (active) {
        active = false;
        onUploadProgress?.(file, null);
      }
    };
    if (onUploadProgress) {
      signal.addEventListener("abort", finish, { once: true });
    }
    try {
      onUploadProgress?.(file, 0);
      signal.throwIfAborted();
      const uri = await provider.write(file, {
        documentId: context.panel.editor.getDocument().id,
        name: context.name,
        mimeType: file.type || "application/octet-stream",
        signal,
        // Clamp provider progress and ignore updates after cancellation or settlement.
        reportProgress: (progress) => {
          if (active && Number.isFinite(progress)) {
            onUploadProgress?.(file, Math.max(0, Math.min(1, progress)));
          }
        },
      });
      signal.throwIfAborted();
      return validateBinaryUri(uri);
    } finally {
      if (onUploadProgress) {
        signal.removeEventListener("abort", finish);
      }
      finish();
    }
  }

  /**
   * Prepares a batch concurrently and commits successful items in source order.
   *
   * The host owns progress presentation. A changed destination discards the prepared items
   * and reports the conflict to the host. Cancellation prevents starting or committing a batch.
   * Failures received after cancellation are not reported to the host.
   *
   * The panel checks the captured destination again once preparation settles.
   * Valid results share one synchronous history batch. A failed insertion can
   * leave earlier items in the document, so hosts should check before repeating the batch.
   * DOM selection restoration runs only while the committed selection is current.
   *
   * @param batch - Captured destination and preparation callbacks.
   * @returns Starts preparation and commits the successful results when safe.
   */
  ingest<TInput>(batch: FileIngestionBatch<TInput>): void {
    if (this.signal.aborted) {
      return;
    }
    // Preparation may settle out of order. Promise.all keeps successful items
    // in input order without delaying error reporting for individual failures.
    const preparationJobs = batch.items.map(async (item): Promise<PreparedFile | undefined> => {
      try {
        return await batch.prepare(item, batch.destination);
      } catch (error) {
        if (!this.signal.aborted) {
          this.onError?.(error);
        }
        return undefined;
      }
    });
    // Commit after every preparation settles so successful results retain input order.
    void Promise.all(preparationJobs).then((preparedResults) => {
      const prepared = preparedResults.filter((result) => result !== undefined);
      if (this.signal.aborted || !prepared.length) {
        return;
      }
      try {
        // Async preparation must not overwrite text changed since the drop or paste.
        if (!isFileDestinationCurrent(batch.panel, batch.destination)) {
          throw new Error(batch.staleMessage);
        }
        const { panel, destination } = batch;

        if (prepared.some((item) => item.kind !== destination.kind)) {
          throw new TypeError("Prepared file does not match its insertion destination");
        }
        let blockIds: string[] | undefined;
        // Validate the actual prepared types and IDs before opening the history batch.
        if (destination.kind === "block" && destination.placement) {
          const placement = destination.placement;
          const sources = prepared.map((item) => {
            if (item.kind !== "block") {
              throw new TypeError("Expected a prepared block");
            }
            return {
              id: crypto.randomUUID(),
              type: item.type,
              props: item.props,
              content: "",
              listProps: {},
              pluginData: {},
            };
          });
          const placementInDocument = {
            parentId: placement.parentId,
            beforeId: placement.kind === "between" ? (placement.nextId ?? undefined) : undefined,
          };
          if (!panel.editor.blocks.canMove({ sources, destination: placementInDocument })) {
            throw new Error("Files cannot be inserted at this destination");
          }
          blockIds = sources.map((source) => source.id);
        }
        const editor = panel.editor;
        // Apply one history group without rolling back earlier mutations on failure.
        panel.batchUpdates(() => {
          if (destination.kind === "inline") {
            const block = editor.blocks.getBlock(destination.blockId);
            if (!block) {
              return;
            }
            const inline = prepared
              .map((item) => (item.kind === "inline" ? item.content : ""))
              .join(" ");
            editor.blocks.updateBlock(block.id, {
              content:
                block.content.slice(0, destination.start) +
                inline +
                block.content.slice(destination.end),
            });
            panel.selection.set(createCaretSelection(block.id, destination.start + inline.length));
            return;
          }
          if (destination.kind === "block") {
            let afterId = destination.afterId;
            // Reuse the captured empty block for the first item; append subsequent blocks in order.
            prepared.forEach((item, index) => {
              if (item.kind !== "block") {
                throw new TypeError("Expected a prepared block");
              }
              if (index === 0 && destination.replaceId) {
                panel.editor.blocks.setBlockType(destination.replaceId, item.type);
                panel.editor.blocks.updateBlock(destination.replaceId, { props: item.props });
                afterId = destination.replaceId;
              } else {
                let placement: PanelDestination;
                if (destination.placement) {
                  const { parentId } = destination.placement;
                  const nextId =
                    destination.placement.kind === "between" ? destination.placement.nextId : null;
                  placement = {
                    parentId: parentId === panel.rootBlockId ? null : parentId,
                    beforeId: nextId ?? undefined,
                  };
                } else {
                  placement = panel.blocks.getInsertionDestinationAfter(afterId);
                }
                afterId = panel.blocks.insertBlock(
                  { id: blockIds?.[index], type: item.type, props: item.props },
                  placement,
                ).id;
              }
            });
            return;
          }
          const zIndex =
            Math.max(0, ...panel.elements.getElements().map((element) => element.zIndex)) + 1;
          // Offset each inserted element and place the batch above existing canvas elements.
          const ids = prepared.map((item, index) => {
            if (item.kind !== "element") {
              throw new TypeError("Expected a prepared element");
            }
            return panel.elements.insertElement({
              type: item.type,
              frame: {
                x: destination.x + index * INSERTED_ELEMENT_OFFSET,
                y: destination.y + index * INSERTED_ELEMENT_OFFSET,
                width: item.width,
                height: item.height,
              },
              zIndex: zIndex + index,
              props: item.props,
            }).id;
          });
          panel.selection.set({ type: "selection", blocks: [], elements: ids });
        });
        // Restore the DOM selection only if the user has not changed it in the meantime.
        panel.selection.scheduleIfSelectionUnchanged(() => panel.selection.restoreDOM());
      } catch (error) {
        this.onError?.(error);
      }
    });
  }
}
