/** Installs a shared thread renderer with Page actions and optional Edgeless presentation. */
import type { ComponentType } from "react";
import type { EditorSideRegistry, EditorSideRendererProps } from "@chulane/rivto-page";
import type {
  EditorSidesExtensionOptions,
  ReactEditorExtension,
  SlashCommandContext,
} from "@chulane/rivto-react";
import { COMMENT_SIDE_TYPE } from "./model/constants";
import { createCommentThread } from "./model/comment-thread";
import { CommentThread } from "./view/comment-thread-view";
import { createCanvasCommentsBoundary } from "./view/canvas-comments";
import type { CommentAuthor } from "./model/types";
import "./view/comments.css";

/** Options for the comments extension. */
type CommentsOptions = {
  /** Registration capability borrowed from the editor sides displayed by this demo. */
  readonly registry: Pick<EditorSideRegistry, "register">;
  /** Install just the Page context-menu action and renderer on the default journal. */
  readonly menuOnly?: boolean;
  /**
   * Resolves the Page occurrence for prepared documents. Unscoped panels are used by default.
   *
   * @param document - Document shared by the mounted Page occurrences.
   * @returns Hidden Page root ID, or undefined for the ordinary top-level Page.
   */
  readonly getPageRootId?: EditorSidesExtensionOptions["getPageRootId"];
  /** Optional author for messages created by this editor. */
  readonly author?: CommentAuthor;
  /** Optional thread renderer used in page and canvas views; defaults to the built-in thread. */
  readonly component?: ComponentType<EditorSideRendererProps>;
};

/**
 * Creates a comment renderer for the shared editor-side presentation.
 *
 * Thread and message records use separate plugin-data fields. Concurrent edits to
 * distinct messages therefore do not replace the whole thread's message list.
 *
 * @param options - Optional author and replacement thread component.
 * @returns A renderer to register under COMMENT_SIDE_TYPE.
 */
function createCommentRenderer(options: Pick<CommentsOptions, "author" | "component">) {
  if (options.component) {
    return options.component;
  }
  /**
   * Renders a comment thread using this installation's author identity.
   *
   * @param props - Current thread record and its persistence operations.
   * @returns Editable comment thread controls.
   */
  function CommentRenderer(props: EditorSideRendererProps) {
    return <CommentThread {...props} author={options.author} />;
  }
  return CommentRenderer;
}

/**
 * Shares the Page anchor check and creation operation between the slash command and block menu.
 *
 * @param getPageRootId - Host's Page selection for prepared documents, when supplied.
 * @returns Actions that inspect the invoking panel and persist a new thread in its document.
 */
function commentPageAction(getPageRootId: CommentsOptions["getPageRootId"]) {
  /**
   * Limits comment creation to blocks in the Page occurrence displaying editor sides.
   *
   * @param context - Invoking panel and captured document-local anchor.
   * @returns Whether this panel can show a comment on the anchor.
   */
  const isAvailable = ({ reactPanel, blockId }: SlashCommandContext) => {
    const document = reactPanel.editor.getDocument();
    return (
      reactPanel.getSurfaceType() === "block" &&
      !reactPanel.blocks.includeRoot &&
      reactPanel.rootBlockId === getPageRootId?.(document) &&
      document.blocks.hasBlock(blockId)
    );
  };
  /**
   * Creates a right-side comment that reserves space for its thread.
   *
   * @param context - Clicked block and its owning panel.
   * @returns Creates the persisted comment thread.
   * @throws If the anchor or comment data cannot be stored.
   */
  const execute = ({ reactPanel, blockId }: SlashCommandContext) => {
    createCommentThread(reactPanel.editor.getDocument(), blockId, "block");
  };
  return { isAvailable, execute };
}

/**
 * Registers the Page thread renderer and block menu action in the invoking editor.
 *
 * The slash command and canvas sidebar share the same thread storage and renderer.
 * Menu-only installations omit both. Removing this extension releases its commands,
 * surface wrapper and registry entry while preserving document-owned threads.
 *
 * @param options - Shared registry, optional author, renderer and Page scope.
 * @returns The extension that owns the comment presentation and creation actions.
 */
export function commentsExtension(options: CommentsOptions): ReactEditorExtension {
  const CommentComponent = createCommentRenderer(options);
  return {
    id: "comments",
    /**
     * Registers this editor’s thread renderer, menu entry and optional canvas and slash actions.
     *
     * @param editor - Editor whose extension lifecycle owns these registrations.
     * @returns Installs each contribution for this extension’s lifetime.
     */
    setup: (editor) => {
      editor.extensions.registerCleanup(
        options.registry.register({
          type: COMMENT_SIDE_TYPE,
          render: CommentComponent,
          layout: { alignment: "top", layers: ["comments"], offset: 0 },
        }),
      );
      const pageAction = commentPageAction(options.getPageRootId);
      editor.blockContextMenu.register({
        id: "demo.add-comment",
        title: "Add comment",
        order: 18,
        ...pageAction,
      });
      if (options.menuOnly) {
        return;
      }
      editor.surfaces.registerEditorWrapper(
        createCanvasCommentsBoundary(CommentComponent),
        "edgeless",
      );
      editor.slashCommands.register({
        id: "comment.create",
        title: "Comment",
        group: "Actions",
        keywords: ["discussion", "reply"],
        ...pageAction,
      });
    },
  };
}
