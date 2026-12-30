// Local development only. Serve a fixed asset list and a fixed TestData query.

import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import http from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { build } from './build.ts';

const port = Number(process.env.PORT || 4176);
const grafana = new URL(process.env.GRAFANA_URL || 'http://127.0.0.1:3010');
if (!grafana.pathname.endsWith('/')) grafana.pathname += '/';
const path = mkdtempSync(join(tmpdir(), 'renderer-playground-'));
const assets = new Map<string, [string, Buffer]>();
try {
	await build(path, true);
	for (const [file, type] of Object.entries({
		'index.html': 'text/html',
		'logo.svg': 'image/svg+xml',
		'style.css': 'text/css',
		'inter.woff2': 'font/woff2',
		'standalone.js': 'text/javascript',
		'app.js': 'text/javascript',
	})) {
		assets.set(file === 'index.html' ? '/' : '/' + file, [type, readFileSync(join(path, file))]);
	}
} finally {
	rmSync(path, { recursive: true, force: true });
}

async function request<T>(path: string, body?: unknown): Promise<T> {
	const res = await fetch(new URL(path, grafana), {
		signal: AbortSignal.timeout(6000),
		redirect: 'error',
		...(body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}),
	});
	if (!res.ok) {
		throw new Error(`Grafana returned HTTP ${res.status}`);
	}
	return res.json();
}
async function live() {
	const ds = (await request<Array<{ type: string; uid: string }>>('api/datasources')).find(
		(d) => d.type === 'grafana-testdata-datasource' || d.type === 'testdata'
	);
	if (!ds) {
		throw new Error('TestData datasource unavailable');
	}
	const to = Date.now();
	const from = to - 3600000;
	const queries = ['Checkout', 'Catalog', 'Search'].map((alias, i) => ({
		alias,
		refId: 'ABC'[i],
		datasource: { uid: ds.uid, type: ds.type },
		scenarioId: 'random_walk',
		seriesCount: 1,
		intervalMs: 30000,
		maxDataPoints: 120,
	}));
	const { results } = await request<{ results: unknown }>('api/ds/query', {
		from: String(from),
		to: String(to),
		queries,
	});
	return { range: { from, to }, capturedAt: to, results };
}
http
	.createServer(async (req, res) => {
		if (
			![`localhost:${port}`, `127.0.0.1:${port}`].includes(req.headers.host ?? '') ||
			req.method !== 'GET' ||
			req.headers['sec-fetch-site'] === 'cross-site'
		) {
			return res.writeHead(403).end();
		}
		res.setHeader('Cache-Control', 'no-store');
		try {
			const item =
				req.url === '/live'
					? ['application/json', JSON.stringify(await live())]
					: assets.get(req.url?.split('?')[0] ?? '');
			if (!item) {
				return res.writeHead(404).end();
			}
			res.writeHead(200, { 'Content-Type': `${item[0]}; charset=utf-8` }).end(item[1]);
		} catch (e) {
			res.writeHead(502).end(e instanceof Error ? e.message : String(e));
		}
	})
	.listen(port, '127.0.0.1', () => console.info(`http://127.0.0.1:${port}`));
