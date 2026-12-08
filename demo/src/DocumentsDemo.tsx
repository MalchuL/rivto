import { paragraphBlockFactory } from "@chulane/rivto-react/block-factories";
import { ModeManager } from "@chulane/rivto";
import { BroadcastChannelProvider, WebRTCProvider, YjsDocumentRegistry } from "@chulane/crdt-doc";
import { DocumentStorage, type DocumentModel } from "@chulane/document-model";
import {
  /* <NO-COMMIT>
   * Браузерный пример может создать заметку через редактор открытого документа.
   * Та же операция создаёт контейнер и привязку, поэтому другие представления
   * получают согласованные ID.
   * </NO-COMMIT> */
  createEditableSideBlock,
  createReactEditor,
  edgelessPreset,
  EditorStorage,
  EditorStorageContext,
  EditorPanel,
  EMBEDDING_BLOCK_TYPE,
  embeddingExtension,
  /* <NO-COMMIT>
   * Для повторно открытого документа читаем сохранённые ID корней. Они
   * позволяют отличить страницу создателя от новой пары с тем же видимым
   * текстом.
   * </NO-COMMIT> */
  getSideBlockPage,
  pageDragExtension,
  /* <NO-COMMIT>
   * Подготовка выполняется при создании источника, до открытия панелей.
   * Встраивания продолжают адресовать исходные блоки по прежним ID.
   * </NO-COMMIT> */
  prepareSideBlockPage,
  standardPreset,
  type ReactEditorApi,
  type EditorAcquisition,
  /* <NO-COMMIT>
   * Достаточно передать в панель pageRootId из полученной пары: второй корень
   * хранит содержимое заметок и не входит в верхний уровень Page.
   * </NO-COMMIT> */
  type SideBlockPage,
} from "@chulane/rivto-react";
import { useEffect, useState } from "react";
import { DBDocumentModel, DemoDatabase } from "./database";
import { DemoEditorSurface } from "./editor-surface";
/* <NO-COMMIT>
 * Для нескольких документов важно разделить настройку линий и ожидание данных.
 * Первую делят панели приложения, второе относится к конкретному документу в
 * комнате.
 * </NO-COMMIT> */
import {
  DemoSideLayoutConnectorModeControl,
  demoSideBlockExtensions,
  waitForSideBlockPage,
} from "./extensions/side-blocks";

interface Pane {
  readonly mode: ModeManager;
  id: string;
  instanceId: string;
  readonly reactEditor: ReactEditorApi;
  /* <NO-COMMIT>
   * Повторное открытие создаёт новый instanceId панели, но сохраняет pageRootId
   * документа. Поэтому обе панели редактируют одних и тех же детей.
   * </NO-COMMIT> */
  readonly pageRootId?: string;
  /**
   * Releases the pane's editor and document resources asynchronously.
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
  /* <NO-COMMIT>
   * Флаг влияет и на создание документа, и на открытие вкладок. При наличии
   * sideBlocks панель ждёт корни даже на клиенте с join=1.
   * </NO-COMMIT> */
  const sideBlocks = params.has("sideBlocks");
  const [runtime, setRuntime] = useState<Runtime>();
  const [panes, setPanes] = useState<Pane[]>([]);
  const [activeTab, setActiveTab] = useState<string>();
  const [ids, setIds] = useState<string[]>([]);
  const [error, setError] = useState<string>();
  useEffect(() => {
    let active = true;
    /* <NO-COMMIT>
     * Сигнал общий для открытий в пределах этого монтирования. Закрытие демо
     * прерывает в том числе вкладку, которая ещё ждёт первого обновления от
     * создателя.
     * </NO-COMMIT> */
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
            /* <NO-COMMIT>
             * У каждого редактора документа свой реестр заметок. Значение false
             * оставляет контекстное меню блока, но пропускает отдельное
             * расширение обсуждений холста.
             * </NO-COMMIT> */
            ...(sideBlocks ? demoSideBlockExtensions(false) : []),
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
    const open = async (id: string) => {
      if (!active) {
        return;
      }
      const acquisition = await editor.acquireEditor(id);
      if (!active) {
        await acquisition.release();
        return;
      }
      /* <NO-COMMIT>
       * Редактор уже получен из кеша, но во второй вкладке могли ещё не
       * появиться корни создателя. Панель публикуется лишь после чтения
       * действительной пары из этого документа.
       * </NO-COMMIT> */
      let page: SideBlockPage | undefined;
      try {
        page = sideBlocks
          ? await waitForSideBlockPage(acquisition.editor.getDocument(), lifetime.signal)
          : undefined;
        /* <NO-COMMIT>
         * Пока ожидание завершалось, демо могли закрыть. Проверка перед
         * добавлением в livePanes исключает публикацию панели после завершения
         * её владельца.
         * </NO-COMMIT> */
        lifetime.signal.throwIfAborted();
      } catch (failure) {
        /* <NO-COMMIT>
         * При ошибке ожидания панели ещё нет в livePanes. Здесь освобождается
         * именно полученная ссылка на редактор, которую обычное закрытие панели
         * уже не заберёт.
         * </NO-COMMIT> */
        await acquisition.release();
        throw failure;
      }
      const pane: Pane = {
        id,
        instanceId: crypto.randomUUID(),
        reactEditor: acquisition.editor,
        /* <NO-COMMIT>
         * Сохраняем ID при открытии. Переключение вкладок меняет активную
         * панель и не создаёт ещё одну пару служебных корней в общем документе.
         * </NO-COMMIT> */
        pageRootId: page?.pageRootId,
        mode: new ModeManager(),
        release: acquisition.release,
      };
      livePanes.add(pane);
      setPanes((current) => [...current, pane]);
      setActiveTab(pane.instanceId);
    };
    const create = async (id: string, blocks: Parameters<DocumentStorage["create"]>[1]) => {
      const model = await storage.create(id, blocks);
      if (!active) {
        await model.destroy();
        return;
      }
      prepared.set(id, model);
      /* <NO-COMMIT>
       * Ресурсы создателя удерживают редактор до готовности панели. Подготовка
       * корней здесь использует операцию без истории: Undo сразу после открытия
       * оставляет исходный текст видимым.
       * </NO-COMMIT> */
      const seed = await editor.acquireEditor(id);
      try {
        lifetime.signal.throwIfAborted();
        if (sideBlocks) {
          prepareSideBlockPage(seed.editor);
        }
        seeded.set(id, seed);
      /* <NO-COMMIT>
       * Если подготовка прервана, ссылка ещё не передана в seeded. Освобождаем
       * её здесь, иначе кеш продолжит держать редактор без открытой панели.
       * </NO-COMMIT> */
      } catch (failure) {
        await seed.release();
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
    /* <NO-COMMIT>
     * По livePanes можно сопоставить экземпляры двух панелей с действительными
     * корнями их документов. Это различает общую страницу и две независимые
     * страницы с одинаковым текстом.
     * </NO-COMMIT> */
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
      /* <NO-COMMIT>
       * Сначала отменяем ожидание удалённых корней. Тогда подписка ожидающей
       * вкладки снимается и полученная ссылка на редактор освобождается при
       * завершении открытия.
       * </NO-COMMIT> */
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
    /* <NO-COMMIT>
     * При закрытии демо отмена открытия ожидаема. Другую причину отказа
     * показываем в баннере, чтобы отказ синхронизации не выглядел как пустая
     * панель.
     * </NO-COMMIT> */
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
          {/* <NO-COMMIT>
           * Один селектор над вкладками меняет представление линий для всех
           * панелей этой страницы браузера. Выбор действует и при переключении
           * активного документа.
           * </NO-COMMIT> */}
          {sideBlocks && <DemoSideLayoutConnectorModeControl />}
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
                  /* <NO-COMMIT>
                   * Для Page и Edgeless используется один корень документа.
                   * Неактивную вкладку можно сохранить смонтированной и позже
                   * вернуть к тому же поддереву.
                   * </NO-COMMIT> */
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
