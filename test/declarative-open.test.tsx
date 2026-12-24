import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, waitFor, within } from '@testing-library/react';
import { ELEMENT_NAME, registerElement } from '../src/element';
import { setTokenProvider } from '../src/public-api';
import { clientSessionFixture } from './fixtures/client-session';

const apiBase = 'https://api.example.test';
const sessionUrl = `${apiBase}/api/client/session`;

afterEach(() => {
  document.body.innerHTML = '';
  vi.unstubAllGlobals();
});

function json(body: unknown): Response {
  return new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });
}

function stubApi() {
  const calls: string[] = [];
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    calls.push(url);
    return url === sessionUrl ? json(clientSessionFixture) : json({ cases: [] });
  }));
  return { sessionCalls: () => calls.filter((url) => url === sessionUrl).length };
}

type WidgetElement = HTMLElement & { open: () => void };

function mount(): WidgetElement {
  registerElement();
  const el = document.createElement(ELEMENT_NAME) as WidgetElement;
  el.setAttribute('product-key', 'civickit');
  el.setAttribute('api-base', apiBase);
  document.body.appendChild(el);
  return el;
}

function portal(el: HTMLElement): HTMLElement {
  return el.shadowRoot?.querySelector('[data-l4-portal-root]') as HTMLElement;
}

describe('declarative open() with unchanged attributes', () => {
  it('keeps the session, the tabs and unsent form state', async () => {
    setTokenProvider(() => 'tok');
    const api = stubApi();
    const el = mount();

    act(() => el.open());
    const panel = within(portal(el));
    fireEvent.click(await panel.findByRole('button', { name: '+ New' }));
    fireEvent.change(panel.getByLabelText('Subject'), { target: { value: 'Draft subject' } });

    act(() => el.open());
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
    });

    expect(api.sessionCalls()).toBe(1);
    expect(panel.getAllByRole('tab')).toHaveLength(3);
    expect((panel.getByLabelText('Subject') as HTMLInputElement).value).toBe('Draft subject');
  });

  it('drops the session when an attribute changes', async () => {
    setTokenProvider(() => 'tok');
    const api = stubApi();
    const el = mount();

    act(() => el.open());
    await within(portal(el)).findByRole('tab', { name: 'My Support' });
    act(() => el.setAttribute('product-label', 'CivicKit'));
    act(() => el.open());
    await waitFor(() => expect(api.sessionCalls()).toBe(2));
  });

  it('drops the session when the host sets a new token provider', async () => {
    setTokenProvider(() => 'tok');
    const api = stubApi();
    const el = mount();

    act(() => el.open());
    await within(portal(el)).findByRole('tab', { name: 'My Support' });
    setTokenProvider(() => 'tok-2');
    act(() => el.open());
    await waitFor(() => expect(api.sessionCalls()).toBe(2));
  });
});
