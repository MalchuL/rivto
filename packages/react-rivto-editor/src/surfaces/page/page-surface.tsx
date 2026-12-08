import { BlockEditor, BlockEditorEnd, type BlockVirtualizationOptions } from "@chulane/rivto-page";
/* <NO-COMMIT>
 * Один BlockEditor может быть основным документом с ролью main или частью
 * карточки с собственным оформлением. Пустое содержимое хост передаёт как
 * React-узел, который появится внутри поверхности.
 * </NO-COMMIT> */
import type { HTMLAttributes, ReactNode } from "react";
import { SurfaceBoundary } from "../surface";
import { useReactPanelContext } from "../../hooks/editor/use-react-panel-context";
import { ESTIMATED_ROOT_HEIGHT } from "./page-virtualization-context";
import { usePageVirtualization } from "../../hooks/editor/use-page-virtualization";
import { useEditorRoot, useRootBlockIds } from "../../hooks";

const PAGE_SURFACE_CLASS = "page-surface";

/**
 * Renders the collaborative document as a nested writing page.
 *
 * The host supplies concrete content, container layouts and panel operations.
 * Page owns structural rendering, addressed descendants and optional root
 * windowing. The existing panel owns the controller outside React render;
 * this view borrows its attachment and never creates a second document tree.
 * Page-end insertion is available only for complete-document views or a hidden
 * subtree root whose insertion commands remain bounded to that root's children.
 *
 * @returns The sole Page surface implementation inside the existing extension boundary.
 * @throws Propagates host-context, attachment and rendering failures.
 */
export function PageSurface() {
  return (
    <SurfaceBoundary type="block">
      {/* <NO-COMMIT>
       * Только PageSurface задаёт этот набор признаков основной страницы. Так
       * вложенная заметка может использовать тот же BlockEditor, сохраняя
       * собственную ширину и отдельную кнопку для пустого состояния.
       * </NO-COMMIT> */}
      <PageSurfaceContent
        className={PAGE_SURFACE_CLASS}
        role="main"
        aria-label="Document editor"
        data-rivto-page-editor-root
        pageEndSlot
      />
    </SurfaceBoundary>
  );
}

/* <NO-COMMIT>
 * Хост выбирает имя, роль и класс DOM-корня. Модель блоков и операции редактора
 * приходят из контекста панели, поэтому новое оформление не создаёт второе
 * дерево документа.
 * </NO-COMMIT> */
/** Native root attributes used by the document and embedded Page presentations. */
interface PageSurfaceContentProps extends Pick<
  HTMLAttributes<HTMLDivElement>,
  "className" | "role" | "aria-label"
> {
  /* <NO-COMMIT>
   * При переходе каретки между дневниковыми страницами поиск ориентируется на
   * этот маркер. Его отсутствие у заметки позволяет миновать её редактор, даже
   * если он расположен ближе в DOM.
   * </NO-COMMIT> */
  /** Marks the document Page for cross-journal caret navigation. */
  readonly "data-rivto-page-editor-root"?: true;
  /* <NO-COMMIT>
   * Флаг разрешает создать слот в конце подходящей панели. Без него заметка
   * может показать собственную кнопку, и расширение завершающих строк не
   * добавит туда кнопки основной страницы.
   * </NO-COMMIT> */
  /** Whether registered Page extensions receive the trailing-control slot. */
  readonly pageEndSlot?: true;
  /* <NO-COMMIT>
   * Содержимое пустой панели остаётся внутри цели для переноса. Например, куда
   * бы пользователь ни навёл файл на кнопку пустой заметки, принимающим
   * родителем будет корень её панели.
   * </NO-COMMIT> */
  /** Host controls rendered inside the registered drop surface while the root list is empty. */
  readonly emptyContent?: ReactNode;
}

/* <NO-COMMIT>
 * Порог виртуализации сравнивается с числом видимых для панели корней модели. У
 * заметки это дети её контейнера: размер остального документа не должен сам по
 * себе включать виртуализацию короткой заметки.
 * </NO-COMMIT> */
/**
 * Attaches the panel-owned Page controller and its ending slot to one DOM root.
 *
 * Root IDs identify the empty state, final root, and whether the host's windowing
 * threshold is reached. Page independently observes the addressed model, so
 * unmounted selection stays in the panel. Native root attributes identify this occurrence
 * for cross-journal navigation and host event routing.
 *
 * @param props - Native root attributes and optional trailing Page controls.
 * @param props.className - Presentation-owned root class.
 * @param props.role - Accessible landmark role for this occurrence.
 * @param props.aria-label - Accessible name retained by the panel root.
 * @param props.data-rivto-page-editor-root - Optional cross-journal navigation marker.
 * @param props.pageEndSlot - Whether the occurrence exposes the Page ending slot.
 * @param props.emptyContent - Optional content for the panel's empty drop area.
 * @returns One registered editor landmark containing the Page forest and optional ending slot.
 * @throws Propagates controller lifecycle, model reads and renderer failures.
 */
export function PageSurfaceContent(props: PageSurfaceContentProps) {
  /* <NO-COMMIT>
   * pageEndSlot и emptyContent управляют тем, какие дочерние элементы появятся
   * внутри BlockEditor. Остальные параметры задают свойства его настоящего
   * корня, включая доступное имя.
   * </NO-COMMIT> */
  const { pageEndSlot, emptyContent, ...rootAttributes } = props;
  const rootIds = useRootBlockIds();
  const { reactPanel } = useReactPanelContext();
  const { rootBlockId } = reactPanel;
  const { ref } = useEditorRoot();
  const settings = usePageVirtualization();
  let virtualization: BlockVirtualizationOptions | undefined;
  if (
    settings.threshold === true ||
    (typeof settings.threshold === "number" && rootIds.length >= settings.threshold)
  ) {
    virtualization = { estimateSize: ESTIMATED_ROOT_HEIGHT, overscan: settings.overscan };
  }

  /* <NO-COMMIT>
   * У панели один DOM-корень для фокуса, событий и определения места вставки.
   * Когда он пуст, целью переноса служит rootBlockId этой панели, а для всего
   * документа родитель равен null.
   * </NO-COMMIT> */
  /* <NO-COMMIT>
   * Признак пустоты зависит от числа корневых блоков в модели панели. Даже если
   * виртуализация скрыла строки за пределами окна, поверхность с блоками не
   * превратится в пустую зону для броска.
   * </NO-COMMIT> */
  /*
   * `ref` registers the same element as the EditorPanel DOM/event root.
   * Root attributes preserve the owning presentation's styling and landmark.
   * The document presentation's `data-rivto-page-editor-root` is
   * PAGE_EDITOR_ROOT_ATTRIBUTE in constants.ts; PAGE_EDITOR_ROOT_SELECTOR uses
   * it for cross-journal caret navigation.
   * `data-empty` exposes document emptiness to styles and integration tests.
   * `role` and `aria-label` preserve the accessible editor landmark.
   * The Page root's tabIndex permits structural focus without tab-order noise.
   */
  return (
    <BlockEditor
      {...rootAttributes}
      editor={reactPanel.page}
      emptyDropParentId={rootBlockId ?? null}
      ref={ref}
      virtualization={virtualization}
      data-rivto-surface="block"
      data-empty={rootIds.length ? undefined : "true"}
    >
      {/* <NO-COMMIT>
       * После удаления последнего ребёнка заметки здесь снова появляется
       * кнопка. Если бросить на неё PNG, первый ребёнок будет изображением.
       * После Undo область опять пуста, и Enter на кнопке создаст пишущий блок.
       * </NO-COMMIT> */}
      {rootIds.length === 0 && emptyContent}
      {/* <NO-COMMIT>
       * Даже при включённом флаге слот доступен лишь для всего документа или
       * для детей существующего скрытого корня. Если панель показывает сам
       * корень, вставка за ним вышла бы за пределы её поддерева.
       * </NO-COMMIT> */}
      {/* PAGE_END_SLOT_ATTRIBUTE in constants.ts marks the TrailingBlock portal target.
       * Used to add "Add block" buttons at the end of the page.
       */}
      {pageEndSlot &&
        (rootBlockId === undefined ||
          (!reactPanel.blocks.hasBlock(rootBlockId) &&
            reactPanel.document.blocks.hasBlock(rootBlockId))) && (
          <PageEndSlot blockId={rootIds.at(-1)} />
        )}
    </BlockEditor>
  );
}

/** Canonical final root for the existing host trailing-control slot. */
interface PageEndSlotProps {
  readonly blockId: string | undefined;
}

/**
 * Makes the existing trailing-control slot accept end insertion without a spacer.
 *
 * Empty views keep their root-owned empty destination. Populated views bind the
 * actual final root's canonical boundary to the same slot used by trailing controls.
 *
 * @param props - Last displayed root in this panel's scope.
 * @param props.blockId - Last root, or undefined for an empty view.
 * @returns One unchanged page-end slot with optional declarative drop registration.
 */
function PageEndSlot({ blockId }: PageEndSlotProps) {
  return (
    <BlockEditorEnd blockId={blockId}>
      <div data-page-end-slot="true" />
    </BlockEditorEnd>
  );
}
