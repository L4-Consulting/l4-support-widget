#!/usr/bin/env node
// Other-family approval (Jose, 2026-12-18, "Change the rule"; one approval, R62): a PR clears this
// gate when, at its exact head commit, an approval stands from at least ONE model family that did
// not build the PR. The status keeps its historical name "Two other-family approvals" because the
// ruleset's required status check pins that name. It replaces the ruleset's "extra approval for unattributed
// changes", which only a human could give, so a builder push no longer needs a human approval.
//
// Ported from agencyhub scripts/check-review-state.js (LANE_FAMILIES and its implementation-lane
// rule). Differences, all in the stricter direction:
// - only native PR reviews count; comment verdicts are not read;
// - every commit on the PR counts as authorship, merge commits included (agencyhub skips merges
//   it can prove are routine; here a bot's "Update branch" excludes that bot's family too).
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

// Login -> model family, copied from agencyhub LANE_FAMILIES. Fable is an Anthropic model, so it
// is Claude's family. Cursor has no fixed family (it can run Claude or GPT models), so it never
// counts. GLM is its own family (Jose, 2026-12-18; Sheldon runs DeepSeek, not GLM). The family
// names only need to be distinct: l4-jose-codex[bot] currently runs Gemini, and keeping it in the
// connector's openai family only means the two never count as two. A login that is not listed
// (Dependabot, anyone new) is an unknown family of its own and never counts; add it here, with its
// family, to make it count.
export const LOGIN_FAMILIES = Object.freeze({
  'l4-jose-codex[bot]': 'openai',
  'chatgpt-codex-connector[bot]': 'openai',
  'l4-jose-claude[bot]': 'anthropic',
  'l4-jose-fable[bot]': 'anthropic',
  'l4-jose-sheldon[bot]': 'sheldon-open-weights',
  'l4-jose-glm[bot]': 'zhipu-glm',
  'l4-jose-cursor[bot]': null,
  jalopez86: 'human',
});
export const REQUIRED_FAMILIES = 1;
export const STATUS_CONTEXT = 'Two other-family approvals';

// GitHub returns at most 250 commits for a PR; past that the builders cannot all be seen.
const COMMIT_LIST_CAP = 250;
const SHA_RE = /^[0-9a-f]{40}$/;
const TRAILER_RE = /^co-authored-by:\s*(.+?)\s*(?:<([^>]*)>)?\s*$/gim;
const TRAILER_FAMILY_HINTS = [
  ['openai', /(?:@openai\.com$|\b(?:codex|openai|gpt)\b)/i],
  ['anthropic', /(?:@anthropic\.com$|\b(?:claude|anthropic|opus|sonnet|haiku|fable)\b)/i],
  ['zhipu-glm', /(?:@(?:zhipuai\.cn|z\.ai)$|\b(?:glm|zhipu)\b)/i],
];

export function normalizeLogin(value) {
  return String(value || '').trim().toLowerCase();
}

export function familyOf(login) {
  const key = normalizeLogin(login);
  return Object.hasOwn(LOGIN_FAMILIES, key) ? LOGIN_FAMILIES[key] : null;
}

function trailerFamilies(message) {
  const families = new Set();
  for (const [, name, email = ''] of String(message || '').matchAll(TRAILER_RE)) {
    const login = email.match(/^(?:\d+\+)?([^@]+)@users\.noreply\.github\.com$/i)?.[1];
    for (const candidate of [name, login]) {
      const family = candidate ? familyOf(candidate) : null;
      if (family && family !== 'human') families.add(family);
    }
    for (const [family, hint] of TRAILER_FAMILY_HINTS) {
      if (hint.test(name) || hint.test(email)) families.add(family);
    }
  }
  return families;
}

// The families that built the PR: the opener's, plus, for every commit, the bot families of its
// author and committer logins and of its Co-authored-by trailers. Commit-derived families are bot
// families only, so a human "Update branch" never excludes Jose; Jose opening a PR does. Every
// signal can only add a family, so a wrong or forged one makes the gate stricter, never looser.
export function builderFamilies({ prAuthor, commits = [] }) {
  const families = new Set();
  const opener = familyOf(prAuthor);
  if (opener) families.add(opener);
  for (const item of commits) {
    for (const login of [item.author?.login, item.committer?.login]) {
      const family = familyOf(login);
      if (family && family !== 'human') families.add(family);
    }
    for (const family of trailerFamilies(item.commit?.message)) families.add(family);
  }
  return families;
}

// Each reviewer's latest APPROVED / CHANGES_REQUESTED / DISMISSED review decides; COMMENTED
// reviews do not replace it. An approval counts only at the exact head.
export function latestReviews(reviews = []) {
  const latest = new Map();
  const ordered = reviews
    .filter((review) => ['APPROVED', 'CHANGES_REQUESTED', 'DISMISSED'].includes(review.state))
    .sort((a, b) => (Date.parse(a.submitted_at) || 0) - (Date.parse(b.submitted_at) || 0)
      || (Number(a.id) || 0) - (Number(b.id) || 0));
  for (const review of ordered) latest.set(normalizeLogin(review.user?.login), review);
  return latest;
}

export function evaluateFamilies({ reviews = [], commits = [], prAuthor, headSha }) {
  const head = String(headSha || '').toLowerCase();
  if (!SHA_RE.test(head)) throw new Error('PR_HEAD_SHA must be a full 40-character commit SHA');
  if (commits.length >= COMMIT_LIST_CAP) {
    throw new Error(`PR has ${commits.length} commits; GitHub lists at most ${COMMIT_LIST_CAP}, so its builders cannot all be seen`);
  }
  const builders = builderFamilies({ prAuthor, commits });
  const approvals = [];
  const ignored = [];
  for (const [login, review] of latestReviews(reviews)) {
    if (review.state !== 'APPROVED' || String(review.commit_id || '').toLowerCase() !== head) continue;
    const family = familyOf(login);
    if (login === normalizeLogin(prAuthor)) ignored.push({ login, reason: 'PR author' });
    else if (!family) ignored.push({ login, reason: 'no known model family' });
    else if (builders.has(family)) ignored.push({ login, reason: `builder family ${family}` });
    else approvals.push({ login, family });
  }
  const families = [...new Set(approvals.map((approval) => approval.family))];
  return {
    ok: families.length >= REQUIRED_FAMILIES,
    head,
    builders: [...builders],
    approvals,
    families,
    ignored,
  };
}

export function verdictMessage(state) {
  const short = state.head.slice(0, 8);
  if (state.ok) return `Approved at ${short} by families ${state.families.join(', ')}`;
  return `Need approval from ${REQUIRED_FAMILIES} model family other than the builders`
    + ` (${state.builders.join(', ') || 'none known'}) at ${short}; found ${state.families.length}`
    + (state.families.length ? ` (${state.families.join(', ')})` : '');
}

function ghPaged(path) {
  const pages = JSON.parse(execFileSync('gh', ['api', path, '--paginate', '--slurp'], {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  }));
  return pages.flat();
}

function main() {
  const repo = process.env.REPO;
  const pr = process.env.PR;
  if (!repo || !/^\d+$/.test(String(pr || ''))) throw new Error('REPO and PR are required');
  const pull = JSON.parse(execFileSync('gh', ['api', `repos/${repo}/pulls/${pr}`], { encoding: 'utf8' }));
  const state = evaluateFamilies({
    reviews: ghPaged(`repos/${repo}/pulls/${pr}/reviews`),
    commits: ghPaged(`repos/${repo}/pulls/${pr}/commits`),
    prAuthor: pull.user?.login,
    headSha: process.env.PR_HEAD_SHA || pull.head?.sha,
  });
  for (const item of state.ignored) console.warn(`not counted: ${item.login} (${item.reason})`);
  console.log(verdictMessage(state));
  if (!state.ok) process.exitCode = 1;
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  try {
    main();
  } catch (error) {
    console.error(`::error::${error.message}`);
    process.exitCode = 2;
  }
}
