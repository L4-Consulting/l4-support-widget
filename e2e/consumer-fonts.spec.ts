import { access, mkdir, mkdtemp, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { build, preview } from 'vite';

test('a Vite consumer loads all six Plex faces from its own build', async ({ page }) => {
  const root = await mkdtemp(join(await realpath(tmpdir()), 'widget-consumer-'));
  try {
    const scope = join(root, 'node_modules/@l4');
    await mkdir(scope, { recursive: true });
    await symlink(process.cwd(), join(scope, 'support-widget'), 'dir');
    await writeFile(join(root, 'index.html'), `<!doctype html>
      <script type="module">
        import('@l4/support-widget').then(({ init }) => {
          init({ productKey: 'civickit', apiBase: location.origin, getToken: () => 'demo' });
        });
      </script>`);

    const config = { root, configFile: false, logLevel: 'error' } as const;
    await build(config);
    const server = await preview({ ...config, preview: { host: '127.0.0.1', port: 0 } });
    try {
      const url = server.resolvedUrls!.local[0];
      const fonts = new Set<string>();
      const external: string[] = [];
      await page.route('**/*', (route) => {
        const request = route.request();
        if (new URL(request.url()).origin !== new URL(url).origin) {
          external.push(request.url());
          return route.abort();
        }
        if (request.resourceType() === 'font') fonts.add(request.url());
        return route.continue();
      });
      await page.goto(url);
      await expect(page.locator('[data-l4-launcher]')).toBeVisible();
      const loaded = await page.evaluate(async () => {
        const faces = Array.from(document.fonts).filter((face) => face.family.includes('IBM Plex'));
        await Promise.allSettled(faces.map((face) => face.load()));
        return faces.map((face) => face.status);
      });
      expect(external).toEqual([]);
      expect(fonts.size).toBe(6);
      for (const font of fonts) {
        const path = new URL(font).pathname;
        expect(path).toMatch(/\.woff2$/);
        await access(join(root, 'dist', path));
      }
      expect(loaded).toEqual(Array(6).fill('loaded'));
    } finally {
      await server.close();
    }
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
