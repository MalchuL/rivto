# Rivto demo

This is the Vite/React development host for the Rivto workspace.

## Run locally

From the repository root:

```sh
pnpm install
pnpm demo
```

Open <http://localhost:5173>.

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

## Block screenshots

Right-click a block handle and choose **Save block screenshot…**. To capture
several blocks, select them first and open the menu on a selected block. The
browser's save picker lets you choose the folder and filename where supported.
Other browsers use their normal PNG download behavior. Both block and element
capture clear the current selection before rendering the PNG. Cancelling the
save picker leaves the selection in place.

Both extensions add 8 px of editor-background padding on every edge by
default. Set it when installing the extension, for example
`blockScreenshotExtension({ padding: 16 })` or
`elementScreenshotExtension({ padding: 16 })`. Set `padding: 0` for a tight
crop. The command and the save action use the padding from that installation.

Run the same capture from demo code with the editor's command registry. In the
main journal demo you can also run this from the browser console:

```js
const { editor } = window.__rivtoDemo;
const png = await editor.commands.execute("demo.blocks.screenshot", ["block-id"]);
// png is an image/png Blob. For a byte-oriented consumer, use await png.arrayBuffer().
```

Pass several IDs to stack their rendered subtrees in the supplied order, or
omit the array to capture the panel's current selection. The stack uses the
resolved CSS row gap of the first target's block list (`--rivto-block-gap`,
4 px by default). The command uses the active panel, falling back to the
default panel before any activation. It requires mounted targets in Page or
Edgeless and captures visible descendants
once, at their unzoomed layout size. Unmounted blocks, including collapsed or
virtualized targets, produce an error. The PNG is built from the rendered DOM,
so externally hosted assets need to be readable by the browser for export.

## Edgeless element screenshots

Select one or more elements on the canvas, then click **Save element
screenshot…** above the canvas. The browser uses the same picker and download
flow as for blocks.

```js
const { editor } = window.__rivtoDemo;
const png = await editor.commands.execute("demo.elements.screenshot", ["element-id"]);
```

The command returns an `image/png` Blob. Omit the optional ID array to capture
the active Edgeless selection. Element IDs can identify mounted visuals, cards,
or groups with mounted members. The PNG crops to the selected frames and
preserves their placement, rotation, and stacking order at canvas scale.
Only requested elements and group members appear in the image.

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
