import { readFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { PNG } from 'pngjs';

/** A solid-color PNG of the given size, so tests can tell images apart by their dimensions. */
export function png(width: number, height: number): Buffer {
  const img = new PNG({ width, height });
  for (let i = 0; i < img.data.length; i += 4) img.data.set([200, 60, 40, 255], i);
  return PNG.sync.write(img);
}

let huge: Buffer | undefined;
/** 6000×4000 (24 MP): a subject-like disc over a gradient. Generated once, ~1 s. */
function hugePng(): Buffer {
  if (huge) return huge;
  const width = 6000;
  const height = 4000;
  const img = new PNG({ width, height });
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      const inside = (x - 3000) ** 2 + (y - 2000) ** 2 < 1500 ** 2;
      img.data[i] = inside ? 220 : 40 + (x >> 5);
      img.data[i + 1] = inside ? 60 : 90 + (y >> 5);
      img.data[i + 2] = inside ? 50 : 160;
      img.data[i + 3] = 255;
    }
  }
  return (huge = PNG.sync.write(img, { deflateLevel: 1 }));
}

export const SIZES = {
  same: [100, 80],
  cross: [120, 90],
  small: [64, 64],
  large: [256, 256],
  hotlink: [140, 100],
  framed: [150, 110],
} as const;

function page(port: number): string {
  const data = `data:image/png;base64,${png(10, 10).toString('base64')}`;
  return `<!doctype html><meta charset="utf-8"><title>fixtures</title>
<img id="same" src="/img/same.png">
<img id="cross" src="http://127.0.0.1:${port}/img/cross.png">
<img id="srcset" src="/img/small.png" srcset="/img/small.png 64w, /img/large.png 256w" sizes="64px" width="64">
<img id="data" src="${data}">
<img id="blob">
<img id="hotlink" src="/img/hotlink.png">
<iframe id="frame" src="http://127.0.0.1:${port}/frame.html"></iframe>
<img id="svg" src="/img/vector.svg">
<script>
  fetch('/img/same.png').then((r) => r.blob()).then((b) => { document.getElementById('blob').src = URL.createObjectURL(b); });
</script>`;
}

/**
 * Serves the acquisition fixture page on http://localhost:PORT. Cross-origin resources use
 * http://127.0.0.1:PORT. No route sends CORS headers. `/img/hotlink.png` answers 403 unless the
 * Referer comes from the page's origin.
 */
export async function startFixtureServer(): Promise<{ server: Server; origin: string; crossOrigin: string }> {
  let port = 0;
  const server = createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://x');
    const send = (type: string, body: string | Buffer, status = 200) => {
      res.writeHead(status, { 'content-type': type });
      res.end(body);
    };
    const image = (name: keyof typeof SIZES) => send('image/png', png(SIZES[name][0], SIZES[name][1]));
    switch (url.pathname) {
      case '/page.html':
        return send('text/html', page(port));
      case '/frame.html':
        return send('text/html', '<!doctype html><img id="framed" src="/img/framed.png">');
      case '/img/hotlink.png': {
        const referer = req.headers.referer ?? '';
        if (!referer.startsWith(`http://localhost:${port}/`))
          return send('text/plain', 'hotlinking denied', 403);
        return image('hotlink');
      }
      case '/img/table.png':
        return send(
          'image/png',
          readFileSync(new URL('../tests/golden/fixtures/table-1600x900.png', import.meta.url)),
        );
      case '/img/ball.png':
        return send(
          'image/png',
          readFileSync(new URL('../tests/golden/fixtures/ball-640x480.png', import.meta.url)),
        );
      case '/img/huge.png':
        return send('image/png', hugePng());
      case '/img/forbidden.png':
        return send('text/plain', 'forbidden', 403);
      case '/img/broken.png':
        return send('image/png', Buffer.from('this is not a png'));
      case '/img/vector.svg':
        return send('image/svg+xml', '<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20"/>');
      default: {
        const name = /^\/img\/(\w+)\.png$/.exec(url.pathname)?.[1];
        if (name && name in SIZES) return image(name as keyof typeof SIZES);
        return send('text/plain', 'not found', 404);
      }
    }
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  port = (server.address() as AddressInfo).port;
  return { server, origin: `http://localhost:${port}`, crossOrigin: `http://127.0.0.1:${port}` };
}
