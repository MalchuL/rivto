/** Appearance contract shared by the note renderer and its settings controls. */
import type { z } from "zod";
import type { appearanceSchema } from "./side-note-model";

/** Validated properties of the document container displayed by a demo side note. */
export type SideNoteAppearance = z.infer<typeof appearanceSchema>;
