import { usePluginData } from "@chulane/rivto-react";
import { isPortableRecord } from "@chulane/rivto-utils";

/** All unconfigured columns share this immutable fallback without writing to the document. */
const emptyProps = Object.freeze({});

/**
 * Reads extension-owned properties for a named demo column.
 *
 * The current columns declare no stored properties. Placement and dimensions
 * stay in the host's layout options. Opening a Page never creates a props record.
 *
 * @param id - Stable column ID chosen by the demo.
 * @returns The stored property map or an empty object for an absent or malformed record.
 * @throws Outside an editor panel or for an invalid column key.
 */
export function useSideColumnProps(id: string): Readonly<Record<string, unknown>> {
  const { data } = usePluginData("editor_sides", ["columns", id, "props"]);
  return isPortableRecord(data) ? data : emptyProps;
}
