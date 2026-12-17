import { build } from 'esbuild';
import { Buffer } from 'node:buffer';

const result = await build({
	entryPoints: ['tests/editorReferences.spec.mjs'],
	bundle: true,
	platform: 'node',
	format: 'esm',
	write: false,
	plugins: [{
		name: 'mock-obsidian',
		setup(build) {
			build.onResolve({ filter: /^obsidian$/ }, () => ({ path: 'obsidian', namespace: 'test' }));
			build.onLoad({ filter: /.*/, namespace: 'test' }, () => ({
				contents: 'export const Platform = { isMobile: false }; export class Plugin {}',
			}));
		},
	}],
});

await import(`data:text/javascript;base64,${Buffer.from(result.outputFiles[0].contents).toString('base64')}`);
