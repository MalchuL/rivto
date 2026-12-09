/** Edits the appearance of the document-owned note container from its scoped panel. */
import { Settings2 } from "lucide-react";
import {
  Popover,
  PopoverTrigger,
  PopoverContent,
} from "../../../../../packages/react-rivto-editor/src/components/ui/popover";
import { Button } from "../../../../../packages/react-rivto-editor/src/components/ui/button";
import { editorControlProps, useReactPanel } from "@chulane/rivto-react";
import { BlockColorPalette } from "./block-color-palette";
import { appearanceSchema, getStoredSideNoteContainer } from "../side-note-model";
import type { SideNoteAppearance } from "../types";

/** Props for settings bound to the document-owned container. */
type SideNoteSettingsProps = {
  /** Stable container identity. */
  readonly rootBlockId: string;
  /** Current validated appearance settings. */
  readonly appearance: SideNoteAppearance;
};

/**
 * Updates the side note's appearance through the document block manager.
 *
 * @param props - Current container identity and appearance.
 * @param props.rootBlockId - Document block receiving changes.
 * @param props.appearance - Current appearance used by the controls.
 * @returns Accessible appearance controls with immediate persisted updates.
 */
function SideNoteSettingsForm({ rootBlockId, appearance }: SideNoteSettingsProps) {
  const update = useUpdateSideNoteAppearance(rootBlockId);
  return (
    <div className="demo-side-note-settings">
      <div className="demo-side-note-settings-heading">
        <span>Side note</span>
        <strong>Appearance</strong>
      </div>
      <label>
        Appearance
        <select
          aria-label="Appearance"
          value={appearance.appearance}
          onChange={(event) => update("appearance", event.target.value)}
        >
          <option value="card">Bento card</option>
          <option value="editor">Borderless editor</option>
        </select>
      </label>
      {(["fill", "borderColor"] as const).map((field) => (
        <BlockColorPalette
          key={field}
          label={field === "fill" ? "Fill color" : "Border color"}
          value={appearance[field] === "default" ? "" : appearance[field]}
          onChange={(value) => update(field, value || "default")}
        />
      ))}
      <label>
        Border style
        <select
          aria-label="Border style"
          value={appearance.borderStyle}
          onChange={(event) => update("borderStyle", event.target.value)}
        >
          <option value="solid">Solid</option>
          <option value="dashed">Dashed</option>
        </select>
      </label>
      <label className="demo-side-note-toggle">
        <input
          type="checkbox"
          checked={appearance.animated}
          disabled={appearance.borderStyle !== "dashed"}
          onChange={(event) => update("animated", event.target.checked)}
        />{" "}
        Animate dashes
      </label>
    </div>
  );
}

/**
 * Opens the appearance settings for the note in its scoped editor panel.
 *
 * @param props - Persisted note identity and current appearance.
 * @param props.rootBlockId - Document container updated through the settings form.
 * @param props.appearance - Validated values to display when the popover opens.
 * @returns A toolbar button and its associated settings popover.
 */
export function SideNoteSettings(props: SideNoteSettingsProps) {
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          {...editorControlProps}
          type="button"
          variant="ghost"
          size="icon-xs"
          aria-label="Side note settings"
          title="Side note settings"
        >
          <Settings2 size={14} aria-hidden="true" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" role="dialog" aria-label="Side note settings">
        <SideNoteSettingsForm {...props} />
      </PopoverContent>
    </Popover>
  );
}

/**
 * Binds appearance mutations to the container in the shared document.
 *
 * @param rootBlockId - Container belonging to the currently displayed note.
 * @returns An update operation that rechecks storage ownership before each write.
 */
function useUpdateSideNoteAppearance(rootBlockId: string) {
  const panel = useReactPanel();
  // The scoped panel protects its hidden root; its owner edits container settings.
  /**
   * Persists one appearance change on the document-owned container.
   *
   * @param field - Persisted appearance field selected by the control.
   * @param value - Input value validated against this field’s schema before persistence.
   * @returns The updated container node.
   * @throws If the field is invalid or the container no longer belongs to side-block storage.
   */
  return (field: keyof SideNoteAppearance, value: string | boolean) => {
    const parsed = appearanceSchema.shape[field].parse(value);
    if (!getStoredSideNoteContainer(panel.editor.getDocument(), rootBlockId)) {
      throw new Error("Side note container is outside side-block storage");
    }
    return panel.editor.blocks.updateBlock(rootBlockId, { props: { [field]: parsed } });
  };
}
