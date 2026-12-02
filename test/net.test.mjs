/** Server-frame parsing and login flow of ShowdownClient (no network: frames are fed directly). */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as esbuild from 'esbuild';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);

await esbuild.build({ entryPoints: ['src/net/showdown-client.ts'], bundle: true, platform: 'node', format: 'cjs', outfile: 'dist/net.cjs', logLevel: 'silent' });
const { ShowdownClient } = require('../dist/net.cjs');

function make() {
	const ev = { lines: [], reqs: [], sent: [], http: [] };
	const c = new ShowdownClient({
		challstr: x => (ev.challstr = x), user: (n, named) => (ev.user = [n, named]),
		battleStart: id => (ev.start = id), challenges: (f, t) => (ev.ch = [f, t]), battleLines: (id, l) => ev.lines.push(...l), request: (id, r) => ev.reqs.push(r),
	}, async (url, form) => { ev.http.push([url, form]); return form.act === 'getassertion' ? 'ASSERTION123' : ']{"actionsuccess":true,"assertion":"A2"}'; });
	c.send = m => ev.sent.push(m);
	return { c, ev };
}

test('challstr, updateuser, guest login', async () => {
	const { c, ev } = make();
	c.receive('|challstr|4|abcdef0123');
	assert.equal(ev.challstr, '4|abcdef0123');
	await c.login('Some Tester');
	assert.deepEqual(ev.http[0][1], { act: 'getassertion', userid: 'sometester', challstr: '4|abcdef0123' });
	assert.equal(ev.sent.pop(), '|/trn Some Tester,0,ASSERTION123');
	c.receive('|updateuser| Some Tester|1|1|{}');
	assert.deepEqual(ev.user, ['Some Tester', true]);
});

test('registered login posts to action.php and uses returned assertion', async () => {
	const { c, ev } = make();
	c.receive('|challstr|4|x');
	await c.login('Reg', 'pw');
	assert.equal(ev.http[0][1].act, 'login');
	assert.equal(ev.sent.pop(), '|/trn Reg,0,A2');
});

test('battle room frames: init, request extracted, other lines forwarded', () => {
	const { c, ev } = make();
	c.receive('>battle-gen9randombattle-123\n|init|battle\n|title|A vs. B\n|j|☆A');
	assert.equal(ev.start, 'battle-gen9randombattle-123');
	c.receive('>battle-gen9randombattle-123\n|request|{"rqid":3,"active":[{"moves":[]}],"side":{"id":"p1","pokemon":[]}}');
	assert.equal(ev.reqs[0].rqid, 3);
	c.receive('>battle-gen9randombattle-123\n|\n|t:|1\n|switch|p1a: Pikachu|Pikachu, L90, M|100/100');
	assert.ok(ev.lines.includes('|switch|p1a: Pikachu|Pikachu, L90, M|100/100'));
	assert.ok(!ev.lines.some(l => l.startsWith('|request|')));
});

test('choices and searching use the official command syntax', () => {
	const { c, ev } = make();
	c.searchBattle('gen9randombattle');
	c.choose('battle-x-1', 'move 1 terastallize', 7);
	assert.deepEqual(ev.sent, ['|/utm null', '|/search gen9randombattle', 'battle-x-1|/choose move 1 terastallize|7']);
});

test('challenges via PM (current server) and accept/reject commands', async () => {
	const { c, ev } = make();
	c.receive('|updateuser| Juanmi|1|1|{}');
	c.receive('|pm| Bob| Juanmi|/challenge gen9randombattle|gen9randombattle||Accept|Reject');
	assert.deepEqual(ev.ch[0], { bob: { name: 'Bob', format: 'gen9randombattle' } });
	c.receive('|pm| Bob| Juanmi|/challenge');
	assert.deepEqual(ev.ch[0], {});
	c.receive('|pm| Juanmi| Alice|/challenge gen9randomdoublesbattle|||');
	assert.deepEqual(ev.ch[1], { name: 'Alice', format: 'gen9randomdoublesbattle' });
	c.acceptChallenge('Bob'); c.challenge('Alice', 'gen9randombattle');
	assert.deepEqual(ev.sent.slice(-4), ['|/utm null', '|/accept Bob', '|/utm null', '|/challenge Alice, gen9randombattle']);
});
