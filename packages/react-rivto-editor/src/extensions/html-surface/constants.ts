/** Persisted type of HTML widget blocks. The widget's HTML, CSS and JavaScript live in `content`. */
export const HTML_BLOCK_TYPE = "html";

/** Persisted block type for HTML that the user may grant editor access. */
export const UNSAFE_HTML_BLOCK_TYPE = "unsafe-html";

/** Persisted type of HTML widget canvas elements. The widget's HTML lives in `props.html`. */
export const HTML_ELEMENT_TYPE = "html";

/** Widget markup attribute for an explicit editor pointer region. */
export const HTML_DRAG_HANDLE_ATTRIBUTE = "data-rivto-drag-handle";

/** Widget markup attribute that keeps automatic pointer targets off an interactive element. */
export const HTML_INTERACTIVE_ATTRIBUTE = "data-rivto-interactive";

/** Attribute on the widget's root HTML element that disables automatic background regions. */
export const HTML_DISABLE_AUTOMATIC_REGIONS_ATTRIBUTE = "data-rivto-disable-automatic-regions";

/** Attribute on the widget's root HTML element that disables editor edge regions. */
export const HTML_DISABLE_EDGE_REGIONS_ATTRIBUTE = "data-rivto-disable-edge-regions";

/**
 * Namespace tag of every message between the editor and a widget iframe.
 *
 * The iframe's first message (`ready`) travels over the shared `window`
 * `postMessage` bus, which browser extensions, devtools and other iframes also
 * use; the tag lets both sides skip their messages. It is not a secret: the
 * per-page token is what proves who sent a message.
 */
export const HTML_IFRAME_MESSAGE_NAMESPACE = "rivto-html";
