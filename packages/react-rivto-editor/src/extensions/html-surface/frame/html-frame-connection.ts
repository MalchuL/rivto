/**
 * The editor's end of the private message channel to one widget page.
 *
 * @module
 */
import {
  parseFrameMessage,
  postHostMessage,
  type HtmlFrameMessage,
  type HtmlHostMessage,
} from "../sandbox/frame-messages";

/** The token and limits baked into one composed widget page. */
export interface HtmlFrameDocument {
  /** Secret the page must include in every message, and that the editor includes in its replies. */
  readonly token: string;
  /** Editor-pointer-region limit the page's script was built with; the parser enforces the same limit. */
  readonly maxEditorPointerRegions: number;
}

/** Validated widget messages carried by the connected port after the handshake. */
export type HtmlFramePortMessage = Exclude<HtmlFrameMessage, { kind: "ready" }>;

/** Callbacks through which the connection reports to its owner. */
export interface HtmlFrameConnectionHandlers {
  /**
   * Runs each time a page connects: on first load, and again if the iframe reloads it.
   *
   * @returns Nothing. The owner has posted the current node to the page.
   */
  readonly onConnect: () => void;
  /**
   * Receives every validated message from the connected page, except `ready`.
   *
   * @param message - The parsed message.
   * @returns Nothing. The owner has handled the message.
   */
  readonly onMessage: (message: HtmlFramePortMessage) => void;
}

/**
 * Connects to one widget page and carries messages to and from it until disposed.
 *
 * How the connection is set up: when the page's bridge script starts, it
 * creates a `MessageChannel`, keeps one port, and sends the other to the
 * editor in a `ready` message. From then on every message in both directions
 * goes through that private port.
 *
 * IMPORTANT: this is a security boundary. An iframe keeps the same
 * `contentWindow` when a link or form inside it loads a different page. If the
 * editor replied through `contentWindow`, the next page would receive the
 * widget's data and, for Unsafe HTML, its editor access. So:
 * - `ready` is accepted only from this iframe's window *and* with this page's token;
 * - all replies go through the transferred port, which belongs to the page
 *   that sent `ready` and is closed when that page unloads.
 *
 * Each page load is a separate JavaScript environment (a "realm"). Reloading
 * the same `srcdoc` creates a new realm with a new port; the connection
 * switches to it and closes the old one.
 */
export class HtmlFrameConnection {
  /** Port of the currently connected page, or null before `ready` and after dispose. */
  private port: MessagePort | null = null;

  /**
   * Starts listening for the page's `ready` message.
   *
   * @param iframe - The iframe whose window may send `ready`.
   * @param frameDocument - Token and limits of the composed page.
   * @param handlers - Callbacks to the owner.
   */
  constructor(
    private readonly iframe: HTMLIFrameElement,
    private readonly frameDocument: HtmlFrameDocument,
    private readonly handlers: HtmlFrameConnectionHandlers,
  ) {
    window.addEventListener("message", this.onWindowMessage);
  }

  /**
   * Sends a message to the connected page.
   *
   * @param message - Message body; the namespace and token are added.
   * @returns Nothing. The message is queued on the port, or dropped if no page is connected yet.
   */
  post(message: HtmlHostMessage): void {
    if (this.port) {
      postHostMessage(this.port, this.frameDocument.token, message);
    }
  }

  /**
   * Removes the window message listener and closes the connected page's port.
   *
   * @returns Nothing. The connection can no longer send or receive.
   */
  dispose(): void {
    window.removeEventListener("message", this.onWindowMessage);
    this.disconnect();
  }

  /**
   * Connects to the page that sent a valid `ready` message.
   *
   * @param event - Any message delivered to the editor window; others are ignored.
   * @returns Nothing. The page is connected if the message was a valid `ready`.
   */
  private readonly onWindowMessage = (event: MessageEvent): void => {
    const port = event.ports[0];
    if (!port || !this.isReadyFromThisPage(event)) {
      return;
    }
    this.disconnect();
    this.port = port;
    port.onmessage = this.createPortListener(port);
    this.handlers.onConnect();
  };

  /**
   * Checks that a window message is this page's `ready` handshake.
   *
   * @param event - A message delivered to the editor window.
   * @returns True when it comes from this iframe's window and carries this page's token.
   */
  private isReadyFromThisPage(event: MessageEvent): boolean {
    const { token, maxEditorPointerRegions } = this.frameDocument;
    return (
      event.source === this.iframe.contentWindow &&
      parseFrameMessage(event.data, token, maxEditorPointerRegions)?.kind === "ready"
    );
  }

  /**
   * Builds the port listener for one connected page.
   *
   * Checks the current port, then validates the page token and message payload.
   * Only messages from the active connection are passed to the owner. A `ready`
   * message on the port cannot reconnect the page.
   *
   * @param port - The page's port.
   * @returns A listener that ignores messages once this page is no longer the connected one.
   */
  private createPortListener(port: MessagePort) {
    const { token, maxEditorPointerRegions } = this.frameDocument;
    return ({ data }: MessageEvent) => {
      if (this.port !== port) {
        return;
      }
      const message = parseFrameMessage(data, token, maxEditorPointerRegions);
      if (message && message.kind !== "ready") {
        this.handlers.onMessage(message);
      }
    };
  }

  /**
   * Closes the connected page's port and clears its identity for pending messages.
   *
   * @returns Nothing. No page is connected.
   */
  private disconnect(): void {
    this.port?.close();
    this.port = null;
  }
}
