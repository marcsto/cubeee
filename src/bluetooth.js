import { ganMove, ganOrientation, ganState, validFacelets } from './cube.js';

const batteryKey = 'cubeee:lastBattery';
const deviceKey = 'cubeee:lastCubeId';
const resumeKey = 'cubeee:resumeCubeId';
const idleMinutes = 15;
const wakeQuietMs = 10_000;
const batteryRefresh = 60_000;
const batteryRetry = 5000;
const validLevel = level => Number.isInteger(level) && level >= 0 && level <= 100;

export function normalizeAddress(value) {
  if (typeof value !== 'string') return '';
  const compact = value.trim().replace(/[:\s-]/g, '');
  return /^[\da-f]{12}$/i.test(compact) ? compact.toUpperCase().match(/../g).join(':') : '';
}

async function readSavedAddress(store) {
  if (!store) return '';
  let timer;
  try {
    const address = await Promise.race([
      store.then(account => account?.read()),
      new Promise(resolve => { timer = setTimeout(resolve, 3000); }),
    ]);
    return normalizeAddress(address);
  } catch {
    return '';
  } finally {
    clearTimeout(timer);
  }
}

export class BluetoothCube {
  status = 'disconnected';
  retryAddressFor = new Set();
  wakeAllowed = true;

  constructor(connectGanCube, callbacks) {
    this.connectGanCube = connectGanCube;
    this.callbacks = callbacks;
    try {
      this.resumeId = sessionStorage.getItem(resumeKey);
      sessionStorage.removeItem(resumeKey);
    } catch { /* Storage can be disabled. */ }
    try {
      const saved = JSON.parse(localStorage.getItem(batteryKey));
      if (saved?.deviceId && validLevel(saved.level)) this.lastBattery = saved;
      this.preferredId = localStorage.getItem(deviceKey) || this.lastBattery?.deviceId;
    } catch { /* Storage can be disabled. */ }
  }

  get batteryLabel() {
    if (validLevel(this.battery)) return `Battery ${this.battery}%`;
    if (this.lastBattery) return `${this.lastBattery.level}% last seen`;
    return 'Battery —';
  }

  get awaitingState() { return this.status === 'connected' && this.lastSerial === null; }

  stopWatching() {
    this.discovery?.abort();
    this.discovery = null;
  }

  suspend() {
    this.suspended = true;
    this.stopWatching();
    this.resumeId = this.status === 'connected' ? this.deviceId : undefined;
    try {
      if (this.resumeId) sessionStorage.setItem(resumeKey, this.resumeId);
      else sessionStorage.removeItem(resumeKey);
    } catch { /* Storage can be disabled. */ }
    if (this.status !== 'disconnected') this.disconnect(true, true);
  }

  async prepareReconnect() {
    if (this.discovery || this.status !== 'disconnected' || this.suspended) return;
    const discovery = new AbortController();
    const { signal } = discovery;
    this.discovery = discovery;
    if (typeof navigator.bluetooth?.getDevices === 'function') {
      try {
        const devices = await navigator.bluetooth.getDevices();
        if (signal.aborted) return;
        const id = this.resumeId ?? this.cachedDevice?.id ?? this.preferredId;
        if (id) {
          this.cachedDevice = devices.find(device => device.id === id);
        } else {
          const cubes = devices.filter(device => /^(GAN|MG|AiCube)/.test(device.name ?? ''));
          this.cachedDevice = cubes.length === 1 ? cubes[0] : undefined;
        }
        this.callbacks.change();
      } catch { /* The device selected in this tab can still be reused. */ }
    }
    const device = this.cachedDevice;
    if (signal.aborted) return;
    if (!this.wakeAllowed || globalThis.document?.hidden || !device) return this.stopWatching();
    if (device.id === this.resumeId) return this.connect({ automatic: true, resume: true });
    if (!device.watchAdvertisements) return this.stopWatching();
    try {
      device.addEventListener('advertisementreceived', () => {
        if (signal.aborted || globalThis.document?.hidden) return;
        const now = Date.now();
        if (now < this.wakeRetryAt) return;
        if (this.lastAdvertisementAt !== undefined) {
          // A cube can continue advertising after we release GATT. Wait for a new burst.
          const quietMs = now - this.lastAdvertisementAt;
          this.lastAdvertisementAt = now;
          if (quietMs < wakeQuietMs) return;
        }
        this.connect({ automatic: true });
      }, { signal });
      await device.watchAdvertisements({ signal });
    } catch {
      if (this.discovery === discovery) this.stopWatching();
    }
  }

  async connect({ pick = false, automatic = false, resume = false } = {}) {
    if (this.status !== 'disconnected') return;
    if (!navigator.bluetooth) {
      this.callbacks.error('Web Bluetooth is unavailable here. Open cubeee in Chrome or Edge with Bluetooth enabled.');
      return;
    }
    this.stopWatching();
    const permitted = pick ? undefined : this.cachedDevice;
    if (automatic && !permitted) return;
    this.lastAdvertisementAt = undefined;
    this.wakeRetryAt = 0;
    this.resumeId = undefined;
    const attempt = this.attempt = new AbortController();
    this.status = 'connecting';
    this.callbacks.change();
    let selectedDevice, deviceId, account, accountAddress, usedSavedAddress, needsAddress;
    try {
      const connection = await this.connectGanCube(async (device, fallback) => {
        attempt.signal.throwIfAborted();
        if (fallback && automatic) {
          needsAddress = true;
          throw new Error('Choose Reconnect Cube to enter its Bluetooth address.');
        }
        if (fallback) return this.callbacks.address(device.name ?? 'GAN i4');
        selectedDevice = device;
        deviceId = device.id;
        if (device.name) account = this.callbacks.addressStore(device.name).catch(() => undefined);
        if (this.retryAddressFor.has(deviceId)) return null;
        let cached;
        try { cached = normalizeAddress(localStorage.getItem(`cubeee:mac:${deviceId}`)); } catch { /* Storage can be disabled. */ }
        if (!cached) accountAddress = await readSavedAddress(account);
        attempt.signal.throwIfAborted();
        const saved = cached || accountAddress;
        usedSavedAddress = Boolean(saved);
        return saved || null;
      }, permitted, attempt.signal);
      if (this.attempt !== attempt) {
        await connection.disconnect();
        return;
      }
      this.conn = connection;
      this.name = connection.deviceName || 'GAN i4';
      this.deviceId = deviceId;
      if (this.lastBattery && this.lastBattery.deviceId !== deviceId) {
        this.lastBattery = undefined;
        try { localStorage.removeItem(batteryKey); } catch { /* Storage can be disabled. */ }
        this.callbacks.change();
      }
      this.sub = connection.events$.subscribe(event => this.handle(event));
      await this.resync();
      if (this.conn !== connection) return;

      this.cachedDevice = selectedDevice;
      this.preferredId = deviceId;
      this.wakeAllowed = true;
      if (deviceId) {
        try { localStorage.setItem(deviceKey, deviceId); } catch { /* Storage can be disabled. */ }
      }
      this.retryAddressFor.delete(deviceId);
      const address = normalizeAddress(connection.deviceMAC);
      if (address) {
        try { localStorage.setItem(`cubeee:mac:${deviceId}`, address); } catch { /* Storage can be disabled. */ }
        if (address !== accountAddress) {
          account?.then(store => store?.save(address))
            .catch(() => this.callbacks.error('The cube is connected. Its Bluetooth address could not sync to your account.'));
        }
      }
      this.requestBattery();
      this.batteryRetryTimer = setTimeout(() => {
        if (this.battery === undefined) this.requestBattery();
      }, batteryRetry);
    } catch (error) {
      if (this.attempt !== attempt) return;
      const retryAddress = !automatic && this.conn && usedSavedAddress && error.name === 'TimeoutError';
      if (retryAddress) {
        this.retryAddressFor.add(deviceId);
        try { localStorage.removeItem(`cubeee:mac:${deviceId}`); } catch { /* Storage can be disabled. */ }
      }
      const watchForWake = Boolean(permitted && !retryAddress && !needsAddress);
      if (watchForWake && !resume) this.wakeRetryAt = Date.now() + wakeQuietMs;
      await this.disconnect(true, watchForWake);
      if (retryAddress) this.callbacks.error('The cube did not respond with the saved address. Wake it and reconnect to try a fresh address.');
      else if (needsAddress) this.callbacks.error(error.message);
      else if (automatic) return;
      else if (permitted) {
        this.callbacks.error('Wake the cube and try Reconnect Cube. Use “Choose cube…” to open the Bluetooth picker.');
      } else if (selectedDevice && (error.name === 'NetworkError' || /connection attempt failed/i.test(error.message))) {
        this.callbacks.error('Bluetooth could not connect. Disconnect the cube from CubeStation or other tabs, turn its white face to wake it, then choose Connect GAN i4 again.');
      } else if (selectedDevice || error.name !== 'NotFoundError') {
        this.callbacks.error(error.message || 'Could not connect to the GAN cube.');
      }
    }
  }

  async resync({ resetToSolved = false } = {}) {
    if (!this.conn) throw new Error('Connect the cube before syncing its state.');
    if (resetToSolved && this.syncing) throw new Error('A sync is in progress. Try calibration again when it finishes.');
    if (this.syncing) return this.syncing;
    const syncing = this.syncing = this.requestState(this.conn, resetToSolved);
    try {
      return await syncing;
    } finally {
      if (this.syncing === syncing) this.syncing = null;
    }
  }

  requestBattery() {
    if (!this.conn || this.syncing || this.batteryRequest) return;
    this.nextBatteryRequest = Date.now() + (this.battery === undefined ? batteryRetry : batteryRefresh);
    const request = this.conn.sendCubeCommand({ type: 'REQUEST_BATTERY' });
    this.batteryRequest = request;
    request.catch(() => {}).finally(() => {
      if (this.batteryRequest === request) this.batteryRequest = null;
    });
  }

  resetIdleTimer() {
    clearTimeout(this.idleTimer);
    this.idleTimer = setTimeout(() => {
      this.lastAdvertisementAt = Date.now();
      this.disconnect(true, true);
      this.callbacks.disconnect();
      this.callbacks.error(`Cube disconnected after ${idleMinutes} minutes without a turn. Turn the white face to wake it, or choose Reconnect Cube.`);
    }, idleMinutes * 60_000);
  }

  async requestState(connection, resetToSolved) {
    if (this.batteryRequest) await this.batteryRequest.catch(() => {});
    if (connection !== this.conn) throw new Error('Bluetooth connection closed.');
    if (resetToSolved) {
      await connection.sendCubeCommand({ type: 'REQUEST_RESET' });
      if (connection !== this.conn) throw new Error('Bluetooth connection closed.');
    }
    let timer, waitForState;
    const response = new Promise((resolve, reject) => {
      const timeoutMessage = resetToSolved
        ? 'The cube did not confirm a solved state. Keep it still and try calibration again.'
        : 'No valid state received. Wake the cube and check its Bluetooth MAC address.';
      timer = setTimeout(() => reject(new DOMException(timeoutMessage, 'TimeoutError')), 6000);
      waitForState = this.waiting = (error, cube) => {
        if (error) reject(error);
        else if (!resetToSolved || cube.isSolved()) resolve(cube);
      };
    });
    try {
      const [cube] = await Promise.all([response, connection.sendCubeCommand({ type: 'REQUEST_FACELETS' })]);
      return cube;
    } finally {
      clearTimeout(timer);
      if (this.waiting === waitForState) this.waiting = null;
    }
  }

  handle(event) {
    if (event.type === 'DISCONNECT') {
      this.disconnect(false, this.status === 'connected' || Boolean(this.cachedDevice));
      this.callbacks.disconnect();
      this.callbacks.error('Cube disconnected. Reconnect to continue tracking your GAN.');
    } else if (event.type === 'FACELETS' && validFacelets(event.facelets)) {
      const cube = ganState(event.facelets);
      const wasConnected = this.status === 'connected';
      const serial = event.serial & 0xff;
      const turnsSkipped = wasConnected && serial !== this.lastSerial;
      this.status = 'connected';
      this.lastSerial = serial;
      if (!wasConnected) this.resetIdleTimer();
      this.callbacks.sync(cube, !wasConnected, turnsSkipped);
      this.waiting?.(null, cube);
      this.callbacks.change();
    } else if (event.type === 'MOVE' && this.status === 'connected') {
      const serial = event.serial & 0xff;
      if (this.awaitingState || serial === this.lastSerial) return;
      this.resetIdleTimer();
      if (serial !== ((this.lastSerial + 1) & 0xff)) {
        this.lastSerial = null;
        this.callbacks.missedTurn();
        this.callbacks.change();
        this.callbacks.error('A turn was missed. Refreshing the cube state.');
        this.resync().catch(error => this.callbacks.error(error.message));
        return;
      }
      this.lastSerial = serial;
      this.callbacks.turn(ganMove(event.move), event.localTimestamp ?? event.timestamp, event.cubeTimestamp);
      if (Date.now() >= this.nextBatteryRequest) this.requestBattery();
    } else if (event.type === 'GYRO') {
      const orientation = ganOrientation(event.quaternion);
      if (!orientation) return;
      this.orientation = orientation;
      this.callbacks.orientation();
    } else if (event.type === 'BATTERY' && validLevel(event.batteryLevel)) {
      clearTimeout(this.batteryRetryTimer);
      this.nextBatteryRequest = Date.now() + batteryRefresh;
      this.battery = event.batteryLevel;
      this.lastBattery = { deviceId: this.deviceId, level: this.battery };
      try { localStorage.setItem(batteryKey, JSON.stringify(this.lastBattery)); } catch { /* Storage can be disabled. */ }
      this.callbacks.change();
    }
  }

  async disconnect(close = true, watchForWake = false) {
    const connection = this.conn;
    this.attempt?.abort();
    this.attempt = null;
    this.stopWatching();
    this.wakeAllowed = watchForWake;
    if (!watchForWake) {
      this.lastAdvertisementAt = undefined;
      this.wakeRetryAt = 0;
    }
    clearTimeout(this.idleTimer);
    clearTimeout(this.batteryRetryTimer);
    this.batteryRequest = null;
    this.sub?.unsubscribe();
    this.conn = null;
    this.status = 'disconnected';
    this.battery = undefined;
    this.orientation = undefined;
    this.waiting?.(new Error('Bluetooth connection closed.'));
    this.waiting = null;
    this.syncing = null;
    this.callbacks.change();
    if (connection && close) await connection.disconnect().catch(() => {});
    if (this.status === 'disconnected') await this.prepareReconnect();
  }
}
