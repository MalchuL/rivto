/** Owns the connector setting shared by the demo toolbar and Page occurrences. */
import { EditorSideConnectorModeContext, type EditorSideConnectorMode } from "@chulane/rivto-page";
import { createContext, useContext, useState, type ReactNode } from "react";
import { z } from "zod";

const sideBlockConnectorModeSchema = z.enum(["all", "none", "first", "center"]);
/** Initial wire placement shared by the toolbar and each mounted Page. */
export const DEFAULT_DEMO_SIDE_BLOCK_CONNECTOR_MODE: EditorSideConnectorMode = "first";

/** Shares the host setter with the demo's toolbar occurrences. */
const DemoEditorSideConnectorModeSetterContext = createContext<
  ((mode: EditorSideConnectorMode) => void) | null
>(null);

/** The host subtree that shares one session-only connector setting. */
type DemoEditorSideConnectorModeProviderProps = { readonly children: ReactNode };

/**
 * Owns the demo's session-only side-block connector override.
 *
 * The extension configuration remains effective until the user selects a mode.
 * Updates flow through the public presentation provider without replacing editors.
 *
 * @param props - Existing demo application content.
 * @param props.children - Demo routes and editor panels rendered unchanged.
 * @returns The demo subtree with host state available to controls and side layouts.
 */
export function DemoEditorSideConnectorModeProvider({
  children,
}: DemoEditorSideConnectorModeProviderProps) {
  const [override, setOverride] = useState<EditorSideConnectorMode>();
  return (
    <DemoEditorSideConnectorModeSetterContext.Provider value={setOverride}>
      <EditorSideConnectorModeContext.Provider value={override}>
        {children}
      </EditorSideConnectorModeContext.Provider>
    </DemoEditorSideConnectorModeSetterContext.Provider>
  );
}

/**
 * Displays the demo's compact native connector-mode setting.
 *
 * @returns A labeled select bound to the host override, or null outside its provider.
 * @throws On change if the selected value is outside the supported connector modes.
 */
export function DemoEditorSideConnectorModeControl() {
  const mode = useContext(EditorSideConnectorModeContext);
  const setMode = useContext(DemoEditorSideConnectorModeSetterContext);
  if (!setMode) {
    return null;
  }
  return (
    <label className="demo-block-id-toggle">
      Side block wires
      <select
        value={mode ?? DEFAULT_DEMO_SIDE_BLOCK_CONNECTOR_MODE}
        onChange={(event) => setMode(sideBlockConnectorModeSchema.parse(event.target.value))}
      >
        <option value="first">First block</option>
        <option value="all">All blocks</option>
        <option value="center">Center of blocks</option>
        <option value="none">None</option>
      </select>
    </label>
  );
}
