/** Installs the thread renderer and comment actions for Page. */
import { useLayoutEffect, type ComponentType } from "react";
import {
  useReactPanel,
  type ReactEditorExtension,
  type SlashCommandContext,
} from "@chulane/rivto-react";
import { getDemoColumn } from "../../editor-sides/column-options";
import { COMMENT_SIDE_TYPE } from "./model/constants";
import { createCommentThread } from "./model/comment-thread";
import { CommentThread } from "./view/comment-thread-view";
import type { CommentAuthor } from "./model/types";
import "./view/comments.css";

/** Options for the comments extension. */
type CommentsOptions = {
  /** Install the Page context-menu action and renderer without the slash command. */
  readonly menuOnly?: boolean;
  /** Optional author for messages created by this editor. */
  readonly author?: CommentAuthor;
  /** Optional Page thread renderer; defaults to the built-in editable thread. */
  readonly component?: ComponentType<{ readonly id: string }>;
};

/**
 * Creates a comment renderer for the shared editor-side presentation.
 *
 * Each message is a separate field in the node's shared message map. Concurrent edits to
 * distinct messages therefore do not replace the whole thread's message list.
 *
 * @param options - Optional author and replacement thread component.
 * @returns The component the extension inserts in its Page discussion column.
 */
function createCommentRenderer(options: Pick<CommentsOptions, "author" | "component">) {
  if (options.component) {
    return options.component;
  }
  /**
   * Renders a comment thread using this installation's author identity.
   *
   * @param props - Current thread identity.
   * @param props.id - Stored node ID used to read its data and persist edits.
   * @returns Editable comment thread controls.
   */
  function CommentRenderer(props: { readonly id: string }) {
    return <CommentThread {...props} author={options.author} />;
  }
  return CommentRenderer;
}

/**
 * Places threads in a host discussion column or creates one for standalone comments.
 *
 * @param props - Content options for this extension.
 * @param props.component - Current host's comment editor or replacement renderer.
 * @returns No direct markup. The column mounts matching nodes for this registration.
 */
function ThreadColumn({
  component,
}: {
  readonly component: ComponentType<{ readonly id: string }>;
}) {
  const panel = useReactPanel();
  useLayoutEffect(() => {
    const { sideLayout } = panel;
    if (sideLayout) {
      return getDemoColumn(sideLayout, "discussion").register({
        type: COMMENT_SIDE_TYPE,
        render: component,
        resizable: true,
      });
    }
  }, [panel, component]);
  return null;
}

/**
 * Shares the Page anchor check and creation operation between the slash command and block menu.
 *
 * @returns Actions that inspect the invoking panel and persist a new thread in its document.
 */
function commentPageAction() {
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
      !!reactPanel.sideLayout &&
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
  const execute = (context: SlashCommandContext) => {
    const { reactPanel, blockId } = context;
    const column = reactPanel.sideLayout?.getColumn("discussion");
    if (column && isAvailable(context)) {
      createCommentThread(column, blockId);
    }
  };
  return { isAvailable, execute };
}

/**
 * Registers the Page thread renderer and block menu action in the invoking editor.
 *
 * The menu action and optional slash command share the same Page anchor check
 * and thread creation operation. Removing this extension releases the actions
 * and its mounted column entries while preserving document-owned threads.
 *
 * @param options - Optional author, replacement thread renderer, and menu controls.
 * @returns The extension that owns the comment presentation and creation actions.
 */
export function commentsExtension(options: CommentsOptions): ReactEditorExtension {
  const CommentComponent = createCommentRenderer(options);
  return {
    id: "comments",
    /**
     * Registers this editor’s Page thread renderer, menu entry and optional slash action.
     *
     * @param editor - Editor whose extension lifecycle owns these registrations.
     * @returns Installs each contribution for this extension’s lifetime.
     */
    setup: (editor) => {
      editor.extensions.mount(() => <ThreadColumn component={CommentComponent} />, "afterSurface");
      const pageAction = commentPageAction();
      editor.blockContextMenu.register({
        id: "demo.add-comment",
        title: "Add comment",
        order: 18,
        ...pageAction,
      });
      if (options.menuOnly) {
        return;
      }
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
