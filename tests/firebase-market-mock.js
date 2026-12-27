// Browser-only fixture. Tests intercept app-bootstrap.js; production never loads this file.
(() => {
  const copy = value => value == null ? null : JSON.parse(JSON.stringify(value));
  const products = {
    dragon: { nombre: 'Dragón articulado azul', stock: 12, yoel: 5, laura: 8, proximo: 2, reservados: 0, vendidos: 0 },
    llavero: { nombre: 'Llavero corazón personalizado', stock: 8, yoel: 2, laura: 3.5, proximo: 0, reservados: 0, vendidos: 0 },
    sinstock: { nombre: 'Figura sin existencias', stock: 0, yoel: 4, laura: 6, reservados: 0, vendidos: 0 }
  };
  const db = { '.info': {connected:true}, productos: copy(products), productos_publicos: copy(products), logs: {}, liquidaciones: {}, gastos: {} };
  const watchers = [];
  const locks = new Map();
  const getAt = path => path.split('/').filter(Boolean).reduce((obj, key) => obj?.[key], db);
  function put(path, value) {
    const parts = path.split('/').filter(Boolean); const last = parts.pop();
    let node = db; for (const part of parts) node = node[part] ??= {};
    if (value === null) delete node[last]; else node[last] = copy(value);
  }
  const snap = path => ({
    val: () => copy(getAt(path)), exists: () => getAt(path) != null,
    forEach: fn => Object.keys(getAt(path) || {}).some(key => fn({ key, ...snap(`${path}/${key}`) }) === true)
  });
  const notify = () => watchers.forEach(watcher => {
    const [path, fn] = watcher; const serialized = JSON.stringify(getAt(path));
    if (watcher[2] !== serialized) { watcher[2] = serialized; fn(snap(path)); }
  });
  let counter = 0;
  window.__testDB = db;
  window.__testFailUpdate = false;
  window.__testNotify = notify;
  const sdk = {
    getDatabase: () => db,
    ref: (_, path = '') => ({ path, key: path.split('/').pop() }),
    onValue: (r, fn) => { watchers.push([r.path, fn, JSON.stringify(getAt(r.path))]); queueMicrotask(() => fn(snap(r.path))); return () => {}; },
    get: async r => snap(r.path),
    set: async (r, value) => { put(r.path, value); notify(); },
    update: async (r, values) => {
      if (window.__testFailUpdate) { window.__testFailUpdate = false; throw new Error('Fallo simulado de escritura'); }
      for (const [path, value] of Object.entries(values)) put([r.path, path].filter(Boolean).join('/'), value);
      notify();
    },
    push: (r, value) => {
      const path = `${r.path}/test${++counter}`; const result = { path, key: path.split('/').pop() };
      if (value !== undefined) { put(path, value); notify(); return Promise.resolve(result); } return result;
    },
    runTransaction: async (r, callback) => {
      const previous = locks.get(r.path) || Promise.resolve();
      const task = previous.then(() => {
        const value = callback(copy(getAt(r.path)));
        if (value === undefined) return { committed: false, snapshot: snap(r.path) };
        put(r.path, value); notify(); return { committed: true, snapshot: snap(r.path) };
      });
      locks.set(r.path, task.catch(() => {})); return task;
    }
  };
  window.INVENTARIO_BOOT = {
    loadFirebase: async () => [
      { initializeApp: () => ({}) }, sdk,
      { getAuth: () => ({}), onAuthStateChanged: (_, fn) => queueMicrotask(() => fn({ email: 'yoelmejias@outlook.es', uid: 'test-admin' })), setPersistence: async () => {}, browserLocalPersistence: {} },
      { getStorage: () => ({}) }
    ],
    showBootError: error => { console.error(error); window.__bootError = String(error); },
    redirectToLogin: () => { window.__redirected = true; }, requestedPrivatePage: () => ''
  };
})();
