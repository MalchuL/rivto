/* <NO-COMMIT>
 * Компонент страницы подписывается на номер версии. Это позволяет заметить
 * регистрацию, даже если ссылка на реестр и все записи документа остались
 * прежними.
 * </NO-COMMIT> */
import { RevisionStore } from "../../internal-store";
import type { SideBlockRegistration } from "./types";

/* <NO-COMMIT>
 * Хост выбирает, какие расширения получают один экземпляр. Поставщик
 * регистрирует тип, а Page наблюдает эту же таблицу; время жизни записей
 * документа от таблицы не зависит.
 * </NO-COMMIT> */
/** Owns the side-block presentation registrations within the host scope in which it was created. */
export class SideLayoutRegistry {
  /* <NO-COMMIT>
   * Map принимает произвольные строковые имена, включая constructor. По такому
   * ключу можно получить только явную регистрацию, без унаследованных свойств
   * объекта.
   * </NO-COMMIT> */
  private readonly entries = new Map<string, SideBlockRegistration>();
  /* <NO-COMMIT>
   * Один счётчик отражает изменение набора типов независимо от того, какому
   * расширению принадлежит добавленная или снятая запись.
   * </NO-COMMIT> */
  private readonly store = new RevisionStore();

  /* <NO-COMMIT>
   * Пока набор регистраций прежний, числовой снимок стабилен. Его изменение
   * заставит Page заново сопоставить уже сохранённые карточки с типами.
   * </NO-COMMIT> */
  /**
   * Reads the current presentation revision.
   *
   * @returns Monotonic revision updated on registration and removal.
   */
  get revision(): number {
    return this.store.revision;
  }

  /* <NO-COMMIT>
   * Занятое имя отклоняется до записи и оповещения слушателей. После
   * освобождения его можно использовать снова, в том числе с другим
   * компонентом.
   * </NO-COMMIT> */
  /**
   * Registers a type's renderer and positioning together.
   *
   * Existing persisted cards become visible in mounted views when their type is
   * registered. The caller owns the returned disposer and can attach it to the
   * registration lifecycle of its extension.
   *
   * @param entry - Renderer and presentation for a unique nonblank type.
   * @returns Idempotent disposer removing this registration.
   * @throws If the type is invalid or already registered,
   * the layout contains an invalid offset or layer list, or publication fails.
   */
  register(entry: SideBlockRegistration): () => void {
    const { type, layout } = entry;
    if (!type.trim() || this.entries.has(type)) {
      throw new Error(`Invalid or already registered side-block type "${type}"`);
    }
    /* <NO-COMMIT>
     * Смещение проверяется на конечность до публикации типа. Поэтому явный ноль
     * и сдвиг внутрь страницы доступны хосту, а проверка NaN не оставляет
     * частичной регистрации.
     * </NO-COMMIT> */
    const offset = layout?.offset;
    if (offset !== undefined && !Number.isFinite(offset)) {
      throw new TypeError(`Side-block type "${type}" offset must be a finite number of CSS pixels`);
    }
    /* <NO-COMMIT>
     * Указанный список обязан быть непустым. Пропуски разреженного массива при
     * разворачивании станут undefined и попадут под ту же проверку, что и
     * обычный неподходящий элемент.
     * </NO-COMMIT> */
    const layers = layout?.layers;
    if (
      layers !== undefined &&
      (!Array.isArray(layers) ||
        !layers.length ||
        /* <NO-COMMIT>
         * Имя из одних пробелов нельзя использовать для отдельного слоя.
         * Пробелы проверяются через trim, но имена в опубликованной регистрации
         * сохраняются как были переданы.
         * </NO-COMMIT> */
        [...layers].some((name) => typeof name !== "string" || !name.trim()))
    ) {
      throw new TypeError(
        `Side-block type "${type}" must use a nonempty list of nonblank layer names`,
      );
    }
    this.entries.set(type, entry);
    let active = true;
    /* <NO-COMMIT>
     * После первого снятия тип можно снова занять. Флаг принадлежит именно
     * этому вызову register, так что повторный вызов прежней функции не удалит
     * нового владельца.
     * </NO-COMMIT> */
    /**
     * Removes this registration and publishes its departure once.
     *
     * @returns Releases the type without removing a later registration.
     */
    const dispose = () => {
      if (!active) {
        return;
      }
      active = false;
      this.entries.delete(type);
      this.store.changed();
    };
    /* <NO-COMMIT>
     * Если публикация вызовет ошибку слушателя, RevisionStore попытается снять
     * запись. После успешной публикации владелец может передать ту же функцию
     * механизму очистки расширения при снятии или ошибке установки.
     * </NO-COMMIT> */
    return this.store.publishRegistration(dispose, "Side-block publication and rollback failed");
  }

  /* <NO-COMMIT>
   * До регистрации типа его карточка может уже существовать в документе.
   * Отсутствие компонента скрывает её на Page; установка типа покажет ту же
   * запись, а снятие снова скроет.
   * </NO-COMMIT> */
  /**
   * Resolves the presentation for an exact persisted type.
   *
   * @param type - Persisted side-block type.
   * @returns The registered entry, or undefined if no renderer is installed.
   */
  get(type: string): SideBlockRegistration | undefined {
    return this.entries.get(type);
  }

  /* <NO-COMMIT>
   * Подписка нужна всё время, пока страница смонтирована: регистрация может
   * произойти позже открытия документа. Снятие подписки прекращает уведомления
   * только этого слушателя.
   * </NO-COMMIT> */
  /**
   * Observes registration changes in mounted views.
   *
   * @param listener - Callback invoked when the revision advances.
   * @returns Disposer for the subscription.
   */
  subscribe(listener: () => void): () => void {
    return this.store.subscribe(listener);
  }
}
