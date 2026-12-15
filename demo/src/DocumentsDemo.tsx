import { paragraphBlockFactory } from "@chulane/rivto-react/block-factories";
import { ModeManager } from "@chulane/rivto";
import { BroadcastChannelProvider, WebRTCProvider, YjsDocumentRegistry } from "@chulane/crdt-doc";
import { DocumentStorage, type DocumentModel } from "@chulane/document-model";
import {
  createReactEditor,
  edgelessPreset,
  EditorStorage,
  EditorStorageContext,
  EditorPanel,
  EMBEDDING_BLOCK_TYPE,
  embeddingExtension,
  pageDragExtension,
  standardPreset,
  type ReactEditorApi,
  type EditorAcquisition,
  createEditableSideBlock,
  type SideBlockPage,
  getSideBlockPage,
  prepareSideBlockPage,
  waitForSideBlockPage,
} from "@chulane/rivto-react";
import { useEffect, useState } from "react";
import { DBDocumentModel, DemoDatabase } from "./database";
import { DemoEditorSurface } from "./editor-surface";
import { DemoEditorSideConnectorModeControl } from "./editor-sides/side-connector-mode";
import { demoSideBlockExtensions } from "./editor-sides/side-block-extensions";

interface Pane {
  readonly mode: ModeManager;
  id: string;
  instanceId: string;
  readonly reactEditor: ReactEditorApi;
  /** Authored Page root received from the document creator, omitted without side blocks. */
  readonly pageRootId?: string;
  /**
   * Releases the pane's editor and document resources asynchronously.
   *
   * @returns Resolves when this pane has released its editor acquisition.
   * @throws If the editor cache fails to release its resources.
   */
  release(): Promise<void>;
}
interface Runtime {
  storage: DocumentStorage;
  editor: EditorStorage;
  seeded: Map<string, EditorAcquisition>;
}

/** Session-only demo: document views acquire models and all tabs share one runtime. */
export function DocumentsDemo() {
  const params = new URLSearchParams(window.location.search);
  const room = params.get("room") ?? "embedding-demo";
  const tabs = params.get("tabs") === "1";
  const sideBlocks = params.has("sideBlocks");
  const [runtime, setRuntime] = useState<Runtime>();
  const [panes, setPanes] = useState<Pane[]>([]);
  const [activeTab, setActiveTab] = useState<string>();
  const [ids, setIds] = useState<string[]>([]);
  const [error, setError] = useState<string>();
  useEffect(() => {
    let active = true;
    const lifetime = new AbortController();
    const livePanes = new Set<Pane>();
    const channels = new Map<string, number>();
    const registry = new YjsDocumentRegistry(room);
    const database = new DemoDatabase(registry.root);
    const storage = new DocumentStorage({
      registry,
      createDocumentModel: (crdt) => new DBDocumentModel(crdt, database),
      lookupDocumentIds: async (blockId) => database.findDocumentIdsWithBlock(blockId),
      createProviders: (channel) => {
        const provider =
          params.get("provider") === "webrtc"
            ? new WebRTCProvider(channel, {
                signaling: params.getAll("signaling").length
                  ? params.getAll("signaling")
                  : undefined,
              })
            : new BroadcastChannelProvider(channel);
        channels.set(channel, (channels.get(channel) ?? 0) + 1);
        return [provider];
      },
      onError: (failure) => {
        if (active) {
          setError(String(failure));
        }
      },
    });
    const prepared = new Map<string, DocumentModel>();
    const editor = new EditorStorage({
      openDocument: async (id) => {
        const document = prepared.get(id);
        prepared.delete(id);
        return document ?? storage.openDocument(id);
      },
      lookupDocumentIds: (id, options) => storage.findDocumentIdsWithBlock(id, options),
      subscribeDocumentIds: (listener) => {
        const registrySubscription = storage.subscribe(listener);
        const databaseSubscription = database.subscribe(listener);
        return () => {
          registrySubscription();
          databaseSubscription();
        };
      },
      createEditor: (editor) =>
        createReactEditor({
          editor,
          extensions: [
            standardPreset(),
            pageDragExtension(),
            ...edgelessPreset(),
            embeddingExtension(),
            ...(sideBlocks ? demoSideBlockExtensions({ commentsMenuOnly: true }) : []),
          ],
        }),
    });
    const seeded = new Map<string, EditorAcquisition>();
    setRuntime({ storage, editor, seeded });
    const refresh = () => {
      if (active) {
        setIds(storage.getDocumentIds());
      }
    };
    const unsubscribe = storage.subscribe(() => {
      storage.getDocumentIds().forEach((id) => database.openDocument(id));
      refresh();
    });
    /**
     * Acquires one view and waits for the creator's prepared Page before publishing it.
     *
     * @param id - Registered document to display in a new pane.
     * @returns Resolves after publishing the pane or releasing a late acquisition on unmount.
     * @throws If acquisition fails or waiting for the shared Page fails or is cancelled.
     */
    const open = async (id: string) => {
      if (!active) {
        return;
      }
      const acquisition = await editor.acquireEditor(id);
      if (!active) {
        await acquisition.release();
        return;
      }
      let page: SideBlockPage | undefined;
      try {
        page = sideBlocks
          ? await waitForSideBlockPage(acquisition.editor.getDocument(), lifetime.signal)
          : undefined;
        lifetime.signal.throwIfAborted();
      } catch (failure) {
        await acquisition.release();
        throw failure;
      }
      const pane: Pane = {
        id,
        instanceId: crypto.randomUUID(),
        reactEditor: acquisition.editor,
        pageRootId: page?.pageRootId,
        mode: new ModeManager(),
        release: acquisition.release,
      };
      livePanes.add(pane);
      setPanes((current) => [...current, pane]);
      setActiveTab(pane.instanceId);
    };
    /**
     * Seeds a new document and retains its prepared editor until the first pane is ready.
     *
     * @param id - Document ID to register in this room.
     * @param blocks - Initial authored content to place inside the Page when enabled.
     * @returns Resolves after retaining the seed or destroying a late model on unmount.
     * @throws If creation, acquisition, preparation or cleanup fails or preparation is cancelled.
     */
    const create = async (id: string, blocks: Parameters<DocumentStorage["create"]>[1]) => {
      const model = await storage.create(id, blocks);
      if (!active) {
        await model.destroy();
        return;
      }
      prepared.set(id, model);
      const acquisition = await editor.acquireEditor(id);
      try {
        lifetime.signal.throwIfAborted();
        if (sideBlocks) {
          prepareSideBlockPage(acquisition.editor);
        }
        seeded.set(id, acquisition);
      } catch (failure) {
        await acquisition.release();
        throw failure;
      }
    };
    const seed = async () => {
      await storage.ready;
      if (!active) {
        return;
      }
      if (params.get("join") !== "1") {
        const sourceId = `${room}:source-block`;
        await create("source", [
          {
            id: sourceId,
            ...paragraphBlockFactory.createEmptyBlock(),
            content: "Source text",
            children: Array.from(
              { length: 2 + Number(params.get("repeat") ?? 0) },
              (value, index) => ({
                id: `${room}:child-${index}`,
                ...paragraphBlockFactory.createEmptyBlock(),
                content: `Source child ${index}`,
              }),
            ),
          },
        ]);
        await create("references", [
          {
            id: `${room}:reference-heading`,
            ...paragraphBlockFactory.createEmptyBlock(),
            content: "Live source references",
          },
          {
            id: `${room}:embed-1`,
            type: EMBEDDING_BLOCK_TYPE,
            props: { targetDocumentId: "source", targetBlockId: sourceId },
          },
          {
            id: `${room}:embed-2`,
            type: EMBEDDING_BLOCK_TYPE,
            props: { targetDocumentId: "source", targetBlockId: sourceId },
          },
        ]);
        await open("source");
        await open("references");
      }
      const user = params.get("user");
      if (user) {
        const id = `private-${user}`;
        await create(id, [
          {
            id: `${room}:source-block`,
            ...paragraphBlockFactory.createEmptyBlock(),
            content: `Only opened by ${user}`,
          },
        ]);
        await open(id);
      }
      refresh();
    };
    void seed().catch((failure) => {
      if (active) {
        setError(String(failure));
      }
    });
    const inspection = {
      storage,
      registry,
      panes: livePanes,
      open,
      editor,
      database,
      channels,
      getSideBlockPage,
      createEditableSideBlock,
    };
    (window as unknown as { __rivtoDocuments?: typeof inspection }).__rivtoDocuments = inspection;
    return () => {
      active = false;
      lifetime.abort();
      unsubscribe();
      delete (window as unknown as { __rivtoDocuments?: unknown }).__rivtoDocuments;
      void editor
        .destroy()
        .then(() => storage.destroy())
        .catch(console.error);
    };
    // Route options are fixed for this demo mount.
  }, []);

  const open = (id: string) => {
    const inspection = (
      window as unknown as {
        __rivtoDocuments?: {
          /**
           * Opens the requested persisted document in the document demo.
           *
           * @param id - Stable ID of the record or registration to access.
           */
          open(id: string): Promise<void>;
        };
      }
    ).__rivtoDocuments;
    void inspection?.open(id).catch((failure) => {
      if (!(failure instanceof DOMException && failure.name === "AbortError")) {
        setError(String(failure));
      }
    });
  };
  const close = (pane: Pane) => {
    setPanes((current) => {
      const next = current.filter((entry) => entry !== pane);
      if (activeTab === pane.instanceId) {
        setActiveTab(next[0]?.instanceId);
      }
      return next;
    });
    (window as unknown as { __rivtoDocuments: { panes: Set<Pane> } }).__rivtoDocuments.panes.delete(
      pane,
    );
    void pane.release().catch(console.error);
    const seed = runtime?.seeded.get(pane.id);
    if (seed && !panes.some((other) => other !== pane && other.id === pane.id)) {
      runtime!.seeded.delete(pane.id);
      void seed.release().catch(console.error);
    }
  };
  return (
    <EditorStorageContext.Provider value={runtime?.editor}>
      <div>
        <header className="sync-editor-banner">
          <span>Document views · room={room}</span>
          {sideBlocks && <DemoEditorSideConnectorModeControl />}
          {ids.map((id) => (
            <button type="button" key={id} onClick={() => open(id)}>
              Open {id}
            </button>
          ))}
          <span>Closed documents can be reopened.</span>
        </header>
        {error && <p role="alert">{error}</p>}
        {tabs && (
          <div role="tablist" aria-label="Open documents">
            {panes.map((pane) => (
              <button
                role="tab"
                type="button"
                key={pane.instanceId}
                aria-selected={activeTab === pane.instanceId}
                onClick={() => setActiveTab(pane.instanceId)}
              >
                {pane.id}
              </button>
            ))}
          </div>
        )}
        <div className="multi-editor-page">
          {runtime &&
            panes.map((pane) => (
              <section
                className="multi-editor-pane"
                key={pane.instanceId}
                data-document-pane={pane.id}
                hidden={tabs && activeTab !== pane.instanceId}
              >
                <button type="button" onClick={() => close(pane)}>
                  Close {pane.id}
                </button>
                <button
                  type="button"
                  onClick={() => pane.mode.set(pane.mode.get() === "block" ? "edgeless" : "block")}
                >
                  Toggle mode
                </button>
                <EditorPanel
                  mode={pane.mode}
                  editor={pane.reactEditor}
                  rootBlockId={pane.pageRootId}
                  active={!tabs || activeTab === pane.instanceId}
                  onReady={() => {
                    const seed = runtime.seeded.get(pane.id);
                    if (seed) {
                      runtime.seeded.delete(pane.id);
                      void seed.release().catch(console.error);
                    }
                  }}
                >
                  <DemoEditorSurface />
                </EditorPanel>
              </section>
            ))}
        </div>
      </div>
    </EditorStorageContext.Provider>
  );
}
