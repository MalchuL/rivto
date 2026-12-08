import { Listeners } from "@chulane/rivto-utils";
import { createContext, useMemo, type ReactNode } from "react";
import type { BlockEditorBlocks } from "../../adapter/types";
import type { BlockChildPlacement } from "../components/block-layout/block-item-context";
import { useBlockEditorController } from "../hooks/use-block-editor-controller";

/* <NO-COMMIT>
 * Группу создаём для списка настоящих детей одного родителя. Даже если на
 * поверхности все они верхние строки, их вставки и перестановки следуют порядку
 * модели, а подписка на запись родителя нужна только одна.
 * </NO-COMMIT> */
/** One canonical sibling list and its addressed mounted readers. */
interface BlockRootPlacementGroup {
  /* <NO-COMMIT>
   * Карта включает скрытых соседей. Если видна лишь вторая строка, её
   * предшественником всё равно будет первая строка из дерева. Иначе перенос
   * поставил бы блок за неправильную границу.
   * </NO-COMMIT> */
  /** Stable placements indexed by every canonical child in this sibling list. */
  placements: Map<string, BlockChildPlacement>;
  /* <NO-COMMIT>
   * Слушатель привязан к одной строке, а не к позиции в массиве. При
   * перестановке пары достаточно уведомить строки, у которых сменился хотя бы
   * один сосед.
   * </NO-COMMIT> */
  /** Mounted placement readers indexed by canonical block ID. */
  readonly listeners: Listeners<Record<string, void>>;
  /* <NO-COMMIT>
   * До первой подписки можно прочитать список для рендера, не подключаясь к
   * модели. После подключения одна функция освобождает источник всего списка,
   * когда отпишется последняя строка.
   * </NO-COMMIT> */
  /** Releases the one shared model subscription, when attached. */
  release?: () => void;
}

/** Occurrence-local canonical neighbors with stable identity for unchanged roots. */
class BlockRootPlacementStore {
  /* <NO-COMMIT>
   * Дети разных контейнеров не делят карту соседей. Переход того же блока из
   * контейнера в корневой список переводит поиск в группу с ключом null.
   * </NO-COMMIT> */
  private readonly groups = new Map<string | null, BlockRootPlacementGroup>();

  /* <NO-COMMIT>
   * Конструктор принимает только чтение списков и подписки на них. Пока ни одна
   * строка не запросила размещение, создавать карты или читать дерево редактора
   * не нужно.
   * </NO-COMMIT> */
  /**
   * Retains borrowed hierarchy reads without attaching model listeners during render.
   *
   * @param blocks - Borrowed root and child-order reads with their addressed subscriptions.
   */
  constructor(
    private readonly blocks: Pick<
      BlockEditorBlocks,
      "getRootIds" | "subscribeBlockIds" | "getBlockNode" | "subscribeBlockNode"
    >,
  ) {}

  /* <NO-COMMIT>
   * Ищем ID только в списке указанного родителя. После переноса чтение старой
   * пары может вернуть undefined: прежние соседи больше не задают допустимую
   * границу вставки.
   * </NO-COMMIT> */
  /**
   * Reads one stable canonical placement without repeatedly reading its complete sibling list.
   *
   * @param parentId - Canonical parent, or null for the document root list.
   * @param blockId - Canonical child identity.
   * @returns Placement, or undefined when the block is absent from that sibling list.
   */
  get(parentId: string | null, blockId: string): BlockChildPlacement | undefined {
    return this.getGroup(parentId).placements.get(blockId);
  }

  /* <NO-COMMIT>
   * При первом подключении синхронизируем снимок с моделью. Остальные строки
   * того же списка добавляют свои обратные вызовы к уже работающей подписке,
   * даже когда у родителя тысячи детей.
   * </NO-COMMIT> */
  /**
   * Shares one model listener among mounted siblings and releases it after their last unmount.
   *
   * Only readers whose canonical neighbors changed are notified. Subscribers
   * compare their own addressed snapshots; unchanged neighbors retain
   * identity and do not rerender when unrelated roots move. Subscription refreshes
   * the snapshot to cover changes between render and commit, including StrictMode.
   *
   * @param parentId - Canonical parent, or null for the document root list.
   * @param blockId - Child whose canonical neighbors this reader observes.
   * @param listener - React snapshot invalidation callback for that mounted child.
   * @returns Disposer releasing that listener and the unused shared model subscription.
   */
  subscribe = (parentId: string | null, blockId: string, listener: () => void): (() => void) => {
    /* <NO-COMMIT>
     * Регистрируем слушателя до контрольного чтения. Если между первым рендером
     * и подпиской успели поменяться соседи этой строки, их новая пара попадёт в
     * уже подключённый канал.
     * </NO-COMMIT> */
    const group = this.getGroup(parentId);
    const unsubscribe = group.listeners.subscribe(blockId, listener);
    if (!group.release) {
      /* <NO-COMMIT>
       * При повторном монтаже у того же родителя может быть уже другая группа.
       * Проверяем тождество объекта, чтобы запоздавший сигнал прежней подписки
       * не обновил снимки новой группы.
       * </NO-COMMIT> */
      /**
       * Refreshes only while this exact group remains current for delegated callbacks.
       *
       * @returns Current placements are published or a stale callback is ignored.
       */
      const refreshCurrentGroup = () => {
        if (this.groups.get(parentId) === group) {
          this.refresh(parentId, group);
        }
      };
      try {
        /* <NO-COMMIT>
         * Первый рендер читает исходный список. После подключения к родителю
         * или корням читаем его второй раз, закрывая промежуток, в котором
         * модель могла измениться без нашего слушателя.
         * </NO-COMMIT> */
        group.release =
          parentId === null
            ? this.blocks.subscribeBlockIds(refreshCurrentGroup)
            : this.blocks.subscribeBlockNode(parentId, refreshCurrentGroup);
        this.refresh(parentId, group);
      /* <NO-COMMIT>
       * Если адаптер бросил ошибку при подключении или первом перечитывании,
       * убираем и адресного слушателя, и группу. При следующем обращении можно
       * снова подключиться к актуальному списку.
       * </NO-COMMIT> */
      } catch (error) {
        unsubscribe();
        this.releaseGroup(parentId, group);
        throw error;
      }
    }
    return () => {
      unsubscribe();
      /* <NO-COMMIT>
       * Когда ушла последняя строка этого родителя, освобождаем его канал
       * сразу. Повторный монтаж, в том числе при StrictMode, начнёт чтение с
       * актуального списка соседей.
       * </NO-COMMIT> */
      if (!group.listeners.size) {
        this.releaseGroup(parentId, group);
      }
    };
  };

  /* <NO-COMMIT>
   * Соседние строки при рендере делят один снимок до подписки. React может
   * отказаться от этого рендера, поэтому кэш без слушателей не должен ждать
   * обязательного размонтирования.
   * </NO-COMMIT> */
  /**
   * Creates one detached snapshot for a canonical sibling list on its first read.
   *
   * Render-only and server reads do not attach subscriptions. An uncommitted group
   * is retained through the current task so sibling renders share its one model read,
   * then discarded. A group removed after its last unmount is recreated from current
   * model state if the view remounts. Failed initial reads never enter the cache.
   *
   * @param parentId - Canonical parent, or null for document roots.
   * @returns Stable group for this occurrence and parent identity.
   */
  private getGroup(parentId: string | null): BlockRootPlacementGroup {
    const current = this.groups.get(parentId);
    if (current) {
      return current;
    }
    /* <NO-COMMIT>
     * Публикуем группу только после чтения всего списка. Если родительский
     * адаптер бросил исключение, повторное обращение построит карту заново и
     * увидит настоящего соседа вместо пустого результата.
     * </NO-COMMIT> */
    const group: BlockRootPlacementGroup = {
      placements: this.readPlacements(parentId),
      listeners: new Listeners<Record<string, void>>(),
    };
    this.groups.set(parentId, group);
    /* <NO-COMMIT>
     * Группу могли прочесть в рендере, который React так и не подключил. После
     * микрозадачи следующее чтение такой группы снова запросит модель, а
     * успевшая подключиться группа сохранит снимок.
     * </NO-COMMIT> */
    queueMicrotask(() => {
      if (this.groups.get(parentId) === group && !group.listeners.size && !group.release) {
        this.groups.delete(parentId);
      }
    });
    return group;
  }

  /* <NO-COMMIT>
   * Для одного уведомления родителя строим один новый список размещений. Сам
   * обход детей остаётся линейным, зато перечитывать размещение в React нужно
   * лишь строкам с изменившимися соседями.
   * </NO-COMMIT> */
  /**
   * Publishes actual sibling neighbors while reusing every unchanged placement object.
   *
   * Projected children share their canonical parent's subscription; display order
   * never invents a canonical parent. No DOM or geometry state enters this snapshot.
   *
   * @param parentId - Canonical parent, or null for document roots.
   * @param group - Existing occurrence-local state for that sibling list.
   * @returns Current neighbors are indexed and only changed mounted readers are notified.
   */
  private refresh(parentId: string | null, group: BlockRootPlacementGroup): void {
    const previous = group.placements;
    const placements = this.readPlacements(parentId, previous);
    group.placements = placements;
    for (const blockId of group.listeners.keys()) {
      if (previous.get(blockId) !== placements.get(blockId)) {
        group.listeners.emit(blockId);
      }
    }
  }

  /* <NO-COMMIT>
   * Строим карту по порядку модели отдельно от прежней. Так неизменившиеся
   * объекты можно переиспользовать, а слушатель не увидит наполовину
   * обновлённый список при ошибке чтения.
   * </NO-COMMIT> */
  /**
   * Reads one sibling list and preserves placement identity for unchanged neighbors.
   *
   * The returned map is complete before its owner publishes it. A delegated read
   * failure therefore leaves neither an empty group nor a partial snapshot cached.
   *
   * @param parentId - Canonical parent, or null for document roots.
   * @param previous - Optional prior placements whose unchanged objects can be reused.
   * @returns Complete placement map for the current canonical sibling order.
   */
  private readPlacements(
    parentId: string | null,
    previous?: ReadonlyMap<string, BlockChildPlacement>,
  ): Map<string, BlockChildPlacement> {
    /* <NO-COMMIT>
     * null означает реальные корни, а у ребёнка, показанного как корень, читаем
     * детей настоящего родителя. Если этот родитель уже исчез, старые
     * размещения больше не годятся.
     * </NO-COMMIT> */
    const roots =
      parentId === null
        ? (this.blocks.getRootIds() ?? [])
        : (this.blocks.getBlockNode(parentId)?.childIds ?? []);
    const placements = new Map<string, BlockChildPlacement>();
    roots.forEach((blockId, index) => {
      const previousId = roots[index - 1] ?? null;
      const nextId = roots[index + 1] ?? null;
      /* <NO-COMMIT>
       * У строки могли поменяться индекс и расстояние до начала списка, но
       * остаться те же два соседа. Для её границ вставки этого достаточно,
       * поэтому сохраняем старый объект и пропускаем уведомление.
       * </NO-COMMIT> */
      const old = previous?.get(blockId);
      placements.set(
        blockId,
        old?.previousId === previousId && old.nextId === nextId
          ? old
          /* <NO-COMMIT>
           * Край списка обозначаем отсутствующим соседом. Только у
           * единственного корня документа одновременно равны null и родитель, и
           * обе соседние позиции.
           * </NO-COMMIT> */
          : { blockId, parentId, previousId, nextId },
      );
    });
    /* <NO-COMMIT>
     * Отдаём карту сразу со всеми соседями. Слушатель, вызванный для одной
     * строки, сможет синхронно прочесть уже новое положение другой.
     * </NO-COMMIT> */
    return placements;
  }

  /* <NO-COMMIT>
   * Внешняя отписка может бросить исключение, и оно дойдёт до вызывающего кода.
   * Сначала убираем локальные ссылки, чтобы следующее чтение всё равно
   * построило новую группу.
   * </NO-COMMIT> */
  /**
   * Releases one shared source and removes its cached snapshot even if disposal fails.
   *
   * @param parentId - Canonical parent, or null for document roots.
   * @param group - Exact occurrence-local group whose last reader was removed.
   * @returns The delegated source is released and this exact group is no longer cached.
   * @throws If the delegated model disposer fails after local cleanup is guaranteed.
   */
  private releaseGroup(parentId: string | null, group: BlockRootPlacementGroup): void {
    const release = group.release;
    group.release = undefined;
    /* <NO-COMMIT>
     * Старый обработчик очистки относится к своему объекту группы. После
     * повторного монтажа родительский ID останется тем же, поэтому проверки
     * только по ключу недостаточно.
     * </NO-COMMIT> */
    if (this.groups.get(parentId) === group) {
      this.groups.delete(parentId);
    }
    /* <NO-COMMIT>
     * Сначала исключаем группу из кэша. Если отписка адаптера завершится
     * ошибкой, повторный запрос этого родителя не вернёт прежний снимок с
     * неясным состоянием подписки.
     * </NO-COMMIT> */
    release?.();
  }
}

/* <NO-COMMIT>
 * Контекст передаёт только чтение и подписку. При переносе между родителями
 * строки перестраивают адреса внутри того же хранилища и не заменяют контекст
 * всех соседних строк.
 * </NO-COMMIT> */
/** Actual root placement snapshots; provider identity stays stable across hierarchy moves. */
export const BlockRootPlacementContext = createContext<Pick<
  BlockRootPlacementStore,
  "get" | "subscribe"
> | null>(null);

/** Existing occurrence contents borrowing one shared canonical root subscription. */
interface BlockRootPlacementsProps {
  readonly children: ReactNode;
}

/* <NO-COMMIT>
 * Хранилище принадлежит экземпляру BlockEditor и набору blocks его адаптера.
 * Другой редактор с такими же ID получает собственные списки, а последняя
 * ушедшая строка освобождает подписку своей группы.
 * </NO-COMMIT> */
/**
 * Shares addressed canonical placements without propagating root-list changes through React context.
 *
 * Display IDs remain independent: a projected root still reads its real parent.
 * Mounted siblings share one model subscription per parent; the last unmount releases it.
 * Stable placement identity prevents unrelated roots from rendering during a sibling move.
 * Nested occurrences receive independent stores, without another DOM element.
 *
 * @param props - Existing view subtree, rendered without another DOM element.
 * @param props.children - Root items borrowing the shared canonical placements.
 * @returns An occurrence-local placement context with no persisted or geometric state.
 * @throws If outside BlockEditor or delegated model reads/subscriptions fail.
 */
export function BlockRootPlacements({ children }: BlockRootPlacementsProps) {
  const { blocks } = useBlockEditorController().adapter;
  const placements = useMemo(() => new BlockRootPlacementStore(blocks), [blocks]);
  return (
    <BlockRootPlacementContext.Provider value={placements}>
      {children}
    </BlockRootPlacementContext.Provider>
  );
}
