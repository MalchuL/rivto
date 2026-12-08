import { BlockHandleContext } from "@chulane/rivto-react";
import {
  Fragment,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { ModeManager, type EditorMode } from "@chulane/rivto";
import type { Panel } from "./panel-types";
import { EditorPanel, type ReactEditorApi, type EditorPanelProps } from "@chulane/rivto-react";

import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "../../packages/react-rivto-editor/src/components/ui/breadcrumb";

interface DemoPanel {
  panel: Panel;
  mode: ModeManager;
}

interface DemoEditorPanelsProps extends Omit<
  EditorPanelProps,
  "editor" | "panel" | "mode" | "children"
> {
  editor: ReactEditorApi;
  documentTitle: ReactNode;
  /**
   * Places navigation and the heading within the active panel chrome.
   *
   * @param header - Breadcrumb navigation and the current page heading.
   * @returns Toolbar, supplied header, and editor surface in display order.
   */
  children: (header: ReactNode) => ReactNode;
  /**
   * Publishes the active panel's mode and document scope before browser paint.
   *
   * The subscription follows the active panel and ends on replacement or unmount.
   *
   * @param mode - Current mode of the active panel.
   * @param hasOpenBlock - Whether navigation displays a block rather than the document.
   * @returns Updates the caller's presentation state.
   */
  onPresentationChange: (mode: EditorMode, hasOpenBlock: boolean) => void;
}

/* <NO-COMMIT>
 * У документа и открытого из него блока разные записи навигации и режимы.
 * Возврат по хлебным крошкам использует сохранённую группу холста, поэтому
 * открытие и возврат не занимают шаг Undo.
 * </NO-COMMIT> */
/**
 * Application navigation example with a separate element group for each opened block.
 * Panel records and modes are retained while the demo is mounted; element groups
 * belong to the document and are reused when returning through breadcrumbs.
 *
 * Opening a new block creates its persisted element group without an undo entry.
 * The caller retains ownership of the supplied editor.
 *
 * @param props - Navigation host configuration; remaining options pass to EditorPanel.
 * @param props.editor - Editor shared by the retained panel records.
 * @param props.rootBlockId - Optional document page whose children form the root panel.
 * @param props.documentTitle - Journal date displayed as the document title and root breadcrumb.
 * @param props.children - Renders panel content with navigation and its current heading.
 * @param props.onPresentationChange - Receives the active panel mode and scope before paint.
 * @returns Breadcrumb navigation and active panel with handle-driven block opening.
 */
export function DemoEditorPanels({
  editor,
  children,
  documentTitle,
  onPresentationChange,
  /* <NO-COMMIT>
   * Исходная запись навигации обозначается null даже у подготовленной страницы.
   * ID её скрытого корня приходит от владельца документа отдельно.
   * </NO-COMMIT> */
  rootBlockId,
  ...props
}: DemoEditorPanelsProps) {
  const handleOptions = useContext(BlockHandleContext);
  const [state, setState] = useState(() => {
    const root: DemoPanel = {
      panel: {
        id: crypto.randomUUID(),
        documentId: editor.getDocument().id,
        rootBlockId: null,
        rootElementId: null,
      },
      mode: new ModeManager(),
    };
    return { entries: new Map<string | null, DemoPanel>([[null, root]]), active: root };
  });
  const openBlock = useCallback(
    (blockId: string | null) => {
      let next = state.entries.get(blockId);
      if (!next) {
        // Navigation creates a container without adding an undo step for opening a Panel.
        const group = editor.history.batchUpdatesWithoutHistory(() =>
          editor.elements.insertElement({
            type: "group",
            frame: { x: 0, y: 0, width: 1, height: 1 },
            zIndex: 0,
          }),
        );
        next = {
          panel: {
            id: crypto.randomUUID(),
            documentId: editor.getDocument().id,
            rootBlockId: blockId,
            rootElementId: group.id,
          },
          mode: new ModeManager(state.active.mode.get()),
        };
      }
      const destination = next;
      setState((previous) => {
        if (previous.active === destination) {
          return previous;
        }
        const entries = new Map(previous.entries);
        entries.set(blockId, destination);
        return { entries, active: destination };
      });
    },
    [editor, state],
  );
  const { active } = state;
  useLayoutEffect(() => {
    /**
     * Copies the retained panel's current mode into its parent's presentation.
     *
     * @returns Publishes mode and scope without reading the rendered subtree.
     */
    const publish = () => {
      onPresentationChange(active.mode.get(), active.panel.rootBlockId !== null);
    };
    publish();
    return active.mode.subscribe(publish);
  }, [active, onPresentationChange]);
  const blockId = active.panel.rootBlockId;
  /* <NO-COMMIT>
   * Путь строится от открытого блока до границы этой страницы. Служебное имя
   * контейнера не появляется рядом с датой журнала в хлебных крошках.
   * </NO-COMMIT> */
  const path = usePanelPath(editor, blockId, rootBlockId);
  useEffect(() => {
    if (blockId && !editor.blocks.getBlockNode(blockId)) {
      openBlock(null);
    }
  }, [editor, blockId, path, openBlock]);
  const header = (
    <header
      className="demo-panel-header"
      data-panel-root={blockId ?? ""}
      data-panel-element-root={active.panel.rootElementId ?? ""}
    >
      {blockId && (
        <Breadcrumb aria-label="Panel breadcrumbs" className="rivto-ui demo-panel-breadcrumb">
          <BreadcrumbList>
            {[null, ...(JSON.parse(path) as string[])].map((id, index, ids) => (
              <Fragment key={id ?? "document"}>
                {index > 0 && <BreadcrumbSeparator />}
                <BreadcrumbItem>
                  {index === ids.length - 1 ? (
                    <BreadcrumbPage>
                      <PanelTitle editor={editor} blockId={id} />
                    </BreadcrumbPage>
                  ) : (
                    <BreadcrumbLink asChild>
                      <button type="button" onClick={() => openBlock(id)}>
                        {id ? <PanelTitle editor={editor} blockId={id} /> : documentTitle}
                      </button>
                    </BreadcrumbLink>
                  )}
                </BreadcrumbItem>
              </Fragment>
            ))}
          </BreadcrumbList>
        </Breadcrumb>
      )}
      <h1 className="journal-date" data-document-title={!blockId || undefined}>
        {blockId ? <PanelTitle editor={editor} blockId={blockId} /> : documentTitle}
      </h1>
    </header>
  );
  return (
    <EditorPanel
      {...props}
      key={active.panel.id}
      editor={editor}
      /* <NO-COMMIT>
       * Панель показывает детей открытого блока, а при возврате к документу —
       * детей исходной страницы. Возврат не открывает рядом с ними хранилище
       * заметок.
       * </NO-COMMIT> */
      rootBlockId={blockId ?? rootBlockId}
      rootElementId={active.panel.rootElementId}
      mode={active.mode}
    >
      <BlockHandleContext.Provider value={{ ...handleOptions, onOpen: openBlock }}>
        {children(header)}
      </BlockHandleContext.Provider>
    </EditorPanel>
  );
}

/* <NO-COMMIT>
 * Подписка следит за иерархией, но снимок содержит только цепочку предков.
 * Перенос соседней заметки не меняет строку пути этого блока.
 * </NO-COMMIT> */
/**
 * Observes the active block's ancestor IDs without reading the document forest.
 *
 * The serialized snapshot remains equal across unrelated structure changes.
 *
 * @param editor - Editor whose live hierarchy supplies the path.
 * @param blockId - Open block ID, or null for the document page.
 * @param rootBlockId - Optional document page root excluded from breadcrumbs.
 * @returns Serialized ancestor IDs in document-to-block order, including the block.
 */
function usePanelPath(
  editor: ReactEditorApi,
  blockId: string | null,
  rootBlockId?: string,
): string {
  const subscribe = useCallback(
    (listener: () => void) => editor.blocks.subscribeStructure(listener),
    [editor],
  );
  const snapshot = useCallback(() => {
    const ids: string[] = [];
    let id = blockId;
    /* <NO-COMMIT>
     * Добавляем найденные ID в начало, чтобы показать родителей перед потомком.
     * Удалённый узел прерывает обход, а скрытый корень вовсе не попадает в
     * цепочку.
     * </NO-COMMIT> */
    while (id && id !== rootBlockId && editor.blocks.getBlockNode(id)) {
      ids.unshift(id);
      id = editor.blocks.getParentId(id) ?? null;
    }
    return JSON.stringify(ids);
  /* <NO-COMMIT>
   * Граница страницы входит в зависимости снимка: тот же открытый блок при
   * смене корня панели может получить более короткий путь.
   * </NO-COMMIT> */
  }, [editor, blockId, rootBlockId]);
  return useSyncExternalStore(subscribe, snapshot, snapshot);
}

/**
 * Observes a block's own content for a live heading or breadcrumb label.
 *
 * @param props - Label source.
 * @param props.editor - Editor containing the block.
 * @param props.blockId - Persisted block ID, or null for the document fallback.
 * @returns Block content, its type when empty, or a missing-block label.
 */
function PanelTitle({ editor, blockId }: { editor: ReactEditorApi; blockId: string | null }) {
  const subscribe = useCallback(
    (listener: () => void) =>
      blockId ? editor.blocks.subscribeBlockNode(blockId, listener) : () => undefined,
    [editor, blockId],
  );
  const snapshot = useCallback(
    () => (blockId ? editor.blocks.getBlockNode(blockId) : undefined),
    [editor, blockId],
  );
  const block = useSyncExternalStore(subscribe, snapshot, snapshot);
  if (!blockId) {
    return "Document";
  }
  return block ? block.content || block.type : "Deleted block";
}
