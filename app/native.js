/* Puente entre la interfaz de Árboles 1DAW y el programa de escritorio.
   Imita las capacidades de Claude (db, desktop, downloads, sample) sobre archivos .json
   en Documentos/Arboles 1DAW/datos, para que la misma interfaz funcione en ambos sitios. */
(() => {
  'use strict';
  const N = window.arbolesNative;
  if (!N) return;
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  const freeze = o => Object.freeze(o);
  const meta = freeze({ fromCache: false, hasPendingWrites: false });
  const parent = p => p.split('/').slice(0, -1).join('/');
  const parse = t => { try { return t == null ? undefined : JSON.parse(t); } catch { return undefined; } };
  const docSnap = (path, data) => freeze({ id: path.split('/').pop(), exists: data !== undefined, data: () => data, metadata: meta });

  const subs = new Set();
  function notify(path) {
    for (const s of subs) {
      if ((s.kind === 'doc' && s.path === path) || (s.kind === 'col' && s.path === parent(path))) s.refresh();
    }
  }
  N.onChange(key => notify(key));

  function docRef(path) {
    const get = async () => docSnap(path, parse(await N.read(path + '.json')));
    return {
      id: path.split('/').pop(), path,
      get,
      async set(data) { await N.write(path + '.json', JSON.stringify(data, null, 1)); notify(path); },
      async update(data) { const cur = parse(await N.read(path + '.json')); if (cur === undefined) throw { code: 'invalid_argument', message: 'El documento no existe' }; await this.set({ ...cur, ...data }); },
      async delete() { await N.remove(path + '.json'); notify(path); },
      async acquire() { return { acquired: true }; },
      onSnapshot(next, error) {
        const s = { kind: 'doc', path, refresh: () => get().then(next, e => error && error({ code: 'unavailable', message: String(e.message || e) })) };
        subs.add(s); s.refresh(); return () => subs.delete(s);
      },
      collection: sub => colRef(path + '/' + sub)
    };
  }
  function colRef(path, q = {}) {
    const get = async () => {
      const ids = await N.list(path);
      let docs = [];
      for (const id of ids) { const d = parse(await N.read(path + '/' + id + '.json')); if (d !== undefined) docs.push(docSnap(path + '/' + id, d)); }
      for (const [f, op, v] of q.where || []) docs = docs.filter(d => { const x = d.data()[f]; return op === '==' ? x === v : op === '!=' ? x !== v : op === '<' ? x < v : op === '<=' ? x <= v : op === '>' ? x > v : op === '>=' ? x >= v : op === 'in' ? v.includes(x) : op === 'not-in' ? !v.includes(x) : op === 'array-contains' ? Array.isArray(x) && x.includes(v) : true; });
      if (q.order) { const [f, dir] = q.order; docs.sort((a, b) => { const x = a.data()[f], y = b.data()[f]; const r = x === y ? 0 : x === undefined ? 1 : y === undefined ? -1 : x < y ? -1 : 1; return dir === 'desc' ? -r : r; }); }
      else docs.sort((a, b) => a.id.localeCompare(b.id));
      if (q.limit) docs = docs.slice(0, q.limit);
      return freeze({ docs, size: docs.length, empty: !docs.length, docChanges: () => docs.map((d, i) => ({ type: 'added', doc: d, oldIndex: -1, newIndex: i })), metadata: meta });
    };
    return {
      path,
      where: (f, op, v) => colRef(path, { ...q, where: [...(q.where || []), [f, op, v]] }),
      orderBy: (f, dir = 'asc') => colRef(path, { ...q, order: [f, dir] }),
      limit: n => colRef(path, { ...q, limit: n }),
      get,
      onSnapshot(next, error) {
        const s = { kind: 'col', path, refresh: () => get().then(next, e => error && error({ code: 'unavailable', message: String(e.message || e) })) };
        subs.add(s); s.refresh(); return () => subs.delete(s);
      },
      doc: id => docRef(path + '/' + (id || uid())),
      async add(data) { const r = docRef(path + '/' + uid()); await r.set(data); return r; }
    };
  }
  const db = freeze({ doc: p => docRef(p), collection: p => colRef(p) });

  const desktop = freeze({
    fs: freeze({ mkdir: p => N.mkdir(p), exists: p => N.exists(p), writeFile: (p, d) => N.writeFile(p, d) }),
    shell: freeze({ openPath: p => N.openPath(p) }),
    app: freeze({ dock: freeze({ setIcon: async () => ({ written: false }) }) })
  });
  const downloads = freeze({ save: async ({ filename, data }) => { await N.save(filename, typeof data === 'string' ? data : String(data)); } });

  async function sample(input, opts = {}) {
    const msgs = (typeof input === 'string' ? [{ role: 'user', content: input }] : input).map(m => ({ role: m.role, content: m.content }));
    const tools = (opts.tools || []).map(t => ({ name: t.name, description: t.description || '', input_schema: t.inputSchema || { type: 'object', properties: {} } }));
    let text = '';
    for (let i = 0; i < 12; i++) {
      const r = await N.aiCall(tools.length ? { messages: msgs, tools } : { messages: msgs });
      if (r.error) throw { code: r.code || 'error', message: r.error };
      const content = r.content || [];
      msgs.push({ role: 'assistant', content });
      const t = content.filter(c => c.type === 'text').map(c => c.text).join('\n').trim();
      if (t) { text = t; opts.onText && opts.onText({ text, delta: t }); }
      const uses = content.filter(c => c.type === 'tool_use');
      if (!uses.length || r.stop_reason !== 'tool_use') return { text, truncated: r.stop_reason === 'max_tokens' };
      const results = [];
      for (const u of uses) {
        const tool = (opts.tools || []).find(x => x.name === u.name);
        try { const out = tool ? await tool.execute(u.input || {}) : (() => { throw new Error('Herramienta desconocida'); })(); results.push({ type: 'tool_result', tool_use_id: u.id, content: JSON.stringify(out ?? null) }); }
        catch (e) { results.push({ type: 'tool_result', tool_use_id: u.id, content: String(e && e.message || e), is_error: true }); }
      }
      msgs.push({ role: 'user', content: results });
    }
    return { text, truncated: true };
  }

  const caps = { db, user: null, desktop, downloads, sample };
  window.claude = freeze({ use: name => Promise.resolve(caps[name] ?? null) });

  const info = { dataDir: 'Documentos/Arboles 1DAW/datos', version: '' };
  N.info().then(i => { info.dataDir = i.dataDir; info.version = i.version; document.title = 'Árboles 1DAW'; });
  window.ARB_NATIVE = {
    get dataDir() { return info.dataDir; },
    get version() { return info.version; },
    keyStatus: () => N.aiStatus(),
    setKey: k => N.aiSetKey(k),
    clearKey: () => N.aiClearKey(),
    openData: () => N.openData(),
    checkUpdates: () => N.checkUpdates()
  };
})();
