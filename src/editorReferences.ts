import { syntaxTree, syntaxTreeAvailable } from '@codemirror/language';
import { EditorState } from '@codemirror/state';
import { Decoration, DecorationSet, EditorView, ViewPlugin, ViewUpdate } from '@codemirror/view';
import { SCRIPTURE_REGEX, bookByName } from './scriptures/parser';
import { buildUrl } from './scriptures/urlBuilder';

const excludedNode = /(?:^|[_ ])(?:InlineCode|FencedCode|CodeBlock|CodeText|Link|Image|Autolink|URL|HTMLBlock|HTMLTag|inline-code|hmd-codeblock|hmd-indented-code|hmd-internal-link|hmd-barelink2?|hmd-frontmatter|link|link-string|url)(?:$|[_ ])/i;
const htmlTagNode = /(?:^|[_ ])(?:HTMLTag|tag|tagName|hmd-html-begin|hmd-html-end)(?:$|[_ ])/i;

export interface EditorReference {
	from: number;
	to: number;
	href: string;
}

interface TextRange {
	from: number;
	to: number;
}

type SyntaxTree = ReturnType<typeof syntaxTree>;

const anchorCache = new WeakMap<EditorState, { tree: SyntaxTree; to: number; ranges: TextRange[] }>();

function isExcluded(tree: SyntaxTree, from: number, to: number, allowHtmlTag = false): boolean {
	let excluded = false;
	tree.iterate({
		from,
		to,
		enter(node) {
			if (node.from < to && node.to > from && excludedNode.test(node.name)
				&& !(allowHtmlTag && node.name === 'HTMLTag')) {
				excluded = true;
				return false;
			}
			return true;
		},
	});
	return excluded;
}

function htmlAnchorRanges(state: EditorState, tree: SyntaxTree, to: number): TextRange[] {
	const cached = anchorCache.get(state);
	if (cached && cached.tree === tree && cached.to >= to) return cached.ranges;

	// An HTML link can start before the visible range.
	const text = state.doc.sliceString(0, to);
	const tags = /<!--[\s\S]*?-->|<\/?a(?=[\s/>])(?:[^"'<>]|"[^"]*"|'[^']*')*>/gi;
	const ranges: TextRange[] = [];
	let opening: number | undefined;
	let match: RegExpExecArray | null;
	while ((match = tags.exec(text)) !== null) {
		const start = match.index;
		const end = tags.lastIndex;
		if (match[0].startsWith('<!--') || isExcluded(tree, start, end, true)) continue;
		let isTag = false;
		tree.iterate({
			from: start,
			to: end,
			enter(node) {
				if (node.from < end && node.to > start && htmlTagNode.test(node.name)) {
					isTag = true;
					return false;
				}
				return true;
			},
		});
		if (!isTag) continue;
		if (match[0].startsWith('</')) {
			if (opening !== undefined) ranges.push({ from: opening, to: tags.lastIndex });
			opening = undefined;
		} else if (opening === undefined) {
			opening = match.index;
		}
	}
	if (opening !== undefined) ranges.push({ from: opening, to });
	anchorCache.set(state, { tree, to, ranges });
	return ranges;
}

export function findEditorReferences(state: EditorState, from: number, to: number): EditorReference[] {
	if (!syntaxTreeAvailable(state, to)) return [];

	const tree = syntaxTree(state);
	const text = state.doc.sliceString(from, to);
	const regex = new RegExp(SCRIPTURE_REGEX.source, SCRIPTURE_REGEX.flags);
	const references: EditorReference[] = [];
	let match: RegExpExecArray | null;

	while ((match = regex.exec(text)) !== null) {
		const [label, bookName, chapter, verses] = match;
		const book = bookName ? bookByName.get(bookName.toLowerCase()) : undefined;
		if (!book || !chapter) continue;

		const start = from + match.index;
		const end = start + label.length;
		if (!isExcluded(tree, start, end)) {
			references.push({ from: start, to: end, href: buildUrl(book, chapter, verses) });
		}
	}
	if (references.length === 0) return references;
	const anchors = htmlAnchorRanges(state, tree, to);
	return references.filter((reference) => !anchors.some((anchor) =>
		anchor.from < reference.to && anchor.to > reference.from));
}

function decorations(view: EditorView): DecorationSet {
	const ranges = [];
	let lastEnd = -1;
	for (const visible of view.visibleRanges) {
		const from = Math.max(lastEnd, view.state.doc.lineAt(visible.from).from);
		const to = view.state.doc.lineAt(visible.to).to;
		if (from >= to) continue;
		for (const reference of findEditorReferences(view.state, from, to)) {
			ranges.push(Decoration.mark({
				tagName: 'a',
				class: 'scripture-reference',
				attributes: {
					href: reference.href,
					target: '_blank',
					rel: 'noopener noreferrer',
					'data-scripture-reference': '',
				},
			}).range(reference.from, reference.to));
		}
		lastEnd = to;
	}
	return Decoration.set(ranges);
}

export const scriptureEditorExtension = ViewPlugin.fromClass(class {
	decorations: DecorationSet;

	constructor(view: EditorView) {
		this.decorations = decorations(view);
	}

	update(update: ViewUpdate): void {
		if (update.docChanged || update.viewportChanged || syntaxTree(update.startState) !== syntaxTree(update.state)) {
			this.decorations = decorations(update.view);
		}
	}
}, {
	decorations: (plugin) => plugin.decorations,
	eventHandlers: {
		click(event) {
			const target = event.target;
			if (!(target instanceof Element)) return false;
			const link = target.closest('a[data-scripture-reference]');
			if (!link) return false;
			event.preventDefault();
			if (event.metaKey || event.ctrlKey) {
				const href = link.getAttribute('href');
				if (href) window.open(href, '_blank', 'noopener,noreferrer');
				return true;
			}
			return false;
		},
	},
});
