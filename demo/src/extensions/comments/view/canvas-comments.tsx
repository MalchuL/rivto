/** Adds the comments sidebar to the top-level Edgeless surface. */
import type { ComponentType, PropsWithChildren, ReactNode } from "react";
import type { EditorSideRendererProps } from "@chulane/rivto-page";
import {
  deleteEditorSide,
  updateEditorSideData,
  useEdgelessSelection,
  useEditorSides,
  useReactPanel,
} from "@chulane/rivto-react";
import { COMMENT_SIDE_TYPE } from "../model/constants";
import { createCommentThread } from "../model/comment-thread";

/**
 * Keeps canvas comments outside the transformed canvas and its selection root.
 *
 * @param component - Shared renderer chosen by this installation for Page and canvas threads.
 * @returns A canvas wrapper that preserves the original surface in embedded views.
 */
export function createCanvasCommentsBoundary(component: ComponentType<EditorSideRendererProps>) {
  /**
   * Displays the selected renderer in the current top-level canvas occurrence.
   *
   * @param props - The existing canvas subtree.
   * @param props.children - Existing canvas and extensions.
   * @returns Canvas with a comment sidebar, or its unchanged embedded view.
   */
  return function CanvasCommentsBoundary({ children }: PropsWithChildren) {
    const panel = useReactPanel();
    if (panel.blocks.includeRoot) {
      return children;
    }
    return <CanvasComments component={component}>{children}</CanvasComments>;
  };
}

/** Props for the independent canvas comments sidebar. */
type CanvasCommentsProps = {
  /** Existing canvas subtree. */
  readonly children?: ReactNode;
  /** Thread renderer selected when the extension was created. */
  readonly component: ComponentType<EditorSideRendererProps>;
};

/**
 * Renders comment threads alongside the canvas and can anchor one to its selection.
 *
 * @param props - Canvas content and selected thread renderer.
 * @param props.children - Existing canvas subtree.
 * @param props.component - Component rendering each persisted thread.
 * @returns Canvas and independently interactive comments sidebar.
 */
function CanvasComments({ children, component: CommentComponent }: CanvasCommentsProps) {
  const { editor } = useReactPanel();
  const document = editor.getDocument();
  const selection = useEdgelessSelection();
  const sides = useEditorSides(document);
  const threads = sides.filter((side) => side.type === COMMENT_SIDE_TYPE);
  const selected = selection.active
    ? selection.items.find((id) => document.elements.hasElement(id))
    : undefined;
  return (
    <div className="rivto-canvas-comments">
      <div className="rivto-canvas-comments-content">{children}</div>
      <aside
        className="rivto-canvas-comments-sidebar"
        data-comment-sidebar
        data-edgeless-ui
        aria-label="Comments"
      >
        <div className="rivto-comment-actions">
          <strong>Comments</strong>
          <button
            type="button"
            disabled={!selected}
            onClick={() => {
              if (selected) {
                createCommentThread(document, selected, "element");
              }
            }}
          >
            Comment on selection
          </button>
        </div>
        {threads.map((side) => (
          <CommentComponent
            key={side.id}
            side={side}
            update={(data) => updateEditorSideData(document, side.id, data)}
            remove={() => deleteEditorSide(document, side.id)}
          />
        ))}
      </aside>
    </div>
  );
}
