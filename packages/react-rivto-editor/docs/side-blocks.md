# Editor sides and editable side blocks

An `EditorSide` describes a card, its anchor, placement and renderer data.
On a Page, `EditorSides` resolves a block anchor in the current occurrence,
mounts the registered component and positions it beside or below the row.
The host supplies the cards and handles changes to data and width or removal.
Both the component and the renderer registry are available from
`@chulane/rivto-page` for use with a standalone Page.

For a document-backed Page, create one `EditorSideRegistry` and install
`editorSidesExtension({ registry })` from `@chulane/rivto-react`. The extension
subscribes to document plugin data and installs the Page wrapper automatically.
Extensions register content types with that same registry. A lightweight card
can store its content directly in its record. The demo discussion extension
stores messages separately and displays a thread beside its block on Page.
Block clipboard payloads exclude these document plugin records.

## Page setup for editable block content

Editable side content uses one scoped page inside the same document. The
document has two reserved document roots: `pageRootId` owns the authored page
blocks, while `storageRootId` owns the roots referenced by editable side-block
records. A full-document root read therefore sees both reserved roots. The
normal Page panel is scoped to `pageRootId`, so its root IDs are only the page's
visible blocks; side roots remain outside that panel boundary.

For editable notes, install `sideBlocksExtension()` to register the two root
types. Pass `getPageRootId: (doc) => getSideBlockPage(doc)?.pageRootId` to
`editorSidesExtension` so it selects the authored Page panel. The creator
prepares the roots before starting replication or publishing the initial snapshot:

```ts
import { prepareSideBlockPage } from "@chulane/rivto-react";

// `editor` is a React editor whose extension setup has already completed.
const { pageRootId, storageRootId } = prepareSideBlockPage(editor);
// Persist the document or connect its provider only after preparation.
```

Preparation is host initialization, not a peer startup step. Replicas discover
the persisted IDs instead of creating competing roots. The preparation
transaction is excluded from user undo history:

```ts
import { getSideBlockPage } from "@chulane/rivto-react";

const page = getSideBlockPage(editor.getDocument());
if (!page) {
  throw new Error("Document has not been prepared for editable side blocks");
}

const { pageRootId, storageRootId } = page;
```

Use `pageRootId` as the normal `EditorPanel` root. `storageRootId` is a storage
boundary for setup and side-root placement, not a Page panel ID. Block IDs stay
unique across the complete document, not merely within either panel.
`getSideBlockPage` returns `undefined` if the descriptor is missing or malformed,
if either reserved root is missing or nested, or if its type has changed.

## Registration and creation

Given the host's existing `coreEditor`, use separate persisted types for
lightweight data and editable block content.
The editable renderer validates its unknown plugin data and storage ownership
before it opens a scoped editor:

```tsx
import type { DocumentModel } from "@chulane/document-model";
import { EditorSideRegistry, type EditorSideRendererProps } from "@chulane/rivto-page";
import {
  createEditableSideBlock,
  createReactEditor,
  createEditorSide,
  DEFAULT_WRITING_BLOCK_TYPE,
  getEditorSide,
  getSideBlockPage,
  getEditorSides,
  prepareSideBlockPage,
  editorSidesExtension,
  sideBlocksExtension,
  SideBlockContent,
  SideBlockEditor,
  standardPreset,
  useReactPanel,
} from "@chulane/rivto-react";

const LIGHTWEIGHT_NOTE_TYPE = "app.lightweight-note";
const EDITABLE_NOTE_TYPE = "app.editable-note";

function LightweightNote({ side, update, remove }: EditorSideRendererProps) {
  if (typeof side.data !== "string") {
    return <div role="alert">Invalid lightweight note data</div>;
  }
  return (
    <div>
      <textarea
        aria-label="Note"
        value={side.data}
        onChange={(event) => update(event.currentTarget.value)}
      />
      <button type="button" onClick={remove}>Delete</button>
    </div>
  );
}

function readEditableRootId(
  document: Pick<DocumentModel, "blocks" | "pluginData">,
  data: unknown,
): string | undefined {
  if (
    !data ||
    typeof data !== "object" ||
    Array.isArray(data) ||
    !("rootBlockId" in data)
  ) {
    return undefined;
  }
  const rootBlockId = data.rootBlockId;
  const page = getSideBlockPage(document);
  if (
    typeof rootBlockId !== "string" ||
    !rootBlockId ||
    !page ||
    document.blocks.getParentId(rootBlockId) !== page.storageRootId ||
    document.blocks.getBlockNode(rootBlockId)?.type !== DEFAULT_WRITING_BLOCK_TYPE
  ) {
    return undefined;
  }
  return rootBlockId;
}

function EditableNote({ side }: EditorSideRendererProps) {
  const panel = useReactPanel();
  const rootBlockId = readEditableRootId(panel.editor.getDocument(), side.data);
  if (!rootBlockId) {
    return <div role="alert">Invalid editable note data</div>;
  }
  return (
    <SideBlockEditor rootBlockId={rootBlockId}>
      <SideBlockContent />
    </SideBlockEditor>
  );
}

// createReactEditor runs extension setup before it returns. Preparation must
// happen afterward because it creates the extension's reserved block types.
const registry = new EditorSideRegistry();
const reactEditor = createReactEditor({
  editor: coreEditor,
  extensions: [
    standardPreset(),
    sideBlocksExtension(),
    editorSidesExtension({
      registry,
      getPageRootId: (document) => getSideBlockPage(document)?.pageRootId,
      defaultWidth: 240,
      layout: {
        left: { alignment: "center", overlap: "down", offset: 24 },
        right: { alignment: "top", overlap: "uniform", offset: -8 },
      },
    }),
    {
      id: "example.notes",
      setup(editor) {
        editor.extensions.registerCleanup(
          registry.register({ type: LIGHTWEIGHT_NOTE_TYPE, render: LightweightNote }),
        );
        editor.extensions.registerCleanup(
          registry.register({ type: EDITABLE_NOTE_TYPE, render: EditableNote }),
        );
      },
    },
  ],
});

const { pageRootId } = prepareSideBlockPage(reactEditor);
const anchor = reactEditor.blocks.insertBlock(
  { type: DEFAULT_WRITING_BLOCK_TYPE, content: "Page paragraph" },
  { parentId: pageRootId },
);

createEditorSide(reactEditor.getDocument(), {
  blockAnchorId: anchor.id,
  type: LIGHTWEIGHT_NOTE_TYPE,
  data: "A lightweight note",
  spacing: "flow",
});

const note = createEditableSideBlock(reactEditor, {
  blockAnchorId: anchor.id,
  type: EDITABLE_NOTE_TYPE,
  placement: "right",
  spacing: "reserve",
  container: {
    // Registered by standardPreset before prepareSideBlockPage runs.
    type: DEFAULT_WRITING_BLOCK_TYPE,
    children: [
      { type: DEFAULT_WRITING_BLOCK_TYPE, content: "An editable note" },
    ],
  },
});

const rootBlockId = note.data.rootBlockId;
```

`createEditableSideBlock` accepts an ordinary `BlockInput`; registered block
processors and validation apply exactly as they do to Page creation. The
returned side-block record always stores the created container ID in
`data.rootBlockId`. The example uses the built-in writing block as its container;
a custom container type must likewise be registered before creation. There are
no separate AI or side-editor mutation methods.

An editing agent can rediscover records after a reload without retaining local
objects. List the current records, re-read each selected ID, and reject unknown
or stale data before editing its subtree:

```ts
const document = reactEditor.getDocument();
const editableNotes = getEditorSides(document).flatMap((listed) => {
  const current = getEditorSide(document, listed.id);
  if (!current || current.type !== EDITABLE_NOTE_TYPE) {
    return [];
  }
  const rootBlockId = readEditableRootId(document, current.data);
  return rootBlockId ? [{ record: current, rootBlockId }] : [];
});
```

`spacing: "reserve"` is the default and reserves vertical room above and below
the entire anchor block, including visible descendants. Side cards stay aligned
to the parent row. Only the part extending beyond the block adds space. With `"flow"`, the
component can extend beside neighboring document rows.
`placement: "right"` is the default; `"left"` places a component on the other
side. Left and right components sit outside the page column and do not narrow it;
flowing components also do not add vertical space. The host must allow overflow
where those components should be visible.

The host creates a `EditorSideRegistry` and passes it to the page layout and the
extensions that contribute cards. Each extension registers its renderer and
layout together in `setup`. Return the registration disposer for a single
registration or attach it to the extension with `editor.extensions.registerCleanup`
when setup owns multiple resources. The registry rejects duplicate types and
refreshes mounted pages when registrations change. Records of unregistered
types remain in the document.

```ts
editor.extensions.registerCleanup(
  registry.register({
    type: "review",
    render: ReviewCard,
    layout: { alignment: "top", offset: 40, layers: ["comments", "notes"] },
  }),
);
```

The optional per-type `layout` takes precedence over the shared alignment and
horizontal offset in `editorSidesExtension`. Both sides default to centered
alignment and downward overlap. Top alignment starts a card at the top of its
anchor row. Downward overlap moves a colliding card below the preceding card.
Uniform overlap redistributes a colliding run around its preferred positions.

Different layers can overlap in the same physical area. A card participates in
every listed layer at a single position determined by the largest required
shift. Types without an assignment share an implicit layer. When the page
displays any explicit layers, it uses downward collision handling. The page
reserves space from the largest overflow at each edge of an anchor block.

The signed offset is in CSS pixels. Zero meets the editor edge and negative
values overlap it. A card without a type offset uses its side's shared offset,
then `--rivto-side-block-gap`, which defaults to 16px. Full-width cards start
at the editor edge.

`placement: "full"` spans the editor width below the last visible descendant of the
anchor block with `"reserve"`, or below the anchor row with `"flow"`. It ignores
both side alignment settings. It participates in collision avoidance
across both side columns in its layers. Full-width content with `"flow"` can cover subsequent
document content; use `"reserve"` when it must push content down.

Left and right components show a curved connector to the center of the nearest
side of their anchor row. `layout.connectors` selects `"first"` (the default),
`"all"`, `"center"`, or `"none"`. First connects the first mounted
`SideBlockCard`; all connects every mounted card; center connects once at the
page-facing edge and vertical center of all card bounds. A non-disabled mode
falls back to the component bounds when a lightweight renderer has no cards.
Full-width components never show a connector.

Wrap mounted panels in `EditorSideConnectorModeContext.Provider` to apply a live,
presentation-only override. An undefined context value keeps the extension's
configured `layout.connectors` value. Changing the context value updates the
existing layout without replacing the editor, panel, document, or side content.
The demo exposes this override as the `Side block wires` select. Its choice is
session-only host state and returns to the configured default after a reload.

Components are ordered by anchor position and creation time. The layout only
measures mounted anchors and the cards needed by the selected connector mode.
Side components are hidden while their anchor is collapsed, outside the panel,
or unmounted by virtualization, and return when it mounts again.

`defaultWidth` sets the extension's preferred left and right column width in CSS
pixels. It accepts 120 through 960; each note can persist an independent `width`
override in the same range after its outer-edge separator is dragged or adjusted
with the horizontal arrow keys. The page-facing edge remains fixed. Pointer
cancellation and Escape discard the live preview, while pointer release and each
arrow key create one undoable history item. Full-width notes ignore `width`.

When `defaultWidth` is omitted, the extension leaves width ownership with the
host's `--rivto-side-block-width` CSS custom property and its existing
`min(280px, 35vw)` fallback. The preferred default or stored override is still
bounded by the available viewport gutter, so it can shrink without changing the
persisted preference and expand again when room returns. Host responsive rules
can continue to place notes in the document flow at `width: 100%`; the demo hides
the outer-edge controls in that layout. `--rivto-side-block-gap` defaults to 16px.

Use `createEditorSide`, `updateEditorSideData`, `updateEditorSideWidth`, and
`deleteEditorSide` for lightweight record mutations.
They use the document's history and enforce portable plugin data. Each side block
has an independent namespace so different records created concurrently merge.
Width overrides use a separate namespace and merge with concurrent content
edits, including after a portable snapshot restore. Concurrent edits to the
same content or width use the CRDT's conflict resolution.
Keep data small and use independent records when independent concurrent edits must
merge. Snapshots include plugin data. Moving an anchor retains the association;
copying a document block does not copy its side blocks. Deleting an anchor retains
its side blocks as hidden orphan records so undo can restore them without data
loss. Applications can explicitly delete unwanted records.

Editable content uses ordinary `reactEditor.blocks` methods. Each mutation below is
an undoable editor operation; wrap related operations in
`reactEditor.history.batchUpdates` when they must undo together:

```ts
import { deleteEditorSide } from "@chulane/rivto-react";

const rootBlockId = note.data.rootBlockId;

// Append a block to this side item.
const child = reactEditor.blocks.insertBlock(
  { type: DEFAULT_WRITING_BLOCK_TYPE, content: "Second paragraph" },
  { parentId: rootBlockId },
);

// Update it, list the container's current children, then remove it.
reactEditor.blocks.updateBlock(child.id, { content: "Updated paragraph" });
const children = reactEditor.blocks
  .getChildIds(rootBlockId)
  .map((id) => reactEditor.blocks.getBlockNode(id));
reactEditor.blocks.removeBlock(child.id);

// Removing a complete side item deletes its association and owned subtree as
// one undo item.
reactEditor.history.batchUpdates(() => {
  deleteEditorSide(reactEditor.getDocument(), note.id);
  reactEditor.blocks.removeBlock(rootBlockId);
});
```

The persisted association fields are `id`, `blockAnchorId`, `type`,
`spacing`, `placement`, optional `width`, `createdAt`, and portable `data`. For
editable records, `data` contains `rootBlockId`. The page descriptor persists `pageRootId` and
`storageRootId`; the reserved document roots use the
`rivto.side-block-page` and `rivto.side-block-storage` block types. The page,
side containers, and their descendants otherwise use ordinary persisted block
fields. A schema-v9 snapshot therefore contains both complete root trees in
`blocks` and the descriptor and associations in `pluginData`.

The demo's comments extension registers the `comment` renderer on the shared
registry. The regular journal exposes **Add comment** in the block menu.
With `?sideBlocks`, the demo also installs the Page comment slash command.
A thread can be attached to a block on an ordinary,
unprepared Page. Its renderer receives `EditorSideRendererProps`; each
message occupies a separate collaborative field in the thread's namespace.
Concurrent changes to distinct messages merge. Edits to the same message use
conflict resolution for that field.

The default demo also shows a flow note on each side. Each demo note is created with
`createEditableSideBlock`; the root's children are ordinary collaborative
document blocks. The demo registers a contentless
`demo.side-note-container` block as that root and uses the shared container
behavior. Its children retain their own
IDs, type, content, properties, list properties, plugin data and
children use the document manager. The demo displays each child in a
separate card using its registered Page layout and block renderer. The demo creates an
independent panel for each note; it reads and writes the document subtree while
the side root remains outside the page panel. Its
slash and block context menus use the shared runtime registrations, including
block types registered after the side panel mounts. Side panels support block
deletion, duplication, and merging with Backspace. List and background menu actions use the shared Page
presentation. The panel can read, edit, insert, move, indent, outdent, and import nested blocks.
Side-block property updates, type changes, creation, and import run the editor's
registered block processors. Ordered property batches use the same intermediate
processor state as document updates and publish only after all changes succeed.
Keyboard indent and outdent resolve move policies against the invoking panel's
collection, including nested blocks; Backspace at the start of a nested block
can also outdent it within the side panel.
Columns stack their lanes when their available width cannot accommodate them
side by side; their drop axis follows the displayed layout.
The shared expanded-container dialog opens the document-owned subtree, so Bento,
Kanban, and Table blocks in a side note retain their editable children.
When the host installs `pageDragExtension`, side panels use the same drag handles,
drop feedback, and block movement policies as other Page occurrences. Ordinary
outlines retain Page's depth bands: drop on block content for a child outline, at
the outer edge of a gap for a sibling line, or farther inward along a lower boundary
for an indented child line. Explicit container lanes and backgrounds retain their
registered placement. Blocks can be reordered or nested within a note and moved
between eligible panels, and keyboard indent/outdent remains available. These moves
use document history and can be undone. Without that extension, the side editor
retains its non-drag interactions.
The block context menu can also be opened from a focused side block with
Shift+F10 or the Context Menu key; dismissing it restores keyboard focus.
While the menu remains open, document updates refresh registered actions and
their checked states, including actions that inspect nested blocks. Application
state outside the document does not independently trigger a menu refresh.
An editor embedded inside a side block retains its own context-menu input and
does not open the enclosing side card's menu.

`SideBlockEditor` provides this panel to its children. Supply the record's
`data.rootBlockId`; the panel displays that container's children and shares
document history.
It intentionally uses an empty `rootElementId` to select no element tree. Element
IDs must be nonempty, so this scope cannot collide with persisted data; element
reads are empty and writes are rejected, preventing the Page-only side panel from
maintaining canvas cards. Omitted or `null` element roots elsewhere still select
the complete document element tree. This convention depends on empty IDs remaining
invalid; side editors that need canvas elements require a separate supported scope.
Each occurrence has its own selection, while block content, subscriptions and undo
remain owned by the document. The panel is created after mounting and destroyed on
unmount; changing the root creates a new panel for the new subtree. Renderers can use
`getEditorSide(document, id)` to read the current record without constructing a
plugin-data namespace; missing or malformed records return `undefined`.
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
The panel owns its own selection while borrowing the document editor and its history;
mutations through the panel respect the boundary at its selected root.
The editor's keyboard and context menu add or delete individual items. On narrow screens, these example
notes stack after the document. Note associations are plugin data; their block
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
and border while preserving their settings; reduced-motion preferences disable
the dash animation. The empty note offers an Add block control; populated notes
use the editor's normal keyboard and context-menu block actions.

## Lifecycle and compatibility

The package and API names changed when the Page layout was extracted.
Existing documents keep their `rivto.side-blocks.<id>` associations,
`rivto.side-block-widths.<id>` overrides, message namespaces and editable
subtree IDs. Open a document saved with this format directly. Registration
with the old public names must be updated in application code. The
[reading guide](../../../dev_notes/sidebars-review-guide.md) links the Page
component, the document bridge and the two content extensions in that order.

Deleting or moving a page anchor does not delete or move its side record or
owned subtree. A missing anchor hides the side item as an orphan; undoing the
anchor deletion makes it visible again. Removing only the association likewise
does not guess whether its root is still shared or needed. Applications that own
an editable item should use the grouped removal shown above when both values are
to be deleted. Undo restores the association and subtree together; independent
block edits use their normal document history entries.

Snapshots produced by the former experimental branch may contain a schema-v9
`additionalBlocks` field. That field is not part of the selected snapshot
contract and must not be passed through as though it were supported: migrate
the old page roots under a new page root and the old additional roots under its
sibling storage root, preserve their block IDs, and persist the page descriptor
before loading or replicating the document. An ordinary schema-v9 snapshot that
never used `additionalBlocks` can be loaded and then passed once through
`prepareSideBlockPage` before replication. Old lightweight side-block records
remain readable, but they do not become editable records unless their
`data.rootBlockId` points to a container under the prepared storage root.
