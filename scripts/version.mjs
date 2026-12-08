// Roda no build do Netlify: põe a versão (commit) no endereço do CSS/JS.
// Assim o navegador pega o arquivo novo logo após cada publicação, sem Ctrl+F5.
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
const v = (process.env.COMMIT_REF || Date.now().toString(36)).slice(0, 10);
for (const f of readdirSync('public').filter(f => f.endsWith('.html'))) {
  const p = 'public/' + f;
  const s = readFileSync(p, 'utf8').replace(/(href|src)="\/(style\.css|admin\.css|app\.js|admin\.js)(\?v=[\w-]+)?"/g, `$1="/$2?v=${v}"`);
  writeFileSync(p, s);
}
writeFileSync('src/version.mjs', `export const V = '${v}';\n`);
console.log('versão', v);
