# Editor side blocks

## Goal

Add a generic editor feature for content displayed beside document blocks.
Comments are the first intended use and appear on the right. The layout belongs
to the editor view and must not change embedded views. Use the experience at
https://www.riddled.ai/ as a visual reference. Its public landing page shows
responses beside writing and drawings beneath it; the actual writing view
redirects to sign-in, so its detailed interaction has not been verified.

Side blocks may be lightweight components or ordinary document-owned block
subtrees. Editable side content uses the normal block editor and public React
extension helpers; the feature remains generic rather than tied to comments or
to an AI-specific editing API.

## Persistence and layout

- Persist each flat side-block association in document plugin data. Lightweight
  records may keep portable content there. Editable records store
  `data.rootBlockId` and keep their content in ordinary document blocks.
- Allow placement parameters to select either behavior: reserve vertical space
  and push following document blocks down, or extend beside subsequent blocks
  without changing their positions. Support content occupying a whole line when
  configured, even if that interrupts the editor's normal flow.
- Provide a way for extensions to render their own side-block components. The
  comments experience is one consumer, not the owner of the layout mechanism.
- Preserve persisted changes through document snapshots, collaboration, and undo.
  Check the concurrency characteristics of the chosen plugin-data record shape.
- Define anchor deletion, movement, copying, and multiple side blocks explicitly
  during implementation. Avoid silently losing persisted side content.

## Existing code and reference

- `origin/vs/comments` contains an initial comments implementation and is a
  reference for the intended experience and existing comment operations. Do not
  copy it as the implementation of this feature.
- That branch stores threads in document plugin data and renders a sibling
  sidebar. Its positioning and row-spacing code is specific to comments and
  targets an older Page layout.
- Embeddings do not use this plugin data. Read and render it as part of the
  editor view; embeddings do not need side-block support.
- Page supports nested blocks and optional root virtualization. Alignment and
  interaction need to account for mounted occurrences and their lifecycle.
- Plugin-data reads return detached portable values, and its field operations
  provide independently collaborative sibling records. Lightweight components
  can update their own data through the document API; editable components use
  ordinary `editor.blocks` operations against their persisted container.

## Implementation and verification

### Same-document scoped page

The selected design uses one ordinary block tree rather than a second root-list
contract. `prepareSideBlockPage(editor)` creates and persists
`{ pageRootId, storageRootId }` as two reserved document roots. The page root
owns authored page blocks; its sibling storage root owns editable side roots.
The host performs this setup for a new document before replication; replicas
call `getSideBlockPage(document)` and must not create competing roots.

The full-document manager sees both reserved roots and all descendants. The
normal Page panel uses `pageRootId`, so its root IDs contain only visible page blocks.
Each editable side record stores its container as `data.rootBlockId`; that
container is a sibling outside the page panel and is displayed through its own
scoped panel. IDs remain unique across the full document.

`createEditableSideBlock(editor, { anchorId, type, placement, spacing,
container })` accepts an ordinary `BlockInput`, creates the container and
association in one history batch, and returns the record. Editing agents use the
public React helpers only for page preparation, discovery, and paired creation.
They append, update, list, and remove content through ordinary `editor.blocks`
methods and group association-plus-subtree removal with
`editor.history.batchUpdates`; there are no AI-specific block methods.

Snapshots persist both complete root trees in schema-v9 `blocks` and the page
descriptor and side associations in `pluginData`. Deleting an anchor leaves the
association and side subtree as a hidden orphan so undo can restore visibility.
Removing an association alone does not delete its subtree; an owning
application deletes both in one history batch when that is intended.

The former experimental branch's schema-v9 `additionalBlocks` field is not part
of this contract. Such branch snapshots require an explicit migration that
preserves block IDs and persists the page descriptor before load or
replication: old page roots become children of the new page root, and old
additional roots become children of its sibling storage root. Ordinary
schema-v9 snapshots that never used that field can be loaded and prepared once
before replication.

1. Keep the persisted record and extension registration contract small: flat
   side content, anchors, rendering, and spacing, with narrow lifecycle and
   consumer interfaces.
2. Implement the editor-owned layout for both spacing modes, including resizing,
   scrolling, multiple side items, nested anchors, and virtualized rows. Keep
   side controls independent of the document surface's selection behavior.
3. Use `createEditableSideBlock` for the editable example and the shared
   mechanism for comments on the right. Preserve the intended comment
   operations and handle canvas comments separately where Page geometry does
   not apply.
4. Test persistence, collaboration, undo and anchor lifecycle at the appropriate
   layer. Use browser tests for actual editing, layout, selection, both spacing
   modes, and the absence of side content in embeddings. Cover Chromium and
   Firefox and follow the repository's Playwright worker and retry rules.
5. Follow the mandatory Rivto performance-testing workflow: capture an
   appropriate baseline, exercise the real demo at normal size and `?repeat=200`,
   and report timings and any remaining limitations. Review API ownership and
   cleanup separately from behavioral tests.

## Implementation

The standalone `EditorSides` component in `rivto-page` places registered
components at Page rows. In `rivto-react`, `editorSidesExtension` installs
the Page wrapper and supplies document records. The separate
`sideBlocksExtension` registers the root types needed by editable side notes.
Records use independent document plugin namespaces, so concurrently
created records merge even when no prior side data exists. A record names a
block or element anchor, a renderer type, its portable data, spacing policy, and
placement. Editable records point to ordinary same-document containers. The page
layout supports left, right and full-width content, reserved space and flow, and
mounted virtualized anchors.
The host-owned extension under `demo/src/extensions/comments/` renders
discussions through the shared Page layout and in a canvas sidebar. It can be
installed on an ordinary document. Messages use independently collaborative
fields within a thread map.

Moving an anchor preserves its association. Copying a normal block does not copy
its side records. Deleting an anchor retains the records so an undo can restore
the association; callers can explicitly remove unwanted orphan records. The
`EditorEmbed` occurrence neither displays the layout nor offers its slash
commands. The [integration guide](../packages/react-rivto-editor/docs/side-blocks.md)
covers registration, persistence and the demo URL. The
[review guide](sidebars-review-guide.md) follows each operation to its current owner.
