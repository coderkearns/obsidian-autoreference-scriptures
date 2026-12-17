import { Platform, Plugin } from 'obsidian';
import { scriptureEditorExtension } from './editorReferences';
import { processScriptureReferences } from './postProcessor';

export default class ScriptureReferencePlugin extends Plugin {
	async onload() {
		// Register a post-processor that runs whenever Obsidian renders markdown
		// in Reading View.  It walks the rendered HTML and wraps any scripture
		// references it finds with hyperlinks to ChurchOfJesusChrist.org.
		this.registerMarkdownPostProcessor((el) => {
			processScriptureReferences(el);
		});
		if (!Platform.isMobile) this.registerEditorExtension(scriptureEditorExtension);
	}

	onunload() {
		// Registered extensions and post-processors are cleaned up automatically.
	}
}
