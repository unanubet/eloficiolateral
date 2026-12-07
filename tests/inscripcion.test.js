const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const codigo = fs.readFileSync(path.join(__dirname, '..', 'apps-script', 'Code.gs'), 'utf8');

function evento(id, titulo, inicio, desc) {
  return {
    getId: () => id,
    getTitle: () => titulo,
    getStartTime: () => new Date(inicio),
    getDescription: () => desc,
    setDescription: (d) => { desc = d; },
  };
}

function montar(eventos) {
  const filas = [];
  const correos = [];
  const ctx = {
    Date,
    CalendarApp: { getCalendarsByName: () => [{ getEvents: () => eventos }] },
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
    Utilities: { formatDate: (d) => d.toISOString() },
    PropertiesService: { getScriptProperties: () => ({ getProperty: () => 'x', setProperty() {} }) },
    SpreadsheetApp: {
      openById: () => ({ getSheets: () => [{ appendRow: (f) => filas.push(f) }] }),
      flush() {},
    },
    MailApp: { sendEmail: (m) => correos.push(m) },
    Session: { getEffectiveUser: () => ({ getEmail: () => 'dueña@example.com' }) },
  };
  vm.createContext(ctx);
  vm.runInContext(codigo, ctx);
  ctx.ahora_ = () => new Date('2026-12-07T12:00:00-03:00');
  return { ctx, filas, correos };
}

const gala = (desc) => evento('g', 'CCC Gala 👑', '2026-12-10T19:00:00-03:00', desc);
const cote = (desc) => evento('c', 'CCC Coté 💅', '2026-12-15T11:00:00-03:00', desc);
const datos = (ids) => ({ nombre: 'Ana', contacto: 'ana@example.com', ids });

test('lee cupos en singular, plural y con HTML', () => {
  const { ctx } = montar([]);
  assert.strictEqual(ctx.leerCupos('1 cupo disponible'), 1);
  assert.strictEqual(ctx.leerCupos('<p><b>4</b>&nbsp;cupos disponibles</p>'), 4);
  assert.strictEqual(ctx.leerCupos('traer lana'), null);
  assert.strictEqual(ctx.leerCupos(ctx.escribirCupos('<b>4</b> cupos disponibles', 1)), 1);
  assert.match(ctx.escribirCupos('2 cupos disponibles', 1), /1 cupo disponible$/);
});

test('solo ofrece eventos CCC futuros con número de cupos', () => {
  const { ctx } = montar([
    gala('4 cupos disponibles'),
    cote('sin dato'),
    evento('p', 'CCC Gala', '2026-12-03T19:00:00-03:00', '4 cupos disponibles'),
    evento('n', 'Navidad', '2026-12-25T00:00:00-03:00', '4 cupos disponibles'),
  ]);
  assert.deepStrictEqual(Array.from(ctx.obtenerFechas(), (f) => f.id.split('|')[0]), ['g']);
});

test('el último cupo es de quien llega primero', () => {
  const e = cote('1 cupo disponible');
  const { ctx, filas, correos } = montar([e]);
  const id = ctx.obtenerFechas()[0].id;
  assert.strictEqual(ctx.inscribir(datos([id])).ok, true);
  assert.strictEqual(ctx.inscribir(datos([id])).ok, false);
  assert.strictEqual(ctx.leerCupos(e.getDescription()), 0);
  assert.strictEqual(filas.length, 1);
  assert.strictEqual(correos.length, 1);
});

test('si una fecha está llena no se inscribe ninguna', () => {
  const libre = gala('4 cupos disponibles');
  const llena = cote('0 cupos disponibles');
  const { ctx, filas } = montar([libre, llena]);
  const ids = Array.from(ctx.obtenerFechas(), (f) => f.id);
  assert.strictEqual(ctx.inscribir(datos(ids)).ok, false);
  assert.strictEqual(ctx.leerCupos(libre.getDescription()), 4);
  assert.strictEqual(filas.length, 0);
});

test('si no está por nombre, usa el calendario principal', () => {
  const { ctx } = montar([]);
  ctx.CalendarApp = {
    getCalendarsByName: () => [],
    getDefaultCalendar: () => ({ getEvents: () => [gala('4 cupos disponibles')] }),
  };
  assert.strictEqual(ctx.obtenerFechas().length, 1);
});

test('faltan datos: no se inscribe', () => {
  const { ctx, filas } = montar([gala('4 cupos disponibles')]);
  assert.strictEqual(ctx.inscribir({ nombre: ' ', contacto: 'a', ids: [] }).ok, false);
  assert.strictEqual(filas.length, 0);
});

test('lo que parece fórmula se guarda como texto', () => {
  const { ctx, filas } = montar([gala('4 cupos disponibles')]);
  ctx.inscribir({ nombre: '=1+1', contacto: '+56 9 1234', ids: [ctx.obtenerFechas()[0].id] });
  assert.strictEqual(filas[0][1], "'=1+1");
  assert.strictEqual(filas[0][2], "'+56 9 1234");
});
