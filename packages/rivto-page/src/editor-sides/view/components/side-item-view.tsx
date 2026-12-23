/** Stable React content and DOM registration for one anchored bridge.Item. */
import { createContext, memo, useContext, useLayoutEffect, useRef } from "react";
import type { SideItemViewProps } from "../../bridge";
import type { SideColumnRegistrations } from "../../layout";

/**
 * Gives each `bridge.Item` the registration callback from its enclosing `bridge.Column`.
 *
 * `SideColumnView` passes down the same callback it received from `EditorSides`.
 * Its identity stays stable as the snapshot changes, so mounted items do not
 * subscribe to the entire column just to register their own DOM elements.
 */
export const SideItemRegistrationContext = createContext<
  SideColumnRegistrations["registerItemElement"] | null
>(null);

/**
 * Wraps one side item in a div so the Page can measure and position it beside its block.
 *
 * For example, calling `comments.append("block-1", <Comment />)` twice gives
 * the renderer two items. Each `<bridge.Item key={item.id} item={item} />`
 * renders a separate wrapper inside `bridge.Column`.
 * The diagram uses `comment-1` and `comment-2` as example IDs.
 *
 * ```text
 * item.blockAnchorId             item.id           item.content
 * ┌───────────────┐              ┌─────────────────────────────┐
 * │ block-1       │              │ comment-1       <Comment /> │
 * └───────────────┘              └─────────────────────────────┘
 *                                ┌─────────────────────────────┐
 *                                │ comment-2       <Comment /> │
 *                                └─────────────────────────────┘
 * ```
 *
 * `measureSideColumnLayout` uses the shared block ID to find the paragraph
 * and each item ID to find the div whose height it needs. The layout controller's
 * `positionSideItems` method then writes `top` and `visibility` on each div and
 * makes unplaced items inert. When virtualization removes the paragraph from
 * the DOM, the layout hides both wrappers, including controls that set their
 * own visibility.
 * Their contents stay mounted, so a comment draft survives scrolling away
 * and back. The next measurement uses the current height of each wrapper.
 *
 * Inserting a sibling preserves the existing item object and `registerItemElement`
 * callback. With `item.id` as the React key, `memo` can skip rendering this
 * wrapper again and React can keep its ref attached to the same div.
 *
 * The callback from context receives the item ID and div before the parent measures
 * the column. Its return value tells React how to remove that DOM registration.
 * The cleanup checks the identity of the div so that a replacement registered
 * under the same ID keeps its place in the Page's layout.
 *
 * @param props - One `SideItem` chosen by the renderer from the current column snapshot.
 * @param props.item - Unique side item with a stable ID, block anchor and React content
 * that remains mounted across layout passes.
 * @returns A wrapper hidden in the server markup, then measurable but inert
 * until the layout finds its block and positions it.
 * @throws If the item is outside the anchored column that supplies its registration.
 * @throws If registering the first visible item starts observation and measurement fails.
 */
export const SideItemView = memo(function SideItemView({ item }: SideItemViewProps) {
  const registerItemElement = useContext(SideItemRegistrationContext);
  if (!registerItemElement) {
    throw new Error("SideItemView requires a parent bridge.Column inside EditorSides");
  }

  // Content can be plain text or a component with several DOM nodes. The div
  // gives the layout one box to measure without requiring a ref from the caller.
  const wrapper = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    // The ref starts at null. React attaches the div before this layout effect
    // runs, so wrapper.current! tells TypeScript the div is available here.
    const element = wrapper.current!;
    // React 18 does not support a boolean inert prop. Start with native hidden
    // for server markup, then make the mounted wrapper inert before letting it
    // occupy a measurable box, even if the surface has yet to attach.
    element.toggleAttribute("inert", true);
    element.hidden = false;

    // The layout controller stores item.id → div in sideItemElements for this Page.
    // Return the cleanup function directly to React, which calls it on unmount
    // or before registering a different item ID or callback. Removing the DOM
    // registration leaves the column's stored item untouched.
    return registerItemElement(item.id, element);
  }, [item.id, registerItemElement]);

  // The [data-side-item-id] CSS rule keeps the mounted div hidden until
  // the layout has a position for it. The ref supplies the actual DOM node.
  return (
    <div ref={wrapper} data-side-item-id={item.id} hidden>
      {item.content}
    </div>
  );
});
