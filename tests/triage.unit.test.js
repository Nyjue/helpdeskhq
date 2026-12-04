// Unit tests for the triage strategies and the fallback logic (Strategy pattern).
// No network calls: the AI strategy gets a fake fetch.

const { keywordStrategy, createAiStrategy, createTriageService } = require('../server/services/triageService');
const { validateTicketUpdate } = require('../server/services/ticketService');

const quietLogger = { warn: () => {} };

describe('keywordStrategy', () => {
  test.each([
    ['Wi-Fi keeps dropping', 'The internet disconnects every hour', 'Network', 'Medium'],
    ['Laptop will not turn on', 'Black screen', 'Hardware', 'High'],
    ['Outlook crash', 'Outlook shows an error on startup', 'Software', 'Medium'],
    ['VPN outage', 'The VPN is down for everyone', 'Network', 'Critical'],
    ['Question about monitors', 'No rush, can I get a second monitor?', 'Hardware', 'Low'],
    ['Hello', 'Something odd happened', 'Other', 'Medium'],
  ])('"%s" -> %s / %s', async (title, description, category, priority) => {
    expect(await keywordStrategy.suggest({ title, description })).toEqual({ category, priority });
  });
});

describe('createAiStrategy', () => {
  const reply = (text, ok = true) => async () => ({
    ok,
    status: ok ? 200 : 500,
    json: async () => ({ content: [{ text }] }),
  });

  test('returns the model suggestion when it is valid', async () => {
    const ai = createAiStrategy({ apiKey: 'k', fetchImpl: reply('{"category":"Network","priority":"High"}') });
    expect(await ai.suggest({ title: 'x' })).toEqual({ category: 'Network', priority: 'High' });
  });

  test('rejects values the app does not know', async () => {
    const ai = createAiStrategy({ apiKey: 'k', fetchImpl: reply('{"category":"Plumbing","priority":"High"}') });
    await expect(ai.suggest({ title: 'x' })).rejects.toThrow();
  });

  test('throws when the API errors', async () => {
    const ai = createAiStrategy({ apiKey: 'k', fetchImpl: reply('', false) });
    await expect(ai.suggest({ title: 'x' })).rejects.toThrow('500');
  });
});

describe('createTriageService (strategy + fallback)', () => {
  test('uses the primary strategy when it works', async () => {
    const primary = { name: 'fake-ai', suggest: async () => ({ category: 'Software', priority: 'Low' }) };
    const service = createTriageService({ primary, logger: quietLogger });
    expect(await service.triage({ title: 'x' })).toEqual({ category: 'Software', priority: 'Low', source: 'fake-ai' });
  });

  test('falls back to keywords when the primary fails', async () => {
    const primary = { name: 'fake-ai', suggest: async () => { throw new Error('boom'); } };
    const service = createTriageService({ primary, logger: quietLogger });
    const result = await service.triage({ title: 'printer jammed' });
    expect(result).toEqual({ category: 'Hardware', priority: 'Medium', source: 'keyword' });
  });

  test('uses keywords when no primary is configured', async () => {
    const service = createTriageService({});
    expect((await service.triage({ title: 'vpn' })).source).toBe('keyword');
  });
});

describe('validateTicketUpdate', () => {
  test('accepts a valid status', () => {
    expect(validateTicketUpdate({ status: 'Resolved' })).toEqual({ errors: {}, value: { status: 'Resolved' } });
  });
  test('accepts null to unassign', () => {
    expect(validateTicketUpdate({ assigneeId: null }).value).toEqual({ assigneeId: null });
  });
  test('rejects a bad status and a bad assignee', () => {
    const { errors } = validateTicketUpdate({ status: 'Nope', assigneeId: 'abc' });
    expect(Object.keys(errors).sort()).toEqual(['assigneeId', 'status']);
  });
  test('rejects an empty update', () => {
    expect(validateTicketUpdate({}).errors.status).toBeDefined();
  });
});
