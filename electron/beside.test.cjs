const assert = require('node:assert/strict');
const { createBeside, isLocalCallAddress, parseDiscovery, parseSignal, cleanName, normalizeAddress, normalizeCode, broadcastAddress } = require('./beside.cjs');
const { besideDockAnchoredBounds, besideDockClampedPosition, besideDockInitialBounds, besideDockSize } = require('./besideDock.cjs');

assert.deepEqual(besideDockSize('rest'), { width: 320, height: 180 });
assert.deepEqual(besideDockSize('nope'), { width: 320, height: 180 });
assert.deepEqual(
  besideDockAnchoredBounds({ x: 100, y: 80, width: 240, height: 72 }, { width: 320, height: 180 }, { x: 0, y: 0, width: 800, height: 600 }),
  { x: 20, y: 0, width: 320, height: 180 },
);
assert.deepEqual(
  besideDockClampedPosition(-400, 900, 320, 180, { x: 0, y: 0, width: 800, height: 600 }),
  { x: -272, y: 552 },
);
assert.equal(besideDockInitialBounds({ x: 0, y: 0, width: 1280, height: 720 }, 72).width, 320);

assert.equal(isLocalCallAddress('192.168.1.20'), true);
assert.equal(isLocalCallAddress('10.0.0.2'), true);
assert.equal(isLocalCallAddress('172.16.5.5'), true);
assert.equal(isLocalCallAddress('172.31.255.9'), true);
assert.equal(isLocalCallAddress('169.254.1.1'), true);
assert.equal(isLocalCallAddress('8.8.8.8'), false);
assert.equal(isLocalCallAddress('1.1.1.1'), false);
assert.equal(isLocalCallAddress('127.0.0.1'), false);
assert.equal(isLocalCallAddress('127.0.0.1', { allowLoopback: true }), true);
assert.equal(isLocalCallAddress('example.com'), false);
assert.equal(isLocalCallAddress(''), false);

assert.equal(normalizeAddress('192.168.0.12'), '192.168.0.12');
assert.equal(normalizeAddress('ws://192.168.0.12:47222'), '192.168.0.12');
assert.equal(normalizeAddress('192.168.0.12:80'), null);
assert.equal(normalizeAddress('8.8.8.8'), '8.8.8.8');
assert.equal(broadcastAddress('192.168.1.20', '255.255.255.0'), '192.168.1.255');
assert.equal(broadcastAddress('10.1.2.3', '255.255.0.0'), '10.1.255.255');
assert.equal(normalizeCode('482 916'), '482916');
assert.equal(normalizeCode('48291'), '');
assert.equal(normalizeCode('12345678'), '');
assert.equal(cleanName('  Mayank\nGarg  '), 'MayankGarg');
assert.equal(cleanName('x'.repeat(40)).length, 32);

const self = '12345678-abcd-abcd-abcd-1234567890ab';
const packet = Buffer.from(JSON.stringify({
  m: 'beside1',
  id: 'abcdef12-3456-7890-abcd-ef1234567890',
  name: 'Priya',
  code: '482916',
  port: 47222,
}));
const peer = parseDiscovery(packet, { address: '192.168.1.8' }, self);
assert.equal(peer?.name, 'Priya');
assert.equal(peer?.code, '482916');
assert.equal(peer?.ip, '192.168.1.8');
const bare = Buffer.from(JSON.stringify({
  m: 'beside1',
  id: 'abcdef12-3456-7890-abcd-ef1234567890',
  name: 'Priya',
  port: 47222,
}));
assert.equal(parseDiscovery(bare, { address: '192.168.1.8' }, self), null);
assert.equal(parseDiscovery(packet, { address: '192.168.1.8' }, peer.id), null);
assert.equal(parseDiscovery(packet, { address: '8.8.8.8' }, self), null);
assert.equal(parseDiscovery(Buffer.from('{"m":"nope"}'), { address: '192.168.1.8' }, self), null);

assert.equal(parseSignal('{"t":"offer","sdp":"v=0\\r\\n"}')?.t, 'offer');
assert.equal(parseSignal('{"t":"offer","sdp":"not-sdp"}'), null);
assert.equal(parseSignal('{"t":"ice","c":{"candidate":"candidate:1 1 UDP 1 192.168.1.2 9 typ host","sdpMid":"0","sdpMLineIndex":0}}')?.t, 'ice');
assert.equal(parseSignal('{"t":"ring"}'), null);
assert.equal(parseSignal('{"t":"nope"}'), null);

function waitFor(list, predicate) {
  const found = list.find(predicate);
  if (found) return Promise.resolve(found);
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      clearInterval(poll);
      reject(new Error('timed out waiting for a Beside event'));
    }, 4000);
    const poll = setInterval(() => {
      const hit = list.find(predicate);
      if (!hit) return;
      clearInterval(poll);
      clearTimeout(timer);
      resolve(hit);
    }, 15);
  });
}

async function main() {
  const aEvents = [];
  const bEvents = [];
  const a = createBeside((event) => aEvents.push(event), {
    signalPort: 47622,
    discovery: false,
    allowLoopback: true,
    allowDialPort: true,
  });
  const b = createBeside((event) => bEvents.push(event), {
    signalPort: 47632,
    discovery: false,
    allowLoopback: true,
    allowDialPort: true,
  });
  try {
    const denied = await a.call({ address: '8.8.8.8' });
    assert.equal(denied.ok, false);

    const startedA = await a.start('Mayank');
    const startedB = await b.start('Priya');
    assert.equal(startedA.ok, true);
    assert.equal(startedB.ok, true);

    const own = await b.join(b.code());
    assert.equal(own.ok, false);
    assert.equal(a.remember({ id: b.id(), name: 'Priya', ip: '127.0.0.1', port: 47632, code: '246810' }).ok, true);
    const incoming = waitFor(bEvents, (event) => event.kind === 'phase' && event.phase === 'incoming');
    const ringing = waitFor(aEvents, (event) => event.kind === 'phase' && event.phase === 'ringing');
    const placed = await a.join('246810');
    assert.equal(placed.ok, true);
    assert.equal((await incoming).peerName, 'Mayank');
    assert.equal((await ringing).peerName, 'Priya');

    const readyWait = waitFor(aEvents, (event) => event.kind === 'signal' && event.message?.t === 'ready');
    assert.equal(b.send({ t: 'ready', name: 'Priya' }).ok, true);
    assert.equal((await readyWait).message.name, 'Priya');

    const offerWait = waitFor(bEvents, (event) => event.kind === 'signal' && event.message?.t === 'offer');
    assert.equal(a.send({ t: 'offer', sdp: 'v=0\r\n' }).ok, true);
    assert.equal((await offerWait).message.sdp.startsWith('v=0'), true);

    const closed = waitFor(bEvents, (event) => event.kind === 'closed' || event.message?.t === 'hangup');
    assert.equal(a.hangup().ok, true);
    await closed;

    const again = await b.start('Priya');
    assert.equal(again.ok, true);
    assert.equal(again.name, 'Priya');
  } finally {
    a.stop();
    b.stop();
  }
  console.log('beside checks passed');
  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
