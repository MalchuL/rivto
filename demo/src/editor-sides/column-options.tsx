import { SideColumn, sideColumnStyle } from "@chulane/rivto-page";

/** Shared discussion renderer and the demo's other named note locations. */
export const demoColumns = {
  "left-notes": () => (
    <SideColumn className="demo-discussion" style={sideColumnStyle("left", 220)} spacing="flow" />
  ),
  right: () => (
    <SideColumn className="demo-discussion" style={sideColumnStyle("right", 220)} alignment="top" />
  ),
  left: () => <SideColumn style={sideColumnStyle("left", 220)} />,
  after: () => <SideColumn style={sideColumnStyle("center", "100%")} alignment="after" />,
  overlay: () => (
    <SideColumn style={sideColumnStyle("center", "100%")} alignment="after" spacing="flow" />
  ),
};

/** Stable column keys chosen by the demo when inserting editable notes. */
export type NoteColumnId = keyof typeof demoColumns;
