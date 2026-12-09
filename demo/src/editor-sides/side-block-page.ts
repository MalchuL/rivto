/** Shares the prepared Page root and waits for its arrival in synchronized demo views. */
import type { DocumentModel } from "@chulane/document-model";
import { getSideBlockPage, type SideBlockPage } from "@chulane/rivto-react";

/**
 * Finds the Page root displayed by the editable side-block demo.
 *
 * @param document - Document whose editable note topology is inspected.
 * @returns The prepared Page root ID, or undefined for an ordinary Page.
 */
export function getDemoPageRootId(
  document: Parameters<typeof getSideBlockPage>[0],
): string | undefined {
  return getSideBlockPage(document)?.pageRootId;
}

/**
 * Waits for the synchronized initializer to publish a valid side-block page.
 *
 * The follower never creates competing roots and removes both listeners when
 * the topology arrives or the owning sync demo is cancelled.
 *
 * @param document - Follower model receiving updates from the synchronized initializer.
 * @param signal - Host lifetime that cancels an incomplete synchronization.
 * @returns A promise resolving to the validated topology published by the initializer.
 * @throws If the host aborts before a valid topology arrives.
 */
export function waitForSideBlockPage(
  document: Parameters<typeof getSideBlockPage>[0] & Pick<DocumentModel, "subscribe">,
  signal: AbortSignal,
): Promise<SideBlockPage> {
  const existing = getSideBlockPage(document);
  if (existing) {
    return Promise.resolve(existing);
  }
  return new Promise((resolve, reject) => {
    let unsubscribe: () => void = () => undefined;
    const finish = () => {
      unsubscribe();
      signal.removeEventListener("abort", abort);
    };
    const refresh = () => {
      const page = getSideBlockPage(document);
      if (page) {
        finish();
        resolve(page);
      }
    };
    const abort = () => {
      finish();
      reject(signal.reason);
    };
    unsubscribe = document.subscribe(refresh);
    signal.addEventListener("abort", abort, { once: true });
    if (signal.aborted) {
      abort();
    } else {
      refresh();
    }
  });
}
