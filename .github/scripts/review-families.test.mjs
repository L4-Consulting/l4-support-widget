import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  builderFamilies,
  evaluateFamilies,
  familyOf,
  latestReviews,
  verdictMessage,
} from './review-families.mjs';

const HEAD = 'a'.repeat(40);
const OLD = 'b'.repeat(40);
const CODEX = 'l4-jose-codex[bot]';
const CLAUDE = 'l4-jose-claude[bot]';
const FABLE = 'l4-jose-fable[bot]';
const SHELDON = 'l4-jose-sheldon[bot]';
const CURSOR = 'l4-jose-cursor[bot]';
const GLM = 'l4-jose-glm[bot]';
const JOSE = 'jalopez86';

let nextId = 1;
const review = (login, state = 'APPROVED', commit = HEAD) => {
  const id = nextId++;
  return {
    id,
    user: { login },
    state,
    commit_id: commit,
    submitted_at: new Date(Date.UTC(2026, 11, 18, 0, 0, id)).toISOString(),
  };
};
const commit = (login, message = 'change') => ({
  author: { login },
  committer: { login },
  commit: { message },
});
const sheldonPush = [commit(SHELDON)];

test('a Sheldon push clears with Codex plus Claude at the exact head, no human', () => {
  const state = evaluateFamilies({
    reviews: [review(CODEX), review(CLAUDE)],
    commits: sheldonPush,
    prAuthor: SHELDON,
    headSha: HEAD,
  });
  assert.equal(state.ok, true);
  assert.deepEqual(state.families.sort(), ['anthropic', 'openai']);
  assert.match(verdictMessage(state), /^Approved at aaaaaaaa by families/);
});

test('one other family clears; two identities of it (Claude and Fable) count once', () => {
  const state = evaluateFamilies({
    reviews: [review(CLAUDE), review(FABLE)],
    commits: sheldonPush,
    prAuthor: SHELDON,
    headSha: HEAD,
  });
  assert.equal(state.ok, true);
  assert.deepEqual(state.families, ['anthropic']);
});

test('no approval does not clear, and the message says one family is needed', () => {
  const state = evaluateFamilies({ reviews: [], commits: sheldonPush, prAuthor: SHELDON, headSha: HEAD });
  assert.equal(state.ok, false);
  assert.match(verdictMessage(state), /^Need approval from 1 model family other than the builders \(sheldon-open-weights\) at aaaaaaaa; found 0$/);
});

test('the builder family never counts: Sheldon approving its own push', () => {
  const state = evaluateFamilies({
    reviews: [review(SHELDON)],
    commits: sheldonPush,
    prAuthor: JOSE,
    headSha: HEAD,
  });
  assert.equal(state.ok, false);
  assert.deepEqual(state.ignored.map((item) => item.reason), ['builder family sheldon-open-weights']);
});

test('the Codex connector alias is the Codex family, so it is excluded when Codex built the PR', () => {
  assert.equal(familyOf('chatgpt-codex-connector[bot]'), 'openai');
  const state = evaluateFamilies({
    reviews: [review('chatgpt-codex-connector[bot]')],
    commits: [commit(CODEX)],
    prAuthor: CODEX,
    headSha: HEAD,
  });
  assert.equal(state.ok, false);
  assert.deepEqual(state.ignored.map((item) => item.reason), ['builder family openai']);
});

test('Cursor and unmapped logins do not count', () => {
  assert.equal(familyOf(CURSOR), null);
  assert.equal(familyOf('dependabot[bot]'), null);
  const state = evaluateFamilies({
    reviews: [review(CURSOR), review('someone-new')],
    commits: sheldonPush,
    prAuthor: SHELDON,
    headSha: HEAD,
  });
  assert.equal(state.ok, false);
  assert.deepEqual(state.ignored.map((item) => item.reason), ['no known model family', 'no known model family']);
});

test('GLM is its own family: Codex plus GLM clears a Sheldon push with Claude trailers opened by Jose', () => {
  assert.equal(familyOf(GLM), 'zhipu-glm');
  const state = evaluateFamilies({
    reviews: [review(CODEX), review(GLM), review(SHELDON), review(CLAUDE)],
    commits: [commit(SHELDON, 'fix\n\nCo-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>')],
    prAuthor: JOSE,
    headSha: HEAD,
  });
  assert.equal(state.ok, true);
  assert.deepEqual(state.families.sort(), ['openai', 'zhipu-glm']);
});

test('a GLM-built PR does not count the GLM approval', () => {
  const state = evaluateFamilies({
    reviews: [review(GLM)],
    commits: [commit(SHELDON, 'fix\n\nCo-authored-by: GLM-5 <noreply@z.ai>')],
    prAuthor: SHELDON,
    headSha: HEAD,
  });
  assert.equal(state.ok, false);
  assert.deepEqual(state.families, []);
});

test('an approval at an older head does not count', () => {
  const state = evaluateFamilies({
    reviews: [review(CLAUDE, 'APPROVED', OLD)],
    commits: sheldonPush,
    prAuthor: SHELDON,
    headSha: HEAD,
  });
  assert.equal(state.ok, false);
});

test('a later CHANGES_REQUESTED or DISMISSED replaces an approval; a later COMMENTED does not', () => {
  const reviews = [review(CODEX), review(CODEX, 'CHANGES_REQUESTED')];
  assert.equal(evaluateFamilies({ reviews, commits: sheldonPush, prAuthor: SHELDON, headSha: HEAD }).ok, false);
  const dismissed = [review(CLAUDE), review(CLAUDE, 'DISMISSED')];
  assert.equal(evaluateFamilies({ reviews: dismissed, commits: sheldonPush, prAuthor: SHELDON, headSha: HEAD }).ok, false);
  const commented = [review(CLAUDE), review(CLAUDE, 'COMMENTED')];
  assert.equal(evaluateFamilies({ reviews: commented, commits: sheldonPush, prAuthor: SHELDON, headSha: HEAD }).ok, true);
  const reapproved = [review(CODEX, 'CHANGES_REQUESTED'), review(CODEX)];
  assert.equal(evaluateFamilies({ reviews: reapproved, commits: sheldonPush, prAuthor: SHELDON, headSha: HEAD }).ok, true);
});

test('latest review is chosen by time, not by list order', () => {
  const approve = review(CODEX);
  const block = review(CODEX, 'CHANGES_REQUESTED');
  assert.equal(latestReviews([block, approve]).get(CODEX).state, 'CHANGES_REQUESTED');
});

test('the human family counts as an independent family, but not when the human opened the PR', () => {
  const byBot = evaluateFamilies({
    reviews: [review(CODEX), review(JOSE)],
    commits: [commit('dependabot[bot]'), commit(SHELDON)],
    prAuthor: 'dependabot[bot]',
    headSha: HEAD,
  });
  assert.equal(byBot.ok, true);
  const byJose = evaluateFamilies({
    reviews: [review(JOSE)],
    commits: sheldonPush,
    prAuthor: JOSE,
    headSha: HEAD,
  });
  assert.equal(byJose.ok, false);
});

test('a human commit does not exclude the human family; bot commits and trailers add builders', () => {
  assert.deepEqual([...builderFamilies({ prAuthor: 'dependabot[bot]', commits: [commit(JOSE)] })], []);
  const families = builderFamilies({
    prAuthor: SHELDON,
    commits: [
      commit(SHELDON, 'fix\n\nCo-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>'),
      commit('web-flow', 'merge\n\nCo-authored-by: l4-jose-codex[bot] <123+l4-jose-codex[bot]@users.noreply.github.com>'),
    ],
  });
  assert.deepEqual([...families].sort(), ['anthropic', 'openai', 'sheldon-open-weights']);
});

test('a Claude co-authored Sheldon push needs a family other than Sheldon and Anthropic', () => {
  const commits = [commit(SHELDON, 'fix\n\nCo-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>')];
  const claudeOnly = evaluateFamilies({ reviews: [review(CLAUDE)], commits, prAuthor: SHELDON, headSha: HEAD });
  assert.equal(claudeOnly.ok, false);
  const withCodex = evaluateFamilies({ reviews: [review(CODEX), review(CLAUDE)], commits, prAuthor: SHELDON, headSha: HEAD });
  assert.equal(withCodex.ok, true);
  assert.deepEqual(withCodex.families, ['openai']);
});

test('logins are matched case-insensitively', () => {
  const state = evaluateFamilies({
    reviews: [review('L4-Jose-Codex[bot]'), review('L4-JOSE-CLAUDE[BOT]')],
    commits: sheldonPush,
    prAuthor: SHELDON,
    headSha: HEAD.toUpperCase(),
  });
  assert.equal(state.ok, true);
});

test('fails closed on a bad head SHA or a commit list at the GitHub cap', () => {
  assert.throws(() => evaluateFamilies({ reviews: [], commits: [], prAuthor: SHELDON, headSha: 'abc' }), /40-character/);
  const many = Array.from({ length: 250 }, () => commit(SHELDON));
  assert.throws(() => evaluateFamilies({ reviews: [], commits: many, prAuthor: SHELDON, headSha: HEAD }), /at most 250/);
});
