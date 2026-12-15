/** Reads optional column metadata independently of the mounted Page layout. */
import { isPortableRecord } from "@chulane/rivto-utils";
import { usePluginData } from "../../../hooks/document/use-plugin-data";
import { SIDE_LAYOUT_PLUGIN_ID } from "../document/constants";

/** All unconfigured columns share this immutable fallback without writing to the document. */
const EMPTY_COLUMN_PROPS = Object.freeze({});

/**
 * Reads extension-owned properties for a named document column.
 *
 * The library declares no application-specific stored properties. Placement and dimensions
 * stay in the host's layout options. Opening a Page never creates a props record.
 *
 * @param id - Stable column ID chosen by the host.
 * @returns The stored property map or an empty object for an absent or malformed record.
 * @throws Outside an editor panel or for an invalid column key.
 */
export function useSideColumnProps(id: string): Readonly<Record<string, unknown>> {
  const { data } = usePluginData(SIDE_LAYOUT_PLUGIN_ID, ["columns", id, "props"]);
  return isPortableRecord(data) ? data : EMPTY_COLUMN_PROPS;
}
