import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';
import { BluetoothCube } from '../src/bluetooth.js';
import { ganState, solved } from '../src/cube.js';

// Bundle the patched browser entry so its CommonJS AES dependency loads as it does in the app.
const [{ output: [{ code }] }] = await build({
  configFile: false,
  logLevel: 'silent',
  build: {
    write: false,
    minify: false,
    target: 'esnext',
    lib: { entry: fileURLToPath(import.meta.resolve('gan-web-bluetooth')), formats: ['es'], fileName: 'gan' },
  },
});
const { connectGanCube } = await import(`data:text/javascript;base64,${Buffer.from(code).toString('base64')}`);

async function connectCube(t, adapter = {}) {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  Object.defineProperty(navigator, 'bluetooth', { value: adapter, configurable: true });
  t.after(() => { delete navigator.bluetooth; });
  const device = Object.assign(new EventTarget(), { name: 'GAN i4', id: 'paired', state: solved.clone().move('B R U'), serial: 24, acceptsReset: true });
  const selections = [];
  const commands = [];
  let emit;
  const connection = {
    events$: { subscribe(handler) { emit = handler; return { unsubscribe() { emit = undefined; } }; } },
    async sendCubeCommand({ type }) {
      commands.push(type);
      if (type === 'REQUEST_RESET' && device.acceptsReset) device.state = solved.clone();
      if (type === 'REQUEST_FACELETS') emit({ type: 'FACELETS', facelets: device.state.asString(), serial: device.serial });
    },
    async disconnect() {},
  };
  const cube = new BluetoothCube(async (address, permitted) => {
    selections.push(permitted);
    await address(permitted ?? device);
    return connection;
  }, {
    sync(state) { device.displayed = state.clone(); },
    turn(move) { device.displayed.move(move); },
    change() {}, disconnect() {}, error() {}, async addressStore() {},
  });
  await cube.connect();
  t.after(() => cube.disconnect());
  const turn = move => {
    device.state.move(move);
    emit({ type: 'MOVE', move, serial: ++device.serial });
  };
  return { cube, device, commands, turn, selections, drop: () => emit({ type: 'DISCONNECT' }) };
}

function fakeGanGatt() {
  const device = Object.assign(new EventTarget(), { name: 'GAN i4' });
  const notifications = Object.assign(new EventTarget(), {
    async startNotifications() {},
    stopNotifications() { return new Promise(() => {}); },
  });
  device.gatt = {
    connected: false,
    async connect() { this.connected = true; return this; },
    disconnect() { this.connected = false; },
    async getPrimaryServices() {
      return [{ uuid: '00000010-0000-fff7-fff6-fff5fff4fff0', async getCharacteristic() { return notifications; } }];
    },
  };
  return device;
}

const ganAddress = async () => 'AA:BB:CC:DD:EE:FF';

test('GAN teardown releases GATT even if stopping notifications would hang', async () => {
  const device = fakeGanGatt();
  const conn = await connectGanCube(ganAddress, device);
  const states = [];
  conn.events$.subscribe(event => states.push([event.type, device.gatt.connected]));
  const closing = conn.disconnect();
  assert.equal(device.gatt.connected, false);
  await closing;
  assert.deepEqual(states, [['DISCONNECT', false]]);
  const reopened = await connectGanCube(ganAddress, device);
  assert.equal(device.gatt.connected, true);
  await reopened.disconnect();
});

test('a stuck native GATT connect expires and its late result cannot disturb a retry', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const device = fakeGanGatt();
  const normalConnect = device.gatt.connect;
  const normalServices = device.gatt.getPrimaryServices;
  let finishFirst, serviceReads = 0;
  device.gatt.connect = () => new Promise(resolve => { finishFirst = resolve; });
  device.gatt.getPrimaryServices = async () => { serviceReads++; return normalServices(); };
  const pending = connectGanCube(ganAddress, device);
  await new Promise(resolve => setImmediate(resolve));
  t.mock.timers.tick(12_000);
  await assert.rejects(pending, { name: 'NetworkError', message: 'Bluetooth setup timed out.' });
  device.gatt.connect = normalConnect;
  const reopened = await connectGanCube(ganAddress, device);
  finishFirst(device.gatt);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(serviceReads, 1);
  assert.equal(device.gatt.connected, true);
  await reopened.disconnect();
});

test('sync reads the GAN, solved calibration corrects its baseline, and turns stay aligned', async t => {
  const { cube, device, commands, turn } = await connectCube(t);
  assert.equal((await cube.resync()).isSolved(), false);
  assert.equal(commands.includes('REQUEST_RESET'), false);
  assert.equal((await cube.resync({ resetToSolved: true })).isSolved(), true);
  assert.deepEqual(commands.slice(-2), ['REQUEST_RESET', 'REQUEST_FACELETS']);
  assert.equal(device.displayed.isSolved(), true);
  for (const move of ['R', 'D', "F'", 'U', 'L', 'B']) {
    turn(move);
    assert.equal(device.displayed.asString(), ganState(device.state.asString()).asString());
  }
  assert.equal((await cube.resync()).asString(), device.displayed.asString());
});

test('calibration requires the GAN to report solved and permits a retry', async t => {
  const { cube, device } = await connectCube(t);
  device.acceptsReset = false;
  const calibration = cube.resync({ resetToSolved: true });
  await new Promise(resolve => setImmediate(resolve));
  t.mock.timers.tick(6000);
  await assert.rejects(calibration, /did not confirm a solved state/);
  assert.equal(device.displayed.isSolved(), false);
  device.acceptsReset = true;
  assert.equal((await cube.resync({ resetToSolved: true })).isSolved(), true);
});

test('each physical turn starts a new 15-minute idle timeout', async t => {
  const { cube, turn } = await connectCube(t);
  t.mock.timers.tick(14 * 60_000);
  assert.equal(cube.status, 'connected');
  turn('F');
  t.mock.timers.tick(15 * 60_000 - 1);
  assert.equal(cube.status, 'connected');
  t.mock.timers.tick(1);
  assert.equal(cube.status, 'disconnected');
});

test('a tab can reconnect directly without getDevices, and can explicitly open the picker', async t => {
  const { cube, device, selections, drop } = await connectCube(t);
  drop();
  await cube.connect();
  assert.deepEqual(selections, [undefined, device]);
  await cube.disconnect();
  await cube.connect({ pick: true });
  assert.equal(selections[2], undefined);
  assert.equal(cube.status, 'connected');
});

test('wake after an idle night reconnects once, while a manual disconnect stays disconnected', async t => {
  const adapter = {};
  const { cube, device, selections, drop } = await connectCube(t, adapter);
  const other = { name: 'GAN i4', id: 'other' };
  adapter.getDevices = async () => [other, device];
  let signal;
  device.watchAdvertisements = async options => { signal = options.signal; };
  drop();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(signal.aborted, false);
  const advertise = () => device.dispatchEvent(new Event('advertisementreceived'));
  advertise();
  advertise();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(signal.aborted, true);
  assert.deepEqual(selections, [undefined, device]);
  assert.equal(cube.status, 'connected');
  t.mock.timers.tick(15 * 60_000);
  await new Promise(resolve => setImmediate(resolve));
  // The cube can keep advertising for a while after its GATT connection closes.
  advertise();
  for (let i = 0; i < 12; i++) {
    t.mock.timers.tick(5000);
    advertise();
  }
  assert.equal(cube.status, 'disconnected');
  assert.equal(selections.length, 2);
  t.mock.timers.tick(8 * 60 * 60_000);
  assert.equal(selections.length, 2);
  advertise();
  advertise();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(cube.status, 'connected');
  assert.deepEqual(selections, [undefined, device, device]);
  await cube.disconnect();
  t.mock.timers.tick(8 * 60 * 60_000);
  advertise();
  assert.equal(selections.length, 3);
});

test('a denied advertisement watch leaves manual reconnect available, and revoked permission releases the cache', async t => {
  const adapter = {};
  const { cube, device, selections, drop } = await connectCube(t, adapter);
  adapter.getDevices = async () => [device];
  device.watchAdvertisements = async () => { throw new Error('unavailable'); };
  drop();
  await new Promise(resolve => setImmediate(resolve));
  device.dispatchEvent(new Event('advertisementreceived'));
  assert.equal(selections.length, 1);
  await cube.connect();
  assert.equal(selections[1], device);
  adapter.getDevices = async () => [];
  await cube.disconnect();
  assert.equal(cube.cachedDevice, undefined);
});

test('a failed wake connection keeps listening for the next wake', async t => {
  const { cube, device, drop } = await connectCube(t);
  device.watchAdvertisements = async () => {};
  const connect = cube.connectGanCube;
  let attempts = 0;
  cube.connectGanCube = (...args) => {
    if (++attempts === 1) throw new DOMException('Connection failed', 'NetworkError');
    return connect(...args);
  };
  const advertise = () => device.dispatchEvent(new Event('advertisementreceived'));
  drop();
  advertise();
  await new Promise(resolve => setImmediate(resolve));
  advertise();
  assert.equal(cube.status, 'disconnected');
  assert.equal(attempts, 1);
  t.mock.timers.tick(60_000);
  advertise();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(cube.status, 'connected');
  assert.equal(attempts, 2);
});

test('a failed manual reconnect after idling can recover from advertisements in the same tab', async t => {
  const { cube, device } = await connectCube(t);
  device.watchAdvertisements = async () => {};
  const connect = cube.connectGanCube;
  let attempts = 0;
  cube.connectGanCube = (...args) => {
    if (++attempts === 1) throw new DOMException('The cube is still asleep', 'NetworkError');
    return connect(...args);
  };
  t.mock.timers.tick(15 * 60_000);
  await cube.connect();
  assert.equal(cube.status, 'disconnected');
  const advertise = () => device.dispatchEvent(new Event('advertisementreceived'));
  for (let i = 0; i < 10; i++) {
    advertise();
    t.mock.timers.tick(1000);
  }
  assert.equal(attempts, 1);
  advertise();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(cube.status, 'connected');
  assert.equal(attempts, 2);
});

test('a freshly loaded tab resumes its permitted cube by ID before it advertises', async t => {
  const values = new Map();
  Object.defineProperty(globalThis, 'sessionStorage', { configurable: true, value: {
    getItem: key => values.get(key),
    setItem: (key, value) => values.set(key, value),
    removeItem: key => values.delete(key),
  } });
  t.after(() => { delete globalThis.sessionStorage; });
  const adapter = {};
  const { cube, device, selections } = await connectCube(t, adapter);
  cube.suspend();
  const restored = new BluetoothCube(cube.connectGanCube, cube.callbacks);
  t.after(() => restored.disconnect());
  const permitted = { id: device.id };
  adapter.getDevices = async () => [{ id: 'other', name: 'GAN i4' }, permitted];
  await restored.prepareReconnect();
  assert.equal(restored.status, 'connected');
  assert.deepEqual(selections, [undefined, permitted]);
  await restored.disconnect();
  restored.suspend();
  assert.equal(values.size, 0);
});

test('a failed reload attempt can retry on wake and never opens the picker', async t => {
  const adapter = {};
  const { cube, device } = await connectCube(t, adapter);
  await cube.disconnect();
  adapter.getDevices = async () => [device];
  let watchCount = 0;
  device.watchAdvertisements = async () => { watchCount++; };
  const attempts = [];
  const restored = new BluetoothCube(async (address, permitted) => {
    attempts.push(permitted);
    if (attempts.length === 1) throw new Error('Cube is asleep');
    return cube.connectGanCube(address, permitted);
  }, cube.callbacks);
  t.after(() => restored.disconnect());
  restored.resumeId = device.id;
  await restored.prepareReconnect();
  assert.equal(restored.status, 'disconnected');
  assert.equal(watchCount, 1);
  device.dispatchEvent(new Event('advertisementreceived'));
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(restored.status, 'connected');
  assert.deepEqual(attempts, [device, device]);
});
