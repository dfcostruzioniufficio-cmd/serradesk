import path from 'node:path';
import react from '@vitejs/plugin-react';
import { createLogger, defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';
import inlineEditPlugin from './plugins/visual-editor/vite-plugin-react-inline-editor.js';
import editModeDevPlugin from './plugins/visual-editor/vite-plugin-edit-mode.js';
import selectionModePlugin from './plugins/selection-mode/vite-plugin-selection-mode.js';
import iframeRouteRestorationPlugin from './plugins/vite-plugin-iframe-route-restoration.js';
import pocketbaseAuthPlugin from './plugins/vite-plugin-pocketbase-auth.js';

import { readFileSync } from 'node:fs';

const pkg = JSON.parse(readFileSync('./package.json', 'utf-8'));
const allDeps = Object.keys(pkg.dependencies || {});

const isDev = process.env.NODE_ENV !== 'production';

const configHorizonsViteErrorHandler = `
const observer = new MutationObserver((mutations) => {
	for (const mutation of mutations) {
		for (const addedNode of mutation.addedNodes) {
			if (
				addedNode.nodeType === Node.ELEMENT_NODE &&
				(
					addedNode.tagName?.toLowerCase() === 'vite-error-overlay' ||
					addedNode.classList?.contains('backdrop')
				)
			) {
				handleViteOverlay(addedNode);
			}
		}
	}
});

observer.observe(document.documentElement, {
	childList: true,
	subtree: true
});

function handleViteOverlay(node) {
	if (!node.shadowRoot) {
		return;
	}

	const backdrop = node.shadowRoot.querySelector('.backdrop');

	if (backdrop) {
		const overlayHtml = backdrop.outerHTML;
		const parser = new DOMParser();
		const doc = parser.parseFromString(overlayHtml, 'text/html');
		const messageBodyElement = doc.querySelector('.message-body');
		const fileElement = doc.querySelector('.file');
		const messageText = messageBodyElement ? messageBodyElement.textContent.trim() : '';
		const fileText = fileElement ? fileElement.textContent.trim() : '';
		const error = messageText + (fileText ? ' File:' + fileText : '');

		window.parent.postMessage({
			type: 'horizons-vite-error',
			error,
		}, '*');
	}
}
`;

const configHorizonsRuntimeErrorHandler = `
window.onerror = (message, source, lineno, colno, errorObj) => {
	const errorDetails = errorObj ? JSON.stringify({
		name: errorObj.name,
		message: errorObj.message,
		stack: errorObj.stack,
		source,
		lineno,
		colno,
	}) : null;

	window.parent.postMessage({
		type: 'horizons-runtime-error',
		message,
		error: errorDetails
	}, '*');
};
`;

const configHorizonsConsoleErrorHandler = `
const originalConsoleError = console.error;
const MATCH_LINE_COL_REGEX = /:(\\d+):(\\d+)\\)?\\s*$/; // regex to match the :lineNum:colNum
const MATCH_AT_REGEX = /^\\s*at\\s+(?:async\\s+)?(?:.*?\\s+)?\\(?/; // regex to remove the 'at' keyword and any 'async' or function name
const MATCH_PATH_REGEX = /^\\//; // regex to remove the leading slash

function parseStackFrameLine(line) {
	const lineColMatch = line.match(MATCH_LINE_COL_REGEX);
	if (!lineColMatch) return null;
	const [, lineNum, colNum] = lineColMatch;
	const suffix = \`:\${lineNum}:\${colNum}\`;
	const idx = line.lastIndexOf(suffix);
	if (idx === -1) return null;
	const before = line.substring(0, idx);
	const path = before.replace(MATCH_AT_REGEX, '').trim();
	
	if (!path) return null;

	try {
		const pathname = new URL(path).pathname;
		const filePath = pathname.replace(MATCH_PATH_REGEX, '') || pathname;
		return \`\${filePath}:\${lineNum}:\${colNum}\`;
	} catch (e) {
		const filePath = path.replace(MATCH_PATH_REGEX, '') || path;
		return \`\${filePath}:\${lineNum}:\${colNum}\`;
	}
}

function getFilePathFromStack(stack, skipFrames = 0) {
	if (!stack || typeof stack !== 'string') return null;
	const lines = stack.split('\\n').slice(1);

	const frames = lines.map(line => parseStackFrameLine(line.replace(/\\r$/, ''))).filter(Boolean);

	return frames[skipFrames] ?? null;
}

console.error = function(...args) {
	originalConsoleError.apply(console, args);

	let errorString = '';
	let filePath = null;

	for (let i = 0; i < args.length; i++) {
		const arg = args[i];
		if (arg instanceof Error) {
			filePath = getFilePathFromStack(arg.stack, 0);
			errorString = \`\${arg.name}: \${arg.message}\`;
			if (filePath) {
				errorString = \`\${errorString} at \${filePath}\`;
			}
			break;
		}
	}

	if (!errorString) {
		errorString = args.map(arg => typeof arg === 'object' ? JSON.stringify(arg) : String(arg)).join(' ');
		const stack = new Error().stack;
		filePath = getFilePathFromStack(stack, 1);
		if (filePath) {
			errorString = \`\${errorString} at \${filePath}\`;
		}
	}

	window.parent.postMessage({
		type: 'horizons-console-error',
		error: errorString
	}, '*');
};
`;

const configWindowFetchMonkeyPatch = `
const originalFetch = window.fetch;

window.fetch = function(...args) {
	const url = args[0] instanceof Request ? args[0].url : args[0];

	// Skip WebSocket URLs
	if (url.startsWith('ws:') || url.startsWith('wss:')) {
		return originalFetch.apply(this, args);
	}

	return originalFetch.apply(this, args)
		.then(async response => {
			const contentType = response.headers.get('Content-Type') || '';

			// Exclude HTML document responses
			const isDocumentResponse =
				contentType.includes('text/html') ||
				contentType.includes('application/xhtml+xml');

			if (!response.ok && !isDocumentResponse) {
					const responseClone = response.clone();
					const errorFromRes = await responseClone.text();
					const requestUrl = response.url;
					console.error(\`Fetch error from \${requestUrl}: \${errorFromRes}\`);
			}

			return response;
		})
		.catch(error => {
			if (!url.match(/\.html?$/i)) {
				console.error(error);
			}

			throw error;
		});
};
`;

const configNavigationHandler = `
if (window.navigation && window.self !== window.top) {
	window.navigation.addEventListener('navigate', (event) => {
		const url = event.destination.url;

		try {
			const destinationUrl = new URL(url);
			const destinationOrigin = destinationUrl.origin;
			const currentOrigin = window.location.origin;

			if (destinationOrigin === currentOrigin) {
				return;
			}
		} catch (error) {
			return;
		}

		window.parent.postMessage({
			type: 'horizons-navigation-error',
			url,
		}, '*');
	});
}
`;

// Script ereditati dall'editor con cui e' nato il sito: mandano errori,
// risposte del server e link esterni alla pagina che lo incornicia. Servono
// solo in quell'editor, mai nel sito pubblicato: "apply: serve" li esclude
// dalla build.
const addTransformIndexHtml = {
	name: 'add-transform-index-html',
	apply: 'serve',
	transformIndexHtml(html) {
		const tags = [
			{
				tag: 'script',
				attrs: { type: 'module' },
				children: configHorizonsRuntimeErrorHandler,
				injectTo: 'head',
			},
			{
				tag: 'script',
				attrs: { type: 'module' },
				children: configHorizonsViteErrorHandler,
				injectTo: 'head',
			},
			{
				tag: 'script',
				attrs: { type: 'module' },
				children: configHorizonsConsoleErrorHandler,
				injectTo: 'head',
			},
			{
				tag: 'script',
				attrs: { type: 'module' },
				children: configWindowFetchMonkeyPatch,
				injectTo: 'head',
			},
			{
				tag: 'script',
				attrs: { type: 'module' },
				children: configNavigationHandler,
				injectTo: 'head',
			},
		];

		if (!isDev && process.env.TEMPLATE_BANNER_SCRIPT_URL && process.env.TEMPLATE_REDIRECT_URL) {
			tags.push(
				{
					tag: 'script',
					attrs: {
						src: process.env.TEMPLATE_BANNER_SCRIPT_URL,
						'template-redirect-url': process.env.TEMPLATE_REDIRECT_URL,
					},
					injectTo: 'head',
				}
			);
		}

		return {
			html,
			tags,
		};
	},
};

console.warn = () => { };

const logger = createLogger()
const loggerError = logger.error

logger.error = (msg, options) => {
	if (options?.error?.toString().includes('CssSyntaxError: [postcss]')) {
		return;
	}

	loggerError(msg, options);
}

// Il link del preventivo (/p/...) lo apre il cliente del serramentista, spesso
// da WhatsApp, che nell'anteprima mostra titolo e descrizione della pagina:
// con quelli normali leggerebbe la presentazione di SerraDesk. Stessa pagina,
// altra intestazione, e mai nei motori di ricerca (vedi vercel.json).
const paginaDelPreventivo = {
	name: 'pagina-del-preventivo',
	apply: 'build',
	enforce: 'post',
	generateBundle(_, bundle) {
		const index = bundle['index.html'];
		if (!index) return;
		const source = String(index.source)
			.replace(/<title>[^<]*<\/title>/, '<title>Il tuo preventivo</title>')
			.replace(/<meta name="description"[^>]*>/, '<meta name="description" content="Apri per vedere il preventivo dei tuoi serramenti." /><meta property="og:title" content="Il tuo preventivo" /><meta property="og:description" content="Apri per vedere il preventivo dei tuoi serramenti." /><meta name="robots" content="noindex, nofollow" />');
		this.emitFile({ type: 'asset', fileName: 'preventivo.html', source });
	},
};

export default defineConfig({
	optimizeDeps: {
		include: allDeps,
	},
	customLogger: logger,
	plugins: [
		...(isDev ? [inlineEditPlugin(), editModeDevPlugin(), selectionModePlugin(), iframeRouteRestorationPlugin(), pocketbaseAuthPlugin()] : []),
		react(),
		VitePWA({
			registerType: 'autoUpdate',
			includeAssets: ['logo_rounded.png', 'apple-touch-icon.png'],
			manifest: {
				name: 'SerraDesk — Preventivi Serramenti',
				short_name: 'SerraDesk',
				description: 'Preventivi per serramentisti.',
				lang: 'it',
				// Chi apre l'app installata trova il login. Se la sessione è
				// già attiva, /login rimanda da solo a /preventivi, quindi chi
				// è connesso entra dritto nel configuratore senza passaggi.
				start_url: '/login',
				scope: '/',
				display: 'standalone',
				background_color: '#0a0f1e',
				theme_color: '#0a0f1e',
				categories: ['business', 'productivity'],
				icons: [
					{ src: '/pwa-192x192.png', sizes: '192x192', type: 'image/png' },
					{ src: '/pwa-512x512.png', sizes: '512x512', type: 'image/png' },
					{ src: '/pwa-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
				],
			},
			workbox: {
				// Solo codice dell'app e icone: i file pesanti in public/
				// (i mockup, i modelli da scaricare) sarebbero decine di MB
				// scaricati all'installazione senza servire a nulla offline.
				globPatterns: ['**/*.{js,css,html}', 'pwa-*.png', 'apple-touch-icon.png', 'logo_rounded.png'],
				// index.html fuori dal precarico, se no la pagina viene servita
				// da li' - prima ancora della regola di rete qui sotto - e si
				// torna a consegnare la versione vecchia dopo ogni deploy.
				globIgnores: ['**/index.html', '**/preventivo.html'],
				directoryIndex: null,
				maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
				cleanupOutdatedCaches: true,
				// La pagina si chiede sempre prima alla rete. Servendola dalla
				// cache, dopo ogni pubblicazione il service worker consegnava la
				// index vecchia, che punta a un bundle JavaScript non piu'
				// esistente: 404 e schermata bianca, finche' non si ricaricava
				// una seconda volta. Succedeva a ogni deploy, a tutti gli
				// abbonati. Con la rete per prima il problema non si pone, e la
				// copia in cache resta per quando si e' offline.
				runtimeCaching: [
					{
						urlPattern: ({ request }) => request.mode === 'navigate',
						handler: 'NetworkFirst',
						options: {
							cacheName: 'pagine',
							// Niente timeout: scaduto quello, su una rete lenta da
							// cantiere verrebbe servita la pagina vecchia in cache,
							// cioe' di nuovo il bundle mancante e la schermata
							// bianca. Se la rete manca davvero la fetch fallisce
							// subito e si ripiega comunque sulla cache.
							expiration: { maxEntries: 20 },
						},
					},
				],
				// Niente navigateFallback: genererebbe una NavigationRoute
				// servita dalla index precaricata, registrata PRIMA della regola
				// qui sopra e quindi vincente - era esattamente questa a
				// consegnare la pagina vecchia. Le funzioni serverless restano
				// fuori da ogni cache perche' non sono navigazioni.
				// Senza rete si apre comunque l'ultima pagina visitata, tenuta
				// nella cache "pagine"; il gestionale ha bisogno del server per
				// qualunque cosa, quindi l'offline vero non e' mai esistito.
				// Va messo a null: lasciandolo fuori, il plugin ce lo rimette.
				navigateFallback: null,
			},
		}),
		addTransformIndexHtml,
		paginaDelPreventivo
	],
	server: {
		port: 3000,
		cors: true,
		headers: {
			'Cross-Origin-Embedder-Policy': 'credentialless',
		},
		allowedHosts: [
			'.app-preview.com',
			'.app-preview.io',
		],
		fs: {
			strict: true,
			allow: [
				path.resolve(__dirname),
				path.join(path.resolve(__dirname, '../..'), 'node_modules'),
			],
		},
	},
	resolve: {
		extensions: ['.jsx', '.js', '.tsx', '.ts', '.json',],
		alias: {
			'@': path.resolve(__dirname, './src'),
		},
	},
	build: {
		rollupOptions: {
			external: [
				'@babel/parser',
				'@babel/traverse',
				'@babel/generator',
				'@babel/types'
			]
		}
	}
});
