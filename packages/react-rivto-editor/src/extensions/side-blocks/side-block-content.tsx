/* <NO-COMMIT>
 * Заметке нужен список блоков Page с теми же рендерами, выделением и целями
 * переноса. Корни списка оформляем как карточки в реестре вложенной панели,
 * чтобы оформление не появилось на основной странице.
 * </NO-COMMIT> */
import type { BlockWrapperProps } from "@chulane/rivto-page";
import { useLayoutEffect, type ReactNode } from "react";
import { useRootBlockIds } from "../../hooks";
import { useReactPanelContext } from "../../hooks/editor/use-react-panel-context";
import { PageSurfaceContent } from "../../surfaces/page/page-surface";
import { SideBlockCard } from "./side-block-card";

/* <NO-COMMIT>
 * Если контейнер заметки пуст, хост может поместить кнопку первого блока прямо
 * в пустую зону списка. После вставки её место занимают строки Page.
 * </NO-COMMIT> */
/** Presentation shown inside the side panel while its scoped root has no children. */
type SideBlockContentProps = { readonly emptyContent?: ReactNode };

/* <NO-COMMIT>
 * Общая поверхность даёт заметке доступную область «Block editor» и
 * виртуализируемый список. Маркер основной страницы и её конечная строка с
 * кнопками здесь мешали бы навигации между редакторами.
 * </NO-COMMIT> */
/**
 * Renders the side collection using the panel's registered Page layouts.
 *
 * The panel owns the Page controller. This component borrows its attachment and
 * installs a card wrapper for this view until it unmounts.
 *
 * @param props - Optional presentation for an empty side collection.
 * @param props.emptyContent - Content shown inside the Page drop surface until its first root is inserted.
 * @returns The side block forest with the same registered layouts as the page.
 */
export function SideBlockContent({ emptyContent }: SideBlockContentProps) {
  const { reactPanel: panel } = useReactPanelContext();
  /* <NO-COMMIT>
   * Регистрируем карточку перед показом кадра и только в реестре этой панели.
   * Видимые корни получают рамки при первом показе, даже если основной редактор
   * уже смонтирован.
   * </NO-COMMIT> */
  useLayoutEffect(
    /* <NO-COMMIT>
     * Результат регистрации служит очисткой эффекта. При замене панели React
     * снимет обёртку с прежнего реестра, даже если новая панель показывает тот
     * же контейнер.
     * </NO-COMMIT> */
    () => panel.page.wrappers.register({ component: SideBlockPageCard, priority: 100 }),
    [panel],
  );
  return <PageSurfaceContent className="rivto-side-block-content" emptyContent={emptyContent} />;
}

/* <NO-COMMIT>
 * Карточка нужна каждой непосредственной дочерней строке контейнера заметки.
 * Более глубокие потомки остаются внутри родительской карточки. При переносе
 * строки между уровнями её роль меняется.
 * </NO-COMMIT> */
/**
 * Wraps each side root in a card while leaving nested Page layouts intact.
 *
 * @param props - Page node and its existing composed subtree.
 * @param props.block - Node determining whether this occurrence is a side root.
 * @param props.children - Existing Page-owned block shell and descendants.
 * @returns A root card or the unchanged nested subtree.
 */
function SideBlockPageCard({ block, children }: BlockWrapperProps) {
  const roots = useRootBlockIds();
  if (!roots.includes(block.id)) {
    return children;
  }
  /* <NO-COMMIT>
   * У рамки остаётся blockId для меню, а DOM-атрибут принадлежит строке внутри.
   * Иначе поиск строки для выделения или перетаскивания мог бы остановиться на
   * рамке с тем же ID.
   * </NO-COMMIT> */
  return (
    <SideBlockCard blockId={block.id} className="rivto-side-block-card" data-block-id={undefined}>
      {children}
    </SideBlockCard>
  );
}
