import assert from 'node:assert/strict';
import test from 'node:test';
import { markdown } from '@codemirror/lang-markdown';
import { StreamLanguage } from '@codemirror/language';
import { EditorState } from '@codemirror/state';
import { tags } from '@lezer/highlight';
import { Platform } from 'obsidian';
import { findEditorReferences } from '../src/editorReferences';
import ScriptureReferencePlugin from '../src/main';

test('finds references and destinations without changing editor text', () => {
	const doc = 'Read John 3:16 and Alma 32:21-43.';
	const state = EditorState.create({ doc, extensions: [markdown()] });
	const found = findEditorReferences(state, 0, doc.length);
	assert.deepEqual(found.map(({ from, to }) => doc.slice(from, to)), ['John 3:16', 'Alma 32:21-43']);
	assert.equal(found[0]?.href, 'https://www.churchofjesuschrist.org/study/scriptures/nt/john/3?lang=eng&id=p16#p16');
	assert.equal(state.doc.toString(), doc);
});

test('skips existing Markdown links and code, including fenced blocks', () => {
	const doc = 'John 3:16 `Alma 32:21` [John 3:16](https://example.com)\n```\nAlma 32:21\n```\nJohn 1:1';
	const state = EditorState.create({ doc, extensions: [markdown()] });
	const found = findEditorReferences(state, 0, doc.length);
	assert.deepEqual(found.map(({ from, to }) => doc.slice(from, to)), ['John 3:16', 'John 1:1']);
});

test('skips Obsidian-style link and code tokens', () => {
	const tokenTable = {
		'hmd-internal-link': tags.link,
		'hmd-codeblock': tags.monospace,
		'inline-code': tags.monospace,
		'link-string': tags.link,
	};
	for (const token of Object.keys(tokenTable)) {
		const language = StreamLanguage.define({
			tokenTable,
			token(stream) {
				stream.skipToEnd();
				return token;
			},
		});
		const doc = 'John 3:16';
		const state = EditorState.create({ doc, extensions: [language] });
		assert.deepEqual(findEditorReferences(state, 0, doc.length), [], token);
	}
});

test('links references adjacent to, but not inside, code', () => {
	const doc = '`code`John 3:16`code` and `Alma 32:21`';
	const state = EditorState.create({ doc, extensions: [markdown()] });
	const found = findEditorReferences(state, 0, doc.length);
	assert.deepEqual(found.map(({ from, to }) => doc.slice(from, to)), ['John 3:16']);
});

test('skips references inside HTML links without treating code as HTML', () => {
	const doc = [
		'`<a href="x">` John 3:16',
		'\\<a> Alma 2:1',
		'<a href="https://example.com?q=>">Read Alma 32:21 here</a> John 1:1',
		'<a href="x">',
		'Read John 3:16 here',
		'</a> Alma 1:1',
	].join('\n');
	const state = EditorState.create({ doc, extensions: [markdown()] });
	const found = findEditorReferences(state, 0, doc.length);
	assert.deepEqual(found.map(({ from, to }) => doc.slice(from, to)), ['John 3:16', 'Alma 2:1', 'John 1:1', 'Alma 1:1']);
	const from = doc.indexOf('Read John 3:16 here');
	assert.deepEqual(findEditorReferences(state, from, from + 'Read John 3:16 here'.length), []);
});

test('recognizes HTML links with Obsidian-style tag tokens', () => {
	const language = StreamLanguage.define({
		tokenTable: { tag: tags.tagName },
		token(stream) {
			if (stream.match(/^<\/?a[^>]*>/i)) return 'tag';
			stream.next();
			return null;
		},
	});
	const doc = '<a href="x">Read John 3:16 here</a> Alma 1:1';
	const state = EditorState.create({ doc, extensions: [language] });
	const found = findEditorReferences(state, 0, doc.length);
	assert.deepEqual(found.map(({ from, to }) => doc.slice(from, to)), ['Alma 1:1']);
});

test('registers editor links only on desktop', async () => {
	for (const isMobile of [false, true]) {
		Platform.isMobile = isMobile;
		const plugin = new ScriptureReferencePlugin();
		let reading = 0;
		let editor = 0;
		plugin.registerMarkdownPostProcessor = () => { reading++; };
		plugin.registerEditorExtension = () => { editor++; };
		await plugin.onload();
		assert.equal(reading, 1);
		assert.equal(editor, isMobile ? 0 : 1);
	}
	Platform.isMobile = false;
});

test('recomputes references and offsets after editing', () => {
	const state = EditorState.create({ doc: 'John 3:16', extensions: [markdown()] });
	const updated = state.update({ changes: { from: 0, to: 4, insert: 'Alma' } }).state;
	const found = findEditorReferences(updated, 0, updated.doc.length);
	assert.equal(found[0]?.href, 'https://www.churchofjesuschrist.org/study/scriptures/bofm/alma/3?lang=eng&id=p16#p16');
	assert.equal(findEditorReferences(updated, 5, updated.doc.length).length, 0);
});
