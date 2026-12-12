(() => {
  if (window.hos) return;
  const NS = 'hos:' + (location.pathname || '/') + ':';
  let ls = null;
  try {
    ls = window.localStorage;
    ls.setItem(NS + '__t', '1');
    ls.removeItem(NS + '__t');
  } catch (e) {
    ls = null;
  }
  const mem = new Map();
  const raw = {
    get: (k) => {
      try {
        const v = ls ? ls.getItem(NS + k) : mem.get(k);
        return v == null ? undefined : JSON.parse(v);
      } catch (e) {
        return undefined;
      }
    },
    set: (k, v) => {
      if (v === undefined) return raw.del(k);
      const s = JSON.stringify(v);
      if (s.length > 65536) throw new Error('hos.storage: a value is at most 64 KB');
      if (ls) ls.setItem(NS + k, s);
      else mem.set(k, s);
    },
    del: (k) => (ls ? ls.removeItem(NS + k) : mem.delete(k)),
    keys: () => (ls ? Object.keys(ls).filter((k) => k.startsWith(NS)).map((k) => k.slice(NS.length)) : [...mem.keys()]),
  };
  const ANSWERS = '__hos_answers';
  const listeners = {};
  const on = (ev, fn) => {
    (listeners[ev] = listeners[ev] || new Set()).add(fn);
    return () => listeners[ev].delete(fn);
  };
  const emit = (ev, x) => (listeners[ev] || []).forEach((fn) => { try { fn(x); } catch (e) { console.error(e); } });
  const answers = () => raw.get(ANSWERS) || {};
  const waiters = {};
  let report = {};
  const hos = {
    version: 1,
    mode: 'shim',
    meta: { topic: null, chat: null, follow: null, file: '' },
    storage: {
      get: async (k) => raw.get(String(k)),
      set: async (k, v) => raw.set(String(k), v),
      delete: async (k) => void raw.del(String(k)),
      list: async (p) => raw.keys().filter((k) => !k.startsWith('__hos_') && k.startsWith(p ? String(p) : '')),
    },
    feedback: { open: () => {}, list: async () => [] },
    comments: { list: async () => [], open: () => {}, on: () => () => {} },
    ask: (id, spec) => {
      id = String(id);
      const a = answers()[id];
      return a ? Promise.resolve(a) : new Promise((r) => (waiters[id] = waiters[id] || []).push(r));
    },
    answer: (id, value) => {
      id = String(id);
      const all = answers();
      all[id] = { value: String(value), at: new Date().toISOString(), via: 'page' };
      try { raw.set(ANSWERS, all); } catch (e) {}
      emit('answers', Object.assign({}, all));
      (waiters[id] || []).forEach((r) => r(all[id]));
      delete waiters[id];
    },
    answers: () => Object.assign({}, answers()),
    report: (patch) => {
      if (patch && typeof patch === 'object' && !Array.isArray(patch)) report = Object.assign({}, report, patch);
    },
    submit: () => {},
    on,
    size: () => {},
  };
  hos.storage.remove = hos.storage.delete;
  window.hos = hos;
  if (!window.hosCanvas) window.hosCanvas = { get state() { return report; }, set: hos.report, request: hos.submit, size: hos.size };
})();
