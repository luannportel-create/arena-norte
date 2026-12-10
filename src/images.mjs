// Imagens de capa: JPEG já reduzido no navegador (1200×675), guardado no armazenamento persistente.
import { randomBytes } from 'node:crypto';
export const MAX_BYTES = 700 * 1024;
export const validImageId = id => /^[a-f0-9]{24}$/.test(String(id || ''));
const key = id => 'img/' + id;

export function createImages({ store }) {
  const mem = new Map();
  async function save(buf) {
    const b = new Uint8Array(buf);
    if (b.length < 200 || b.length > MAX_BYTES) throw Object.assign(new Error('Imagem fora do tamanho permitido.'), { code: 'invalid' });
    const jpg = b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff, png = b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47;
    if (!jpg && !png) throw Object.assign(new Error('Formato inválido (esperado JPEG ou PNG).'), { code: 'invalid' });
    const id = randomBytes(12).toString('hex');
    const ab = b.buffer.slice(b.byteOffset, b.byteOffset + b.length);
    if (store) await store.set(key(id), ab); else mem.set(id, ab);
    return id;
  }
  async function load(id) {
    if (!validImageId(id)) return null;
    if (!store) return mem.get(id) || null;
    try { return await store.get(key(id), { type: 'arrayBuffer' }); } catch { return null; }
  }
  async function remove(id) {
    if (!validImageId(id)) return;
    if (store) { try { await store.delete(key(id)); } catch {} } else mem.delete(id);
  }
  return { save, load, remove };
}
