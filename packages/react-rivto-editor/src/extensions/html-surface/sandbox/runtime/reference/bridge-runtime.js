// Keep this reference in sync with ../bridge-runtime.ts. iframe-runtime.test.ts checks the emitted code.
/* global namespace, token, window, parent, document, ResizeObserver */
/* eslint-disable @stylistic/curly-newline -- Preserve the layout of the emitted script. */

  var connection = new MessageChannel();
  var port = connection.port1;
  /** Latest node snapshot with its context, or null until the editor sends one. */
  var currentNode = null;
  /** Resolvers of rivto.ready() calls made before the first snapshot. */
  var readyWaiters = [];
  /** Callbacks registered with rivto.subscribe(). */
  var nodeListeners = [];
  /** Callbacks registered with rivto.subscribeContext(). */
  var contextListeners = [];

  /**
   * Posts a message to the editor through the private port.
   *
   * @param message - Message body; the namespace and token are added.
   */
  function send(message) {
    port.postMessage(Object.assign({ namespace: namespace, token: token }, message));
  }

  /**
   * Compares the presentation fields a widget can observe.
   *
   * @param a - One context.
   * @param b - Another context.
   * @returns True when mode, selected and preview are all equal.
   */
  function sameContext(a, b) {
    return a.mode === b.mode && a.selected === b.selected && a.preview === b.preview;
  }

  /**
   * Calls every listener in a list with a value.
   *
   * Iterates over a copy, so a listener may unsubscribe itself while being called.
   *
   * @param list - Listeners to call.
   * @param value - Value passed to each listener.
   */
  function notify(list, value) {
    list.slice().forEach(function (listener) { listener(value); });
  }

  /**
   * Adds a listener to a list.
   *
   * @param list - The list to add to.
   * @param listener - The callback.
   * @returns A function that removes the listener again.
   */
  function subscribeTo(list, listener) {
    list.push(listener);
    return function () {
      var index = list.indexOf(listener);
      if (index >= 0) { list.splice(index, 1); }
    };
  }

  /**
   * Stores a new node snapshot from the editor and notifies the widget.
   *
   * Resolves pending rivto.ready() calls and calls node listeners. Context
   * listeners are called only if the presentation also changed.
   *
   * @param next - The new snapshot, including its context.
   */
  function publishNode(next) {
    var previous = currentNode && currentNode.context;
    currentNode = next;
    readyWaiters.splice(0).forEach(function (resolve) { resolve(next); });
    notify(nodeListeners, next);
    if (previous && !sameContext(previous, next.context)) { notify(contextListeners, next.context); }
  }

  /**
   * Stores a presentation-only change and notifies context listeners.
   *
   * Node listeners are deliberately not called, so selecting a block cannot
   * make a widget re-render as if its data had changed.
   *
   * @param context - The new context.
   */
  function publishContext(context) {
    if (!currentNode || sameContext(currentNode.context, context)) { return; }
    currentNode = Object.assign({}, currentNode, { context: context });
    notify(contextListeners, context);
  }

  port.addEventListener("message", function (event) {
    var data = event.data;
    if (!data || data.namespace !== namespace || data.token !== token) { return; }
    if (data.blockStyle) {
      var style = document.documentElement.style;
      style.setProperty("--rivto-block-radius", data.blockStyle.radius);
      style.setProperty("--rivto-block-corner-shape", data.blockStyle.cornerShape);
      style.setProperty("--rivto-block-border-color", data.blockStyle.borderColor);
    }
    if (data.kind === "node") { publishNode(data.node); }
    else if (data.kind === "context") { publishContext(data.context); }
  });

  window.rivto = {
    get node() { return currentNode; },
    get props() { return currentNode ? currentNode.props : null; },
    get context() { return currentNode ? currentNode.context : null; },
    ready: function () {
      if (currentNode) { return Promise.resolve(currentNode); }
      return new Promise(function (resolve) { readyWaiters.push(resolve); });
    },
    subscribe: function (listener) { return subscribeTo(nodeListeners, listener); },
    subscribeContext: function (listener) { return subscribeTo(contextListeners, listener); },
    setProp: function (key, value) { send({ kind: "set-prop", key: key, value: value }); },
    setProps: function (props) { send({ kind: "set-props", props: props }); },
    setListProps: function (listProps) { send({ kind: "set-list-props", listProps: listProps }); },
    setContent: function (content) { send({ kind: "set-content", content: content }); }
  };

  port.start();
  parent.postMessage({ namespace: namespace, token: token, kind: "ready" }, "*", [connection.port2]);


  window.addEventListener("pointerdown", function (event) {
    if (event.isTrusted && event.button === 0) {
      send({
        kind: "pointerdown",
        ctrlKey: event.ctrlKey,
        metaKey: event.metaKey,
        shiftKey: event.shiftKey,
        altKey: event.altKey
      });
    }
  }, true);


  var lastWidth, lastHeight, heightObserver;
  /**
   * Sends the body's full height and the viewport width it was measured at.
   *
   * @returns The height report has been sent if the measurable layout changed.
   */
  function reportHeight() {
    var body = document.body;
    var width = window.innerWidth;
    if (!body || width <= 0) { return; }
    var height = Math.ceil(Math.max(body.scrollHeight, body.getBoundingClientRect().bottom));
    if (width === lastWidth && height === lastHeight) { return; }
    lastWidth = width;
    lastHeight = height;
    send({ kind: "resize", width: width, height: height });
  }
  // Capture parser completion before a widget's document listener can stop propagation.
  window.addEventListener("DOMContentLoaded", function () {
    if (typeof ResizeObserver === "function") {
      heightObserver = new ResizeObserver(reportHeight);
      heightObserver.observe(document.documentElement);
      if (document.body) { heightObserver.observe(document.body); }
    }
    window.setTimeout(reportHeight, 0);
    window.addEventListener("resize", reportHeight);
    window.addEventListener("load", reportHeight);
  }, { capture: true, once: true });
  window.addEventListener("pagehide", function () {
    if (heightObserver) { heightObserver.disconnect(); }
  });


  window.addEventListener("pagehide", function () {
    // IMPORTANT: editor access belongs to this page. Closing the port when the
    // page unloads ensures the next page loaded in this iframe cannot use it.
    port.close();
  });
