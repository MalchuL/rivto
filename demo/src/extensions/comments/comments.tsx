/** Installs the thread renderer and comment actions for Page. */
import { useLayoutEffect } from "react";
import type { SideNodeRegistration } from "@chulane/rivto-page";
import {
  useReactPanel,
  type ReactEditorExtension,
  type SlashCommandContext,
} from "@chulane/rivto-react";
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
  readonly component?: SideNodeRegistration["render"];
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
 * Registers the thread renderer for this Page, including standalone comments.
 *
 * @param props - Content options for this extension.
 * @param props.component - Current host's comment editor or replacement renderer.
 * @returns No direct markup. The column mounts matching nodes until the effect releases the registration.
 * @throws Outside a panel or if the layout rejects the thread renderer.
 */
function ThreadRenderer({ component }: { readonly component: SideNodeRegistration["render"] }) {
  const panel = useReactPanel();
  useLayoutEffect(() => {
    const { sideLayout } = panel;
    if (sideLayout) {
      return sideLayout.register({
        type: COMMENT_SIDE_TYPE,
        render: component,
      });
    }
  }, [panel, component]);
  return null;
}

/**
 * Limits comment creation to blocks in the Page occurrence displaying editor sides.
 *
 * @param context - Invoking panel and captured document-local anchor.
 * @returns Whether this panel can show a comment on the anchor.
 */
function canAnchorComment({ reactPanel, blockId }: SlashCommandContext): boolean {
  const model = reactPanel.editor.getDocument();
  return (
    reactPanel.getSurfaceType() === "block" &&
    !!reactPanel.sideLayout &&
    model.blocks.hasBlock(blockId)
  );
}

/**
 * Creates a right-side comment that reserves space for its thread.
 *
 * The slash command and block menu share this operation. Recheck the invoking
 * panel and anchor because the Page may have been detached since the menu opened.
 *
 * @param context - Clicked block and its owning panel.
 * @returns Creates the persisted comment thread if the Page still displays the anchor.
 * @throws If the anchor or comment data cannot be stored.
 */
function addComment(context: SlashCommandContext): void {
  const layout = context.reactPanel.sideLayout;
  if (layout && canAnchorComment(context)) {
    createCommentThread(layout, context.blockId);
  }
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
     * @throws If mounting the renderer or registering an action fails.
     */
    setup: (editor) => {
      editor.extensions.mount(
        () => <ThreadRenderer component={CommentComponent} />,
        "afterSurface",
      );
      const pageAction = { isAvailable: canAnchorComment, execute: addComment };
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
