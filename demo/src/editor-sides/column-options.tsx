/** Defines stable renderer identities for the column IDs stored by this demo. */
import { SideColumn, sideColumnStyle } from "@chulane/rivto-page";

/** Shared responsive styles keep discussions inside split panes and narrow journals. */
const discussionClassName = "demo-discussion";

/** Shared discussion renderer and the demo's other named note locations. */
export const demoColumns = {
  /**
   * Places example notes in a flowing column left of the journal.
   *
   * @returns The left discussion column with a preferred width of 220 pixels.
   */
  "left-notes": () => (
    <SideColumn
      className={discussionClassName}
      style={sideColumnStyle("left", 220)}
      spacing="flow"
    />
  ),
  /**
   * Shares the right column between notes and comment threads.
   *
   * @returns The discussion column aligned with the top of its anchor.
   */
  right: () => (
    <SideColumn
      className={discussionClassName}
      style={sideColumnStyle("right", 220)}
      alignment="top"
    />
  ),
  /**
   * Offers an independent left column for custom side nodes.
   *
   * @returns The left column with the standard Page spacing.
   */
  left: () => <SideColumn style={sideColumnStyle("left", 220)} />,
  /**
   * Places a full-width note after the anchor block.
   *
   * @returns A centered column spanning the authored content.
   */
  after: () => <SideColumn style={sideColumnStyle("center", "100%")} alignment="after" />,
  /**
   * Uses flowing spacing for full-width entries after their anchors.
   *
   * @returns The centered column stored under the overlay key.
   */
  overlay: () => (
    <SideColumn style={sideColumnStyle("center", "100%")} alignment="after" spacing="flow" />
  ),
};

/** Stable column keys chosen by the demo when inserting editable notes. */
export type NoteColumnId = keyof typeof demoColumns;
