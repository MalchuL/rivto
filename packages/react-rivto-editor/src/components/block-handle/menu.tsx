/* <NO-COMMIT>
 * React сравнивает снимки между отрисовками меню. Пока документ тот же, его
 * счётчик и функция подписки должны переживать обновление списка пунктов.
 * </NO-COMMIT> */
import { useMemo, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { firstKeyboardTarget, focusSelectionCaret } from "../../managers";
/* <NO-COMMIT>
 * Источником уведомлений служит документ открывшей меню панели. Изменить
 * доступность команды может и удалённая правка дочернего блока.
 * </NO-COMMIT> */
import type { DocumentModel } from "@chulane/document-model";
import type {
  BlockContextMenuContext,
  BlockContextMenuEntry,
} from "../../managers/block-context-menu/types";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuCheckboxItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubTrigger,
  DropdownMenuSubContent,
  DropdownMenuPortal,
} from "../ui/dropdown-menu";

const MENU_CLASS = "block-context-menu rounded-xl border-border/80 p-1.5 shadow-xl";
const ITEM_CLASS = "block-context-menu-item rounded-md text-[13px]";

/**
 * Renders decorative artwork supplied by a menu entry's extension.
 *
 * @param props - Entry whose artwork is requested.
 * @param props.entry - Registered entry containing an optional icon component.
 * @returns An aria-hidden icon, or null when no artwork is supplied; the caller
 * still renders the entry's text label.
 */
function ActionIcon({ entry }: { entry: BlockContextMenuEntry }) {
  const Icon = entry.icon;
  return Icon ? <Icon aria-hidden="true" /> : null;
}

/**
 * Renders available entries at one level of the block context menu.
 *
 * Filters by parent ID and availability, then omits leading, trailing, and repeated
 * separators. Actions execute through the invoking panel manager; custom entries
 * render their own controls, and submenu entries resolve their children recursively.
 * The caller supplies registry ordering; this component does not sort entries.
 *
 * @param props - Captured menu context, ordered definitions, and level ownership.
 * @param props.context - Invoking panel and target IDs captured when the menu opened.
 * @param props.entries - Ordered definitions shared by every level of this menu.
 * @param props.parentId - Parent submenu ID; omitted selects top-level entries.
 * @param props.close - Callback passed to custom controls to dismiss the whole menu.
 * @returns Menu items, custom content, separators, and submenu triggers for this level.
 */
function MenuEntries({
  context,
  entries,
  parentId,
  close,
}: {
  context: BlockContextMenuContext;
  entries: BlockContextMenuEntry[];
  parentId?: string;
  close: () => void;
}) {
  const visible = entries.filter(
    (entry) => entry.parentId === parentId && entry.isAvailable?.(context) !== false,
  );
  return visible
    .filter(
      (entry, index) =>
        entry.kind !== "separator" ||
        (index > 0 &&
          visible[index - 1].kind !== "separator" &&
          visible.slice(index + 1).some((next) => next.kind !== "separator")),
    )
    .map((entry) => {
      if (entry.kind === "separator") {
        return <DropdownMenuSeparator key={entry.id} />;
      }
      if (entry.kind === "custom") {
        return <div key={entry.id}>{entry.render?.({ ...context, close })}</div>;
      }
      if (entry.kind === "submenu") {
        return (
          <BlockSubmenu
            key={entry.id}
            entry={entry}
            context={context}
            entries={entries}
            close={close}
          />
        );
      }
      /* <NO-COMMIT>
       * Обычная команда и пункт с флажком выполняются через панель, открывшую
       * меню. Даже если фокус уже внутри меню, действие получит исходные ID
       * блоков.
       * </NO-COMMIT> */
      const itemProps = {
        className: ITEM_CLASS,
        onSelect: () => {
          void context.reactPanel.blockContextMenu.execute(entry.id, context);
        },
        children: (
          <>
            <ActionIcon entry={entry} />
            {entry.title}
          </>
        ),
      };
      /* <NO-COMMIT>
       * Наличие isChecked определяет вид пункта. Даже ответ false оставляет на
       * месте переключатель с пустым флажком. Цвет опасного действия
       * применяется только к обычной команде.
       * </NO-COMMIT> */
      return entry.isChecked ? (
        <DropdownMenuCheckboxItem
          key={entry.id}
          checked={entry.isChecked(context)}
          {...itemProps}
        />
      ) : (
        <DropdownMenuItem
          key={entry.id}
          variant={entry.destructive ? "destructive" : "default"}
          {...itemProps}
        />
      );
    });
}

/** Captured invocation coordinates and focus ownership for an active block menu. */
interface BlockContextMenuProps {
  /** Invoking panel and captured target IDs, retained while menu focus moves. */
  context: BlockContextMenuContext;
  /** Horizontal anchor coordinate in viewport CSS pixels. */
  x: number;
  /** Vertical anchor coordinate in viewport CSS pixels. */
  y: number;
  /**
   * Requests dismissal of this menu without changing its captured targets.
   *
   * @returns No value after the owning handle has been notified.
   */
  close: () => void;
  /** Button receiving focus when dismissal does not restore a caret, or null if unmounted. */
  handle: HTMLButtonElement | null;
}

/* <NO-COMMIT>
 * Открытое меню удерживает исходную цель, но перечитывает условия команд.
 * Например, у родителя появится новый пункт, когда изменится текст его ребёнка,
 * даже если собственная запись родителя прежняя.
 * </NO-COMMIT> */
/**
 * Mounts an open, nonmodal menu at the captured pointer or keyboard anchor.
 *
 * Registry revisions and document updates refresh the available entries. A zero-size fixed trigger
 * is portaled outside transformed editor surfaces so its coordinates remain in
 * viewport space; collision handling keeps the portaled content within the viewport.
 * Dismissal notifies the owning handle and restores a current caret or the handle button.
 *
 * @param props - Captured invocation context and focus ownership.
 * @param props.context - Invoking panel and document-local target IDs.
 * @param props.x - Horizontal viewport anchor coordinate in CSS pixels.
 * @param props.y - Vertical viewport anchor coordinate in CSS pixels.
 * @param props.close - Callback asking the owning handle to unmount the menu.
 * @param props.handle - Fallback button to refocus on close, or null when unavailable.
 * @returns The controlled shadcn/ui menu and its portaled contents.
 */
export function BlockContextMenu({ context, x, y, close, handle }: BlockContextMenuProps) {
  const registry = context.reactPanel.editor.blockContextMenu;
  useSyncExternalStore(
    (listener) => registry.subscribe(listener),
    () => registry.revision,
  );
  /* <NO-COMMIT>
   * Реестр сообщает о добавлении и удалении команд. Чтобы уже
   * зарегистрированная команда обновила доступность или флажок в Page и в
   * карточке Edgeless, нужны также уведомления об изменениях данных.
   * </NO-COMMIT> */
  useMenuUpdates(context.reactPanel.editor.getDocument());
  return (
    <DropdownMenu
      open
      onOpenChange={(open) => {
        if (!open) {
          close();
        }
      }}
      modal={false}
    >
      {/* A transformed canvas would otherwise make this fixed anchor use canvas coordinates. */}
      {createPortal(
        <DropdownMenuTrigger
          aria-hidden="true"
          tabIndex={-1}
          style={{ position: "fixed", left: x, top: y, width: 0, height: 0, opacity: 0 }}
        />,
        (handle?.ownerDocument ?? document).body,
      )}
      <DropdownMenuContent
        className={MENU_CLASS}
        align="start"
        sideOffset={2}
        collisionPadding={8}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          const panel = context.reactPanel;
          const root = panel.getRoot();
          if (root && firstKeyboardTarget(panel.selection.get())?.collapsed) {
            panel.selection.scheduleIfSelectionUnchanged(() =>
              focusSelectionCaret(root, panel.selection),
            );
          } else {
            handle?.focus();
          }
        }}
      >
        <MenuEntries
          context={context}
          entries={context.reactPanel.blockContextMenu.getAll(context)}
          close={close}
        />
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/* <NO-COMMIT>
 * Расширение само решает, какие блоки читать при проверке команды. Поэтому
 * любое обновление документа даёт повод заново проверить меню, в том числе если
 * изменился блок за пределами выбранного поддерева.
 * </NO-COMMIT> */
/**
 * Refreshes a mounted menu when its borrowed document changes.
 *
 * A local revision avoids traversing selected blocks and advances on subscription
 * so an update between render and subscription cannot leave the menu stale.
 * The subscription is removed when the menu unmounts or its document changes.
 *
 * @param document - Borrowed document publishing local and remote updates.
 * @returns Schedules menu rendering after document updates.
 * @throws If a subscription cannot be established.
 */
function useMenuUpdates(document: DocumentModel): void {
  /* <NO-COMMIT>
   * Счётчик принадлежит подписке этого меню. При переходе на другой документ
   * React получит новую функцию подписки и начнёт читать её снимок с нуля.
   * </NO-COMMIT> */
  const source = useMemo(() => {
    let revision = 0;
    return {
      /* <NO-COMMIT>
       * Версию увеличиваем до вызова слушателя, чтобы React при повторном
       * чтении уже увидел изменение. При закрытии меню его слушатель снимается
       * с документа.
       * </NO-COMMIT> */
      /**
       * Observes document changes and advances the local snapshot for each update.
       *
       * @param listener - Callback asking React to read the new revision.
       * @returns Disposer releasing the document subscription.
       * @throws If the document subscription cannot be established.
       */
      subscribe(listener: () => void) {
        const release = document.subscribe(() => {
          revision += 1;
          listener();
        });
        /* <NO-COMMIT>
         * Изменение могло пройти после чтения пунктов, пока подписки ещё не
         * было. При подключении повышаем версию даже без уведомления, чтобы
         * React повторил чтение уже под наблюдением.
         * </NO-COMMIT> */
        revision += 1;
        return release;
      },
      /* <NO-COMMIT>
       * Два чтения подряд возвращают одно и то же число, пока версия не
       * выросла. Так React сравнивает снимки без копирования текста или дерева
       * блоков.
       * </NO-COMMIT> */
      /**
       * Reads the current local document-update revision.
       *
       * @returns Revision captured by the current mounted menu.
       */
      getSnapshot() {
        return revision;
      },
    };
  }, [document]);
  useSyncExternalStore(source.subscribe, source.getSnapshot, source.getSnapshot);
}

/**
 * Renders a submenu trigger and its nested extension contributions.
 *
 * The shared menu primitives own keyboard navigation and focus. Child entries are
 * resolved using this entry's ID; custom content receives the top-level close
 * callback so it can dismiss the entire menu after completing an operation.
 *
 * @param props - Submenu definition, captured targets, and shared ordered entries.
 * @param props.entry - Submenu registration whose ID selects its children.
 * @param props.context - Panel and target IDs captured for the entire menu.
 * @param props.entries - Ordered definitions including this submenu's children.
 * @param props.close - Callback dismissing the owning top-level menu.
 * @returns A submenu trigger and portaled content for its available children.
 */
function BlockSubmenu({
  entry,
  context,
  entries,
  close,
}: {
  entry: BlockContextMenuEntry;
  context: BlockContextMenuContext;
  entries: BlockContextMenuEntry[];
  close: () => void;
}) {
  return (
    <DropdownMenuSub key={entry.id}>
      <DropdownMenuSubTrigger className={ITEM_CLASS}>
        <ActionIcon entry={entry} />
        {entry.title}
      </DropdownMenuSubTrigger>
      <DropdownMenuPortal>
        <DropdownMenuSubContent className={MENU_CLASS} sideOffset={4}>
          <MenuEntries context={context} entries={entries} parentId={entry.id} close={close} />
        </DropdownMenuSubContent>
      </DropdownMenuPortal>
    </DropdownMenuSub>
  );
}
