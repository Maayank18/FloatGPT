import assert from 'node:assert/strict';
import { cleanInstall, combineCounts, summarizeUserAgent } from '../playground/client/api/_installStore.mjs';
import { ADMIN_EMAIL, isAdminEmail, verifyAdminAccount } from '../playground/client/api/_admin.mjs';

const base = combineCounts();
assert.equal(base.win, 29, 'two button downloads sit on top of the earlier 27');
assert.equal(base.previousWin, 29, 'the included total is 29');
assert.equal(base.recordedWin, 0, 'no new click is stored yet');

const afterClick = combineCounts({}, { win: 1 });
assert.equal(afterClick.win, 30, 'one Download click adds one');
assert.equal(combineCounts({ win: 5 }, {}).win, 29, 'opening the app does not change the download number');

// Telemetry enrichment checks
assert.equal(summarizeUserAgent('Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/130.0.0.0 Edg/130.0.0.0'), 'Windows · Edge');
assert.equal(summarizeUserAgent('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/17.0 Safari/605.1.15'), 'macOS · Safari');
assert.equal(cleanInstall({ installId: 'abcd1234-ef56-7890', platform: 'win', version: '2.3.4', mode: 'source' })?.mode, 'source');
assert.equal(cleanInstall({ installId: 'abcd1234-ef56-7890', platform: 'win', version: '2.3.4', mode: 'evil' })?.mode, 'packaged');

// Admin email authorization checks
assert.equal(ADMIN_EMAIL, 'gargmayank1805@gmail.com');
assert.equal(isAdminEmail('gargmayank1805@gmail.com'), true);
assert.equal(isAdminEmail('  GargMayank1805@gmail.com '), true);
assert.equal(isAdminEmail('other@gmail.com'), false);
assert.equal(isAdminEmail('gargmayank1805@gmail.com.evil.com'), false);
assert.equal(isAdminEmail(''), false);

const unauth = await verifyAdminAccount({ headers: {} });
assert.equal(unauth.ok, false);
assert.equal(unauth.status, 401);

console.log('download count & admin security tests passed');
