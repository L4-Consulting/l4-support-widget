import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { App } from '../src/App';
import { normalizeConfig, type L4SupportInit } from '../src/config';
import { clientSessionFixture } from './fixtures/client-session';

const apiBase = 'https://api.example.test';
const sessionUrl = `${apiBase}/api/client/session`;

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

type Reply = Response | Error;

/** Routes /session to queued replies (last one repeats) and every other GET to an empty list. */
function stubApi(...sessionReplies: Reply[]) {
  const calls: string[] = [];
  const fetchMock = vi.fn(async (url: string) => {
    calls.push(url);
    if (url !== sessionUrl) return json({ cases: [], results: [], items: [] });
    const reply = sessionReplies.length > 1 ? sessionReplies.shift()! : sessionReplies[0];
    if (reply instanceof Error) throw reply;
    return reply.clone();
  });
  vi.stubGlobal('fetch', fetchMock);
  return { sessionCalls: () => calls.filter((url) => url === sessionUrl).length, calls };
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

function session(modules: string[], overrides: Record<string, unknown> = {}): Response {
  return json({ ...clientSessionFixture, modules, ...overrides });
}

function renderOpen(init: Partial<L4SupportInit> = {}, openSignal = 1) {
  const host = document.createElement('div');
  const shadowRoot = host.attachShadow({ mode: 'open' });
  const portalContainer = document.createElement('div');
  document.body.appendChild(portalContainer);
  const config: L4SupportInit = {
    productKey: 'civickit',
    apiBase,
    getToken: () => 'tok',
    launcher: { enabled: false },
    ...init,
  };
  const view = render(<App config={config} openSignal={openSignal} shadowRoot={shadowRoot} portalContainer={portalContainer} />);
  return { view, portalContainer };
}

function tabIds(portalContainer: HTMLElement): string[] {
  return Array.from(portalContainer.querySelectorAll('[data-l4-tab]')).map((tab) => tab.getAttribute('data-l4-tab') ?? '');
}

describe('requested modules', () => {
  it('treats tabs [support, help] as a verbatim alias for modules', async () => {
    stubApi(session(['help', 'support', 'roadmap']));
    const viaTabs = renderOpen({ tabs: ['support', 'help'] });
    await screen.findByRole('tab', { name: 'My Support' });
    const tabsResult = tabIds(viaTabs.portalContainer);
    viaTabs.view.unmount();
    viaTabs.portalContainer.remove();

    const viaModules = renderOpen({ modules: ['support', 'help'] });
    await screen.findByRole('tab', { name: 'My Support' });

    expect(tabsResult).toEqual(['support', 'help']);
    expect(tabIds(viaModules.portalContainer)).toEqual(['support', 'help']);
    expect(normalizeConfig({ productKey: 'p', apiBase, getToken: () => 't', tabs: ['support', 'help'] }).tabs)
      .toEqual(normalizeConfig({ productKey: 'p', apiBase, getToken: () => 't', modules: ['support', 'help'] }).tabs);
  });

  it('prefers modules over tabs when a host passes both', async () => {
    stubApi(session(['help', 'support', 'roadmap']));
    const { portalContainer } = renderOpen({ modules: ['roadmap'], tabs: ['support', 'help'] });
    await screen.findByRole('tab', { name: 'Roadmap' });
    expect(tabIds(portalContainer)).toEqual(['roadmap']);
  });

  it('renders every granted module when the host requests none', async () => {
    stubApi(session(['help', 'support', 'roadmap']));
    const { portalContainer } = renderOpen();
    await screen.findByRole('tab', { name: 'My Support' });
    expect(tabIds(portalContainer)).toEqual(['help', 'support', 'roadmap']);
  });

  it.each([
    ['tabs: []', { tabs: [] }],
    ['modules: []', { modules: [] }],
    ['an invalid tabs list', { tabs: ['bogus'] as unknown as L4SupportInit['tabs'] }],
    ['a non-array tabs value', { tabs: 'support' as unknown as L4SupportInit['tabs'] }],
  ])('renders nothing for %s, never the default tabs', async (_label, init) => {
    const api = stubApi(session(['help', 'support', 'roadmap']));
    const { view, portalContainer } = renderOpen({ ...init, launcher: { enabled: true } });
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(view.container.querySelector('[data-l4-launcher]')).toBeNull();
    expect(portalContainer.querySelector('[data-l4-panel]')).toBeNull();
    expect(tabIds(portalContainer)).toEqual([]);
    expect(api.calls).toEqual([]);
  });
});

describe('session grants', () => {
  it('hides granted-but-not-requested and requested-but-not-granted modules', async () => {
    stubApi(session(['help', 'support']));
    const { portalContainer } = renderOpen({ modules: ['help', 'roadmap'] });
    await screen.findByRole('tab', { name: 'Help' });
    expect(tabIds(portalContainer)).toEqual(['help']);
  });

  it('ignores modules the widget does not know', async () => {
    stubApi(session(['help', 'billing']));
    const { portalContainer } = renderOpen();
    await screen.findByRole('tab', { name: 'Help' });
    expect(tabIds(portalContainer)).toEqual(['help']);
  });

  it('shows an empty panel, not the default tabs, when nothing requested is granted', async () => {
    stubApi(session([]));
    const { portalContainer } = renderOpen({ tabs: ['support', 'help'] });
    await waitFor(() => expect(portalContainer.querySelector('[data-l4-session-state="ready"]')).not.toBeNull());
    expect(tabIds(portalContainer)).toEqual([]);
    expect(portalContainer.querySelector('[role="tabpanel"]')).toBeNull();
  });

  it('fetches /session lazily on first open, once', async () => {
    const api = stubApi(session(['help']));
    const { view, portalContainer } = renderOpen({ tabs: ['help'], launcher: { enabled: true } }, 0);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(api.sessionCalls()).toBe(0);

    fireEvent.click(view.container.querySelector('[data-l4-launcher]') as HTMLElement);
    await screen.findByRole('tab', { name: 'Help' });
    fireEvent.click(portalContainer.querySelector('[data-l4-close-panel]') as HTMLElement);
    fireEvent.click(view.container.querySelector('[data-l4-launcher]') as HTMLElement);
    await screen.findByRole('tab', { name: 'Help' });
    expect(api.sessionCalls()).toBe(1);
  });

  it('refetches exactly once on a 401 and then renders the grant', async () => {
    const api = stubApi(json({ error: 'Unauthorized' }, 401), session(['support']));
    const { portalContainer } = renderOpen();
    await screen.findByRole('tab', { name: 'My Support' });
    expect(api.sessionCalls()).toBe(2);
    expect(api.calls.slice(0, 2)).toEqual([sessionUrl, sessionUrl]);
    expect(tabIds(portalContainer)).toEqual(['support']);
  });

  it('stops after one refetch when the 401 repeats, showing no tabs', async () => {
    const api = stubApi(json({ error: 'Unauthorized' }, 401));
    const { portalContainer } = renderOpen();
    await waitFor(() => expect(portalContainer.querySelector('[data-l4-session-state="unavailable"]')).not.toBeNull());
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(api.sessionCalls()).toBe(2);
    expect(tabIds(portalContainer)).toEqual([]);
  });

  it.each([
    ['a 503', () => json({ error: 'Service unavailable' }, 503)],
    ['a network failure', () => new TypeError('Failed to fetch')],
    ['a malformed payload', () => json({ contract_version: '0.2.0', modules: 'help' })],
  ])('shows the unavailable message and no tabs after %s, without retrying', async (_label, reply) => {
    const api = stubApi(reply());
    const { portalContainer } = renderOpen({ tabs: ['support', 'help'] });
    await waitFor(() => expect(portalContainer.querySelector('[data-l4-session-state="unavailable"]')).not.toBeNull());
    expect(portalContainer.textContent).toContain('Support is temporarily unavailable.');
    expect(tabIds(portalContainer)).toEqual([]);
    expect(api.sessionCalls()).toBe(1);
  });

  it('retries a failed session on the next open, not before', async () => {
    const api = stubApi(json({}, 503), session(['help']));
    const { view, portalContainer } = renderOpen({ tabs: ['help'], launcher: { enabled: true } }, 0);
    fireEvent.click(view.container.querySelector('[data-l4-launcher]') as HTMLElement);
    await waitFor(() => expect(portalContainer.querySelector('[data-l4-session-state="unavailable"]')).not.toBeNull());
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(api.sessionCalls()).toBe(1);

    fireEvent.click(portalContainer.querySelector('[data-l4-close-panel]') as HTMLElement);
    fireEvent.click(view.container.querySelector('[data-l4-launcher]') as HTMLElement);
    await screen.findByRole('tab', { name: 'Help' });
    expect(api.sessionCalls()).toBe(2);
  });

  it('logs, but still renders, on a contract major-version mismatch', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    stubApi(session(['help'], { contract_version: '1.0.0' }));
    renderOpen();
    await screen.findByRole('tab', { name: 'Help' });
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0][0])).toContain('1.0.0');
  });
});
