/**
 * Complete public extension catalog for `@chulane/rivto-react/extensions`.
 *
 * This secondary package entry point exposes standard built-ins plus optional
 * block-drag, edgeless, and container factories so applications can assemble
 * custom presets. The primary package entry keeps a smaller curated surface;
 * both entry points preserve the same underlying extension identities.
 *
 * @module
 */
export * from "./extensions/block-drag";
export * from "./extensions/built-ins/built-ins";
export { DEFAULT_WRITING_BLOCK_TYPE } from "./extensions/built-ins/page/default-writing-block";
export type { DefaultWritingBlockOptions } from "./extensions/built-ins/page/default-writing-block";
export * from "./extensions/built-ins/separator/separator-block";
export * from "./extensions/bullet-threading/bullet-threading";
export * from "./extensions/nesting-lines/nesting-lines";
export { editorSidesExtension } from "./extensions/editor-sides/editor-sides-extension";
export type { EditorSidesExtensionOptions } from "./extensions/editor-sides/editor-sides-extension";
export {
  createEditorSide,
  deleteEditorSide,
  getEditorSide,
  getEditorSides,
  updateEditorSideData,
  updateEditorSideWidth,
} from "./extensions/editor-sides/editor-sides-store";
export type { CreateEditorSideInput } from "./extensions/editor-sides/editor-sides-store";
export { useEditorSides } from "./extensions/editor-sides/view/use-editor-sides";
export { createEditableSideBlock } from "./extensions/side-blocks/create-editable-side-block";
export type {
  CreateEditableSideBlockInput,
  EditableSideBlock,
} from "./extensions/side-blocks/create-editable-side-block";
export { sideBlocksExtension } from "./extensions/side-blocks/side-blocks-extension";
export { getSideBlockPage, prepareSideBlockPage } from "./extensions/side-blocks/side-block-page";
export { SIDE_BLOCK_PAGE_TYPE, SIDE_BLOCK_STORAGE_TYPE } from "./extensions/side-blocks/constants";
export type { SideBlockPage } from "./extensions/side-blocks/side-block-page";
export * from "./extensions/edgeless";
export * from "./extensions/todo-item/todo-item";
export type {
  ReactBlockRegistration,
  ReactBlockSlashCommand,
  ReactEditorExtension,
  SlashCommand,
  SlashCommandContext,
} from "./managers";

export {
  KANBAN_BLOCK_TYPE,
  KANBAN_COLUMN_BLOCK_TYPE,
  Kanban,
  createKanbanBlockInput,
  kanbanExtension,
} from "./extensions/containers/kanban/kanban";

export { ContainerBlockBehavior, DefaultBlockBehavior } from "./block-behaviors";
export type { BlockBehavior, BlockBehaviorContext, BlockBehaviorOutcome } from "./block-behaviors";
export { BlockModal, BlockModalButton } from "./blocks/block-modal/block-modal";
export {
  BENTO_BLOCK_TYPE,
  Bento,
  bentoExtension,
  createBentoBlockInput,
} from "./extensions/containers/bento/bento";
export {
  COLUMNS_BLOCK_TYPE,
  COLUMNS_COLUMN_BLOCK_TYPE,
  COLUMNS_DEFAULT_COUNT,
  COLUMNS_MAX_COUNT,
  COLUMNS_MIN_COUNT,
  Columns,
  columnsExtension,
  createColumnsBlockInput,
  relocateColumnContents,
  setColumnsCount,
} from "./extensions/containers/columns/columns";
export {
  TABLE_BLOCK_TYPE,
  TABLE_CELL_BLOCK_TYPE,
  TABLE_DEFAULT_COLUMN_WIDTH,
  TABLE_ROW_BLOCK_TYPE,
  Table,
  createTableBlockInput,
  setTableColumnWidth,
  tableExtension,
  type TableCellProps,
} from "./extensions/containers/table/table";

export {
  EMBEDDING_BLOCK_TYPE,
  embeddingExtension,
  type EmbeddingProps,
} from "./extensions/embedding/embedding";

export { blockHandleExtension } from "./extensions/built-ins/block-handle/extension";
export {
  createBlockFactory,
  paragraphBlockFactory,
  separatorBlockFactory,
} from "./block-factories";
export type { BlockFactory } from "./block-factories";

export * from "./extensions/file";
export * from "./extensions/image";

export type { BinaryProvider, BinaryReadContext, BinaryWriteContext } from "./attachments";

export * from "./extensions/html-surface";
