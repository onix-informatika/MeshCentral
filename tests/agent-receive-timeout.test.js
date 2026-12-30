'use strict';

const assert = require('node:assert/strict');
const net = require('node:net');
const test = require('node:test');
const { setTimeout: delay } = require('node:timers/promises');
const { startReceiveTimeout } = require('../meshagent.js');

const TIMEOUT = 400;

// Server side of a real TCP connection that sends a ping every 50 ms, like agentPing does.
async function connect(t, onAgentData) {
    const server = net.createServer();
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const accepted = new Promise(resolve => server.once('connection', resolve));
    const agent = net.connect(server.address().port, '127.0.0.1');
    const socket = await accepted;
    socket.on('error', () => { });
    agent.on('error', () => { });
    socket.resume();
    agent.on('data', () => onAgentData(agent));
    const ping = setInterval(() => { if (!socket.destroyed) socket.write('{"action":"ping"}'); }, 50);
    t.after(() => { clearInterval(ping); agent.destroy(); socket.destroy(); server.close(); });
    return { agent, socket };
}

test('an agent that never answers our pings times out once', async t => {
    const { socket } = await connect(t, () => { });
    let timeouts = 0;
    startReceiveTimeout(socket, TIMEOUT, () => timeouts++);
    await delay(TIMEOUT / 2);
    assert.equal(timeouts, 0);
    await delay(TIMEOUT * 3);
    assert.equal(timeouts, 1);
});

test('an agent that answers stays connected, and times out after it hangs', async t => {
    let hung = false, timeouts = 0;
    const { socket } = await connect(t, agent => { if (!hung) agent.write('{"action":"pong"}'); });
    startReceiveTimeout(socket, TIMEOUT, () => timeouts++);
    await delay(TIMEOUT * 3);
    assert.equal(timeouts, 0);
    hung = true;
    await delay(TIMEOUT * 3);
    assert.equal(timeouts, 1);
});

test('a closed connection does not time out', async t => {
    const { agent, socket } = await connect(t, () => { });
    let timeouts = 0;
    startReceiveTimeout(socket, TIMEOUT, () => timeouts++);
    agent.destroy();
    await delay(TIMEOUT * 3);
    assert.equal(timeouts, 0);
});
