/* <NO-COMMIT>
 * Боковая карточка передаёт команды общему меню Page. Поэтому добавленное
 * расширением действие получает ту же панель и те же правила выбора блоков, что
 * и при открытии меню в строке редактора.
 * </NO-COMMIT> */
import {
  useState,
  type HTMLAttributes,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
  type SyntheticEvent,
} from "react";
import { BLOCK_EDITOR_CLASSES } from "@chulane/rivto-page";
import { BlockContextMenu } from "../../components/block-handle/menu";
import { blockMenuTargets } from "../../managers/block-context-menu/targets";
import type { BlockContextMenuContext } from "../../managers/block-context-menu/types";
import { useReactPanel } from "../../hooks";
import { BLOCK_ID_ATTRIBUTE, BLOCK_ID_SELECTOR } from "../../constants";
import { isInPanel } from "../../panels/panel-dom";

/* <NO-COMMIT>
 * Внутри виджета может быть собственный data-block-id, в том числе ID другого
 * существующего блока. Команду адресуем ближайшей оболочке строки Page, на
 * которой есть и класс блока, и его ID.
 * </NO-COMMIT> */
/** Page-owned block shells, excluding block-like attributes inside rendered content. */
const BLOCK_SHELL_SELECTOR = `.${BLOCK_EDITOR_CLASSES.block}${BLOCK_ID_SELECTOR}`;

/* <NO-COMMIT>
 * Хост может оформить рамку и первым обработать щелчок или клавишу. Если его
 * обработчик отменил событие, карточка оставляет выбор меню за хостом.
 * </NO-COMMIT> */
/** Card attributes and its side-block identity. */
export interface SideBlockCardProps extends HTMLAttributes<HTMLDivElement> {
  /* <NO-COMMIT>
   * Это запасной адрес для свободного поля карточки. У события из дочерней
   * строки есть собственный ID, поэтому удаление ребёнка из его меню сохраняет
   * остальную карточку.
   * </NO-COMMIT> */
  /** Stable ID resolved within the containing side panel. */
  readonly blockId: string;
  /* <NO-COMMIT>
   * Дочернее представление сохраняет собственную разметку и фокусируемые
   * элементы. От них к рамке всплывают события открытия меню.
   * </NO-COMMIT> */
  /** Registered block content and optional card controls. */
  readonly children: ReactNode;
}

/* <NO-COMMIT>
 * Панель и адресаты выбираются в момент открытия. Координаты нужны порталу, а
 * ссылку на элемент храним только для возврата клавиатурного фокуса.
 * </NO-COMMIT> */
/** Captured target and screen position of the open block menu. */
interface SideBlockMenuState {
  /* <NO-COMMIT>
   * Общее меню получает панель, в которой произошло событие. Это важно при
   * совпадающих ID в разных документах или при выборе нескольких блоков.
   * </NO-COMMIT> */
  readonly context: BlockContextMenuContext;
  /* <NO-COMMIT>
   * Портал размещается относительно окна. Горизонтальную координату даёт
   * указатель либо левая граница элемента, вызвавшего меню с клавиатуры.
   * </NO-COMMIT> */
  readonly x: number;
  /* <NO-COMMIT>
   * Щелчок задаёт высоту точки открытия по clientY. При вызове с клавиатуры нет
   * координат курсора, поэтому меню открывается у нижней границы элемента.
   * </NO-COMMIT> */
  readonly y: number;
  /* <NO-COMMIT>
   * Ссылка может пережить удаление блока командой меню. Перед возвратом фокуса
   * нужно проверить, остался ли элемент внутри действующей панели.
   * </NO-COMMIT> */
  /** Original keyboard target to restore after dismissal while it remains mounted. */
  readonly focus?: HTMLElement;
}

/* <NO-COMMIT>
 * Меню для рамки и вложенных строк одно. Общий компонент получает контекст
 * выбранной строки, поэтому команды расширений, включая удаление и отменяемые
 * правки, работают и в глубине заметки.
 * </NO-COMMIT> */
/**
 * Displays a side block with the shared block context menu.
 *
 * @param props - Block identity, card attributes, and children.
 * @param props.blockId - Side block targeted by the context menu.
 * @param props.children - Content displayed inside the card.
 * @returns A card that opens registered block actions on context-menu input.
 */
export function SideBlockCard({ blockId, children, ...attributes }: SideBlockCardProps) {
  const { menu, openAt, closeMenu, ownsTarget } = useSideBlockMenu(blockId);
  /* <NO-COMMIT>
   * Обработчик приложения получает событие первым. Если оно пришло из редактора
   * внутри встраивания, внешняя карточка оставляет контекстное меню этому
   * редактору.
   * </NO-COMMIT> */
  /**
   * Captures the side block as the target of the shared menu.
   *
   * @param event - Browser context-menu event on this card.
   * @returns Opens the menu at the pointer position.
   */
  function openMenu(event: MouseEvent<HTMLDivElement>): void {
    attributes.onContextMenu?.(event);
    if (event.defaultPrevented || !ownsTarget(event.target)) {
      return;
    }
    openAt(event, event.clientX, event.clientY);
  }
  /* <NO-COMMIT>
   * ContextMenu и Shift+F10 адресуют строку, чей элемент имеет фокус.
   * Запоминаем именно элемент, чтобы Escape вернул пользователя к прежнему
   * месту ввода.
   * </NO-COMMIT> */
  /**
   * Opens the same menu from the standard keyboard context-menu shortcuts.
   *
   * @param event - Keyboard event originating inside this card.
   * @returns Opens the menu beside the focused element when the shortcut is available.
   */
  function openKeyboardMenu(event: KeyboardEvent<HTMLDivElement>): void {
    attributes.onKeyDown?.(event);
    if (
      event.defaultPrevented ||
      !ownsTarget(event.target) ||
      !(event.key === "ContextMenu" || (event.shiftKey && event.key === "F10"))
    ) {
      return;
    }
    const focus = event.target instanceof HTMLElement ? event.target : event.currentTarget;
    const bounds = focus.getBoundingClientRect();
    openAt(event, bounds.left, bounds.bottom, focus);
  }
  /* <NO-COMMIT>
   * У отдельной карточки рамка может сообщать ID. Когда настоящая строка Page
   * уже несёт этот атрибут, хост передаёт undefined и тем самым убирает его с
   * рамки.
   * </NO-COMMIT> */
  return (
    <div
      data-block-id={blockId}
      {...attributes}
      data-side-block-card
      onContextMenu={openMenu}
      onKeyDown={openKeyboardMenu}
    >
      {children}
      {menu && <BlockContextMenu {...menu} close={closeMenu} handle={null} />}
    </div>
  );
}

/* <NO-COMMIT>
 * Цели выбираются по выделению панели, откуда открыли меню. Если щелчок пришёл
 * по уже выделенному блоку, общая команда может охватить несколько выбранных
 * блоков заметки.
 * </NO-COMMIT> */
/**
 * Captures the current menu target and restores keyboard focus when it closes.
 *
 * @param blockId - Fallback root identity when the event has no nested block.
 * @returns Menu state, panel-bound event ownership and open/close callbacks.
 */
function useSideBlockMenu(blockId: string) {
  const panel = useReactPanel();
  const [menu, setMenu] = useState<SideBlockMenuState>();
  /* <NO-COMMIT>
   * Редактор встраивания физически лежит внутри карточки. Одной проверки
   * contains хватило бы, чтобы открыть меню заметки и на его тексте. Поэтому
   * проверяем также принадлежность ближайшей панели.
   * </NO-COMMIT> */
  /**
   * Keeps events from nested editor occurrences with their own panel.
   *
   * @param target - Original browser event target.
   * @returns True when the active side-panel root owns this target.
   */
  function ownsTarget(target: EventTarget | null): boolean {
    const root = panel.getRoot();
    return Boolean(
      root && target instanceof Element && root.contains(target) && isInPanel(root, target),
    );
  }
  /* <NO-COMMIT>
   * Щелчок по ребёнку адресует команду этому ребёнку. Щелчок по полю рамки не
   * находит строку, а устаревший ID может уже отсутствовать в панели. В обоих
   * случаях используем адрес самой карточки.
   * </NO-COMMIT> */
  /**
   * Captures a local block target and menu anchor for the current panel.
   *
   * @param event - Original pointer or keyboard event, claimed before opening.
   * @param x - Horizontal viewport coordinate in CSS pixels.
   * @param y - Vertical viewport coordinate in CSS pixels.
   * @param focus - Optional keyboard target restored when the menu closes.
   * @returns Opens the shared menu for the nearest Page block shell, or the card root.
   */
  function openAt(event: SyntheticEvent, x: number, y: number, focus?: HTMLElement): void {
    event.preventDefault();
    event.stopPropagation();
    const target = event.target;
    const element = target instanceof Element ? target.closest(BLOCK_SHELL_SELECTOR) : null;
    const targetId = element?.getAttribute(BLOCK_ID_ATTRIBUTE);
    const menuBlockId = targetId && panel.blocks.hasBlock(targetId) ? targetId : blockId;
    setMenu({ context: blockMenuTargets(panel, menuBlockId), x, y, focus });
  }
  /* <NO-COMMIT>
   * При открытии мышью карточка не запоминает цель для возврата фокуса. Для
   * клавиатуры ждём закрытия портала, чтобы восстановить фокус уже с учётом
   * выполненной команды.
   * </NO-COMMIT> */
  /**
   * Dismisses the menu and restores keyboard focus when dismissal leaves it unclaimed.
   *
   * Restoration waits until the portaled menu unmounts and runs only while focus
   * remains with that closing menu or the document itself. The current panel root
   * is read in that frame, and replaces a removed or no-longer-local target.
   *
   * @returns Closes the menu and restores focus when possible.
   */
  function closeMenu(): void {
    setMenu(undefined);
    if (!menu?.focus) {
      return;
    }
    const preferredFocus = menu.focus;
    const ownerDocument = preferredFocus.ownerDocument;
    const closingPortal = ownerDocument.activeElement?.closest<HTMLElement>('[role="menu"]');
    /* <NO-COMMIT>
     * К моменту следующего кадра меню могло открыть диалог, а панель могла
     * исчезнуть. В первом случае оставляем фокус диалогу, во втором уже нет
     * места, куда его можно вернуть.
     * </NO-COMMIT> */
    ownerDocument.defaultView?.requestAnimationFrame(() => {
      const root = panel.getRoot();
      if (!root?.isConnected) {
        return;
      }
      const active = root.ownerDocument.activeElement;
      if (
        active &&
        active !== root.ownerDocument.body &&
        active !== root.ownerDocument.documentElement &&
        !closingPortal?.contains(active)
      ) {
        return;
      }
      /* <NO-COMMIT>
       * Если команда удалила строку вместе с активным элементом, фокус получает
       * живая панель. Следующая клавиатурная команда, например Undo, попадёт в
       * редактор без щелчка и скачка прокрутки.
       * </NO-COMMIT> */
      const focus =
        preferredFocus.isConnected && root.contains(preferredFocus) ? preferredFocus : root;
      focus.focus({ preventScroll: true });
    });
  }
  return { menu, openAt, closeMenu, ownsTarget };
}
