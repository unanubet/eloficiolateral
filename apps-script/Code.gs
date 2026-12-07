// Inscripciones del Club de Crochet y Cahuín. Este código vive en script.google.com.
const CALENDARIO = 'El oficio lateral';
const ZONA = 'America/Santiago';
const FIN = '2027-01-01T00:00:00-03:00';
const PATRON_CUPOS = /(\d+)((?:\s|&nbsp;|<[^>]*>)*)cupos?((?:\s|&nbsp;|<[^>]*>)*)disponibles?/i;

function ahora_() {
  return new Date();
}

function leerCupos(desc) {
  const m = PATRON_CUPOS.exec(desc || '');
  return m ? Number(m[1]) : null;
}

function escribirCupos(desc, n) {
  const s = n === 1 ? '' : 's';
  return desc.replace(PATRON_CUPOS, (todo, num, a, b) => n + a + 'cupo' + s + b + 'disponible' + s);
}

function celdaSegura(texto) {
  const t = String(texto).trim().slice(0, 200);
  return /^[=+\-@]/.test(t) ? "'" + t : t;
}

function eventos_() {
  const calendario = CalendarApp.getCalendarsByName(CALENDARIO)[0] || CalendarApp.getDefaultCalendar();
  const ahora = ahora_();
  return calendario.getEvents(ahora, new Date(FIN))
    .filter((e) => /^CCC/.test(e.getTitle()) && e.getStartTime() > ahora && leerCupos(e.getDescription()) !== null)
    .sort((a, b) => a.getStartTime() - b.getStartTime());
}

// Los eventos que se repiten comparten id, por eso se le suma la hora de inicio.
function clave_(e) {
  return e.getId() + '|' + e.getStartTime().getTime();
}

function cuando_(fecha) {
  const dias = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
  const partes = Utilities.formatDate(fecha, ZONA, 'yyyy-MM-dd HH:mm').split(/[-T :]/);
  const dia = new Date(Date.UTC(+partes[0], partes[1] - 1, +partes[2])).getUTCDay();
  return dias[dia] + ' ' + Number(partes[2]) + ' dic · ' + partes[3] + ':' + partes[4];
}

function obtenerFechas() {
  return eventos_().map((e) => ({
    id: clave_(e),
    titulo: e.getTitle().replace(/^CCC\s*/, '').replace(/\s*\(R\)\s*$/, ''),
    cuando: cuando_(e.getStartTime()),
    cupos: leerCupos(e.getDescription()),
  }));
}

function inscribir(datos) {
  const nombre = String((datos && datos.nombre) || '').trim();
  const contacto = String((datos && datos.contacto) || '').trim();
  const ids = Array.from(new Set((datos && datos.ids) || []));
  if (!nombre || !contacto || !ids.length) {
    return { ok: false, mensaje: 'Falta tu nombre, tu contacto o elegir una fecha.' };
  }

  const candado = LockService.getScriptLock();
  candado.waitLock(20000);
  try {
    const disponibles = {};
    eventos_().forEach((e) => { disponibles[clave_(e)] = e; });

    const elegidos = ids.map((id) => disponibles[id]);
    if (elegidos.some((e) => !e || leerCupos(e.getDescription()) < 1)) {
      const llenas = elegidos
        .filter((e) => e && leerCupos(e.getDescription()) < 1)
        .map((e) => cuando_(e.getStartTime()));
      return {
        ok: false,
        mensaje: 'Se acaba de llenar o ya pasó ' + (llenas.join(', ') || 'una de las fechas') +
          '. No quedó anotada ninguna: revisa y vuelve a enviar.',
      };
    }

    const fechas = elegidos.map((e) => cuando_(e.getStartTime()) + ' (' + e.getTitle() + ')').join(', ');
    hoja_().appendRow([ahora_(), celdaSegura(nombre), celdaSegura(contacto), fechas]);
    elegidos.forEach((e) => {
      e.setDescription(escribirCupos(e.getDescription(), leerCupos(e.getDescription()) - 1));
    });
    SpreadsheetApp.flush();
    avisar_(nombre, contacto, fechas);
    return { ok: true, mensaje: 'Quedaste en la lista. Te voy a escribir para coordinar el pago.' };
  } finally {
    candado.releaseLock();
  }
}

// Si el correo falla, la inscripción igual vale: ya está en la planilla.
function avisar_(nombre, contacto, fechas) {
  try {
    MailApp.sendEmail({
      to: Session.getEffectiveUser().getEmail(),
      subject: 'Nueva inscripción crochet: ' + nombre.slice(0, 80),
      body: nombre + '\n' + contacto + '\n\n' + fechas,
    });
  } catch (error) {
    console.error(error);
  }
}

function hoja_() {
  const props = PropertiesService.getScriptProperties();
  let id = props.getProperty('PLANILLA');
  if (!id) {
    const nueva = SpreadsheetApp.create('Inscripciones Crochet y Cahuín');
    nueva.getSheets()[0].appendRow(['Cuándo se inscribió', 'Nombre', 'Contacto', 'Fechas']);
    id = nueva.getId();
    props.setProperty('PLANILLA', id);
  }
  return SpreadsheetApp.openById(id).getSheets()[0];
}

// Ejecutar una vez a mano: pide los permisos, crea la planilla y muestra lo que leyó.
function prepararTodo() {
  hoja_();
  MailApp.getRemainingDailyQuota();
  console.log(obtenerFechas().map((f) => f.cuando + ' · ' + f.titulo + ' · ' + f.cupos).join('\n'));
}

function doGet() {
  return HtmlService.createHtmlOutputFromFile('Index')
    .setTitle('Club de Crochet y Cahuín · Diciembre')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}
