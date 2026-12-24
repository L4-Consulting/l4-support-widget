import { describe, expect, it } from 'vitest';
import {
  isSessionResponse,
  SESSION_CONTRACT_VERSION,
  SESSION_RESPONSE_KEYS,
  SESSION_SUBJECT_KEYS,
  type SessionResponse,
} from '../src/api/types';
import { clientSessionFixture } from './fixtures/client-session';

// Compile-time half: typecheck fails if the fixture stops being assignable to the widget type.
const typed: SessionResponse = clientSessionFixture;

describe('GET /api/client/session contract drift', () => {
  it('has exactly the top-level keys the widget type declares', () => {
    expect(Object.keys(typed).sort()).toEqual(Object.keys(SESSION_RESPONSE_KEYS).sort());
  });

  it('has exactly the subject keys the widget type declares, all strings', () => {
    expect(Object.keys(clientSessionFixture.subject).sort()).toEqual(Object.keys(SESSION_SUBJECT_KEYS).sort());
    for (const value of Object.values(clientSessionFixture.subject)) expect(typeof value).toBe('string');
  });

  it('passes the runtime guard and matches the contract version the widget targets', () => {
    expect(isSessionResponse(clientSessionFixture)).toBe(true);
    expect(clientSessionFixture.contract_version).toBe(SESSION_CONTRACT_VERSION);
  });

  it('only names modules the widget knows how to render', () => {
    for (const module of clientSessionFixture.modules) expect(['help', 'support', 'roadmap']).toContain(module);
  });

  it('rejects payloads missing modules or capabilities', () => {
    expect(isSessionResponse({ ...clientSessionFixture, modules: undefined })).toBe(false);
    expect(isSessionResponse({ ...clientSessionFixture, capabilities: undefined })).toBe(false);
    expect(isSessionResponse({ ...clientSessionFixture, modules: 'help' })).toBe(false);
  });
});
