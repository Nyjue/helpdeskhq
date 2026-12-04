// AI triage: suggests a category and urgency for a new ticket.
//
// Design pattern: STRATEGY.
// Every triage strategy has the same shape: an object with a name and an async
// suggest({ title, description }) that returns { category, priority }.
// The rest of the app only calls triage(), so it never knows or cares which
// strategy did the work. That lets us:
//   - use a real AI model when an API key is configured,
//   - fall back to the keyword strategy when there is no key or the AI call fails,
//   - swap in a fake strategy in tests without calling any outside service.

const { CATEGORIES, PRIORITIES } = require('../constants');

// ---------- Strategy 1: keyword rules (always available, no API key) ----------

const CATEGORY_KEYWORDS = {
  'Account Access': ['password', 'login', 'log in', 'locked out', 'locked', 'mfa', '2fa', 'account', 'sign in', 'access denied'],
  Network: ['wifi', 'wi-fi', 'internet', 'network', 'vpn', 'ethernet', 'connection', 'offline', 'dns'],
  Hardware: ['laptop', 'monitor', 'keyboard', 'mouse', 'printer', 'screen', 'battery', 'power', 'headset', 'dock'],
  Software: ['install', 'update', 'crash', 'error', 'excel', 'outlook', 'teams', 'app', 'software', 'license'],
};

const PRIORITY_KEYWORDS = {
  Critical: ['outage', 'everyone', 'whole office', 'all users', 'security', 'breach', 'virus', 'ransomware', 'down'],
  High: ['urgent', 'asap', 'cannot work', "can't work", 'deadline', 'locked out', 'not working', 'will not turn on'],
  Low: ['when you can', 'no rush', 'minor', 'question', 'request', 'cosmetic'],
};

// Whole-word matching, so "app" does not match inside "happened".
const escape = (w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
function countMatches(text, words) {
  return words.filter((w) => new RegExp(`\\b${escape(w)}\\b`).test(text)).length;
}

const keywordStrategy = {
  name: 'keyword',
  async suggest({ title = '', description = '' }) {
    const text = `${title} ${description}`.toLowerCase();

    // Pick the category with the most keyword hits; "Other" if nothing matches.
    let category = 'Other';
    let best = 0;
    for (const [name, words] of Object.entries(CATEGORY_KEYWORDS)) {
      const hits = countMatches(text, words);
      if (hits > best) {
        best = hits;
        category = name;
      }
    }

    // Check urgency from most to least severe; default to Medium.
    let priority = 'Medium';
    for (const level of ['Critical', 'High', 'Low']) {
      if (countMatches(text, PRIORITY_KEYWORDS[level]) > 0) {
        priority = level;
        break;
      }
    }

    return { category, priority };
  },
};

// ---------- Strategy 2: AI model (used only when AI_API_KEY is set) ----------

function createAiStrategy({ apiKey, model = 'claude-haiku-4-5', fetchImpl = fetch }) {
  return {
    name: 'ai',
    async suggest({ title = '', description = '' }) {
      const prompt =
        'You triage IT help desk tickets. Reply with JSON only, like ' +
        '{"category":"Network","priority":"High"}.\n' +
        `category must be one of: ${CATEGORIES.join(', ')}.\n` +
        `priority must be one of: ${PRIORITIES.join(', ')}.\n\n` +
        `Title: ${title}\nDescription: ${description}`;

      const res = await fetchImpl('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-api-key': apiKey,
          'anthropic-version': '2023-06-01',
        },
        body: JSON.stringify({ model, max_tokens: 100, messages: [{ role: 'user', content: prompt }] }),
      });
      if (!res.ok) throw new Error(`AI request failed with status ${res.status}`);

      const data = await res.json();
      const text = data.content?.[0]?.text || '';
      const parsed = JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1));

      // Never trust the model blindly: only accept values the app knows about.
      if (!CATEGORIES.includes(parsed.category) || !PRIORITIES.includes(parsed.priority)) {
        throw new Error('AI returned an unknown category or priority');
      }
      return { category: parsed.category, priority: parsed.priority };
    },
  };
}

// ---------- the context: picks a strategy and falls back safely ----------

function createTriageService({ primary, fallback = keywordStrategy, logger = console } = {}) {
  return {
    async triage(input) {
      if (primary) {
        try {
          const result = await primary.suggest(input);
          return { ...result, source: primary.name };
        } catch (err) {
          // AI is a nice-to-have: if it fails, the user still gets a suggestion.
          logger.warn(`Triage strategy "${primary.name}" failed, using "${fallback.name}":`, err.message);
        }
      }
      const result = await fallback.suggest(input);
      return { ...result, source: fallback.name };
    },
  };
}

// The app's default: AI when a key is configured, keywords otherwise.
const defaultService = createTriageService({
  primary: process.env.AI_API_KEY ? createAiStrategy({ apiKey: process.env.AI_API_KEY }) : null,
});

module.exports = {
  keywordStrategy,
  createAiStrategy,
  createTriageService,
  triage: (input) => defaultService.triage(input),
};
