/**
 * PDFs in development (T-167): `npm run pdf:dev --workspace @hse/api`, beside `npm run dev`.
 *
 * Turns the page a report posts to http://127.0.0.1:8789/pdf into a PDF with the Chrome installed
 * on this computer, as Cloudflare Browser Run does elsewhere: scripts off, the same options.
 * Nothing is installed or downloaded. Another browser: set CHROME_PATH.
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer, type IncomingMessage } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

const PORT = 8789;
const MAX_BYTES = 50 * 1024 * 1024;
const PLACES = [
  process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
];

async function startChrome(): Promise<{ port: string; stop: () => void }> {
  const path = PLACES.find((place) => place && existsSync(place));
  if (!path) throw new Error('Chrome was not found. Set CHROME_PATH to its program file.');
  // A profile of its own: never the person's browser.
  const profile = mkdtempSync(join(tmpdir(), 'hse-pdf-'));
  const chrome = spawn(
    path,
    [
      '--headless=new',
      '--remote-debugging-port=0',
      `--user-data-dir=${profile}`,
      '--no-first-run',
      '--disable-extensions',
      'about:blank',
    ],
    { stdio: 'ignore' },
  );
  const stop = () => {
    chrome.kill();
    try {
      rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    } catch {
      // Chrome may hold its folder for a moment longer; the system cleans it later.
    }
  };
  for (let i = 0; i < 100; i += 1) {
    await sleep(100);
    try {
      const [port] = readFileSync(join(profile, 'DevToolsActivePort'), 'utf8').split('\n');
      if (port) return { port, stop };
    } catch {
      // Not started yet.
    }
  }
  stop();
  throw new Error('Chrome did not start.');
}

async function toPdf(chromePort: string, html: string): Promise<Buffer> {
  const origin = `http://127.0.0.1:${chromePort}`;
  const tab = (await (await fetch(`${origin}/json/new?about:blank`, { method: 'PUT' })).json()) as {
    id: string;
    webSocketDebuggerUrl: string;
  };
  const socket = new WebSocket(tab.webSocketDebuggerUrl);
  try {
    await new Promise<void>((resolve, reject) => {
      socket.addEventListener('open', () => {
        resolve();
      });
      socket.addEventListener('error', () => {
        reject(new Error('No connection to Chrome'));
      });
    });
    const waiting = new Map<number, { resolve: (value: unknown) => void; reject: (e: Error) => void }>();
    let loaded = () => {};
    const load = new Promise<void>((resolve) => {
      loaded = resolve;
    });
    socket.addEventListener('message', (event) => {
      const message = JSON.parse(String(event.data)) as {
        id?: number;
        method?: string;
        result?: unknown;
        error?: { message: string };
      };
      if (message.method === 'Page.loadEventFired') loaded();
      const call = message.id === undefined ? undefined : waiting.get(message.id);
      if (!call || message.id === undefined) return;
      waiting.delete(message.id);
      if (message.error) call.reject(new Error(message.error.message));
      else call.resolve(message.result);
    });
    let id = 0;
    const send = <T>(method: string, params: object = {}) =>
      new Promise<T>((resolve, reject) => {
        id += 1;
        waiting.set(id, { resolve: resolve as (value: unknown) => void, reject });
        socket.send(JSON.stringify({ id, method, params }));
      });
    await send('Page.enable');
    await send('Emulation.setScriptExecutionDisabled', { value: true });
    const { frameTree } = await send<{ frameTree: { frame: { id: string } } }>('Page.getFrameTree');
    await send('Page.setDocumentContent', { frameId: frameTree.frame.id, html });
    await Promise.race([load, sleep(5_000)]);
    const { data } = await send<{ data: string }>('Page.printToPDF', {
      printBackground: true,
      preferCSSPageSize: true,
      generateTaggedPDF: true,
    });
    return Buffer.from(data, 'base64');
  } finally {
    socket.close();
    await fetch(`${origin}/json/close/${tab.id}`);
  }
}

async function bodyOf(request: IncomingMessage): Promise<string> {
  const parts: Buffer[] = [];
  let size = 0;
  for await (const part of request as AsyncIterable<Buffer>) {
    size += part.length;
    if (size > MAX_BYTES) throw new Error('The page is too large');
    parts.push(part);
  }
  return Buffer.concat(parts).toString('utf8');
}

const chrome = await startChrome();
const server = createServer((request, response) => {
  void (async () => {
    // Only the API of this computer: a web page can't post here without an Origin header.
    if (request.method !== 'POST' || request.url !== '/pdf' || request.headers.origin) {
      response.writeHead(404).end();
      return;
    }
    try {
      const started = performance.now();
      const pdf = await toPdf(chrome.port, await bodyOf(request));
      console.log(`PDF ${String(Math.round(pdf.length / 1024))} KB, ${String(Math.round(performance.now() - started))} ms`);
      response.writeHead(200, { 'content-type': 'application/pdf' }).end(pdf);
    } catch (error) {
      console.error(error instanceof Error ? error.message : error);
      response.writeHead(500).end();
    }
  })();
});
server.listen(PORT, '127.0.0.1', () => {
  console.log(`PDFs at http://127.0.0.1:${String(PORT)}/pdf`);
});

const end = () => {
  server.close();
  chrome.stop();
  process.exit(0);
};
process.on('SIGINT', end);
process.on('SIGTERM', end);
