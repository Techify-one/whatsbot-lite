const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const root = path.resolve(__dirname, '..');
const load = (rel) => import(pathToFileURL(path.join(root, rel)).href);
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

const MOD = 'web/static/js/utils/storageWarn.js';
const GB = 1024 ** 3;
const HOUR = 60 * 60 * 1000;
const NOW = 1_800_000_000_000;

// localStorage falso, na memória; `broken` simula o navegador que bloqueia o acesso.
function fakeStorage(initial = {}, { broken = false } = {}) {
  const data = { ...initial };
  const boom = () => { throw new Error('blocked'); };
  return {
    getItem: (k) => (broken ? boom() : (k in data ? data[k] : null)),
    setItem: (k, v) => { if (broken) boom(); data[k] = String(v); },
    data,
  };
}

const usage = (over) => ({ total_bytes: 9.5 * GB, limit_bytes: 10 * GB, limit_warning: true, ...over });

test('só há o que avisar quando o servidor diz limit_warning com limite e uso válidos', async () => {
  const { warnState } = await load(MOD);
  assert.equal(warnState(usage()).percent, 95);
  // Sem limite, abaixo de 90% ou já no limite (aí o app age: barra vermelha e Baixar bloqueado): nada.
  assert.equal(warnState(usage({ limit_warning: false })), null);
  assert.equal(warnState(usage({ limit_bytes: 0, limit_warning: false })), null);
  assert.equal(warnState({ total_bytes: 5, limit_bytes: 0 }), null);
  // Resposta sem o campo (servidor antigo) ou com lixo.
  assert.equal(warnState({ total_bytes: 5 * GB, limit_bytes: 10 * GB }), null);
  for (const bad of [null, undefined, 'x', 5, [], {}]) assert.equal(warnState(bad), null);
  assert.equal(warnState(usage({ limit_warning: 'true' })), null);
  assert.equal(warnState(usage({ limit_bytes: 'lixo' })), null);
  assert.equal(warnState(usage({ limit_bytes: -1 })), null);
  assert.equal(warnState(usage({ total_bytes: NaN })), null);
  assert.equal(warnState(usage({ total_bytes: -5 })), null);
});

test('o percentual arredonda para baixo: 99,6% nunca vira "100%" com espaço sobrando', async () => {
  const { warnState } = await load(MOD);
  assert.equal(warnState(usage({ total_bytes: 9 * GB })).percent, 90);
  assert.equal(warnState(usage({ total_bytes: 9.96 * GB })).percent, 99);
});

test('formatBytes usa vírgula e a mesma escala da tela Arquivos', async () => {
  const { formatBytes } = await load(MOD);
  assert.equal(formatBytes(0), '0 B');
  assert.equal(formatBytes(512), '512 B');
  assert.equal(formatBytes(1536), '1,50 KB');
  assert.equal(formatBytes(5 * GB), '5,00 GB');
  assert.equal(formatBytes(12.5 * GB), '12,5 GB');
});

test('o texto fala do limite de espaço de arquivos, nunca de pausa ou de limite de disco', async () => {
  const { warnState, warnText } = await load(MOD);
  const t = warnText(warnState(usage({ total_bytes: 9.5 * GB })));
  assert.equal(t.title, 'Seu espaço de arquivos está quase no limite');
  assert.match(t.message, /9,50 GB/);
  assert.match(t.message, /10,0 GB/);
  assert.match(t.message, /95%/);
  assert.match(t.body, /deixa de guardar/);
  assert.match(t.hint, /Arquivos/);
  const all = Object.values(t).join(' ');
  assert.doesNotMatch(all, /paus/i);
  assert.doesNotMatch(all, /limite de disco/i);
  assert.equal(warnText(null), null);
});

test('a caixa "Não mostrar nas próximas 24h" silencia o aviso por 24 horas', async () => {
  const { snooze, isSnoozed, shouldShow, SNOOZE_MS, STORAGE_WARN_TEXT } = await load(MOD);
  assert.equal(SNOOZE_MS, 24 * HOUR);
  assert.equal(STORAGE_WARN_TEXT.snoozeLabel, 'Não mostrar nas próximas 24h');
  const st = fakeStorage();
  assert.equal(isSnoozed(NOW, st), false, 'nada silenciado de início');
  assert.equal(shouldShow(usage(), NOW, st), true);
  snooze(NOW, st);
  assert.equal(isSnoozed(NOW + 23 * HOUR, st), true);
  assert.equal(shouldShow(usage(), NOW + 23 * HOUR, st), false);
  assert.equal(isSnoozed(NOW + 24 * HOUR, st), false, 'passou das 24 h: volta a avisar');
  assert.equal(shouldShow(usage(), NOW + 24 * HOUR, st), true);
});

test('shouldShow: sem limite, abaixo de 90% ou já no limite nunca mostra, adiado ou não', async () => {
  const { shouldShow } = await load(MOD);
  const st = fakeStorage();
  assert.equal(shouldShow(usage({ limit_warning: false }), NOW, st), false);
  assert.equal(shouldShow({ total_bytes: 1, limit_bytes: 0, limit_warning: false }, NOW, st), false);
  assert.equal(shouldShow(usage(), NOW, st), true);
});

test('o adiar sobrevive a lixo no storage e a storage bloqueado, sem quebrar', async () => {
  const { snooze, isSnoozed, shouldShow, SNOOZE_KEY } = await load(MOD);
  for (const junk of ['', 'not json', '[]', '"x"', 'null', 'abc', '-5', '1e999', 'NaN']) {
    const st = fakeStorage({ [SNOOZE_KEY]: junk });
    assert.equal(isSnoozed(NOW, st), false, `lixo ${junk}`);
    assert.equal(shouldShow(usage(), NOW, st), true);
    snooze(NOW, st); // regrava por cima do lixo
    assert.equal(isSnoozed(NOW + HOUR, st), true);
  }
  const blocked = fakeStorage({}, { broken: true });
  assert.equal(isSnoozed(NOW, blocked), false);
  assert.doesNotThrow(() => snooze(NOW, blocked));
  assert.equal(shouldShow(usage(), NOW, blocked), true, 'sem storage o aviso só continua aparecendo');
  assert.doesNotThrow(() => snooze(NOW, null));
  assert.equal(isSnoozed(NOW, null), false);
});

test('a consulta periódica é de 30 minutos', async () => {
  const { POLL_MS } = await load(MOD);
  assert.equal(POLL_MS, 30 * 60 * 1000);
});

test('a consulta só existe com limite: o host recebe enabled e o app.js o liga ao disk_limit_gb da config', () => {
  const app = read('web/static/js/app.js');
  assert.match(app, /<\$\{StorageWarnHost\} enabled=\$\{!!config && Number\(config\.disk_limit_gb\) > 0\} \/>/);
  const host = read('web/static/js/components/StorageWarnModal.js');
  // Sem `active` (sem limite) nada é consultado nem agendado.
  assert.match(host, /if \(!active\) \{ setUsage\(null\); return undefined; \}/);
  assert.match(host, /POLL_MS/);
  assert.match(host, /whatsbot:storage-changed/);
  // Quem define o limite na tela Arquivos avisa o host para valer na hora.
  assert.match(host, /whatsbot:storage-limit-saved/);
  assert.match(read('web/static/js/components/FileManager.js'), /whatsbot:storage-limit-saved/);
  const ws = read('web/static/js/hooks/useWebSocket.js');
  assert.match(ws, /storage_changed: \(d\) => window\.dispatchEvent\(new CustomEvent\('whatsbot:storage-changed'/);
});

test('"Agora não" e "Ir para Arquivos" só silenciam por 24 h com a caixa marcada', () => {
  const host = read('web/static/js/components/StorageWarnModal.js');
  // A caixa existe no popup e o estado dela segue para os dois botões, para o Escape e para o clique fora.
  assert.match(host, /type="checkbox"/);
  assert.match(host, /STORAGE_WARN_TEXT\.snoozeLabel/);
  assert.match(host, /onClose\(snoozeChecked\)/);
  assert.match(host, /onGoToFiles\(snoozeChecked\)/);
  assert.match(host, /onClose\(snoozeRef\.current\)/);
  // Só grava o adiamento (localStorage) com a caixa marcada; sem ela o popup fecha só nesta carga da página.
  assert.match(host, /if \(snoozeChecked\) snooze\(\);/);
  assert.doesNotMatch(host, /^\s*snooze\(\);/m);
  assert.match(host, /setClosedNow\(true\)/);
});

test('o popup não abre na própria tela Arquivos (a barra de uso já mostra o quanto falta)', () => {
  const host = read('web/static/js/components/StorageWarnModal.js');
  assert.match(host, /onFilesScreen\(\)/);
  assert.match(host, /pathname\.startsWith\('\/arquivos'\)/);
});

test('o campo que o frontend lê existe no servidor e a regra é a de 90%', () => {
  const files = read('server/routes/files.py');
  assert.ok(files.includes('"limit_warning"'));
  const mp = read('server/media_policy.py');
  assert.match(mp, /LIMIT_WARN_PERCENT = 90/);
});

test('o core não conhece nenhum limite de disco da hospedagem (a infra pausa; o app só avisa do limite de arquivos)', () => {
  for (const rel of [
    'server/media_policy.py', 'server/routes/files.py', 'server/routes/config.py', 'config/settings.py',
    'web/static/js/app.js', 'web/static/js/components/StorageWarnModal.js', 'web/static/js/utils/storageWarn.js',
  ]) {
    assert.doesNotMatch(read(rel), /disk_pause|DISK_PAUSE|pause_level|diskPause/, rel);
  }
});
