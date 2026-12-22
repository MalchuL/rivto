/** A single measured side item containing a disclosure with several reminders. */
import { Bell, ChevronDown, CloudSun, Coffee, MapPin, X } from "lucide-react";
import { useId, useRef, useState } from "react";
import { type SideCardProps, useCardField } from "./side-card";

const reminders = [
  { title: "Meet at the trailhead", detail: "08:00 · North entrance", icon: MapPin },
  { title: "Bring a rain jacket", detail: "Light showers after 10:30", icon: CloudSun },
  { title: "Pack the thermos", detail: "Coffee for the lookout", icon: Coffee },
];

type Stack = { items: typeof reminders };

type ReminderListProps = {
  id: string;
  items: typeof reminders;
  open: boolean;
  /**
   * Removes the selected reminder from this occurrence.
   *
   * @param title - Unique label of the selected sample reminder.
   * @returns Dismisses the reminder or the entire stack when empty.
   */
  onDismiss: (title: string) => void;
};

/**
 * Keeps the same cards mounted as the grid rows fold underneath the first one.
 *
 * @param props - List presentation and dismiss action.
 * @param props.id - Target of the disclosure button's aria-controls.
 * @param props.items - Remaining cards in display order.
 * @param props.open - Expose every card and its dismiss control when expanded.
 * @param props.onDismiss - Receives the title of a dismissed card.
 * @returns The stack with only the front card readable while collapsed.
 */
function ReminderList({ id, items, open, onDismiss }: ReminderListProps) {
  return (
    <ul id={id}>
      {items.map(({ title, detail, icon: Icon }, index) => (
        <li key={title} aria-hidden={!open && index > 0}>
          <div>
            <article>
              <Icon size={18} />
              <div>
                <strong>{title}</strong>
                <span>{detail}</span>
              </div>
              {open && (
                <button aria-label={`Dismiss ${title}`} onClick={() => onDismiss(title)}>
                  <X size={15} />
                </button>
              )}
            </article>
          </div>
        </li>
      ))}
    </ul>
  );
}

/**
 * Keeps dismissal local to one anchor and restores focus when a button disappears.
 *
 * @param stack - Reminders still present on this side item.
 * @param onRemove - Detaches this item after its last card is dismissed.
 * @returns Remaining reminders, the focus target and the dismissal callback.
 */
function useReminders(stack: Stack, onRemove: SideCardProps["onRemove"]) {
  const [items, setItems] = useCardField(stack, "items");
  const toggle = useRef<HTMLButtonElement>(null);

  /**
   * Removes one card while preserving the other stacks in the same column.
   *
   * @param title - Unique label of the sample reminder.
   * @returns Removes an empty stack or focuses the remaining stack's button.
   */
  function dismiss(title: string) {
    if (items.length === 1) {
      onRemove();
      return;
    }
    toggle.current?.focus({ preventScroll: true });
    setItems(items.filter((item) => item.title !== title));
  }

  return { items, toggle, dismiss };
}

/**
 * Fans out the cards on pointer entry or explicit button activation.
 *
 * Mouse previews close on exit. Keyboard and touch users can toggle the button,
 * dismiss individual reminders and press Escape to return to the button.
 *
 * @param props - Lifetime of this stack.
 * @param props.stack - Remaining reminders across Page and Edgeless switches.
 * @param props.onRemove - Releases the side item when its last reminder is dismissed.
 * @returns A compact preview or the widened list of remaining reminders.
 */
function ReminderStack({ stack, onRemove }: SideCardProps & { stack: Stack }) {
  const { items, toggle, dismiss } = useReminders(stack, onRemove);
  const [open, setOpen] = useState(false);
  const listId = useId();
  return (
    <section
      className="demo-reminders"
      aria-label="Reminders"
      onPointerEnter={(event) => {
        if (event.pointerType === "mouse") {
          setOpen(true);
        }
      }}
      onPointerLeave={(event) => {
        if (event.pointerType === "mouse" && !event.currentTarget.matches(":has(:focus-visible)")) {
          setOpen(false);
        }
      }}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) {
          setOpen(false);
        }
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape" && open) {
          event.stopPropagation();
          setOpen(false);
          toggle.current?.focus();
        }
      }}
    >
      <button
        ref={toggle}
        aria-expanded={open}
        aria-controls={listId}
        onClick={() => setOpen(!open)}
      >
        <Bell size={15} /> Reminders <span>{items.length}</span> <ChevronDown size={16} />
      </button>
      <ReminderList id={listId} items={items} open={open} onDismiss={dismiss} />
    </section>
  );
}

/**
 * Creates a stack whose dismissals survive switching surfaces.
 *
 * @param onRemove - Detaches the stack once its last reminder is dismissed.
 * @returns A card with its own remaining list and a fresh disclosure on each mount.
 */
export function createReminderStack(onRemove: SideCardProps["onRemove"]) {
  return <ReminderStack stack={{ items: reminders }} onRemove={onRemove} />;
}
