/** jsdom in Jest 29 lacks the browser UUID generator used by unnamed columns and side nodes. */
globalThis.crypto.randomUUID ??= require("node:crypto").randomUUID;
