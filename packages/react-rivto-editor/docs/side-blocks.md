# Side columns and editable notes on Page

Give `PageSurface` a `sideLayout` option to place content at visible block
anchors. Each Page creates its own
[`SideLayoutController`](../../rivto-page/README.md#side-columns-on-page).
The Page measures anchors, arranges components, reserves vertical space when
requested and releases the controller on unmount. The host chooses column IDs,
geometry, renderer registrations and persistence.

For temporary JSX use `<PageSurface sideLayout={{}} />`. To share content
across occurrences, supply a stable `SideNodeStore` from the host.
For document storage, use `new DocumentSideNodeStore(editor.getDocument())`
from `@chulane/rivto-react`. Call `store.prepare()` once before sharing the document. A stored
node has a stable ID, a renderer type and a data object.
The column and block anchor determine its position in the shared order.
The layout keeps measured dimensions, React elements and event handlers in
memory. Clipboard payloads for ordinary document blocks exclude these nodes.

## Registering an extension

The extension below uses a named column shared with other extensions. It
registers a renderer when the Page is mounted, then creates a node only on a
user action. The component receives the ID and subscribes to that node with
`useSideNode(id)`. A thread edit updates the node without refreshing the Page
or rebuilding the column order. The demo wraps this existing subscription
in `useCommentThread` and `useSideNote` for message edits and note deletion.
Neither component needs a second subscription to the underlying plugin data.

```tsx
import { useLayoutEffect } from "react";
import { useSideNode, type SideNodeStore } from "@chulane/rivto-page";
import {
  EditorPanel,
  PageSurface,
  useReactPanel,
  type ReactEditorApi,
  type ReactEditorExtension,
} from "@chulane/rivto-react";

function Journal({ editor, store }: { editor: ReactEditorApi; store: SideNodeStore }) {
  return (
    <EditorPanel editor={editor}>
      <PageSurface sideLayout={{ store }} />
    </EditorPanel>
  );
}

function ReviewNote({ id }: { id: string }) {
  const { node, operations } = useSideNode<{ text: string }>(id);
  if (!node || typeof node.data?.text !== "string") {
    return null;
  }
  return (
    <div>
      <textarea
        aria-label="Review note"
        value={node.data.text}
        onChange={(event) => operations.setData("text", event.currentTarget.value)}
      />
      <button type="button" onClick={operations.remove}>Delete</button>
    </div>
  );
}

function ReviewColumn() {
  const panel = useReactPanel();
  useLayoutEffect(() => {
    const layout = panel.sideLayout;
    if (!layout) {
      return;
    }
    return layout.register({ type: "review", render: ReviewNote });
  }, [panel]);
  return null;
}

const reviewExtension: ReactEditorExtension = {
  id: "example.review",
  setup(editor) {
    editor.extensions.mount(ReviewColumn, "afterSurface");
    editor.slashCommands.register({
      id: "example.review.add",
      title: "Review note",
      group: "Actions",
      isAvailable: ({ reactPanel }) => !!reactPanel.sideLayout,
      execute: ({ reactPanel, blockId }) => {
        reactPanel.sideLayout?.append("right", blockId, { type: "review", data: { text: "" } });
      },
    });
  },
};
```

Have the host create the shared column once per mounted Page.

```tsx
import { SideColumn, sideColumnStyle } from "@chulane/rivto-page";

import { useSideColumns } from "@chulane/rivto-react";

const columns = {
  right: () => <SideColumn style={sideColumnStyle("right", 220)} alignment="top" />,
};

function ReviewColumns() {
  useSideColumns(columns);
  return null;
}
```

Mount `ReviewColumns` with `editor.extensions.mount(ReviewColumns, "beforeSurface")`
during setup. Keep the mapping stable. Replacing it or unmounting removes those
live columns and their temporary JSX. The stored entries survive.
For imperative registration use `layout.addColumn({ id: "right", render: columns.right })`
and release the returned column with `layout.removeColumn(column)`.

Registering a component does not create columns. A command targeting a missing column throws.

Include `reviewExtension` in the host's `createReactEditor` extensions. Read
`panel.sideLayout` inside the effect or command that needs the columns.
React can start rendering the next presentation before it commits removal
of the previous controller. The live handle is absent on Edgeless, embeddings
and Page occurrences without a configured layout. A scoped Page must match
`sideLayout.rootBlockId`. Supplying this ID to both the panel and the layout
keeps other subtrees in the same document isolated.

The Page creates the controller before mounting surface extensions. Keep
`store` and the optional `generateId` callback stable across rerenders to keep
the same controller. By default generated IDs use `crypto.randomUUID()`.
A custom generator must return unique nonblank identifiers acceptable to the
host's storage. The Page borrows the adapter and the editor owns the document.
An extension unregisters its own renderers on cleanup. The Page destroys its
columns, temporary content and subscriptions on teardown.

## Page setup for editable block content

The [demo](../../../demo/src/editor-sides) uses the React package adapter with two
reserved roots in one document. `pageRootId` owns the authored page blocks.
`storageRootId` owns the container roots referenced by editable side nodes.
Full-document root reads include both. The visible Page is scoped to the
children of `pageRootId`, keeping note roots outside the Page's block list.

The React package exports [`sideBlocksExtension()`](../src/extensions/side-blocks/side-blocks-extension.ts)
and [preparation helpers](../src/extensions/side-blocks/side-block-page.ts).
Register the block types before preparing the document. Run preparation
once on the initializer before connecting replicas. Repeated calls on the
same document reuse the existing topology and preserve authored block order.
Initialization is excluded from user undo history. For a shared document
with only lightweight comments, call `store.prepare()` before peers fork to
initialize the shared order without allocating either block root.

```tsx
import { createSideBlockStore, prepareSideBlockPage } from "@chulane/rivto-react";

// Install sideBlocksExtension() and the host's container type before preparation.
const { pageRootId } = prepareSideBlockPage(reactEditor);
const store = createSideBlockStore(reactEditor, { note: "demo.side-note-container" });

const journal = (
  <EditorPanel editor={reactEditor} rootBlockId={pageRootId}>
    <PageSurface sideLayout={{ rootBlockId: pageRootId, store }} />
  </EditorPanel>
);
```

Followers read `getSideBlockPage(editor.getDocument())` or wait for the
initializer with `waitForSideBlockPage(document, signal)`. A missing or
malformed descriptor, a missing or nested root, or an unexpected root type
yields `undefined` from the reader. Both root IDs and all descendants are
unique across the document.

## Creating and reading notes

[`createEditableSideBlock`](../src/extensions/side-blocks/create-editable-side-block.ts)
validates the prepared page, the anchor and the supplied column ID.
A live layout requires a registered column. Seeding accepts any safe, nonblank ID. It inserts an
ordinary `BlockInput` in the storage root and appends the side node inside one
history batch. Registered processors and type validation apply just as they
do to authored blocks. The note's `data.rootBlockId` points to the inserted
container. Only the column order records the location.

```ts
// In a Page command, the layout is borrowed from the invoking reactPanel.
// During seeding the helper can instead use a short-lived controller.
const note = createEditableSideBlock(reactEditor, {
  blockAnchorId: anchor.id,
  type: "note",
  columnId: "right",
  container: {
    type: "demo.side-note-container",
    children: [{ type: "paragraph", content: "An editable note" }],
  },
}, reactPanel.sideLayout);
```

A host can inspect the stored order without mounting a Page or retaining the
original object. Validate each reference and its storage parent before
editing its subtree. Use `getStoredSideBlockContainer` from `@chulane/rivto-react` to check the
expected container type and current parent before exposing editing controls.

```ts
const discussion = store.getColumn("right");
for (const [blockAnchorId, entries] of discussion.blocks) {
  for (const { id, type } of entries) {
    if (type !== "note") {
      continue;
    }
    const data = store.getNode(id)?.data;
    if (data && typeof data === "object" && "rootBlockId" in data &&
        typeof data.rootBlockId === "string") {
      const root = getStoredSideBlockContainer(
        reactEditor.getDocument(),
        data.rootBlockId,
        "demo.side-note-container",
      );
      if (root) {
        console.log(blockAnchorId, root.id);
      }
    }
  }
}
```

## Column layout

Use a stable column ID for persisted entries. A second renderer can borrow
the same column with `layout.getColumn(id)`. Each type has one registration
per Page, shared by all current and future columns. Unknown types retain their positions and data. A late registration
reveals them immediately. Removing a registration hides its components while
leaving the stored order intact.

Use `append(blockAnchorId, content)`, `prepend(blockAnchorId, content)` or
`insert(blockAnchorId, index, content)` for a stored description or any React
node. The index includes temporary entries and stored nodes whose renderer
is missing. During document updates a temporary item stays before its next
surviving stored sibling or at the end. Sibling insertions and removals preserve
the other items' IDs and React identity. To remove an item use
`column.remove(id)`. To remove all entries for one anchor or the entire
column use `column.clear(blockAnchorId)` or `column.clear()`. To detach the
column from this view while retaining persisted content, call
`layout.removeColumn(column)`.

Each call to `addColumn` returns an independent column. Use `sideColumnStyle("left")`
or `sideColumnStyle("right")` for a physical edge, or `sideColumnStyle("center")` for the center line. External
columns sit outside the Page without reducing its width. Allow overflow in
the host where these components should be visible. The signed `offset` in
CSS pixels defaults to zero. A positive offset moves an outer column away
from its edge and a center column to the right. A negative offset moves
an outer column inward and a center column to the left.

Components at one anchor form an ordered list separated by `gap`, defaulting
to 8 CSS pixels. Each column aligns the whole group to the anchor row's
`"top"`, `"center"` (default), or `"bottom"`. The `"before"` and `"after"`
alignments use the edges of the entire visible subtree. For example, this
column inserts content spanning the Page after the last visible descendant.

```tsx
const column = layout.addColumn({
  render: () => (
    <SideColumn style={sideColumnStyle("center", "100%")} alignment="after" spacing="reserve" />
  ),
});
const itemId = column.append(anchor.id, "Review this section");
```

With `overlap: "down"` (default), a later group moves below the preceding
group when they collide. The `"uniform"` policy redistributes a colliding run
around its preferred positions. The `"allow"` policy leaves distinct groups at
their preferred positions even if they overlap. It preserves the list order at
one block. Different columns can overlap in the same physical area. Put
components that must avoid one another in the same column.

The default `spacing: "reserve"` makes room above and below the anchor's
visible subtree. Only the part extending beyond that subtree adds space.
When two columns reserve the same boundary, Page uses the greatest required
overflow there. A component after one sibling and another before the next
share a boundary until a block is inserted between their original anchors.
With `spacing: "flow"`, the component can extend beside neighboring rows
without adding vertical space. Centered flow content can cover document text.

Left and right components show a curved connector to the center of the nearest
side of their anchor row. `connectors` selects `"first"` (the default),
`"all"`, `"center"`, or `"none"`. First connects the first mounted
`SideBlockCard`. All connects every mounted card. Center connects once at the
page-facing edge and vertical center of all card bounds. A non-disabled mode
falls back to the component bounds when a lightweight renderer has no cards.
Center columns never show a connector.

Wrap mounted panels in `EditorSideConnectorModeContext.Provider` to apply a live,
presentation-only override. An undefined context value keeps the Page's
configured `connectors` value. Changing the context value updates the
existing layout without replacing the editor, panel, document, or side content.
The demo exposes this override as the `Side block wires` select. Its choice is
session-only host state and returns to the configured default after a reload.

The column layout follows visual anchor order and explicit per-block list order. The layout only
measures mounted anchors and the cards needed by the selected connector mode.
Side components are hidden while their anchor is collapsed, outside the panel,
or unmounted by virtualization, and return when it mounts again.

## Width and column rendering

The second argument of `sideColumnStyle` accepts a positive CSS pixel count (default 280) or a
percentage of the Page. The third argument sets the offset in CSS pixels.
For other layouts, `useSideLayout()` returns the editor and container viewport
rectangles or null before mounting. Narrow gutters can shrink visible cards. The demo moves
cards into the document flow on narrow screens. Width belongs to the layout.
Apply a host class to `SideColumn` to choose when its cards follow the Page.
The layer stacks in-flow cards in column order.

```css
@media (max-width: 1000px) {
  .discussion {
    display: contents;
    --rivto-side-block-position: static;
    --rivto-side-connector-display: none;
  }
}
```

To wrap a column, pass a component as `render` to `addColumn` and include
[`SideColumnContent`](../../rivto-page/README.md#custom-column-markup) once.

A custom renderer can call [`useSideColumnProps(id)`](../src/extensions/side-blocks/use-side-column-props.ts) from `@chulane/rivto-react`.
It uses [`usePluginData`](developer-guide.md) to read the optional path
`editor_sides.columns[id].props`. A missing or malformed record yields an
empty object. The default columns declare no fields, create no records and
do not subscribe to that path.

## Document storage and history

[`DocumentSideNodeStore`](../src/extensions/side-blocks/document-side-node-store.ts) uses
`pluginData.editor_sides`. The host supplies portable data records and
chooses how to synchronize and validate them. The adapter persists these fields.

| Field                     | Stored value                                             |
| ------------------------- | -------------------------------------------------------- |
| `page`                    | Optional `pageRootId` and `storageRootId`                |
| `order`                   | Shared list of `{ columnId, blockAnchorId, id }` entries |
| `nodes[id]`               | Type and data fields                                    |

Filtering the order by column ID and anchor yields the list for one block.
The shared sequence is initialized before replicas start editing so concurrent
first insertions survive. Column subscriptions track membership, order and type.
Data changes notify only the
affected nodes. The CRDT merges independent fields and resolves concurrent
writes to the same field. Measured positions, alignment policies, offsets,
gaps and React nodes stay local to the view.

The editor snapshot includes the descriptor, order, nodes and column
preferences in plugin data. The `rivto.side-block-page` and
`rivto.side-block-storage` roots and their descendants use ordinary persisted
block fields. Moving an anchor retains its association. Copying an authored
block excludes its side nodes. Deleting the anchor temporarily hides them,
so undo can restore them with their data intact.

Editable content uses ordinary `reactEditor.blocks` methods. Each mutation below is
an undoable editor operation. Wrap related operations in
`reactEditor.history.batchUpdates` when they must undo together.

```ts
const rootBlockId = note.data.rootBlockId;

// Append a block to this side item.
const child = reactEditor.blocks.insertBlock(
  { type: "paragraph", content: "Second paragraph" },
  { parentId: rootBlockId },
);

// Update it, list the container's current children, then remove it.
reactEditor.blocks.updateBlock(child.id, { content: "Updated paragraph" });
const children = reactEditor.blocks
  .getChildIds(rootBlockId)
  .map((id) => reactEditor.blocks.getBlockNode(id));
reactEditor.blocks.removeBlock(child.id);

// The configured store removes a note's owned subtree with its node.
store.remove(note.id);
```

[`createSideBlockStore`](../src/extensions/side-blocks/side-block-page.ts)
checks the node type, container type and current parent. It deletes only
a note-owned subtree still under the storage root. Clear and remove use
the same cleanup policy. Undo restores the subtree and order together.
Applications with shared or external content choose their own deletion policy.

## Comments and editable notes in the demo

The [comments extension](../../../demo/src/extensions/comments/comments.tsx)
registers `comment` on the Page. Comments and right notes share the ordered
list in `right`, reserve space below their anchor and use the same configured width.
The left column remains independent.
The ordinary journal exposes **Add comment** in the block menu. With
`?sideBlocks`, the demo also installs the Page comment slash command. An
unprepared Page can show lightweight comments without editable block storage.

A thread stores `resolved`, an optional `rootMessageId` and a shared
`messages` map in its node data. The extension sets the first message and
root ID together. Editing one message uses an addressed write to
`["messages", messageId]` inside that node. Concurrent changes to distinct
messages merge. Deleting a reply affects just its field. Removing the
thread or its first displayed message deletes the node and its messages
together. An extension that loads its own server content can persist only
an external ID and resolve that ID in its renderer.

The default demo shows a left flow note and a right note that reserves space. Each demo note is created with
`createEditableSideBlock`; the root's children are ordinary collaborative
document blocks. The demo registers a contentless
`demo.side-note-container` block as that root and uses the shared container
behavior. Its children retain their own
IDs, type, content, properties, list properties, plugin data and descendants
through the document manager. The demo displays each child in a
separate card using its registered Page layout and block renderer. The demo creates an
independent panel for each note that reads and writes the document subtree while
the side root remains outside the page panel. Its
slash and block context menus use the shared runtime registrations, including
block types registered after the side panel mounts. Side panels support block
deletion, duplication, and merging with Backspace. List and background menu actions use the shared Page
presentation. The panel can read, edit, insert, move, indent, outdent, and import nested blocks.
Side-block property updates, type changes, creation, and import run the editor's
registered block processors. Ordered property batches use the same intermediate
processor state as document updates and publish only after all changes succeed.
Keyboard indent and outdent resolve move policies against the invoking panel's
collection, including nested blocks. Backspace at the start of a nested block
can also outdent it within the side panel.
Columns stack their lanes when their available width cannot accommodate them
side by side. Their drop axis follows the displayed layout.
The shared expanded-container dialog opens the document-owned subtree, so Bento,
Kanban, and Table blocks in a side note retain their editable children.
When the host installs `pageDragExtension`, side panels use the same drag handles,
drop feedback, and block movement policies as other Page occurrences. Ordinary
outlines retain Page's depth bands. Drop on block content for a child outline, at
the outer edge of a gap for a sibling line, or farther inward along a lower boundary
for an indented child line. Explicit container lanes and backgrounds retain their
registered placement. Blocks can be reordered or nested within a note and moved
between eligible panels, and keyboard indent/outdent remains available. These moves
use document history and can be undone. Without that extension, the side editor
retains its non-drag interactions.
The block context menu can also be opened from a focused side block with
Shift+F10 or the Context Menu key. Dismissing it restores keyboard focus.
While the menu remains open, document updates refresh registered actions and
their checked states, including actions that inspect nested blocks. Application
state outside the document does not independently trigger a menu refresh.
An editor embedded inside a side block retains its own context-menu input and
does not open the enclosing side card's menu.

`SideBlockEditor` provides this panel to its children. Supply the record's
`data.rootBlockId`; the panel displays that container's children and shares
document history.
It intentionally uses an empty `rootElementId` to select no element tree. Element
IDs must be nonempty, so this scope cannot collide with persisted data. Element
reads are empty and writes are rejected, preventing the Page-only side panel from
maintaining canvas cards. Omitted or `null` element roots elsewhere still select
the complete document element tree. This convention depends on empty IDs remaining
invalid. Side editors that need canvas elements require a separate supported scope.
Each occurrence has its own selection, while block content, subscriptions and undo
remain owned by the document. The panel is created after mounting and destroyed on
unmount. Changing the root creates a new panel for the new subtree. Renderers use
`useSideNode(id)` for the current association. A host reading outside React
uses `store.getNode(id)`, which returns `undefined` for a missing node.
`SideBlockContent` borrows the same Page surface content as a document page, including
the panel controller, registered layouts, ordinary outline drop placement, empty
drop destination, and host virtualization settings. Apply note padding to
`.rivto-side-block-content` so its open space accepts drops before the first
card and after the last. Dropping into an empty note inserts its first child.
Use `<SideBlockContent emptyContent={<PageAddBlockButton dropZone />} />` for the same
add control as the document Page. The optional `dropZone` appearance gives the empty
surface a dashed button that highlights when the panel can accept a drop.
Pressing the button appends a default writing block in this
panel, places the caret in it, and supports one-step undo. The demo supplies
`canInsert` to recheck note ownership on activation. Custom empty content can
also render inside the receiving surface. The component supplies the compact side
class instead of `.page-surface`, does not register as a cross-journal navigation
root, and leaves trailing creation to the note's existing empty Add control and
normal keyboard or context-menu actions. Its Page roots are wrapped as cards without
changing nested layouts. `SideBlockEditor` mounts the runtime's current extension UI
and updates it when registrations change. Block IDs must be unique within the document.
The panel owns its own selection while borrowing the document editor and its history.
Mutations through the panel respect the boundary at its selected root.
The editor's keyboard and context menu add or delete individual items. On narrow screens, these example
notes stack after the document. Note associations are plugin data. Their block
subtrees are stored and synchronized by the same document manager as the page, so independent
block edits do not replace the entire note. Open
`/?sideBlocks=1` and use `/comment`, `/side`, or `/full` to create additional examples. The block
context menu also adds notes to the left or right of the clicked block, or creates
a right-side comment thread. Comment threads use the same side layout with
reserved spacing, so the following block moves down as replies are added.

The demo note's top-right controls delete the whole note or open its appearance
settings. Appearance, fill, border color, dashed style, and dash animation are
stored on the document container. Fill and border use the same color swatches as
the block-handle menu, with an additional explicit transparent choice. Borderless editor appearance hides the fill
and border while preserving their settings. Reduced-motion preferences disable
the dash animation. The empty note offers an Add block control. Populated notes
use the editor's normal keyboard and context-menu block actions.

## Lifecycle and compatibility

The Page layout is optional. Disconnecting a renderer, switching presentations,
unmounting the Page or hiding an anchor leaves shared nodes intact. Explicit
node removal is a document edit. To change grouping or spacing, update the
[host's named columns](../../../demo/src/editor-sides/column-options.tsx).
To share order across occurrences, reuse each column's ID with the same
document store.

The experimental per-record namespaces and earlier `additionalBlocks` format
have no automatic migration. Ordinary documents can be prepared once with
`prepareSideBlockPage` before replication. See the [Page view](../../rivto-page/src/editor-sides/editor-sides.tsx),
[React lifecycle](../src/surfaces/page/page-side-layout.tsx) and
[demo integration](../../../demo/src/editor-surface.tsx).
