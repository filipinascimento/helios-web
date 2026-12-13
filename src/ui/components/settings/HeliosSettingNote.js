import { HeliosElement } from '../../core/HeliosElement.js';
import { settingNoteStyles } from './HeliosSettingNote.styles.js';

/**
 * A line of muted text between settings: what a group does, or why a setting
 * is not available.
 *
 * @public
 * @example
 * <helios-setting-note text="Shading needs a 3D view."></helios-setting-note>
 */
export class HeliosSettingNote extends HeliosElement {
  static tag = 'helios-setting-note';

  static styles = [settingNoteStyles];

  static properties = {
    /** The text. Light-DOM children are shown instead when the property is empty. */
    text: { type: String, default: '' },
  };

  #shown = null;

  update() {
    // Text given as a property replaces the content; without it the content written in the page stays.
    if (this.text === this.#shown || (!this.text && this.#shown === null)) return;
    this.#shown = this.text;
    this.textContent = this.text;
  }
}
