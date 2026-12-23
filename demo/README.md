# Rivto demo

This is the Vite/React development host for the Rivto workspace.

## Run locally

From the repository root:

```sh
pnpm install
pnpm demo
```

Open <http://localhost:5173>.

### Side columns

Scroll past the HTML widgets to **A morning with the birds** in today's journal.
The first paragraph has a two-block side note on the left and a comment thread
on the right. The next paragraph has a stack of reminders. The standalone example at
<http://localhost:5173/?sideColumns=1> uses a walking itinerary. In either
view, right-click a block handle or type `/` in a writing block to add a card.

- **Add comment** starts a thread. Enter sends a message. You can edit replies,
  resolve and reopen the discussion, or delete it.
- **Add side note** creates an independent note beside the selected block.
  Press Enter or paste multiple lines to add blocks inside the same card.
  Drag a journal block between note rows to move it at the insertion line.
  Only an empty note shows an **Add block** button.
  Invoke the command again for another note on the same anchor. The × button
  deletes this note and its children. Undo restores them together.
- **Add reminders** attaches a stack of three sample alerts. Hover to preview,
  or use the disclosure button with touch or keyboard. Escape collapses the
  list. Dismissing its last reminder removes the stack.

Comments and reminders share the right column. When the cards beside a block
are taller than the block itself, the next block moves down to make room.
Collapsing or removing cards releases the extra space. Each reminder stack is
one measured side item. Notes on the left leave the document spacing unchanged.

The journal and its side notes share one CRDT document and undo history.
Two hidden roots keep their blocks separate.

```text
demo.side-page
  └─ Journal block A
demo.side-storage
  ├─ demo.side-note (blockAnchorId = A)
  │   ├─ Paragraph
  │   └─ Paragraph
  └─ demo.side-note (blockAnchorId = A)
      └─ Paragraph
```

Each note uses an `EditorPanel` scoped to its own children. Moving the anchor
keeps its notes. Removing the anchor hides them until it returns. Snapshots
include both trees. The demo creates a fresh document on browser reload.
Comments, reminders and drafts survive switching to Edgeless and back, but
belong only to the mounted journal panel.

At widths up to 980px, both columns appear above the journal. The standalone
example keeps all anchor blocks mounted at these widths so that even cards
attached to distant rows stay accessible. On wider screens, use
`?sideColumns=1&repeat=200` to try scrolling a large virtualized journal
while editing a draft.

### Synced editors (same PC)

Open <http://localhost:5173/?sync=1> to show two editors that share one Yjs
document through a local `BroadcastChannel` provider (no signaling server).

Edit either pane — the other should converge. Optional `room=` selects the
channel name so another tab can join the same room, for example
`/?sync=1&room=my-room`.

`pnpm demo` starts only Vite. Development aliases resolve
`@chulane/rivto` and `@chulane/rivto-react` directly to workspace sources, so
core and React edits are hot-reloaded without building or watching package
output.

## Production build

From the repository root:

```sh
pnpm demo:build
pnpm --dir demo exec vite preview
```

The production files are generated in `demo/dist/`.

The demo build also consumes workspace sources. Run the individual core and
React package builds only when verifying their publishable `dist` output.

## Checks

```sh
pnpm demo:check
pnpm demo:build
```
