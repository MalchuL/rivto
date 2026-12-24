---
name: rivto-editor-sides
description: Add or review Rivto Page side columns (сайды, боковые колонки), block-anchored SideItems, custom SideColumnBridge rendering and persistent side notes. Use for creating columns or contributing to existing ones. Excludes ordinary document column layouts and application sidebars.
---

# Rivto Editor Sides

Find the host rendering `PageSurface` and search for `addColumn(`, `getColumn(`
and `sideColumns=`. Identify the owning panel, anchor block and data lifetime.
See [the demo host](../../../demo/src/editor-sides/side-column-page.tsx).
Its `discussion` and `blocks` IDs are host choices.

| Request                                   | Action                                                                     |
| ----------------------------------------- | -------------------------------------------------------------------------- |
| New card type, same placement             | Borrow the existing column. Different components can share one anchor.     |
| Independent placement, spacing or toolbar | Register a column once in the owning panel.                                |
| Several editable blocks in one note       | Create one document note with several children and display it as one item. |
| Several notes beside one block            | Create separate notes sharing a blockAnchorId.                             |
| Alternate rendering across the Page       | Check the default options before replacing the bridge.                     |

## Add to an existing column

Resolve the column from the invoking panel. In slash commands and block menus,
check availability and repeat the lookup on execution. The anchor or column
may have disappeared while the menu was open.

```tsx
import type { SlashCommandContext } from "@chulane/rivto-react";

export function addReviewCard({ reactPanel, blockId }: SlashCommandContext) {
  const column = reactPanel.sideColumns.getColumn("discussion");
  if (reactPanel.getSurfaceType() !== "block" || !column || !reactPanel.blocks.hasBlock(blockId)) {
    return;
  }

  const itemId = column.append(
    blockId,
    <button type="button" onClick={() => column.remove(itemId)}>
      Mark reviewed
    </button>,
  );
}
```

- Anchor by stable block ID. A virtualized row can be accessible without a DOM node.
- Use `append(blockId, content)`, `prepend(blockId, content)` or
  `insert(blockId, index, content)`. Index is zero-based within that block's
  group, including the end. Each call creates a new item.
- Retain the returned item ID for dismissal or cleanup. Remove only items you
  own. `clear(blockId)` removes every contributor's items there and `clear()`
  empties the column. Never unregister a borrowed column.
- Give a helper that adds and dismisses cards only
  `Pick<SideColumn, "append" | "remove">`. See the [column API](../../../packages/rivto-page/src/editor-sides/columns/types.ts).
- Keep drafts that must survive remounts outside component-local state.
  See [comments](../../../demo/src/editor-sides/comment-thread.tsx).
  For a stack that expands together, append one component managing its entries.
  See [reminders](../../../demo/src/editor-sides/reminder-stack.tsx).

## Register a new column

Use a stable renderer at module scope. Mount the owner under the intended
`EditorPanel`. If the host already renders a Page, extend its registration
effect and keep the existing surface. This example assumes a free right edge.

```tsx
import { useLayoutEffect } from "react";
import type { SideColumnRenderProps } from "@chulane/rivto-page";
import { PageSurface, useReactPanel } from "@chulane/rivto-react";

function ReviewsColumn({ bridge, items }: SideColumnRenderProps) {
  return (
    <bridge.Column position="right" width={280} offset={16} alignment="top" spacing="reserve">
      {items.map((item) => (
        <bridge.Item key={item.id} item={item} />
      ))}
    </bridge.Column>
  );
}

export function ReviewPage() {
  const { sideColumns } = useReactPanel();
  useLayoutEffect(() => {
    const reviews = sideColumns.addColumn("reviews", ReviewsColumn);
    return () => {
      sideColumns.removeColumn(reviews);
    };
  }, [sideColumns]);

  return <PageSurface sideColumns />;
}
```

Contributors now use `getColumn("reviews")`. For default placement,
`addColumn("reviews")` alone suffices. Blank or duplicate IDs throw. Register
in an effect. Stop subscriptions before removing the exact handle returned by
registration. The panel owns and destroys the controller.

Keep the owner mounted across surface switches if items should survive them.
Keep `sideColumns` enabled while adding or removing cards. Toggling it remounts
the editor subtree and can reset focus and drafts. Scope registration to the
intended root so nested note editors do not inherit journal actions.

## Choose placement and rendering

Read [bridge options](../../../packages/rivto-page/src/editor-sides/bridge/types.ts)
and [layout settings](../../../packages/rivto-page/src/editor-sides/layout/types.ts).

- `flow` stacks cards without adding space to document rows. `reserve` allows
  tall stacks to push later rows down. The demo uses left flow for notes and
  right reserve for discussion. Test expansion and collapse.
- Width is in CSS pixels or a percentage of the layout container. The host
  provides horizontal room. On the same edge, offset the outer column by
  the inner column's width and gaps. Check clipping on narrow screens.
- Pass each snapshot item unchanged to `bridge.Item` with `key={item.id}`.
  The default bridge measures wrappers and stacks visible items in snapshot
  order. Choose insertion order at the anchor. Reordering JSX alone cannot
  change that stacking order. Leave row spacing to the layout controller.
- Return `null` to hide a column without clearing it. For alternate presentation,
  pass a stable object with `Column` and `Item` components to
  `<PageSurface sideColumns={bridge} />`. Changing component types can discard drafts.

### Set the height one card occupies in the column

The default bridge [measures the item wrapper](../../../packages/rivto-page/src/editor-sides/layout/dom/measure-side-column-layout.ts)
with `getBoundingClientRect().height`. Set the height on the outer element of
your card. The column still adds its `gap` between items. Keep the column's
spacing policy unchanged. Even `flow` can move neighboring cards as an item grows.

For a fixed 60px slot, render the following as the item's content.

```tsx
<div
  style={{
    boxSizing: "border-box",
    height: 60,
    overflow: "visible",
    position: "relative",
    zIndex: expanded ? 1 : 0,
  }}
>
  <ReviewCard expanded={expanded} />
</div>
```

`overflow: visible` lets the expanded card paint outside the slot without
an internal scrollbar. Use `auto` for scrolling inside the slot. Check
ancestors for `overflow: hidden` or `clip` if content disappears. Raising
`z-index` changes paint order within a stacking context and cannot undo clipping.

For a preview whose height depends on text wrapping, follow
[Reminders](../../../demo/src/editor-sides/reminder-stack.tsx). Measure
`section.current.getBoundingClientRect().height` just before opening and apply
that value to the same section with `style={{ height: foldedHeight }}`.
Keep the height and raised stacking order until the closing animation ends,
then restore natural sizing. See the [transition and reduced motion rules](../../../demo/src/editor-sides/side-columns.css).

Check that the expanded controls are clickable over the next card and that
neither the card below nor the following document block moves during either
animation.

### Display a card between document blocks

For a suggestion or notice below a block, use this renderer in place of
`ReviewsColumn` above. Register it with `sideColumns.addColumn("reviews", ReviewsBetweenBlocks)`
and append cards to `reviews` as usual. This places UI in the reading order
visually without inserting a document block.

```tsx
function ReviewsBetweenBlocks({ bridge, items }: SideColumnRenderProps) {
  return (
    <bridge.Column position="center" width="100%" alignment="after" spacing="reserve">
      {items.map((item) => (
        <bridge.Item key={item.id} item={item} />
      ))}
    </bridge.Column>
  );
}
```

- `position="center"` centers the column horizontally in the Page layout
  container. `width="100%"` spans that container even for an indented anchor.
  Leave `offset` at zero for full width. For a narrower column, positive
  offsets shift it right and negative offsets shift it left in CSS pixels.
- `alignment="after"` puts the stack below the entire block, including visible
  children. Use `before` above the block. The `top`, `center` and `bottom`
  alignments target the anchor's own row and can cover its text.
- `spacing="reserve"` makes room for the stack extending beyond the block.
  Collision shifts add no extra margin. Use `flow` only for intentional
  overlays here, since the following block stays in place.

Check an anchor with visible children. Expand the card and verify the next
block stays readable. Remove the card and verify the extra space disappears.

## Persist editable notes

Follow [side-notes.tsx](../../../demo/src/editor-sides/side-notes.tsx). A
`SideItem` holds temporary React content. Appending it creates no CRDT record
or undo entry. For the demo's existing `blocks` column, call
`addSideNote(reactPanel.editor, blockId, lines)` after the panel checks above.
`watchSideNotes` creates the item. Appending it manually too would duplicate it.

1. Register structural types and validate the anchor property. Keep note storage
   outside the visible journal subtree in the same document. Check canvas
   projection, snapshots and clipboard scope for both roots.
2. Insert the note through document block operations under the storage root.
   Store the anchor ID on the note and create ordinary child blocks through
   the writing block factory. Render a nested `EditorPanel` for the note ID
   using the same editor and a plain `PageSurface` without side columns.
3. Reconcile notes initially and on structure changes. Track note ID, anchor
   ID and temporary item ID separately. Preserve unaffected items. If anchors
   can change through props alone, observe those changes too.
4. When an anchor leaves the panel, remove its presentation. Preserve the stored
   note so undo or a returning anchor can restore it. For explicit deletion,
   validate the note type and parent and remove the document block. Let the
   subscription update the column.

## Verify the affected behavior

Follow [repository rules](../../../AGENTS.md) and
[rivto-performance-testing](../rivto-performance-testing/SKILL.md) for runtime
changes. Extend [side-columns.spec.ts](../../../e2e/side-columns.spec.ts) for
browser behavior. Run behavioral Playwright checks with 12 workers and rerun
failures with one. Run performance measurements with one worker.

- Add two items to one anchor. Dismiss one and verify the other keeps its draft.
  Check missing columns, unrelated panels, cleanup and re-registration.
- Move the anchor, scroll it out of the DOM and back, switch surfaces, resize
  and check keyboard access and spacing after collapse or removal.
- For notes, test multi-block paste, arrow navigation, empty-note controls,
  visible drop feedback between blocks, undo and reopening stored content.
  Check that note blocks stay out of the main journal.
