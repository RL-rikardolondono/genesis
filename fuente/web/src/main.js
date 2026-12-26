import { createClient } from 'https://esm.sh/@neondatabase/neon-js@0.7.0-beta';
import { AUTH_URL, DATA_URL, VERSION, VAPID_PUB } from './config.js';
import { qrSvg } from './qrcode.js';
import { escribirXlsx, leerXlsx, leerCsv, fechaExcel, descargarBlob } from './xlsx.js';

const db = createClient({ auth: { url: AUTH_URL }, dataApi: { url: DATA_URL } });

/* =====================================================================
   Utilidades
   ===================================================================== */
const $ = s => document.querySelector(s);
window.$ = $;
const fhBog = t => new Date(t).toLocaleString('es-CO', { timeZone: 'America/Bogota', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const fechaReal = f => { if (!/^\d{4}-\d{2}-\d{2}$/.test(f || '')) return false; const d = new Date(f + 'T12:00:00Z'); return !isNaN(d) && d.toISOString().slice(0, 10) === f; };
// NIT con dígito de verificación (método DIAN). Devuelve '' si está bien o el mensaje de error
function revisarNit(t) {
  const v = String(t || '').replace(/[\s.]/g, ''); if (!v) return '';
  const m = v.match(/^(\d{6,15})(?:-(\d))?$/); if (!m) return 'El NIT debe tener solo números y el dígito de verificación después del guion, por ejemplo 900123456-8';
  if (m[2] == null) return 'Escriba el NIT con su dígito de verificación después del guion, por ejemplo 900123456-8';
  const P = [3, 7, 13, 17, 19, 23, 29, 37, 41, 43, 47, 53, 59, 67, 71], d = m[1].split('').reverse();
  const r = d.reduce((a, x, i) => a + +x * P[i], 0) % 11, dv = r > 1 ? 11 - r : r;
  return dv === +m[2] ? '' : `El dígito de verificación de ese NIT no corresponde: para ${m[1]} es ${dv}. Revíselo en el RUT`;
}
// v0.34: validaciones comunes (Prueba Ácida 7.ª vuelta)
const correoOk = t => /^[^\s@]+@[^\s@]+\.[^\s@.]{2,}$/.test(String(t || '').trim()) && !/\.\./.test(t);
const telOk = t => { const d = String(t || '').replace(/[\s()+-]/g, ''); return /^\d{7,13}$/.test(d) && /^[\d\s()+-]+$/.test(String(t).trim()); };
// cédula, tarjeta de identidad, registro civil y NUIP: solo números; los documentos de extranjeros pueden llevar letras
const docOk = (td, d) => { const v = String(d || '').replace(/[\s.]/g, ''); return ['CC', 'TI', 'RC', 'NUIP'].includes(String(td || '').toUpperCase()) ? /^\d{5,15}$/.test(v) : /^[0-9A-Za-z]{4,20}$/.test(v); };
// Primer nombre con mayúscula inicial para los saludos (los datos se guardan en mayúscula)
const primero = t => { const w = String(t || '').trim().split(/\s+/)[0] || ''; return w.charAt(0).toUpperCase() + w.slice(1).toLowerCase(); };
const nf = n => Number.isFinite(+n) ? (+n).toLocaleString('es-CO') : n;
const pl = (n, a, b) => `${Number.isFinite(+n) && n !== '' ? (+n).toLocaleString('es-CO') : n} ${+n === 1 ? a : b}`; // lo usan atributos onclick/onsubmit escritos en el HTML (p. ej. «Verificar» de la entrada)
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// ECC: solo imágenes en data:image/... o https://, siempre escapadas (evita código escondido en fotos y comprobantes)
const imgSrc = u => esc(/^data:image\/[a-z0-9.+-]+;base64,[A-Za-z0-9+/=\s]+$/i.test(u || '') || /^(https:\/\/|blob:)[^\s"'<>]+$/.test(u || '') ? u : '');
const hoy = () => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
// v0.29: si llega fecha y hora (timestamptz), se toma el día en Colombia (antes un registro de las 11 p. m. salía con el día siguiente)
const fmtF = f => { if (!f) return ''; let t = String(f); if (t.length > 10 && /([zZ]|[+-]\d{2}(:?\d{2})?)$/.test(t)) { const d0 = new Date(t); if (!isNaN(d0)) t = new Date(d0.getTime() - 5 * 3600e3).toISOString(); } const [y, m, d] = t.slice(0, 10).split('-'); return `${d}/${m}/${y}`; };
const cop = n => '$' + Number(n || 0).toLocaleString('es-CO');
const MES_N = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const mesTxt = f => { if (!f) return ''; const [y, m] = String(f).slice(0, 7).split('-'); return `${MES_N[+m - 1]} de ${y}`; };
const opt = (v, l, s) => `<option value="${esc(v)}" ${String(v) === String(s) ? 'selected' : ''}>${esc(l)}</option>`;
const head = (t, sub, extra) => `<div class="head"><div><h1>${t}</h1>${sub ? `<p class="muted">${sub}</p>` : ''}</div>${extra || ''}</div>`;
// Saludo según la hora de Colombia y franja de bienvenida del Inicio (Estilo Vivo)
const saludo = () => { const h = +new Intl.DateTimeFormat('es-CO', { hour: 'numeric', hourCycle: 'h23', timeZone: 'America/Bogota' }).format(new Date()); return h < 12 ? 'Buenos días' : h < 19 ? 'Buenas tardes' : 'Buenas noches'; };
const hola = (t, sub) => `<div class="hola"><div><h1>${t}</h1>${sub ? `<p>${sub}</p>` : ''}</div></div>`;
const store = {
  get(k) { try { return localStorage.getItem('micolegia:' + k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem('micolegia:' + k, v); } catch { } },
  del(k) { try { localStorage.removeItem('micolegia:' + k); } catch { } },
};

// Ventanas propias de confirmación (el navegador puede bloquear confirm/prompt)
function dialogo(html) {
  return new Promise(res => {
    let d = document.getElementById('dlg');
    if (!d) { d = document.createElement('div'); d.id = 'dlg'; d.className = 'dlg'; document.body.appendChild(d); }
    d.innerHTML = `<div class="dlg-box" role="dialog" aria-modal="true">${html}</div>`; d.hidden = false;
    d._res = v => { d.hidden = true; d.innerHTML = ''; res(v); };
    (d.querySelector('textarea') || d.querySelector('.btn:not(.ghost)'))?.focus();
  });
}
function dlgFin(v) { document.getElementById('dlg')?._res?.(v); }
// Para borrar algo con datos: hay que escribir el nombre exacto (evita borrados por un clic)
const confirmarEscribiendo = (msg, palabra, si = 'Sí, eliminar') => dialogo(`<p style="white-space:pre-line">${esc(msg)}</p><p class="muted" style="margin:6px 0">Para confirmar, escriba <strong>${esc(palabra)}</strong>:</p><input id="dlgW" autocomplete="off" style="width:100%" oninput="document.getElementById('dlgOk').disabled = this.value.trim().toLowerCase() !== ${esc(JSON.stringify(palabra.toLowerCase()))}"><div class="modal-foot"><button class="btn ghost" type="button" onclick="dlgFin(false)">Cancelar</button><button class="btn warn" id="dlgOk" type="button" disabled onclick="dlgFin(true)">${esc(si)}</button></div>`);
const confirmar = (msg, si = 'Sí, continuar') => dialogo(`<p style="white-space:pre-line">${esc(msg)}</p><div class="modal-foot"><button class="btn ghost" type="button" onclick="dlgFin(false)">Cancelar</button><button class="btn" type="button" onclick="dlgFin(true)">${esc(si)}</button></div>`);
const pedirTexto = (msg, ph = '', val = '') => dialogo(`<p>${esc(msg)}</p><textarea id="dlgT" rows="3" placeholder="${esc(ph)}" style="width:100%">${esc(val)}</textarea><div class="modal-foot"><button class="btn ghost" type="button" onclick="dlgFin(null)">Cancelar</button><button class="btn" type="button" onclick="dlgFin(document.getElementById('dlgT').value.trim())">Aceptar</button></div>`);
function toast(m) { const t = $('#toast'); t.textContent = m; t.classList.add('on'); clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('on'), 6500); }
function openModal(t, html) { setTimeout(marcarDeslizables, 0); modalSucio = false; $('#mt').textContent = t; $('#mb').innerHTML = html; $('#modal').hidden = false; const f = $('#mb input,#mb select,#mb textarea,#mb button'); if (f) f.focus(); }
function closeModal() { $('#modal').hidden = true; }
document.addEventListener('keydown', e => { if (e.key === 'Escape' && !$('#modal').hidden && $('#dlg')?.hidden !== false) cerrarModalUsuario(); });
// v0.29: cerrar con Escape o con «Cerrar» arriba no borra en silencio lo que se escribió en un formulario
let modalSucio = false;
document.addEventListener('input', e => { if (e.target?.closest?.('#mb') && !e.target.readOnly) modalSucio = true; });
async function cerrarModalUsuario() {
  if (window.cargandoExcel) return toast('Espere a que termine de guardar la carga de estudiantes');
  if (modalSucio && $('#mb')?.querySelector('input:not([type=checkbox]):not([type=radio]):not([type=file]),textarea,select') && !(await confirmar('¿Cerrar sin guardar? Se perderá lo que escribió en esta ventana.', 'Sí, cerrar sin guardar'))) return;
  closeModal();
}
window.cerrarModalUsuario = cerrarModalUsuario;
// mensajes del navegador en español (campos obligatorios, correos, longitudes)
document.addEventListener('invalid', e => {
  const el = e.target, v = el.validity; if (!v) return;
  el.setCustomValidity(v.valueMissing ? 'Complete este campo' : v.typeMismatch && el.type === 'email' ? 'Escriba un correo válido, por ejemplo nombre@correo.com' : v.tooShort ? `Escriba al menos ${el.minLength} caracteres (lleva ${el.value.length})`
    : v.rangeUnderflow ? `El valor mínimo es ${el.min}` : v.rangeOverflow ? `El valor máximo es ${el.max}` : v.stepMismatch ? 'Escriba un número entero' : v.badInput ? 'Escriba un número válido' : v.patternMismatch ? 'Revise el formato' : '');
}, true);
document.addEventListener('input', e => { if (e.target?.setCustomValidity) e.target.setCustomValidity(''); }, true);
// Matrícula: al escribir la fecha de nacimiento se sugiere el tipo de documento según la edad (RC menor de 7, TI de 7 a 17, CC desde 18)
document.addEventListener('change', e => {
  if (e.target?.id !== 'fNac' || !e.target.value) return;
  const td = $('#fTd'); if (!td || td.dataset.tocado) return;
  const ed = Math.floor((Date.now() - new Date(e.target.value + 'T12:00:00')) / 31557600000);
  const v = ed < 7 ? 'RC' : ed < 18 ? 'TI' : 'CC'; if ([...td.options].some(o => o.value === v)) td.value = v;
});
document.addEventListener('input', e => { if (e.target?.id === 'fTd') e.target.dataset.tocado = '1'; });
let lastDocs = '', lastTitulo = '';
function showDocs(html, titulo, archivo) {
  if (isDoc() && modo === 'colegio') return toast('Los documentos los generan coordinación, secretaría y rectoría');
  html = conPie(html); lastDocs = html; lastTitulo = archivo || titulo || ''; openModal(titulo || 'Vista previa', `<div class="toolbar"><button class="btn" type="button" onclick="printDocs()">Imprimir o guardar en PDF</button></div>${html}`); }
function printDocs() {
  if (isDoc() && modo === 'colegio') return;
  $('#print').innerHTML = conPie(lastDocs);
  const t0 = document.title; if (lastTitulo) document.title = lastTitulo.replace(/[\\/:*?"<>|]/g, '');
  window.print(); setTimeout(() => { document.title = t0; }, 1500);
}

function msg(e) {
  if (!e) return 'Ocurrió un error inesperado';
  const m = e.message || String(e);
  if (e.code === '42501' || /row-level security|permission denied/i.test(m)) return 'No tiene permiso para esta acción';
  if (e.code === '23505' || /duplicate key/i.test(m)) return 'Ya existe un registro con esos datos';
  if (e.code === '23503') return 'El registro está relacionado con otros datos y no se puede eliminar';
  if (/Failed to fetch|NetworkError/i.test(m)) return 'Sin conexión. Revise su conexión a internet e intente de nuevo';
  if (/JWT|AuthRequired/i.test(m)) return 'Su sesión expiró. Vuelva a iniciar sesión';
  if (e.code === '23514' || /check constraint/i.test(m)) {
    // decir cuál dato: el nombre de la regla trae la columna (p. ej. conceptos_valor_check)
    const c = (m.match(/"[a-z_]+?_([a-z_]+)_check"/) || [])[1], CAMPO = { valor: 'el valor (debe ser 0 o mayor)', peso: 'el porcentaje', motivo: 'el motivo', fecha: 'la fecha', mes_hasta: 'el mes final', mes_desde: 'el mes inicial', nota: 'la calificación (de 0 a 100)', inicial: 'la cuota inicial', total: 'el total' };
    return c ? `Revise ${CAMPO[c] || 'el campo «' + c.replace(/_/g, ' ') + '»'}: el dato escrito no es válido` : 'Algún dato no es válido. Revise los valores escritos (números, fechas o textos demasiado largos)';
  }
  if (e.code === '23502' || /not-null/i.test(m)) return 'Falta un dato obligatorio';
  if (e.code === '22P02' || /invalid input syntax/i.test(m)) return 'Hay un dato con un formato que no es válido';
  if (/^[\x00-\x7F]+$/.test(m) && /\b(the|violates|relation|column|function|error|failed|null)\b/i.test(m)) return 'No se pudo completar la acción. Intente de nuevo; si continúa, comuníquese con soporte';
  return m;
}
// v0.34/v0.35: campos de dinero con separador de miles mientras se escribe (1.250.000), siempre en pesos enteros.
// v0.35 (Prueba Ácida 8): lo que se ve es exactamente lo que se registra. Nunca se borra ni se cambia lo que la persona escribe:
// si el valor no es válido (signo menos, coma o punto con centavos, puntos mal puestos) queda tal cual, en rojo, con el motivo
// debajo, y los botones de guardar de esa ventana no actúan hasta corregirlo.
const DIN = 'type="text" inputmode="numeric" data-din autocomplete="off" maxlength="17"';
const CENT = 'Sin centavos: escriba el valor en pesos enteros (los puntos de mil se ponen solos)';
function evalDin(v) {
  v = String(v ?? '').trim();
  if (!v) return { ok: true, d: '' };
  if (/-/.test(v)) return { ok: false, m: 'El valor no puede ser negativo: quite el signo menos' };
  if (/,/.test(v)) return { ok: false, m: CENT };
  if (/^\d+$/.test(v)) return { ok: true, d: v.replace(/^0+(?=\d)/, '') };
  if (/^\d{1,3}(\.\d{3})+$/.test(v)) return { ok: true, d: v.replace(/\./g, '').replace(/^0+(?=\d)/, '') };
  if (/^[\d.]+$/.test(v) && /\.\d{1,2}$/.test(v)) return { ok: false, m: CENT };
  return { ok: false, m: 'Revise el valor: escriba solo números (los puntos de mil se ponen solos)' };
}
// algún campo de dinero visible con un valor no válido: se marca, se avisa y no se guarda
const dinMalEn = () => { const m = [...document.querySelectorAll('input[data-din]')].find(i => !evalDin(i.value).ok); if (!m) return false; marcarDin(m); toast(m._dinMsg); try { m.focus(); } catch {} return true; };
// cifras del valor si es válido; 'NaN' si no lo es (así nunca se registra otro valor)
const dinV = el => { const r = evalDin(el?.value); return r.ok ? r.d : 'NaN'; };
function marcarDin(el) {
  const r = evalDin(el.value); el.classList.toggle('din-mal', !r.ok); el._dinMsg = r.ok ? '' : r.m;
  let m = el.parentElement?.querySelector(':scope > .din-msg');
  if (!r.ok) { if (!m) { m = document.createElement('small'); m.className = 'din-msg'; el.insertAdjacentElement('afterend', m); } m.textContent = r.m; } else m?.remove();
  return r;
}
function fmtDin(el) {
  const r = evalDin(el.value);
  if (r.ok && r.d) {   // solo se reformatea un valor válido (mismo número, con sus puntos de mil)
    const f = Number(r.d).toLocaleString('es-CO');
    if (el.value !== f) {
      const pos = el.selectionStart, antes = pos == null ? null : el.value.slice(0, pos).replace(/\D/g, '').length;
      el.value = f;
      if (antes != null && document.activeElement === el) { let i = 0, n = 0; while (i < f.length && n < antes) { if (/\d/.test(f[i])) n++; i++; } try { el.setSelectionRange(i, i); } catch {} }
    }
  }
  marcarDin(el);
}
document.addEventListener('input', ev => {
  const el = ev.target; if (!el?.dataset || el.dataset.din === undefined) return;
  if (ev.inputType === 'insertText' && ev.data && /[^\d.,\- ]/.test(ev.data) && ev.data.length === 1) {   // v0.36: una letra tecleada no entra (solo números)
    const i = el.selectionStart - 1; if (i >= 0 && el.value[i] === ev.data) { el.value = el.value.slice(0, i) + el.value.slice(i + 1); try { el.setSelectionRange(i, i); } catch {} }
    toast('Este campo es solo para números');
  }
  const v = el.value;
  if (!/\./.test(v)) el._manual = false;
  if (ev.inputType === 'insertText' && ev.data === '.') el._manual = true;   // un punto escrito a mano: no se reacomoda mientras se escribe
  // una cifra tecleada o un borrado sobre un valor con nuestros puntos: se reacomodan los puntos de mil; lo pegado solo si es válido
  const uno = (ev.inputType === 'insertText' && /^\d$/.test(ev.data || '')) || /^delete/.test(ev.inputType || '');
  if (!el._manual && uno && /^[\d.]+$/.test(v)) { const d = v.replace(/\./g, '').replace(/^0+(?=\d)/, ''); const f = d ? Number(d).toLocaleString('es-CO') : ''; if (f !== v) { const pos = el.selectionStart, antes = pos == null ? 0 : v.slice(0, pos).replace(/\D/g, '').length; el.value = f; let i = 0, n = 0; while (i < f.length && n < antes) { if (/\d/.test(f[i])) n++; i++; } try { el.setSelectionRange(i, i); } catch {} } marcarDin(el); }
  else fmtDin(el);
}, true);
document.addEventListener('change', ev => {
  const el = ev.target; if (!el?.dataset || el.dataset.din === undefined) return;
  el._manual = false; const r = marcarDin(el); if (!r.ok) toast(r.m);
}, true);
// con un valor de dinero mal escrito, los botones de guardar/registrar de esa ventana no actúan (los de Cancelar, Cerrar y Volver sí)
document.addEventListener('click', ev => {
  const b = ev.target?.closest?.('button'); if (!b || b.classList.contains('ghost') || b.classList.contains('linkbtn')) return;
  const box = b.closest('#mb, .dlg-box, #view'); const mal = box ? [...box.querySelectorAll('input[data-din]')].find(i => !i.disabled && !evalDin(i.value).ok) : null;
  box?.querySelectorAll('input[data-din].din-mal').forEach(i => { if (i !== mal) marcarDin(i); });   // los que se corrigieron por programa dejan de estar en rojo
  if (!mal) return;
  marcarDin(mal);
  ev.preventDefault(); ev.stopPropagation(); toast(mal._dinMsg || 'Revise el valor'); try { mal.focus(); } catch {}
}, true);
async function q(p) { const { data, error } = await p; if (error) throw error; return data; }
// Para cambios: si la base no cambió ninguna fila (sin permiso o registro inexistente) se avisa en vez de decir "guardado"
// Revisión 21 oct: los datos y nombres siempre en MAYÚSCULA. Lo que se escribe en una casilla de datos se ve en mayúscula
// al instante (la base también lo guarda así, SQL 031). Quedan como se escriben: correos, contraseñas, enlaces, llaves,
// referencias de pago, títulos y textos de comunicados y del campus, y las respuestas de los cuestionarios.
const SIN_MAYUS = new Set(['bkId', 'mpBoU', 'mpLlV', 'tUrl', 'iUrl', 'iWeb', 'fEmail', 'cTit', 'eeTit', 'auT', 'iTit', 'uTit', 'peResp', 'tNota',
  'cRef', 'pcRef', 'sRef', 'pRef', 'aCod', 'mpEfTxt', 'prOp', 'dsRef']);
function mayusOk(el) {
  if (!el || el.tagName !== 'INPUT' || el.readOnly || el.dataset.libre !== undefined || el.dataset.din !== undefined) return false;
  if (!['text', 'tel', ''].includes((el.getAttribute('type') || '').toLowerCase())) return false;   // las búsquedas quedan como se escriben
  if (SIN_MAYUS.has(el.id) || /^(qz|qq|qa|qe|ec-|rs_)/.test(el.id) || /\b(qe-[lor]|hHora)\b/.test(el.className)) return false;
  return !/email|password|url/.test(el.autocomplete || '');
}
document.addEventListener('input', ev => {
  const el = ev.target; if (ev.isComposing || !mayusOk(el)) return;
  const v = el.value, u = v.toLocaleUpperCase('es-CO'); if (v === u) return;
  const a = el.selectionStart, b = el.selectionEnd; el.value = u; try { el.setSelectionRange(a, b); } catch {}
}, true);
async function uno(p) { const d = await q(p); if (d == null || (Array.isArray(d) && !d.length)) { const e = new Error('No tiene permiso para cambiar este dato, o el registro ya no existe. Recargue la página e intente de nuevo'); e.code = '42501'; throw e; } return d; }
async function all(make) { // lee todas las filas en bloques de 1000
  const out = []; for (let i = 0; ; i += 1000) { const d = await q(make().range(i, i + 999)); out.push(...d); if (d.length < 1000) return out; }
}
const chunks = (a, n) => { const r = []; for (let i = 0; i < a.length; i += n) r.push(a.slice(i, i + n)); return r; };
// ECC (8 dic 2026): lecturas opcionales. Si fallan, la pantalla sigue pero se AVISA que los datos pueden estar incompletos
let opcAviso = 0;
async function opc(p, que, def = []) {
  try { return await p; } catch (e) {
    console.error('No se pudo cargar', que, e);
    if (Date.now() - opcAviso > 8000) { opcAviso = Date.now(); setTimeout(() => toast(`No se pudo cargar ${que}. Los datos en pantalla pueden estar incompletos: recargue la página (F5).`), 300); }
    return def;
  }
}
async function guard(fn, okMsg) { try { const r = await fn(); if (okMsg) toast(okMsg); return r; } catch (e) { if (!['P0001', '23514', '23505', '42501'].includes(e?.code)) console.error(e); /* v0.30: los avisos de validación ya se muestran en español; no van a la consola */ if (demoVieja()) { renovarDemo(); return undefined; } toast(msg(e)); return undefined; } }

/* =====================================================================
   Estado
   ===================================================================== */
const DIR = ['rector', 'coordinador', 'secretaria'];
const ROL_DESC = { rector: 'Ve y administra todo: matrícula, calificaciones, pagos, usuarios, parametrización y cierre del año.',
  coordinador: 'Parte académica y de convivencia: calificaciones, asistencia, boletines, observador, horario y comunicados.',
  secretaria: 'Matrícula, fichas de estudiantes, certificados, libros reglamentarios y pagos.', tesoreria: 'Pagos, cartera, recibos y paz y salvo.',
  docente: 'Sus cursos: califica, toma asistencia, escribe observaciones y envía comunicados a sus grupos.',
  acudiente: 'Información de sus hijos: comunicados, horario, excusas, estado de cuenta, calificaciones y boletines.',
  estudiante: 'Su campus virtual (clases, tareas y cuestionarios), gemas, horario, comunicados y calificaciones.' };
const tRec = () => S?.k?.titulo_rector || 'Rector(a)';   // v0.43: «Director(a)» en colegios sin bachillerato
const rolLbl = m => m?.cargo || ROL_TXT[m?.rol] || m?.rol || '';   // v0.43: nombre del cargo propio
const ROL_TXT = { rector: 'Rector(a)', coordinador: 'Coordinador(a)', secretaria: 'Secretaría', tesoreria: 'Tesorería', docente: 'Docente', acudiente: 'Acudiente', estudiante: 'Estudiante' };
const PAGOS_ROLES = ['rector', 'secretaria', 'tesoreria'];
const NIVELES = { preescolar: 'Preescolar', primaria: 'Primaria', secundaria: 'Básica secundaria', media: 'Media', ciclos: 'Bachillerato por ciclos (CLEI)' };
const PRE_VAL = { Superior: 96, Alto: 85, 'Básico': 70, Bajo: 50 };
const DESC = { Superior: 'Alcanza de manera excepcional los logros propuestos para la dimensión.', Alto: 'Alcanza satisfactoriamente los logros propuestos.', 'Básico': 'Alcanza los logros mínimos con apoyo ocasional.', Bajo: 'Requiere acompañamiento para alcanzar los logros propuestos.' };

let me = null;            // usuario autenticado
let superadmin = false;
let ctxs = [];            // membresías del usuario
let ctx = null;           // membresía activa
let modo = 'colegio';     // 'colegio' | 'plataforma'
let view = 'inicio';
let S = null;             // datos del colegio activo
const sel = { g: '', a: '', p: 0, fecha: '', fg: '', q: '' };

function resetS() {
  S = { k: null, grupos: [], asigs: [], ests: [], misGrupos: [], misAsig: {}, miembros: null, dg: [], acud: null,
        notas: {}, asis: {}, obs: {}, logros: {}, loadedG: new Set(), susc: null,
        acts: [], nact: {}, rec: {}, asisC: {}, coms: null, lect: {}, dirGrupos: [] };
}
const isDir = () => ctx && DIR.includes(ctx.rol);
const isDoc = () => ctx && ctx.rol === 'docente';
const isFam = () => ctx && (ctx.rol === 'acudiente' || ctx.rol === 'estudiante');
const isTes = () => ctx && ctx.rol === 'tesoreria';
// Permisos por cargo (revisión 20 oct): cada colegio los ajusta en Parametrización › Permisos; la base los aplica igual
const PERM_DEF = { pagos: ['rector', 'secretaria', 'tesoreria'], pagos_ver: ['rector', 'secretaria', 'tesoreria'], costos: ['rector', 'tesoreria'],
  matricula: ['rector', 'coordinador', 'secretaria'], contactos: ['rector', 'coordinador', 'secretaria'], citas: ['rector', 'coordinador'], autorizaciones: ['rector', 'coordinador'], becas: ['rector'], anular: ['rector'],
  aprobar_acuerdos: ['rector'], calificar: ['rector', 'coordinador'], excusas: ['rector', 'coordinador'], comunicar: ['rector', 'coordinador', 'secretaria', 'docente'], aprobar_recup: [] };
const PERM_TXT = { pagos: ['Registrar pagos', 'Registrar pagos, confirmar comprobantes de las familias y administrar la tienda'],
  anular: ['Anular recibos', 'Anular un recibo ya registrado (con motivo). Separado de registrar: así quien recibe el dinero no anula su propio recibo'],
  pagos_ver: ['Ver la cartera', 'Ver pagos, cartera y estados de cuenta sin poder cambiarlos'],
  costos: ['Costos y medios de pago', 'Resolución de costos, conceptos de cobro, día límite y medios de pago'],
  matricula: ['Matrícula', 'Matricular, editar fichas y registrar retiros'], contactos: ['Contactos y recogida', 'Registrar contactos de emergencia y personas autorizadas para recoger'],
  citas: ['Citas de otros', 'Confirmar, cambiar o reasignar citas pedidas a otra persona'], autorizaciones: ['Cambios de autorizaciones', 'Aprobar o negar cuando una familia pide cambiar su respuesta'],
  becas: ['Becas y descuentos', 'Asignar y anular becas, subsidios y descuentos en la pensión o la matrícula'],
  aprobar_acuerdos: ['Aprobar acuerdos de pago', 'Los acuerdos de pago que registre alguien sin este permiso quedan pendientes de su visto bueno antes de devolverle el acceso a la familia'],
  calificar: ['Corregir calificaciones', 'Cambiar calificaciones de cualquier curso, también de periodos ya cerrados (queda registrado quién y cuándo). Los docentes siempre califican sus asignaturas mientras el periodo está abierto'],
  excusas: ['Aprobar excusas', 'Aprobar o rechazar las excusas de las familias (justifican las fallas en todas las asignaturas). El director(a) de grupo siempre puede aprobar las de su curso'],
  comunicar: ['Comunicados sin revisión', 'Publicar comunicados directamente. Los de quien no tenga este permiso quedan pendientes hasta que coordinación o rectoría los aprueben. Tesorería no publica comunicados'],
  aprobar_recup: ['Aprobar recuperaciones', 'Si marca algún cargo, la nota de recuperación que registre un docente solo cuenta cuando ese cargo la aprueba. Si no marca ninguno, cuenta de inmediato'] };
const permRoles = k => S?.k?.permisos?.[k] ?? PERM_DEF[k] ?? [];
const puede = k => !!ctx && permRoles(k).includes(ctx.rol);
const manejaPagos = () => puede('pagos');
const vePagos = () => puede('pagos') || puede('pagos_ver');
const isAcud = () => ctx && ctx.rol === 'acudiente';
const est = id => S.ests.find(e => e.id === id);
const grupo = id => S.grupos.find(g => g.id === id);
const nom = e => `${e.nombres} ${e.apellidos}`;
const asigsDe = g => S.asigs.filter(a => a.nivel === g.nivel && (!a.grados?.length || a.grados.includes(g.grado))).sort((a, b) => a.orden - b.orden);
// Asignaturas que puede calificar el usuario: el docente solo las asignadas (null = todas las del grupo)
const asigsVis = g => { const m = isDoc() ? S.misAsig[g.id] : null; return m ? asigsDe(g).filter(a => m.includes(a.id)) : asigsDe(g); };
// Enlace de WhatsApp: número colombiano de 10 dígitos recibe el indicativo 57
function waLink(tel, txt) { let d = String(tel || '').replace(/\D/g, ''); if (d.length === 10) d = '57' + d; return `https://wa.me/${d}?text=${encodeURIComponent(txt)}`; }
const waBtn = (tel, txt, l = 'Enviar por WhatsApp') => `<a class="btn wa" href="${esc(waLink(tel, txt))}" target="_blank" rel="noopener">${l}</a>`;
const estsDe = gid => S.ests.filter(e => e.grupo_id === gid && e.estado === 'Activo' && !e.control).sort((a, b) => a.apellidos.localeCompare(b.apellidos, 'es'));
const periodos = () => S.k.periodos || [];
// v0.23: un curso de ciclos semestral (CLEI 5 y 6) usa solo sus periodos (1-2 o 3-4)
// v0.23.1: los cursos de ciclos tienen su propio calendario (colegios.periodos_ciclos y periodo_actual_ciclos)
const calCiclos = () => S.k.periodos_ciclos?.length ? S.k.periodos_ciclos : null;
const calG = g => g && g.nivel === 'ciclos' && calCiclos() ? calCiclos() : periodos();
const paG = g => g && g.nivel === 'ciclos' && calCiclos() ? (S.k.periodo_actual_ciclos || 1) : S.k.periodo_actual;
const perG = g => { const c = calG(g); return g?.periodos?.length ? c.filter(p => g.periodos.includes(p.n)) : c; };
const perEst = e => perG(grupo(est(e)?.grupo_id));
// v0.29: un periodo está «publicado» para las familias cuando ya pasó su cierre de calificaciones (o su fin), o ya no es el periodo en curso
//          sin fechas, se publica el periodo en curso y los anteriores (como antes)
const perPublicado = (g, n) => { const p = perG(g).find(x => x.n === +n); if (!p) return false; const f = p.cierre || p.fin; return f ? f < hoy() : +n <= paG(g); };
// Lo que le falta al año de un estudiante: periodos sin ninguna nota, asignaturas sin todas sus notas y periodos que aún no cierran
function faltaAnio(eid) {
  const g = grupo(est(eid)?.grupo_id); if (!g || g.nivel === 'preescolar') return { perSin: [], asigSin: [], abiertos: [], incompleto: false };
  const as = asigsDe(g), ps = perG(g);
  const perSin = ps.filter(p => !as.some(a => nota(eid, a.id, p.n) != null));
  const asigSin = as.filter(a => ps.some(p => nota(eid, a.id, p.n) == null));
  const abiertos = ps.filter(p => !perPublicado(g, p.n));
  return { perSin, asigSin, abiertos, incompleto: perSin.length > 0 || asigSin.length > 0 };
}
// Calendarios que ve cada usuario: la familia, el de su curso; el personal, el del colegio y (si hay) el de los ciclos
const calsVis = () => { if (isFam()) { const g = grupo(est(propio())?.grupo_id); return [[perG(g), '']]; } return calCiclos() ? [[periodos(), ''], [calCiclos(), ' (ciclos)']] : [[periodos(), '']]; };
const escala = () => S.k.escala || [];
// v0.35: el estudiante tiene al menos una calificación (o valoración) en ese periodo
const conNotas = (eid, n) => { const g = grupo(est(eid)?.grupo_id); return !!g && asigsDe(g).some(a => nota(eid, a.id, +n) != null); };
const primerConEst = gs => gs.find(g => (S.ests || []).some(e => e.grupo_id === g.id && e.estado === 'Activo' && !e.control)) || gs[0];
function gruposVis() {
  if (isDir()) return S.grupos;
  if (isDoc()) return S.grupos.filter(g => S.misGrupos.includes(g.id) || S.dirGrupos.includes(g.id));
  return [];
}
const propio = () => isFam() ? ctx.estudiante_id : null;

/* ---------- Cálculos académicos ---------- */
function notaRaw(e, a, p) { const v = S.notas[`${e}|${a}|${p}`]; return v == null ? null : +v; }
// Nota efectiva: si hay recuperación con nota, vale la mayor (Decreto 1290)
function nota(e, a, p) { const v = notaRaw(e, a, p), r = S.rec[`${e}|${a}|${p}`]; return r?.nota != null && r.aprobada !== false && (v == null || +r.nota > v) ? +r.nota : v; }
function defin(e, a, hasta) { let s = 0, w = 0; perEst(e).forEach(p => { if (hasta && p.n > hasta) return; const v = nota(e, a, p.n); if (v != null) { s += v * p.peso; w += p.peso; } }); return w ? Math.round(s / w) : null; }
function desem(v, esc) { if (v == null) return ''; const r = Math.round(+v); const x = [...(esc || escala())].sort((a, b) => b.min - a.min).find(s => r >= +s.min); return x ? x.d : 'Bajo'; }
// Escala de 0 a 100 en números enteros (decisión de Ricardo, 18 oct 2026)
const N = v => v == null ? '' : String(Math.round(+v));
function leerNota(raw) {
  const t = String(raw ?? '').trim().replace(',', '.');
  if (t === '') return { v: null };
  const n = Number(t);
  if (!isFinite(n) || n < 0 || n > 100) return { err: 'Escriba un número entero de 0 a 100' };
  if (!Number.isInteger(n)) return { err: `La escala es de números enteros, sin decimales: escriba ${Math.round(n)} o el entero que corresponda. No se guardó ${t}` };
  return { v: n };
}
const NOTA_ATTR = 'type="number" inputmode="numeric" step="1" min="0" max="100"';
const chip = v => v == null ? '<span class="muted">Sin calificación</span>' : `<span class="d d-${desem(v)}">${N(v)} ${desem(v)}</span>`;
const porClase = () => !!S.k?.asistencia_por_clase;
// v0.30: el boletín de un periodo cuenta las fallas hasta el fin de ese periodo (no las del siguiente)
function fallas(eid, hasta) { let n = 0; Object.entries(porClase() ? S.asisC : S.asis).forEach(([k, v]) => { const p = k.split('|'); if (p[1] === eid && v === 'A' && (!hasta || p[0] <= hasta)) n++; }); return n; }
function fallasAsig(eid, aid) { let n = 0; Object.entries(S.asisC).forEach(([k, v]) => { const [, e, a] = k.split('|'); if (e === eid && a === aid && v === 'A') n++; }); return n; }
function promedio(eid, hasta) { const g = grupo(est(eid).grupo_id); const v = asigsDe(g).map(a => defin(eid, a.id, hasta)).filter(x => x != null); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null; }
function perdidas(eid) { const g = grupo(est(eid).grupo_id); if (!g || g.nivel === 'preescolar') return []; return asigsDe(g).filter(a => { const v = defin(eid, a.id); return v != null && desem(v) === 'Bajo'; }); }

/* =====================================================================
   Carga de datos
   ===================================================================== */
// v0.36 (seguridad): la fila del colegio se lee solo con las columnas que cualquier miembro puede ver (SQL 050: permisos por columna);
// lo reservado (permisos, firma, llave de Bold, código de admisiones, plan y fechas de pago) llega por colegio_privado según el cargo
const COLS_K = 'id,nombre,nit,dane,resolucion,ciudad,direccion,telefono,rector_nombre,secretaria_nombre,anio,periodo_actual,max_perdidas,periodos,escala,activo,creado_en,web,lema,logo,dia_limite_pago,politica_datos,asistencia_por_clase,demo,restringir_morosos,pago_efectivo,pago_efectivo_texto,pago_llave,pago_llave_valor,pago_llave_titular,pago_bold,pago_bold_url,red_facebook,red_instagram,red_youtube,red_tiktok,tienda_activa,tienda_texto,atencion,campus_activo,campus_grados,gemas_activas,pago_bold_auto,cierre_inactividad,horario_cfg,doc_precios,contrato_cfg,periodos_ciclos,periodo_actual_ciclos,admisiones_abiertas,admision_anio,admision_grados,admision_texto,matricula_linea,matricula_anio,matricula_hasta,grados_cfg,restringir_estudiante,titulo_rector,campus_nombre,campus_banner,campus_desde,aviso_emergente';
async function leerColegio(id) {
  const [k, pr] = await Promise.all([q(db.from('colegios').select(COLS_K).eq('id', id).single()), opc(q(db.rpc('colegio_privado', { p_colegio: id })), 'la configuración reservada del colegio', {})]);
  if (!k?.id) return null;   // v0.43.3: sin la fila del colegio no se arma un colegio a medias
  return { ...k, ...(pr || {}) };
}
async function cargarColegio(intento = 0) {
  resetS();
  const c = ctx.colegio_id;
  const [k, grupos, asigs, ests] = await Promise.all([
    leerColegio(c),
    all(() => db.from('grupos').select('*').eq('colegio_id', c).order('grado').order('nombre')),
    all(() => db.from('asignaturas').select('*').eq('colegio_id', c).order('nivel').order('orden')),
    all(() => db.from('estudiantes').select('*').eq('colegio_id', c).order('apellidos').order('nombres').order('id')),
  ]);
  // Tras un rato sin uso, Neon puede tardar en responder la primera consulta: se reintenta.
  // Recién creado un perfil o renovada la demostración, la base puede tardar un momento en mostrar los cursos: se reintenta
  // v0.43.3: justo después de iniciar sesión, a veces el colegio llegaba sin el año en curso («Matrículas undefined»): se reintenta
  if ((!k || k.anio == null) && intento < 4) { await new Promise(r => setTimeout(r, 1200)); return cargarColegio(intento + 1); }
  if (k && k.anio == null) { let ya = false; try { ya = sessionStorage.getItem('genesis:recarga') === '1'; sessionStorage.setItem('genesis:recarga', '1'); } catch {} if (!ya) { location.reload(); return new Promise(() => {}); } }
  try { sessionStorage.removeItem('genesis:recarga'); } catch {}
  if (k && !grupos.length && intento < 3) {
    const r = await q(db.rpc('estado_colegio', { p_colegio: c })).catch(() => null);
    if (k.demo || +r?.activos > 0) { await new Promise(r2 => setTimeout(r2, 1500)); return cargarColegio(intento + 1); }
  }
  if (!k) throw new Error('No se pudo cargar el colegio. Intente de nuevo en unos segundos.');
  // Revisión 20 oct: a veces la lista de estudiantes llegaba vacía aunque el colegio sí tiene estudiantes
  // (la pantalla quedaba "sin estudiantes" hasta recargar). Si el conteo del colegio dice que hay activos
  // y este perfil debe verlos, se vuelve a pedir la lista antes de mostrar nada.
  if (k && !ests.length && (isDir() || vePagos()) && intento < 4) {
    const r = await q(db.rpc('estado_colegio', { p_colegio: c })).catch(() => ({ activos: 1 }));   // ECC: si no se puede confirmar, se reintenta
    if (+r?.activos > 0) { console.warn('Estudiantes vacíos con', r.activos, 'activos: se reintenta', intento + 1); await new Promise(r2 => setTimeout(r2, 900 * (intento + 1))); return cargarColegio(intento + 1); }
  }
  if (k && !ests.length && (isDir() || vePagos()) && intento >= 4) {
    const r = await q(db.rpc('estado_colegio', { p_colegio: c })).catch(() => ({ activos: 1 }));
    if (+r?.activos > 0) throw new Error('No se pudo cargar la lista de estudiantes. Recargue la página (tecla F5) o intente de nuevo en unos segundos.');
  }
  Object.assign(S, { k, grupos, asigs, ests, diaCarga: hoy() });
  if (isDoc()) {
    const dg = await q(db.from('docente_grupos').select('grupo_id,asignatura_id').eq('miembro_id', ctx.id));
    S.misGrupos = [...new Set(dg.map(x => x.grupo_id))];
    S.misGrupos.forEach(g => { const l = dg.filter(x => x.grupo_id === g); S.misAsig[g] = l.some(x => !x.asignatura_id) ? null : l.map(x => x.asignatura_id); });
    S.dirGrupos = grupos.filter(g => g.director_miembro_id === ctx.id).map(g => g.id);
  }
  S.estado = await q(db.rpc('estado_colegio', { p_colegio: c })).catch(() => null);
  if (isFam()) { await cargarComs().catch(() => {}); S.fam = await q(db.rpc('mi_situacion_familia', { p_colegio: c })).catch(() => []); }
  if (isFam() || atiende() || manejaPagos()) await cargarNovedades();
  mostrarAvisoEmergente();
}
async function cargarGrupo(gid, force) {
  if (!gid || (S.loadedG.has(gid) && !force)) return;
  const ids = S.ests.filter(e => e.grupo_id === gid).map(e => e.id);
  for (const part of chunks(ids, 60)) {
    const [ns, as, os] = await Promise.all([
      all(() => db.from('notas').select('estudiante_id,asignatura_id,periodo,valor').eq('anio', S.k.anio).in('estudiante_id', part).order('estudiante_id').order('asignatura_id').order('periodo')),
      all(() => db.from('asistencia').select('estudiante_id,fecha,estado').gte('fecha', `${S.k.anio}-01-01`).lte('fecha', `${S.k.anio}-12-31`).in('estudiante_id', part).order('estudiante_id').order('fecha')),
      all(() => db.from('observaciones').select('estudiante_id,periodo,texto').eq('anio', S.k.anio).in('estudiante_id', part).order('estudiante_id').order('periodo')),
    ]);
    ns.forEach(n => S.notas[`${n.estudiante_id}|${n.asignatura_id}|${n.periodo}`] = +n.valor);
    as.forEach(a => S.asis[`${a.fecha}|${a.estudiante_id}`] = a.estado);
    os.forEach(o => S.obs[`${o.estudiante_id}|${o.periodo}`] = o.texto);
    const [na, rc, ac] = await Promise.all([
      all(() => db.from('notas_act').select('actividad_id,estudiante_id,valor').in('estudiante_id', part).order('actividad_id').order('estudiante_id')),
      all(() => db.from('recuperaciones').select('*').eq('anio', S.k.anio).in('estudiante_id', part).order('estudiante_id').order('asignatura_id').order('periodo')),
      porClase() ? all(() => db.from('asistencia_clase').select('estudiante_id,asignatura_id,fecha,estado').gte('fecha', `${S.k.anio}-01-01`).lte('fecha', `${S.k.anio}-12-31`).in('estudiante_id', part).order('estudiante_id').order('fecha').order('asignatura_id')) : [],
    ]);
    na.forEach(n => S.nact[`${n.actividad_id}|${n.estudiante_id}`] = +n.valor);
    rc.forEach(r => S.rec[`${r.estudiante_id}|${r.asignatura_id}|${r.periodo}`] = r);
    ac.forEach(a => S.asisC[`${a.fecha}|${a.estudiante_id}|${a.asignatura_id}`] = a.estado);
  }
  const acts = await all(() => db.from('actividades').select('*').eq('grupo_id', gid).eq('anio', S.k.anio).order('orden').order('creado_en'));   // ECC: sin respaldo vacío (borraría calificaciones al recalcular)
  S.acts = S.acts.filter(x => x.grupo_id !== gid).concat(acts);
  const lg = await all(() => db.from('logros').select('asignatura_id,periodo,texto,actualizado_nombre,actualizado_en').eq('grupo_id', gid).eq('anio', S.k.anio).order('asignatura_id').order('periodo'));
  S.logrosQ ||= {};
  lg.forEach(x => { S.logros[`${gid}|${x.asignatura_id}|${x.periodo}`] = x.texto; S.logrosQ[`${gid}|${x.asignatura_id}|${x.periodo}`] = x; });
  S.loadedG.add(gid);
}
async function cargarMiembros() {
  S.miembros = await all(() => db.from('miembros').select('*').eq('colegio_id', ctx.colegio_id).order('rol').order('nombre').order('id'));
  // v0.29: quien no es rector(a) ve a los directivos sin su código de activación
  if (isDir() && !esRector()) { const ds = await q(db.rpc('equipo_directivo', { p_colegio: ctx.colegio_id })).catch(() => []); const ya = new Set(S.miembros.map(m => m.id)); ds.map(x => x.equipo_directivo || x).forEach(m => { if (!ya.has(m.id)) S.miembros.push(m); }); }
  S.dg = await all(() => db.from('docente_grupos').select('*').eq('colegio_id', ctx.colegio_id).order('id'));
}

/* =====================================================================
   Acceso: iniciar sesión, crear cuenta, activar código
   ===================================================================== */
const SG_ICONO = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200" aria-hidden="true"><rect x="4" y="4" width="192" height="192" rx="46" fill="#1E3A4C"/><g stroke="#FFFFFF" stroke-linecap="round"><polygon points="100,42 150.2,71 150.2,129 100,158 49.8,129 49.8,71" fill="none" stroke-opacity=".35" stroke-width="4"/><path d="M100 100L100 42M100 100L150.2 71M100 100L150.2 129M100 100L100 158M100 100L49.8 129M100 100L49.8 71" stroke-width="6"/></g><g fill="#FFFFFF"><circle cx="150.2" cy="71" r="10"/><circle cx="150.2" cy="129" r="10"/><circle cx="100" cy="158" r="10"/><circle cx="49.8" cy="129" r="10"/><circle cx="49.8" cy="71" r="10"/></g><circle cx="100" cy="42" r="13" fill="#E0A21A"/><circle cx="100" cy="100" r="20" fill="#E0A21A"/></svg>';
const SG_CORREO = 'soporte@skynetgenesis.com';
const sgFirma = (oscuro) => `<a class="sg-firma${oscuro ? ' oscuro' : ''}" href="https://skynetgenesis.com" target="_blank" rel="noopener"><span class="sg-ico">${SG_ICONO}</span><span>Una aplicación de<br><b class="sg-a">SKYNET</b> <b class="sg-b">GENESIS</b></span></a>`;
const SG_PIE = `<div class="pie-sg">${SG_ICONO}<span>Documento generado con Colegio-IA · <b>SkyNet Genesis</b> · ${SG_CORREO} · WhatsApp 304 437 5758</span></div>`;
const conPie = html => String(html).replace(/(<section class="doc[^"]*">[\s\S]*?)(<\/section>)/g, (m, a, b) => a.includes('pie-sg') ? m : a + SG_PIE + b);
const brand = `<div class="brand"><span class="brand-mark" aria-hidden="true"></span><span class="brand-txt"><span class="brand-name">Colegio-IA</span><span class="brand-sub">Instituciones Educativas</span></span></div>`;
let authMode = 'login';
function authScreen(extra) {
  document.body.classList.add('is-auth');
  $('#app').hidden = true; $('#auth').hidden = false;
  let body = '';
  if (authMode === 'admision') body = `<div id="admBox"><p class="muted">Cargando la solicitud de admisión…</p></div>`;
  if (authMode === 'verificar') body = `<div id="verBox"><p class="muted">Verificando el documento…</p></div>`;
  if (authMode === 'login') body = `${admAviso()}${verifAviso()}<h2>Iniciar sesión</h2>
    <form onsubmit="event.preventDefault();doLogin()">
      <label class="field"><span>Correo electrónico</span><input id="lEmail" type="email" autocomplete="username" required></label>
      <label class="field"><span>Contraseña</span><span class="pw"><input id="lPass" type="password" autocomplete="current-password" autocapitalize="off" spellcheck="false" required>${ojo('lPass', true)}</span></label>
      <p class="err" id="aErr" role="alert"></p>
      <button class="btn" type="submit">Entrar</button>
    </form>
    <p class="muted" style="margin-top:14px">${store.get('adm') ? '¿Primera vez? ' : '¿Primera vez? El colegio le entregó un código de activación. '}<button class="linkbtn" type="button" onclick="setAuth('registro')">Cree su cuenta</button></p>
    <details class="verif-pedir"><summary>¿Recibió un certificado de un colegio? Verifíquelo aquí</summary><form class="toolbar" onsubmit="event.preventDefault();pedirVerificar($('#vCod0').value)"><label class="field"><span>Código de verificación del documento (no es el código de activación)</span><input id="vCod0" style="text-transform:uppercase" placeholder="Ej.: AB12-CD34-EF56 (del documento)" required></label><button class="btn ghost" type="submit">Verificar</button></form></details>
    <div class="demo-box"><strong>¿Quiere conocer Colegio-IA?</strong><br><span class="muted">Pruebe gratis el colegio de demostración como directivo, docente, acudiente o estudiante.</span><br><button class="btn wa" type="button" onclick="quiereDemo()">Probar la demostración</button></div>
    <div class="demo-box reg-box"><strong>¿Es directivo de un colegio?</strong><br><span class="muted">Registre su colegio y úselo 15 días gratis, sin tarjeta.</span><br><button class="btn" type="button" onclick="quiereRegistro()">Registrar mi colegio gratis</button> <button class="linkbtn" type="button" onclick="verPlanes()">Ver planes y precios</button></div>`;
  if (authMode === 'colegio') body = `<h2>Registre su colegio · 15 días gratis</h2>${formRegistroHTML()}
    <p class="muted" style="margin-top:14px">Sesión: ${esc(me?.email || '')}. <button class="linkbtn" type="button" onclick="doLogout()">Cerrar sesión</button></p>`;
  if (authMode === 'registro') body = `${admAviso()}${verifAviso()}<h2>${store.get('regcol') ? 'Paso 1 de 2: cree su cuenta' : store.get('demo') ? 'Cree su cuenta para probar Colegio-IA' : 'Crear cuenta'}</h2>
    <p class="muted">${store.get('regcol') ? 'Use su correo y una contraseña. En el paso 2 escribirá los datos del colegio y empieza su prueba gratis de 15 días.' : store.get('demo') ? 'Use su correo y una contraseña. No necesita código: después elige con qué perfil entrar al colegio de demostración.' : store.get('adm') ? 'Cree su cuenta con su correo personal y una contraseña. No necesita código: enseguida llena la solicitud de admisión.' : store.get('verif') ? 'Cree una cuenta gratis con su correo y una contraseña. No necesita código ni pertenecer al colegio: enseguida verá si el documento es auténtico.' : 'Use el mismo correo que registró el colegio. Después escribirá su código de activación.'}</p>
    <form onsubmit="event.preventDefault();doRegistro()">
      <label class="field"><span>Nombre y apellido</span><input id="rNom" autocomplete="name" required placeholder="Ejemplo: María Gómez"></label>
      <label class="field"><span>Correo electrónico</span><input id="rEmail" type="email" autocomplete="username" required></label>
      <label class="field"><span>Contraseña (mínimo 10 caracteres, con letras y números)</span><span class="pw"><input id="rPass" type="password" minlength="10" autocomplete="new-password" autocapitalize="off" spellcheck="false" required>${ojo('rPass', true)}</span></label>
      <label class="field"><span>Repita la contraseña</span><span class="pw"><input id="rPass2" type="password" minlength="10" autocomplete="new-password" autocapitalize="off" spellcheck="false" required>${ojo('rPass2', true)}</span></label>
      <p class="err" id="aErr" role="alert"></p>
      <button class="btn" type="submit">Crear cuenta</button>
    </form>
    <p class="muted" style="margin-top:14px">¿Ya tiene cuenta? <button class="linkbtn" type="button" onclick="setAuth('login')">Inicie sesión</button></p>`;
  const demoSel = `<div class="demo-box"><strong>Colegio de demostración</strong><br><span class="muted">Explore Colegio-IA con datos de ejemplo. Elija con qué perfil quiere entrar:</span>
      <div class="toolbar" style="margin:8px 0 0;justify-content:center"><button class="btn sm" type="button" onclick="entrarDemo('rector')">Rector(a)</button><button class="btn sm" type="button" onclick="entrarDemo('coordinador')">Coordinador(a)</button><button class="btn sm" type="button" onclick="entrarDemo('secretaria')">Secretaría</button><button class="btn sm" type="button" onclick="entrarDemo('tesoreria')">Tesorería</button><button class="btn sm" type="button" onclick="entrarDemo('docente')">Docente</button><button class="btn sm" type="button" onclick="entrarDemo('acudiente')">Acudiente</button><button class="btn sm" type="button" onclick="entrarDemo('estudiante')">Estudiante</button></div></div>`;
  if (authMode === 'activar' && store.get('demo') && !ctxs.length) body = `<h2>Bienvenido(a)${me?.name ? ', ' + esc(me.name.split(' ')[0]) : ''}</h2>${demoSel}
    <div class="demo-box reg-box"><strong>¿Prefiere empezar con su colegio?</strong><br><span class="muted">15 días gratis, sin tarjeta.</span><br><button class="btn" type="button" onclick="quiereRegistro()">Registrar mi colegio gratis</button></div>
    <p class="muted" style="margin-top:14px">¿El colegio le entregó un código? <button class="linkbtn" type="button" onclick="store.del('demo');setAuth('activar')">Escribir código de activación</button> · <button class="linkbtn" type="button" onclick="doLogout()">Cerrar sesión</button></p>`;
  else if (authMode === 'activar') body = `<h2>Active su acceso</h2>
    <p id="actHola">Hola${me?.name ? ', ' + esc(me.name.split(' ')[0]) : ''}. Escriba el código de activación que le entregó el colegio.</p>
    ${extra || ''}
    <div id="miBloqueo"></div><div id="misAdm"></div>
    <div id="regArriba"></div>
    <form id="actForm" onsubmit="event.preventDefault();doActivar()">
      <label class="field"><span>Código de activación (10 letras y números)</span><input id="aCod" autocomplete="one-time-code" style="text-transform:uppercase;letter-spacing:.1em" placeholder="Ejemplo: BA2CH6D7QQ"></label>
      <p class="err" id="aErr" role="alert"></p>
      <div class="toolbar" style="margin:0"><button class="btn" type="submit">Activar</button>${ctxs.length ? '<button class="btn ghost" type="button" onclick="volverApp()">Cancelar</button>' : ''}</div>
    </form>
    ${demoSel}
    <div class="demo-box reg-box reg-abajo"><strong>¿Es directivo de un colegio?</strong><br><span class="muted">Registre su colegio y úselo 15 días gratis, sin tarjeta.</span><br><button class="btn" type="button" onclick="quiereRegistro()">Registrar mi colegio gratis</button></div>
    <p class="muted" style="margin-top:14px">Sesión: ${esc(me?.email || '')}.
      ${ctxs.length ? `<button class="linkbtn" type="button" onclick="volverApp()">Volver</button> ·` : ''}
      ${superadmin ? `<button class="linkbtn" type="button" onclick="irPlataforma()">Superadministrador</button> ·` : ''}
      <button class="linkbtn" type="button" onclick="doLogout()">Cerrar sesión</button></p>`;
  $('#auth').innerHTML = `<div class="auth-box${authMode === 'admision' ? ' adm-box' : ''}">${brand}${body}<div class="auth-sg">${sgFirma()}</div></div>`;
  if (authMode === 'admision') return cargarAdmision();
  if (authMode === 'verificar') return cargarVerificacion();
  if (authMode === 'activar') { cargarMisAdm(); revisarBloqueo(); }
  if (store.get('adm') && $('#admCol')) admNombreColegio();
  const f = $('#auth input'); if (f) f.focus();
}
function setAuth(m) { authMode = m; authScreen(); }
function quiereDemo() { store.set('demo', '1'); setAuth('registro'); }
async function entrarDemo(rol) {
  authErr('');
  await busy('#auth .demo-box .btn', async () => {
    try {
      $('#auth .demo-box').insertAdjacentHTML('beforeend', '<p class="muted" id="demoEsp">Preparando el colegio de demostración…</p>');
      const id = await q(db.rpc('entrar_demo', { p_rol: rol }));
      store.del('demo'); store.set('ctx', id); try { sessionStorage.removeItem('genesis:ir'); } catch {}
      authMode = 'login'; await arrancar();
    } catch (e) { $('#demoEsp')?.remove(); toast(msg(e)); }
  });
}
function authErr(t) { const e = $('#aErr'); if (e) e.textContent = t; }
function authMsg(e) {
  const c = (e?.code || '').toUpperCase(), m = e?.message || '';
  if (c.includes('INVALID_EMAIL_OR_PASSWORD') || /invalid (email|password)/i.test(m)) return 'Correo o contraseña incorrectos';
  if (c.includes('USER_ALREADY_EXISTS') || /already exists/i.test(m)) return 'Ya existe una cuenta con ese correo. Inicie sesión';
  if (c.includes('PASSWORD_TOO_SHORT')) return 'La contraseña debe tener al menos 8 caracteres';
  if (c.includes('INVALID_EMAIL')) return 'El correo no es válido';
  return msg(e);
}
window.busy = (...a) => busy(...a);
async function busy(btnSel, fn) { const b = typeof btnSel === 'string' ? $(btnSel) : btnSel; if (b) { b.disabled = true; b.dataset.t = b.textContent; b.textContent = 'Un momento…'; } try { return await fn(); } finally { if (b) { b.disabled = false; b.textContent = b.dataset.t; } } }
async function doLogin() {
  authErr('');
  await busy('#auth .btn', async () => {
    try {
      const { error } = await db.auth.signIn.email({ email: $('#lEmail').value.trim(), password: $('#lPass').value });
      if (error) return authErr(authMsg(error));
      await arrancar();
    } catch (e) { authErr(authMsg(e)); }
  });
}
// Reglas de registro (revisión 18 oct 2026): nombre y apellido reales y contraseña de al menos 10 caracteres que no sea fácil de adivinar
function errNombre(n) {
  const p = n.trim().split(/\s+/).filter(x => x.length >= 2);
  if (p.length < 2 || n.trim().length < 6) return 'Escriba su nombre y su apellido';
  if (/\d/.test(n) || /(.)\1\1/i.test(n.replace(/\s/g, ''))) return 'Escriba su nombre real, sin números ni letras repetidas';
  return '';
}
function errClave(c, email) {
  if (c.length < 10) return 'La contraseña debe tener al menos 10 caracteres';
  if (!/[a-zñ]/i.test(c) || !/\d/.test(c)) return 'La contraseña debe tener letras y números';
  if (/^(.)\1+$/.test(c) || /(.)\1\1\1/.test(c)) return 'La contraseña no puede repetir el mismo carácter tantas veces';
  const sec = '0123456789 abcdefghijklmnopqrstuvwxyz qwertyuiopasdfghjklzxcvbnm', t = c.toLowerCase();
  for (let i = 0; i + 5 <= t.length; i++) { const w = t.slice(i, i + 5); if (sec.includes(w) || sec.includes([...w].reverse().join(''))) return 'La contraseña no puede tener secuencias como 12345 o abcde'; }
  if (email && t.includes(email.split('@')[0].toLowerCase())) return 'La contraseña no debe contener su correo';
  return '';
}
// La contraseña se ve mientras se escribe (pedido del dueño, 30 oct 2026); el botón la oculta si hay alguien al lado. El campo empieza visible salvo que se pida oculto.
const ojo = (id, oculto) => `<button type="button" class="ojo" aria-label="Mostrar u ocultar la contraseña" title="Mostrar u ocultar la contraseña" onclick="const i=document.getElementById('${id}');i.type=i.type==='password'?'text':'password';this.textContent=i.type==='password'?'👁':'🙈'">${oculto ? '👁' : '🙈'}</button>`;
async function doRegistro() {
  authErr('');
  const eN = errNombre($('#rNom').value); if (eN) return authErr(eN);
  const eC = errClave($('#rPass').value, $('#rEmail').value); if (eC) return authErr(eC);
  if ($('#rPass').value !== $('#rPass2').value) return authErr('Las contraseñas no coinciden');
  await busy('#auth .btn', async () => {
    try {
      const { error } = await db.auth.signUp.email({ name: $('#rNom').value.trim(), email: $('#rEmail').value.trim(), password: $('#rPass').value });
      if (error) return authErr(authMsg(error));
      authMode = 'activar'; await arrancar();
    } catch (e) { authErr(authMsg(e)); }
  });
}
async function doActivar() {
  authErr('');
  await busy('#auth .btn', async () => {
    try {
      const cod = $('#aCod').value.replace(/[\s-]/g, '').toUpperCase();   // v0.34: el código pegado con espacios o guiones también sirve
      if (!cod) return authErr('Escriba el código de activación que le entregó el colegio');
      const r = await q(db.rpc('activar_cuenta', { p_codigo: cod }));
      toast(`Acceso activado: ${ROL_TXT[r.rol]} en ${r.colegio}`);
      authMode = 'login'; await arrancar();
    } catch (e) { authErr(msg(e)); }
  });
}
async function doLogout() { try { const sb = typeof avisosSub === 'function' ? await avisosSub() : null; if (sb) { await q(db.rpc('avisos_quitar', { p_endpoint: sb.endpoint })).catch(() => {}); await sb.unsubscribe().catch(() => {}); } } catch {} try { await db.auth.signOut(); } catch { } me = null; ctx = null; ctxs = []; superadmin = false; store.del('ctx'); authMode = 'login'; authScreen(); }
function volverApp() { authMode = 'login'; if (ctx) { mostrarApp(); render(); } }

/* =====================================================================
   Arranque
   ===================================================================== */
async function arrancar() {
  let sess = null;
  try { const r = await db.auth.getSession(); sess = r?.data; } catch (e) { console.warn(e); }
  if (!sess?.user) { me = null; authMode = authMode === 'registro' ? 'registro' : 'login'; return authScreen(); }
  me = sess.user;
  superadmin = !!(await guard(() => q(db.rpc('soy_superadmin'))));
  ctxs = (await guard(() => all(() => db.from('miembros')
    .select('id,rol,cargo,colegio_id,estudiante_id,nombre,activo,colegios(nombre,ciudad,telefono,demo),estudiantes(nombres,apellidos)')
    .eq('user_id', me.id).eq('activo', true).order('id')))) || [];
  ctxs = ctxs.filter(m => m.colegios).sort((x, y) => (x.colegios.demo ? 1 : 0) - (y.colegios.demo ? 1 : 0));   // v0.42.2: los colegios reales primero; la demo nunca abre por defecto
  if (store.get('verif')) { authMode = 'verificar'; return authScreen(); }   // v0.25: verificación de un documento
  if (store.get('adm')) { authMode = 'admision'; return authScreen(); }   // v0.24: viene del enlace de admisiones
  if (!ctxs.length) {
    if (superadmin && authMode !== 'activar') return irPlataforma();
    authMode = store.get('regcol') ? 'colegio' : 'activar'; return authScreen();
  }
  if (authMode === 'activar' || authMode === 'colegio') return authScreen();
  const saved = store.get('ctx');
  ctx = ctxs.find(m => m.id === saved) || ctxs[0];
  await entrarContexto(ctx.id);
}
function ctxLabel(m) {
  const base = `${m.colegios.nombre} · ${rolLbl(m)}`;
  return m.estudiantes ? `${base} de ${m.estudiantes.nombres}` : base;
}
let cargaN = 0; // evita que una carga vieja pise a una más reciente
async function entrarContexto(id) {
  ctx = ctxs.find(m => m.id === id); if (!ctx) return;
  const n = ++cargaN;
  store.set('ctx', ctx.id); modo = 'colegio'; view = 'inicio'; if (S) S.cumples = null; Object.assign(sel, { g: '', a: '', p: 0, fecha: '', fg: '', q: '', panio: 0 });
  mostrarApp(); $('#view').innerHTML = '<div class="loading">Cargando datos del colegio…</div>';
  if (!superadmin) {
    const est = await q(db.rpc('estado_colegio', { p_colegio: ctx.colegio_id })).catch(() => null);
    if (n !== cargaN) return;
    if (est?.cobro === 'cerrada') { S.estado = est; return pantallaCerrada(); }
  }
  try { await cargarColegio(); } catch (e) { if (n !== cargaN) return; $('#view').innerHTML = `<div class="panel empty">${esc(msg(e))}</div>`; return; }
  db.rpc('marcar_acceso', { p_miembro: ctx.id }).then(() => {}, () => {});
  aplicarTema(); // último acceso (lo ve el colegio en Usuarios y accesos)
  if (n !== cargaN) return;
  let ir = 'inicio';
  try { ir = sessionStorage.getItem('genesis:ir') || 'inicio'; } catch {}
  if (!VIEWS.some(x => x.id === ir && x.ok())) ir = 'inicio';
  prepararAtras();
  await go(ir);
  if (isDir() && !store.get('bienvenida') && !store.get('regcol')) cumpleDiario(n);
  if (store.get('bienvenida')) bienvenidaColegio();
  else if (store.get('regcol')) openModal('Registre su colegio · 15 días gratis', formRegistroHTML());
}
function irColegio() { entrarContexto((ctx || ctxs[0]).id); }
async function irPlataforma() { modo = 'plataforma'; view = 'plataforma'; mostrarApp(); await go('plataforma'); }
function mostrarApp() { $('#auth').hidden = true; $('#app').hidden = false; }

/* =====================================================================
   Navegación
   ===================================================================== */
const VIEWS = [
  { id: 'inicio', label: 'Inicio', ok: () => true, prep: prepInicio, fn: vInicio },
  { id: 'matriculas', label: 'Matrículas', ok: () => veAdm(), prep: prepMatriculas, fn: vMatriculas },
  { id: 'config', label: () => isTes() && !puede('costos') ? 'Costos del año (consulta)' : 'Parametrización', ok: () => isDir() || isTes(), prep: prepConfig, fn: vConfig },
  { id: 'estudiantes', label: 'Estudiantes y matrícula', ok: isDir, prep: prepEstudiantes, fn: vEstudiantes },
  { id: 'notas', label: 'Calificaciones', ok: () => isDir() || isDoc(), prep: async () => { await prepGrupoSel(); await cargarCorrecciones(); }, fn: vNotas },
  { id: 'asistencia', label: 'Asistencia', ok: () => isDir() || isDoc(), prep: prepGrupoSel, fn: vAsistencia },
  { id: 'boletines', label: 'Boletines', ok: () => !isTes(), prep: async () => { await prepGrupoSel(); if (propio()) { await cargarFotoEst([propio()]); await cargarDocSols(propio()); } await cargarRet(); }, fn: vBoletines },
  { id: 'observador', label: 'Observador', ok: () => isDir() || isDoc() || isFam(), prep: prepObservador, fn: vObservador },
  { id: 'piar', label: 'PIAR e inclusión', ok: () => isDir() || isDoc() || isAcud(), prep: prepPiar, fn: vPiar },
  { id: 'comunicados', label: 'Comunicados', ok: () => true, prep: prepComunicados, fn: vComunicados, badge: () => isFam() ? noLeidos() : 0 },
  { id: 'mensajes', label: 'Mensajes', ok: () => isAcud() || atiende(), prep: prepMensajes, fn: vMensajes, badge: () => S.nov?.msg || 0 },
  { id: 'citas', label: 'Citas', ok: () => isAcud() || atiende(), prep: prepCitas, fn: vCitas, badge: () => S.nov?.citasPend || 0 },
  { id: 'autorizaciones', label: 'Autorizaciones', ok: () => isAcud() || isDir() || isDoc(), prep: prepAutorizaciones, fn: vAutorizaciones, badge: () => S.nov?.aut?.length || 0 },
  { id: 'cronograma', label: 'Cronograma', ok: () => true, prep: prepCronograma, fn: vCronograma },
  { id: 'galeria', label: 'Fotos de la semana', ok: () => !isTes(), prep: prepGaleria, fn: vGaleria },
  { id: 'horario', label: 'Horario', ok: () => isDir() || isDoc() || isFam(), prep: prepHorario, fn: vHorario },
  { id: 'excusas', label: 'Excusas', ok: () => isDir() || isDoc() || isAcud(), prep: prepExcusas, fn: vExcusas },
  { id: 'familia', label: 'Carnet y contactos', ok: isFam, prep: prepFamilia, fn: vFamilia },
  { id: 'contactos', label: 'Contactos y recogida', ok: () => isDir() || isDoc(), prep: prepContactos, fn: vContactos },
  { id: 'utiles', label: 'Lista de útiles', ok: () => !isTes(), prep: prepUtiles, fn: vUtiles },
  { id: 'tienda', label: 'Tienda del colegio', ok: () => isAcud() && !!S.k?.tienda_activa, prep: prepTienda, fn: vTienda, badge: () => S.nov?.pedidos || 0 },
  { id: 'campus', label: () => esc(nomCampus()), ok: verCampus, prep: prepCampus, fn: vCampus, badge: () => isFam() ? S.camPend || 0 : 0 },
  { id: 'gemas', label: 'Gemas y ranking', ok: () => gemasOn() && verCampus(), prep: prepGemas, fn: vGemas },
  { id: 'academico', label: 'Informes académicos', ok: () => isDir() || (isDoc() && S.dirGrupos.length > 0), prep: prepAcademico, fn: vAcademico },
  { id: 'pagos', label: 'Pagos y cartera', ok: vePagos, prep: prepPagos, fn: vPagos },
  { id: 'cuenta', label: 'Estado de cuenta', ok: isAcud, prep: prepCuenta, fn: vCuenta },
  { id: 'documentos', label: 'Documentos', ok: isAcud, prep: prepDocumentos, fn: vDocumentos },
  { id: 'pedidos', label: 'Tienda y pedidos', ok: manejaPagos, prep: prepPedidos, fn: vPedidos, badge: () => S.nov?.pedidosStaff || 0 },
  { id: 'docsol', label: 'Documentos pedidos', ok: vePagos, prep: prepDocSol, fn: vDocSol, badge: () => S.docPorConf || 0 },
  { id: 'usuarios', label: 'Usuarios y accesos', ok: isDir, prep: cargarMiembros, fn: vUsuarios },
  { id: 'admisiones', label: 'Admisiones y matrícula en línea', ok: () => veAdm(), prep: prepAdmisiones, fn: vAdmisiones, badge: () => S.admNuevas || 0 },
  { id: 'matlinea', label: 'Matrícula en línea', ok: () => mlAbiertaFam(), prep: prepMlFam, fn: vMlFam },
  { id: 'certgrados', label: 'Certificados, grados y actas', ok: isDir, prep: prepCertGrados, fn: vCertGrados },
];
// Menú lateral por secciones (regla general: nada de listas largas grises)
const MENU = [
  { t: '', ids: ['inicio', 'matriculas'] },
  { t: 'Pagos y tienda', c: 'ambar', ids: ['pagos', 'cuenta', 'documentos', 'tienda', 'pedidos', 'docsol'] },
  { t: 'Académico', c: 'azul', ids: ['notas', 'asistencia', 'boletines', 'observador', 'piar', 'academico', 'certgrados', 'horario', 'utiles'] },
  { t: 'Campus virtual', c: 'violeta', ids: ['campus', 'gemas'] },
  { t: 'Comunicación', c: 'verde', ids: ['comunicados', 'mensajes', 'citas', 'autorizaciones', 'cronograma', 'galeria'] },
  { t: 'Estudiantes y familias', c: 'teal', ids: ['estudiantes', 'admisiones', 'matlinea', 'familia', 'contactos', 'excusas'] },
  { t: 'Administración', c: 'gris', ids: ['config', 'usuarios'] },
];
const ICO = { matriculas: '📋', certgrados: '🎓', admisiones: '🎒', matlinea: '📝', documentos: '📑', docsol: '📑', campus: '💻', gemas: '💎', inicio: '🏠', notas: '✏️', asistencia: '✅', boletines: '📄', observador: '📝', piar: '🧩', academico: '📊', horario: '🕒', utiles: '🎒', comunicados: '📢', mensajes: '💬', citas: '📅', autorizaciones: '✍️', cronograma: '🗓️', galeria: '📷', estudiantes: '🎓', familia: '🪪', contactos: '📇', excusas: '📩', pagos: '💰', cuenta: '💳', tienda: '🛍️', pedidos: '📦', config: '⚙️', usuarios: '👥' };
// Familias con pagos pendientes: solo inicio, comunicados y estado de cuenta (decisión del 18 oct 2026)
// Revisión 20 oct: con pagos pendientes la familia solo puede ver su estado de cuenta y pagar
const PERMITIDAS_MOROSO = ['inicio', 'cuenta', 'comunicados']; // la ficha de venta: con pagos pendientes la familia ve su estado de cuenta y los comunicados
// El estudiante con pagos pendientes queda bloqueado por completo (solo ve el aviso del inicio)
const restringida = id => modo === 'colegio' && isFam() && ((!alDia() && (isEst() ? id !== 'inicio' : !PERMITIDAS_MOROSO.includes(id)))
  // v0.29: estudiante retirado o graduado: la familia ve inicio, estado de cuenta, documentos y comunicados; el estudiante, solo el inicio
  || (est(propio()) && est(propio()).estado !== 'Activo' && (isEst() ? id !== 'inicio' : !['inicio', 'cuenta', 'documentos', 'comunicados'].includes(id))));
const visible = v => v.ok() && !restringida(v.id);
let menuCerr = {}; try { menuCerr = JSON.parse(localStorage.getItem('micolegia:menu') || '{}'); } catch {}
function toggleSec(t) { menuCerr[t] = !menuCerr[t]; try { localStorage.setItem('micolegia:menu', JSON.stringify(menuCerr)); } catch {} renderSide(); }
function menuHTML() {
  return MENU.map(sec => {
    const vs = sec.ids.map(id => VIEWS.find(v => v.id === id)).filter(v => v && visible(v)); if (!vs.length) return '';
    const activa = vs.some(v => v.id === view), cerr = sec.t && menuCerr[sec.t] && !activa;
    const bad = vs.reduce((a, v) => a + (v.badge ? +v.badge() || 0 : 0), 0);
    const items = vs.map(v => `<button type="button" class="nav-it" ${v.id === view ? 'aria-current="page"' : ''} onclick="go('${v.id}')"><span class="nav-ico" aria-hidden="true">${ICO[v.id] || '•'}</span><span class="nav-tx">${typeof v.label === 'function' ? v.label() : v.label}</span>${v.badge && v.badge() ? `<span class="badge">${v.badge()}</span>` : ''}</button>`).join('');
    return sec.t ? `<div class="nav-sec sec-${sec.c}"><button type="button" class="nav-h" aria-expanded="${!cerr}" onclick="toggleSec('${sec.t}')"><span>${sec.t}</span>${cerr && bad ? `<span class="badge">${bad}</span>` : ''}<span class="nav-fl" aria-hidden="true">${cerr ? '▸' : '▾'}</span></button>${cerr ? '' : `<div class="nav-g">${items}</div>`}</div>` : items;
  }).join('');
}
const VIEW_PLAT = { id: 'plataforma', label: 'Colegios', prep: prepPlataforma, fn: vPlataforma };

function barraDemo() {
  const roles = [['rector', 'Rector(a)'], ['coordinador', 'Coordinador(a)'], ['secretaria', 'Secretaría'], ['tesoreria', 'Tesorería'], ['docente', 'Docente'], ['acudiente', 'Acudiente'], ['estudiante', 'Estudiante']];
  return `<div class="note demo-bar"><strong>Colegio de demostración.</strong> Los datos son de ejemplo y se restauran cada día. Usted está como <strong>${ROL_TXT[ctx.rol]}</strong>: ${ROL_DESC[ctx.rol] || ''}
    <div class="toolbar" style="margin:8px 0 0"><span class="muted">Cambiar de perfil:</span>${roles.filter(([r]) => r !== ctx.rol).map(([r, l]) => `<button class="btn ghost sm" type="button" onclick="cambiarPerfilDemo('${r}')">${l}</button>`).join('')}</div>
    <div class="toolbar" style="margin:8px 0 0"><button class="btn sm" type="button" onclick="quiereRegistro()">Registrar mi colegio · 15 días gratis</button><button class="btn ghost sm" type="button" onclick="verPlanes()">Ver planes y precios</button></div></div>`;
}
async function cambiarPerfilDemo(rol) {
  const m = ctxs.find(x => x.colegio_id === ctx.colegio_id && x.rol === rol);
  try { sessionStorage.setItem('genesis:ir', 'inicio'); } catch {}
  if (m && !demoVieja()) return entrarContexto(m.id);
  $('#view').innerHTML = '<div class="loading">Preparando el perfil…</div>';
  const id = await guard(() => q(db.rpc('entrar_demo', { p_rol: rol })));
  if (id) { store.set('ctx', id); await arrancar(); } else render();
}
// La demostración se restaura cada día a medianoche (colegio nuevo). Si la pantalla quedó abierta desde el día
// anterior, los datos en memoria son del colegio viejo: se vuelve a entrar con el mismo perfil (revisión 20 oct).
const demoVieja = () => !!(S.k?.demo && S.diaCarga && hoy() !== S.diaCarga);
let renovando = false;
async function renovarDemo() {
  if (renovando || !ctx) return; renovando = true;
  toast('La demostración se restauró con datos nuevos (ocurre cada día a medianoche). Entrando de nuevo…');
  try { const id = await q(db.rpc('entrar_demo', { p_rol: ctx.rol })); store.set('ctx', id); try { sessionStorage.setItem('genesis:ir', view); } catch {} await arrancar(); }
  catch (e) { toast(msg(e)); } finally { renovando = false; }
}
// Familias: hijos del mismo colegio y si están al día
const hermanos = () => ctxs.filter(m => m.colegio_id === ctx.colegio_id && (m.rol === 'acudiente' || m.rol === 'estudiante') && m.estudiante_id);
const alDia = (eid = propio()) => (S.fam || []).find(x => x.estudiante_id === eid)?.al_dia !== false;
function barraHijos() {
  const h = hermanos(); if (h.length < 2) return '';
  return `<div class="hijos" role="tablist" aria-label="Sus hijos"><span class="muted">${ctx.rol === 'estudiante' ? 'Perfil' : 'Sus hijos'}:</span>${h.map(m => `<button type="button" role="tab" aria-selected="${m.id === ctx.id}" onclick="entrarContexto('${m.id}')">${esc(m.estudiantes?.nombres || 'Estudiante')}</button>`).join('')}</div>`;
}
function avisoRestringido() {
  if (isEst()) return `<div class="panel restringido"><h2>Su acceso está suspendido en este momento</h2>
    <p>Pídale a su acudiente que se comunique con la secretaría del colegio${S.k?.telefono ? ` (teléfono ${esc(S.k.telefono)})` : ''}. Apenas se resuelva, podrá volver a entrar a su campus virtual.</p></div>`;
  return `<div class="panel restringido"><h2>El acceso de la familia está limitado en este momento</h2>
    <p>Hay cuotas pendientes por pagar. Apenas el pago quede registrado, se habilita todo de nuevo.</p>
    <p class="muted">Para más información, comuníquese con la secretaría del colegio${S.k?.telefono ? ` (teléfono ${esc(S.k.telefono)})` : ''}. Los comunicados del colegio siguen disponibles.</p>
    <div class="toolbar"><button class="btn" type="button" onclick="go('cuenta')">Ver estado de cuenta y pagar</button><button class="btn ghost" type="button" onclick="go('comunicados')">Ver comunicados</button>${S.k?.telefono ? waBtn(S.k.telefono, `Hola. Soy acudiente de ${est(propio()) ? nom(est(propio())) : 'un estudiante'} y quiero ponerme al día con los pagos.`, 'Escribir al colegio por WhatsApp') : ''}</div></div>`;
}
// Del día 1 al día límite: aviso solo a quien todavía no ha pagado la cuota del mes (desaparece apenas paga)
function avisoCuota() {
  const f = (S.fam || []).find(x => x.estudiante_id === propio());
  if (!f || f.debe || !(+f.por_vencer > 0)) return '';
  const dl = +f.dia_limite || 5, d = new Date().getDate();
  if (d > dl) return '';
  const quedan = dl - d, mes = MESES[new Date().getMonth() + 1].toLowerCase();
  return `<div class="note aviso-cuota"><strong>Recuerde: la cuota de ${mes} vence el día ${dl}${quedan === 0 ? ' (hoy)' : quedan === 1 ? ' (mañana)' : ` (faltan ${quedan} días)`}.</strong>
    Pendiente: ${cop(f.por_vencer)}. Si no se paga, desde el día ${dl + 1} el acceso ${isEst() ? 'al campus' : 'de la familia'} queda cerrado hasta que se registre el pago.
    ${isAcud() ? `<button class="btn sm" type="button" onclick="go('cuenta')">Pagar ahora</button>` : ''}</div>`;
}
function quien() { return `${rolLbl(ctx)}: ${ctx.nombre}`; }
// v0.43.9: cada usuario elige color oscuro o claro (queda guardado para ese usuario en ese equipo)
const temaColor = () => store.get('color:' + (me?.id || '')) || store.get('color') || 'claro';
function aplicarColor() { const t = temaColor(); ['tema-oscuro', 'tema-oscuro-fuente'].forEach(id => { const el = document.getElementById(id); if (el) el.media = t === 'claro' ? 'not all' : 'all'; }); }
window.cambiarColor = () => { const t = temaColor() === 'claro' ? 'oscuro' : 'claro'; store.set('color:' + (me?.id || ''), t); store.set('color', t); aplicarColor(); renderSide(); toast(t === 'claro' ? 'Pantalla en color claro' : 'Pantalla en color oscuro'); };
function renderSide() {
  aplicarColor();
  const side = $('#nav');
  if (modo === 'plataforma') {
    $('#ctxBox').innerHTML = `<div class="who">Superadministrador</div>`;
    side.innerHTML = `<button type="button" aria-current="page">Colegios${platComps.length ? `<span class="badge">${platComps.length}</span>` : ''}</button>`;
  } else {
    $('#ctxBox').innerHTML = ctxs.length > 1
      ? `<label class="role"><span class="muted" style="font-size:.85rem">Colegio y perfil</span><select class="ctx" onchange="entrarContexto(this.value)">${ctxs.map(m => opt(m.id, ctxLabel(m), ctx.id)).join('')}</select></label>`
      : `<div class="who">${S?.k?.logo ? `<img src="${imgSrc(S.k.logo)}" alt="" style="max-height:48px;max-width:120px;display:block;margin-bottom:6px">` : ''}<strong>${esc(ctx.colegios.nombre)}</strong><br><span class="rol-chip rol-${ctx.rol}">${esc(rolLbl(ctx))}</span> ${esc(ctx.nombre || '')}</div>`;
    $('#ctxBox').insertAdjacentHTML('beforeend', `<div class="who-acc"><button class="linkbtn" type="button" onclick="verManuales()">📘 Manual</button> · <button class="linkbtn" type="button" onclick="formAvisos()">🔔 Avisos</button> · <button class="linkbtn" type="button" onclick="cambiarColor()" title="Cambiar el color de la pantalla">${temaColor() === 'claro' ? '🌙 Oscuro' : '☀️ Claro'}</button></div>`);
    side.innerHTML = menuHTML();
  }
  $('#foot').innerHTML = `${esc(me?.email || '')}<br>
    ${modo === 'plataforma' && ctxs.length ? `<button class="btn ghost sm" type="button" onclick="irColegio()">Ir a mi colegio</button>` : ''}
    ${modo === 'colegio' && superadmin ? `<button class="btn ghost sm" type="button" onclick="irPlataforma()">Superadministrador</button>` : ''}
    <button class="btn ghost sm" type="button" onclick="setAuth('activar')">Agregar otro código</button>
    <button class="btn ghost sm" type="button" onclick="doLogout()">Cerrar sesión</button>
    <div style="margin-top:10px">${sgFirma()}</div><div style="margin-top:6px">Colegio-IA v${VERSION}</div>`;
}
// Barra superior fija en todas las pantallas: volver al inicio, ver y cambiar de perfil, y salir
function barraSup() {
  const per = ctx.estudiantes && isFam() ? `${ROL_TXT[ctx.rol]}${isEst() ? ':' : ' de'} ${esc(est(propio())?.nombres || ctx.estudiantes.nombres)}` : rolLbl(ctx);
  return `<div class="topbar tb-rol-${ctx.rol}">
    ${view !== 'inicio' ? `<button class="btn ghost sm tb-volver" type="button" onclick="volver()" title="Volver a la pantalla anterior">← Volver</button>` : ''}
    <button class="btn ghost sm" type="button" onclick="go('inicio')" ${view === 'inicio' ? 'aria-current="page"' : ''}>Inicio</button>
    ${isFam() || atiende() || manejaPagos() ? `<button class="btn ghost sm tb-avisos" type="button" onclick="verAvisos()" title="Avisos" aria-label="Avisos"><span aria-hidden="true">🔔</span>${totalNov() ? `<span class="badge">${totalNov()}</span>` : ''}</button>` : ''}
    <button class="btn ghost sm tb-perfil" type="button" onclick="elegirPerfil()" title="Cambiar de perfil o de colegio"><span class="muted tb-l">Usted está como</span> <span class="rol-chip rol-${ctx.rol}">${per}</span><span class="tb-l">${S?.k?.demo ? ' <span class="tag">Demostración</span>' : ''}</span> <span aria-hidden="true">▾</span></button>
    ${false && (isDir() || isDoc() || isTes()) && !ctx._prev && !S?.k?.demo ? `<button class="btn ghost sm" type="button" onclick="verComoEst()" title="Ver la app como la ve un estudiante del curso"><span aria-hidden="true">👁</span><span class="tb-l"> Ver como estudiante</span></button>` : ''}
    <button class="btn ghost sm tb-salir" type="button" onclick="salirApp()"><span class="tb-l">${S?.k?.demo ? 'Salir de la demostración' : 'Cerrar sesión'}</span><span class="tb-s">Salir</span></button></div>`;
}
function elegirPerfil() {
  const demo = S?.k?.demo, rolesDemo = [['rector', 'Rector(a)'], ['coordinador', 'Coordinador(a)'], ['secretaria', 'Secretaría'], ['tesoreria', 'Tesorería'], ['docente', 'Docente'], ['acudiente', 'Acudiente']];
  const ORD = Object.keys(ROL_TXT), propios = ctxs.slice().sort((a, b) => a.colegios.nombre.localeCompare(b.colegios.nombre) || ORD.indexOf(a.rol) - ORD.indexOf(b.rol) || (a.estudiantes?.nombres || '').localeCompare(b.estudiantes?.nombres || ''));
  const faltan = demo ? rolesDemo.filter(([r]) => !ctxs.some(m => m.colegio_id === ctx.colegio_id && m.rol === r)) : [];
  openModal('Cambiar de perfil', `<p class="muted">Elija con qué perfil quiere trabajar. Puede volver a cambiarlo cuando quiera desde la barra de arriba.</p>
    <div class="perfiles">${propios.map(m => `<button type="button" class="perfil ${m.id === ctx.id ? 'act' : ''}" onclick="closeModal();entrarContexto('${m.id}')"><strong>${esc(rolLbl(m))}${m.estudiantes ? ' de ' + esc(m.estudiantes.nombres) : ''}</strong><span>${esc(m.colegios.nombre)}${m.id === ctx.id ? ' · perfil actual' : ''}</span></button>`).join('')}
      ${faltan.map(([r, l]) => `<button type="button" class="perfil" onclick="closeModal();cambiarPerfilDemo('${r}')"><strong>${l}</strong><span>Colegio de demostración</span></button>`).join('')}
      ${superadmin ? `<button type="button" class="perfil" onclick="closeModal();irPlataforma()"><strong>Superadministrador</strong><span>Panel de la plataforma Colegio-IA</span></button>` : ''}</div>
    <div class="modal-foot"><button class="btn ghost" type="button" onclick="closeModal();setAuth('activar')">Tengo otro código de activación</button><button class="btn ghost" type="button" onclick="closeModal();salirApp()">${demo ? 'Salir de la demostración' : 'Cerrar sesión'}</button></div>`);
}
async function salirApp() {
  if (S?.k?.demo) {
    const r = await invitacionDemo();
    if (r === 'registro') return quiereRegistro();
    if (r === 'planes') return verPlanes();
    if (r !== 'salir') return;
    const real = ctxs.find(m => m.colegio_id !== ctx.colegio_id); return real ? entrarContexto(real.id) : setAuth('activar');
  }
  if (await confirmar('¿Cerrar sesión?')) doLogout();
}
function render() {
  renderSide();
  const v = modo === 'plataforma' ? VIEW_PLAT : (VIEWS.find(x => x.id === view && visible(x)) || VIEWS[0]);
  try { $('#view').innerHTML = v.fn(); } catch (e) { console.error(e); $('#view').innerHTML = `<div class="panel empty">${esc(msg(e))}</div>`; }
  if (modo === 'colegio' && S?.k?.demo && view === 'inicio') $('#view').insertAdjacentHTML('afterbegin', barraDemo());
  if (modo === 'colegio' && isFam()) $('#view').insertAdjacentHTML('afterbegin', barraHijos());
  if (modo === 'colegio' && S?.estado?.cobro === 'aviso' && !S.estado.en_prueba && (isDir() || isTes())) $('#view').insertAdjacentHTML('afterbegin', avisoCobro());
  if (modo === 'colegio' && S?.estado?.en_prueba && S.estado.cobro !== 'cerrada' && esRector()) $('#view').insertAdjacentHTML('afterbegin', avisoPrueba());
  if (modo === 'colegio' && S?.k?.demo) $('#view').insertAdjacentHTML('beforeend', ctaDemo());
  if (modo === 'colegio' && ctx && v.id === 'inicio' && !isFam()) { const h = porAprobarHTML() + novStaffHTML(), f = $('#view').firstElementChild; if (h) f ? f.insertAdjacentHTML('afterend', h) : $('#view').insertAdjacentHTML('afterbegin', h); }
  if (modo === 'colegio' && ctx?._prev) $('#view').insertAdjacentHTML('afterbegin', `<div class="note prev-bar"><span>👁 Está viendo la app como el <strong>estudiante de prueba de ${esc(grupo(est(ctx.estudiante_id)?.grupo_id)?.nombre || '')}</strong>. Es solo para mirar: lo que haga aquí no queda como de un estudiante real.</span> <button class="btn sm" type="button" onclick="salirVista()">Volver a mi perfil</button></div>`);
  if (modo === 'colegio' && ctx) $('#view').insertAdjacentHTML('afterbegin', barraSup());
  if (v.id === 'estudiantes') drawEst();
  setTimeout(marcarDeslizables, 0);
}
// v0.29: las tablas más anchas que la pantalla dicen que se pueden deslizar
function marcarDeslizables() { document.querySelectorAll('.tbl').forEach(t => t.classList.toggle('desliza', t.scrollWidth > t.clientWidth + 4)); document.querySelectorAll('input[data-din]').forEach(fmtDin); }
window.addEventListener('resize', () => setTimeout(marcarDeslizables, 100));
/* ---------- Sesión: evita mostrar datos vacíos cuando la sesión venció ---------- */
const VENCE_MS = 10 * 60 * 1000;
let ultimaActividad = Date.now();
// Cierre de sesión por inactividad (Parametrización › Institución; 0 = nunca). Cuenta solo el uso real (clics y teclas).
let usoReal = Date.now(), avisoInact = false;
['click', 'keydown', 'touchstart'].forEach(ev => document.addEventListener(ev, () => { usoReal = Date.now(); }, { passive: true }));
setInterval(async () => {
  const min = +(S?.k?.cierre_inactividad || 0);
  if (!ctx || !min || S.k.demo || modo !== 'colegio') return;
  const ocioso = Date.now() - usoReal;
  if (ocioso > min * 6e4) { avisoInact = false; dlgFin(false); await doLogout(); return toast(`Por seguridad se cerró la sesión después de ${min} minutos sin uso. Vuelva a entrar.`); }
  if (ocioso > (min - 1) * 6e4 && !avisoInact) {
    avisoInact = true;
    const sigue = await dialogo(`<h3 style="margin-top:0">¿Sigue ahí?</h3><p>Por seguridad, la sesión se cerrará en un minuto si no la usa.</p><div class="modal-foot"><button class="btn" type="button" onclick="dlgFin(true)">Seguir conectado</button></div>`);
    avisoInact = false; if (sigue) usoReal = Date.now();
  }
}, 20000);
const sesionVieja = () => Date.now() - ultimaActividad > VENCE_MS;
function recargarEn(v) { try { sessionStorage.setItem('genesis:ir', v || view); } catch {} location.reload(); }
// Al volver después de un rato no se recarga la página (eso obligaba a iniciar sesión otra vez en algunos celulares):
// se confirma la sesión y se actualizan los datos de la pantalla. Solo si la sesión ya no existe se vuelve a la entrada.
async function sesionViva() { try { const r = await db.auth.getSession(); return !!r?.data?.user; } catch { return false; } }
document.addEventListener('visibilitychange', async () => {
  if (document.hidden || !ctx) return;
  if (demoVieja()) return renovarDemo();
  if (!sesionVieja()) return;
  if (!(await sesionViva())) return recargarEn(view);
  ultimaActividad = Date.now(); if (modo === 'colegio') { navAtras = true; go(view); }
});
setInterval(async () => {
  if (document.hidden || !ctx) return;
  if (demoVieja()) return renovarDemo();
  if (sesionVieja()) return;
  try { await db.auth.getSession(); ultimaActividad = Date.now(); } catch {}
}, 4 * 60 * 1000);
// Botón "atrás" del celular o del navegador: cierra la ventana abierta o vuelve a la pantalla anterior, sin salir de la app
let navAtras = false;
// En la primera pantalla hay una entrada "base": al llegar a ella se avisa y solo un segundo "atrás" seguido sale de la app.
let atrasBase = 0, baseLista = false;
function prepararAtras() {
  if (baseLista) return; baseLista = true;
  history.replaceState({ v: '__base' }, ''); // la guarda se pone con el primer toque de la persona (ver abajo)
}
// 18 dic 2026: la protección del «atrás» se arma con un toque de la persona (Chrome salta las marcas puestas sin toque)
['pointerdown','touchstart','keydown','click'].forEach(n => addEventListener(n, () => { if (window.__armT || history.state?.v !== '__base') return; window.__armT = setTimeout(() => { window.__armT = 0; if (history.state?.v === '__base' && Date.now() - atrasBase > 2500) history.pushState({ v: view }, ''); }, 350); }, true));
window.addEventListener('popstate', e => {
  if (!$('#modal').hidden) { closeModal(); history.pushState({ v: view }, ''); return; }
  const side = document.querySelector('.side.open'); if (side) { side.classList.remove('open'); history.pushState({ v: view }, ''); return; }
  if (e.state?.v === '__base') {
    // 18 dic 2026: doble «atrás» para salir. No se vuelve a armar al instante: si el segundo «atrás» llega antes de 2,5 s, el teléfono cierra la app
    if (modo === 'colegio' && ctx && view !== 'inicio') { history.pushState({ v: view }, ''); navAtras = true; go('inicio'); history.replaceState({ v: 'inicio' }, ''); return; }
    if (Date.now() - atrasBase < 2500) return;
    atrasBase = Date.now(); toast('Oprima "atrás" otra vez para salir de Colegio-IA');
    return;
  }
  if (modo !== 'colegio' || !ctx) return;
  if (cerrarDetalle()) { history.pushState({ v: view }, ''); return; }
  const v = e.state?.v || 'inicio';
  if (v !== view) { navAtras = true; go(v); }
  if (!e.state) history.pushState({ v: 'inicio' }, '');
});
const pila = [];
// "← Volver" primero cierra el detalle abierto dentro de la pantalla (p. ej., la ficha del observador) y solo después cambia de pantalla
function cerrarDetalle() {
  if (view === 'observador' && sel.oe) { sel.oe = ''; render(); return true; }
  if (view === 'piar' && sel.piarE) { sel.piarE = ''; render(); return true; }
  return false;
}
function volver() { if (cerrarDetalle()) return; pila.pop(); const v = pila.pop() || 'inicio'; navAtras = true; go(v); }
async function go(v) {
  if (ctx && sesionVieja() && !(await sesionViva())) return recargarEn(v);
  if (modo === 'colegio' && demoVieja()) { view = v; return renovarDemo(); }
  if (modo === 'colegio' && pila[pila.length - 1] !== v) { pila.push(v); if (pila.length > 30) pila.shift(); }
  ultimaActividad = Date.now();
  if (modo === 'colegio') { if (!navAtras && history.state?.v !== v) history.pushState({ v }, ''); navAtras = false; }
  if (modo === 'colegio') { view = v; try { sessionStorage.setItem('genesis:ir', v); } catch {} }
  document.querySelector('.side')?.classList.remove('open');
  const def = modo === 'plataforma' ? VIEW_PLAT : VIEWS.find(x => x.id === v);
  renderSide();
  $('#view').innerHTML = '<div class="loading">Cargando…</div>';
  if (def?.prep) await guard(def.prep);
  render(); window.scrollTo(0, 0);
}
async function refrescar(prep) { await guard(prep || (() => cargarGrupo(sel.g, true))); render(); }

/* =====================================================================
   Inicio
   ===================================================================== */
// v0.22 (simulación del ciclo de un colegio nuevo): lista para arrancar que la rectoría ve hasta completar lo básico
const arranqueOculto = () => store.get('arranque:' + ctx.colegio_id) === 'oculto';
async function prepArranque() {
  const [con, mie, dg] = await Promise.all([
    all(() => db.from('conceptos').select('valor,valores_grado').eq('colegio_id', ctx.colegio_id).eq('anio', S.k.anio)),
    all(() => db.from('miembros').select('id,rol,estudiante_id').eq('colegio_id', ctx.colegio_id)),
    all(() => db.from('docente_grupos').select('miembro_id').eq('colegio_id', ctx.colegio_id)).catch(() => [])]);
  S.arr = { costos: con.some(c => +c.valor > 0 || Object.values(c.valores_grado || {}).some(v => +v > 0)),
    docentes: mie.filter(m => m.rol === 'docente' && dg.some(d => d.miembro_id === m.id)).length, familias: mie.filter(m => m.estudiante_id).length };
}
function arranqueHTML() {
  if (!esRector() || S.k.demo || !S.arr || arranqueOculto()) return '';
  const k = S.k, ps = periodos(), act = S.ests.filter(e => e.estado === 'Activo' && !e.control).length;
  const pasos = [
    [!!(k.nit && k.dane && k.resolucion && k.direccion), 'Datos legales del colegio', 'NIT, código DANE, resolución de aprobación y dirección. Salen en boletines, constancias y certificados.', "irPtab('inst')"],
    [!!k.logo, 'Escudo del colegio', 'Se imprime en todos los documentos y en el carnet.', "irPtab('inst')"],
    [ps.length > 0 && ps.every(p => p.inicio && p.fin), 'Fechas de los periodos', 'Inicio, fin y fecha de cierre de cada periodo: con ellas se cierran las calificaciones a tiempo.', "irPtab('periodos')"],
    [S.arr.costos, 'Costos del año', 'Matrícula, pensión y otros cobros. Sin valores, la cartera y el estado de cuenta quedan en cero.', "irPtab('costos')"],
    [S.arr.docentes > 0, 'Docentes', 'Agréguelos y asígneles sus cursos y asignaturas (cuenta cuando al menos un docente tiene cursos asignados).', "go('usuarios')"],
    [act > 0, 'Estudiantes matriculados', 'Uno por uno o desde Excel con la plantilla.', "go('estudiantes')"],
    [S.arr.familias > 0, 'Familias con acceso', 'Desde la ficha de cada estudiante, botón de accesos.', "go('estudiantes')"],
    [!!S.estado && !S.estado.en_prueba, 'Suscripción', 'Pague el primer mes para seguir sin interrupciones al terminar la prueba.', 'pagarSuscripcion()']];
  const hechos = pasos.filter(p => p[0]).length;
  if (hechos === pasos.length) return '';
  return `<section class="panel arranque"><h2>Para arrancar con Colegio-IA <span class="badge">${hechos} de ${pasos.length}</span></h2>
    <div class="bar"><i style="width:${Math.round(hechos / pasos.length * 100)}%"></i></div>
    <ul class="list">${pasos.map(([ok, t, d, fn]) => `<li class="${ok ? 'dim' : ''}">${ok ? '✅' : '⬜'} <strong>${t}</strong><br><span class="muted">${d}</span>${ok ? '' : ` <button class="linkbtn" type="button" onclick="${fn}">Hacerlo ahora</button>`}</li>`).join('')}</ul>
    ${!k.tienda_activa ? `<p class="muted">Opcional: la <strong>tienda del colegio</strong> (uniformes, útiles, eventos) empieza apagada y las familias no la ven. <button class="linkbtn" type="button" onclick="go('pedidos')">Encenderla en Tienda y pedidos</button></p>` : ''}
    <div class="toolbar"><button class="btn ghost sm" type="button" onclick="ocultarArranque()">Ocultar esta lista</button></div></section>`;
}
let resumen = null;
/* =====================================================================
   Dashboard Control (v0.47.0, 25 dic 2026): tablero en vivo de la rectoría en el Inicio.
   SOLO LEE. Si una consulta falla, esa cifra sale como «—» y el Inicio sigue igual.
   ===================================================================== */
async function prepMirador() {
  const M = S.mir = { en: Date.now(), adm: null, ml: null, car: null, an: anMat() };
  const cid = ctx.colegio_id;
  await Promise.all([
    all(() => db.from('admisiones').select('id,estado,anio').eq('colegio_id', cid).eq('anio', M.an).order('id')).then(l => { M.adm = l; }, () => {}),
    (S.k.matricula_anio || 0) === M.an ? all(() => db.from('matricula_linea').select('estudiante_id,confirmada_en').eq('colegio_id', cid).eq('anio', M.an).order('estudiante_id')).then(l => { M.ml = l; }, () => {}) : (M.ml = []),
    vePagos() ? q(db.rpc('cartera', { p_colegio: cid, p_anio: S.k.anio })).then(l => { M.car = l; }, () => {}) : null,
  ]);
}
function miradorHTML() {
  const M = S.mir; if (!M || !esRector()) return '';
  const pre = M.an > S.k.anio, act = S.ests.filter(e => e.estado === 'Activo' && !e.control), pend = S.ests.filter(e => e.estado === 'Pendiente' && !e.control);
  const porRen = act.filter(e => !(pre && (S.k.matricula_anio || 0) === M.an && esGraduando(e))), ids = new Set((M.ml || []).filter(x => x.confirmada_en).map(x => x.estudiante_id));
  const ren = porRen.filter(e => ids.has(e.id)).length, adm = M.adm || [], cn = k => adm.filter(a => a.estado === k).length;
  const nuevos = adm.filter(a => !['No admitida', 'Retirada'].includes(a.estado)).length;
  const car = M.car || [], pag = car.reduce((a, x) => a + +x.pagado, 0), ven = car.reduce((a, x) => a + +x.saldo_vencido, 0), mora = car.filter(x => +x.saldo_vencido > 0).length;
  const k = (v, t, d, fn) => `<button type="button" onclick="${fn}"><b class="${/^\$/.test(v) ? 'din' : ''}">${v}</b><span>${t}</span><small>${d}</small></button>`;
  const f = (t, v, mx, c = '#4A9BE8') => `<div class="mir-f"><span>${esc(t)}</span><div class="mir-r" role="img" aria-label="${esc(t)}: ${v}">${v ? `<i style="width:${v / mx * 100}%;background:${c}"></i>` : ''}</div><b>${v}</b></div>`;
  const et = [['Solicitudes', cn('Recibida')], ['Entrevista', cn('Entrevista')], ['Admitidos', cn('Admitida')], ['Matriculados', cn('Matriculada')]], mE = Math.max(1, ...et.map(x => x[1]));
  const cur = S.grupos.slice().sort((a, b) => a.grado - b.grado || String(a.nombre).localeCompare(String(b.nombre), 'es')).map(g => [g.nombre, act.filter(e => e.grupo_id === g.id).length]).filter(x => x[1]), mC = Math.max(1, ...cur.map(x => x[1]));
  return `<section class="mir" aria-label="Dashboard Control"><div class="mir-c"><svg viewBox="0 0 32 32" fill="none" stroke="#fff" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 13c5-5 8-3 13 3 5-6 8-8 13-3-5 0-8 2-10 6l-3 5-3-5c-2-4-5-6-10-6z"/></svg><div><strong>Dashboard Control</strong><small>Matrículas ${M.an} · ${esc(S.k.nombre)}</small></div><span class="mir-h">En vivo · ${new Date(M.en).toLocaleTimeString('es-CO', { hour: 'numeric', minute: '2-digit' })}</span></div><div class="mir-b">
    <div class="mir-k">${k(nf(act.length), `Matriculados ${S.k.anio}`, pend.length ? `${pend.length} antiguos por matricular` : 'Estudiantes activos', "go('estudiantes')")}
      ${pre ? k(M.ml ? nf(ren) : '—', `Renovados para ${M.an}`, `De ${porRen.length} antiguos`, "go('matriculas')") : ''}
      ${k(M.adm ? nf(nuevos) : '—', `Nuevos para ${M.an}`, M.adm ? `${cn('Recibida')} por revisar` : 'No se pudo leer', "sel.amt='sol';go('admisiones')")}
      ${vePagos() ? k(M.car ? cop(pag) : '—', `Recaudado ${S.k.anio}`, 'Matrículas y pensiones', "go('pagos')") + k(M.car ? cop(ven) : '—', 'Saldo vencido', M.car ? pl(mora, 'estudiante en mora', 'estudiantes en mora') : 'No se pudo leer', "go('pagos')") : ''}</div>
    <div class="mir-g"><div><h4>Estudiantes nuevos por etapa</h4>${M.adm ? et.map(([t, v]) => f(t, v, mE)).join('') : '<p class="mir-o">No se pudo leer en este momento.</p>'}</div>
      <div><h4>Matriculados por curso, ${S.k.anio}</h4>${cur.length ? cur.map(([t, v]) => f(t, v, mC, '#1866B0')).join('') : '<p class="mir-o">Todavía no hay estudiantes activos en los cursos.</p>'}</div></div></div></section>`;
}
async function prepInicio() {
  resumen = null;
  if (veAdm() && S.k?.admisiones_abiertas) q(db.from('admisiones').select('id').eq('colegio_id', ctx.colegio_id).eq('estado', 'Recibida')).then(l => { if (S.admNuevas !== l.length) { S.admNuevas = l.length; if (view === 'inicio') render(); } }, () => {});
  if (isTes()) { await prepPagos(); await cargarNovedades(); await cargarPorAprobar(); return; }
  if (isAcud() && S.k?.matricula_linea) S.mlConf = !!(await q(db.from('matricula_linea').select('confirmada_en').eq('estudiante_id', propio()).eq('anio', S.k.matricula_anio)).catch(() => []))[0]?.confirmada_en;
  if (isDir() || isDoc()) await cargarPorAprobar();
  if (isDir()) {
    resumen = await q(db.rpc('resumen_colegio', { p_colegio: ctx.colegio_id }))
      .catch(async () => { await new Promise(r => setTimeout(r, 1500)); return q(db.rpc('resumen_colegio', { p_colegio: ctx.colegio_id })); });
    S.susc = await q(db.rpc('mi_suscripcion', { p_colegio: ctx.colegio_id })).catch(() => null);
    await cargarCumples();
    if (esRector() && !S.k.demo && !arranqueOculto()) await prepArranque().catch(() => {});
    if (esRector()) await prepMirador().catch(e => console.error(e));
  }
  if (isDoc()) { for (const g of gruposVis()) await cargarGrupo(g.id); }
  if (isFam()) { const e = est(propio()); if (e) await cargarGrupo(e.grupo_id).catch(() => {}); await prepCampusInicio(); }
  if (isFam() || atiende() || manejaPagos()) await cargarNovedades();
}
function vInicio() {
  const pa = S.k.periodo_actual;
  if (isTes()) {
    const c = cartera || [], venc = c.reduce((a, x) => a + +x.saldo_vencido, 0), pag = c.reduce((a, x) => a + +x.pagado, 0);
    return hola(`${saludo()}, ${esc(primero(ctx.nombre))}`, `${esc(S.k.nombre)}. Cartera del año ${S.k.anio}.`) +
      (S.prevCart?.n ? `<div class="note bloqueo"><strong>Deuda del año ${S.prevCart.anio}: ${cop(S.prevCart.v)}</strong> de ${pl(S.prevCart.n, 'estudiante', 'estudiantes')}. <button class="linkbtn" type="button" onclick="sel.panio=${S.prevCart.anio};go('pagos')">Ver la cartera de ${S.prevCart.anio}</button></div>` : '') +
      ((comps || []).length ? `<div class="note"><strong>${pl(comps.length, 'comprobante de pago espera', 'comprobantes de pago esperan')} su confirmación.</strong> <button class="linkbtn" type="button" onclick="go('pagos')">Revisarlos</button></div>` : '') +
      `<div class="stats"><div class="stat"><div class="n">${cop(pag)}</div><div class="l">Recaudado en el año</div></div>
       <div class="stat"><div class="n">${cop(venc)}</div><div class="l">Saldo vencido</div></div>
       <div class="stat"><div class="n">${c.filter(x => +x.saldo_vencido > 0).length}</div><div class="l">Estudiantes en mora</div></div></div>
       <div class="toolbar"><button class="btn" type="button" onclick="go('pagos')">Ir a pagos y cartera</button><button class="btn ghost" type="button" onclick="go('pedidos')">Tienda y pedidos${S.nov?.pedidosStaff ? ` (${S.nov.pedidosStaff} por atender)` : ''}</button></div>`;
  }
  if (isFam() && est(propio()) && est(propio()).estado !== 'Activo') {
    const ee = est(propio());
    return hola(`${saludo()}, ${esc(primero(ctx.nombre))}`, esc(S.k.nombre)) + `<div class="panel"><h2>${ee.estado === 'Pendiente' ? `${esc(ee.nombres)} aún no está matriculado(a) para ${S.k.anio}` : `${esc(ee.nombres)} figura como ${esc(ee.estado.toLowerCase())}(a) en el colegio`}</h2>${ee.estado === 'Pendiente' ? `<p>Acérquese a la secretaría del colegio para hacer la matrícula ${S.k.anio}. Mientras tanto puede consultar el estado de cuenta y pedir documentos.</p>` : ''}
      <p>${ee.estado === 'Graduado' ? '¡Felicitaciones por el grado! ' : ''}La información de los años cursados sigue guardada. ${isAcud() ? (alDia() ? 'Puede pedir constancias y certificados en <button class="linkbtn" type="button" onclick="go(\'documentos\')">Documentos</button> y consultar el estado de cuenta.' : 'Para pedir constancias y certificados, primero póngase al día: <button class="linkbtn" type="button" onclick="go(\'cuenta\')">Ver estado de cuenta</button>.') : 'Las constancias y certificados los pide su acudiente desde Colegio-IA.'}</p>
      <p class="muted">Si cree que esto es un error, comuníquese con la secretaría del colegio${S.k?.telefono ? ` (teléfono ${esc(S.k.telefono)})` : ''}.</p></div>` + redesHTML();
  }
  if (isFam() && !alDia()) return hola(`${saludo()}, ${esc(primero(ctx.nombre))}`, esc(S.k.nombre)) + avisoRestringido() + redesHTML();
  if (isDir()) {
    const r = resumen || {}; const pct = r.esperadas ? Math.round(r.registradas / r.esperadas * 100) : 0;
    return hola(`${saludo()}, ${esc(primero(ctx.nombre))}`, `${esc(S.k.nombre)}. Año lectivo ${S.k.anio}, periodo ${pa} en curso.`) + miradorHTML() + avisoPeriodoInicio() + avisoSinPlan() +
      (veAdm() ? `<button class="mat-ini" type="button" onclick="go('matriculas')"><span class="mat-ico" aria-hidden="true">📋</span><span><strong>Matrículas ${anMat()}</strong><small>Antiguos, nuevos, costos, contratos y cierre de año</small></span><span aria-hidden="true">›</span></button>` : '') +
      `<div class="stats">
        <div class="stat"><div class="n">${nf(r.activos ?? 0)}</div><div class="l">Estudiantes activos</div></div>
        <div class="stat"><div class="n">${r.grupos ?? 0}</div><div class="l">Grupos</div></div>
        <div class="stat"><div class="n">${pct}%</div><div class="l">Calificaciones del periodo ${pa} registradas</div><div class="bar"><i style="width:${pct}%"></i></div></div>
        <div class="stat"><div class="n">${r.piar ?? 0}</div><div class="l">Estudiantes con PIAR</div></div>
      </div>
      ${avisoCierre()}${panelCumples()}
      ${arranqueHTML()}
      <div class="cols">
        <section class="panel"><h2>Estudiantes en riesgo académico</h2>
          ${r.riesgo?.length ? `<ul class="list">${r.riesgo.map(x => `<li><strong>${esc(x.nombre)}</strong>, ${esc(x.grupo)}<br><span class="muted">En bajo: ${x.asignaturas.map(esc).join(', ')}</span></li>`).join('')}</ul>` : `<p class="muted">Ningún estudiante alcanza ${S.k.max_perdidas} o más asignaturas en bajo.</p>`}
        </section>
        ${esRector() ? `<section class="panel"><h2>Su suscripción</h2>${panelSuscripcion(r)}</section>` : ''}
      </div>`;
  }
  if (isDoc()) {
    const gs = gruposVis();
    return hola(`${saludo()}, ${esc(primero(ctx.nombre))}`, `${cierreDe(pa, null) && cierreDe(pa, null) < hoy() ? `Periodo ${pa}: ya pasó el cierre de calificaciones.` : `Periodo ${pa} en curso.`} ${gs.length ? 'Estos son sus grupos.' : ''}`) + avisoCierre() +
      (gs.length ? `<div class="cols">${gs.map(g => {
        const es = estsDe(g.id), as = asigsVis(g); let t = 0, r = 0; es.forEach(e => as.forEach(a => { t++; if (nota(e.id, a.id, pa) != null) r++; })); const pc = t ? Math.round(r / t * 100) : 0;
        return `<section class="panel"><h2>${esc(g.nombre)}</h2><p class="muted">${pl(es.length, 'estudiante', 'estudiantes')}, ${g.nivel === 'preescolar' ? pl(as.length, 'dimensión', 'dimensiones') : pl(as.length, 'asignatura', 'asignaturas')}</p>
          <p>Calificaciones del periodo ${pa}: ${r} de ${t}</p><div class="bar"><i style="width:${pc}%"></i></div>
          <div class="toolbar" style="margin-top:14px"><button class="btn sm" type="button" onclick="sel.g='${g.id}';sel.a='';go('notas')">Registrar calificaciones</button><button class="btn ghost sm" type="button" onclick="sel.g='${g.id}';go('asistencia')">Tomar asistencia</button></div></section>`;
      }).join('')}</div>` : '<div class="panel empty">Aún no tiene grupos asignados. Pida a coordinación que se los asigne.</div>') + redesHTML();
  }
  const e = est(propio());
  if (!e) return head('Inicio') + '<div class="panel empty">No encontramos la información del estudiante.</div>';
  const g = grupo(e.grupo_id);
  if (!g) return head(`Hola`, '') + '<div class="panel empty">El estudiante aún no tiene grupo asignado.</div>';
  const pr = promedio(e.id), pe = perdidas(e.id);
  return hola(ctx.rol === 'acudiente' ? `${saludo()}, ${esc(primero(ctx.nombre))}` : `${saludo()}, ${esc(primero(e.nombres))}`, `${ctx.rol === 'acudiente' ? `Seguimiento de ${esc(e.nombres)} · ` : ''}${esc(g.nombre)}.${g.director_nombre ? ` Director(a) de grupo: ${esc(g.director_nombre)}.` : ''}`) + avisoCuota() + mlAvisoInicio() + juegoInicioHTML() + hoyFamilia() + campusInicioHTML() +
    `<div class="stats">
      <div class="stat"><div class="n">${g.nivel === 'preescolar' ? 'Cualitativa' : pr == null ? '—' : N(pr)}</div><div class="l">${g.nivel === 'preescolar' ? 'Valoración por dimensiones' : 'Promedio acumulado' + (pr == null ? '' : ', ' + desem(pr))}</div></div>
      <div class="stat"><div class="n">${pe.length}</div><div class="l">Asignaturas en bajo</div></div>
      <div class="stat"><div class="n">${fallas(e.id)}</div><div class="l">${porClase() ? 'Fallas (horas de clase)' : 'Fallas registradas'} · <button class="linkbtn" type="button" onclick="detalleFallas('${e.id}')">Ver fechas</button></div></div>
    </div>
    ${noLeidos() ? `<div class="note">Tiene <strong>${noLeidos()}</strong> ${noLeidos() === 1 ? 'comunicado sin leer' : 'comunicados sin leer'}. <button class="linkbtn" type="button" onclick="go('comunicados')">Ver comunicados</button></div>` : ''}

    <section class="panel"><h2>Calificaciones por ${g.nivel === 'preescolar' ? 'dimensión' : 'asignatura'}</h2><div class="tbl"><table><thead><tr><th>${g.nivel === 'preescolar' ? 'Dimensión' : 'Asignatura'}</th><th>Acumulado</th><th></th></tr></thead><tbody>
    ${asigsDe(g).map(a => { const d = defin(e.id, a.id); return `<tr><td>${esc(a.nombre)}${porClase() && fallasAsig(e.id, a.id) ? ` <span class="muted">(${pl(fallasAsig(e.id, a.id), 'falla', 'fallas')})</span>` : ''}</td><td>${g.nivel === 'preescolar' ? (d == null ? '<span class="muted">Sin valorar</span>' : desem(d)) : chip(d)}</td><td><button class="linkbtn" type="button" onclick="detalleAsig('${a.id}')">Ver detalle</button></td></tr>`; }).join('')}</tbody></table></div>
    <div class="toolbar" style="margin-top:12px"><button class="btn sm" type="button" onclick="go('boletines')">Ver boletín</button></div></section>${redesHTML()}`;
}

/* =====================================================================
   Estudiantes y matrícula (directivos)
   ===================================================================== */
async function prepEstudiantes() {
  contEst = {}; await cargarSubCfg();
  await cargarMiembros();
  S.acud = await all(() => db.from('acudientes').select('*').eq('colegio_id', ctx.colegio_id).order('orden'));
}
const acudDe = eid => (S.acud || []).filter(a => a.estudiante_id === eid).sort((a, b) => a.orden - b.orden);
function vEstudiantes() {
  const act = S.ests.filter(e => e.estado === 'Activo' && !e.control);
  return head('Estudiantes y matrícula', 'Matricule, consulte y retire estudiantes. Cada matrícula recibe folio automático.',
    `<div class="toolbar" style="margin:0"><button class="btn ghost" type="button" onclick="exportarEstudiantes()" ${S.ests.length ? '' : 'disabled'}>Exportar a Excel</button>${puede('matricula') && S.grupos.length ? '<button class="btn ghost" type="button" onclick="formCargaExcel()">Cargar desde Excel</button>' : ''}<button class="btn ghost" type="button" onclick="libroMatricula()" ${S.ests.length ? '' : 'disabled'}>Libro de matrícula</button><button class="btn" type="button" onclick="formEst()" ${!puede('matricula') ? 'disabled title="Sin permiso de matrícula (Parametrización › Permisos)"' : S.grupos.length ? '' : 'disabled title="Primero crea los grupos en Parametrización"'}>Matricular estudiante</button></div>`) +
    avisoTopePlan(act.length) + (S.grupos.length ? '' : '<div class="note">Antes de matricular, cree los cursos en <button class="linkbtn" type="button" onclick="go(\'config\')">Parametrización</button>.</div>') +
    `<div class="panel"><div class="toolbar">
      <label class="field"><span>Grupo</span><select onchange="sel.fg=this.value;drawEst()"><option value="">Todos</option>${S.grupos.map(g => opt(g.id, g.nombre, sel.fg)).join('')}</select></label>
      <label class="field"><span>Estado</span><select onchange="sel.fe=this.value;drawEst()">${['Activo', 'Pendiente', 'Retirado', 'Graduado', ''].map(x => opt(x, x === 'Pendiente' ? 'Por matricular' : x || 'Todos', sel.fe ?? 'Activo')).join('')}</select></label>
      <label class="field"><span>Buscar</span><input type="search" value="${esc(sel.q)}" placeholder="Nombre o documento" oninput="sel.q=this.value;drawEst()"></label>
      <span class="muted" style="margin-left:auto" id="estCnt">${pl(act.length, "activo", "activos")}</span></div>
      <div class="tbl fija-der fija-2" id="estTbl"></div></div>`;
}
function familiaDe(eid) { return (S.miembros || []).filter(m => m.estudiante_id === eid); }
// v0.30: buscar por palabras en cualquier orden y sin importar tildes («sofia castro» encuentra a CASTRO DÍAZ SOFÍA)
const coincide = (texto, qq) => { const t = sinTilde(texto); return sinTilde(qq).split(/\s+/).filter(Boolean).every(w => t.includes(w)); };
function drawEst() {
  const qq = sel.q.toLowerCase().trim(), fe = sel.fe ?? 'Activo';
  const l = S.ests.filter(e => (!sel.fg || e.grupo_id === sel.fg) && (!fe || e.estado === fe) && (!qq || coincide(nom(e), qq) || e.doc.includes(qq))).sort((a, b) => a.folio - b.folio);
  { const c = $('#estCnt'); if (c) c.textContent = (qq || sel.fg || fe !== 'Activo') ? `${pl(l.length, 'resultado', 'resultados')} de ${pl(S.ests.filter(e => e.estado === 'Activo' && !e.control).length, 'activo', 'activos')}` : pl(l.filter(x => !x.control).length, 'activo', 'activos'); }   // v0.33: el contador sigue la búsqueda
  $('#estTbl').innerHTML = l.length ? `<table><thead><tr><th>Folio</th><th>Estudiante</th><th>Documento</th><th>Grupo</th><th>Acudiente</th><th>Accesos</th><th>Estado</th><th></th></tr></thead><tbody>
  ${l.map(e => {
    const fam = familiaDe(e.id), a1 = acudDe(e.id)[0];
    return `<tr class="${e.estado === 'Activo' ? '' : 'dim'}"><td>${e.folio}</td><td><strong>${esc(e.apellidos)}</strong> ${esc(e.nombres)} ${e.control ? '<span class="tag" title="Estudiante de prueba del curso: no genera cobros; sirve para «Ver como estudiante»">PRUEBA</span>' : ''}${e.piar ? '<span class="tag piar">PIAR</span>' : ''}${e.recomendaciones_medicas ? ' <span class="tag t2" title="' + esc(e.recomendaciones_medicas) + '">Salud</span>' : ''}${e.estado === 'Activo' && !e.autoriza_datos ? ' <span class="tag t3" title="Falta la autorización de tratamiento de datos (Ley 1581)">Sin autorización de datos</span>' : ''}${e.estado === 'Activo' && fichaIncompleta(e) ? ' <span class="tag t3" title="Faltan datos que pide el SIMAT. Abra Editar ficha para completarlos">Ficha incompleta</span>' : ''}</td><td>${e.tipo_doc} ${esc(e.doc)}</td><td>${esc(grupo(e.grupo_id)?.nombre || '—')}</td>
    <td>${esc(a1?.nombres || e.acudiente_nombre || '')}<br><span class="muted">${esc(a1?.telefono || e.acudiente_tel || '')}</span></td>
    <td>${fam.map(m => `<span class="tag" title="${esc(m.email)}">${ROL_TXT[m.rol]}${m.user_id ? '' : ' pendiente'}</span>`).join(' ')} <button class="btn ghost sm" type="button" onclick="formFamilia('${e.id}')">Invitar</button></td>
    <td>${e.estado}${e.fecha_retiro ? `<br><span class="muted">${fmtF(e.fecha_retiro)}</span>` : ''}</td>
    <td>${e.estado === 'Activo' && !e.control && (puede('matricula') || vePagos()) ? `<button class="btn sm btn-contrato" type="button" onclick="accionEst('${e.id}','contrato')" title="Contrato de matrícula, carta de instrucciones y pagaré">📄 Contrato</button>` : ''}<select class="acc" aria-label="Acciones" onchange="accionEst('${e.id}',this.value);this.value=''"><option value="">Acciones…</option>
      <option value="editar">${puede('matricula') ? 'Editar ficha' : 'Ver ficha'}</option><option value="hoja">Hoja de matrícula</option><option value="constancia">Constancia de estudio</option>
      <option value="certificado">Constancia con calificaciones</option><option value="anteriores">Certificados de años anteriores</option>${e.estado === 'Activo' && (puede('matricula') || vePagos()) ? '<option value="contrato">Contrato de matrícula y pagaré</option>' : ''}${e.estado === 'Retirado' ? '<option value="retiro">Constancia de retiro (SIMAT)</option>' : ''}${!puede('matricula') ? '' : e.estado === 'Activo' ? '<option value="retirar">Registrar retiro</option>' : '<option value="reactivar">Reactivar</option>'}</select></td></tr>`;
  }).join('')}</tbody></table>` : '<div class="empty">No hay estudiantes con ese filtro.</div>';
}
// v0.29: antes de entregar un documento a un estudiante con pagos vencidos, avisar (la ficha promete que no «se van sin pagar»)
async function avisoDeudaDoc(eid) {
  if (!vePagos()) return true;
  const [f, prev] = await Promise.all([q(db.rpc('estado_cuenta', { p_estudiante: eid, p_anio: S.k.anio })).catch(() => []), deudasAnteriores(eid).catch(() => [])]);
  const fv = f.filter(x => esVenc(x, S.k.anio) && +x.saldo > 0), pv = prev.filter(x => +x.saldo > 0);
  const v = fv.reduce((a, x) => a + +x.saldo, 0) + pv.reduce((a, x) => a + +x.saldo, 0);
  if (!v) return true;
  // v0.43.5: se ve QUÉ se debe y se puede registrar el pago ahí mismo (efectivo, transferencia, Bre-B…) antes de entregar el documento
  const filas = [...pv.map(x => `<li>${esc(x.concepto || 'Cobro')} ${x.anioCobro || ''}: <strong>${cop(x.saldo)}</strong></li>`), ...fv.map(x => `<li>${esc(x.concepto || 'Cobro')}${MESES[x.mes] ? ' ' + MESES[x.mes] : ''}: <strong>${cop(x.saldo)}</strong></li>`)].join('');
  const r = await dialogo(`<p><strong>${esc(nom(est(eid)))}</strong> tiene <strong>${cop(v)}</strong> pendientes a la fecha (vencidos o que vencen hoy):</p><ul style="margin:6px 0 10px 18px">${filas}</ul>
    <p class="muted" style="margin:0 0 10px">Si la familia ya pagó, oprima «Registrar pago» y anote cómo pagó (efectivo, transferencia, Bre-B…) y la referencia. Así el documento sale sin deuda y queda el soporte.</p>
    <div class="modal-foot"><button class="btn ghost" type="button" onclick="dlgFin(false)">Cancelar</button><button class="btn ghost" type="button" onclick="dlgFin('pagar')">💵 Registrar pago</button><button class="btn" type="button" onclick="dlgFin(true)">Entregar de todas formas</button></div>`);
  if (r === 'pagar') { await abrirCuenta(eid); return false; }
  return r === true;
}
async function accionEst(id, a) {
  if (a === 'editar') return formEst(id);
  if (['constancia', 'certificado', 'anteriores', 'retiro'].includes(a) && !(await avisoDeudaDoc(id))) return;
  if (['hoja', 'constancia', 'certificado'].includes(a) && !(await guard(async () => { await prepDocsEst([id], a === 'hoja'); return true; }))) return;
  if (a === 'hoja') return showDocs(hojaMatricula(id), 'Hoja de matrícula', nomArchivo('Hoja de matrícula', est(id)));
  if (a === 'constancia') return verDocSellado(constancia(id), 'Constancia de estudio', nomArchivo('Constancia de estudio', est(id)), 'constancia', id, S.k.anio, { grado: grupo(est(id).grupo_id)?.nombre || '', estado: est(id).estado });
  if (a === 'certificado' && est(id)?.estado === 'Graduado') { const ua = await ultimoAnioHist(id); if (ua) return certAnio(id, ua); }   // v0.32.1: el egresado recibe el certificado de su último año, no uno vacío del año nuevo
  if (a === 'certificado') { const e = est(id); await guard(() => cargarGrupo(e.grupo_id)); return verDocSellado(certificado(id), 'Constancia con calificaciones', nomArchivo('Constancia con calificaciones', e), 'certificado', id, S.k.anio, { grado: grupo(e.grupo_id)?.nombre || '' }); }
  if (a === 'retiro') { await guard(() => prepDocsEst([id])); const e = est(id); return e.estado === 'Activo' ? showDocs(constanciaRetiro(id), 'Constancia de retiro', nomArchivo('Constancia de retiro', e)) : verDocSellado(constanciaRetiro(id), 'Constancia de retiro', nomArchivo('Constancia de retiro', e), 'retiro', id, S.k.anio, { fecha_retiro: e.fecha_retiro || '' }); }
  if (a === 'anteriores') return certAnteriores(id);
  if (a === 'contrato') { const an = S.k.matricula_anio || 0; if (an > S.k.anio) return openModal('Contrato de matrícula y pagaré', `<p>¿De qué año?</p><div class="modal-foot"><button class="btn ghost" type="button" onclick="closeModal();generarContrato('${id}', ${S.k.anio})">${S.k.anio} (año en curso)</button><button class="btn" type="button" onclick="closeModal();generarContrato('${id}', ${an})">${an} (renovación)</button></div>`); return generarContrato(id); }
  if (a === 'retirar') return formRetiro(id);
  if (a === 'reactivar') return reactivar(id);
}

/* ---------- Ficha de matrícula (datos del SIMAT) ---------- */
const TIPOS_DOC = ['RC', 'NUIP', 'TI', 'CC', 'CE', 'PPT', 'PEP'];
const LISTAS = {
  sexo: ['', 'Femenino', 'Masculino'], rh: ['', 'O+', 'O-', 'A+', 'A-', 'B+', 'B-', 'AB+', 'AB-'],
  zona: ['', 'Urbana', 'Rural'], estrato: ['', '1', '2', '3', '4', '5', '6', 'Sin estrato'],
  jornada: ['Mañana', 'Tarde', 'Única', 'Completa', 'Nocturna', 'Fin de semana'],
  situacion: ['Nuevo', 'Antiguo', 'Promovido', 'Repitente', 'Transferido'],
  etnia: ['No aplica', 'Afrocolombiano', 'Indígena', 'Raizal', 'Palenquero', 'Rom (gitano)'],
  discapacidad: ['No aplica', 'Física', 'Auditiva', 'Visual', 'Sordoceguera', 'Intelectual', 'Psicosocial', 'Múltiple', 'Trastorno del espectro autista', 'Otra'],
  capacidades: ['No aplica', 'Capacidades excepcionales', 'Talento excepcional'],
  parentesco: ['Madre', 'Padre', 'Abuela', 'Abuelo', 'Tía', 'Tío', 'Hermana', 'Hermano', 'Tutor legal', 'Otro'],
};
const fIn = (id, l, v, extra = '') => `<label class="field"><span>${l}</span><input id="${id}" value="${esc(v ?? '')}" ${extra}></label>`;
const fSel = (id, l, lista, v) => `<label class="field"><span>${l}</span><select id="${id}">${lista.map(x => opt(x, x || '—', v ?? '')).join('')}</select></label>`;
const fTa = (id, l, v, ph = '') => `<label class="field full"><span>${l}</span><textarea id="${id}" placeholder="${esc(ph)}">${esc(v ?? '')}</textarea></label>`;
function filaAcud(a, i) {
  return `<fieldset class="acud" data-id="${a.id || ''}" style="border:1px solid var(--line);border-radius:8px;padding:10px 12px;margin:0 0 10px">
    <legend style="padding:0 6px;font-weight:700">Acudiente ${i + 1}</legend><div class="formgrid">
    <label class="field"><span>Parentesco</span><select class="aPar">${LISTAS.parentesco.map(x => opt(x, x, a.parentesco || (i ? 'Padre' : 'Madre'))).join('')}</select></label>
    <label class="field"><span>Nombres y apellidos</span><input class="aNom" value="${esc(a.nombres || '')}"></label>
    <label class="field"><span>Tipo de documento</span><select class="aTd">${['CC', 'CE', 'PPT', 'PEP', 'Pasaporte'].map(x => opt(x, x, a.tipo_doc || 'CC')).join('')}</select></label>
    <label class="field"><span>Número de documento</span><input class="aDoc" inputmode="numeric" value="${esc(a.doc || '')}"></label>
    <label class="field"><span>Teléfono</span><input class="aTel" inputmode="tel" value="${esc(a.telefono || '')}"></label>
    <label class="field"><span>Correo electrónico</span><input class="aEmail" type="email" value="${esc(a.email || '')}"></label>
    <label class="field"><span>Dirección</span><input class="aDir" value="${esc(a.direccion || '')}"></label>
    <label class="field"><span>Ocupación</span><input class="aOcu" value="${esc(a.ocupacion || '')}"></label>
    <label class="field chk"><input type="checkbox" class="aResp" ${a.responsable_pago ? 'checked' : ''}> Responsable de pagos</label>
    </div></fieldset>`;
}
function formEst(id) {
  const sig = !id && S.matSig, anS = S.k.anio + 1, ant = !!id && S.matAnt === id; S.matSig = false; S.matAnt = null;
  const fIni = hoy() < `${S.k.anio}-01-01` ? `${S.k.anio}-01-01` : hoy();
  const e = id ? (ant ? { ...est(id), fecha_matricula: est(id).fecha_matricula && est(id).fecha_matricula >= `${S.k.anio}-01-01` ? est(id).fecha_matricula : fIni } : est(id)) : { tipo_doc: '', grupo_id: sel.fg || S.grupos[0]?.id, jornada: 'Mañana', situacion: 'Nuevo', pais_origen: 'Colombia', fecha_matricula: fIni, piar: false };
  const ac = id ? acudDe(id) : [];
  if (id && !ac.length && e.acudiente_nombre) ac.push({ nombres: e.acudiente_nombre, telefono: e.acudiente_tel || '', responsable_pago: true });
  while (ac.length < 2) ac.push({});
  fotoNueva = null; setTimeout(() => cargarFotoFicha(id), 0);
  openModal(ant ? `Matricular a ${nom(e)} en ${S.k.anio}` : id ? `Ficha de ${nom(e)}` : sig ? `Matricular estudiante nuevo ${anS}` : `Matricular estudiante en ${S.k.anio}`, `${sig ? `<div class="note">Matrícula para el año <strong>${anS}</strong>. El estudiante entra a su curso cuando se haga el Cierre de año ${S.k.anio}; ahí también se suben la foto y se imprimen el contrato y el pagaré.</div>` : ant ? `<div class="note">Revise y corrija los datos. Al oprimir <strong>Matricular en ${S.k.anio}</strong> queda matriculado(a) en el curso elegido y salen el contrato, la carta de instrucciones y el pagaré para imprimir.</div>` : !id ? `<div class="note">Esta ventana matricula en el año en curso (<strong>${S.k.anio}</strong>). Para ${anS} use <button class="linkbtn" type="button" onclick="closeModal();go('matriculas')">Matrículas</button>.</div>` : ''}
    <div class="ficha-foto"${sig ? ' hidden' : ''}><div class="carnet-foto" id="fichaFoto"><span>${id ? 'Cargando…' : 'Sin foto'}</span></div>
      <div><strong>Foto del estudiante</strong><p class="muted" style="margin:4px 0 8px">Es la misma del carnet, la hoja de matrícula, las constancias y el boletín. Foto tipo documento, de frente y con fondo claro.</p>
      ${isDir() ? `<label class="btn ghost sm">Subir o cambiar foto<input type="file" accept="image/*" hidden onchange="elegirFotoFicha(this,'${id || ''}')"></label>` : ''}</div></div>
    <h3>Datos del estudiante</h3><div class="formgrid">
      ${fIn('fNom', 'Nombres', e.nombres)}${fIn('fApe', 'Apellidos', e.apellidos)}
      <label class="field"><span>Tipo de documento</span><select id="fTd"${e.tipo_doc ? ' data-tocado="1"' : ''}>${e.tipo_doc ? '' : '<option value="">Elija (se sugiere por la edad)</option>'}${TIPOS_DOC.map(t => opt(t, t, e.tipo_doc)).join('')}</select></label>
      ${fIn('fDoc', 'Número de documento', e.doc, 'inputmode="numeric"')}${fIn('fExp', 'Lugar de expedición', e.lugar_expedicion)}
      ${fIn('fNac', 'Fecha de nacimiento', e.fnac, 'type="date"')}${fIn('fLNac', 'Lugar de nacimiento', e.lugar_nacimiento)}
      ${fSel('fSexo', 'Sexo', LISTAS.sexo, e.sexo)}${fIn('fPais', 'País de origen', e.pais_origen)}
      ${fIn('fDir', 'Dirección de residencia', e.direccion)}${fIn('fBar', 'Barrio', e.barrio)}${fIn('fMun', 'Municipio', e.municipio)}
      ${fSel('fZona', 'Zona', LISTAS.zona, e.zona)}${fSel('fEstr', 'Estrato', LISTAS.estrato, e.estrato)}
      ${fIn('fTel', 'Teléfono del estudiante', e.telefono, 'inputmode="tel"')}${fIn('fEmail', 'Correo del estudiante', e.email, 'type="email"')}
      ${fSel('fEtnia', 'Grupo étnico', LISTAS.etnia, e.etnia || 'No aplica')}
      <label class="field chk"><input id="fVict" type="checkbox" ${e.victima_conflicto ? 'checked' : ''}> Víctima del conflicto armado</label>
    </div>
    <h3 style="margin-top:14px">Salud e inclusión</h3><div class="formgrid">
      ${fIn('fEps', 'EPS o entidad de salud', e.eps)}${fSel('fRh', 'Grupo sanguíneo y RH', LISTAS.rh, e.rh)}${fIn('fSis', 'SISBÉN (grupo)', e.sisben, 'placeholder="Ej.: B4, o No tiene"')}
      ${fSel('fDisc', 'Discapacidad', LISTAS.discapacidad, e.discapacidad || 'No aplica')}${fSel('fCap', 'Capacidades o talentos excepcionales', LISTAS.capacidades, e.capacidades_excepcionales || 'No aplica')}
      ${fTa('fCond', 'Condición especial', e.condicion_especial, 'Diagnóstico o condición que requiera apoyos. Solo lo ven directivos y docentes del grupo.')}
      <label class="field full chk"><input id="fPiar" type="checkbox" ${e.piar ? 'checked' : ''}> Requiere PIAR (Decreto 1421 de 2017)</label>
      ${fTa('fMed', 'Recomendaciones médicas especiales', e.recomendaciones_medicas, 'Alergias, medicamentos, restricciones, qué hacer en caso de emergencia.')}
    </div>
    <h3 style="margin-top:14px">Matrícula</h3><div class="formgrid">
      ${sig ? `<label class="field"><span>Grado en ${anS}</span><select id="fGr"><option value="">Elija el grado</option>${[...new Set(S.grupos.map(g => g.grado))].sort((a, b) => a - b).map(g => opt(g, gradoTxt(g), '')).join('')}</select></label>`
        : `<label class="field"><span>Curso</span><select id="fGr">${S.grupos.map(g => opt(g.id, g.nombre, e.grupo_id)).join('')}</select></label>`}
      ${fSel('fJor', 'Jornada', LISTAS.jornada, e.jornada)}${fSel('fSit', 'Situación', LISTAS.situacion, e.situacion)}
      ${fIn('fFMat', 'Fecha de matrícula', e.fecha_matricula, 'type="date"')}${fIn('fProc', 'Institución de procedencia', e.institucion_procedencia)}
    </div>
    ${ant || (!id && !sig) || (id && e.estado === 'Activo' && puede('matricula')) ? subsidioHTML() : ''}
    <h3 style="margin-top:14px">Acudientes</h3><div id="acudBox">${ac.map(filaAcud).join('')}</div>
    <button class="btn ghost sm" type="button" onclick="agregarAcud()">Agregar otro acudiente</button>
    <h3 style="margin-top:14px">Autorización de datos personales</h3>
    <p class="muted" style="margin:0 0 8px">Ley 1581 de 2012 y Decreto 1377 de 2013. El acudiente debe firmar esta autorización en la hoja de matrícula.</p>
    <div class="formgrid">
      <label class="field full chk"><input id="fAut" type="checkbox" ${e.autoriza_datos ? 'checked' : ''}> El acudiente autoriza el tratamiento de los datos personales del estudiante, incluidos los datos de salud, para fines académicos, administrativos y de bienestar.</label>
      <label class="field full chk"><input id="fImg" type="checkbox" ${e.autoriza_imagen ? 'checked' : ''}> Autoriza el uso de la imagen del estudiante en fotos y videos institucionales.</label>
      ${fIn('fAutPor', 'Nombre de quien autoriza', e.autoriza_por || ac[0]?.nombres || '')}${fIn('fAutFec', 'Fecha de la autorización', e.autoriza_fecha || hoy(), 'type="date"')}
    </div>
    <div class="modal-foot"><button class="btn ghost" type="button" onclick="closeModal()">Cancelar</button>${sig ? `<button class="btn" type="button" onclick="guardarNuevoSig()">Matricular para ${anS}</button>` : ant ? `<button class="btn" type="button" onclick="guardarEst('${id}', true)">Matricular en ${S.k.anio}</button>` : puede('matricula') ? `<button class="btn" type="button" onclick="guardarEst('${id || ''}')">${id ? 'Guardar cambios' : 'Matricular'}</button>` : ''}</div>`);
}
function agregarAcud() { const b = $('#acudBox'); b.insertAdjacentHTML('beforeend', filaAcud({}, b.children.length)); }
const vv = id => { const el = $('#' + id); return el ? (el.type === 'checkbox' ? el.checked : el.dataset.din !== undefined ? dinV(el) : el.value.trim()) : null; };
// Revisión 20 oct: la matrícula no se guarda incompleta (datos que pide el SIMAT y al menos un acudiente completo).
// Las autorizaciones de datos e imagen NO son obligatorias: la familia puede no autorizar y es válido.
const OBLIG_EST = [['fNom', 'nombres', 'Nombres'], ['fApe', 'apellidos', 'Apellidos'], ['fTd', 'tipo_doc', 'Tipo de documento'], ['fDoc', 'doc', 'Número de documento'],
  ['fNac', 'fnac', 'Fecha de nacimiento'], ['fSexo', 'sexo', 'Sexo'],
  ['fDir', 'direccion', 'Dirección de residencia'], ['fBar', 'barrio', 'Barrio'], ['fMun', 'municipio', 'Municipio'], ['fZona', 'zona', 'Zona'], ['fEstr', 'estrato', 'Estrato'],
  ['fEps', 'eps', 'EPS o entidad de salud'],
  ['fGr', 'grupo_id', 'Curso'], ['fJor', 'jornada', 'Jornada'], ['fSit', 'situacion', 'Situación'], ['fFMat', 'fecha_matricula', 'Fecha de matrícula']];
const OBLIG_ACU = [['.aNom', 'nombres', 'nombres y apellidos'], ['.aDoc', 'doc', 'número de documento'], ['.aTel', 'telefono', 'teléfono'], ['.aEmail', 'email', 'correo'], ['.aDir', 'direccion', 'dirección'], ['.aOcu', 'ocupacion', 'ocupación']];
function validarMatricula(d, acs) {
  document.querySelectorAll('.modal .falta').forEach(x => x.classList.remove('falta'));
  const f = [], marca = el => el?.closest('.field')?.classList.add('falta');
  OBLIG_EST.forEach(([id, k, l]) => { if (!d[k]) { f.push(l); marca($('#' + id)); } });
  if (d.doc && !docOk(d.tipo_doc, d.doc)) { f.push(['CC', 'TI', 'RC', 'NUIP'].includes(d.tipo_doc) ? 'Número de documento del estudiante (solo números, sin puntos ni letras)' : 'Número de documento del estudiante (letras y números, sin puntos)'); marca($('#fDoc')); }
  if (d.fnac && (!fechaReal(d.fnac) || d.fnac > hoy() || d.fnac < '1990-01-01')) { f.push('Fecha de nacimiento (no puede ser futura ni anterior a 1990)'); marca($('#fNac')); }
  if (d.nombres && d.nombres.trim().length < 2) { f.push('Nombres completos (al menos 2 letras)'); marca($('#fNom')); }
  if (d.apellidos && d.apellidos.trim().length < 2) { f.push('Apellidos completos (al menos 2 letras)'); marca($('#fApe')); }
  if (d.email && !correoOk(d.email)) { f.push('Correo del estudiante válido (o déjelo vacío)'); marca($('#fEmail')); }
  const filas = [...document.querySelectorAll('#acudBox .acud')];
  const usados = acs.map((a, i) => ({ a, el: filas[i] })).filter(x => x.a.nombres || x.a.doc || x.a.telefono || x.a.email || x.a.direccion || x.a.ocupacion);
  if (!usados.length) { f.push('Al menos un acudiente con todos sus datos'); marca(filas[0]?.querySelector('.aNom')); }
  usados.forEach(({ a, el }) => {
    const n = `Acudiente ${a.orden}`;
    (a.responsable_pago ? OBLIG_ACU : OBLIG_ACU.slice(0, 3)).forEach(([c, k, l]) => { if (!a[k]) { f.push(`${n}: ${l}`); marca(el.querySelector(c)); } });
    if (a.doc && !docOk(a.tipo_doc, a.doc)) { f.push(`${n}: número de documento ${['CC', 'TI', 'RC', 'NUIP'].includes(a.tipo_doc) ? 'solo con números' : ''} sin puntos`); marca(el.querySelector('.aDoc')); }
    if (a.telefono && !/^[0-9+ ]{7,15}$/.test(a.telefono)) { f.push(`${n}: teléfono válido`); marca(el.querySelector('.aTel')); }
    if (a.email && !correoOk(a.email)) { f.push(`${n}: correo válido`); marca(el.querySelector('.aEmail')); }
  });
  acs.forEach((a, i) => { if (a.responsable_pago && !usados.some(u => u.a === a)) { f.push(`Acudiente ${i + 1} está marcado como responsable de pagos pero no tiene datos`); marca(filas[i].querySelector('.aResp')); } });
  const resp = usados.filter(u => u.a.responsable_pago).length;
  if (usados.length && resp !== 1) { f.push(resp ? 'Solo un acudiente puede ser el responsable de pagos' : 'Marque cuál acudiente es el responsable de pagos'); usados.forEach(u => marca(u.el.querySelector('.aResp'))); }
  return f;
}
function avisoFaltan(f) {
  const el = document.querySelector('.modal .falta'); if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
  toast(`Falta completar: ${f.slice(0, 4).join(', ')}${f.length > 4 ? ` y ${f.length - 4} más (en rojo)` : ''}`);
}
const fichaIncompleta = e => OBLIG_EST.some(([, k]) => !e[k]);
function leerFicha() {
  const d = {
    nombres: vv('fNom'), apellidos: vv('fApe'), tipo_doc: vv('fTd'), doc: vv('fDoc'), lugar_expedicion: vv('fExp'), fnac: vv('fNac') || null,
    lugar_nacimiento: vv('fLNac'), sexo: vv('fSexo'), pais_origen: vv('fPais'), direccion: vv('fDir'), barrio: vv('fBar'), municipio: vv('fMun'),
    zona: vv('fZona'), estrato: vv('fEstr'), telefono: vv('fTel'), email: vv('fEmail'), etnia: vv('fEtnia'), victima_conflicto: vv('fVict'),
    eps: vv('fEps'), rh: vv('fRh'), sisben: vv('fSis'), discapacidad: vv('fDisc'), capacidades_excepcionales: vv('fCap'),
    condicion_especial: vv('fCond'), piar: vv('fPiar'), recomendaciones_medicas: vv('fMed'),
    grupo_id: vv('fGr'), jornada: vv('fJor'), situacion: vv('fSit'), fecha_matricula: vv('fFMat') || null, institucion_procedencia: vv('fProc'),
    autoriza_datos: vv('fAut'), autoriza_imagen: vv('fImg'), autoriza_por: vv('fAutPor'), autoriza_fecha: vv('fAutFec') || null,
  };
  const acs = [...document.querySelectorAll('#acudBox .acud')].map((f, i) => ({
    id: f.dataset.id || null, orden: i + 1, parentesco: f.querySelector('.aPar').value, nombres: f.querySelector('.aNom').value.trim(),
    tipo_doc: f.querySelector('.aTd').value, doc: f.querySelector('.aDoc').value.trim(), telefono: f.querySelector('.aTel').value.trim(),
    email: f.querySelector('.aEmail').value.trim(), direccion: f.querySelector('.aDir').value.trim(), ocupacion: f.querySelector('.aOcu').value.trim(),
    responsable_pago: f.querySelector('.aResp').checked }));
  return { d, acs };
}
async function guardarEst(id, ant) {
  const { d, acs } = leerFicha(), conSub = !!$('#fSub')?.checked, subV = {};
  if (conSub) { for (const [k, id] of [['matricula', 'fSubM'], ['pension', 'fSubP']]) { const el = $('#' + id); if (!el) continue; const v = dinV(el); if (v === 'NaN') return toast('Revise el valor con subsidio'); if (v === '') return toast('Escriba el valor con subsidio de la ' + (k === 'matricula' ? 'matrícula' : 'pensión') + ' o desmarque «Aplica subsidio»'); subV[k] = +v; } }
  if (ant) d.estado = 'Activo';
  // la matrícula de un año no puede tener fecha del año anterior (generaría cobros de ese año)
  if ((ant || !id) && d.fecha_matricula && d.fecha_matricula < `${S.k.anio}-01-01`) d.fecha_matricula = `${S.k.anio}-01-01`;
  const faltan = validarMatricula(d, acs);
  if (faltan.length) return avisoFaltan(faltan);
  d.doc = d.doc.replace(/[\s.]/g, '');
  acs.forEach(a => { a.doc = a.doc.replace(/[\s.]/g, ''); a.email = a.email.toLowerCase(); });
  const a1 = acs.find(a => a.nombres);
  d.acudiente_nombre = a1.nombres; d.acudiente_tel = a1.telefono;
  // aviso: una fecha de matrícula anterior genera de una vez los cobros de los meses pasados
  const fAnt = id ? est(id)?.fecha_matricula : null;
  if (d.fecha_matricula && d.fecha_matricula < hoy() && d.fecha_matricula !== fAnt && +d.fecha_matricula.slice(0, 4) === +S.k.anio && d.fecha_matricula.slice(5, 7) < hoy().slice(5, 7)
      && !(await confirmar(`La fecha de matrícula ${fmtF(d.fecha_matricula)} es de un mes anterior: el estado de cuenta tendrá desde ya las cuotas de esos meses (y si quedan sin pagar, la familia puede quedar con acceso limitado). ¿Continuar?`, 'Sí, guardar con esa fecha'))) return;
  if (d.doc && S.ests.some(x => x.id !== id && x.doc === d.doc)) {
    const otro = S.ests.find(x => x.id !== id && x.doc === d.doc);
    return toast(`Ya hay un estudiante con el documento ${d.doc}: ${nom(otro)} (${otro.estado})${otro.estado !== 'Activo' ? '. Búsquelo en la lista y use Acciones › Reactivar' : ''}`);
  }
  const r = await guard(async () => {
    const e = id ? await uno(db.from('estudiantes').update(d).eq('id', id).select().single())
                 : await q(db.from('estudiantes').insert({ ...d, colegio_id: ctx.colegio_id }).select().single());
    for (const a of acs) {
      const { id: aid, ...datos } = a;
      if (!a.nombres) { if (aid) await q(db.from('acudientes').delete().eq('id', aid)); continue; }
      if (aid) await uno(db.from('acudientes').update(datos).eq('id', aid).select('id'));
      else await q(db.from('acudientes').insert({ ...datos, estudiante_id: e.id, colegio_id: ctx.colegio_id }));
    }
    return e;
  }, ant ? `Matriculado(a) en ${S.k.anio}` : id ? 'Ficha actualizada' : 'Estudiante matriculado');
  if (!r) return;
  if (id) Object.assign(est(id), r); else S.ests.push(r);
  if (!id && fotoNueva) { const fo = fotoNueva; fotoNueva = null; await guard(async () => { await q(db.from('fotos_est').upsert({ estudiante_id: r.id, foto: fo }, { onConflict: 'estudiante_id' })); fotoEst[r.id] = fo; return true; }); }
  S.acud = await all(() => db.from('acudientes').select('*').eq('colegio_id', ctx.colegio_id).order('orden'));
  closeModal(); render();
  if (conSub) { const n = await guard(() => q(db.rpc('subsidio_aplicar', { p_est: r.id, p_valores: subV }))); if (n) toast(`Subsidio asignado a ${nom(r)}`); }
  if (!id || ant) setTimeout(() => ofrecerContrato(r.id), 300);
  // v0.34: si un acudiente de la ficha ya tiene cuenta de familia en el colegio (otro hijo), se ofrece darle acceso a este estudiante también
  if (!id) {
    const mails = [...new Set(acs.map(a => a.email).filter(Boolean))];
    const ya = mails.length ? (await q(db.from('miembros').select('id,nombre,email,user_id,estudiante_id').eq('colegio_id', ctx.colegio_id).eq('rol', 'acudiente').in('email', mails)).catch(() => [])).find(m => m.user_id) : null;
    if (ya && await confirmar(`${ya.nombre} (${ya.email}) ya tiene cuenta de acudiente en el colegio. ¿Darle acceso también a ${nom(r)}? Quedará ligado a su misma cuenta, sin código.`, 'Sí, dar acceso')) {
      const m = await guard(() => q(db.from('miembros').insert({ colegio_id: ctx.colegio_id, rol: 'acudiente', nombre: ya.nombre, email: ya.email, estudiante_id: r.id }).select().single()), 'Acceso creado: lo verá en «Cambiar de perfil»');
      if (m && S.miembros && !S.miembros.some(x => x.id === m.id)) S.miembros.push(m);
      render();
    }
  }
}
// v0.39: matrícula de un estudiante NUEVO para el año siguiente (queda «Admitida» y entra a su curso al cerrar el año)
async function guardarNuevoSig() {
  const { d, acs } = leerFicha(), anS = S.k.anio + 1;
  const faltan = validarMatricula(d, acs);
  if (faltan.length) return avisoFaltan(faltan);
  d.doc = d.doc.replace(/[\s.]/g, '');
  acs.forEach(a => { a.doc = a.doc.replace(/[\s.]/g, ''); a.email = a.email.toLowerCase(); });
  const otro = S.ests.find(x => x.doc === d.doc);
  if (otro) return toast(`${nom(otro)} ya está en la lista de estudiantes (${otro.estado.toLowerCase()}). Si es antiguo, renuévelo en Matrículas › Matricular antiguos`);
  const grado = +d.grupo_id; delete d.grupo_id; delete d.fecha_matricula;
  const usados = acs.filter(a => a.nombres).map(({ id, orden, ...a }) => a);
  const r = await guard(() => q(db.rpc('admision_oficina', { p_colegio: ctx.colegio_id, p_grado: grado, p_datos: d, p_acudientes: usados })), `Matrícula ${anS} registrada`);
  if (!r) return;
  closeModal(); await prepMatriculas(); if (view === 'matriculas') render();
  openModal('Matrícula registrada', `<p><strong>${esc(d.nombres.toUpperCase())} ${esc(d.apellidos.toUpperCase())}</strong> quedó matriculado(a) para ${anS} en ${esc(gradoTxt(grado))}.</p>
    <p class="muted">Cuando haga el Cierre de año ${S.k.anio}, en Matrículas › Pasar los nuevos a su curso elige el curso; ahí se suben la foto y se imprimen el contrato, la carta de instrucciones y el pagaré.</p>
    <div class="modal-foot"><button class="btn ghost" type="button" onclick="closeModal();matNuevo()">Matricular otro</button><button class="btn" type="button" onclick="closeModal()">Listo</button></div>`);
}

/* ---------- v0.39: Matrículas (un solo lugar para antiguos, nuevos, costos, contratos y cierre) ---------- */
async function cargarSubCfg() { S.subCfg = await all(() => db.from('conceptos').select('nombre,tipo,valor,valores_grado,valor_subsidio').eq('colegio_id', ctx.colegio_id).eq('anio', S.k.anio).eq('activo', true).in('tipo', ['matricula', 'pension'])).catch(() => []); }
// v0.41: subsidio al matricular, con los valores de Parametrización ya escritos y la opción de poner otros
function subsidioHTML() {
  const c = t => (S.subCfg || []).find(x => x.tipo === t);
  const m = c('matricula'), p = c('pension'); if (!m && !p) return '';
  const fi = (id, l, x) => x ? `<label class="field"><span>${l} (normal: ${Object.keys(x.valores_grado || {}).length ? 'según el grado' : cop(x.valor)})</span><input ${DIN} id="${id}" value="${x.valor_subsidio ?? ''}" placeholder="Valor con subsidio"></label>` : '';
  return `<div style="margin-top:12px;padding:12px;border:2px solid var(--pencil,#1866B0);border-radius:10px">
    <label class="chk"><input id="fSub" type="checkbox" onchange="document.getElementById('fSubV').hidden=!this.checked"> <strong>Aplica subsidio del colegio</strong></label>
    <div id="fSubV" hidden><p class="muted" style="margin:6px 0">Valores con subsidio de Parametrización › Costos. Puede escribir otros para este estudiante. Quedan en el contrato y en la cartera.</p>
    <div class="formgrid">${fi('fSubM', 'Matrícula con subsidio', m)}${fi('fSubP', 'Pensión mensual con subsidio', p)}</div></div></div>`;
}
async function prepMatriculas() { await cargarSubCfg();
  const t = sel.amt; sel.amt = 'ml'; await prepAdmisiones(); sel.amt = t || 'sol';
  const an = anMat();
  const cs = await all(() => db.from('conceptos').select('valor,valores_grado,activo').eq('colegio_id', ctx.colegio_id).eq('anio', an)).catch(() => []);
  S.costSig = cs.filter(c => c.activo !== false).some(c => +c.valor > 0 || Object.values(c.valores_grado || {}).some(v => +v > 0));
}
// año que se está matriculando: de octubre a diciembre, antes del cierre, es el año siguiente
const anMat = () => (+hoy().slice(0, 4) === S.k.anio && +hoy().slice(5, 7) >= 10) ? S.k.anio + 1 : S.k.anio;
function vMatriculas() {
  const k = S.k, an = anMat(), pre = an > k.anio, abierta = (k.matricula_anio || 0) === an;
  const act = S.ests.filter(e => e.estado === 'Activo' && !e.control && !(pre && abierta && esGraduando(e)));
  const pend = S.ests.filter(e => e.estado === 'Pendiente').sort((a, b) => (grupo(a.grupo_id)?.grado ?? 0) - (grupo(b.grupo_id)?.grado ?? 0) || nom(a).localeCompare(nom(b), 'es'));
  const m = Object.fromEntries((ADM.ml || []).map(x => [x.estudiante_id, x]));
  const conf = pre && abierta ? act.filter(e => mlEstado(m[e.id]) === 'Confirmada').length : 0;
  const nuevos = pre ? ADM.l.filter(a => a.anio === an && !['No admitida', 'Retirada'].includes(a.estado)) : [];
  const porCurso = ADM.l.filter(a => a.estado === 'Admitida' && a.anio <= k.anio).length;
  const recib = ADM.l.filter(a => a.estado === 'Recibida').length;
  const tile = (ico, t, sub, fn, extra = '') => `<button class="mat-tile ${extra}" type="button" onclick="${fn}"><span class="mat-ico" aria-hidden="true">${ico}</span><span><strong>${t}</strong><small>${sub}</small></span></button>`;
  const pasos = pre ? [[S.costSig, `Ponga los costos de ${an} (matrícula y pensión).`], [conf, 'Renueve a los antiguos: búsquelo, oprima <strong>Confirmar</strong> e imprima el contrato y el pagaré.'],
      [nuevos.length, 'Matricule a los nuevos con su ficha.'], [0, `Al terminar el año, haga el Cierre de año ${k.anio}: los antiguos quedan por matricular y los nuevos entran a su curso.`]]
    : [[S.costSig, `Revise los costos de ${an} (matrícula y pensión).`], [!pend.length, `Antiguos: a cada uno, <strong>Matricular</strong> (abre su ficha, guarda e imprime contrato y pagaré) o <strong>Retirar</strong>.`],
      [0, 'Nuevos: <strong>Matricular nuevos</strong> abre la ficha en blanco; al guardar salen el contrato y el pagaré.']];
  return head(`Matrículas ${an}`, `Todo lo de la matrícula en un solo lugar. El año en curso es ${k.anio}.`) +
    `<div class="panel"><h2>Paso a paso</h2><ol class="mat-pasos">${pasos.map(([h, t]) => `<li class="${h ? 'hecho' : ''}">${t}</li>`).join('')}</ol></div>
    <div class="mat-grid">
      ${!pre ? tile('✅', `Estudiantes matriculados ${k.anio}`, `${pl(act.length, 'estudiante matriculado', 'estudiantes matriculados')} · ver la lista, ficha y contrato`, "sel.fe='Activo';sel.fg='';sel.q='';go('estudiantes')", 'principal') : ''}
      ${tile('🔁', 'Matricular antiguos', pre ? (abierta ? `${conf} de ${act.length} renovados para ${an}` : `Renovar a los ${act.length} estudiantes de ${k.anio}`) : `${pend.length} por matricular · ${act.length} ya matriculados`, 'matAntiguos()', 'principal')}
      ${tile('➕', 'Matricular nuevos', pre ? `${pl(nuevos.length, 'estudiante nuevo registrado', 'estudiantes nuevos registrados')} para ${an}` : 'Ficha nueva; salen de una vez el contrato y el pagaré', 'matNuevo()', 'principal')}
      ${tile('💲', `Costos ${an}`, S.costSig ? 'Valores puestos ✓ (revíselos)' : 'Faltan los valores: póngalos antes de imprimir contratos', `sel.canio=${an};irPtab('costos')`, S.costSig ? '' : 'alerta')}
      ${tile('📄', 'Contratos y pagarés', 'Salen al matricular. Para reimprimir: Estudiantes › Acciones', "go('estudiantes')")}
      ${tile('🗂️', 'Retirados y egresados', 'Siguen en la base: estado de cuenta, deudas y documentos', "sel.fe='Retirado';go('estudiantes')")}
      ${tile('🌐', 'Solicitudes por internet', recib ? `${pl(recib, 'solicitud nueva', 'solicitudes nuevas')} de familias` : 'Enlace para que las familias pidan cupo', "sel.amt='sol';go('admisiones')")}
      ${pre ? tile('📱', 'Matrícula en línea', k.matricula_linea && abierta ? 'Abierta: las familias renuevan desde el celular' : 'Cerrada (opcional: que las familias renueven desde el celular)', "sel.amt='ml';go('admisiones')") : ''}
      ${porCurso ? tile('🏫', 'Pasar los nuevos a su curso', `${pl(porCurso, 'estudiante nuevo espera', 'estudiantes nuevos esperan')} su curso`, "sel.amt='sol';sel.amf='Admitida';go('admisiones')", 'alerta') : ''}
      ${pre ? tile('🎓', `Cierre de año ${k.anio}`, 'Promueve a los antiguos y abre el año nuevo', "irPtab('cierre')") : ''}
    </div>
    ${pend.length ? `<div class="panel" id="matAnt" style="margin-top:16px"><h2>Antiguos por matricular <span class="badge">${pend.length}</span></h2>
      <p class="muted">Pasaron de ${k.anio - 1} y aún no se han matriculado en ${k.anio}: no salen en las listas de clase ni generan cobros de ${k.anio}. Su estado de cuenta, deudas y documentos siguen disponibles.</p>
      <input type="search" placeholder="Buscar por nombre o documento" oninput="filtrarFilas(this.value)" style="width:100%;margin-bottom:8px">
      <div class="tbl fija-der"><table><thead><tr><th>Estudiante</th><th>Curso ${k.anio}</th><th>Situación</th><th></th></tr></thead><tbody>
      ${pend.map(e => `<tr class="fila-busca" data-n="${esc(sinTilde(nom(e) + ' ' + (e.doc || '')).toLowerCase())}"><td><strong>${esc(nom(e))}</strong><br><span class="muted">${esc(e.tipo_doc)} ${esc(e.doc)}</span></td>
        <td>${esc(grupo(e.grupo_id)?.nombre || '')}</td><td>${esc(e.situacion || '')}</td>
        <td style="white-space:nowrap"><button class="btn sm" type="button" onclick="matricularAnt('${e.id}')">Matricular</button> <button class="btn ghost sm" type="button" onclick="formRetiro('${e.id}')">Retirar</button></td></tr>`).join('')}
      </tbody></table></div></div>` : ''}
    ${pre ? `<p class="muted" style="margin-top:14px">¿Un estudiante que entra ya, en ${k.anio}? <button class="linkbtn" type="button" onclick="formEst('')">Matricular en el año en curso (${k.anio})</button></p>` : ''}`;
}
async function matAntiguos() {
  if (anMat() === S.k.anio) {
    const el = $('#matAnt'); if (el) return el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    return toast(`No hay antiguos por matricular. Los matriculados están en Estudiantes y matrícula`);
  }
  const an = S.k.anio + 1;
  if ((S.k.matricula_anio || 0) !== an) {
    if (!esRector()) return toast(`Pida al rector o a la rectora que entre a Matrículas › Matricular antiguos para empezar la renovación ${an}`);
    const r = await guardarColegio({ matricula_anio: an }, `Renovación ${an} lista`);
    if (!r) return;
  }
  sel.amt = 'ml'; sel.mlf = 'todos'; await go('admisiones');
}
function matricularAnt(id) { if (!est(id)) return; S.matAnt = id; formEst(id); }
function matNuevo() {
  if (!S.grupos.length) return toast('Primero cree los cursos en Parametrización › Cursos');
  if (anMat() > S.k.anio) S.matSig = true;
  formEst('');
}
// v0.42: «Ver como estudiante» — docentes y administrativos entran sin contraseña como el estudiante de prueba de un curso
async function verComoEst() {
  let ctl = S.ests.filter(e => e.control && e.estado === 'Activo');
  if (ctl.length < S.grupos.length && (isDir() || puede('matricula'))) {
    const n = await guard(() => q(db.rpc('crear_estudiantes_control', { p_colegio: ctx.colegio_id })));
    if (n) { S.ests = await all(() => db.from('estudiantes').select('*').eq('colegio_id', ctx.colegio_id).order('apellidos').order('nombres').order('id')); ctl = S.ests.filter(e => e.control && e.estado === 'Activo'); }
  }
  const gs = (isDoc() ? S.grupos.filter(g => S.misGrupos.includes(g.id)) : S.grupos).map(g => ({ g, e: ctl.find(e => e.grupo_id === g.id) })).filter(x => x.e);
  if (!gs.length) return toast(isDoc() ? 'Aún no hay estudiante de prueba en sus cursos. Pida a la rectoría que entre una vez a «Ver como estudiante»' : 'No hay cursos creados');
  openModal('Ver como estudiante', `<p>Elija el curso. Entrará como el <strong>estudiante de prueba</strong> de ese curso y verá la app tal como la ve un estudiante: su inicio, horario, boletines, campus virtual y gemas.</p>
    <div class="mat-grid">${gs.map(({ g, e }) => `<button class="mat-tile" type="button" onclick="entrarVista('${e.id}')"><span class="mat-ico" aria-hidden="true">🎒</span><span><strong>${esc(g.nombre)}</strong><small>${esc(gradoTxt(g.grado))}</small></span></button>`).join('')}</div>
    <div class="modal-foot"><button class="btn ghost" type="button" onclick="closeModal()">Cerrar</button></div>`);
}
function entrarVista(eid) {
  const e = est(eid); if (!e) return;
  S.ctxReal = ctx; ctx = { ...ctx, rol: 'estudiante', estudiante_id: eid, estudiantes: { nombres: e.nombres }, _prev: true };
  closeModal(); go('inicio');
}
function salirVista() { if (!S.ctxReal) return; ctx = S.ctxReal; S.ctxReal = null; go('inicio'); }
function formRetiro(id) {
  const e = est(id);
  openModal(`Retiro de ${nom(e)}`, `<p>Desde el mes siguiente a la fecha de retiro el sistema deja de generarle cobros. Su historial y sus pagos se conservan.</p>
    <div class="formgrid">${fIn('rFec', 'Fecha de retiro', hoy(), 'type="date"')}
    <label class="field"><span>Motivo</span><select id="rMot">${['Traslado a otra institución', 'Cambio de ciudad', 'Motivos económicos', 'Motivos de salud', 'Deserción', 'Decisión de la familia', 'Otro'].map(x => opt(x, x)).join('')}</select></label>
    ${fTa('rObs', 'Observaciones', '')}</div>
    <div class="modal-foot"><button class="btn ghost" type="button" onclick="closeModal()">Cancelar</button><button class="btn warn" type="button" onclick="retiroConfirmar('${id}')">Registrar retiro</button></div>`);
}
async function retiroConfirmar(id) {
  let deuda = 0;
  if (vePagos()) {
    const [f, prev] = await Promise.all([q(db.rpc('estado_cuenta', { p_estudiante: id, p_anio: S.k.anio })).catch(() => []), deudasAnteriores(id).catch(() => [])]);
    deuda = f.filter(x => esVenc(x, S.k.anio)).reduce((a, x) => a + +x.saldo, 0) + prev.reduce((a, x) => a + +x.saldo, 0);
  }
  const av = deuda ? `\n\nAtención: este estudiante tiene ${cop(deuda)} vencidos. El retiro no borra esa deuda; queda en la cartera.` : '';
  if (await confirmar('¿Registrar el retiro de este estudiante? Dejará de generar cobros desde el mes siguiente a la fecha de retiro.' + av, 'Sí, registrar retiro')) await guardarRetiro(id);
}
window.retiroConfirmar = retiroConfirmar;
async function guardarRetiro(id) {
  const obs = vv('rObs');
  const d = { estado: 'Retirado', fecha_retiro: vv('rFec') || hoy(), motivo_retiro: vv('rMot') + (obs ? `. ${obs}` : '') };
  const r = await guard(() => uno(db.from('estudiantes').update(d).eq('id', id).select().single()), 'Retiro registrado');
  if (r) { Object.assign(est(id), r); closeModal(); if (view === 'estudiantes') drawEst(); else render(); }
}
async function reactivar(id) {
  if (!await confirmar('¿Reactivar la matrícula de este estudiante? Se volverán a generar sus cobros.')) return;
  const r = await guard(() => uno(db.from('estudiantes').update({ estado: 'Activo', fecha_retiro: null, motivo_retiro: null }).eq('id', id).select().single()), 'Estudiante reactivado');
  if (r) { Object.assign(est(id), r); drawEst(); }
}
async function toggleRetiro(id) { const e = est(id); return e.estado === 'Activo' ? formRetiro(id) : reactivar(id); }

function formFamilia(eid) {
  const e = est(eid), fam = familiaDe(eid);
  // v0.22: se propone el acudiente de la ficha que aún no tiene acceso (primero el responsable de pagos), con su correo ya escrito
  const yaInv = new Set(fam.map(m => (m.email || '').toLowerCase()));
  const sug = acudDe(eid).filter(a => a.email && !yaInv.has(a.email.toLowerCase())).sort((x, y) => (y.responsable_pago ? 1 : 0) - (x.responsable_pago ? 1 : 0))[0];
  openModal(`Accesos de ${nom(e)}`, `
    ${fam.length ? `<ul class="list">${fam.map(m => filaAcceso(m)).join('')}</ul>` : '<p class="muted">Aún no hay accesos para este estudiante.</p>'}
    <h3 style="margin-top:16px">Invitar</h3>
    <div class="formgrid">
      <label class="field"><span>Perfil</span><select id="iRol" onchange="if(this.value==='estudiante'){$('#iNom').value=${esc(JSON.stringify(nom(e)))};$('#iEmail').value=${esc(JSON.stringify(e.email || ''))};}">${opt('acudiente', 'Acudiente')}${opt('estudiante', 'Estudiante')}</select></label>
      <label class="field"><span>Nombre</span><input id="iNom" value="${esc(sug ? sug.nombres : fam.length ? '' : (e.acudiente_nombre || ''))}"></label>
      <label class="field"><span>Correo electrónico</span><input id="iEmail" type="email" value="${esc(sug?.email || '')}"></label>
    </div>
    <div class="modal-foot"><button class="btn ghost" type="button" onclick="closeModal()">Cerrar</button><button class="btn" type="button" onclick="invitar('${eid}')">Crear invitación</button></div>`);
}
// v0.34: doble clic en «Crear invitación» no muestra «Ya existe un registro» (la segunda pulsación se ignora)
let invitando = false;
async function invitar(eid) { if (invitando) return; invitando = true; try { await invitar0(eid); } finally { invitando = false; } }
async function invitar0(eid) {
  const d = { colegio_id: ctx.colegio_id, rol: eid ? $('#iRol').value : $('#uRol').value, nombre: (eid ? $('#iNom') : $('#uNom')).value.trim(), email: (eid ? $('#iEmail') : $('#uEmail')).value.trim(), estudiante_id: eid || null };
  if (!d.nombre || !correoOk(d.email)) return toast('Escriba el nombre y un correo válido (por ejemplo nombre@correo.com)');
  const ya = S.miembros.find(x => (x.email || '').toLowerCase() === d.email.toLowerCase() && x.rol === d.rol && (x.estudiante_id || null) === d.estudiante_id);
  if (ya) return toast(`${ya.nombre} ya tiene ${ya.user_id ? 'acceso' : 'una invitación pendiente'} como ${(ROL_TXT[ya.rol] || ya.rol).toLowerCase()} con ese correo: aparece en la lista${ya.user_id ? '' : ' (use «Mensaje» para volver a enviarla)'}`);
  // v0.34: avisos de correo repetido en otro cargo y de un segundo acceso de estudiante
  const otroCargo = S.miembros.find(x => (x.email || '').toLowerCase() === d.email.toLowerCase() && x.rol !== d.rol && !['acudiente', 'estudiante'].includes(x.rol) && !['acudiente', 'estudiante'].includes(d.rol));
  if (otroCargo && !(await confirmar(`El correo ${d.email} ya está registrado como ${(ROL_TXT[otroCargo.rol] || otroCargo.rol).toLowerCase()} (${otroCargo.nombre}). Una persona puede tener dos cargos, pero revise que no sea un error. ¿Crear también el acceso como ${(ROL_TXT[d.rol] || d.rol).toLowerCase()}?`, 'Sí, crear'))) return;
  if (d.rol === 'estudiante' && eid) {
    const ya2 = S.miembros.find(x => x.rol === 'estudiante' && x.estudiante_id === eid && x.activo !== false);
    if (ya2 && !(await confirmar(`${nom(est(eid))} ya tiene un acceso de estudiante con el correo ${ya2.email}. ¿Crear otro con ${d.email}?`, 'Sí, crear otro'))) return;
    if (acudDe(eid).some(a => (a.email || '').toLowerCase() === d.email.toLowerCase()) && !(await confirmar(`${d.email} es el correo de un acudiente. El acceso de estudiante es para el propio estudiante (ve el campus, no los pagos). ¿Usar ese correo de todas formas?`, 'Sí, usar ese correo'))) return;
  }
  if (!eid && $('#uFnac')?.value) { d.fnac = $('#uFnac').value; if (d.fnac < '1920-01-01' || d.fnac > '2015-12-31') return toast('Revise la fecha de nacimiento'); }
  const m = await guard(() => q(db.from('miembros').insert(d).select().single()), 'Invitación creada');
  if (!m) return;
  if (!S.miembros.some(x => x.id === m.id)) S.miembros.push(m);
  try { render(); } catch {}   // la lista de usuarios o de accesos queda al día aunque la ventana se cierre con la X
  // v0.33: si la persona ya tenía cuenta (p. ej. el acudiente de otro hijo), la nueva membresía queda ligada sola
  if (m.user_id) return openModal('Acceso listo', `<p><strong>${esc(m.nombre)}</strong> ya tiene cuenta en Colegio-IA con ${esc(m.email)}. El nuevo acceso quedó ligado a esa misma cuenta: no necesita código. La próxima vez que entre, lo verá en «Cambiar de perfil».</p><div class="modal-foot"><button class="btn" type="button" onclick="closeModal()">Entendido</button></div>`);
  openModal('Invitación lista', `<p>Entregue este mensaje a <strong>${esc(m.nombre)}</strong> por WhatsApp o correo:</p>
    <textarea id="invTxt" readonly style="min-height:150px">${esc(textoInvitacion(m))}</textarea>
    <div class="modal-foot"><button class="btn ghost" type="button" onclick="closeModal();render()">Cerrar</button><button class="btn ghost" type="button" onclick="copiar('#invTxt')">Copiar mensaje</button>${waBtn(telDe(m), textoInvitacion(m))}</div>`);
}
// Teléfono para WhatsApp: el del acudiente con el mismo nombre, o el primero del estudiante
function telDe(m) {
  if (!m.estudiante_id) return '';
  const l = (S.acud || []).filter(a => a.estudiante_id === m.estudiante_id);
  const a = l.find(x => (x.nombres || '').toLowerCase() === (m.nombre || '').toLowerCase()) || l[0];
  return a?.telefono || est(m.estudiante_id)?.acudiente_tel || '';
}
function textoInvitacion(m) {
  const url = location.origin + location.pathname;
  if (m.user_id && m.rol === 'acudiente') return `Hola, ${m.nombre}. ${S.k.nombre} agregó a ${est(m.estudiante_id) ? nom(est(m.estudiante_id)) : 'otro estudiante'} a su cuenta de Colegio-IA.\n\nEntre a ${url} con su correo de siempre (${m.email}) y elíjalo arriba, en "Sus hijos". No necesita código nuevo.`;
  return `Hola, ${m.nombre}. ${S.k.nombre} le da acceso a Colegio-IA como ${ROL_TXT[m.rol].toLowerCase()}.\n\n1. Entre a ${url}\n2. Elija "Cree su cuenta" y regístrese con este correo: ${m.email}\n3. Escriba el código de activación: ${m.codigo}\n\nEl código es personal; no lo comparta.`;
}
async function copiar(s) { const t = $(s); try { await navigator.clipboard.writeText(t.value); toast('Mensaje copiado'); } catch { t.select(); document.execCommand('copy'); toast('Mensaje copiado'); } }
const ROLES_DIRECTIVOS = ['rector', 'coordinador', 'secretaria', 'tesoreria'];
// Solo el rector(a) maneja usuarios directivos; coordinación y secretaría manejan docentes y familias
const puedeManejar = m => esRector() || !ROLES_DIRECTIVOS.includes(m.rol);
// Revisión 20 oct (como la lista de usuarios de Moodle): estado claro y último acceso de cada usuario
const estadoAcceso = m => !m.activo ? '<span class="tag t3">Bloqueado</span>' : m.user_id ? '<span class="tag ok-tag">Activo</span>' : '<span class="tag t2">Invitación pendiente</span>';
// v0.30: la misma persona con varias membresías (acudiente de dos hijos): su último acceso es el más reciente de todas
const ultAcc = m => !m.user_id ? m.ultimo_acceso : (S.miembros || []).filter(x => x.user_id === m.user_id).map(x => x.ultimo_acceso || '').reduce((a, b) => b > a ? b : a, m.ultimo_acceso || '') || null;
function haceCuanto(t) {
  if (!t) return 'todavía no ha entrado';
  const min = Math.round((Date.now() - new Date(t)) / 6e4);
  if (min < 2) return 'hace un momento'; if (min < 60) return `hace ${min} minutos`;
  const h = Math.round(min / 60); if (h < 24) return `hace ${h} ${h === 1 ? 'hora' : 'horas'}`;
  const d = Math.round(h / 24); return d === 1 ? 'ayer' : d < 60 ? `hace ${d} días` : fechaLarga(String(t).slice(0, 10));
}
function filaAcceso(m, extra) {
  return `<li style="display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap;align-items:center">
    <span><strong>${esc(m.nombre)}</strong> <span class="tag">${esc(rolLbl(m))}</span> ${estadoAcceso(m)}<br>
    <span class="muted">${esc(m.email)} · ${m.user_id ? `Último acceso: ${haceCuanto(ultAcc(m))}` : (m.codigo ? `Invitación pendiente, código <span class="code">${esc(m.codigo)}</span>` : 'Invitación pendiente (el código lo tiene la rectoría)')}</span>${m.estudiante_id ? '' : `<br><span class="muted">🎂 ${m.fnac ? `Cumpleaños: ${diaMes(m.fnac)}` : 'Sin fecha de nacimiento'}</span>${puedeManejar(m) ? ` <button class="linkbtn" type="button" onclick="formFnacMiembro('${m.id}')">${m.fnac ? 'Cambiar' : 'Agregar'}</button>` : ''}`}${extra || ''}</span>
    <span class="acc-btns">${!puedeManejar(m) ? '<span class="muted">Solo el rector(a) lo modifica</span>' : `${m.user_id ? '' : `<button class="btn ghost sm" type="button" onclick="verInvitacion('${m.id}')">Mensaje</button> `}<button class="btn ghost sm" type="button" onclick="nuevoCodigo('${m.id}')">Nuevo código</button> ${m.user_id === me?.id ? '' : `<button class="btn ghost sm" type="button" onclick="toggleMiembro('${m.id}')">${m.activo ? 'Bloquear' : 'Activar'}</button>`}${esRector() && !m.estudiante_id && m.user_id !== me?.id ? ` <button class="btn ghost sm" type="button" onclick="formCargo('${m.id}')">Cambiar cargo</button>` : ''}`}</span></li>`;
}
function verInvitacion(id) {
  const m = S.miembros.find(x => x.id === id);
  openModal('Invitación', `<textarea id="invTxt" readonly style="min-height:150px">${esc(textoInvitacion(m))}</textarea>
    <div class="modal-foot"><button class="btn ghost" type="button" onclick="closeModal()">Cerrar</button><button class="btn ghost" type="button" onclick="copiar('#invTxt')">Copiar mensaje</button>${waBtn(telDe(m), textoInvitacion(m))}</div>`);
}
async function nuevoCodigo(id) {
  const m = S.miembros.find(x => x.id === id);
  if (m.user_id === me.id) return toast('No puede cambiar su propio código: perdería su acceso. Si lo necesita, pídaselo a otro rector(a) o a soporte de SkyNet Genesis');   // v0.32
  if (m.user_id && !await confirmar(`${m.nombre} ya activó su cuenta. Un código nuevo desvincula su acceso actual hasta que lo vuelva a activar. ¿Continuar?`)) return;
  const c = await guard(() => q(db.rpc('regenerar_codigo', { p_miembro: id })), 'Código nuevo generado');
  if (c) { m.codigo = c; m.user_id = null; verInvitacion(id); }
}
// v0.29: la rectoría cambia el cargo de una persona del equipo (antes había que invitarla de nuevo)
function formCargo(id) {
  const m = S.miembros.find(x => x.id === id); if (!m) return;
  openModal(`Cambiar el cargo de ${m.nombre}`, `<p class="muted">Cargo actual: <strong>${esc(ROL_TXT[m.rol] || m.rol)}</strong>. Con el cargo cambian el menú y los permisos. Si la persona tendrá los dos cargos (por ejemplo, docente y coordinación), mejor invítela con el segundo cargo: tendrá los dos perfiles.</p>
    <label class="field"><span>Nuevo cargo</span><select id="cgRol">${['rector', 'coordinador', 'secretaria', 'tesoreria', 'docente'].filter(r => r !== m.rol).map(r => opt(r, ROL_TXT[r])).join('')}</select></label>
    <div class="modal-foot"><button class="btn ghost" type="button" onclick="closeModal()">Cancelar</button><button class="btn" type="button" onclick="cambiarCargo('${id}')">Cambiar cargo</button></div>`);
}
async function cambiarCargo(id) {
  const m = S.miembros.find(x => x.id === id), rol = $('#cgRol').value;
  if (!(await confirmar(`¿Pasar a ${m.nombre} de ${ROL_TXT[m.rol]} a ${ROL_TXT[rol]}?`, 'Sí, cambiar'))) return;
  const r = await guard(() => uno(db.from('miembros').update({ rol }).eq('id', id).select().single()), `Cargo cambiado: ${ROL_TXT[rol]}`);
  if (r) { Object.assign(m, r); closeModal(); render(); }
}
Object.assign(window, { formCargo, cambiarCargo });
async function toggleMiembro(id) {
  const m = S.miembros.find(x => x.id === id);
  if (m.user_id === me.id && m.activo) return toast('No puede desactivar su propio acceso');
  if (m.activo && !(await confirmar(`¿Bloquear el acceso de ${m.nombre} (${ROL_TXT[m.rol] || m.rol})? No podrá entrar a Colegio-IA hasta que lo active de nuevo. Al entrar verá que su acceso fue suspendido por el colegio.`, 'Sí, bloquear'))) return;
  const r = await guard(() => uno(db.from('miembros').update({ activo: !m.activo }).eq('id', id).select().single()), m.activo ? 'Acceso bloqueado' : 'Acceso activado');
  if (r) { Object.assign(m, r); closeModal(); render(); }
}

/* =====================================================================
   Usuarios y accesos (directivos)
   ===================================================================== */
function famOrden(l) {
  const o = sel.uord || 'ape', e = m => est(m.estudiante_id);
  return [...l].sort((a, b) => o === 'nom' ? a.nombre.localeCompare(b.nombre, 'es') : o === 'acc' ? String(b.ultimo_acceso || '').localeCompare(String(a.ultimo_acceso || ''))
    : (e(a)?.apellidos || '').localeCompare(e(b)?.apellidos || '', 'es'));
}
function vUsuarios() {
  const staff = S.miembros.filter(m => !m.estudiante_id);
  const fam = S.miembros.filter(m => m.estudiante_id);
  return head('Usuarios y accesos', 'Agregue directivos y docentes. Las familias se agregan desde Estudiantes y matrícula.', `<button class="btn" type="button" onclick="formUsuario()">Agregar usuario</button>`) +
    `<div class="panel"><h2>Directivos y docentes</h2>${staff.length ? `<ul class="list">${staff.map(m => filaAcceso(m, m.rol === 'docente' ? `<br><span class="muted">Grupos: ${[...new Set(S.dg.filter(d => d.miembro_id === m.id).map(d => d.grupo_id))].map(g => `${esc(grupo(g)?.nombre)} (${esc(asigsDocTxt(m.id, g))})`).join('; ') || 'ninguno'}</span> <button class="linkbtn" type="button" onclick="formGruposDoc('${m.id}')">Asignar grupos y asignaturas</button>` : '')).join('')}</ul>` : '<p class="muted">Sin usuarios.</p>'}</div>
    <div class="panel"><h2>Familias y estudiantes</h2><p>${fam.filter(m => m.user_id).length} cuentas activas y ${fam.filter(m => !m.user_id).length} invitaciones pendientes.</p>
      <div class="toolbar"><label class="field"><span>Buscar</span><input type="search" placeholder="Nombre o correo" value="${esc(sel.uq || '')}" oninput="sel.uq=this.value;filtrarFilas(this.value)"></label>
        <label class="field"><span>Ordenar por</span><select onchange="sel.uord=this.value;render()">${[['ape', 'Apellido del estudiante'], ['nom', 'Nombre del acudiente'], ['acc', 'Último acceso']].map(([v, l]) => opt(v, l, sel.uord || 'ape')).join('')}</select></label></div>
      <div class="tbl fija-der"><table><thead><tr><th>Estudiante</th><th>Usuario</th><th>Correo</th><th>Estado</th><th>Último acceso</th><th></th></tr></thead><tbody>
      ${famOrden(fam).map(m => { const e = est(m.estudiante_id); return `<tr class="fila-busca" data-n="${esc(`${e ? nom(e) : ''} ${m.nombre} ${m.email}`.toLowerCase())}"><td>${e ? `<strong>${esc(e.apellidos)}</strong> ${esc(e.nombres)}<br><span class="muted">${esc(grupo(e.grupo_id)?.nombre || '')}</span>` : '—'}</td>
        <td>${esc(m.nombre)}<br><span class="muted">${m.rol === 'estudiante' ? 'Estudiante' : 'Acudiente'}</span></td><td>${esc(m.email)}</td><td>${estadoAcceso(m)}${!m.user_id && m.codigo ? `<br><span class="muted">Código <span class="code">${esc(m.codigo)}</span></span>` : ''}</td><td>${m.user_id ? haceCuanto(ultAcc(m)) : '—'}</td>
        <td style="white-space:nowrap">${m.user_id ? '' : `<button class="btn ghost sm" type="button" onclick="verInvitacion('${m.id}')">Mensaje</button> `}<button class="btn ghost sm" type="button" onclick="toggleMiembro('${m.id}')">${m.activo ? 'Bloquear' : 'Activar'}</button></td></tr>`; }).join('')}
      </tbody></table></div>
      <p class="muted">"Nuevo código" sirve cuando alguien perdió su código o cambió de correo: el código anterior deja de funcionar y la persona vuelve a activar su cuenta con el nuevo. Un acudiente con varios hijos usa una sola cuenta: si ya la activó, los hijos que se le agreguen después aparecen solos en su cuenta, sin código nuevo.</p></div>`;
}
function formUsuario() {
  openModal('Agregar usuario', `<div class="formgrid">
    <label class="field"><span>Perfil</span><select id="uRol">${(esRector() ? ['docente', 'coordinador', 'secretaria', 'tesoreria', 'rector'] : ['docente']).map(r => opt(r, ROL_TXT[r])).join('')}</select></label>
    <label class="field"><span>Nombre completo</span><input id="uNom"></label>
    <label class="field"><span>Correo electrónico</span><input id="uEmail" type="email"></label>
    <label class="field"><span>Fecha de nacimiento (opcional, para el recordatorio de cumpleaños)</span><input id="uFnac" type="date" min="1920-01-01" max="2015-12-31"></label></div>
    <div class="modal-foot"><button class="btn ghost" type="button" onclick="closeModal()">Cancelar</button><button class="btn" type="button" id="invBtn" onclick="busy('#invBtn', () => invitar(null))">Agregar usuario</button></div>`);
}
function asigsDocTxt(mid, gid) {
  const l = S.dg.filter(d => d.miembro_id === mid && d.grupo_id === gid);
  if (l.some(d => !d.asignatura_id)) return 'todas';
  return l.map(d => S.asigs.find(a => a.id === d.asignatura_id)?.nombre).filter(Boolean).join(', ');
}
function formGruposDoc(mid) {
  const m = S.miembros.find(x => x.id === mid), mios = S.dg.filter(d => d.miembro_id === mid);
  const tiene = (g, a) => mios.some(d => d.grupo_id === g && (a ? d.asignatura_id === a : !d.asignatura_id));
  openModal(`Grupos y asignaturas de ${m.nombre}`, S.grupos.length ? `<p class="muted">Marque "Todas" si el docente dicta todas las asignaturas del grupo, o elija solo las que dicta.</p>
    ${S.grupos.map(g => `<fieldset style="border:1px solid var(--line);border-radius:8px;padding:8px 12px;margin:0 0 10px"><legend style="padding:0 6px;font-weight:700">${esc(g.nombre)}</legend>
      <div class="toolbar" style="gap:6px 14px"><label class="chk"><input type="checkbox" class="gAll" data-g="${g.id}" ${tiene(g.id) ? 'checked' : ''}> Todas</label>
      ${asigsDe(g).map(a => `<label class="chk"><input type="checkbox" class="gAsig" data-g="${g.id}" value="${a.id}" ${tiene(g.id, a.id) ? 'checked' : ''}> ${esc(a.nombre)}</label>`).join('')}</div></fieldset>`).join('')}
    <div class="modal-foot"><button class="btn ghost" type="button" onclick="closeModal()">Cancelar</button><button class="btn" type="button" onclick="guardarGruposDoc('${mid}')">Guardar</button></div>` : '<p class="muted">Primero cree los cursos en Parametrización.</p>');
}
async function guardarGruposDoc(mid) {
  const filas = [];
  S.grupos.forEach(g => {
    if (document.querySelector(`.gAll[data-g="${g.id}"]`)?.checked) filas.push({ miembro_id: mid, grupo_id: g.id, asignatura_id: null, colegio_id: ctx.colegio_id });
    else document.querySelectorAll(`.gAsig[data-g="${g.id}"]:checked`).forEach(c => filas.push({ miembro_id: mid, grupo_id: g.id, asignatura_id: c.value, colegio_id: ctx.colegio_id }));
  });
  const ok = await guard(async () => {
    await q(db.from('docente_grupos').delete().eq('miembro_id', mid));
    if (filas.length) await q(db.from('docente_grupos').insert(filas));
    return true;
  }, 'Asignación guardada');
  if (ok) { await cargarMiembros(); closeModal(); render(); }
}

/* =====================================================================
   Calificaciones
   ===================================================================== */
async function prepGrupoSel() {
  if (isFam()) { const e = est(propio()); if (e) await cargarGrupo(e.grupo_id); return; }
  const gs = gruposVis(); if (!gs.length) return;
  if (!sel.g || !gs.find(g => g.id === sel.g)) sel.g = primerConEst(gs).id;   // v0.34: abre el primer curso con estudiantes
  await cargarGrupo(sel.g);
}
async function cambiarGrupo(g) { sel.g = g; sel.a = ''; $('#view').innerHTML = '<div class="loading">Cargando…</div>'; await guard(() => cargarGrupo(g)); if (view === 'boletines') await cargarRet(); render(); }
// v0.34: los boletines retenidos por pagos pendientes se calculan para el grupo que se está viendo (antes solo para el que abría por defecto)
async function cargarRet() { S.ret = new Set(isDir() && sel.g ? (await q(db.rpc('retenidos_grupo', { p_grupo: sel.g })).catch(() => [])).map(x => x.retenidos_grupo || x) : []); S.retG = sel.g; }
const perOpts = (s, g) => perG(g !== undefined ? g : view === 'boletines' && propio() ? grupo(est(propio())?.grupo_id) : grupo(sel.g)).map(p => opt(p.n, 'Periodo ' + p.n, s)).join('');
function sinGrupos() { return `<div class="panel empty">${isDir() ? 'Aún no hay cursos. Créelos en Parametrización.' : 'No tiene grupos asignados.'}</div>`; }
const cierreDe = (p, g) => calG(g !== undefined ? g : grupo(sel.g)).find(x => x.n === +p)?.cierre || '';
const cerrado = (p, g) => !puede('calificar') && !!cierreDe(p, g) && hoy() > cierreDe(p, g);
// quien no es docente de la asignatura ni tiene el permiso «Corregir calificaciones» solo consulta (p. ej. secretaría)
const soloConsulta = () => !isDoc() && !puede('calificar');
const selGrupoHTML = gs => `<label class="field"><span>Grupo</span><select onchange="cambiarGrupo(this.value)">${gs.map(x => opt(x.id, x.nombre, sel.g)).join('')}</select></label>`;
const actsDe = (g, a, p) => S.acts.filter(x => x.grupo_id === g && x.asignatura_id === a && x.periodo === +p).sort((x, y) => x.orden - y.orden || String(x.creado_en).localeCompare(String(y.creado_en)));
function calcActs(eid, acts) {
  // Promedio simple de las actividades calificadas, sin porcentajes
  let n = 0, t = 0;
  acts.forEach(a => { const v = S.nact[`${a.id}|${eid}`]; if (v == null) return; t += +v; n++; });
  return n ? Math.round(t / n) : null;
}
// v0.23: si el curso es de ciclos semestral, el periodo elegido debe ser uno de los suyos
function ajustarPer(g, campo = 'p') { if (!g) return; const ps = perG(g).map(p => p.n), pa = paG(g); if (ps.length && !ps.includes(+sel[campo])) sel[campo] = ps.includes(pa) ? pa : (pa > Math.max(...ps) ? Math.max(...ps) : Math.min(...ps)); }
function vNotas() {
  ajustarPer(grupo(sel.g));
  const gs = gruposVis(); if (!gs.length) return head('Calificaciones') + sinGrupos();
  const g = grupo(sel.g); if (!sel.p) { sel.p = paG(g); ajustarPer(g); }
  if (isDoc() && !S.misGrupos.includes(g.id)) {
    return head('Calificaciones', 'Usted es director(a) de este grupo: puede consultar todas las calificaciones. Cada docente registra las de su asignatura.') +
      `<div class="panel"><div class="toolbar">${selGrupoHTML(gs)}<label class="field"><span>Periodo</span><select onchange="sel.p=+this.value;render()">${perOpts(sel.p)}</select></label></div>${planillaHTML(g, sel.p)}</div>`;
  }
  const as = asigsVis(g); if (!as.length) return head('Calificaciones') + `<div class="panel empty">${isDoc() ? 'No tiene asignaturas asignadas en este grupo.' : 'No hay asignaturas para este nivel. Agrégalas en Parametrización.'}</div>`;
  if (!as.find(a => a.id === sel.a)) sel.a = as[0].id;
  const pre = g.nivel === 'preescolar', es = estsDe(g.id); const reg = es.filter(e => notaRaw(e.id, sel.a, sel.p) != null).length;
  const cerr = cerrado(sel.p) || soloConsulta(), dis = cerr ? 'disabled' : '', ci = cierreDe(sel.p);
  const acts = pre ? [] : actsDe(g.id, sel.a, sel.p), conAct = !pre && (acts.length > 0 || sel.modoAct);
  const corrP = (S.correcciones || []).filter(c => c.estado === 'Pendiente');
  const aviso = (puede('calificar') && corrP.length ? `<div class="note"><strong>${corrP.length} ${corrP.length === 1 ? 'solicitud' : 'solicitudes'} de corrección de calificaciones:</strong><ul class="list">${corrP.map(c => `<li>${esc(c.creado_nombre || '')} · ${esc(grupo(c.grupo_id)?.nombre || '')} · ${esc(S.asigs?.find?.(a => a.id === c.asignatura_id)?.nombre || '')} · periodo ${c.periodo}: ${esc(c.motivo)} <button class="btn ghost sm" type="button" onclick="atenderCorreccion('${c.id}')">Ya la atendí</button></li>`).join('')}</ul></div>` : '') +
    (soloConsulta() ? `<div class="note">Usted puede consultar las calificaciones. Las registran los docentes y las corrige quien tenga el permiso «Corregir calificaciones» (Parametrización › Permisos).</div>`
    : cerr ? `<div class="note">El periodo ${sel.p} se cerró el ${fmtF(ci)}. Para corregir una calificación, pídalo a coordinación: <button class="btn sm" type="button" onclick="pedirCorreccion()">Solicitar corrección</button></div>`
    : ci ? `<p class="muted" style="margin:0 0 8px">Fecha límite para registrar calificaciones del periodo ${sel.p}: <strong>${fmtF(ci)}</strong>.</p>` : '');
  const modoBtns = pre ? '' : `<div class="seg" role="group" aria-label="Forma de calificar"><button type="button" aria-pressed="${!conAct}" onclick="sel.modoAct=false;render()" ${acts.length ? 'disabled title="Hay actividades creadas: la calificación del periodo se calcula con ellas"' : ''}>Calificación directa</button><button type="button" aria-pressed="${conAct}" onclick="sel.modoAct=true;render()">Por actividades</button></div>`;
  let tabla = '';
  if (!es.length) tabla = '<div class="empty">Este grupo no tiene estudiantes activos.</div>';
  else if (conAct) {
    tabla = `<div class="toolbar"><button class="btn sm" type="button" onclick="formActividad()" ${dis}>+ Agregar actividad</button>
      <span class="muted">Cree las actividades que quiera (talleres, tareas, evaluaciones). La calificación del periodo es el <strong>promedio</strong> de las actividades calificadas, sin porcentajes.</span></div>
    ${acts.length ? `<div class="tbl"><table class="planilla"><thead><tr><th>Estudiante</th>${acts.map(a => `<th><button class="linkbtn" type="button" onclick="formActividad('${a.id}')" title="${a.campus ? 'Viene del campus virtual' : 'Cambiar nombre o fecha'}">${a.campus ? '💻 ' : ''}${esc(a.nombre)}</button>${a.fecha ? `<br><span class="muted">${fmtF(a.fecha).slice(0, 5)}</span>` : ''}${a.campus ? '<br><span class="muted" style="font-size:.8rem">Del campus</span>' : dis ? '' : `<br><button class="linkbtn malo" type="button" onclick="borrarActividad('${a.id}')" title="Borrar esta actividad">Borrar</button>`}</th>`).join('')}<th>Periodo ${sel.p}</th><th>Acumulado</th><th>Estado</th><th></th></tr></thead><tbody>
    ${es.map(e => `<tr><td>${esc(e.apellidos)} ${esc(e.nombres)}</td>${acts.map(a => { const v = S.nact[`${a.id}|${e.id}`]; return `<td><input class="actnota" ${NOTA_ATTR} value="${N(v)}" aria-label="${esc(a.nombre)} de ${esc(nom(e))}" onchange="setNotaAct('${a.id}','${e.id}',this)" ${a.campus ? 'disabled title="Se califica en el campus virtual"' : dis}></td>`; }).join('')}
      <td id="pn-${e.id}">${chip(notaRaw(e.id, sel.a, sel.p))}</td><td id="ac-${e.id}">${chip(defin(e.id, sel.a))}</td><td id="st-${e.id}">${estadoCal(e.id)}</td><td>${recBtn(e.id)}</td></tr>`).join('')}</tbody></table></div>` : ''}`;
  } else {
    const ps = perG(grupo(sel.g)), txt = x => x == null ? '—' : pre ? desem(x) : N(x);
    tabla = `<div class="tbl"><table class="califs"><thead><tr><th>Estudiante</th>${ps.map(p => `<th class="num ${p.n === sel.p ? 'actual' : ''}">${p.n === sel.p ? `Periodo ${p.n}<br><small>calificando</small>` : `P${p.n}`}</th>`).join('')}<th class="num">${pre ? '' : 'Acumulado'}</th><th>Estado</th>${pre ? '' : '<th></th>'}</tr></thead><tbody>
    ${es.map(e => {
      const v = notaRaw(e.id, sel.a, sel.p);
      const cell = pre ? `<select aria-label="Desempeño de ${esc(nom(e))}" onchange="setNotaPre('${e.id}',this)" ${dis}><option value="">Sin valorar</option>${Object.keys(PRE_VAL).map(d => opt(d, d, v == null ? '' : desem(v))).join('')}</select>`
        : `<input ${NOTA_ATTR} value="${N(v)}" aria-label="Calificación de ${esc(nom(e))}" onchange="setNota('${e.id}',this)" ${dis}>`;
      return `<tr><td>${esc(e.apellidos)} ${esc(e.nombres)} ${e.piar ? '<span class="tag piar">PIAR</span>' : ''}</td>${ps.map(p => p.n === sel.p ? `<td class="num actual">${cell}</td>` : `<td class="num">${txt(nota(e.id, sel.a, p.n))}</td>`).join('')}<td class="num" id="ac-${e.id}">${pre ? '' : chip(defin(e.id, sel.a))}</td><td id="st-${e.id}">${estadoCal(e.id)}</td>${pre ? '' : `<td>${recBtn(e.id)}</td>`}</tr>`;
    }).join('')}</tbody></table></div>`;
  }
  return head('Calificaciones', pre ? 'En preescolar no hay números: en cada dimensión (comunicativa, cognitiva, corporal…) se elige un desempeño, Superior, Alto, Básico o Bajo, y no se reprueba el grado (Decreto 2247 de 1997). En primaria y bachillerato, en cambio, la nota sale de las actividades calificadas.' : 'Escala de 0 a 100, sin decimales. Cada calificación se guarda sola al salir de la casilla.') +
    `<div class="panel"><div class="toolbar">${selGrupoHTML(gs)}
      <label class="field"><span>${pre ? 'Dimensión' : 'Asignatura'}</span><select onchange="sel.a=this.value;render()">${as.map(a => opt(a.id, a.nombre, sel.a)).join('')}</select></label>
      <label class="field periodo-sel"><span>Periodo que está calificando</span><select onchange="sel.p=+this.value;render();toast('Mostrando las calificaciones del periodo '+sel.p)">${perOpts(sel.p)}</select><small class="muted">${isDir() ? `¿Falta un periodo? <button class="linkbtn" type="button" onclick="irPtab('periodos')">Defínalo en Periodos</button>` : 'Los periodos los define el rector(a) en Parametrización.'}</small></label>
      ${modoBtns}
      <span class="muted" style="margin-left:auto"><strong id="regN">${reg}</strong> de ${es.length} con calificación en el periodo ${sel.p}</span></div>
    ${aviso}${tabla}</div>
    <section class="panel logros-box"><h2>Logros del periodo ${sel.p}</h2>
      <p class="muted">Los logros describen lo que el estudiante debe alcanzar en ${pre ? 'la dimensión' : 'la asignatura'} durante el periodo. Escriba uno por línea: aparecen en el boletín de todos los estudiantes del curso.</p>
      <textarea id="logroTxt" rows="3" placeholder="Ejemplo: Resuelve problemas de suma y resta con números hasta 1.000." ${dis}>${esc(S.logros[`${sel.g}|${sel.a}|${sel.p}`] || '')}</textarea>
      <p class="muted" id="logroQ" style="margin:6px 0 0">${logroQuien((S.logrosQ || {})[`${sel.g}|${sel.a}|${sel.p}`])}</p>
      ${dis ? '' : `<div class="toolbar" style="margin-top:8px"><button class="btn" type="button" id="logroBtn" onclick="setLogro()">Guardar logros</button><span class="ok" id="logroOk"></span></div>`}</section>`;
}
// v0.29: el docente pide corregir una calificación de un periodo cerrado; coordinación la corrige y la marca atendida
async function cargarCorrecciones() { S.correcciones = await q(db.from('correcciones').select('*').eq('colegio_id', ctx.colegio_id).eq('estado', 'Pendiente').order('creado_en')).catch(() => []); }
async function pedirCorreccion() {
  const m = await pedirTexto(`¿Qué calificación hay que corregir en ${grupo(sel.g)?.nombre || ''}, periodo ${sel.p}? Escriba el estudiante, la nota actual, la correcta y el motivo:`);
  if (!m) return;
  const r = await guard(() => q(db.from('correcciones').insert({ colegio_id: ctx.colegio_id, grupo_id: sel.g, asignatura_id: sel.a, periodo: sel.p, anio: S.k.anio, motivo: m.trim() }).select().single()), 'Solicitud enviada a coordinación. La verá en Calificaciones');
  if (r) { (S.correcciones = S.correcciones || []).push(r); }
}
async function atenderCorreccion(id) {
  const ok = await guard(async () => { await q(db.from('correcciones').update({ estado: 'Atendida' }).eq('id', id).select('id')); return true; }, 'Solicitud marcada como atendida');
  if (ok) { S.correcciones = (S.correcciones || []).filter(c => c.id !== id); render(); }
}
Object.assign(window, { pedirCorreccion, atenderCorreccion });
const horaAhora = () => new Date().toLocaleTimeString('es-CO', { hour: 'numeric', minute: '2-digit' });
const guardadasHoy = {};
function estadoCal(eid) {
  const v = notaRaw(eid, sel.a, sel.p), h = guardadasHoy[`${eid}|${sel.a}|${sel.p}`];
  return v == null ? '<span class="muted">Pendiente</span>' : `<span class="ok">✓ Guardada${h ? ' ' + h : ''}</span>`;
}
// v0.34: en el celular la columna «✓ Guardado» queda fuera de la pantalla: se confirma también con una señal fija arriba
// v0.36: en el celular la confirmación se ve en la misma fila (se pone verde un momento) y no tapa nada; sin fila, una señal arriba
function flashOk(t, fila) {
  if (fila && matchMedia('(max-width:760px)').matches) { fila.classList.add('ok-flash'); fila.title = '✓ ' + t; clearTimeout(fila._okT); fila._okT = setTimeout(() => fila.classList.remove('ok-flash'), 2400); return; }
  let f = $('#flashOk'); if (!f) { f = document.createElement('div'); f.id = 'flashOk'; f.className = 'flash-ok'; f.setAttribute('role', 'status'); document.body.appendChild(f); } f.textContent = '✓ ' + t; f.classList.add('on'); clearTimeout(flashOk.t); flashOk.t = setTimeout(() => f.classList.remove('on'), 2200); }
function marcarGuardada(eid) {
  const k = `${eid}|${sel.a}|${sel.p}`; if (notaRaw(eid, sel.a, sel.p) != null) guardadasHoy[k] = horaAhora(); else delete guardadasHoy[k];
  flashOk(`Guardado ${horaAhora()}: ${est(eid)?.nombres || ''}`, $('#st-' + eid)?.closest('tr'));
  const st = $('#st-' + eid); if (st) st.innerHTML = estadoCal(eid);
  const ac = $('#ac-' + eid); if (ac && grupo(sel.g)?.nivel !== 'preescolar') ac.innerHTML = chip(defin(eid, sel.a));
  const rn = $('#regN'); if (rn) rn.textContent = estsDe(sel.g).filter(e => notaRaw(e.id, sel.a, sel.p) != null).length;
}
function recBtn(eid) {
  const r = S.rec[`${eid}|${sel.a}|${sel.p}`], v = notaRaw(eid, sel.a, sel.p);
  if (r) return `<button class="btn ghost sm" type="button" onclick="formRecup('${eid}')">Recuperación${r.nota != null ? ' ' + N(r.nota) : ': pendiente'}${r.nota != null && r.aprobada === false ? ' (por aprobar)' : ''}</button>`;
  return v != null && desem(v) === 'Bajo' ? `<button class="btn ghost sm" type="button" onclick="formRecup('${eid}')">Plan de recuperación</button>` : '';
}
async function setNotaAct(aid, eid, el) {
  const k = `${aid}|${eid}`, prev = S.nact[k], ln = leerNota(el.value);
  if (ln.err) { toast(ln.err); el.value = N(prev); return; }
  const v = ln.v;
  el.disabled = true;
  const ok = await guard(async () => {
    if (v == null) await q(db.from('notas_act').delete().eq('actividad_id', aid).eq('estudiante_id', eid));
    else await q(db.from('notas_act').upsert({ actividad_id: aid, estudiante_id: eid, colegio_id: ctx.colegio_id, valor: v }, { onConflict: 'actividad_id,estudiante_id' }));
    if (v == null) delete S.nact[k]; else S.nact[k] = v;
    const fin = calcActs(eid, actsDe(sel.g, sel.a, sel.p));
    if (fin !== notaRaw(eid, sel.a, sel.p)) await guardarNota(eid, fin);
    return true;
  });
  el.disabled = false;
  if (!ok) { el.value = N(prev); return; }
  el.value = N(v);
  const pn = $('#pn-' + eid); if (pn) pn.innerHTML = chip(notaRaw(eid, sel.a, sel.p));
  marcarGuardada(eid);
}
async function recalcularPeriodo() {
  if (!S.loadedG.has(sel.g)) throw new Error('No se cargaron completas las calificaciones de este curso. Recargue la página e intente de nuevo');   // ECC
  const acts = actsDe(sel.g, sel.a, sel.p);
  for (const e of estsDe(sel.g)) { const fin = acts.length ? calcActs(e.id, acts) : notaRaw(e.id, sel.a, sel.p); if (fin !== notaRaw(e.id, sel.a, sel.p)) await guardarNota(e.id, fin); }
}
function formActividad(id) {
  const a = id ? S.acts.find(x => x.id === id) : { nombre: '', peso: '', fecha: hoy() };
  const cerr = cerrado(sel.p);
  openModal(id ? 'Editar actividad' : 'Nueva actividad', `<div class="formgrid">${fIn('aNom', 'Nombre de la actividad', a.nombre, 'maxlength="80" placeholder="Ejemplo: Taller 1, Evaluación escrita"')}
    ${fIn('aFec', 'Fecha', a.fecha || '', 'type="date"')}</div><p class="muted">La calificación del periodo será el promedio de todas las actividades calificadas.</p>
    ${a.campus ? '<div class="note">💻 Esta actividad viene del campus virtual: se califica allí y se borra desde el campus.</div>' : ''}
    <div class="modal-foot">${id && !cerr && !a.campus ? `<button class="btn ghost" type="button" onclick="borrarActividad('${id}')">Borrar actividad</button>` : ''}<button class="btn ghost" type="button" onclick="closeModal()">Cancelar</button>${cerr ? '' : `<button class="btn" type="button" id="aBtn" onclick="guardarActividad('${id || ''}')">Guardar</button>`}</div>`);
}
async function guardarActividad(id) {
  const d = { nombre: vv('aNom'), fecha: vv('aFec') || null };
  if (!d.nombre) return toast('Escriba el nombre de la actividad');
  if (!id && actsDe(sel.g, sel.a, sel.p).some(x => x.nombre.toLowerCase() === d.nombre.toLowerCase())) return toast('Ya existe una actividad con ese nombre en este periodo');
  const r = await busy('#aBtn', () => guard(async () => {
    const x = id ? await uno(db.from('actividades').update(d).eq('id', id).select().single())
      : await q(db.from('actividades').insert({ ...d, colegio_id: ctx.colegio_id, grupo_id: sel.g, asignatura_id: sel.a, anio: S.k.anio, periodo: sel.p, orden: actsDe(sel.g, sel.a, sel.p).length + 1 }).select().single());
    S.acts = S.acts.filter(a => a.id !== x.id).concat(x);
    await recalcularPeriodo(); return x;
  }, 'Actividad guardada'));
  if (r) { sel.modoAct = true; closeModal(); render(); }
}
async function borrarActividad(id) {
  const a = S.acts.find(x => x.id === id);
  if (!(await confirmar(`¿Borrar la actividad "${a?.nombre || ''}"? Se borrarán sus calificaciones y se recalculará la calificación del periodo.`, 'Borrar actividad'))) return;
  const ok = await guard(async () => {
    await q(db.from('actividades').delete().eq('id', id));
    S.acts = S.acts.filter(a => a.id !== id); Object.keys(S.nact).forEach(k => { if (k.startsWith(id + '|')) delete S.nact[k]; });
    await recalcularPeriodo(); return true;
  }, 'Actividad eliminada');
  if (ok) { closeModal(); render(); }
}
/* ---------- Recuperaciones (Decreto 1290) ---------- */
function formRecup(eid) {
  const r = S.rec[`${eid}|${sel.a}|${sel.p}`] || {}, a = S.asigs.find(x => x.id === sel.a), v = notaRaw(eid, sel.a, sel.p);
  openModal(`Recuperación: ${nom(est(eid))}`, `<p class="muted">${esc(a?.nombre || '')}, periodo ${sel.p}. Calificación del periodo: ${v == null ? 'sin calificación' : N(v)}. Si la calificación de recuperación es mayor, reemplaza la del periodo en el boletín y en los promedios.</p>
    <div class="formgrid">${fTa('rPlan', 'Plan de recuperación (actividades, temas, compromisos)', r.plan, 'Ejemplo: Taller de fracciones y sustentación oral.')}
    ${fIn('rFec', 'Fecha de presentación', r.fecha || '', 'type="date"')}${fIn('rNota', 'Calificación obtenida, de 0 a 100 (deje vacío si aún no la presenta)', r.nota == null ? '' : N(r.nota), NOTA_ATTR)}</div>
    ${r.registrado_por ? `<p class="muted">Registró: ${esc(r.registrado_por)}${r.aprobada && r.aprobada_por ? ` · Aprobó: ${esc(r.aprobada_por)}` : ''}</p>` : ''}
    ${!r.id && permRoles('aprobar_recup').length && !puede('aprobar_recup') ? `<p class="muted">Al guardar con calificación, queda pendiente hasta que la apruebe ${permRoles('aprobar_recup').map(c => (CARGOS.find(x => x[0] === c) || [, c])[1].toLowerCase()).join(' o ')}.</p>` : ''}
    ${r.nota != null && r.aprobada === false ? `<div class="note">Esta calificación de recuperación aún no cuenta: la debe aprobar ${permRoles('aprobar_recup').map(c => (CARGOS.find(x => x[0] === c) || [, c])[1].toLowerCase()).join(' o ')}.</div>` : ''}
    <div class="modal-foot">${r.id && r.nota != null && r.aprobada === false && puede('aprobar_recup') ? `<button class="btn" type="button" onclick="aprobarRecup('${eid}')">Aprobar recuperación</button>` : ''}${r.id ? `<button class="btn ghost" type="button" onclick="borrarRecup('${eid}')">Eliminar</button>` : ''}<button class="btn ghost" type="button" onclick="closeModal()">Cancelar</button><button class="btn" type="button" onclick="guardarRecup('${eid}')">Guardar</button></div>`);
}
async function guardarRecup(eid) {
  const plan = vv('rPlan'), raw = vv('rNota'); if (!plan) return toast('Escriba el plan de recuperación');
  const ln = leerNota(raw); if (ln.err) return toast(ln.err); const n = ln.v;
  const r = await guard(() => q(db.from('recuperaciones').upsert({ colegio_id: ctx.colegio_id, estudiante_id: eid, asignatura_id: sel.a, anio: S.k.anio, periodo: sel.p, plan, fecha: vv('rFec') || null, nota: n }, { onConflict: 'estudiante_id,asignatura_id,anio,periodo' }).select().single()), 'Recuperación guardada');
  if (r) { S.rec[`${eid}|${sel.a}|${sel.p}`] = r; closeModal(); render(); }
}
async function aprobarRecup(eid) {
  const r = await guard(() => q(db.from('recuperaciones').update({ aprobada: true }).eq('estudiante_id', eid).eq('asignatura_id', sel.a).eq('anio', S.k.anio).eq('periodo', sel.p).select().single()), 'Recuperación aprobada: ya cuenta en el boletín y los promedios');
  if (r) { S.rec[`${eid}|${sel.a}|${sel.p}`] = r; closeModal(); render(); }
}
window.aprobarRecup = aprobarRecup;
async function borrarRecup(eid) {
  const ok = await guard(async () => { await q(db.from('recuperaciones').delete().eq('estudiante_id', eid).eq('asignatura_id', sel.a).eq('anio', S.k.anio).eq('periodo', sel.p)); return true; }, 'Recuperación eliminada');
  if (ok) { delete S.rec[`${eid}|${sel.a}|${sel.p}`]; closeModal(); render(); }
}
/* ---------- Planilla consolidada ---------- */
const abrev = n0 => { let n = n0.replace(/^Dimensi[oó]n\s+/i, '').replace(/^Educaci[oó]n\s+/i, 'Ed. ').replace(/^Ciencias\s+/i, 'C. '); n = n.charAt(0).toUpperCase() + n.slice(1); return n.length > 16 ? n.slice(0, 15) + '.' : n; };
function planillaHTML(g, p) {
  const as = asigsDe(g), es = estsDe(g.id), pre = g.nivel === 'preescolar';
  if (!es.length) return '<div class="empty">Este grupo no tiene estudiantes activos.</div>';
  const val = (e, a) => p === 'acum' ? defin(e, a) : nota(e, a, p);
  const celda = v => `<td>${v == null ? '—' : pre ? desem(v) : `<span class="${desem(v) === 'Bajo' ? 'd d-Bajo' : ''}">${N(v)}</span>`}</td>`;
  return `<div class="tbl"><table class="planilla"><thead><tr><th>Estudiante</th>${as.map(a => `<th title="${esc(a.nombre)}">${esc(abrev(a.nombre))}</th>`).join('')}${pre ? '' : '<th>Prom.</th><th>En bajo</th>'}</tr></thead><tbody>
    ${es.map(e => { const vs = as.map(a => val(e.id, a.id)), ok = vs.filter(x => x != null), pr = ok.length ? ok.reduce((a, b) => a + b, 0) / ok.length : null;
      return `<tr><td>${esc(e.apellidos)} ${esc(e.nombres)}</td>${vs.map(celda).join('')}${pre ? '' : `<td><strong>${pr == null ? '—' : N(pr)}</strong></td><td>${ok.filter(x => desem(x) === 'Bajo').length || ''}</td>`}</tr>`; }).join('')}
    </tbody></table></div>`;
}
async function guardarNota(eid, v) {
  const k = `${eid}|${sel.a}|${sel.p}`;
  if (v == null) await q(db.from('notas').delete().eq('estudiante_id', eid).eq('asignatura_id', sel.a).eq('anio', S.k.anio).eq('periodo', sel.p));
  else await q(db.from('notas').upsert({ colegio_id: ctx.colegio_id, estudiante_id: eid, asignatura_id: sel.a, anio: S.k.anio, periodo: sel.p, valor: v }, { onConflict: 'estudiante_id,asignatura_id,anio,periodo' }));
  if (v == null) delete S.notas[k]; else S.notas[k] = v;
}
async function setNota(eid, el) {
  const prev = notaRaw(eid, sel.a, sel.p), ln = leerNota(el.value);
  if (ln.err) { toast(ln.err); el.value = N(prev); return; }
  const v = ln.v;
  el.disabled = true;
  const ok = await guard(async () => { await guardarNota(eid, v); return true; });
  el.disabled = false;
  if (!ok) { el.value = N(prev); return; }
  el.value = N(v); marcarGuardada(eid);
  
}
const logroQuien = w => w?.actualizado_nombre ? `Guardados por última vez por <strong>${esc(w.actualizado_nombre)}</strong> el ${fechaHora(w.actualizado_en)}. Docentes y directivos trabajan sobre el mismo texto.` : '';
async function setLogro() {
  const t = $('#logroTxt').value.trim(), k = `${sel.g}|${sel.a}|${sel.p}`;
  const ok = await busy('#logroBtn', () => guard(async () => {
    if (!t) await q(db.from('logros').delete().eq('grupo_id', sel.g).eq('asignatura_id', sel.a).eq('anio', S.k.anio).eq('periodo', sel.p));
    else await q(db.from('logros').upsert({ colegio_id: ctx.colegio_id, grupo_id: sel.g, asignatura_id: sel.a, anio: S.k.anio, periodo: sel.p, texto: t }, { onConflict: 'grupo_id,asignatura_id,anio,periodo' }));
    return true;
  }, 'Logros guardados'));
  if (ok) { if (t) { S.logros[k] = t; (S.logrosQ ||= {})[k] = { actualizado_nombre: ctx.nombre, actualizado_en: new Date().toISOString() }; } else { delete S.logros[k]; delete (S.logrosQ || {})[k]; } const o = $('#logroOk'); if (o) o.textContent = '✓ Guardados ' + horaAhora(); const w = $('#logroQ'); if (w) w.innerHTML = logroQuien((S.logrosQ || {})[k]); }
}
async function setNotaPre(eid, el) { const d = el.value; const ok = await guard(async () => { await guardarNota(eid, d ? PRE_VAL[d] : null); return true; }, d ? `Guardada: ${est(eid).nombres} ${d} en el periodo ${sel.p}` : 'Valoración borrada'); if (!ok) render(); else marcarGuardada(eid); }

/* =====================================================================
   Asistencia
   ===================================================================== */
function vAsistencia() {
  const gs = gruposVis(); if (!gs.length) return head('Asistencia') + sinGrupos();
  if (!sel.fecha) sel.fecha = hoy();
  const g = grupo(sel.g), es = estsDe(sel.g), pc = porClase();
  const L = { P: 'Presente', A: 'Ausente', T: 'Tarde', E: 'Excusa' };
  let as = [], soloVer = false;
  if (pc) { as = asigsVis(g); if (isDoc() && !S.misGrupos.includes(g.id)) soloVer = true; if (!as.find(a => a.id === sel.a)) sel.a = as[0]?.id || ''; }
  const key = eid => pc ? `${sel.fecha}|${eid}|${sel.a}` : `${sel.fecha}|${eid}`;
  const mapa = pc ? S.asisC : S.asis;
  const c = { P: 0, A: 0, T: 0, E: 0 }; es.forEach(e => c[mapa[key(e.id)] || 'P']++);
  return head('Asistencia', pc ? 'Asistencia por clase: cada docente la toma en su asignatura. Todos inician como presentes.' : 'Todos inician como presentes. Marque solo las novedades: cada cambio se guarda solo y verá "✓ Guardado" al lado.') +
    `<div class="panel"><div class="toolbar">${selGrupoHTML(gs)}
      ${pc ? `<label class="field"><span>Asignatura</span><select onchange="sel.a=this.value;render()">${as.map(a => opt(a.id, a.nombre, sel.a)).join('')}</select></label>` : ''}
      <label class="field"><span>Fecha</span><input type="date" value="${sel.fecha}" max="${hoy()}" onchange="sel.fecha=this.value;render()"></label>
      <span class="muted" style="margin-left:auto">Presentes ${c.P}, ausentes ${c.A}, tarde ${c.T}, con excusa ${c.E}</span></div>
    ${soloVer ? '<div class="note">Como director(a) de grupo puede consultar la asistencia; cada docente la registra en su clase.</div>' : ''}
    <div class="ley-asis">${Object.keys(L).map(x => `<span class="as-${x}"><b>${x}</b> ${L[x]}${x === 'E' ? ' (justificada)' : ''}</span>`).join('')}</div>
    ${es.length ? `<div class="tbl"><table><thead><tr><th>Estudiante</th><th>Asistencia</th><th>${pc ? 'Fallas en la asignatura' : 'Fallas en el año'}</th><th></th></tr></thead><tbody>
    ${es.map(e => { const v = mapa[key(e.id)] || 'P', gh = asisGuardada[key(e.id)]; return `<tr><td>${esc(e.apellidos)} ${esc(e.nombres)}</td><td><div class="seg seg-asis" role="group" aria-label="Asistencia de ${esc(nom(e))}">${Object.keys(L).map(x => `<button type="button" class="as-${x}" title="${L[x]}" aria-pressed="${v === x}" onclick="setAsis('${e.id}','${x}')" ${soloVer ? 'disabled' : ''}>${x}</button>`).join('')}</div></td><td>${pc ? fallasAsig(e.id, sel.a) : fallas(e.id)}</td><td>${gh ? `<span class="ok">✓ Guardado ${gh}</span>` : ''}</td></tr>`; }).join('')}
    </tbody></table></div>` : '<div class="empty">Este grupo no tiene estudiantes activos.</div>'}</div>`;
}
const asisGuardada = {};
async function setAsis(eid, v) {
  if (sel.fecha > hoy()) return toast('No se toma asistencia de un día que aún no ha llegado');   // v0.32
  if (isoDow(sel.fecha) === 7) return toast('Ese día es domingo: no hay clases');
  // v0.33: con horario publicado, avisa si esa asignatura no tiene clase ese día (una sola vez por día y asignatura)
  if (porClase() && sel.a && v !== 'P') {
    const g = est(eid)?.grupo_id; S.horCache ||= {}; S.horOk ||= {};
    if (g && !S.horCache[g]) S.horCache[g] = await q(db.from('horario').select('dia,asignatura_id').eq('grupo_id', g)).catch(() => []);
    const h = S.horCache[g] || [], kk = `${g}|${sel.a}|${sel.fecha}`;
    if (h.length && !S.horOk[kk] && !h.some(x => x.dia === isoDow(sel.fecha) && x.asignatura_id === sel.a)) {
      if (!(await confirmar(`Según el horario, ${nomAsig(sel.a)} no tiene clase el ${fechaLarga(sel.fecha)}. ¿Registrar la falla de todas formas?`, 'Sí, registrar'))) return;
      S.horOk[kk] = true;
    }
  }
  const pc = porClase(), k = pc ? `${sel.fecha}|${eid}|${sel.a}` : `${sel.fecha}|${eid}`, t = pc ? 'asistencia_clase' : 'asistencia';
  const ok = await guard(async () => {
    let d = db.from(t).delete().eq('estudiante_id', eid).eq('fecha', sel.fecha); if (pc) d = d.eq('asignatura_id', sel.a);
    if (v === 'P') await q(d);
    else await q(db.from(t).upsert({ colegio_id: ctx.colegio_id, estudiante_id: eid, fecha: sel.fecha, estado: v, ...(pc ? { asignatura_id: sel.a } : {}) }, { onConflict: pc ? 'estudiante_id,asignatura_id,fecha' : 'estudiante_id,fecha' }));
    return true;
  });
  const m = pc ? S.asisC : S.asis;
  if (ok) { if (v === 'P') delete m[k]; else m[k] = v; asisGuardada[k] = horaAhora(); render(); flashOk(`Guardado ${asisGuardada[k]}`, document.querySelector(`[aria-label="Asistencia de ${CSS.escape(nom(est(eid)))}"]`)?.closest('tr')); }
}

/* =====================================================================
   Documentos y boletines
   ===================================================================== */
function docHead(t, sub) {
  const k = S.k;
  return `<header class="dh"><div style="display:flex;gap:12px;align-items:flex-start">${k.logo ? `<img src="${imgSrc(k.logo)}" alt="" style="max-height:70px;max-width:90px">` : ''}<div><div class="dh-inst">${esc(k.nombre)}</div><div class="dh-meta">${[esc(k.resolucion || ''), [k.dane ? `Código DANE ${esc(k.dane)}` : '', k.nit ? `NIT ${esc(k.nit)}` : ''].filter(Boolean).join(', '), esc([k.direccion, k.ciudad].filter(Boolean).join(', '))].filter(Boolean).join('<br>')}${k.telefono ? ` · Tel. ${esc(k.telefono)}` : ''}${k.web ? `<br>${esc(k.web)}` : ''}${k.lema ? `<br><em>${esc(k.lema)}</em>` : ''}</div></div></div><div class="dh-t"><strong>${t}</strong><br>${sub || ''}</div></header>`;
}
const firmas = (...f) => `<div class="firmas">${f.map(([c, n]) => `<div>${/^Rector/.test(c) && S.k?.firma_rector ? `<img class="firma-img" src="${imgSrc(S.k.firma_rector)}" alt="Firma">` : ''}<span class="firma-l">${esc(n || '')}<br>${c}</span></div>`).join('')}</div>`;
const dato = (l, v) => `<div><span>${l}</span>${esc(v ?? '') || '—'}</div>`;
const fechaLarga = f => { const d = new Date((f || hoy()) + 'T12:00:00'); return d.toLocaleDateString('es-CO', { day: 'numeric', month: 'long', year: 'numeric' }); };

// Foto del estudiante y contactos registrados por la familia, para los documentos del colegio
let contEst = {};
const fotoDoc = eid => fotoEst[eid] ? `<img class="dfoto" src="${imgSrc(fotoEst[eid])}" alt="Foto">` : '';
async function prepDocsEst(ids, conContactos) {
  await cargarFotoEst(ids);
  if (!conContactos) return;
  const faltan = ids.filter(id => !(id in contEst));
  faltan.forEach(id => contEst[id] = []);
  for (const part of chunks(faltan, 80)) (await all(() => db.from('contactos_est').select('*').in('estudiante_id', part).order('estudiante_id').order('creado_en').order('id'))).forEach(c => contEst[c.estudiante_id].push(c));
}
function hojaMatricula(eid, h) {   // v0.43.5: h = fila del historial cuando es el libro de un año cerrado
  const e = est(eid), g = h ? { nombre: h.grupo_nombre } : grupo(e.grupo_id), ac = acudDe(eid);
  const ce = (contEst[eid] || []).filter(c => c.activo !== false);
  return `<section class="doc compacta">${docHead('Hoja de matrícula', `Año lectivo ${h?.anio || S.k.anio}<br>Folio ${e.folio} · Matrícula ${esc(e.matricula || '')}`)}
  ${fotoDoc(eid)}<h3 style="color:#0B508B;margin:0 0 6px">Datos del estudiante</h3>
  <div class="dgrid">${dato('Apellidos', e.apellidos)}${dato('Nombres', e.nombres)}${dato('Documento', `${e.tipo_doc} ${e.doc}`)}
    ${dato('Lugar de expedición', e.lugar_expedicion)}${dato('Fecha de nacimiento', fmtF(e.fnac))}${dato('Lugar de nacimiento', e.lugar_nacimiento)}
    ${dato('Sexo', e.sexo)}${dato('País de origen', e.pais_origen)}${dato('Grupo étnico', e.etnia)}
    ${dato('Dirección', e.direccion)}${dato('Barrio', e.barrio)}${dato('Municipio', e.municipio)}
    ${dato('Zona', e.zona)}${dato('Estrato', e.estrato)}${dato('Teléfono', e.telefono)}
    ${dato('Correo', e.email)}${dato('Víctima del conflicto', e.victima_conflicto ? 'Sí' : 'No')}${dato('SISBÉN', e.sisben)}</div>
  <h3 style="color:#0B508B;margin:8px 0 6px">Salud e inclusión</h3>
  <div class="dgrid">${dato('EPS', e.eps)}${dato('RH', e.rh)}${dato('Discapacidad', e.discapacidad)}${dato('Capacidades excepcionales', e.capacidades_excepcionales)}${dato('Requiere PIAR', e.piar ? 'Sí' : 'No')}</div>
  <div class="dobs"><span>Condición especial</span><p>${esc(e.condicion_especial || 'Ninguna registrada.')}</p></div>
  <div class="dobs"><span>Recomendaciones médicas especiales</span><p>${esc(e.recomendaciones_medicas || 'Ninguna registrada.')}</p></div>
  <h3 style="color:#0B508B;margin:12px 0 6px">Matrícula</h3>
  <div class="dgrid">${dato('Curso', g?.nombre)}${dato('Jornada', e.jornada)}${dato('Situación', e.situacion)}${dato('Fecha de matrícula', fmtF(e.fecha_matricula))}${dato('Institución de procedencia', e.institucion_procedencia)}${dato('Estado', e.estado + (e.fecha_retiro ? ` (${fmtF(e.fecha_retiro)})` : ''))}</div>
  <h3 style="color:#0B508B;margin:8px 0 6px">Acudientes</h3>
  ${ac.length ? `<table><thead><tr><th>Parentesco</th><th>Nombre</th><th>Documento</th><th>Teléfono</th><th>Correo</th><th>Dirección</th><th>Ocupación</th></tr></thead><tbody>${ac.map(a => `<tr><td>${esc(a.parentesco)}${a.responsable_pago ? ' (resp. pagos)' : ''}</td><td>${esc(a.nombres)}</td><td>${esc(a.tipo_doc || '')} ${esc(a.doc || '')}</td><td>${esc(a.telefono || '')}</td><td>${esc(a.email || '')}</td><td>${esc(a.direccion || '')}</td><td>${esc(a.ocupacion || '')}</td></tr>`).join('')}</tbody></table>` : '<p>Sin acudientes registrados.</p>'}
  ${ce.length ? `<h3 style="color:#0B508B;margin:8px 0 6px">Contactos registrados por la familia</h3>
  <table><thead><tr><th>Tipo</th><th>Nombre</th><th>Parentesco</th><th>Teléfono</th><th>Documento</th></tr></thead><tbody>${ce.map(c => `<tr><td>${c.tipo === 'emergencia' ? 'Emergencia' : 'Autorizado(a) para recoger'}</td><td>${esc(c.nombre)}</td><td>${esc(c.parentesco || '')}</td><td>${esc(c.telefono || '')}</td><td>${esc(c.doc || '')}</td></tr>`).join('')}</tbody></table>` : ''}
  <div class="dobs"><span>Autorización de tratamiento de datos personales</span><p>${esc(textoAutorizacion(e, ac))}</p>
    <p style="margin-top:6px">Tratamiento de datos: <strong>${e.autoriza_datos ? 'Autorizado' : 'No autorizado'}</strong> · Uso de imagen: <strong>${e.autoriza_imagen ? 'Autorizado' : 'No autorizado'}</strong>${e.autoriza_fecha ? ` · Fecha: ${fmtF(e.autoriza_fecha)}` : ''}</p></div>
  ${e.motivo_retiro ? `<div class="dobs"><span>Retiro</span><p>${esc(fmtF(e.fecha_retiro))}: ${esc(e.motivo_retiro)}</p></div>` : ''}
  ${firmas([tRec(), S.k.rector_nombre], ['Secretaría académica', S.k.secretaria_nombre], ['Acudiente', ac[0]?.nombres || ''])}</section>`;
}
function textoAutorizacion(e, ac) {
  const quien = e.autoriza_por || ac?.[0]?.nombres || 'El acudiente';
  return `En cumplimiento de la Ley 1581 de 2012 y el Decreto 1377 de 2013, ${quien}, en calidad de acudiente de ${nom(e)}, autoriza a ${S.k.nombre} como responsable del tratamiento para recolectar, almacenar, usar y actualizar los datos personales del estudiante y de su familia, incluidos los datos sensibles de salud, con fines exclusivamente académicos, administrativos, de inclusión y de bienestar. Los datos no se entregarán a terceros salvo obligación legal (por ejemplo, el reporte al SIMAT). El titular puede conocer, actualizar, rectificar y solicitar la supresión de sus datos ante la secretaría académica.${S.k.politica_datos ? ' Política de tratamiento de datos: ' + S.k.politica_datos : ''}`;
}
// v0.43.5: el libro de cada año lleva solo a los matriculados de ese año (no a los antiguos que aún no se matriculan);
// los años cerrados salen del historial del colegio
async function libroMatricula(anio) {
  if (!anio) {
    const cerr = (await q(db.from('anios_cerrados').select('anio').eq('colegio_id', ctx.colegio_id).order('anio', { ascending: false })).catch(() => [])).map(x => x.anio).filter(a => a < S.k.anio);
    if (!cerr.length) return libroMatricula(S.k.anio);
    return openModal('Libro de matrícula', `<p>¿De qué año?</p><div class="toolbar">${[S.k.anio, ...cerr].map(a => `<button class="btn${a === S.k.anio ? '' : ' ghost'}" type="button" onclick="closeModal();libroMatricula(${a})">${a}</button>`).join('')}</div>`);
  }
  let l, hist = {};
  if (anio === S.k.anio) {
    l = S.ests.filter(e => !e.control && (e.estado === 'Activo' || (e.estado === 'Retirado' && (e.fecha_retiro || '') >= `${anio}-01-01`))).sort((a, b) => a.folio - b.folio);
  } else {
    const h = await guard(() => all(() => db.from('historial').select('*').eq('colegio_id', ctx.colegio_id).eq('anio', anio).order('estudiante_id')));
    if (!h) return;
    h.forEach(x => { hist[x.estudiante_id] = x; });
    l = S.ests.filter(e => hist[e.id] && !e.control).sort((a, b) => a.folio - b.folio);
  }
  if (!l.length) return toast(`No hay estudiantes matriculados en ${anio}`);
  toast(`Preparando el libro de matrícula ${anio}…`);
  if (!(await guard(async () => { await prepDocsEst(l.map(e => e.id), true); return true; }))) return;
  const cur = e => hist[e.id] ? hist[e.id].grupo_nombre || '' : grupo(e.grupo_id)?.nombre || '';
  const edo = e => hist[e.id] ? hist[e.id].resultado : e.estado;
  const indice = `<section class="doc">${docHead('Libro de matrícula', `Año lectivo ${anio} · ${pl(l.length, 'estudiante', 'estudiantes')}`)}<table><thead><tr><th>Folio</th><th>Matrícula</th><th>Estudiante</th><th>Documento</th><th>Curso</th><th>Estado</th></tr></thead><tbody>
    ${l.map(e => `<tr><td>${e.folio}</td><td>${esc(e.matricula || '')}</td><td>${esc(e.apellidos)} ${esc(e.nombres)}</td><td>${e.tipo_doc} ${esc(e.doc)}</td><td>${esc(cur(e))}</td><td>${esc(edo(e))}</td></tr>`).join('')}</tbody></table>
    ${firmas([tRec(), S.k.rector_nombre], ['Secretaría académica', S.k.secretaria_nombre])}</section>`;
  showDocs(indice + l.map(e => hojaMatricula(e.id, hist[e.id])).join(''), 'Libro de matrícula', `Libro de matrícula ${anio}`);
}
async function ultimoAnioHist(eid) { const h = await q(db.from('historial').select('anio').eq('estudiante_id', eid).order('anio', { ascending: false }).limit(1)).catch(() => []); return h[0]?.anio || null; }
function constancia(eid, anioDoc) {
  const e = est(eid), g = grupo(e.grupo_id), S_anio = anioDoc || S.k.anio;
  const estado = e.estado === 'Activo' ? `se encuentra matriculado(a) y cursa actualmente el grado <strong>${esc(g?.nombre || '')}</strong>, jornada ${esc((e.jornada || '').toLowerCase())}, en el año lectivo ${S_anio}`
    : e.estado === 'Retirado' ? `estuvo matriculado(a) en el grado <strong>${esc(g?.nombre || '')}</strong> durante el año lectivo ${S_anio} y se retiró el ${fechaLarga(e.fecha_retiro)}`
    : `culminó sus estudios en esta institución`;
  return `<section class="doc">${docHead('Constancia de estudio', e.estado === 'Graduado' ? 'Egresado(a)' : `Año lectivo ${S_anio}`)}${fotoDoc(eid)}
  <p style="margin-top:18px">El suscrito rector(a) y la secretaría académica de <strong>${esc(S.k.nombre)}</strong> hacen constar que <strong>${esc(nom(e))}</strong>, identificado(a) con ${e.tipo_doc} ${esc(e.doc)}, ${estado}, con matrícula No. ${esc(e.matricula || '')}, folio ${e.folio}.</p>
  <p>Se expide a solicitud del interesado en ${esc(S.k.ciudad || '')}, el ${fechaLarga()}.</p>
  ${firmas([tRec(), S.k.rector_nombre], ['Secretaría académica', S.k.secretaria_nombre])}</section>`;
}
function certificado(eid) {
  const e = est(eid), g = grupo(e.grupo_id); if (!g) return constancia(eid);
  const as = asigsDe(g), pre = g.nivel === 'preescolar', pa = paG(g);
  return `<section class="doc">${docHead('Constancia de estudio con calificaciones', `Año lectivo ${S.k.anio}`)}${fotoDoc(eid)}
  <p style="margin-top:14px">El suscrito rector(a) de <strong>${esc(S.k.nombre)}</strong> hace constar que <strong>${esc(nom(e))}</strong>, identificado(a) con ${e.tipo_doc} ${esc(e.doc)}, ${e.estado === 'Activo' ? 'cursa' : 'cursó'} el grado <strong>${esc(g.nombre)}</strong> en el año lectivo ${S.k.anio}, con las siguientes valoraciones acumuladas a la fecha:</p>
  <table><thead><tr><th>${pre ? 'Dimensión' : 'Asignatura'}</th><th>IH</th>${pre ? '' : perG(g).filter(p => p.n <= pa).map(p => `<th>P${p.n}</th>`).join('')}<th>Valoración</th><th>Desempeño</th></tr></thead><tbody>
  ${as.map(a => { const v = defin(eid, a.id); return `<tr><td>${esc(a.nombre)}</td><td>${a.ih}</td>${pre ? '' : perG(g).filter(p => p.n <= pa).map(p => { const x = nota(eid, a.id, p.n); return `<td>${x == null ? '—' : N(x)}</td>`; }).join('')}<td>${v == null || pre ? '—' : N(v)}</td><td>${v == null ? 'Sin valorar' : desem(v)}</td></tr>`; }).join('')}</tbody></table>
  <p class="dnote">Escala institucional: ${escala().map(s => `${s.d} de ${N(s.min)} a ${N(s.max)}`).join(', ')}. Decreto 1290 de 2009.</p>
  <p>Se expide a solicitud del interesado en ${esc(S.k.ciudad || '')}, el ${fechaLarga()}.</p>
  ${firmas([tRec(), S.k.rector_nombre], ['Secretaría académica', S.k.secretaria_nombre])}</section>`;
}

function boletinHTML(eid, per) {
  const e = est(eid), g = grupo(e.grupo_id); if (!g) return '';
  const as = asigsDe(g), pre = g.nivel === 'preescolar', ps = perG(g).filter(p => p.n <= per), pr = promedio(eid, per);
  const body = pre ? `<table><thead><tr><th>Dimensión</th><th>Desempeño</th><th>Descripción</th></tr></thead><tbody>${as.map(a => { const v = nota(eid, a.id, per), d = desem(v); const lo = S.logros[`${g.id}|${a.id}|${per}`]; return `<tr><td>${esc(a.nombre)}</td><td>${v == null ? 'Sin valorar' : d}</td><td>${lo ? logroLista(lo) + (v == null ? '' : `<span class="logro">${DESC[d] || ''}</span>`) : (v == null ? '' : DESC[d] || '')}</td></tr>`; }).join('')}</tbody></table>`
    : `<table><thead><tr><th>Asignatura</th><th>IH</th>${ps.map(p => `<th>P${p.n}</th>`).join('')}<th>Acum.</th><th>Desempeño</th></tr></thead><tbody>${as.map(a => { const d = defin(eid, a.id, per), lo = S.logros[`${g.id}|${a.id}|${per}`]; return `<tr><td>${esc(a.nombre)}${logroLista(lo)}</td><td>${a.ih}</td>${ps.map(p => { const v = nota(eid, a.id, p.n), r = S.rec[`${eid}|${a.id}|${p.n}`]; return `<td>${v == null ? '—' : N(v)}${r?.nota != null && v === +r.nota ? '<sup>R</sup>' : ''}</td>`; }).join('')}<td><strong>${d == null ? '—' : N(d)}</strong></td><td>${d == null ? '' : desem(d)}</td></tr>`; }).join('')}</tbody></table>`;
  return `<section class="doc">${docHead('Informe académico', esCiclo(g) && g.periodos?.length ? `${esc(gradoTxt(g.grado))}, ${semTxt(g)}: periodo ${per} · año ${S.k.anio}` : `Periodo ${per} de ${periodos().length}, año ${S.k.anio}`)}
  ${fotoDoc(eid)}<div class="dgrid"><div><span>Estudiante</span>${esc(nom(e))}</div><div><span>Documento</span>${e.tipo_doc} ${esc(e.doc)}</div><div><span>Grado y grupo</span>${esc(g.nombre)}</div>
  ${g.director_nombre ? `<div><span>Director(a) de grupo</span>${esc(g.director_nombre)}</div>` : ''}<div><span>${porClase() ? 'Fallas del año hasta este periodo (horas de clase)' : 'Fallas del año hasta este periodo'}</span>${fallas(eid, perG(g).find(p => p.n === +per)?.fin)}</div>${pre ? '' : `<div><span>Promedio acumulado</span>${pr == null ? '—' : N(pr) + ' ' + desem(pr)}</div>`}</div>
  ${body}
  ${!pre && Object.keys(S.rec).some(k => { if (!k.startsWith(eid + '|') || S.rec[k].nota == null) return false; const [, a, pn] = k.split('|'); return +pn <= per && nota(eid, a, +pn) === +S.rec[k].nota; }) ? '<p class="dnote"><sup>R</sup> Calificación obtenida en actividad de recuperación (Decreto 1290 de 2009).</p>' : ''}
  ${e.piar ? '<p class="dnote">Estudiante valorado con ajustes razonables según su Plan Individual de Ajustes Razonables (PIAR), Decreto 1421 de 2017.</p>' : ''}
  <div class="dobs"><span>Observaciones</span><p>${esc(S.obs[eid + '|' + per] || 'Sin observaciones para este periodo.')}</p></div>
  ${pre ? '<p class="dnote">En el nivel de preescolar la evaluación es cualitativa y no se reprueba el grado.</p>' : `<p class="dnote">Escala institucional: ${escala().map(s => `${s.d} de ${N(s.min)} a ${N(s.max)}`).join(', ')}. Equivalencia con la escala nacional del Decreto 1290 de 2009.</p>`}
  ${firmas(...[[tRec(), S.k.rector_nombre], ['Director(a) de grupo', g.director_nombre]].filter(f => f[0] !== 'Director(a) de grupo' || f[1]))}</section>`;
}
function vBoletines() {
  if (!sel.p) sel.p = paG(propio() ? grupo(est(propio())?.grupo_id) : grupo(sel.g));
  if (propio()) ajustarPer(grupo(est(propio())?.grupo_id)); else if (sel.g) ajustarPer(grupo(sel.g));
  if (propio()) {
    const eid = propio(); if (!est(eid) || !grupo(est(eid).grupo_id)) return head('Boletín') + '<div class="panel empty">El estudiante aún no tiene grupo asignado.</div>';
    // v0.36: el selector solo ofrece periodos con calificaciones (si aún no hay ninguna, el periodo en curso)
    const gF = grupo(est(eid).grupo_id), pcn = perG(gF).filter(p => conNotas(eid, p.n)).map(p => p.n), lp = pcn.length ? pcn : [paG(gF)];
    if (!lp.includes(sel.p)) sel.p = lp[lp.length - 1];
    return head('Boletín', 'Consulte e imprima el informe de cada periodo.', `<div class="toolbar" style="margin:0"><label class="field"><span>Periodo</span><select onchange="sel.p=+this.value;render()">${lp.map(n => opt(n, 'Periodo ' + n, sel.p)).join('')}</select></label>${docPagado(eid, 'boletin', sel.p) && perPublicado(grupo(est(eid).grupo_id), sel.p) ? `<button class="btn" type="button" onclick="imprimirBoletin('${eid}')">Imprimir</button>` : ''}</div>`) +
      (S.k.anio > new Date(S.k.creado_en || Date.now()).getFullYear() && isAcud() ? `<p class="muted">Las calificaciones de ${S.k.anio - 1} y años anteriores están en <button class="linkbtn" type="button" onclick="go('documentos')">Documentos › Certificados de años anteriores</button>.</p>` : '') +
      ((() => { const gE = grupo(est(eid).grupo_id), ult = Math.max(...perG(gE).map(p => p.n)); return docPagado(eid, 'boletin', ult) && perPublicado(gE, ult); })() ? `<div class="note">Ya puede descargar el informe final del año. <button class="btn sm" type="button" onclick="verInformeFinal('${eid}')">Informe final</button></div>` : '') +
      (!perPublicado(grupo(est(eid).grupo_id), sel.p) ? `<div class="panel"><h2>Boletín del periodo ${sel.p}</h2><p>El boletín de este periodo se publica cuando termine el periodo y se cierre la digitación de calificaciones${(() => { const p = perG(grupo(est(eid).grupo_id)).find(x => x.n === sel.p); return p?.cierre || p?.fin ? ` (${fmtF(p.cierre || p.fin)})` : ''; })()}. Mientras tanto, puede ver las calificaciones parciales en el inicio (botón «Ver detalle» de cada asignatura).</p></div>`
      : docPagado(eid, 'boletin', sel.p) ? boletinHTML(eid, sel.p) : `<div class="panel"><h2>Boletín del periodo ${sel.p}</h2><p>Para ver y descargar el boletín de este periodo, primero pague <strong>${cop(docPrecio('boletin'))}</strong>. Una vez pagado, queda disponible siempre.</p>
        ${isEst() ? '<p class="muted">Su acudiente puede pagarlo desde su cuenta, en "Documentos".</p>' : docSols.some(x => x.estudiante_id === eid && x.tipo === 'boletin' && x.periodo === sel.p && x.estado === 'Por confirmar') ? '<div class="note">Ya envió el comprobante: el boletín se libera cuando tesorería lo confirme.</div>' : `<div class="toolbar"><button class="btn" type="button" onclick="pedirDoc('boletin',${sel.p})">Pagar el boletín</button><button class="btn ghost" type="button" onclick="go('documentos')">Ver mis documentos</button></div>`}</div>`);
  }
  const gs = gruposVis(); if (!gs.length) return head('Boletines') + sinGrupos();
  const es = estsDe(sel.g), ret = S.retG === sel.g && S.ret || new Set(), nRet = es.filter(e => ret.has(e.id)).length;
  return head('Boletines', isDoc() ? `${escribeObs() ? 'Como director(a) de este grupo, escriba la observación de cada estudiante para el boletín.' : 'La observación de cada estudiante la escribe el director(a) de este grupo; usted puede leerla.'} Los boletines los generan y entregan coordinación y rectoría.` : 'Escriba la observación de cada estudiante y genere los informes del periodo.', isDoc() ? '' : `<button class="btn" type="button" onclick="boletinesGrupo()" ${es.length > nRet ? '' : `disabled title="${es.length ? 'Todos los boletines del grupo están retenidos por pagos pendientes' : 'El grupo no tiene estudiantes activos'}"`}>Generar boletines del grupo</button> <button class="btn ghost" type="button" onclick="informesFinalesGrupo()" ${es.length > nRet ? '' : `disabled title="${es.length ? 'Todos los boletines del grupo están retenidos por pagos pendientes' : 'El grupo no tiene estudiantes activos'}"`}>Informes finales del grupo</button>`) +
    (nRet ? `<div class="note">${nRet} ${nRet === 1 ? 'boletín está retenido' : 'boletines están retenidos'} por pagos pendientes: no se incluyen al generar los del grupo. Se liberan solos cuando la familia se pone al día, o cuando tiene un acuerdo de pago con visto bueno de la rectoría y la cuota inicial pagada (mientras lo cumpla).${['rector', 'coordinador'].includes(ctx.rol) ? ' Rectoría y coordinación pueden entregar uno de todas formas con «Entregar de todas formas».' : ''}${es.length && es.length === nRet ? ' <strong>Como todos están retenidos, «Generar boletines del grupo» e «Informes finales» quedan inactivos.</strong>' : ''}</div>` : '') +
    `<div class="panel"><div class="toolbar">
      <label class="field"><span>Grupo</span><select onchange="cambiarGrupo(this.value)">${gs.map(x => opt(x.id, x.nombre, sel.g)).join('')}</select></label>
      <label class="field"><span>Periodo</span><select onchange="sel.p=+this.value;render()">${perOpts(sel.p)}</select></label></div>
    ${es.length ? `<ul class="list">${es.map(e => `<li><div style="display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap;margin-bottom:6px"><strong>${esc(e.apellidos)} ${esc(e.nombres)} ${e.piar ? '<span class="tag piar">PIAR</span>' : ''} ${ret.has(e.id) ? '<span class="tag t3">Retenido</span>' : ''}</strong>${isDoc() ? '' : ret.has(e.id) ? (['rector', 'coordinador'].includes(ctx.rol) ? `<button class="btn ghost sm" type="button" title="Entrega excepcional decidida por la rectoría o la coordinación: pide confirmación" onclick="verBoletin('${e.id}')">Entregar de todas formas</button>` : '') : `<button class="btn ghost sm" type="button" onclick="verBoletin('${e.id}')">Ver boletín</button> <button class="btn ghost sm" type="button" onclick="verInformeFinal('${e.id}')">Informe final</button>`}</div>
      <label class="field"><span>Observación del periodo ${sel.p} ${escribeObs() ? '(se guarda sola al salir de la casilla)' : '(la escribe el director(a) de grupo)'} <span class="ok" id="obok-${e.id}"></span></span><textarea id="ob-${e.id}" onchange="setObs('${e.id}',this)" ${escribeObs() ? '' : 'readonly'}>${esc(S.obs[e.id + '|' + sel.p] || '')}</textarea></label>
      ${escribeObs() ? '' : '<!--'}<select class="acc" aria-label="Agregar frase frecuente" onchange="agregarFrase('${e.id}',this.value);this.value=''"><option value="">Agregar frase frecuente…</option>${BANCO_OBS.map((f, i) => `<option value="${i}">${esc(f.length > 70 ? f.slice(0, 70) + '…' : f)}</option>`).join('')}</select>${escribeObs() ? '' : '-->'}</li>`).join('')}</ul>` : '<div class="empty">Este grupo no tiene estudiantes activos.</div>'}</div>`;
}
const nomArchivo = (t, e) => `${t} ${e ? e.apellidos + ' ' + e.nombres : ''} ${S.k.anio}`.replace(/\s+/g, ' ').trim();
async function verBoletin(eid) { if (!isFam() && S.ret?.has(eid)) { if (!(await confirmar(`El boletín de ${nom(est(eid))} está retenido por pagos pendientes. ¿Entregarlo de todas formas (entrega excepcional)?${conNotas(eid, sel.p) ? '' : `\nAtención: no tiene calificaciones en el periodo ${sel.p}; el boletín saldrá con guiones.`}`, 'Sí, entregar'))) return; }
  else if (!isFam() && !conNotas(eid, sel.p) && !(await confirmar(`${nom(est(eid))} no tiene calificaciones en el periodo ${sel.p}: el boletín saldrá con guiones. ¿Verlo de todas formas?`, 'Sí, ver'))) return; else if (!isFam() && !(await avisoDeudaDoc(eid))) return; await guard(() => cargarFotoEst([eid])); showDocs(boletinHTML(eid, sel.p), 'Boletín', nomArchivo(`Boletín P${sel.p}`, est(eid))); }
async function imprimirBoletin(eid) { await guard(() => cargarFotoEst([eid])); lastDocs = boletinHTML(eid, sel.p); lastTitulo = nomArchivo(`Boletín P${sel.p}`, est(eid)); printDocs(); }
async function boletinesGrupo() { await cargarRet(); const l = estsDe(sel.g).filter(e => !S.ret.has(e.id)); if (!l.length) { render(); return toast(S.ret.size ? 'Todos los boletines de este grupo están retenidos por pagos pendientes' : 'Este grupo no tiene estudiantes activos'); }
  const g = grupo(sel.g), as = g ? asigsDe(g) : [], sinN = as.filter(a => !l.some(e => nota(e.id, a.id, sel.p) != null));
  const incomp = g?.nivel === 'preescolar' ? [] : l.filter(e => as.some(a => nota(e.id, a.id, sel.p) == null));
  if (!sinN.length && incomp.length && !(await confirmar(`${pl(incomp.length, 'estudiante no tiene', 'estudiantes no tienen')} todas sus calificaciones del periodo ${sel.p} (por ejemplo ${incomp.slice(0, 3).map(e => nom(e)).join(', ')}). Sus boletines saldrán con guiones y un promedio calculado solo con lo que hay. ¿Generarlos de todas formas?`, 'Sí, generar'))) return;
  if (g?.nivel !== 'preescolar' && sinN.length && !(await confirmar(`${sinN.length} de ${as.length} ${as.length === 1 ? 'asignatura no tiene' : 'asignaturas no tienen'} ninguna calificación en el periodo ${sel.p} (${sinN.slice(0, 6).map(a => a.nombre).join(', ')}${sinN.length > 6 ? '…' : ''}). Los boletines saldrán con guiones en esas asignaturas. ¿Generarlos de todas formas?`, 'Sí, generar'))) return; await guard(() => cargarFotoEst(l.map(e => e.id))); showDocs(l.map(e => boletinHTML(e.id, sel.p)).join(''), 'Boletines del grupo', `Boletines P${sel.p} ${grupo(sel.g)?.nombre || ''} ${S.k.anio}`); }
// v0.29: la observación del boletín la escribe el director(a) del grupo, coordinación o rectoría (un segundo docente ya no la reemplaza)
const escribeObs = () => ['rector', 'coordinador'].includes(ctx.rol) || (isDoc() && (S.dirGrupos || []).includes(sel.g));
async function setObs(eid, el) {
  const t = el.value.trim(), p = sel.p;
  const ok = await guard(async () => {
    if (!t) await q(db.from('observaciones').delete().eq('estudiante_id', eid).eq('anio', S.k.anio).eq('periodo', p));
    else await q(db.from('observaciones').upsert({ colegio_id: ctx.colegio_id, estudiante_id: eid, anio: S.k.anio, periodo: p, texto: t }, { onConflict: 'estudiante_id,anio,periodo' }));
    return true;
  }, 'Observación guardada');
  if (ok) { if (t) S.obs[`${eid}|${p}`] = t; else delete S.obs[`${eid}|${p}`]; const o = $('#obok-' + eid); if (o) o.textContent = '✓ Guardada ' + horaAhora(); }
}

/* =====================================================================
   Parametrización
   ===================================================================== */
let costos = null, conceptos = [];
async function prepConfig() {
  if (!isTes() && !(sel.ptab)) sel.ptab = 'inst';
  if (isTes()) sel.ptab = 'costos';
  if (sel.ptab === 'costos') await cargarCostos();
  if (sel.ptab === 'cierre') await prepCierre();
  if (sel.ptab === 'grupos' && isDir()) await cargarMiembros();
  if (sel.ptab === 'logros') { if (!sel.lg || !grupo(sel.lg)) sel.lg = S.grupos[0]?.id || ''; if (!sel.lp) sel.lp = paG(grupo(sel.lg)); ajustarPer(grupo(sel.lg), 'lp'); if (sel.lg) await cargarGrupo(sel.lg, true); }
}
// v0.29: los costos del año siguiente se pueden poner antes del cierre (para la matrícula en línea)
const anioCos = () => sel.canio && sel.canio > S.k.anio ? sel.canio : S.k.anio;
async function cambiarAnioCostos(v) { sel.canio = +v; await guard(cargarCostos); render(); }
window.cambiarAnioCostos = cambiarAnioCostos;
async function cargarCostos() {
  const a = anioCos();
  costos = (await q(db.from('costos_anio').select('*').eq('colegio_id', ctx.colegio_id).eq('anio', a)))[0] || { anio: a };
  conceptos = await q(db.from('conceptos').select('*').eq('colegio_id', ctx.colegio_id).eq('anio', a).order('orden').order('nombre'));
}
const PTABS = { inst: 'Institución', periodos: 'Periodos y escala', grupos: 'Cursos', plan: 'Plan de estudios', logros: 'Logros', campus: 'Campus y gemas', costos: 'Costos del año', permisos: 'Permisos', cierre: 'Cierre de año' };
async function irPtab(t) { sel.ptab = t; await go('config'); }
function vConfig() {
  const tabs = isTes() ? ['costos'] : Object.keys(PTABS);
  const t = sel.ptab || tabs[0];
  const cuerpo = { inst: paramInst, periodos: paramPeriodos, grupos: paramGrupos, plan: planTabs, logros: paramLogros, campus: paramCampus, costos: paramCostos, permisos: paramPermisos, cierre: paramCierre }[t]();
  return head('Parametrización', 'Datos del colegio y reglas del año lectivo.') +
    `<div class="tabs" role="tablist">${tabs.map(k => `<button type="button" role="tab" aria-selected="${k === t}" onclick="irPtab('${k}')">${PTABS[k]}</button>`).join('')}</div>${cuerpo}`;
}
const esRector = () => ctx.rol === 'rector';
/* ---------- Permisos por cargo (revisión 20 oct) ---------- */
const CARGOS = [['rector', 'Rector(a)'], ['coordinador', 'Coordinación'], ['secretaria', 'Secretaría'], ['tesoreria', 'Tesorería'], ['docente', 'Docentes']];
function paramPermisos() {
  const r = esRector();
  return `<div class="panel"><h2>Qué puede hacer cada cargo</h2>
    <p class="muted">Cada colegio decide. En un colegio pequeño el rector(a) puede hacerlo todo (recibir pagos, matricular, dar clases); en uno grande las funciones se separan. La base de datos respeta estos permisos. Si una persona tiene dos cargos (por ejemplo, rector y docente), invítela con los dos en Usuarios y accesos y cambie de perfil arriba.</p>
    ${r ? '' : '<div class="note">Solo el rector o la rectora cambian los permisos.</div>'}
    <div class="tbl"><table class="permisos"><thead><tr><th>Permiso</th>${CARGOS.map(([, l]) => `<th>${l}</th>`).join('')}</tr></thead><tbody>
    ${Object.entries(PERM_TXT).map(([k, [t, d]]) => `<tr><td><strong>${t}</strong><br><span class="muted">${d}</span></td>${CARGOS.map(([c]) =>
      `<td class="num"><input type="checkbox" class="pmC" data-k="${k}" data-c="${c}" aria-label="${esc(t)}: ${c}" ${permRoles(k).includes(c) ? 'checked' : ''} ${r ? '' : 'disabled'}></td>`).join('')}</tr>`).join('')}
    </tbody></table></div>
    <p class="muted" style="margin-top:8px">Siempre: solo el rector(a) cambia los datos del colegio, los periodos, los permisos, los directivos y cierra el año; coordinación y secretaría también organizan cursos, plan de estudios, logros y campus; los docentes califican sus cursos; las familias solo ven lo suyo.</p>
    ${r ? `<div class="toolbar guardar-fijo"><button class="btn" type="button" onclick="guardarPermisos()">Guardar permisos</button><button class="btn ghost" type="button" onclick="permisosDefecto()">Volver a los permisos sugeridos</button></div>` : ''}</div>`;
}
function permisosDefecto() { document.querySelectorAll('.pmC').forEach(x => { x.checked = PERM_DEF[x.dataset.k].includes(x.dataset.c); }); toast('Se marcaron los permisos sugeridos. Pulse "Guardar permisos" para aplicarlos'); }
async function guardarPermisos() {
  const p = {}; Object.keys(PERM_TXT).forEach(k => { p[k] = [...document.querySelectorAll(`.pmC[data-k="${k}"]:checked`)].map(x => x.dataset.c); });
  if (!p.pagos.length) return toast('Al menos un cargo debe poder registrar pagos');
  const r = await guard(() => q(db.rpc('guardar_permisos', { p_colegio: S.k.id, p_permisos: p })), 'Permisos guardados');
  if (r) { S.k.permisos = r; render(); }
}
/* ---------- Logros del colegio por curso, asignatura y periodo ---------- */
function paramLogros() {
  if (!S.grupos.length) return '<div class="panel empty">Primero cree los cursos.</div>';
  const g = grupo(sel.lg) || S.grupos[0], p = sel.lp || paG(g), pre = g.nivel === 'preescolar';
  const otros = S.grupos.filter(x => x.grado === g.grado && x.id !== g.id);
  return `<div class="panel"><h2>Logros del periodo</h2>
    <p class="muted">Escriba los logros que el colegio espera en cada ${pre ? 'dimensión' : 'asignatura'}. Un logro por línea. Aparecen en el boletín de cada estudiante; los docentes también pueden ajustarlos desde Calificaciones.</p>
    <div class="toolbar"><label class="field"><span>Curso</span><select onchange="sel.lg=this.value;irPtab('logros')">${S.grupos.map(x => opt(x.id, x.nombre, g.id)).join('')}</select></label>
      <label class="field"><span>Periodo</span><select onchange="sel.lp=+this.value;render()">${perOpts(p, g)}</select></label></div>
    <div class="formgrid">${asigsDe(g).map(a => `<label class="field full"><span>${esc(a.nombre)}</span><textarea class="lgTxt" data-a="${a.id}" placeholder="Ejemplo: Reconoce y escribe números hasta 1.000.">${esc(S.logros[`${g.id}|${a.id}|${p}`] || '')}</textarea></label>`).join('')}</div>
    ${otros.length ? `<label class="chk" style="margin-top:10px"><input type="checkbox" id="lgOtros"> Aplicar también a ${otros.map(x => esc(x.nombre)).join(', ')}</label>` : ''}
    <div class="toolbar guardar-fijo"><button class="btn" type="button" onclick="guardarLogros()">Guardar logros del periodo ${p}</button></div></div>`;
}
async function guardarLogros() {
  const g = grupo(sel.lg) || S.grupos[0], p = sel.lp || paG(g);
  if (cerrado(p, g)) return toast(`El periodo ${p} ya está cerrado (cierre: ${fechaLarga(cierreDe(p, g))}). Solo coordinación o rectoría pueden cambiar sus logros`);
  const destinos = [g, ...($('#lgOtros')?.checked ? S.grupos.filter(x => x.grado === g.grado && x.id !== g.id) : [])];
  const items = [...document.querySelectorAll('.lgTxt')].map(t => ({ a: t.dataset.a, txt: t.value.trim() }));
  const ok = await guard(async () => {
    for (const d of destinos) {
      const up = items.filter(i => i.txt).map(i => ({ colegio_id: ctx.colegio_id, grupo_id: d.id, asignatura_id: i.a, anio: S.k.anio, periodo: p, texto: i.txt }));
      const del = items.filter(i => !i.txt).map(i => i.a);
      if (up.length) await q(db.from('logros').upsert(up, { onConflict: 'grupo_id,asignatura_id,anio,periodo' }));
      if (del.length) await q(db.from('logros').delete().eq('grupo_id', d.id).eq('anio', S.k.anio).eq('periodo', p).in('asignatura_id', del));
      items.forEach(i => { const k = `${d.id}|${i.a}|${p}`; if (i.txt) S.logros[k] = i.txt; else delete S.logros[k]; });
    }
    return true;
  }, destinos.length > 1 ? `Logros guardados en ${destinos.length} cursos` : 'Logros guardados');
  if (ok) destinos.slice(1).forEach(d => S.loadedG.delete(d.id));
}
const logroLista = t => t ? `<ul class="logro">${t.split('\n').map(x => x.trim()).filter(Boolean).map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : '';
function paramInst() {
  const k = S.k, r = esRector();
  const f = (id, l, v, t) => `<label class="field"><span>${l}</span><input id="${id}" ${t ? `type="${t}"` : ''} value="${esc(v ?? '')}" ${r ? '' : 'disabled'}></label>`;
  return (r ? '' : '<div class="note">Solo el rector o la rectora pueden cambiar estos datos.</div>') +
    (r && !k.demo ? `<div class="panel"><h2>Copia de toda la información</h2><p>Descargue en un solo Excel los estudiantes, acudientes, usuarios, calificaciones, asistencia, observador, pagos, historial y costos del colegio. La información es del colegio: puede guardarla cuando quiera.</p>
      <div class="toolbar"><button class="btn ghost" type="button" onclick="descargarTodo(this)">Descargar toda la información</button></div></div>` : '') +
    `<div class="panel"><h2>Datos institucionales</h2><div class="formgrid">${f('iN', 'Nombre', k.nombre)}${f('iNit', 'NIT', k.nit)}${f('iDane', 'Código DANE', k.dane)}${f('iRes', 'Licencia de funcionamiento o resolución', k.resolucion)}${f('iCiu', 'Ciudad', k.ciudad)}${f('iDir', 'Dirección', k.direccion)}${f('iTel', 'Teléfono', k.telefono)}${f('iWeb', 'Página web', k.web)}${f('iLema', 'Lema o mensaje institucional', k.lema)}${f('iRec', 'Rector(a) o director(a) que firma', k.rector_nombre)}${f('iTRec', 'Título de quien firma (Rector(a) o Director(a))', k.titulo_rector || 'Rector(a)')}${f('iSec', 'Secretaría académica', k.secretaria_nombre)}
      <label class="field full"><span>Política de tratamiento de datos (enlace o texto breve, aparece en la hoja de matrícula)</span><textarea id="iPol" ${r ? '' : 'disabled'}>${esc(k.politica_datos || '')}</textarea></label></div>
      ${r ? '<div class="toolbar guardar-fijo"><button class="btn" type="button" onclick="guardarInst()">Guardar datos</button></div>' : ''}</div>
    <div class="panel"><h2>Logo institucional</h2>
      <div style="display:flex;gap:18px;align-items:center;flex-wrap:wrap">
        <div style="width:120px;height:120px;border:1px dashed var(--line);border-radius:8px;display:grid;place-items:center;background:#fff">${k.logo ? `<img src="${imgSrc(k.logo)}" alt="Logo" style="max-width:110px;max-height:110px">` : '<span class="muted" style="font-size:.85rem">Sin logo</span>'}</div>
        ${r ? `<div><p class="muted" style="margin:0 0 8px">Imagen PNG o JPG. Aparece en boletines, constancias y hojas de matrícula.</p>
        <label class="btn ghost" style="display:inline-block">Subir logo<input type="file" accept="image/png,image/jpeg,image/webp" hidden onchange="subirLogo(this)"></label>
        ${k.logo ? '<button class="btn ghost" type="button" onclick="quitarLogo()">Quitar</button>' : ''}</div>` : ''}
        ${r ? '' : '<p class="muted">Solo el rector(a) puede cambiar el logo.</p>'}
      </div></div>
    <div class="panel"><h2>Firma del rector(a)</h2><p class="muted">Foto o escaneo de la firma sobre papel blanco. Aparece en boletines, constancias y certificados.</p>
      <div style="display:flex;gap:18px;align-items:center;flex-wrap:wrap"><div style="width:200px;height:90px;border:1px dashed var(--line);border-radius:8px;display:grid;place-items:center;background:#fff">${k.firma_rector ? `<img src="${imgSrc(k.firma_rector)}" alt="Firma" style="max-width:190px;max-height:80px">` : '<span class="muted" style="font-size:.85rem">Sin firma</span>'}</div>
      ${r ? `<label class="btn ghost">Subir firma<input type="file" accept="image/*" hidden onchange="subirFirma(this)"></label>${k.firma_rector ? '<button class="btn ghost" type="button" onclick="guardarColegio({firma_rector:null},\'Firma quitada\')">Quitar</button>' : ''}` : '<p class="muted">Solo el rector(a) puede cambiar la firma.</p>'}</div></div>
    ${panelAtencion(r)}${panelRedes()}
    <div class="panel"><h2>Seguridad: cierre de sesión por inactividad</h2><p class="muted">Si una persona deja la sesión abierta y no la usa, se cierra sola (útil en computadores compartidos). Un minuto antes se pregunta "¿Sigue ahí?". No aplica en la demostración.</p>
      <div class="toolbar"><label class="field"><span>Cerrar la sesión después de</span><select id="iInact" ${r ? '' : 'disabled'}>${[[0, 'Nunca'], [15, '15 minutos sin uso'], [30, '30 minutos sin uso'], [60, '1 hora sin uso'], [120, '2 horas sin uso']].map(([v, l]) => opt(v, l, k.cierre_inactividad || 0)).join('')}</select></label>
      ${r ? `<button class="btn" type="button" onclick="guardarColegio({ cierre_inactividad: +document.getElementById('iInact').value }, 'Guardado')">Guardar</button>` : ''}</div></div>`;
}
async function subirFirma(input) { const f = input.files[0]; if (!f) return; const img = await guard(() => leerImagen(f, 500)); if (img) await guardarColegio({ firma_rector: img }, 'Firma guardada'); }
function panelAtencion(r) {
  const a = atn(), dis = r ? '' : 'disabled';
  return `<div class="panel"><h2>Horario de atención a padres</h2><p class="muted">Las familias solo podrán pedir citas en estos días y horas, desde un calendario.</p>
    <div class="cuotas">${[1, 2, 3, 4, 5, 6].map(d => `<label class="chk"><input type="checkbox" class="atD" value="${d}" ${a.dias.includes(d) ? 'checked' : ''} ${dis}> ${DSEM[d][0].toUpperCase() + DSEM[d].slice(1)}</label>`).join('')}</div>
    <div class="formgrid" style="margin-top:8px">${fIn('atDe', 'Desde', a.desde, `type="time" ${dis}`)}${fIn('atHa', 'Hasta', a.hasta, `type="time" ${dis}`)}</div>
    ${r ? '<div class="toolbar" style="margin-top:10px"><button class="btn" type="button" onclick="guardarAtencion()">Guardar horario de atención</button></div>' : ''}</div>`;
}
async function guardarAtencion() {
  const d = { dias: [...document.querySelectorAll('.atD:checked')].map(x => +x.value), desde: vv('atDe'), hasta: vv('atHa') };
  if (!d.dias.length) return toast('Marque al menos un día de atención');
  if (!d.desde || !d.hasta || d.hasta <= d.desde) return toast('La hora final debe ser posterior a la inicial');
  await guardarColegio({ atencion: d }, 'Horario de atención guardado');
}
async function guardarColegio(d, okMsg) {
  const r0 = await guard(() => uno(db.from('colegios').update(d).eq('id', S.k.id).select(COLS_K).single()), okMsg), r = r0 && { ...S.k, ...d, ...r0 };
  if (r) { S.k = r; ctx.colegios.nombre = r.nombre; render(); }
  return r;
}
async function guardarInst() {
  const d = { nombre: vv('iN'), nit: vv('iNit'), dane: vv('iDane'), resolucion: vv('iRes'), ciudad: vv('iCiu'), direccion: vv('iDir'), telefono: vv('iTel'),
    web: vv('iWeb'), lema: vv('iLema'), rector_nombre: vv('iRec'), titulo_rector: vv('iTRec') || 'Rector(a)', secretaria_nombre: vv('iSec'), politica_datos: vv('iPol') };
  if (!d.nombre) return toast('El nombre del colegio es obligatorio');
  { const mn = revisarNit(d.nit); if (mn) return toast(mn); }
  if (d.dane && !/^\d{12}$/.test(d.dane.replace(/\s/g, ''))) return toast('El código DANE tiene 12 números (sin letras ni guiones). Revíselo en la resolución del colegio');
  if (d.dane) d.dane = d.dane.replace(/\s/g, '');
  if (d.telefono && !telOk(d.telefono)) return toast('Escriba un teléfono válido: solo números (de 7 a 13 cifras), por ejemplo 3001234567 o 6054201234');
  if (d.web) { const u = normUrl(d.web); if (!u) return toast('La página web no parece válida. Escríbala como colegio.edu.co'); d.web = u; }
  await guardarColegio(d, 'Datos guardados');
}
function subirLogo(input) {
  const f = input.files[0]; if (!f) return;
  const img = new Image(), url = URL.createObjectURL(f);
  img.onload = async () => {
    const max = 360, k = Math.min(1, max / Math.max(img.width, img.height));
    const c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(url);
    let data = c.toDataURL('image/png');
    if (data.length > 380000) data = c.toDataURL('image/jpeg', 0.85);
    await guardarColegio({ logo: data }, 'Logo actualizado');
  };
  img.onerror = () => toast('No se pudo leer la imagen');
  img.src = url;
}
async function quitarLogo() { await guardarColegio({ logo: null }, 'Logo eliminado'); }

const filaPer = (p, dis, x = '') => `<div class="toolbar perRow" data-n="${p.n}" style="margin-bottom:6px"><strong style="min-width:80px">Periodo ${p.n}</strong>
  <label class="field"><span>Porcentaje (%)</span><input type="number" id="${x}pw${p.n}" min="0" max="100" value="${p.peso}" ${dis}></label>
  <label class="field"><span>Inicia</span><input type="date" id="${x}pi${p.n}" value="${p.inicio || ''}" ${dis}></label>
  <label class="field"><span>Termina</span><input type="date" id="${x}pf${p.n}" value="${p.fin || ''}" ${dis}></label>
  <label class="field"><span>Cierre de calificaciones</span><input type="date" id="${x}pc${p.n}" value="${p.cierre || ''}" ${dis}></label></div>`;
function paramPeriodos() {
  const k = S.k, r = esRector(), ps = periodos(), es = escala();
  const dis = r ? '' : 'disabled';
  return (r ? '' : '<div class="note">Solo el rector o la rectora pueden cambiar el SIEE.</div>') +
    `<div class="panel"><h2>Periodos y calendario académico</h2><p class="muted">El año lectivo va de enero a diciembre. Elija cuántos periodos tiene, el porcentaje de cada uno (deben sumar 100%) y sus fechas. Después de la fecha de <strong>cierre de calificaciones</strong> los docentes ya no pueden modificar las calificaciones de ese periodo; los directivos sí.</p>
      <div class="toolbar"><label class="field"><span>Número de periodos</span><select id="nPer" ${dis} onchange="cambiarNumPeriodos(+this.value)">${[1, 2, 3, 4, 5, 6].map(n => opt(n, n, ps.length)).join('')}</select></label>
      <label class="field"><span>Periodo en curso</span><select id="pAct" ${dis}>${ps.map(p => opt(p.n, 'Periodo ' + p.n, k.periodo_actual)).join('')}</select></label></div>${(() => { const h = hoy(), seg = ps.find(p => p.inicio && p.fin && p.inicio <= h && h <= p.fin); return seg && seg.n !== k.periodo_actual ? `<div class="note">Según las fechas, hoy corresponde el <strong>periodo ${seg.n}</strong>, pero el periodo en curso está en ${k.periodo_actual}. Cámbielo arriba y guarde. Los docentes califican hasta la fecha de cierre de cada periodo.</div>` : ''; })()}
      <div id="perBox">${ps.map(p => filaPer(p, dis)).join('')}</div>
      <p class="muted" id="perNota">${r ? 'Esta sección y la escala se guardan juntas con el botón <strong>Guardar periodos y escala</strong>, al final de la escala.' : ''}</p></div>
    <div class="panel"><h2>Escala de valoración</h2><div class="toolbar">${es.map((s, i) => `<label class="field"><span>${esc(s.d)} desde</span><input ${NOTA_ATTR} id="es${i}" value="${N(s.min)}" ${dis}></label>`).join('')}
      <label class="field"><span>Asignaturas en bajo para no promover</span><input type="number" min="1" max="10" id="mxP" value="${k.max_perdidas}" ${dis}></label></div>
      ${r ? '<div class="toolbar guardar-fijo"><button class="btn" type="button" onclick="guardarPeriodos()">Guardar periodos y escala</button></div>' : ''}</div>
    ${periodosCiclosHTML(r, dis)}
    <div class="panel"><h2>Asistencia</h2><label class="chk"><input type="checkbox" id="asPC" ${k.asistencia_por_clase ? 'checked' : ''} ${dis} onchange="setPorClase(this.checked)"> Tomar asistencia por clase (cada docente en su asignatura). Si no se marca, la asistencia es diaria por grupo.</label></div>`;
}
function cambiarNumPeriodos(n) {
  const base = Math.floor(100 / n), resto = 100 - base * n, pa = Math.min(+$('#pAct').value || 1, n);
  const old = periodos();
  $('#perBox').innerHTML = Array.from({ length: n }, (_, i) => filaPer({ ...(old[i] || {}), n: i + 1, peso: base + (i === n - 1 ? resto : 0) }, '')).join('');
  $('#pAct').innerHTML = Array.from({ length: n }, (_, i) => opt(i + 1, 'Periodo ' + (i + 1), pa)).join('');
  const nt = $('#perNota'); if (nt) nt.innerHTML = `Se repartió el 100% en ${pl(n, 'periodo', 'periodos')}${resto ? ` (${base}% cada uno y el último ${base + resto}%, para completar 100)` : ` de ${base}% cada uno`}. Puede cambiar los porcentajes y las fechas. <strong>Aún no se ha guardado:</strong> use el botón Guardar periodos y escala.`;
}
// v0.23.1: calendario propio de los cursos por ciclos (CLEI): 4 periodos; CLEI 5 y 6 usan 1-2 (primer semestre) y 3-4 (segundo)
function periodosCiclosHTML(r, dis) {
  const pc = calCiclos(); if (!pc && !S.grupos.some(esCiclo)) return '';
  const ps = pc || [1, 2, 3, 4].map(n => ({ n, peso: 25 }));
  return `<div class="panel"><h2>Periodos de los ciclos (CLEI)</h2><p class="muted">Los cursos de bachillerato por ciclos tienen su propio calendario de 4 periodos, aparte del resto del colegio. CLEI 3 y 4 usan los 4; CLEI 5 y 6 son semestrales: el primer semestre usa los periodos 1 y 2, y el segundo, los periodos 3 y 4.${pc ? '' : ' <strong>Aún no se ha guardado:</strong> por ahora los ciclos usan los periodos del colegio.'}</p>
    <div class="toolbar"><label class="field"><span>Periodo en curso de los ciclos</span><select id="cpAct" ${dis}>${ps.map(p => opt(p.n, 'Periodo ' + p.n, S.k.periodo_actual_ciclos || 1)).join('')}</select></label></div>
    <div id="cperBox">${ps.map(p => filaPer(p, dis, 'c')).join('')}</div>
    ${r ? '<div class="toolbar guardar-fijo"><button class="btn" type="button" onclick="guardarPeriodosCiclos()">Guardar periodos de los ciclos</button></div>' : ''}</div>`;
}
function revisarPeriodos(pw, fechas) {
  if (pw.some(x => !Number.isInteger(x) || x < 1)) return 'Cada periodo debe pesar un porcentaje entero mayor que 0';
  if (pw.reduce((a, b) => a + b, 0) !== 100) return 'Los porcentajes de los periodos deben sumar 100';
  for (const [i, f] of fechas.entries()) {
    if (f.inicio && f.fin && f.fin < f.inicio) return `Periodo ${i + 1}: la fecha de terminación no puede ser anterior a la de inicio`;
    if (f.cierre && f.inicio && f.cierre < f.inicio) return `Periodo ${i + 1}: el cierre de calificaciones no puede ser anterior al inicio del periodo`;
    const sig = fechas[i + 1];
    if (f.fin && sig?.inicio && sig.inicio <= f.fin) return `El periodo ${i + 2} empieza antes de que termine el periodo ${i + 1}: revise las fechas`;
  }
  return '';
}
async function guardarPeriodosCiclos() {
  const n = 4, pw = Array.from({ length: n }, (_, i) => +$('#cpw' + (i + 1)).value || 0);
  const fechas = Array.from({ length: n }, (_, i) => ({ inicio: $('#cpi' + (i + 1)).value || '', fin: $('#cpf' + (i + 1)).value || '', cierre: $('#cpc' + (i + 1)).value || '' }));
  const malP = revisarPeriodos(pw, fechas); if (malP) return toast(malP);
  const pa = Math.min(+$('#cpAct').value || 1, n);
  await guardarColegio({ periodos_ciclos: pw.map((peso, i) => ({ n: i + 1, peso, ...fechas[i] })), periodo_actual_ciclos: pa },
    `Periodos de los ciclos guardados (${pw.map((x, i) => `P${i + 1} ${x}%`).join(', ')}), periodo en curso ${pa}`);
}
// v0.30: lo que espera la aprobación de esta persona, a la vista en su inicio
async function cargarPorAprobar() {
  const c = ctx.colegio_id, P = {};
  const cnt = p => p.then(l => l || []).catch(() => []);
  const [rec, cor, com, acu, exc] = await Promise.all([
    puede('aprobar_recup') && permRoles('aprobar_recup').length ? cnt(q(db.from('recuperaciones').select('id,estudiante_id').eq('colegio_id', c).eq('anio', S.k.anio).eq('aprobada', false).not('nota', 'is', null))) : [],
    puede('calificar') ? cnt(q(db.from('correcciones').select('id').eq('colegio_id', c).eq('estado', 'Pendiente'))) : [],
    ['rector', 'coordinador'].includes(ctx.rol) ? cnt(q(db.from('comunicados').select('id').eq('colegio_id', c).eq('aprobado', false))) : [],
    puede('aprobar_acuerdos') ? cnt(q(db.from('acuerdos_pago').select('id,estudiante_id').eq('colegio_id', c).eq('estado', 'Vigente').eq('aprobado', false))) : [],
    cnt(q(db.from('excusas').select('id,estudiante_id').eq('colegio_id', c).eq('estado', 'Pendiente')))]);
  P.rec = rec.length; P.cor = cor.length; P.com = com.length; P.acu = acu; P.exc = exc.filter(x => puedeExcusa(x.estudiante_id)).length;
  // v0.33: situaciones de convivencia Tipo II y III (Ley 1620) de los últimos 7 días, para rectoría y coordinación
  if (['rector', 'coordinador'].includes(ctx.rol)) P.sit = await cnt(q(db.from('observador').select('estudiante_id,fecha,situacion').eq('colegio_id', c).in('situacion', ['Tipo II', 'Tipo III']).gte('fecha', new Date(Date.now() - 7 * 864e5).toISOString().slice(0, 10)).order('fecha', { ascending: false })));
  // v0.30: el docente ve las correcciones que coordinación ya atendió (últimos 7 días) y sus clases de hoy
  if (isDoc()) {
    const hace7 = new Date(Date.now() - 7 * 864e5).toISOString();
    const gs = gruposVis().map(g => g.id);
    const [ca, ho] = await Promise.all([
      cnt(q(db.from('correcciones').select('asignatura_id,grupo_id,periodo,atendida_nombre,atendida_en').eq('creado_por', me.id).eq('estado', 'Atendida').gte('atendida_en', hace7).order('atendida_en', { ascending: false }))),
      gs.length ? cnt(q(db.from('horario').select('grupo_id,bloque,hora,asignatura_id,dia').in('grupo_id', gs).eq('dia', isoDow(hoy())))) : []]);
    P.corAt = ca;
    P.clases = ho.filter(h => asigsVis(grupo(h.grupo_id)).some(a => a.id === h.asignatura_id)).sort((a, b) => (a.hora || '').localeCompare(b.hora || '') || a.bloque - b.bloque);
  }
  S.porAprobar = P;
}
function porAprobarHTML() {
  const P = S.porAprobar; if (!P) return '';
  const it = [];
  if (P.rec) it.push(`<li>${pl(P.rec, 'recuperación por aprobar', 'recuperaciones por aprobar')} <button class="linkbtn" type="button" onclick="go('notas')">Ir a Calificaciones</button> <span class="muted">(botón «Recuperación … por aprobar» de cada estudiante)</span></li>`);
  if (P.cor) it.push(`<li>${pl(P.cor, 'solicitud de corrección de calificaciones', 'solicitudes de corrección de calificaciones')} <button class="linkbtn" type="button" onclick="go('notas')">Ver en Calificaciones</button></li>`);
  if (P.com) it.push(`<li>${pl(P.com, 'comunicado de un docente espera', 'comunicados de docentes esperan')} aprobación <button class="linkbtn" type="button" onclick="go('comunicados')">Ir a Comunicados</button></li>`);
  if (P.acu?.length) it.push(`<li>${pl(P.acu.length, 'acuerdo de pago espera', 'acuerdos de pago esperan')} su visto bueno: ${P.acu.map(a => `<button class="linkbtn" type="button" onclick="abrirCuenta('${a.estudiante_id}')">${esc(est(a.estudiante_id) ? nom(est(a.estudiante_id)) : 'estudiante')}</button>`).join(', ')}</li>`);
  if (P.exc) it.push(`<li>${pl(P.exc, 'excusa por revisar', 'excusas por revisar')} <button class="linkbtn" type="button" onclick="go('excusas')">Ir a Excusas</button></li>`);
  const doc = isDoc() ? `${P.clases?.length ? `<section class="panel"><h2>Clases de hoy</h2><ul class="list">${P.clases.map(h => `<li>${h.hora ? esc(h.hora) + ' · ' : ''}${esc(nomAsig(h.asignatura_id))} · ${esc(grupo(h.grupo_id)?.nombre || '')}</li>`).join('')}</ul></section>` : ''}${P.corAt?.length ? `<section class="panel"><h2>Coordinación atendió sus solicitudes</h2><ul class="list">${P.corAt.map(x => `<li>${esc(nomAsig(x.asignatura_id))} · ${esc(grupo(x.grupo_id)?.nombre || '')} · periodo ${x.periodo}: atendida por ${esc(x.atendida_nombre || 'coordinación')} el ${fmtF(x.atendida_en)}</li>`).join('')}</ul></section>` : ''}` : '';
  const sit = P.sit?.length ? `<section class="panel"><h2>Convivencia: situaciones Tipo II y III (últimos 7 días)</h2><ul class="list">${P.sit.map(x => `<li>${fmtF(x.fecha)} · <strong>${esc(est(x.estudiante_id) ? nom(est(x.estudiante_id)) : '')}</strong> · ${esc(x.situacion)} <button class="linkbtn" type="button" onclick="sel.oe='${x.estudiante_id}';go('observador')">Ver observador</button></li>`).join('')}</ul><p class="muted">La Ley 1620 de 2013 pide activar la ruta de atención integral del comité de convivencia.</p></section>` : '';
  return sit + (it.length ? `<section class="panel"><h2>Esperan su aprobación</h2><ul class="list">${it.join('')}</ul></section>` : '') + doc;
}
// v0.46.0: cursos sin asignaturas o dimensiones en el plan de estudios (sin ellas no se pueden crear unidades del campus ni calificar)
function avisoSinPlan() {
  if (!isDir()) return '';
  const l = (S.grupos || []).filter(g => !asigsDe(g).length);
  return l.length ? `<div class="note bloqueo"><strong>${l.length === 1 ? 'Un curso no tiene' : l.length + ' cursos no tienen'} ${l.every(g => g.nivel === 'preescolar') ? 'dimensiones' : 'asignaturas o dimensiones'} en el plan de estudios:</strong> ${l.map(g => esc(g.nombre)).join(', ')}. Sin ellas no se pueden crear unidades del campus ni registrar calificaciones. <button class="btn sm" type="button" onclick="irPtab('plan')">Completar el plan de estudios</button></div>` : '';
}
// v0.29: si por las fechas ya corresponde otro periodo, la rectoría lo ve en el inicio y lo cambia con un clic
function avisoPeriodoInicio() {
  if (!esRector()) return '';
  const h = hoy(), seg = periodos().find(p => p.inicio && p.fin && p.inicio <= h && h <= p.fin);
  return seg && seg.n !== S.k.periodo_actual ? `<div class="note">Según las fechas de los periodos, hoy corresponde el <strong>periodo ${seg.n}</strong>, pero el periodo en curso está en ${S.k.periodo_actual}. <button class="btn sm" type="button" onclick="pasarPeriodo(${seg.n})">Pasar al periodo ${seg.n}</button></div>` : '';
}
async function pasarPeriodo(n) { if (await guardarColegio({ periodo_actual: n }, `Periodo en curso: ${n}`)) render(); }
window.pasarPeriodo = pasarPeriodo;
async function guardarPeriodos() {
  if (+$('#nPer').value !== periodos().length && !(await confirmar(`Va a cambiar el número de periodos de ${periodos().length} a ${$('#nPer').value}. Esto cambia el boletín y los promedios del año; las calificaciones ya registradas de periodos que desaparezcan dejarán de contar. ¿Continuar?`, 'Sí, cambiar periodos'))) return;
  const n = +$('#nPer').value, pw = Array.from({ length: n }, (_, i) => +$('#pw' + (i + 1)).value || 0);
  const fechas = Array.from({ length: n }, (_, i) => ({ inicio: $('#pi' + (i + 1)).value || '', fin: $('#pf' + (i + 1)).value || '', cierre: $('#pc' + (i + 1)).value || '' }));
  const malP = revisarPeriodos(pw, fechas); if (malP) return toast(malP);
  const antes = fechas.map((f, i) => f.cierre && f.fin && f.cierre < f.fin ? i + 1 : 0).filter(Boolean);
  if (antes.length && !(await confirmar(`El cierre de calificaciones ${antes.length === 1 ? 'del periodo ' + antes[0] + ' es' : 'de los periodos ' + antes.join(', ') + ' es'} anterior a la terminación del periodo: después de esa fecha los docentes ya no podrán calificar, aunque el periodo siga. ¿Guardar así?`, 'Sí, guardar así'))) return;
  // v0.30: cuestionarios y tareas calificables que cierran después del nuevo cierre de calificaciones
  const tarde = [];
  for (let i = 0; i < n; i++) {
    const c = fechas[i].cierre; if (!c) continue;
    const un = await q(db.from('campus_unidades').select('id').eq('colegio_id', ctx.colegio_id).eq('anio', S.k.anio).eq('periodo', i + 1)).catch(() => []);
    if (!un.length) continue;
    const its = await q(db.from('campus_items').select('titulo,fecha').in('unidad_id', un.map(u => u.id)).eq('calificable', true).gt('fecha', c + 'T23:59:59-05:00')).catch(() => []);
    its.forEach(x => tarde.push(`P${i + 1}: «${x.titulo}» cierra el ${fmtF(x.fecha.slice(0, 10))}`));
  }
  if (tarde.length && !(await confirmar(`Estas actividades del campus cierran después del cierre de calificaciones de su periodo, y su nota no alcanzaría a salir en el boletín:\n${tarde.slice(0, 8).join('\n')}${tarde.length > 8 ? `\n… y ${tarde.length - 8} más` : ''}\n\nPida a los docentes cambiar esas fechas. ¿Guardar los periodos de todas formas?`, 'Sí, guardar'))) return;
  const mxp = Math.round(+$('#mxP').value); if (!(mxp >= 1)) return toast('Las asignaturas en bajo para no promover deben ser 1 o más');
  const es = escala(), mins = es.map((s, i) => Math.round(+$('#es' + i).value));
  if (mins[0] !== 0) return toast(`La escala va de 0 a 100: ${es[0].d} debe empezar en 0`);
  const malE = mins.findIndex((m, i) => i && m <= mins[i - 1]); if (malE > 0) return toast(`${es[malE].d} (desde ${mins[malE]}) debe empezar más arriba que ${es[malE - 1].d} (desde ${mins[malE - 1]})`);
  if (mins[mins.length - 1] > 100) return toast(`${es[es.length - 1].d} debe empezar en 100 o menos: la escala va de 0 a 100`);
  await guardarColegio({
    periodos: pw.map((peso, i) => ({ n: i + 1, peso, ...fechas[i] })), periodo_actual: Math.min(+$('#pAct').value || 1, n), max_perdidas: mxp,
    escala: es.map((s, i) => ({ d: s.d, min: mins[i], max: i < es.length - 1 ? mins[i + 1] - 1 : 100 })),
  }, `Periodos y escala guardados: ${pl(n, 'periodo', 'periodos')} (${pw.map((x, i) => `P${i + 1} ${x}%`).join(', ')}), periodo en curso ${Math.min(+$('#pAct').value || 1, n)}`);
}
function paramGrupos() {
  return `<div class="panel"><div class="head" style="margin-bottom:10px"><h2 style="margin:0">Cursos</h2><button class="btn sm" type="button" onclick="formGrupo()">Nuevo curso</button></div>
      ${S.grupos.length ? `<div class="tbl fija-der"><table><thead><tr><th>Curso</th><th>Grado</th><th>Nivel</th><th>Director(a)</th><th>Estudiantes</th><th></th></tr></thead><tbody>${S.grupos.map(g => `<tr><td><strong>${esc(g.nombre)}</strong></td><td>${gradoTxt(g.grado)}${esCiclo(g) && g.periodos?.length ? `<br><span class="muted">${semTxt(g)}</span>` : ''}</td><td>${NIVELES[g.nivel]}</td><td>${esc(g.director_nombre || '—')}</td><td>${estsDe(g.id).length}</td><td style="white-space:nowrap"><button class="btn ghost sm" type="button" onclick="formGrupo('${g.id}')">Editar</button> ${puede('matricula') && estsDe(g.id).length ? `<button class="btn ghost sm" type="button" onclick="formMoverCurso('${g.id}')">Pasar estudiantes a otro curso</button> ` : ''}<button class="btn ghost sm" type="button" onclick="borrarGrupo('${g.id}')">Eliminar</button></td></tr>`).join('')}</tbody></table></div>` : '<p class="muted">Aún no hay cursos.</p>'}</div>`;
}

// v0.29: cambio de curso en lote (p. ej. dividir SEXTO A en dos cursos)
function formMoverCurso(gid) {
  const g = grupo(gid), es = estsDe(gid), otros = S.grupos.filter(x => x.id !== gid && x.grado === g.grado).concat(S.grupos.filter(x => x.id !== gid && x.grado !== g.grado));
  if (!otros.length) return toast('Cree primero el otro curso (botón «Nuevo curso»)');
  openModal(`Pasar estudiantes de ${g.nombre}`, `<label class="field"><span>Curso de destino</span><select id="mvDest">${otros.map(x => opt(x.id, `${x.nombre}${x.grado !== g.grado ? ' (otro grado)' : ''}`)).join('')}</select></label>
    <p style="margin-top:10px"><label class="chk"><input type="checkbox" onchange="document.querySelectorAll('.mvE').forEach(x=>x.checked=this.checked)"> Marcar todos</label>
      <button class="linkbtn" type="button" onclick="document.querySelectorAll('.mvE').forEach((x,i)=>x.checked=i>=Math.ceil(${es.length}/2))">Marcar la segunda mitad de la lista</button></p>
    <ul class="list" style="max-height:340px;overflow:auto">${es.map(e => `<li><label class="chk"><input type="checkbox" class="mvE" value="${e.id}"> ${esc(e.apellidos)} ${esc(e.nombres)} <span class="muted">${esc(e.tipo_doc)} ${esc(e.doc)}</span></label></li>`).join('')}</ul>
    <div class="modal-foot"><button class="btn ghost" type="button" onclick="closeModal()">Cancelar</button><button class="btn" type="button" id="mvBtn" onclick="moverCurso('${gid}')">Pasar a los marcados</button></div>`);
}
async function moverCurso(gid) {
  const ids = [...document.querySelectorAll('.mvE:checked')].map(x => x.value), dest = $('#mvDest').value;
  if (!ids.length) return toast('Marque los estudiantes');
  if (!(await confirmar(`¿Pasar ${pl(ids.length, 'estudiante', 'estudiantes')} de ${grupo(gid).nombre} a ${grupo(dest).nombre}? Sus calificaciones de este año siguen con cada estudiante.`, 'Sí, pasar'))) return;
  const r = await busy('#mvBtn', () => guard(async () => { for (const part of chunks(ids, 100)) await q(db.from('estudiantes').update({ grupo_id: dest }).in('id', part).select('id')); return true; }, `${pl(ids.length, 'estudiante pasado', 'estudiantes pasados')} a ${grupo(dest).nombre}`));
  if (r) { ids.forEach(id => { const e = est(id); if (e) e.grupo_id = dest; }); S.loadedG?.delete?.(gid); S.loadedG?.delete?.(dest); closeModal(); render(); }
}
Object.assign(window, { formMoverCurso, moverCurso });
/* ---------- Costos del año ---------- */
const TIPOS_COSTO = { matricula: 'Matrícula', pension: 'Pensión', seguro: 'Seguro', carnet: 'Carnet', otro: 'Otro' };
const MESES = ['', 'Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
function panelMediosPago() {
  const k = S.k, ro = !puede('costos');
  const chk = (id, l, v) => `<label class="chk"><input type="checkbox" id="${id}" ${v ? 'checked' : ''} ${ro ? 'disabled' : ''}> ${l}</label>`;
  return `<div class="panel"><h2>Cómo pueden pagar las familias</h2><p class="muted">Marque los medios que recibe el colegio. Las familias solo ven los que estén marcados, en su estado de cuenta. En todos los casos el acceso de la familia se habilita solo cuando el pago queda registrado.</p>
    <div class="formgrid">
      <div class="field full">${chk('mpEf', '<strong>Efectivo en la caja del colegio</strong>: la tesorería registra el pago y entrega el recibo.', k.pago_efectivo)}</div>
      ${fIn('mpEfTxt', 'Lugar y horario de la caja', k.pago_efectivo_texto || '', `placeholder="Ejemplo: Tesorería, lunes a viernes de 7:00 a. m. a 12:00 m." ${ro ? 'disabled' : ''}`)}
      <div class="field full">${chk('mpLl', '<strong>Llave Bre-B</strong>: la familia paga, oprime "Ya pagué" y sube el comprobante; la tesorería confirma que el dinero llegó.', k.pago_llave)}</div>
      ${fIn('mpLlV', 'Llave Bre-B (número, celular o correo)', k.pago_llave_valor || '', ro ? 'disabled' : '')}${fIn('mpLlT', 'Titular', k.pago_llave_titular || k.nombre, ro ? 'disabled' : '')}
      <div class="field full">${chk('mpBo', `<strong>Bold (tarjeta, PSE, Nequi)</strong>: pago en línea. ${k.pago_bold_auto ? 'El Bold del colegio está conectado: el pago se registra solo.' : 'Conecte el Bold del colegio (abajo) para que el pago se registre solo; mientras tanto puede usar un enlace de pago y la familia envía el comprobante.'}`, k.pago_bold)}</div>
      ${k.pago_bold_auto ? '' : fIn('mpBoU', 'Enlace de pago de Bold del colegio (opcional si conecta las llaves)', k.pago_bold_url || '', `placeholder="https://" ${ro ? 'disabled' : ''}`)}
      <div class="field full" style="margin-top:6px">${chk('mpRes', '<strong>Familias con pagos pendientes:</strong> mientras tengan cuotas sin pagar, solo ven el inicio, los comunicados y el estado de cuenta para ponerse al día.', k.restringir_morosos)}
        ${chk('mpResE', 'También el estudiante queda sin acceso (si lo desmarca, el estudiante sigue entrando a su campus y a sus clases; solo la familia queda limitada).', k.restringir_estudiante !== false)}</div>
    </div>
    ${ro ? '<p class="muted">Los cambia quien tenga el permiso "Costos y medios de pago".</p>' : '<div class="toolbar guardar-fijo"><button class="btn" type="button" onclick="guardarMediosPago()">Guardar medios de pago</button></div>'}</div>${panelBoldColegio()}`;
}
async function guardarMediosPago() {
  const d = { pago_efectivo: $('#mpEf').checked, pago_efectivo_texto: vv('mpEfTxt') || null, pago_llave: $('#mpLl').checked, pago_llave_valor: vv('mpLlV') || null, pago_llave_titular: vv('mpLlT') || null,
    pago_bold: $('#mpBo').checked, pago_bold_url: $('#mpBoU') ? vv('mpBoU') || null : S.k.pago_bold_url, restringir_morosos: $('#mpRes').checked, restringir_estudiante: $('#mpResE').checked };
  if (d.pago_llave && !d.pago_llave_valor) return toast('Escriba la llave o el número de cuenta');
  if (d.pago_bold_url) { const u = normUrl(d.pago_bold_url); if (!u) return toast('Ese enlace de Bold no parece válido. Cópielo tal como se lo da Bold, por ejemplo checkout.bold.co/payment/...'); d.pago_bold_url = u; }
  if (d.pago_bold && !d.pago_bold_url && !S.k.pago_bold_auto) return toast('Pegue el enlace de pago que le da Bold o conecte el Bold del colegio');
  if (!d.pago_efectivo && !d.pago_llave && !d.pago_bold) return toast('Marque al menos un medio de pago');
  await guardarCobros(d, 'Medios de pago guardados');
}
function paramCostos() {
  const c = costos || {};
  const gradosUsados = [...new Set(S.grupos.map(g => g.grado))].sort((a, b) => a - b);
  const ed = puede('costos'), rr = ed;
  const ac = anioCos();
  return (ed ? '' : '<div class="note">Puede consultar los costos. Los cambia quien tenga el permiso "Costos y medios de pago" (Parametrización › Permisos).</div>') +
    `<div class="toolbar"><label class="field"><span>Año de los costos</span><select onchange="cambiarAnioCostos(this.value)">${[S.k.anio, S.k.anio + 1].map(a => opt(a, a === S.k.anio ? `${a} (año en curso)` : `${a} (año siguiente: matrícula en línea)`, ac)).join('')}</select></label></div>` +
    (ac > S.k.anio ? `<div class="note">Está viendo los costos de <strong>${ac}</strong>. Con ellos se arma el contrato de la matrícula en línea ${ac}. Al cerrar el año ${S.k.anio}, estos costos se conservan.</div>` : '') + `<div class="panel"><h2>Resolución de costos ${ac}</h2><p class="muted">Tarifas autorizadas por la Secretaría de Educación para el año lectivo.</p>
    <div class="formgrid">${fIn('cRes', 'Número de resolución (solo el número, ej.: 2310 de 2025)', c.resolucion, 'placeholder="2310 de 2025"')}${fIn('cFec', 'Fecha de la resolución', c.fecha_resolucion, 'type="date"')}${fIn('cEnt', 'Entidad que la expide', c.entidad || 'Secretaría de Educación')}${fTa('cObs', 'Observaciones', c.observaciones)}</div>
    ${ed ? '<div class="toolbar guardar-fijo"><button class="btn" type="button" onclick="guardarResolucion()">Guardar resolución</button></div>' : ''}</div>
  ${panelMediosPago()}
  ${panelDocPrecios()}
  ${panelContrato()}
  <div class="panel"><h2>Día límite de pago</h2><p class="muted">Cada cuota mensual se considera vencida después de este día de su mes.</p>
    <div class="toolbar"><label class="field"><span>Pagar hasta el día</span><select id="cDia" ${rr ? '' : 'disabled'}>${Array.from({ length: 28 }, (_, i) => opt(i + 1, i + 1, S.k.dia_limite_pago || 5)).join('')}</select></label>
    ${rr ? '<button class="btn" type="button" onclick="guardarDiaLimite()">Guardar</button>' : '<span class="muted">Sin permiso para cambiarlo.</span>'}</div></div>
  <div class="panel"><div class="head" style="margin-bottom:10px"><div><h2 style="margin:0">Conceptos de cobro ${ac}</h2><p class="muted" style="margin:4px 0 0">Los cobros mensuales se generan solo en los meses marcados. Si un grado tiene tarifa distinta, escríbala en "Valor por grado".</p></div>${ed ? '<button class="btn sm" type="button" onclick="formConcepto()">Nuevo concepto</button>' : ''}</div>
    ${conceptos.length ? `<div class="tbl fija-der"><table><thead><tr><th>Concepto</th><th>Tipo</th><th>Cobro</th><th>Valor</th><th>Por grado</th><th>Estado</th><th></th></tr></thead><tbody>
    ${conceptos.map(x => `<tr class="${x.activo ? '' : 'dim'}"><td><strong>${esc(x.nombre)}</strong></td><td>${TIPOS_COSTO[x.tipo]}</td><td>${x.periodicidad === 'mensual' ? `Mensual: ${x.meses.map(m => MESES[m].slice(0, 3)).join(', ')} (${x.meses.length} cuotas)` : `Único en ${MESES[x.mes_cobro]}`}</td><td>${cop(x.valor)}${x.valor_subsidio != null ? `<br><span class="muted" style="font-size:.85rem">Con subsidio: ${cop(x.valor_subsidio)}</span>` : ''}${x.cambio_nombre ? `<br><span class="muted" style="font-size:.8rem">Cambió: ${esc(x.cambio_nombre)}, ${fmtF(x.cambio_en)}</span>` : ''}</td>
      <td>${Object.keys(x.valores_grado || {}).length ? Object.entries(x.valores_grado).map(([g, v]) => `${gradoTxt(+g)}: ${cop(v)}`).join('<br>') : '<span class="muted">Igual para todos</span>'}</td><td>${x.activo ? 'Activo' : 'Inactivo'}</td>
      <td style="white-space:nowrap">${ed ? `<button class="btn ghost sm" type="button" onclick="formConcepto('${x.id}')">Editar</button>` : ''}</td></tr>`).join('')}</tbody></table></div>` : '<p class="muted">Aún no hay conceptos para este año.</p>'}
    ${gradosUsados.length ? '' : '<p class="muted">Cree primero los cursos para poder fijar valores por grado.</p>'}</div>`;
}
// Día límite y medios de pago: los cambia quien tenga el permiso "costos" (función colegio_cobros en la base)
async function guardarCobros(d, okMsg) {
  const r = await guard(() => q(db.rpc('colegio_cobros', { p_colegio: S.k.id, p_datos: d })), okMsg);
  if (r) { S.k = { ...S.k, ...r }; render(); }
  return r;
}
async function guardarDiaLimite() { await guardarCobros({ dia_limite_pago: +$('#cDia').value }, 'Día límite guardado'); }
async function guardarResolucion() {
  const d = { colegio_id: ctx.colegio_id, anio: anioCos(), resolucion: vv('cRes'), fecha_resolucion: vv('cFec') || null, entidad: vv('cEnt'), observaciones: vv('cObs') };
  const r = await guard(() => q(db.from('costos_anio').upsert(d, { onConflict: 'colegio_id,anio' }).select().single()), 'Resolución guardada');
  if (r) costos = r;
}
function formConcepto(id) {
  const x = id ? conceptos.find(c => c.id === id) : { nombre: '', tipo: 'otro', periodicidad: 'unico', valor: 0, valores_grado: {}, mes_cobro: 2, meses: [2, 3, 4, 5, 6, 7, 8, 9, 10, 11], activo: true };
  const grados = GRADOS_TODOS_FN();
  openModal(id ? 'Editar concepto' : 'Nuevo concepto', `<div class="formgrid">
    ${fIn('kNom', 'Nombre', x.nombre)}
    <label class="field"><span>Tipo</span><select id="kTipo">${Object.entries(TIPOS_COSTO).map(([v, l]) => opt(v, l, x.tipo)).join('')}</select></label>
    <label class="field"><span>Se cobra</span><select id="kPer" onchange="document.getElementById('kMeses').hidden=this.value!=='mensual';document.getElementById('kMesU').hidden=this.value==='mensual'">${opt('unico', 'Una sola vez', x.periodicidad)}${opt('mensual', 'Cada mes (cuotas)', x.periodicidad)}</select></label>
    ${fIn('kVal', 'Valor general', x.valor, DIN)}
    ${fIn('kSub', 'Valor con subsidio (opcional; matrícula y pensión)', x.valor_subsidio ?? '', DIN)}
    <label class="field" id="kMesU" ${x.periodicidad === 'mensual' ? 'hidden' : ''}><span>Mes en que se cobra (este cobro único vence ese mes)</span><select id="kMes">${MESES.slice(1).map((m, i) => opt(i + 1, m, x.mes_cobro)).join('')}</select></label>
    <label class="field chk"><input id="kAct" type="checkbox" ${x.activo ? 'checked' : ''}> Activo <span class="muted">(desmárquelo para dejar de cobrarlo este año sin borrar lo ya pagado)</span></label></div>
    <div id="kMeses" ${x.periodicidad === 'mensual' ? '' : 'hidden'}><h3 style="margin-top:12px">Meses en que se cobra</h3><div class="toolbar">${MESES.slice(1).map((m, i) => `<label class="chk"><input type="checkbox" class="kMesChk" value="${i + 1}" ${x.meses.includes(i + 1) ? 'checked' : ''}> ${m.slice(0, 3)}</label>`).join('')}</div></div>
    ${grados.length ? `<h3 style="margin-top:12px">Valor por grado (opcional)</h3><p class="muted">Déjelo vacío para usar el valor general.</p>${(() => { const cg = g => `<label class="field"><span>${gradoEtq(g)}</span><input ${DIN} class="kGr" data-g="${g}" value="${x.valores_grado?.[g] ?? ''}"></label>`, si = grados.filter(conCurso), no = grados.filter(g => !conCurso(g));
      return `<div class="formgrid">${si.map(cg).join('')}</div>${no.length ? `<details style="margin-top:8px"${no.some(g => x.valores_grado?.[g] != null) ? ' open' : ''}><summary class="muted">Grados que el colegio aún no tiene (${no.length})</summary><div class="formgrid">${no.map(cg).join('')}</div></details>` : ''}`; })()}` : ''}
    <div class="modal-foot"><button class="btn ghost" type="button" onclick="closeModal()">Cancelar</button><button class="btn" type="button" onclick="guardarConcepto('${id || ''}')">Guardar</button></div>`);
}
async function guardarConcepto(id) { if (dinMalEn()) return;
  const vg = {}; document.querySelectorAll('.kGr').forEach(i => { if (dinV(i) !== '') vg[i.dataset.g] = +dinV(i); });
  const d = { nombre: vv('kNom'), tipo: vv('kTipo'), periodicidad: vv('kPer'), valor: +vv('kVal') || 0, valores_grado: vg, valor_subsidio: vv('kSub') === '' || vv('kSub') == null || !['matricula', 'pension'].includes(vv('kTipo')) ? null : +vv('kSub'), mes_cobro: +vv('kMes') || 2,
    meses: [...document.querySelectorAll('.kMesChk:checked')].map(i => +i.value), activo: vv('kAct') };
  if (!d.nombre) return toast('Escriba el nombre del concepto');
  if (vv('kVal') === '' && !Object.keys(vg).length) return toast('Escriba el valor del concepto (si es gratis, escriba 0)');
  // v0.34: valores fuera de lo normal (un cero de más) se confirman; más de $100.000.000 no se acepta
  const vMax = Math.max(d.valor, ...Object.values(vg));
  if (vMax > 100000000) return toast('Ese valor es demasiado alto para un cobro escolar (máximo $100.000.000). Revise los ceros');
  if (vMax > 10000000 && !(await confirmar(`El valor ${cop(vMax)} es muy alto para un cobro escolar. ¿Lo escribió bien?`, 'Sí, es correcto'))) return;
  // v0.31: cambiar el valor recalcula lo que deben todas las familias: se avisa
  const old = id ? conceptos.find(c => c.id === id) : null;
  if (old && +old.valor > 0 && (+old.valor !== d.valor || JSON.stringify(old.valores_grado || {}) !== JSON.stringify(vg)) && !(await confirmar(`Cambiar el valor de «${old.nombre}» cambia lo que deben todas las familias en los meses que aún no han pagado (lo ya pagado no cambia). ¿Continuar?`, 'Sí, cambiar'))) return;
  if (d.periodicidad === 'mensual' && !d.meses.length) return toast('Marque al menos un mes de cobro');
  const r = await guard(() => id ? uno(db.from('conceptos').update(d).eq('id', id).select().single())
    : q(db.from('conceptos').insert({ ...d, colegio_id: ctx.colegio_id, anio: anioCos(), orden: conceptos.length + 1 }).select().single()), 'Concepto guardado');
  if (r) { await cargarCostos(); closeModal(); render(); }
}

/* ---------- Cierre de año y promoción ---------- */
let cierre = [];
async function prepCierre() {
  const gs = S.grupos.slice(); for (let i = 0; i < gs.length; i += 6) await Promise.all(gs.slice(i, i + 6).map(g => cargarGrupo(g.id)));   // v0.33: en paralelo (colegios grandes)
  cierre = S.ests.filter(e => e.estado === 'Activo' && !e.control).map(e => {
    const g = grupo(e.grupo_id);
    // v0.23: en ciclos, CLEI 4 pasa al CLEI 5 del primer semestre; CLEI 5 del segundo semestre pasa al CLEI 6 del primer semestre
    const sinT0 = t => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase();
    const sig = S.grupos.filter(x => x.grado === (g?.grado ?? 0) + 1).sort((a, b) => (b.periodos?.includes(1) ? 1 : 0) - (a.periodos?.includes(1) ? 1 : 0)
      || (sinT0(b.nombre).startsWith(sinT0(gradoTxt(b.grado))) ? 1 : 0) - (sinT0(a.nombre).startsWith(sinT0(gradoTxt(a.grado))) ? 1 : 0) || a.nombre.localeCompare(b.nombre, 'es'));
    // v0.22: el último grado que ofrece el colegio (Quinto en un colegio de primaria, Transición en un jardín) termina el nivel y egresa
    const mismoTramo = S.grupos.filter(x => esCiclo(x) === esCiclo(g));
    const ultimo = g && g.grado === Math.max(...mismoTramo.map(x => x.grado)) && !sig.length;
    const res = g?.grado === 11 || g?.grado === 26 || ultimo ? (g?.nivel !== 'preescolar' && perdidas(e.id).length >= S.k.max_perdidas ? 'No promovido' : 'Graduado')
      : (g?.nivel !== 'preescolar' && perdidas(e.id).length >= S.k.max_perdidas ? 'No promovido' : 'Promovido');
    return { id: e.id, resultado: res, destino: res === 'Promovido' ? (sig[0]?.id || '') : res === 'No promovido' ? e.grupo_id : '' };
  });
}
function paramCierre() {
  if (!esRector()) return '<div class="panel">Solo el rector o la rectora pueden cerrar el año lectivo.</div>';
  const porG = S.grupos.map(g => ({ g, es: estsDe(g.id) })).filter(x => x.es.length);
  const sinCurso = sinCursoSiguiente();
  return cierreSemestreHTML() + (sinCurso.length ? `<div class="note bloqueo"><strong>Hay ${sinCurso.length} estudiante(s) promovido(s) sin curso del grado siguiente</strong> (${[...new Set(sinCurso.map(c => grupo(est(c.id)?.grupo_id)?.nombre))].map(esc).join(', ')}). Si cierra así, seguirían en el mismo curso. Cree primero el curso del grado siguiente en <button class="linkbtn" type="button" onclick="irPtab('grupos')">Cursos</button> o elija el curso de destino en la tabla.</div>` : '') + `<div class="note">Al cerrar el año ${S.k.anio}: cada estudiante queda en su nuevo curso, el sistema guarda su resultado en el historial, el año pasa a ${S.k.anio + 1} y se copian los costos como punto de partida. Esta acción no se puede deshacer. Revise la propuesta: el sistema sugiere "No promovido" cuando hay ${S.k.max_perdidas} o más asignaturas en bajo.</div>
  ${(() => { const inc = cierre.filter(c => faltaAnio(c.id).incompleto).length, ab = periodos().filter(p => !perPublicado(null, p.n)); return inc || ab.length ? `<div class="note bloqueo"><strong>Atención antes de cerrar:</strong> ${ab.length ? `${ab.length === 1 ? 'el periodo ' + ab[0].n + ' aún no ha cerrado' : 'los periodos ' + ab.map(p => p.n).join(', ') + ' aún no han cerrado'}. ` : ''}${inc ? `${inc} ${inc === 1 ? 'estudiante no tiene' : 'estudiantes no tienen'} todas sus calificaciones (columna «Notas»): su resultado propuesto no es confiable. Revíselo antes de cerrar.` : ''}</div>` : ''; })()}
  ${porG.map(({ g, es }) => `<div class="panel"><h2>${esc(g.nombre)}</h2><div class="tbl"><table><thead><tr><th>Estudiante</th><th>En bajo</th><th>Notas</th><th>Resultado</th><th>Curso ${S.k.anio + 1}</th></tr></thead><tbody>
    ${es.map(e => { const c = cierre.find(x => x.id === e.id) || { resultado: 'Promovido', destino: '' }, fa = faltaAnio(e.id); return `<tr><td>${esc(e.apellidos)} ${esc(e.nombres)}</td><td>${perdidas(e.id).length}</td><td>${fa.incompleto ? `<span class="tag t3">${perG(g).map(p => [p.n, asigsDe(g).filter(a => nota(e.id, a.id, p.n) == null).length]).filter(x => x[1]).map(([n, c]) => c === asigsDe(g).length ? `P${n}: sin notas` : `P${n}: faltan ${c}`).join(' · ')}</span>${fa.perSin.length === perG(g).length ? ' <strong class="muted">No tiene ninguna calificación: revise antes de promover</strong>' : ''}` : g.nivel === 'preescolar' ? '<span class="muted">Cualitativa</span>' : '<span class="tag ok-t">Completas</span>'}</td>
      <td><select onchange="setCierre('${e.id}','resultado',this.value)">${['Promovido', 'No promovido', 'Graduado'].map(r => opt(r, r === 'Graduado' ? (g.grado === 11 || g.grado === 26 ? 'Graduado (bachiller)' : 'Termina el nivel y egresa') : r, c.resultado)).join('')}</select></td>
      <td>${c.resultado === 'Graduado' ? '<span class="muted">Egresa</span>' : `<select onchange="setCierre('${e.id}','destino',this.value)"><option value="">Mismo curso</option>${S.grupos.map(x => opt(x.id, x.nombre, c.destino)).join('')}</select>`}</td></tr>`; }).join('')}
  </tbody></table></div></div>`).join('')}
  ${porG.length ? `<div class="toolbar"><button class="btn warn" type="button" onclick="confirmarCierre()">Cerrar el año ${S.k.anio}</button></div>` : '<div class="panel empty">No hay estudiantes activos.</div>'}`;
}
function setCierre(id, k, v) { const c = cierre.find(x => x.id === id); if (!c) return; c[k] = v; render(); }
// Promovidos que quedarían en el mismo curso porque no existe el curso del grado siguiente
function sinCursoSiguiente() { return cierre.filter(c => c.resultado === 'Promovido' && (!c.destino || c.destino === est(c.id)?.grupo_id)); }
async function confirmarCierre() {
  // v0.34: una sola ventana con todos los avisos (antes eran hasta cuatro seguidas); con avisos hay que escribir CERRAR
  const n = cierre.length, hoyD = new Date(), av = [];
  if (hoyD.getFullYear() === S.k.anio && hoyD.getMonth() < 11) av.push(`El año lectivo ${S.k.anio} termina el 31 de diciembre y aún no estamos en diciembre.`);
  const sc = sinCursoSiguiente().length;
  if (sc) av.push(`${sc} estudiante(s) promovido(s) quedarían en el mismo curso porque no hay curso del grado siguiente.`);
  const inc = cierre.filter(c => faltaAnio(c.id).incompleto).length, ab = periodos().filter(p => !perPublicado(null, p.n));
  if (ab.length) av.push(`Hay ${ab.length === 1 ? 'un periodo que aún no ha cerrado' : ab.length + ' periodos que aún no han cerrado'} (${ab.map(p => 'P' + p.n).join(', ')}).`);
  if (inc) av.push(`${inc} de ${n} estudiantes no tienen todas sus calificaciones, y aun así quedarían promovidos, no promovidos o graduados según la propuesta.`);
  const exP = await opc(q(db.from('excusas').select('id').eq('colegio_id', ctx.colegio_id).eq('estado', 'Pendiente')), 'las excusas pendientes');   // v0.33
  const coP = await opc(q(db.from('correcciones').select('id').eq('colegio_id', ctx.colegio_id).eq('estado', 'Pendiente')), 'las correcciones pendientes');
  const pend = [exP.length ? pl(exP.length, 'excusa sin revisar', 'excusas sin revisar') : '', coP.length ? pl(coP.length, 'solicitud de corrección de calificaciones sin atender', 'solicitudes de corrección de calificaciones sin atender') : ''].filter(Boolean);
  if (pend.length) av.push(`Quedan pendientes: ${pend.join(' y ')}. Después del cierre ya no afectan el año ${S.k.anio}.`);
  const fin = `Se cerrará el año ${S.k.anio} para ${pl(n, 'estudiante', 'estudiantes')} y el colegio pasará al año ${S.k.anio + 1}. Esta acción no se puede deshacer.`;
  if (av.length ? !await confirmarEscribiendo(`Antes de cerrar, revise:\n• ${av.join('\n• ')}\n\n${fin}`, 'CERRAR', 'Sí, cerrar el año') : !await confirmar(fin, 'Sí, cerrar el año')) return;
  const dec = cierre.map(c => ({ estudiante_id: c.id, resultado: c.resultado, grupo_destino: c.destino || '' }));
  const r = await guard(() => q(db.rpc('cerrar_anio', { p_colegio: ctx.colegio_id, p_decisiones: dec })));
  if (r) { sel.ptab = 'inst'; cierre = []; try { sessionStorage.setItem('genesis:ir', 'inicio'); } catch {} toast(`Año cerrado. Bienvenido al año ${r.nuevo_anio}`); await entrarContexto(ctx.id); }
}

const GRADOS = { '-2': 'Prejardín', '-1': 'Jardín', '0': 'Transición', 1: 'Primero', 2: 'Segundo', 3: 'Tercero', 4: 'Cuarto', 5: 'Quinto', 6: 'Sexto', 7: 'Séptimo', 8: 'Octavo', 9: 'Noveno', 10: 'Décimo', 11: 'Undécimo',
  // v0.23: bachillerato por ciclos (Decreto 3011 de 1997); grado 20 + ciclo, como los códigos de ciclos del SIMAT
  23: 'CLEI 3 (6.º y 7.º)', 24: 'CLEI 4 (8.º y 9.º)', 25: 'CLEI 5 (10.º)', 26: 'CLEI 6 (11.º)' };
const gradoTxt = g => GRADOS[g] ?? g;
// Revisión 20 oct: en las listas de grados aparecen todos (de prejardín a undécimo); los que aún no tienen curso se marcan
const GRADOS_BASE = [-2, -1, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
// los ciclos aparecen en las listas solo si el colegio tiene cursos de ciclos
const GRADOS_TODOS_FN = () => [...GRADOS_BASE, ...[23, 24, 25, 26].filter(g => S.grupos.some(x => x.grado === g))];
const conCurso = g => S.grupos.some(x => x.grado === g);
const gradoEtq = g => `${esc(gradoTxt(g))}${conCurso(g) ? '' : ' <span class="muted">(sin curso)</span>'}`;
const nivelDe = g => g >= 21 ? 'ciclos' : g <= 0 ? 'preescolar' : g <= 5 ? 'primaria' : g <= 9 ? 'secundaria' : 'media';
const esCiclo = g => g?.nivel === 'ciclos';
const semTxt = g => esCiclo(g) && g.periodos?.length ? (g.periodos.includes(1) ? 'primer semestre (periodos 1 y 2)' : 'segundo semestre (periodos 3 y 4)') : '';
// Listas preestablecidas: dimensiones de preescolar y áreas obligatorias de la Ley 115 de 1994 (art. 23 y 31)
const PRESET_ASIG = {
  preescolar: ['Dimensión comunicativa', 'Dimensión cognitiva', 'Dimensión corporal', 'Dimensión socioafectiva', 'Dimensión estética', 'Dimensión ética', 'Dimensión espiritual'],
  primaria: ['Ciencias naturales y educación ambiental', 'Ciencias sociales', 'Educación artística y cultural', 'Educación ética y en valores humanos', 'Educación física, recreación y deportes', 'Educación religiosa', 'Lengua castellana', 'Inglés', 'Matemáticas', 'Tecnología e informática'],
};
PRESET_ASIG.secundaria = PRESET_ASIG.primaria;
PRESET_ASIG.media = [...PRESET_ASIG.primaria, 'Química', 'Física', 'Filosofía', 'Ciencias económicas y políticas'];
PRESET_ASIG.ciclos = PRESET_ASIG.media;
const GRADOS_NIVEL = { preescolar: [-2, -1, 0], primaria: [1, 2, 3, 4, 5], secundaria: [6, 7, 8, 9], media: [10, 11], ciclos: [23, 24, 25, 26] };
const gradosTxt = a => a.grados?.length ? a.grados.slice().sort((x, y) => x - y).map(gradoTxt).join(', ') : 'Todos los grados del nivel';
function planHTML(n) {
  const as = S.asigs.filter(a => a.nivel === n).sort((a, b) => a.orden - b.orden), tipo = n === 'preescolar' ? 'dimensión' : 'asignatura';
  const ya = new Set(as.map(a => a.nombre.toLowerCase()));
  return `<div class="tbl fija-der"><table><thead><tr><th>Nombre</th><th>Horas por semana</th><th>Grados</th><th title="Orden en que aparece en boletines, planillas y certificados">Posición en el boletín</th><th></th></tr></thead><tbody>
    ${as.map((a, i) => `<tr><td><input value="${esc(a.nombre)}" maxlength="80" onchange="editAsig('${a.id}',{nombre:this.value.trim()})"></td><td><input type="number" min="0" max="40" value="${a.ih}" style="width:70px" onchange="editAsig('${a.id}',{ih:+this.value},this)"></td>
      <td><button class="linkbtn" type="button" onclick="formGradosAsig('${a.id}')">${esc(gradosTxt(a))}</button></td><td style="white-space:nowrap"><button class="btn ghost sm" type="button" title="Subir" aria-label="Subir ${esc(a.nombre)}" ${i ? '' : 'disabled'} onclick="moverAsig('${a.id}',-1)">▲</button> <button class="btn ghost sm" type="button" title="Bajar" aria-label="Bajar ${esc(a.nombre)}" ${i < as.length - 1 ? '' : 'disabled'} onclick="moverAsig('${a.id}',1)">▼</button></td><td><button class="btn ghost sm" type="button" onclick="borrarAsig('${a.id}')">Eliminar</button></td></tr>`).join('') || `<tr><td colspan="5" class="muted">Aún no hay ${tipo === 'dimensión' ? 'dimensiones' : 'asignaturas'} en este nivel.</td></tr>`}
  </tbody></table></div>
  <p class="muted">Los cambios de la tabla se guardan solos al salir de cada casilla. Con las flechas ▲ ▼ ordena cómo aparecen en boletines, planillas y certificados.</p>
  <div class="panel sub"><h3>Agregar ${tipo}</h3><div class="formgrid">
    <label class="field"><span>Elija de la lista${n === 'preescolar' ? ' (dimensiones del preescolar)' : ' (áreas obligatorias, Ley 115)'}</span><select id="naSel" onchange="document.getElementById('naNom').value=this.value"><option value="">Otra (escríbala abajo)…</option>${PRESET_ASIG[n].filter(x => !ya.has(x.toLowerCase())).map(x => opt(x, x)).join('')}</select></label>
    ${fIn('naNom', 'Nombre', '', 'maxlength="80"')}${fIn('naIh', 'Horas por semana (0 a 40)', 1, 'type="number" min="0" max="40"')}
    <div class="field full"><span>Grados donde se dicta (si no marca ninguno, en todos los del nivel)</span><div class="cuotas">${GRADOS_NIVEL[n].map(g => `<label class="chk"><input type="checkbox" class="naG" value="${g}"> ${gradoTxt(g)}</label>`).join('')}</div></div></div>
    <div class="toolbar" style="margin-top:10px"><button class="btn" type="button" id="naBtn" onclick="nuevaAsig('${n}')">Agregar ${tipo}</button></div></div>`;
}
function planTabs() {
  const n = sel.nivel || 'primaria';
  return `<div class="panel"><h2>Plan de estudios</h2><p class="muted">Asignaturas (o dimensiones en preescolar) por nivel, con sus horas semanales. Puede indicar en qué grados se dicta cada una: por ejemplo, una asignatura solo para Quinto.</p>
    <div class="tabs" role="tablist">${Object.entries(NIVELES).filter(([k]) => k !== 'ciclos' || S.grupos.some(esCiclo) || S.asigs.some(a => a.nivel === 'ciclos')).map(([k, l]) => `<button type="button" role="tab" aria-selected="${n === k}" onclick="sel.nivel='${k}';render()">${l}</button>`).join('')}</div>${planHTML(n)}</div>`;
}
// Avisos de sensatez: nombres que no corresponden al nivel
function rarezaAsig(n, nombre) {
  const t = nombre.toLowerCase();
  if (n === 'preescolar' && /álgebra|algebra|cálculo|calculo|trigonom|física|fisica|química|quimica|filosof|geometría analítica|estadística/.test(t)) return `"${nombre}" no es habitual en preescolar, donde se trabaja por dimensiones del desarrollo.`;
  if ((n === 'secundaria' || n === 'media') && /pre ?escritura|pre ?matem|aprestamiento|dimensión|dimension|pre ?lectura/.test(t)) return `"${nombre}" es propia del preescolar, no de ${NIVELES[n].toLowerCase()}.`;
  if (n === 'primaria' && /cálculo|calculo|trigonom|física nuclear|química orgánica|filosof/.test(t)) return `"${nombre}" no es habitual en primaria.`;
  return '';
}
async function formGradosAsig(id) {
  const a = S.asigs.find(x => x.id === id);
  openModal(`Grados de ${a.nombre}`, `<p class="muted">Marque los grados donde se dicta. Si no marca ninguno, se dicta en todos los grados del nivel.</p>
    <div class="cuotas">${GRADOS_NIVEL[a.nivel].map(g => `<label class="chk"><input type="checkbox" class="gaG" value="${g}" ${a.grados?.includes(g) ? 'checked' : ''}> ${gradoTxt(g)}</label>`).join('')}</div>
    <div class="modal-foot"><button class="btn ghost" type="button" onclick="closeModal()">Cancelar</button><button class="btn" type="button" onclick="guardarGradosAsig('${id}')">Guardar</button></div>`);
}
async function guardarGradosAsig(id) {
  const grados = [...document.querySelectorAll('.gaG:checked')].map(x => +x.value);
  const r = await guard(() => uno(db.from('asignaturas').update({ grados }).eq('id', id).select().single()), 'Grados guardados');
  if (r) { Object.assign(S.asigs.find(a => a.id === id), r); closeModal(); render(); }
}
function docentesSel(g) {
  const ds = (S.miembros || []).filter(m => m.rol === 'docente' && m.activo);
  if (!ds.length) return `<p class="muted full">Para elegir el director(a) de grupo, primero invite a los docentes en <strong>Usuarios y accesos</strong>. Luego lo elige aquí de la lista.</p>`;
  return `<label class="field"><span>Director(a) de grupo</span><select id="gDirM"><option value="">Sin asignar</option>${ds.map(m => opt(m.id, m.nombre, g.director_miembro_id || '')).join('')}</select></label>`;
}
function formGrupo(id) {
  const g = id ? grupo(id) : { nombre: '', grado: 1, director_nombre: '' };
  const fijo = id && esCiclo(g);
  openModal(id ? 'Editar curso' : 'Nuevo curso', `<div class="formgrid">
    ${fijo ? `<div class="field full"><span>Ciclo</span><strong>${esc(gradoTxt(g.grado))}</strong>${g.periodos?.length ? ` · ${semTxt(g)}` : ''}</div>`
      : `<label class="field"><span>Grado o ciclo</span><select id="gGr" onchange="gSemBox.hidden=!(+this.value>=25)">${Object.entries(GRADOS).sort((a, b) => a[0] - b[0]).map(([v, l]) => opt(v, +v >= 21 ? `Ciclos · ${l}` : l, g.grado)).join('')}</select></label>
    <label class="field" id="gSemBox" hidden><span>Semestre del ciclo</span><select id="gSem"><option value="1">Primer semestre (periodos 1 y 2)</option><option value="2">Segundo semestre (periodos 3 y 4)</option></select></label>`}
    <label class="field"><span>Nombre del grupo</span><input id="gNom" value="${esc(g.nombre)}" placeholder="Por ejemplo: Tercero A"></label>
    ${docentesSel(g)}</div>
    <div class="modal-foot"><button class="btn ghost" type="button" onclick="closeModal()">Cancelar</button><button class="btn" type="button" onclick="guardarGrupo('${id || ''}')">Guardar</button></div>`);
}
async function guardarGrupo(id) {
  if (!id && +$('#gGr').value >= 21) return guardarCiclo();
  const grado = id && esCiclo(grupo(id)) ? grupo(id).grado : +$('#gGr').value;
  const dm = $('#gDirM')?.value || null, doc = (S.miembros || []).find(m => m.id === dm);
  const d = { grado, nivel: nivelDe(grado), nombre: $('#gNom').value.trim() || (grado >= 21 ? 'CLEI ' + (grado - 20) : gradoTxt(grado)), director_nombre: doc ? doc.nombre : (id ? grupo(id)?.director_nombre || '' : ''), director_miembro_id: doc ? doc.id : null };
  if (!/[a-záéíóúñ]/i.test(d.nombre)) return toast('Escriba el nombre del curso, por ejemplo Séptimo A');
  // v0.30: si solo escribe la letra o el número del grupo («B», «2»), se completa con el grado: «SEXTO B»
  if (grado < 21 && /^[a-z0-9]{1,2}$/i.test(d.nombre)) d.nombre = `${gradoTxt(grado)} ${d.nombre.toUpperCase()}`;
  // v0.31: el nombre no puede decir otro grado («SEGUNDO B» dentro de Primero)
  const sinT = t => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase();
  if (grado < 21) { const otro = Array.from({ length: 15 }, (_, i) => i - 3).filter(g => g !== grado).map(gradoTxt).filter(t => t && sinT(t) !== sinT(gradoTxt(grado))).find(t => sinT(d.nombre).split(/\s+/)[0] === sinT(t).split(/\s+/)[0]);
    if (otro && !(await confirmar(`El nombre «${d.nombre}» parece de ${otro}, pero el grado elegido es ${gradoTxt(grado)}. ¿Guardarlo así?`, 'Sí, guardar'))) return;
    // v0.33: nombre que no empieza por el grado («1°B», «Prim B», «SEPTIMO B» sin tilde): se propone el nombre normal
    if (!otro && !sinT(d.nombre).startsWith(sinT(gradoTxt(grado)) + ' ') && sinT(d.nombre) !== sinT(gradoTxt(grado))) {
      const letra = (d.nombre.trim().split(/[\s°º.-]+/).pop() || '').toUpperCase(), sug = `${gradoTxt(grado)} ${letra}`.toUpperCase();
      if (/^[A-Z0-9]{1,2}$/.test(letra) && await confirmar(`¿Guardar el curso como «${sug}»? Así queda igual a los demás cursos y el cierre de año lo encuentra solo.`, `Sí, «${sug}»`)) d.nombre = sug;
    }
    else if (sinT(d.nombre).startsWith(sinT(gradoTxt(grado))) && d.nombre.toUpperCase() !== d.nombre.toUpperCase().replace(sinT(gradoTxt(grado)), gradoTxt(grado).toUpperCase())) d.nombre = gradoTxt(grado).toUpperCase() + d.nombre.slice(gradoTxt(grado).length);   // «SEPTIMO B» → «SÉPTIMO B»
  }
  if (S.grupos.some(x => x.id !== id && sinT(x.nombre) === sinT(d.nombre))) return toast(`Ya existe el curso ${S.grupos.find(x => x.id !== id && sinT(x.nombre) === sinT(d.nombre)).nombre}`);
  const r = await guard(() => id ? uno(db.from('grupos').update(d).eq('id', id).select().single()) : q(db.from('grupos').insert({ ...d, colegio_id: ctx.colegio_id }).select().single()), 'Grupo guardado');
  if (!r) return;
  if (id) Object.assign(grupo(id), r); else S.grupos.push(r);
  S.grupos.sort((a, b) => a.grado - b.grado || a.nombre.localeCompare(b.nombre, 'es'));
  closeModal(); render();
}
async function borrarGrupo(id) {
  const g = grupo(id), n = S.ests.filter(e => e.grupo_id === id).length;
  if (n) return toast(`El curso ${g.nombre} tiene ${n} estudiante(s). Trasládelos a otro curso o regístreles el retiro antes de eliminarlo`);
  if (!await confirmarEscribiendo(`Se eliminará el curso ${g.nombre} con su horario, logros, actividades, comunicados y contenidos del campus. Esto no se puede deshacer.`, g.nombre, 'Eliminar curso')) return;
  const ok = await guard(async () => { await q(db.from('grupos').delete().eq('id', id)); return true; }, 'Grupo eliminado');
  if (ok) { S.grupos = S.grupos.filter(g => g.id !== id); render(); }
}
async function editAsig(id, d, el) {
  if ('ih' in d && !(d.ih >= 0 && d.ih <= 40)) { toast('Las horas por semana van de 0 a 40'); if (el) el.value = S.asigs.find(a => a.id === id)?.ih ?? 1; return; }
  if ('nombre' in d && d.nombre.length < 3) return toast('Escriba el nombre completo');
  const r = await guard(() => uno(db.from('asignaturas').update(d).eq('id', id).select().single()), 'Guardado');
  if (r) Object.assign(S.asigs.find(a => a.id === id), r);
}
// Revisión 20 oct (30): flechas para ordenar en lugar del número "Orden"
async function moverAsig(id, dir) {
  const a0 = S.asigs.find(a => a.id === id), as = S.asigs.filter(a => a.nivel === a0.nivel).sort((a, b) => a.orden - b.orden);
  const i = as.indexOf(a0), j = i + dir; if (j < 0 || j >= as.length) return;
  [as[i], as[j]] = [as[j], as[i]];
  const cambios = as.map((a, k) => ({ a, orden: (k + 1) * 10 })).filter(x => x.a.orden !== x.orden);
  const ok = await guard(async () => { for (const x of cambios) { await uno(db.from('asignaturas').update({ orden: x.orden }).eq('id', x.a.id).select('id')); x.a.orden = x.orden; } return true; });
  if (ok) render();
}
async function nuevaAsig(n) {
  const nombre = $('#naNom').value.trim(); if (nombre.length < 3) return toast('Elija de la lista o escriba el nombre');
  const ih = +$('#naIh').value; if (!(ih >= 0 && ih <= 40)) return toast('Las horas por semana van de 0 a 40');
  if (S.asigs.some(a => a.nivel === n && a.nombre.toLowerCase() === nombre.toLowerCase())) return toast('Ya existe con ese nombre en este nivel');
  const raro = rarezaAsig(n, nombre); if (raro && !(await confirmar(raro + ' ¿Desea agregarla de todas formas?', 'Sí, agregar'))) return;
  const grados = [...document.querySelectorAll('.naG:checked')].map(x => +x.value);
  const codigo = nombre.normalize('NFD').replace(/[^a-zA-Z]/g, '').slice(0, 6).toLowerCase() + Math.random().toString(36).slice(2, 5);
  const orden = Math.max(0, ...S.asigs.filter(a => a.nivel === n).map(a => a.orden)) + 1;
  const r = await guard(() => q(db.from('asignaturas').insert({ colegio_id: ctx.colegio_id, nivel: n, codigo, nombre, ih, orden, grados }).select().single()), 'Agregada');
  if (r) { S.asigs.push(r); render(); }
}
async function borrarAsig(id) {
  const a = S.asigs.find(x => x.id === id);
  if (!await confirmarEscribiendo(`Se eliminará la asignatura ${a?.nombre || ''} del plan de estudios. Si ya tiene calificaciones registradas, el sistema no la dejará eliminar: en ese caso desmarque sus grados para que deje de aparecer.`, a?.nombre || 'eliminar', 'Eliminar asignatura')) return;
  const ok = await guard(async () => { await q(db.from('asignaturas').delete().eq('id', id)); return true; }, 'Eliminada');
  if (ok) { S.asigs = S.asigs.filter(a => a.id !== id); render(); }
}

/* =====================================================================
   Pagos y cartera (rector, secretaría, tesorería)
   ===================================================================== */
let cartera = [];
let becas = [], becasAnio = 0, becaVuelve = '';   // becas del año (SQL 033)
let acuerdos = [];
const acuerdoDe = eid => acuerdos.find(a => a.estudiante_id === eid);
async function prepPagos() {
  const [c, a] = await Promise.all([
    q(db.rpc('cartera', { p_colegio: ctx.colegio_id, p_anio: anioCartera() })),
    all(() => db.from('acudientes').select('estudiante_id,nombres,telefono,responsable_pago,orden').eq('colegio_id', ctx.colegio_id).order('estudiante_id').order('orden')),
  ]);
  // v0.34: por grado (de preescolar a once y luego los ciclos), como en el resto de la app, y por apellido dentro del curso
  const gO = new Map(S.grupos.map(g => [g.nombre, g])), oG = n => { const g = gO.get(n); return g ? g.grado : 999; };
  cartera = c.slice().sort((x, y) => oG(x.grupo) - oG(y.grupo) || String(x.grupo || '').localeCompare(String(y.grupo || ''), 'es') || String(x.nombre).localeCompare(String(y.nombre), 'es'));
  S.acud = a; await cargarBecas(anioCartera());
  // v0.32.1: después del cierre, la deuda del año anterior se ve también desde el año en curso
  S.prevCart = null;
  if (anioCartera() === S.k.anio && S.k.anio - 1 >= new Date(S.k.creado_en || Date.now()).getFullYear()) {
    const pv = await opc(q(db.rpc('cartera', { p_colegio: ctx.colegio_id, p_anio: S.k.anio - 1 })), 'la cartera del año anterior');
    const d = pv.filter(x => +x.saldo_total > 0); S.prevCart = { anio: S.k.anio - 1, n: d.length, v: d.reduce((s, x) => s + +x.saldo_total, 0), ids: new Set(d.map(x => x.estudiante_id)) };
  }
  S.docsCobrados = (await opc(all(() => db.from('doc_solicitudes').select('valor,medio,pagado_en').eq('colegio_id', ctx.colegio_id).eq('estado', 'Pagado').gt('valor', 0).gte('pagado_en', `${anioCartera()}-01-01`).lt('pagado_en', `${anioCartera() + 1}-01-01`)), 'los documentos cobrados')).reduce((s, d) => s + +d.valor, 0);
  if (S.k.pago_bold_auto) { await verificarBold().catch(() => 0); boldOrdenes = await opc(q(db.from('bold_ordenes').select('orden,valor,estado,creado_en,estudiante_id').eq('colegio_id', ctx.colegio_id).eq('estado', 'Pendiente').order('creado_en', { ascending: false }).limit(50)), 'los pagos en línea pendientes'); }
  acuerdos = await opc(q(db.from('acuerdos_pago').select('*').eq('colegio_id', ctx.colegio_id).eq('estado', 'Vigente').order('creado_en', { ascending: false })), 'los acuerdos de pago');
  comps = await opc(all(() => db.from('comprobantes').select('id,estudiante_id,fecha,valor,medio,referencia,nota,estado,respuesta,enviado_por,revisado_por,creado_en').eq('colegio_id', ctx.colegio_id).eq('estado', 'Pendiente').order('creado_en')), 'los comprobantes por revisar');
}
function avisoMora(x) {
  const l = (S.acud || []).filter(a => a.estudiante_id === x.estudiante_id), a = l.find(y => y.responsable_pago) || l[0];
  const txt = `Hola${a?.nombres ? ', ' + a.nombres.split(' ')[0] : ''}. ${S.k.nombre} le recuerda que ${x.nombre} tiene un saldo vencido de ${cop(x.saldo_vencido)} a la fecha. Puede consultar el detalle en Colegio-IA: ${location.origin + location.pathname}. Si ya realizó el pago, por favor envíenos el comprobante. Gracias.`;
  const tel = a?.telefono || est(x.estudiante_id)?.acudiente_tel;
  return tel ? waBtn(tel, txt, 'WhatsApp') : '';
}
const anioCartera = () => sel.panio || S.k.anio;
async function cambiarAnioCartera(v) { sel.panio = +v === S.k.anio ? 0 : +v; sel.pg = ''; await refrescar(prepPagos); }
function vPagos() {
  const qq = (sel.pq || '').toLowerCase().trim(), fg = sel.pg || '', solo = sel.pmora || false;
  const eM = new Map(S.ests.map(e => [e.id, e])), est = id => eM.get(id);   // búsqueda rápida en colegios grandes
  const l = cartera.filter(x => (!fg || x.grupo === fg) && (!qq || coincide(x.nombre, qq) || String(est(x.estudiante_id)?.doc || '').includes(qq)) && (!solo || +x.saldo_vencido > 0));
  const tot = k => cartera.reduce((a, x) => a + +x[k], 0);
  return head('Pagos y cartera', `Año ${anioCartera()}. Cada pago queda registrado con el nombre de quien lo recibió.`,
    `<div class="toolbar" style="margin:0"><button class="btn ghost" type="button" onclick="exportarCartera()">Exportar a Excel</button><button class="btn ghost" type="button" onclick="imprimirCartera()">Imprimir cartera</button>${puede('becas') ? `<button class="btn ghost" type="button" onclick="modalBecas()">Becas y descuentos${becas.filter(b => b.activa).length ? ` (${becas.filter(b => b.activa).length})` : ''}</button>` : ''}</div>`) + panelBoldStaff() + panelComprobantes() +
    (S.prevCart?.n ? `<div class="note bloqueo"><strong>Deuda del año ${S.prevCart.anio}: ${cop(S.prevCart.v)}</strong> de ${pl(S.prevCart.n, 'estudiante', 'estudiantes')} (no está incluida en las cifras de ${S.k.anio}). <button class="linkbtn" type="button" onclick="cambiarAnioCartera(${S.prevCart.anio})">Ver la cartera de ${S.prevCart.anio}</button></div>` : '') +
    `<div class="stats"><div class="stat"><div class="n">${cop(tot('pagado'))}</div><div class="l">Recaudado (matrícula, pensiones y cobros)</div></div>${S.docsCobrados ? `<div class="stat"><div class="n">${cop(S.docsCobrados)}</div><div class="l">Documentos cobrados en el año (en «Documentos pedidos»)</div></div>` : ''}
      <div class="stat"><div class="n">${cop(tot('saldo_vencido'))}</div><div class="l">Saldo vencido</div></div>
      <div class="stat"><div class="n">${cop(tot('saldo_total'))}</div><div class="l">Saldo total del año</div></div>
      <div class="stat"><div class="n">${cartera.filter(x => +x.saldo_vencido > 0 && !(acuerdoDe(x.estudiante_id) && acuerdoDe(x.estudiante_id).aprobado !== false)).length}</div><div class="l">Estudiantes en mora <span class="muted">(sin acuerdo aprobado)</span></div></div>
      <div class="stat"><div class="n">${cartera.filter(x => acuerdoDe(x.estudiante_id)?.aprobado !== false && acuerdoDe(x.estudiante_id)).length}</div><div class="l">Con acuerdo de pago aprobado</div></div></div>
    <div class="panel"><div class="toolbar">
      <label class="field"><span>Año</span><select onchange="cambiarAnioCartera(this.value)">${[...(anioSig() ? [-1] : []), 0, 1, 2, 3].map(i => S.k.anio - i).filter(a => a >= new Date(S.k.creado_en || Date.now()).getFullYear()).map(a => opt(a, a, anioCartera())).join('')}</select></label>
      <label class="field"><span>Curso</span><select onchange="sel.pg=this.value;render()"><option value="">Todos</option>${[...new Set(cartera.map(x => x.grupo).filter(Boolean))].map(g => opt(g, g, fg)).join('')}</select></label>
      <label class="field"><span>Buscar</span><input type="search" id="pqBus" value="${esc(sel.pq || '')}" placeholder="Nombre o documento" oninput="buscarCartera(this.value)"></label>
      <label class="chk"><input type="checkbox" ${solo ? 'checked' : ''} onchange="sel.pmora=this.checked;render()"> Solo con saldo vencido</label></div>
    ${l.length ? `<div class="tbl fija-der"><table><thead><tr><th>Estudiante</th><th>Curso</th><th>Cobrado</th><th>Pagado</th><th title="Cuotas que ya pasaron su fecha límite de pago">Vencido</th><th>Saldo del año</th><th></th></tr></thead><tbody>
      ${l.map(x => `<tr class="${x.estado === 'Activo' ? '' : 'dim'}"><td><strong>${esc(x.nombre)}</strong>${est(x.estudiante_id)?.doc ? ` <span class="muted cart-doc">${esc(est(x.estudiante_id).tipo_doc || '')} ${esc(est(x.estudiante_id).doc)}</span>` : ''}${x.estado !== 'Activo' ? ` <span class="tag">${x.estado}</span>` : ''}${acuerdoDe(x.estudiante_id) ? (acuerdoDe(x.estudiante_id).aprobado === false ? ' <span class="tag t3">Acuerdo sin visto bueno</span>' : ' <span class="tag t2">Con acuerdo de pago</span>') : ''}${becasDe(x.estudiante_id).length ? ` <span class="tag t2" title="${esc(becasDe(x.estudiante_id).map(b => b.tipo + ': ' + becaTxt(b)).join('; '))}">${esc(becasDe(x.estudiante_id)[0].tipo)}</span>` : ''}</td><td>${esc(x.grupo || '—')}</td><td>${cop(x.cobrado)}</td><td>${cop(x.pagado)}</td>
        <td>${+x.saldo_vencido > 0 ? `<strong style="color:var(--red)">${cop(x.saldo_vencido)}</strong>` : cop(0)}</td><td>${cop(x.saldo_total)}</td>
        <td><div class="acc-btns"><button class="btn sm" type="button" onclick="abrirCuenta('${x.estudiante_id}', ${anioCartera()})">${manejaPagos() ? 'Ver y registrar pago' : 'Ver estado de cuenta'}</button> ${+x.saldo_vencido > 0 ? avisoMora(x) : ''}</div></td></tr>`).join('')}</tbody></table></div>` : `<div class="empty">${conceptosVacios()}</div>`}</div>`;
}
// la búsqueda filtra mientras se escribe (sin perder el primer clic en «Ver y registrar pago» ni lo escrito)
let tBusCart = 0;
function buscarCartera(v) { sel.pq = v; clearTimeout(tBusCart); tBusCart = setTimeout(() => { const pos = $('#pqBus')?.selectionStart; render(); const i = $('#pqBus'); if (i) { i.focus(); try { i.setSelectionRange(pos, pos); } catch {} } }, 300); }
window.buscarCartera = buscarCartera;
const conceptosVacios = () => cartera.length ? 'No hay estudiantes con ese filtro.' : 'Aún no hay estudiantes o costos. Configure los costos del año en Parametrización.';
let cuenta = { eid: null, anio: 0, filas: [], pagos: [], prevFilas: [] };
// Estado de cuenta de un año; si es el año en curso, también trae lo que quedó debiendo del año anterior
async function cargarCuenta(eid, anio = S.k.anio) {
  const [filas, pagos, prevFilas] = await Promise.all([
    q(db.rpc('estado_cuenta', { p_estudiante: eid, p_anio: anio })),
    q(db.from('pagos').select('*').eq('estudiante_id', eid).eq('anio', anio).order('fecha', { ascending: false }).order('recibo', { ascending: false })),
    anio === S.k.anio ? deudasAnteriores(eid) : [],
  ]);
  cuenta = { eid, anio, filas, pagos, prevFilas };
}
// Saldos pendientes de los años anteriores (hasta 5 años atrás, desde el año en que el colegio empezó en Colegio-IA)
async function deudasAnteriores(eid) {
  const desde = Math.max(S.k.anio - 5, new Date(S.k.creado_en || Date.now()).getFullYear());
  const anios = []; for (let a = S.k.anio - 1; a >= desde; a--) anios.push(a);
  const res = await Promise.all(anios.map(a => q(db.rpc('estado_cuenta', { p_estudiante: eid, p_anio: a })).then(l => l.filter(x => +x.saldo > 0).map(x => ({ ...x, vencido: true, anioCobro: a })))));   // ECC: si falla se avisa (antes ocultaba deudas)
  return res.flat().sort((x, y) => x.anioCobro - y.anioCobro || x.mes - y.mes);
}
const aniosConDeuda = () => [...new Set(cuenta.prevFilas.map(x => x.anioCobro))];
const saldoPrevio = () => cuenta.prevFilas.reduce((a, x) => a + +x.saldo, 0);
async function abrirCuenta(eid, anio) {
  const ok = await guard(async () => { await cargarCuenta(eid, anio || S.k.anio); if (becasAnio !== (anio || S.k.anio)) await cargarBecas(anio || S.k.anio);
    // v0.31: desde el inicio (sin pasar por Pagos) también se ve el acuerdo y su «Dar visto bueno»
    if (!acuerdos.some(a => a.estudiante_id === eid)) { const ac = await q(db.from('acuerdos_pago').select('*').eq('estudiante_id', eid).eq('estado', 'Vigente')).catch(() => []); acuerdos = [...ac, ...acuerdos.filter(a => a.estudiante_id !== eid)]; }
    return true; });
  if (ok) modalCuenta();
}
function tablaCuenta(conCheck) {
  // La familia ve lo pagado y lo pendiente a hoy; no se le muestran las cuotas futuras (no presionar)
  const mesHoy = +hoy().slice(5, 7), anioHoy = +hoy().slice(0, 4), an = cuenta.anio || S.k.anio;
  const f = isFam() ? cuenta.filas.filter(x => x.vencido || +x.pagado > 0 || an < anioHoy || (an === anioHoy && (x.mes || 1) <= mesHoy)) : cuenta.filas;
  return f.length ? `<div class="tbl fija-der${conCheck ? ' fija-2' : ''}"><table><thead><tr>${conCheck ? '<th></th>' : ''}<th>Concepto</th><th>Mes</th><th>Vence</th><th>Valor</th><th>Pagado</th><th>Saldo</th></tr></thead><tbody>
    ${f.map((x, i) => { const ve = venceEf(x, an, est(cuenta.eid)), hoyV = +x.saldo > 0 && !x.vencido && ve <= hoy(); return `<tr>${conCheck ? `<td>${+x.saldo > 0 ? `<input type="checkbox" class="cuotaChk" value="${i}" aria-label="Pagar ${esc(x.concepto)} ${MESES[x.mes]}">` : ''}</td>` : ''}
      <td>${esc(x.concepto)}</td><td>${['matricula', 'seguro', 'carnet'].includes(x.tipo) ? `Única <span class="muted">(${MESES[x.mes].toLowerCase()})</span>` : MESES[x.mes]}</td><td style="white-space:nowrap">${fmtF(ve)}</td><td>${cop(x.valor)}</td><td>${cop(x.pagado)}</td>
      <td>${+x.saldo > 0 ? `<strong style="color:${x.vencido ? 'var(--red)' : 'inherit'}">${cop(x.saldo)}</strong>${x.vencido ? ` <span class="tag t3">${isFam() ? 'Pendiente por pagar' : 'Vencido'}</span>` : hoyV ? ' <span class="tag t2">Vence hoy</span>' : ''}` : '<span class="tag">Pagado</span>'}</td></tr>`; }).join('')}
    </tbody></table></div>` : `<p class="muted">${isFam() ? 'No tiene cobros a la fecha.' : 'No hay cobros para este estudiante en el año.'}</p>`;
}
const nomConcepto = x => { const c = conceptos.find(k => k.id === x.concepto_id) || cuenta.filas.find(k => k.concepto_id === x.concepto_id); return `${c?.nombre || c?.concepto || 'Pago'}${x.mes ? ' ' + MESES[x.mes] : ''}`; };
function recibos() {
  const m = new Map();
  cuenta.pagos.forEach(p => { if (!m.has(p.recibo)) m.set(p.recibo, []); m.get(p.recibo).push(p); });
  m.forEach(l => l.sort((a, b) => (a.mes || 0) - (b.mes || 0)));   // conceptos en orden de mes
  return [...m.entries()].map(([n, l]) => ({ n, l, p: l[0], total: l.reduce((a, x) => a + +x.valor, 0) }));
}
function tablaPagos(conAcciones) {
  const rs = recibos();
  return rs.length ? `<div class="tbl"><table><thead><tr><th>Recibo</th><th>Fecha</th><th>Conceptos</th><th>Valor</th><th>Medio</th><th>Registró</th>${conAcciones ? '<th></th>' : ''}</tr></thead><tbody>
    ${rs.map(({ n, l, p, total }) => `<tr class="${p.anulado ? 'dim' : ''}"><td>${n}</td><td>${fmtF(p.fecha)}</td><td>${l.map(x => `${esc(nomConcepto(x))}${l.length > 1 ? ` <span class="muted">${cop(x.valor)}</span>` : ''}`).join('<br>')}</td><td>${cop(total)}</td><td>${esc(p.medio || '')}${p.referencia ? `<br><span class="muted">${esc(p.referencia)}</span>` : ''}</td>
      <td>${esc(p.registrado_nombre || '')}<br><span class="muted">${fhBog(p.registrado_en)}</span>${p.anulado ? `<br><span class="tag t3">Anulado por ${esc(p.anulado_por || '')}</span> <span class="muted">${esc(p.anulado_motivo || '')}</span>` : ''}</td>
      ${conAcciones ? `<td style="white-space:nowrap">${p.anulado ? '' : `<button class="btn ghost sm" type="button" onclick="reciboPago(${n})">Recibo</button> ${puede('anular') ? `<button class="btn ghost sm" type="button" onclick="anularPago(${n})">Anular</button>` : ''}`}</td>` : ''}</tr>`).join('')}
    </tbody></table></div>` : '<p class="muted">Aún no hay pagos registrados.</p>';
}
window.modalCuenta = (...a) => modalCuenta(...a);   // v0.31: lo usan botones «Volver» dentro de ventanas
// v0.31: una sola regla de «vencido a hoy» en todas las pantallas (estado de cuenta, hijos, tesorería, paz y salvo)
// v0.34: «debe a la fecha» = lo vencido (pasada la fecha límite) + lo que ya llegó a su fecha límite normal (vence hoy), también para quien se matriculó hoy.
// Es la misma regla del servidor (priv.debe_a_hoy). «Vencido» (mora, bloqueo) es solo lo que pasó su fecha límite.
const fechaNominal = (x, a) => `${a}-${String(x.mes || 1).padStart(2, '0')}-${String(Math.min(S.k.dia_limite_pago || 5, 28)).padStart(2, '0')}`;
// fecha límite real de una cuota: la normal, o la fecha de matrícula si es posterior (el que entra a mitad de año); como priv.cuenta_base
const venceEf = (x, a, e) => { const n = fechaNominal(x, a), fm = e?.fecha_matricula && +String(e.fecha_matricula).slice(0, 4) === +a && !(e.al_dia_hasta && +String(e.al_dia_hasta).slice(0, 4) === +a) ? String(e.fecha_matricula).slice(0, 10) : ''; return fm > n ? fm : n; };
function esVenc(x, anio) { const aH = +hoy().slice(0, 4), a = +(anio || S.k.anio); return +x.saldo > 0 && (x.vencido || a < aH || (a === aH && fechaNominal(x, a) <= hoy())); }
function modalCuenta() {
  const e = est(cuenta.eid), saldo = cuenta.filas.reduce((a, x) => a + +x.saldo, 0), venc = cuenta.filas.filter(x => esVenc(x, cuenta.anio)).reduce((a, x) => a + +x.saldo, 0);
  const previo = saldoPrevio(), otro = cuenta.anio !== S.k.anio;
  openModal(`Estado de cuenta ${cuenta.anio}: ${nom(e)}`, `${previo > 0 ? `<div class="note bloqueo">Tiene saldos pendientes de años anteriores por <strong>${cop(previo)}</strong>: ${aniosConDeuda().map(a => `${a}: ${cop(cuenta.prevFilas.filter(x => x.anioCobro === a).reduce((s, x) => s + +x.saldo, 0))} <button class="linkbtn" type="button" onclick="abrirCuenta('${cuenta.eid}', ${a})">ver y registrar pago</button>`).join(' · ')}</div>` : ''}
    ${otro ? `<div class="note">Está viendo el año <strong>${cuenta.anio}</strong>. Los pagos que registre aquí se aplican a ese año. <button class="linkbtn" type="button" onclick="abrirCuenta('${cuenta.eid}')">Volver a ${S.k.anio}</button></div>` : ''}<p class="muted">${esc(grupo(e.grupo_id)?.nombre || '')} · Debe a la fecha: <strong style="color:${venc ? 'var(--red)' : 'inherit'}">${cop(venc)}</strong>${(() => { const vs = cuenta.filas.filter(x => x.vencido).reduce((a, x) => a + +x.saldo, 0); return vs !== venc ? ` <span class="muted">(vencido, pasada la fecha límite: ${cop(vs)}; vence hoy: ${cop(venc - vs)}, queda vencido desde mañana si no se paga${e.fecha_matricula === hoy() ? '. A quien se matricula hoy, lo atrasado le vence hoy' : ''})</span>` : ''; })()} · Saldo del año: <strong>${cop(saldo)}</strong>${e.estado !== 'Activo' ? ` · ${e.estado}${e.fecha_retiro ? ' el ' + fmtF(e.fecha_retiro) : ''}` : ''}</p>
    ${manejaPagos() ? `<h3>Registrar pago</h3>
    <p class="muted">Escriba el valor que le entregan. Colegio-IA lo aplica solo, empezando por las cuotas más antiguas.</p>
    <div class="formgrid">${fIn('pVal', 'Valor recibido', '', DIN + ' oninput="previewPago()"')}${fIn('pFec', 'Fecha', hoy(), 'type="date"')}
      <label class="field"><span>Medio de pago</span><select id="pMed">${['Efectivo', 'Transferencia', 'Llave Bre-B', 'Consignación', 'Tarjeta', 'Nequi', 'Daviplata', 'PSE', 'Bold (en línea)', 'Otro'].map(x => opt(x, x)).join('')}</select></label>
      ${fIn('pRef', 'Referencia o comprobante (opcional)', '')}</div>
    ${cuenta.filas.filter(x => +x.saldo > 0).length > 1 ? `<details class="pCuotasBox" style="margin-top:8px"><summary>Aplicar a cuotas específicas (opcional)</summary><div class="cuotas">${cuenta.filas.filter(x => +x.saldo > 0).map(x => `<label class="chk"><input type="checkbox" class="pCuota" data-k="${x.concepto_id}|${x.mes ?? ''}" onchange="previewPago()"> ${esc(x.concepto)}${x.tipo === 'pension' && x.mes ? ' ' + MESES[x.mes] : ''}: ${cop(x.saldo)}${x.vencido ? ' <span class="tag t3">Vencida</span>' : ''}</label>`).join('')}</div><p class="muted">Si no marca ninguna, el pago se aplica a las más antiguas.</p></details>` : ''}
    <div id="pPrev" class="muted" style="margin-top:8px"></div>
    <div class="toolbar" style="margin-top:10px"><button class="btn" type="button" id="pBtn" onclick="registrarPago()">Registrar pago</button>
      <button class="btn ghost" type="button" onclick="pazYSalvo('${cuenta.eid}')">${venc ? 'Constancia de deuda' : 'Paz y salvo'}</button>${!otro && e.estado === 'Activo' ? `<button class="btn ghost" type="button" onclick="generarContrato('${cuenta.eid}')">Contrato y pagaré</button>` : ''}${!otro && (venc + previo) > 0 ? `<button class="btn ghost" type="button" onclick="formAcuerdo()">Acuerdo de pago</button>` : ''}</div>` : '<div class="note">Usted puede consultar la cartera. Registrar pagos lo hace quien tenga ese permiso (Parametrización › Permisos).</div>'}
    ${acuerdoHTML(cuenta.eid)}
    <h3 style="margin-top:14px">Cobros del año</h3>${tablaCuenta(false)}${panelBecasEst(cuenta.eid)}
    <h3 style="margin-top:14px">Pagos del año</h3>${tablaPagos(manejaPagos())}`);
}
// Reparte un valor entre las cuotas pendientes, de la más antigua a la más reciente
const fFuturo = f => !!f && f > hoy();
function repartirPago(valor) {
  // v0.33: la tesorería puede escoger a qué cuotas aplicar el pago (p. ej. seguro y carné); si no marca, va a las más antiguas
  const marc = new Set([...document.querySelectorAll('.pCuota:checked')].map(i => i.dataset.k));
  const pend = cuenta.filas.filter(x => +x.saldo > 0 && (!marc.size || marc.has(`${x.concepto_id}|${x.mes ?? ''}`))).slice().sort((a, b) => (b.vencido - a.vencido) || (a.mes - b.mes));
  const out = []; let resto = valor;
  for (const x of pend) { if (resto <= 0) break; const v = Math.min(resto, +x.saldo); out.push({ x, v }); resto -= v; }
  return { out, resto };
}
function previewPago() {
  const v = +vv('pVal') || 0, el = $('#pPrev'); if (!el) return;
  if (vv('pVal') === 'NaN') { el.innerHTML = '<strong style="color:var(--red)">Corrija el valor recibido (vea el aviso debajo del campo).</strong>'; return; }
  if (v <= 0) { el.innerHTML = ''; return; }
  const { out, resto } = repartirPago(v);
  if (cuenta.anio === S.k.anio && saldoPrevio() > 0) { el.innerHTML = `Este estudiante debe ${cop(saldoPrevio())} de años anteriores: al registrar, el pago se aplica primero a esa deuda.`; return; }   // v0.32
  el.innerHTML = out.length ? `Se aplicará a: ${out.map(({ x, v }) => `${esc(x.concepto)} ${MESES[x.mes] || ''} ${cop(v)}${v < +x.saldo ? ' (abono)' : ''}`).join(', ')}.${resto > 0 ? ` <strong style="color:var(--red)">Sobran ${cop(resto)}: el valor supera ${document.querySelector('.pCuota:checked') ? 'el saldo de las cuotas marcadas' : 'lo que debe en el año'}.</strong>` : ''}` : 'No hay cuotas pendientes.';
}
let registrandoPago = false, compPend = null; // compPend: comprobante de la familia que se confirma al registrar el pago
async function registrarPago() { if (dinMalEn()) return;
  if (registrandoPago) return;   // un doble clic no registra el pago dos veces
  registrandoPago = true;
  try { await registrarPago0(); } finally { registrandoPago = false; }
}
async function registrarPago0() {
  const valor = Math.round(+vv('pVal') || 0);
  if (valor <= 0) return toast('Escriba el valor recibido');
  // v0.31: con deuda de años anteriores, el pago se aplica primero a lo más antiguo (no a la matrícula del año nuevo)
  if (cuenta.anio === S.k.anio && saldoPrevio() > 0) {
    const a0 = Math.min(...aniosConDeuda()), s0 = cuenta.prevFilas.filter(x => x.anioCobro === a0).reduce((s, x) => s + +x.saldo, 0);
    if (await confirmar(`Este estudiante debe ${cop(saldoPrevio())} de años anteriores (${aniosConDeuda().join(', ')}). Los pagos se aplican primero a lo más antiguo.\n¿Aplicar este pago a la deuda de ${a0} (${cop(s0)})?${valor > s0 ? `\nEl valor supera esa deuda: registre aquí ${cop(s0)} y el resto después en el año siguiente.` : ''}`, `Sí, aplicar a ${a0}`)) {
      if (valor > s0) { const el = $('#pVal'); if (el) el.value = nf(s0); return toast(`Quedó escrito ${cop(s0)}, lo que se debe de ${a0}. Oprima de nuevo «Registrar pago» y luego registre el resto.`); }
      await guard(() => cargarCuenta(cuenta.eid, a0));
      return registrarPago0();
    }
    if (!(await confirmar('¿Aplicar el pago al año en curso y dejar la deuda anterior pendiente?', 'Sí, al año en curso'))) return;
  }
  // v0.34: fechas imposibles (años atrás o más de un mes adelante) no se aceptan; la base también las rechaza
  { const f = vv('pFec'), lim = sumarDias(hoy(), 31); if (!fechaReal(f)) return toast('Escriba la fecha del pago'); if (f < `${(cuenta.anio || S.k.anio) - 1}-01-01`) return toast(`La fecha del pago (${fmtF(f)}) es demasiado antigua para un cobro de ${cuenta.anio || S.k.anio}. Revísela`); if (f > lim) return toast('La fecha del pago no puede ser de más de un mes adelante. Revísela'); }
  if (fFuturo(vv('pFec')) && !(await confirmar(`La fecha del pago (${fmtF(vv('pFec'))}) es posterior a hoy. ¿Es correcta?`, 'Sí, es correcta'))) return;
  const { out, resto } = repartirPago(valor);
  if (!out.length) return toast('Este estudiante no tiene cuotas pendientes');
  if (resto > 0) return toast(document.querySelector('.pCuota:checked') ? `El valor supera en ${cop(resto)} el saldo de las cuotas marcadas: marque más cuotas o corrija el valor` : `El valor supera el saldo del año en ${cop(resto)}`);
  const base = { estudiante_id: cuenta.eid, colegio_id: ctx.colegio_id, anio: cuenta.anio || S.k.anio, fecha: vv('pFec') || hoy(), medio: vv('pMed'), referencia: vv('pRef') };
  // Pago repetido: mismo valor el mismo día (o la misma referencia) ya registrado y sin anular
  const rep = recibos().find(r => !r.p.anulado && ((r.total === valor && r.p.fecha === base.fecha) || (base.referencia && r.p.referencia && r.p.referencia.trim().toLowerCase() === base.referencia.trim().toLowerCase())));
  if (rep && !(await confirmar(`Ya hay un pago de ${cop(rep.total)}${rep.p.referencia ? ` con la referencia «${rep.p.referencia}»` : ''} registrado el ${fmtF(rep.p.fecha)} (recibo No. ${rep.n}).\n¿Está seguro de registrar otro pago?`, 'Sí, es otro pago'))) return;
  if (compPend?.estudiante_id === cuenta.eid && compPend.medio && base.medio !== compPend.medio && !(await confirmar(`La familia dijo que pagó por «${compPend.medio}» y usted eligió «${base.medio}». ¿Registrar con «${base.medio}»?`, 'Sí, registrar'))) return;
  const lote = crypto.randomUUID();
  const r = await guard(() => q(db.from('pagos').insert(out.map(({ x, v }) => ({ ...base, lote, concepto_id: x.concepto_id, mes: x.mes, valor: v }))).select('recibo')));
  if (r && compPend?.estudiante_id === cuenta.eid) {   // el comprobante queda confirmado solo cuando el pago ya está registrado
    const cid = compPend.id; compPend = null;
    await uno(db.from('comprobantes').update({ estado: 'Confirmado' }).eq('id', cid).select('id')).catch(e => { console.warn(e); toast('El pago quedó registrado, pero el comprobante no se pudo marcar como confirmado. Márquelo a mano para no registrarlo dos veces.'); });
    comps = comps.filter(x => x.id !== cid);
  }
  if (r) { toast(`Pago de ${cop(valor)} registrado. Recibo No. ${r[0].recibo}`); await cargarCuenta(cuenta.eid, cuenta.anio); await prepPagos(); render(); modalCuenta(); reciboPago(r[0].recibo, true); }
}
async function anularPago(n) {
  if (!puede('anular')) return toast('Anular un recibo lo hace quien tenga el permiso «Anular recibos» (Parametrización › Permisos). Por defecto, la rectoría');
  const motivo = await pedirTexto(`Motivo de la anulación del recibo No. ${n} (queda registrado):`);
  if (motivo == null || motivo === false) return;
  if (motivo.trim().length < 4) return toast('No se anuló: escriba el motivo de la anulación (al menos 4 letras)');
  const ok = await guard(() => uno(db.from('pagos').update({ anulado: true, anulado_motivo: motivo }).eq('colegio_id', S.k.id).eq('recibo', n).eq('anulado', false).select('id')), `Recibo No. ${n} anulado`);
  if (ok !== undefined) { await cargarCuenta(cuenta.eid, cuenta.anio); await prepPagos(); render(); modalCuenta(); }
}
function reciboPago(n, volver) {
  const r = recibos().find(x => x.n === n); if (!r) return;
  if (volver) setTimeout(() => { const tb = $('#mb .toolbar'); if (tb) tb.insertAdjacentHTML('afterbegin', '<button class="btn ghost" type="button" onclick="modalCuenta()">← Volver al estado de cuenta (ya actualizado)</button>'); }, 0);
  const p = r.p, e = est(p.estudiante_id);
  showDocs(`<section class="doc">${docHead(`Recibo de pago No. ${n}`, fmtF(p.fecha))}
    <div class="dgrid">${dato('Estudiante', nom(e))}${dato('Documento', `${e.tipo_doc} ${e.doc}`)}${dato('Curso', grupo(e.grupo_id)?.nombre)}
    ${dato('Medio de pago', p.medio + (p.referencia ? ` (${p.referencia})` : ''))}${dato('Año', p.anio)}${dato('Total pagado', cop(r.total))}</div>
    <table><thead><tr><th>Concepto</th><th style="text-align:right">Valor</th></tr></thead><tbody>
    ${r.l.map(x => `<tr><td>${esc(nomConcepto(x))}</td><td style="text-align:right">${cop(x.valor)}</td></tr>`).join('')}
    <tr><td><strong>Total</strong></td><td style="text-align:right"><strong>${cop(r.total)}</strong></td></tr></tbody></table>
    <p class="dnote">Recibido por ${esc(p.registrado_nombre || '')} el ${fhBog(p.registrado_en)}${costos?.resolucion ? `. Tarifas autorizadas mediante ${esc(costos.resolucion)}` : ''}.</p>
    ${firmas(['Recibido por', p.registrado_nombre])}</section>`, 'Recibo');
}
function imprimirCartera() {
  const l = cartera.filter(x => +x.saldo_total > 0);
  showDocs(`<section class="doc">${docHead('Informe de cartera', `Año ${anioCartera()}<br>Corte ${fmtF(hoy())}`)}
    <table><thead><tr><th>Estudiante</th><th>Curso</th><th>Cobrado</th><th>Pagado</th><th>Vencido</th><th>Saldo</th></tr></thead><tbody>
    ${l.map(x => `<tr><td>${esc(x.nombre)}</td><td>${esc(x.grupo || '')}</td><td>${cop(x.cobrado)}</td><td>${cop(x.pagado)}</td><td>${cop(x.saldo_vencido)}</td><td>${cop(x.saldo_total)}</td></tr>`).join('')}
    <tr><td colspan="2"><strong>Total (${l.length} ${l.length === 1 ? 'estudiante' : 'estudiantes'})</strong></td>${['cobrado', 'pagado', 'saldo_vencido', 'saldo_total'].map(k => `<td><strong>${cop(l.reduce((a, x) => a + +x[k], 0))}</strong></td>`).join('')}</tr>
    </tbody></table>${firmas(['Tesorería', ''], [tRec(), S.k.rector_nombre])}</section>`, 'Cartera');
}

/* ---------- Estado de cuenta para el acudiente ---------- */
// v0.30: cobros del año siguiente (matrícula en línea) para la familia
const anioSig = () => (S.k.matricula_anio || 0) > S.k.anio ? S.k.matricula_anio : 0;
async function prepCuenta() {
  S.cuentaSig = anioSig() && isAcud() ? (await q(db.rpc('estado_cuenta', { p_estudiante: propio(), p_anio: anioSig() })).catch(() => [])).filter(x => x.tipo !== 'pension' && +x.saldo > 0).map(x => ({ ...x, anioCobro: anioSig() })) : [];
  const h = hermanos();
  S.cuentaHijos = h.length > 1 ? await Promise.all(h.map(async m => { const [f, pv] = await Promise.all([q(db.rpc('estado_cuenta', { p_estudiante: m.estudiante_id, p_anio: S.k.anio })).catch(() => []), deudasAnteriores(m.estudiante_id).catch(() => [])]); return { m, venc: f.filter(x => esVenc(x, S.k.anio)).reduce((a, x) => a + +x.saldo, 0) + pv.reduce((a, x) => a + +x.saldo, 0), total: f.reduce((a, x) => a + +x.saldo, 0) }; })) : [];
  acuerdos = await q(db.from('acuerdos_pago').select('*').eq('estudiante_id', propio()).eq('estado', 'Vigente')).catch(() => []);
  // v0.32.1: los pagos del acuerdo se cuentan de todos los años (después del cierre siguen valiendo los del año anterior)
  S.acuPagos = acuerdos[0] ? await q(db.from('pagos').select('valor,anulado,registrado_en').eq('estudiante_id', propio()).gte('registrado_en', acuerdos[0].creado_en)).catch(() => null) : null;
  await cargarCuenta(propio()); S.misBecas = await all(() => db.from('becas').select('*').eq('estudiante_id', propio()).eq('anio', S.k.anio).eq('activa', true)).catch(() => []); await cargarOrdenesFam(); await cargarDocSols(propio()); comps = await all(() => db.from('comprobantes').select('id,estudiante_id,fecha,valor,medio,referencia,nota,estado,respuesta,creado_en').eq('estudiante_id', propio()).order('creado_en', { ascending: false })).catch(() => []); }
function vCuenta() {
  const e = est(propio()); if (!e) return head('Estado de cuenta') + '<div class="panel empty">No encontramos la información del estudiante.</div>';
  const mH = +hoy().slice(5, 7), aH = +hoy().slice(0, 4), anC = cuenta.anio || S.k.anio;
  const venc = cuenta.filas.filter(x => esVenc(x, anC)).reduce((a, x) => a + +x.saldo, 0), total = cuenta.filas.reduce((a, x) => a + +x.saldo, 0);
  const previo = saldoPrevio(), acu = acuerdoDe(e.id);
  const dia = S.k.dia_limite_pago || 5, vence = x => { const d = `${cuenta.anio || S.k.anio}-${String(x.mes || 1).padStart(2, '0')}-${String(dia).padStart(2, '0')}`; const fm = e.fecha_matricula || ''; return fm > d ? fm : d; };
  const debeHoy0 = venc + previo;
  // v0.30: con acuerdo de pago, lo que se paga hoy es lo que va del acuerdo (cuota inicial y cuotas vencidas), no toda la deuda
  const acuOk = acu && acu.aprobado !== false;   // v0.31: un acuerdo sin visto bueno todavía no cambia lo que se debe hoy
  const acuHoy = acuOk ? Math.max(0, +acu.inicial + (acu.cuotas || []).filter(c => c.fecha <= hoy()).reduce((s, c) => s + +c.valor, 0)
    - (S.acuPagos || cuenta.pagos || []).filter(p => !p.anulado && new Date(p.registrado_en || p.fecha) >= new Date(acu.creado_en)).reduce((s, p) => s + +p.valor, 0)) : 0;
  const debeHoy = acuOk ? acuHoy : debeHoy0;
  return head(`Estado de cuenta de ${esc(e.nombres)}`, `Año ${S.k.anio}.${mediosComprobante().length ? ' Si ya pagó, envíe el comprobante en esta misma página.' : ''}`) +
    (previo > 0 ? `<div class="note bloqueo">Tiene saldos pendientes de años anteriores por <strong>${cop(previo)}</strong>: ${aniosConDeuda().map(a => `${a}: ${cop(cuenta.prevFilas.filter(x => x.anioCobro === a).reduce((s, x) => s + +x.saldo, 0))}`).join(', ')}. ${mediosComprobante().length ? 'Puede pagarlos con los medios de abajo y enviar el comprobante en «Ya pagué» (aparecen en la lista de cuotas), o comunicarse con la tesorería.' : 'Acérquese a la tesorería del colegio para pagarlos.'}</div>` : '') +
    `<div class="stats"><div class="stat"><div class="n" style="color:${debeHoy ? 'var(--red)' : 'var(--teal-d)'}">${cop(debeHoy)}</div><div class="l">${acuOk ? `A pagar hoy según su acuerdo de pago${debeHoy0 ? ` (deuda total incluida en el acuerdo: ${cop(debeHoy0)}; vea abajo las cuotas y fechas)` : ''}` : debeHoy ? (acuOk ? '' : `Pendiente por pagar a hoy${previo > 0 ? ' (incluye años anteriores)' : ''}`) : 'Está al día'}</div></div>
      <div class="stat"><div class="n">${cop(cuenta.filas.reduce((a, x) => a + +x.pagado, 0))}</div><div class="l">Pagado en el año</div></div>
      ${(() => { const px = cuenta.filas.filter(x => !x.vencido && +x.saldo > 0).sort((a, b) => vence(a).localeCompare(vence(b)))[0]; return px ? `<div class="stat"><div class="n">${cop(px.saldo)}</div><div class="l">Próxima cuota: ${esc(px.concepto)}${px.mes && px.tipo === 'pension' ? ' de ' + MESES[px.mes].toLowerCase() : ''}, vence el ${fmtF(vence(px))}</div></div>` : ''; })()}</div>
    ${(S.cuentaHijos || []).length > 1 ? `<div class="panel"><h2>Todos sus hijos</h2><div class="tbl fija-der"><table><thead><tr><th>Estudiante</th><th>Pendiente por pagar a hoy</th><th></th></tr></thead><tbody>
      ${S.cuentaHijos.map(x => `<tr><td><strong>${esc(x.m.estudiantes?.nombres || '')} ${esc(x.m.estudiantes?.apellidos || '')}</strong></td><td>${x.venc > 0 ? `<strong style="color:var(--red)">${cop(x.venc)}</strong>` : '<span class="ok">Al día</span>'}</td>
        <td>${x.m.id === ctx.id ? '<span class="tag">Viendo</span>' : `<button class="btn ghost sm" type="button" onclick="entrarContexto('${x.m.id}')">Ver detalle</button>`}</td></tr>`).join('')}
      <tr><td><strong>Total</strong></td><td><strong>${cop(S.cuentaHijos.reduce((a, x) => a + x.venc, 0))}</strong></td><td></td></tr></tbody></table></div></div>` : ''}
    ${(S.misBecas || []).length ? `<div class="note">${esc(e.nombres)} tiene ${S.misBecas.map(b => `<strong>${esc(b.tipo.toLowerCase())}</strong> de ${esc(becaTxt(b))}`).join(' y ')}. Los valores de abajo ya tienen el descuento.</div>` : ''}
    ${acuerdoHTML(e.id)}<div class="panel"><h2>Cobros</h2>${tablaCuenta(false)}</div>
    ${(S.cuentaSig || []).length ? `<div class="panel"><h2>Matrícula ${anioSig()}</h2><div class="tbl"><table><thead><tr><th>Concepto</th><th>Valor</th><th>Pagado</th><th>Saldo</th></tr></thead><tbody>${S.cuentaSig.map(x => `<tr><td>${esc(x.concepto)}</td><td>${cop(x.valor)}</td><td>${cop(x.pagado)}</td><td><strong>${cop(x.saldo)}</strong></td></tr>`).join('')}</tbody></table></div><p class="muted">Se paga como las demás cuotas: en la tesorería, o con los medios de abajo (en «Ya pagué», marque «${esc(S.cuentaSig[0].concepto)} ${anioSig()}»).</p></div>` : ''}
    ${panelPagarFam(venc)}<div class="panel"><h2>Pagos realizados en ${cuenta.anio || S.k.anio}</h2>${tablaPagos(false)}</div>`;
}

/* =====================================================================
   Observador del estudiante (convivencia, académico, compromisos)
   ===================================================================== */
const TIPOS_OBS = ['Felicitación', 'Positiva', 'Convivencia', 'Académica', 'Compromiso', 'Citación a acudiente'];
let obsv = [];
async function prepObservador() {
  if (isFam()) { obsv = await all(() => db.from('observador').select('*').eq('estudiante_id', propio()).eq('anio', S.k.anio).order('fecha', { ascending: false })); return; }
  const gs = gruposVis(); if (!gs.length) { obsv = []; return; }
  if (!sel.g || !gs.find(g => g.id === sel.g)) sel.g = gs[0].id;
  const ids = estsDe(sel.g).map(e => e.id); obsv = [];
  for (const part of chunks(ids, 60)) obsv.push(...await all(() => db.from('observador').select('*').eq('anio', S.k.anio).in('estudiante_id', part).order('fecha', { ascending: false })));
}
const obsDe = eid => obsv.filter(o => o.estudiante_id === eid);
const tagObs = t => `<span class="tag ${t === 'Felicitación' ? 'felic' : t === 'Positiva' ? 'piar' : t === 'Convivencia' || t === 'Citación a acudiente' ? 't3' : 't2'}">${t === 'Felicitación' ? '⭐ ' : ''}${esc(t)}</span>`;
function filaObs(o, editable) {
  const puede = editable && (isDir() || o.creado_por === me?.id), borra = editable && ['rector', 'coordinador'].includes(ctx.rol);   // el observador tiene valor legal: solo coordinación o rectoría borran
  return `<li><div style="display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap"><span><strong>${fmtF(o.fecha)}</strong> ${tagObs(o.tipo)}${o.situacion ? ` <span class="tag t3">Situación ${esc(o.situacion)} (Ley 1620)</span>` : ''} <span class="muted">por ${esc(o.autor_nombre || '')}</span></span>
    ${borra ? `<button class="btn ghost sm" type="button" onclick="borrarObs('${o.id}')">Eliminar</button>` : ''}</div>
    <p style="margin:6px 0 0">${esc(o.descripcion)}</p>
    ${o.compromiso ? `<p class="muted" style="margin:4px 0 0"><strong>Compromiso:</strong> ${esc(o.compromiso)}</p>` : ''}
    ${puede ? `<label class="field" style="margin-top:6px"><span>Seguimiento</span><textarea onchange="setSegObs('${o.id}',this)">${esc(o.seguimiento || '')}</textarea></label>` : (o.seguimiento ? `<p class="muted" style="margin:4px 0 0"><strong>Seguimiento:</strong> ${esc(o.seguimiento)}</p>` : '')}</li>`;
}
function vObservador() {
  if (isFam()) {
    const e = est(propio());
    return head(`Observador de ${esc(e?.nombres || '')}`, `Anotaciones del año ${S.k.anio} registradas por el colegio.`, obsv.length ? `<button class="btn" type="button" onclick="verObservador('${propio()}')">Ver e imprimir</button>` : '') +
      `<div class="panel">${obsv.length ? `<ul class="list">${obsv.map(o => filaObs(o, false)).join('')}</ul>` : '<p class="muted">No hay anotaciones este año.</p>'}</div>`;
  }
  const gs = gruposVis(); if (!gs.length) return head('Observador') + sinGrupos();
  if (sel.oe && est(sel.oe)) {
    const e = est(sel.oe), l = obsDe(e.id);
    return head(`Observador de ${esc(nom(e))}`, `${esc(grupo(e.grupo_id)?.nombre || '')}. Año ${S.k.anio}.`,
      `<div class="toolbar" style="margin:0"><button class="btn ghost" type="button" onclick="sel.oe='';render()">Volver</button>${isDoc() ? '' : `<button class="btn ghost" type="button" onclick="verObservador('${e.id}')">Ver e imprimir</button>`}</div>`) +
      `<div class="panel"><h2>Nueva anotación</h2><div class="formgrid">
        ${fIn('oFec', 'Fecha', hoy(), 'type="date"')}
        <label class="field"><span>Tipo</span><select id="oTipo" >${TIPOS_OBS.map(t => opt(t, t === 'Felicitación' ? '⭐ Felicitación: reconocimiento especial (+15 gemas)' : t === 'Positiva' ? 'Positiva: buen comportamiento o avance del día (+5 gemas)' : t, 'Felicitación')).join('')}</select></label>
        <label class="field" id="oSitBox"><span>Situación según la Ley 1620 de 2013 (convivencia escolar)</span><select id="oSit"><option value="">No aplica</option><option value="Tipo I">Tipo I: conflicto manejado de forma inadecuada, sin daño al cuerpo o a la salud</option><option value="Tipo II">Tipo II: agresión o acoso repetido, o que causa daño al cuerpo o a la salud</option><option value="Tipo III">Tipo III: posible delito (se informa a la autoridad competente)</option></select></label>
        ${fTa('oDesc', 'Descripción de la situación', '', 'Qué ocurrió, cuándo y dónde. Escriba hechos, sin juicios.')}
        ${fTa('oComp', 'Compromiso o acción acordada (opcional)', '')}</div>
        <p class="muted" style="margin:8px 0 0">La anotación la ven los directivos, los docentes del curso, la familia y el estudiante. Escriba hechos, con respeto.</p>
        <div class="toolbar" style="margin-top:10px"><button class="btn" type="button" id="oBtn" onclick="busy('#oBtn', () => guardarObs('${e.id}'))">Guardar anotación</button></div></div>
      <div class="panel"><h2>Anotaciones del año (${l.length})</h2>${l.length ? `<ul class="list">${l.map(o => filaObs(o, true)).join('')}</ul>` : '<p class="muted">Sin anotaciones.</p>'}</div>`;
  }
  const es = estsDe(sel.g);
  return head('Observador del estudiante', 'Registro de convivencia, desempeño y compromisos. El acudiente puede consultarlo.') +
    `<div class="panel"><div class="toolbar"><label class="field"><span>Grupo</span><select onchange="sel.g=this.value;sel.oe='';go('observador')">${gs.map(x => opt(x.id, x.nombre, sel.g)).join('')}</select></label></div>
    ${es.length ? `<div class="tbl"><table><thead><tr><th>Estudiante</th><th>Anotaciones</th><th>Última</th><th></th></tr></thead><tbody>${es.map(e => { const l = obsDe(e.id); return `<tr><td>${esc(e.apellidos)} ${esc(e.nombres)}</td><td>${l.length}${l.some(o => o.tipo === 'Convivencia' || o.tipo === 'Citación a acudiente') ? ` <span class="tag t3">${l.filter(o => o.tipo === 'Convivencia' || o.tipo === 'Citación a acudiente').length} de convivencia</span>` : ''}</td><td>${l[0] ? fmtF(l[0].fecha) + ' ' + tagObs(l[0].tipo) : '—'}</td><td><button class="btn sm" type="button" onclick="abrirObs('${e.id}')">Abrir</button></td></tr>`; }).join('')}</tbody></table></div>` : '<div class="empty">Este grupo no tiene estudiantes activos.</div>'}</div>`;
}
function abrirObs(eid) { sel.oe = eid; render(); window.scrollTo(0, 0); }
async function guardarObs(eid) {
  const d = { estudiante_id: eid, colegio_id: ctx.colegio_id, anio: S.k.anio, fecha: vv('oFec') || hoy(), tipo: vv('oTipo'), descripcion: vv('oDesc'), compromiso: vv('oComp') || null, situacion: ($('#oSitBox') && !$('#oSitBox').hidden && vv('oSit')) || null };
  if (d.situacion === 'Tipo III' && !(await confirmar('Una situación Tipo III (posible delito) debe informarse de inmediato a la Policía de Infancia y Adolescencia o a la autoridad competente, y al comité escolar de convivencia (Ley 1620 de 2013). ¿Registrar la anotación?', 'Sí, registrar'))) return;
  if (!d.descripcion) return toast('Escriba la descripción de la situación');
  if (d.fecha > hoy()) return toast('La fecha de la anotación no puede ser posterior a hoy');
  const r = await guard(() => q(db.from('observador').insert(d).select().single()), 'Anotación guardada');
  if (r) { obsv.unshift(r); obsv.sort((a, b) => b.fecha.localeCompare(a.fecha)); render(); }
}
async function setSegObs(id, el) {
  const r = await guard(() => uno(db.from('observador').update({ seguimiento: el.value.trim() || null }).eq('id', id).select().single()), 'Seguimiento guardado');
  if (r) Object.assign(obsv.find(o => o.id === id), r);
}
async function borrarObs(id) {
  if (!await confirmar('¿Eliminar esta anotación del observador?')) return;
  const ok = await guard(async () => { await q(db.from('observador').delete().eq('id', id)); return true; }, 'Anotación eliminada');
  if (ok) { obsv = obsv.filter(o => o.id !== id); render(); }
}
function observadorHTML(eid) {
  const e = est(eid), g = grupo(e.grupo_id), l = obsDe(eid).slice().sort((a, b) => a.fecha.localeCompare(b.fecha));
  return `<section class="doc">${docHead('Observador del estudiante', `Año lectivo ${S.k.anio}`)}
  <div class="dgrid">${dato('Estudiante', nom(e))}${dato('Documento', `${e.tipo_doc} ${e.doc}`)}${dato('Curso', g?.nombre)}${dato('Director(a) de grupo', g?.director_nombre)}${dato('Acudiente', e.acudiente_nombre)}${dato('Anotaciones', String(l.length))}</div>
  ${l.length ? `<table><thead><tr><th>Fecha</th><th>Tipo</th><th>Descripción</th><th>Compromiso y seguimiento</th><th>Registró</th></tr></thead><tbody>
  ${l.map(o => `<tr><td>${fmtF(o.fecha)}</td><td>${esc(o.tipo)}</td><td>${esc(o.descripcion)}</td><td>${esc(o.compromiso || '')}${o.seguimiento ? `<br><em>${esc(o.seguimiento)}</em>` : ''}</td><td>${esc(o.autor_nombre || '')}</td></tr>`).join('')}</tbody></table>` : '<p>Sin anotaciones en el año.</p>'}
  <p class="dnote">Registro conforme al Manual de Convivencia institucional y la Ley 1620 de 2013.</p>
  ${firmas(['Director(a) de grupo', g?.director_nombre], ['Coordinación o rectoría', S.k.rector_nombre], ['Acudiente', e.acudiente_nombre])}</section>`;
}
function verObservador(eid) { showDocs(observadorHTML(eid), 'Observador'); }

/* =====================================================================
   PIAR (Decreto 1421 de 2017)
   ===================================================================== */
let piars = {};
async function prepPiar() {
  const ids = isAcud() ? [propio()] : S.ests.filter(e => e.piar && e.estado === 'Activo' && (isDir() || S.misGrupos.includes(e.grupo_id))).map(e => e.id);
  piars = {};
  if (ids.length) (await q(db.from('piar').select('*').eq('anio', S.k.anio).in('estudiante_id', ids))).forEach(p => piars[p.estudiante_id] = p.datos);
}
const GUIA_PIAR = `<section class="panel guide"><h2>Guía para construir el PIAR</h2><ol>
  <li>Elabórelo durante el primer trimestre del año, a partir de la valoración pedagógica del estudiante.</li>
  <li>Describa fortalezas, intereses y las barreras que limitan su aprendizaje y participación.</li>
  <li>Defina ajustes razonables por asignatura: en los objetivos, en la forma de enseñar y en la forma de evaluar.</li>
  <li>Acuerde los compromisos con la familia y firme el acta de acuerdo.</li>
  <li>Haga seguimiento cada periodo y actualícelo cada año.</li></ol>
  <p class="muted" style="margin-top:8px">Referencia: Decreto 1421 de 2017.</p></section>`;
function vPiar() {
  if (isAcud()) {
    const e = est(propio());
    return head(`PIAR de ${esc(e?.nombres || '')}`, 'Plan Individual de Ajustes Razonables acordado con el colegio.') +
      (piars[e?.id] ? `${isDoc() ? '' : `<div class="toolbar"><button class="btn" type="button" onclick="showDocs(piarHTML('${e.id}'),'PIAR')">Ver e imprimir</button></div>`}${piarHTML(e.id)}` : '<div class="panel empty">No hay un PIAR registrado para este año.</div>');
  }
  if (sel.piarE && est(sel.piarE)) return piarEditor(sel.piarE);
  const l = S.ests.filter(e => e.piar && e.estado === 'Activo' && (isDir() || S.misGrupos.includes(e.grupo_id)));
  return head('PIAR e inclusión', 'Plan Individual de Ajustes Razonables (Decreto 1421 de 2017) de los estudiantes que lo requieren.', puede('matricula') ? '<button class="btn" type="button" onclick="marcarPiar()">Marcar estudiantes que requieren PIAR</button>' : '') +
    `<div class="note pasos-piar"><strong>¿Cómo se hace el PIAR en Colegio-IA?</strong><ol style="margin:6px 0 0">
      <li><strong>Marcar al estudiante:</strong> ${puede('matricula') ? 'con el botón de arriba' : 'coordinación o secretaría'} (o en su ficha de matrícula, casilla "Requiere PIAR").</li>
      <li><strong>Construirlo:</strong> aparece en la lista de abajo; pulse "Iniciar PIAR" y llene la valoración, las barreras y los ajustes por asignatura. Lo hacen el docente de apoyo, el director de grupo y coordinación.</li>
      <li><strong>Acordar con la familia:</strong> se firma el acta de acuerdo; la familia lo ve en su cuenta.</li>
      <li><strong>Seguir cada periodo:</strong> los docentes registran avances; el boletín indica que el estudiante es valorado con ajustes razonables.</li></ol></div>` +
    `<div class="cols"><section class="panel"><h2>Estudiantes con PIAR</h2>${l.length ? `<ul class="list">${l.map(e => `<li style="display:flex;justify-content:space-between;gap:10px;align-items:center;flex-wrap:wrap"><span><strong>${esc(nom(e))}</strong><br><span class="muted">${esc(grupo(e.grupo_id)?.nombre || '')}${e.condicion_especial ? ' · ' + esc(e.condicion_especial) : ''} · ${piars[e.id] ? (piars[e.id].acta ? 'con acta de acuerdo firmada' : 'en construcción') : 'sin iniciar'}</span></span><button class="btn sm" type="button" onclick="abrirPiar('${e.id}')">${piars[e.id] ? 'Abrir PIAR' : 'Iniciar PIAR'}</button></li>`).join('')}</ul>` : '<p class="muted">No hay estudiantes marcados. Márquelos desde la ficha de matrícula.</p>'}</section>${GUIA_PIAR}</div>`;
}
function marcarPiar() {
  const es = S.ests.filter(e => e.estado === 'Activo' && !e.control).sort((a, b) => (grupo(a.grupo_id)?.grado ?? 0) - (grupo(b.grupo_id)?.grado ?? 0) || nom(a).localeCompare(nom(b), 'es'));
  openModal('Estudiantes que requieren PIAR', `<p class="muted">Marque a quienes tienen un diagnóstico o barreras para el aprendizaje que requieren ajustes razonables. Al guardar aparecen en PIAR e inclusión.</p>
    <input type="search" placeholder="Buscar estudiante" oninput="filtrarFilas(this.value)" style="width:100%;margin-bottom:8px">
    <div style="max-height:55vh;overflow:auto">${es.map(e => `<label class="chk fila-busca" style="display:flex" data-n="${esc(nom(e).toLowerCase())}"><input type="checkbox" class="pmP" value="${e.id}" ${e.piar ? 'checked' : ''}> ${esc(nom(e))} <span class="muted">· ${esc(grupo(e.grupo_id)?.nombre || '')}</span></label>`).join('')}</div>
    <div class="modal-foot"><button class="btn ghost" type="button" onclick="closeModal()">Cancelar</button><button class="btn" type="button" id="pmBtn" onclick="guardarMarcaPiar()">Guardar</button></div>`);
}
async function guardarMarcaPiar() {
  const cambios = [...document.querySelectorAll('.pmP')].filter(x => !!est(x.value)?.piar !== x.checked);
  if (!cambios.length) return closeModal();
  const ok = await busy('#pmBtn', () => guard(async () => { for (const x of cambios) { const r = await uno(db.from('estudiantes').update({ piar: x.checked }).eq('id', x.value).select('id,piar').single()); Object.assign(est(x.value), r); } return true; }, `${cambios.length} estudiante(s) actualizados`));
  if (ok) { closeModal(); await go('piar'); }
}
async function abrirPiar(eid) { const e = est(eid); if (!e) return; toast('Abriendo el PIAR…'); await guard(() => cargarGrupo(e.grupo_id)); sel.piarE = eid; closeModal(); go('piar'); }
function piarEditor(eid) {
  const e = est(eid), g = grupo(e.grupo_id), p = piars[eid] || { fecha: hoy(), elabora: '', fortalezas: '', intereses: '', barreras: '', apoyos: '', familia: '', ajustes: {}, seguimiento: {}, acta: false };
  const ta = (id, l, v, ph) => `<label class="field full"><span>${l}</span><textarea id="${id}" placeholder="${ph || ''}">${esc(v || '')}</textarea></label>`;
  return head(`PIAR de ${esc(e.nombres)}`, `${esc(g?.nombre || '')}. ${e.condicion_especial ? 'Condición: ' + esc(e.condicion_especial) + '. ' : ''}Los cambios se guardan con el botón al final.`,
    `<div class="toolbar" style="margin:0"><button class="btn ghost" type="button" onclick="sel.piarE='';render()">Volver</button><button class="btn ghost" type="button" onclick="guardarPiar('${eid}',true)">Vista de impresión</button></div>`) +
  `<div class="panel"><h2>Caracterización</h2><div class="formgrid">${fIn('pF', 'Fecha de elaboración', p.fecha, 'type="date"')}${fIn('pEl', 'Elaborado por', p.elabora)}
    ${ta('pFo', 'Fortalezas', p.fortalezas, 'Qué hace bien, cómo aprende mejor.')}${ta('pIn', 'Intereses', p.intereses)}${ta('pBa', 'Barreras para el aprendizaje y la participación', p.barreras)}</div></div>
  <div class="panel"><h2>Ajustes razonables por ${g?.nivel === 'preescolar' ? 'dimensión' : 'asignatura'}</h2><div class="formgrid">${(g ? asigsDe(g) : []).map(a => ta('aj-' + a.id, esc(a.nombre), (p.ajustes || {})[a.id], 'Objetivos, didáctica y evaluación ajustados.')).join('')}</div></div>
  <div class="panel"><h2>Apoyos y compromisos</h2><div class="formgrid">${ta('pAp', 'Apoyos requeridos', p.apoyos)}${ta('pFa', 'Compromisos de la familia', p.familia)}</div></div>
  <div class="panel"><h2>Seguimiento por periodo</h2><div class="formgrid">${periodos().map(x => ta('sg-' + x.n, 'Periodo ' + x.n, (p.seguimiento || {})[x.n])).join('')}</div>
    <label class="field chk" style="margin-top:12px"><input id="pAc" type="checkbox" ${p.acta ? 'checked' : ''}> Acta de acuerdo firmada con la familia</label>
    <div class="toolbar" style="margin-top:14px"><button class="btn" type="button" onclick="guardarPiar('${eid}')">Guardar PIAR</button></div></div>`;
}
async function guardarPiar(eid, ver) {
  const g = grupo(est(eid).grupo_id), aj = {}, sg = {};
  (g ? asigsDe(g) : []).forEach(a => aj[a.id] = $('#aj-' + a.id).value.trim()); periodos().forEach(x => sg[x.n] = $('#sg-' + x.n).value.trim());
  const datos = { fecha: vv('pF'), elabora: vv('pEl'), fortalezas: vv('pFo'), intereses: vv('pIn'), barreras: vv('pBa'), apoyos: vv('pAp'), familia: vv('pFa'), ajustes: aj, seguimiento: sg, acta: vv('pAc') };
  const ok = await guard(() => q(db.from('piar').upsert({ colegio_id: ctx.colegio_id, estudiante_id: eid, anio: S.k.anio, datos }, { onConflict: 'estudiante_id,anio' })), 'PIAR guardado');
  if (ok !== undefined) { piars[eid] = datos; if (ver) showDocs(piarHTML(eid), 'PIAR'); }
}
function piarHTML(eid) {
  const e = est(eid), g = grupo(e.grupo_id), p = piars[eid]; if (!p) return '';
  const blk = (t, v) => `<div class="dobs"><span>${t}</span><p>${esc(v || 'Sin información registrada.')}</p></div>`;
  return `<section class="doc">${docHead('Plan Individual de Ajustes Razonables', `PIAR, Decreto 1421 de 2017<br>Año ${S.k.anio}`)}
  <div class="dgrid">${dato('Estudiante', nom(e))}${dato('Documento', `${e.tipo_doc} ${e.doc}`)}${dato('Grado', g?.nombre)}${dato('Fecha de elaboración', fmtF(p.fecha))}${dato('Elaborado por', p.elabora)}${dato('Acta de acuerdo', p.acta ? 'Firmada' : 'Pendiente')}</div>
  ${blk('Condición', e.condicion_especial)}${blk('Fortalezas', p.fortalezas)}${blk('Intereses', p.intereses)}${blk('Barreras para el aprendizaje y la participación', p.barreras)}
  <h3 style="margin-top:14px;color:#0B508B">Ajustes razonables</h3><table><thead><tr><th>Área</th><th>Ajustes</th></tr></thead><tbody>${(g ? asigsDe(g) : []).filter(a => (p.ajustes || {})[a.id]).map(a => `<tr><td>${esc(a.nombre)}</td><td>${esc(p.ajustes[a.id])}</td></tr>`).join('') || '<tr><td colspan="2">Sin ajustes registrados.</td></tr>'}</tbody></table>
  ${blk('Apoyos requeridos', p.apoyos)}${blk('Compromisos de la familia', p.familia)}
  <h3 style="margin-top:14px;color:#0B508B">Seguimiento</h3><table><tbody>${periodos().map(x => `<tr><td>Periodo ${x.n}</td><td>${esc((p.seguimiento || {})[x.n] || '—')}</td></tr>`).join('')}</tbody></table>
  ${firmas([tRec(), S.k.rector_nombre], ['Docente', ''], ['Acudiente', acudDe(eid)[0]?.nombres || e.acudiente_nombre || ''])}</section>`;
}

/* =====================================================================
   Panel de la plataforma (administración de Colegio-IA)
   ===================================================================== */
/* =====================================================================
   Suscripción de Colegio-IA: aviso, pago en línea con Bold y acceso cerrado por pago
   ===================================================================== */
const SOPORTE_TEL = '3044375758';
const valorDeuda = e => (e?.valor_mes || 0) * (e?.en_prueba ? 1 : Math.max(1, e?.meses_debe || 1));
const waSoporte = (e, l = 'WhatsApp de soporte') => waBtn(e?.whatsapp || SOPORTE_TEL, `Hola. Soy de ${ctx?.colegios?.nombre || 'un colegio'} y necesito ayuda con el pago de la suscripción de Colegio-IA.`, l);
async function copiarTexto(t) { try { await navigator.clipboard.writeText(t); toast('Copiado'); } catch { toast(t); } }
function avisoCobro() {
  const e = S.estado, d = e.dias;
  return `<div class="note bloqueo cuenta-reg"><strong>Pago de Colegio-IA pendiente: ${d <= 1 ? 'hoy es el último día' : `quedan ${d} días`} para pagar.</strong> La suscripción está pagada hasta el ${fechaLarga(e.pagado_hasta)}. Si el pago no se confirma, al terminar el día 5 del mes (a las 12 de la noche) se cierra el acceso de todo el colegio, docentes y familias incluidos. La información queda guardada.
    <div class="toolbar" style="margin:8px 0 0">${esRector() ? '<button class="btn" type="button" onclick="pagarSuscripcion()">Pagar ahora con Bold</button>' : '<span class="muted">El pago lo hace la rectoría.</span>'}${waSoporte(e)}</div></div>`;
}
function panelSuscripcion(r) {
  const x = S.susc; if (!x) return `<p>Paquete para ${r.activos ?? 0} estudiantes activos.</p>`;
  if (x.demo) return '<p><span class="tag">Colegio de demostración</span> Sin cobro.</p>';
  if (S.k?.interna) return '<p><span class="tag ok-tag">Institución interna de SkyNet Genesis</span> Activa de forma permanente, sin prueba, sin cobro y sin límite de estudiantes.</p>';
  if (x.en_prueba) return `<p><span class="tag t2">Prueba gratis</span> Hasta el <strong>${fechaLarga(x.prueba_hasta)}</strong> (${x.dias_prueba === 0 ? 'termina hoy' : x.dias_prueba === 1 ? 'queda 1 día' : `quedan ${x.dias_prueba} días`}).</p>
    <p>Plan hasta <strong>${(+x.plan_max).toLocaleString("es-CO")} estudiantes</strong>: <strong>${cop(x.valor)} al mes</strong>, con todos los módulos y usuarios ilimitados. Estudiantes activos: ${nf(x.activos)}.</p>
    <p class="muted">El primer pago cubre el mes en que termina la prueba. Si no se paga, al terminar la prueba se cierra el acceso, pero la información queda guardada.</p>
    ${esRector() ? `<div class="toolbar"><button class="btn" type="button" onclick="pagarSuscripcion()">Pagar el primer mes</button><button class="btn ghost" type="button" onclick="formAmpliarPlan()">Cambiar a un plan mayor</button>${waAsesor()}</div>` : '<p class="muted">Los pagos y el plan los maneja la rectoría.</p>'}`;
  const tag = { activa: x.meses_pendientes > 0 ? '<span class="tag t2">Mes en curso por pagar</span>' : '<span class="tag">Al día</span>', aviso: '<span class="tag t3">Pago vencido: aviso de suspensión</span>', cerrada: '<span class="tag t3">Cerrada por pago</span>' }[x.cobro] || '';
  return `<p>Plan hasta <strong>${(+x.plan_max).toLocaleString("es-CO")} estudiantes</strong>: <strong>${cop(x.valor)} al mes</strong>. Incluye todos los módulos y usuarios ilimitados para docentes, familias y directivos.</p>
    <p>Estudiantes activos: <strong>${nf(x.activos)} de ${nf(x.plan_max)}</strong>${x.activos >= x.plan_max ? ' <span class="tag t3">Plan completo</span>' : ''}</p>
    <p>${tag} Pagado hasta el <strong>${fechaLarga(x.pagado_hasta)}</strong>.</p>
    <p class="muted">Cada mes se paga por anticipado. Si el mes no se ha pagado, del día 1 al 5 aparece un aviso y al terminar el día 5 se cierra el acceso del colegio hasta que se confirme el pago.</p>
    ${esRector() ? '<div class="toolbar"><button class="btn" type="button" onclick="pagarSuscripcion()">Pagar suscripción</button><button class="btn ghost" type="button" onclick="formAmpliarPlan()">Cambiar el plan (ampliar o bajar)</button></div>' : '<p class="muted">Los pagos y el plan los maneja la rectoría.</p>'}
    ${x.ultimos?.length ? `<h3>Pagos recibidos</h3><div class="tbl"><table><tbody>${x.ultimos.map(p => `<tr><td>${mesTxt(p.mes)}</td><td>${cop(p.valor)}</td><td>${esc(p.medio || '')}</td><td><button class="btn ghost sm" type="button" onclick="reciboSusc('${p.id}')">Recibo</button></td></tr>`).join('')}</tbody></table></div>` : ''}`;
}
async function pagarSuscripcion() {
  const e = S.estado = await q(db.rpc('estado_colegio', { p_colegio: ctx.colegio_id })).catch(() => S.estado);
  if (!e) return toast('No se pudo consultar el estado de la suscripción');
  const meses = e.en_prueba ? 1 : Math.max(1, e.meses_debe || 1), valor = valorDeuda(e);
  // El colegio le paga a SkyNet Genesis solo en línea con Bold; el pago se registra automáticamente
  openModal('Pagar la suscripción de Colegio-IA', `<p>Valor a pagar: <strong>${cop(valor)}</strong> (${meses} ${meses === 1 ? 'mes' : 'meses'} del plan hasta ${(+e.plan_max).toLocaleString("es-CO")} estudiantes). ${e.en_prueba ? `Su prueba gratis va hasta el ${fechaLarga(e.prueba_hasta)}; este primer pago cubre el mes en que termina la prueba.` : `Pagado hasta el ${fechaLarga(e.pagado_hasta)}.`}</p>
    <p><button class="btn" type="button" onclick="pagarBoldSusc(this)">Pagar en línea con Bold</button></p>
      <p class="muted">Tarjeta, PSE, Nequi o Bancolombia. El pago se registra automáticamente: apenas Bold lo apruebe (puede tardar unos minutos), la suscripción queda al día y el recibo aparece en Parametrización. No necesita enviar comprobantes.</p>
    <div class="modal-foot">${waSoporte(e)}<button class="btn ghost" type="button" onclick="closeModal()">Cerrar</button></div>`);
}
// Pago de la suscripción con Bold (conversación "Pagos automáticos Bold", 10 oct 2026).
// El firmador propio de skynetgenesis.com arma la orden; Bold avisa a bold-webhook.php, que llama a bold_pago_aprobado en Neon.
// No volver al enlace fijo bold_url.
async function pagarBoldSusc(btn) {
  const e = S.estado || {}, m = e.en_prueba ? 1 : Math.max(1, Math.min(12, e.meses_debe || 1)), pm = e.plan_max || 0;
  // más de 1.000 estudiantes: plan por cada 100 (g1100, g1200… hasta g3000 en el firmador)
  const pl = pm <= 100 ? 'g100' : pm <= 250 ? 'g250' : pm <= 500 ? 'g500' : pm <= 1000 ? 'g1000' : pm <= 3000 ? 'g' + Math.ceil(pm / 100) * 100 : null;
  if (!pl) return toast('Para planes de más de 3.000 estudiantes escríbanos por WhatsApp');
  if (btn) { btn.disabled = true; btn.textContent = 'Abriendo Bold…'; }
  try {
    const qs = new URLSearchParams({ plan: 'genesis:' + pl, empresa: ctx.colegio_id, meses: String(m), org: (ctx.colegios?.nombre || '').slice(0, 40), volver: location.origin + '/' });
    const r = await fetch('https://skynetgenesis.com/bold-firma.php?' + qs.toString(), { cache: 'no-store' }), d = await r.json();
    if (!r.ok || !d.ok) { if (/plan/i.test(d.error || '')) return toast('Su plan aún no se puede pagar en línea. Escríbanos por WhatsApp al 304 437 5758 y lo activamos.'); throw new Error(d.error || 'firma'); }
    if (!window.BoldCheckout) await new Promise((ok, ko) => { const sc = document.createElement('script'); sc.src = 'https://checkout.bold.co/library/boldPaymentButton.js'; sc.onload = ok; sc.onerror = ko; document.head.appendChild(sc); });
    new window.BoldCheckout({ orderId: d.orderId, currency: d.currency, amount: String(d.amount), apiKey: d.apiKey, integritySignature: d.signature, description: d.description, redirectionUrl: d.redirectionUrl }).open();
  } catch { toast('No se pudo abrir el pago con Bold. Intente de nuevo o escríbanos por WhatsApp.'); }
  finally { if (btn) { btn.disabled = false; btn.textContent = 'Pagar en línea con Bold'; } }
}
function pantallaCerrada() {
  modo = 'cerrado'; mostrarApp(); const e = S.estado || {};
  $('#ctxBox').innerHTML = ctxs.length > 1
    ? `<label class="role"><span class="muted" style="font-size:.85rem">Colegio y perfil</span><select class="ctx" onchange="entrarContexto(this.value)">${ctxs.map(m => opt(m.id, ctxLabel(m), ctx.id)).join('')}</select></label>`
    : `<div class="who"><strong>${esc(ctx.colegios.nombre)}</strong><br>${esc(quien())}</div>`;
  $('#nav').innerHTML = '';
  $('#foot').innerHTML = `${esc(me?.email || '')}<br><button class="btn ghost sm" type="button" onclick="doLogout()">Cerrar sesión</button><div style="margin-top:10px">${sgFirma()}</div>`;
  // v0.22 (simulación del ciclo, 31 oct): familias, estudiantes y docentes no ven el cobro de la suscripción ni el asesor de ventas
  if (!e.directivo && !isTes()) {
    $('#view').innerHTML = `<div class="panel cerrado"><h1>Colegio-IA no está disponible en este momento</h1>
      <p>El acceso de <strong>${esc(ctx.colegios.nombre)}</strong> está cerrado temporalmente. <strong>Su información está guardada.</strong></p>
      <p>Para más información, comuníquese con la secretaría o la rectoría del colegio${(S.k?.telefono || ctx.colegios?.telefono) ? ` al <strong>${esc(S.k?.telefono || ctx.colegios?.telefono)}</strong>` : ''}.</p>
      <div class="toolbar" style="margin-top:12px">${(S.k?.telefono || ctx.colegios?.telefono) ? waBtn(S.k?.telefono || ctx.colegios?.telefono, `Hola. Escribo de ${ctx.colegios.nombre}: Colegio-IA aparece cerrado. ¿Me pueden informar cuándo se restablece?`, 'Escribir al colegio por WhatsApp') : ''}<button class="btn ghost" type="button" onclick="location.reload()">Volver a intentar</button></div></div>`;
    return;
  }
  $('#view').innerHTML = e.en_prueba ? `<div class="panel cerrado"><h1>Terminó su prueba gratis de 15 días</h1>
    <p>Gracias por probar Colegio-IA en <strong>${esc(ctx.colegios.nombre)}</strong>. <strong>Toda la información que registró está guardada.</strong> Para seguir usándola, pague el primer mes del plan en línea; el acceso se abre apenas Bold confirme el pago.</p>
    ${esRector() ? `<p>Valor del primer mes: <strong>${cop(valorDeuda(e))}</strong> (plan hasta ${(+e.plan_max).toLocaleString("es-CO")} estudiantes).</p><div class="toolbar"><button class="btn" type="button" onclick="pagarSuscripcion()">Pagar en línea con Bold</button></div>` : '<p>El pago lo hace la rectoría del colegio.</p>'}
    <div class="toolbar" style="margin-top:12px">${waAsesor()}<button class="btn ghost" type="button" onclick="location.reload()">Ya se confirmó el pago: entrar</button></div></div>` : `<div class="panel cerrado"><h1>Acceso suspendido por falta de pago</h1>
    <p>La suscripción de Colegio-IA de <strong>${esc(ctx.colegios.nombre)}</strong> está pagada hasta el ${fechaLarga(e.pagado_hasta)}. Como el pago del mes no se registró, al terminar el día 5 se cerró el acceso de todo el colegio.</p>
    <p><strong>La información del colegio está completa y segura.</strong> El acceso se restablece en cuanto se confirme el pago.</p>
    ${esRector() ? `<p>Valor a pagar: <strong>${cop(valorDeuda(e))}</strong>. El pago se hace en línea con Bold y el acceso se restablece automáticamente.</p><div class="toolbar"><button class="btn" type="button" onclick="pagarSuscripcion()">Pagar ahora</button></div>`
      : '<p>El pago lo hace la rectoría del colegio.</p>'}
    <div class="toolbar" style="margin-top:12px">${waSoporte(e)}<button class="btn ghost" type="button" onclick="location.reload()">Ya se confirmó el pago: entrar</button></div></div>`;
}
function reciboSusc(id) {
  const p = (S.susc?.ultimos || []).find(x => x.id === id); if (!p) return;
  showDocs(`<section class="doc"><header class="dh"><div><div class="dh-inst">SkyNet Genesis</div><div class="dh-meta">soporte@skynetgenesis.com · WhatsApp 304 437 5758</div></div><div class="dh-t"><strong>Recibo de pago</strong><br>${fmtF(p.fecha)}</div></header>
    <div class="dgrid">${dato('Cliente', S.k.nombre)}${dato('NIT', S.k.nit)}${dato('Servicio', 'Suscripción de Colegio-IA, gestión escolar')}${dato('Periodo', mesTxt(p.mes))}${dato('Medio de pago', (p.medio || '') + (p.referencia ? ` (${p.referencia})` : ''))}${dato('Valor', cop(p.valor))}</div>
    <p class="dnote">Recibimos a satisfacción el pago de la suscripción del periodo indicado.</p></section>`, 'Recibo de suscripción', `Recibo Colegio-IA ${mesTxt(p.mes)}`);
}

let plat = [], pruebas = [];
let visitas = [];
let platComps = [], platCfg = {};
async function prepPlataforma() { plat = await q(db.rpc('plataforma_resumen')); pruebas = await q(db.rpc('plataforma_pruebas_lista')).catch(() => []) || []; platComps = await q(db.from('plataforma_comprobantes').select('id,colegio_id,meses,valor,referencia,enviado_por,creado_en').eq('estado', 'Pendiente').order('creado_en')).catch(() => []); platCfg = (await q(db.from('plataforma_config').select('*').eq('id', 1)).catch(() => []))[0] || {}; visitas = await q(db.from('demo_visitas').select('*').order('fecha', { ascending: false }).range(0, 99)).catch(() => []); cambiosPlan = await q(db.from('plataforma_cambios_plan').select('*').order('creado_en', { ascending: false }).range(0, 49)).catch(() => []) || []; }
function vPlataforma() {
  const total = plat.filter(c => c.activo && !c.demo).reduce((s, c) => s + c.valor_mensual, 0);
  return head('Colegios', 'Alta de colegios, estudiantes activos y valor mensual de cada suscripción.', `<button class="btn ghost" type="button" onclick="verCuentas()">🔐 Cuentas y accesos</button><button class="btn" type="button" onclick="formColegio()">Nuevo colegio</button>`) +
    `<div class="stats"><div class="stat"><div class="n">${plat.filter(c => c.activo).length}</div><div class="l">Colegios activos</div></div>
      <div class="stat"><div class="n">${nf(plat.reduce((s, c) => s + c.estudiantes_activos, 0))}</div><div class="l">Estudiantes activos</div></div>
      <div class="stat"><div class="n">${cop(total)}</div><div class="l">Facturación mensual estimada</div></div></div>
    <div class="panel">${plat.length ? `<div class="tbl"><table><thead><tr><th>Colegio</th><th>Ciudad</th><th>Año</th><th>Estudiantes / plan</th><th>Valor mensual</th><th>Desde</th><th>Pagado hasta</th><th>Estado de pago</th><th>Acceso</th><th></th></tr></thead><tbody>
      ${plat.map(c => `<tr class="${c.activo ? '' : 'dim'}"><td><strong>${esc(c.nombre)}</strong></td><td>${esc(c.ciudad || '')}</td><td>${c.anio}</td><td>${c.estudiantes_activos}${c.interna ? '' : ` de ${c.plan_max ?? '—'}`}${c.demo ? ' <span class="tag">Demo</span>' : ''}${c.interna ? ` <span class="tag ok-tag" title="${esc(c.interna_motivo || '')}">Interna</span>` : ''}</td><td>${c.demo || c.interna ? '<span class="muted">Sin cobro</span>' : cop(c.valor_mensual)}</td><td>${fmtF(c.creado_en)}</td>
        <td>${c.demo ? '<span class="muted">No aplica</span>' : c.interna ? '<span class="muted">Permanente</span>' : `${c.prueba_hasta && c.prueba_hasta >= hoy() ? `<span class="muted">En prueba gratis hasta el</span> ${fmtF(c.prueba_hasta)}` : fmtF(c.pagado_hasta)} <button class="linkbtn" type="button" onclick="formPagadoHasta('${c.colegio_id}')">Cambiar</button>`}</td><td>${c.demo ? '' : c.interna ? '<span class="tag">Activa</span>' : estadoCobroTag(c)}${c.comprobante_id ? ` <button class="btn sm" type="button" onclick="revisarCompPlat('${c.comprobante_id}')">Revisar comprobante</button>` : ''}</td>
        <td>${c.activo ? 'Activo' : 'Suspendido'}</td><td style="white-space:nowrap">${c.interna ? '' : `<button class="btn sm" type="button" onclick="formPagoSusc('${c.colegio_id}')">Registrar pago</button> <button class="btn ghost sm" type="button" onclick="formPlanColegio('${c.colegio_id}')">Plan</button> `}${c.demo ? '' : `<button class="btn ghost sm" type="button" onclick="marcarInterna('${c.colegio_id}',${!c.interna})">${c.interna ? 'Quitar interna' : 'Hacer interna'}</button> `}<button class="btn ghost sm" type="button" onclick="toggleColegio('${c.colegio_id}',${!c.activo})">${c.activo ? 'Suspender' : 'Reactivar'}</button></td></tr>`).join('')}</tbody></table></div>` : '<div class="empty">Aún no hay colegios. Cree el primero.</div>'}</div>
    ${panelManualesPlat()}${panelCambiosPlat()}${panelPruebasPlat()}${panelCompsPlat()}${panelCfgPlat()}
    <div class="panel"><h2>Personas que probaron la demostración</h2>${visitas.length ? `<div class="tbl"><table><thead><tr><th>Fecha</th><th>Nombre</th><th>Correo</th><th>Perfil</th></tr></thead><tbody>${visitas.map(v => `<tr><td>${fechaHora(v.fecha)}</td><td>${esc(v.nombre || '')}</td><td>${esc(v.email || '')}</td><td>${{ coordinador: 'Directivo', docente: 'Docente', acudiente: 'Acudiente' }[v.rol] || esc(v.rol)}</td></tr>`).join('')}</tbody></table></div>` : '<p class="muted">Aún nadie ha probado la demostración. Comparta el enlace de Colegio-IA y pídales que pulsen "Probar la demostración".</p>'}</div>
    <p class="muted">Planes: hasta 100 estudiantes $120.000; hasta 250, $220.000; hasta 500, $350.000; hasta 1.000, $550.000 al mes; más de 1.000, $40.000 adicionales por cada 100. Cada colegio puede matricular hasta el tope de su plan. Cada mes se paga por anticipado: si el mes no se ha pagado, el día 5 se cierra el acceso del colegio hasta confirmar el pago. Al registrar un pago o cambiar la fecha de «Pagado hasta», el acceso se restablece de inmediato.</p>`;
}
const estadoCobroTag = c => c.prueba_hasta && c.prueba_hasta >= hoy() && c.cobro !== 'suspendido' ? '<span class="tag t2">Prueba gratis</span>' : c.cobro === 'cerrada' ? '<span class="tag t3">Cerrada por pago</span>' : c.cobro === 'aviso' ? `<span class="tag t2">Aviso: ${c.dias} ${c.dias === 1 ? 'día' : 'días'}</span>` : c.cobro === 'suspendido' ? '<span class="tag">Suspendido</span>' : '<span class="tag">Activa</span>';
function panelCompsPlat() {
  if (!platComps.length) return '';
  return `<div class="panel"><h2>Comprobantes de pago por revisar <span class="badge">${platComps.length}</span></h2><div class="tbl"><table><thead><tr><th>Colegio</th><th>Enviado</th><th>Valor</th><th>Meses</th><th>Referencia</th><th></th></tr></thead><tbody>
    ${platComps.map(x => `<tr><td><strong>${esc(plat.find(c => c.colegio_id === x.colegio_id)?.nombre || '')}</strong><br><span class="muted">${esc(x.enviado_por || '')}</span></td><td>${fechaHora(x.creado_en)}</td><td>${cop(x.valor)}</td><td>${x.meses}</td><td>${esc(x.referencia || '')}</td>
      <td style="white-space:nowrap"><button class="btn sm" type="button" onclick="revisarCompPlat('${x.id}')">Revisar</button></td></tr>`).join('')}</tbody></table></div></div>`;
}
async function revisarCompPlat(id) {
  const x = platComps.find(c => c.id === id); if (!x) return toast('El comprobante ya fue revisado');
  const im = await guard(() => q(db.from('plataforma_comprobantes').select('imagen').eq('id', id).single()));
  const c = plat.find(k => k.colegio_id === x.colegio_id);
  openModal(`Comprobante: ${c?.nombre || ''}`, `<p>Valor: <strong>${cop(x.valor)}</strong> por ${x.meses} ${x.meses === 1 ? 'mes' : 'meses'} · Referencia: ${esc(x.referencia || '—')} · Enviado por ${esc(x.enviado_por || '')} el ${fechaHora(x.creado_en)}.</p>
    <p class="muted">Verifique en su banco que el dinero llegó. Al confirmar, la suscripción avanza ${x.meses} ${x.meses === 1 ? 'mes' : 'meses'} desde el ${fmtF(c?.pagado_hasta)}, el acceso se restablece y el colegio puede descargar su recibo. La foto se borra al decidir.</p>
    ${im?.imagen ? `<img src="${imgSrc(im.imagen)}" alt="Comprobante" style="max-width:100%;border:1px solid var(--line);border-radius:6px">` : '<p class="muted">Sin foto adjunta.</p>'}
    <div class="modal-foot"><button class="btn ghost" type="button" onclick="decidirCompPlat('${id}', false)">Rechazar</button><button class="btn" type="button" onclick="decidirCompPlat('${id}', true)">Confirmar pago</button></div>`);
}
async function decidirCompPlat(id, aprobar) {
  const resp = aprobar ? null : await pedirTexto('Motivo del rechazo (el colegio lo verá):');
  if (!aprobar && !resp) return;
  const r = await guard(() => q(db.rpc('plataforma_revisar_comprobante', { p_id: id, p_aprobar: aprobar, p_respuesta: resp })), aprobar ? 'Pago confirmado: el colegio quedó al día' : 'Comprobante rechazado');
  if (r) { closeModal(); await guard(prepPlataforma); render(); }
}
function formPagadoHasta(id) {
  const c = plat.find(x => x.colegio_id === id);
  openModal(`Pagado hasta: ${c.nombre}`, `<p class="muted">Al cambiar la fecha, el acceso del colegio se ajusta de inmediato: activo hasta esa fecha; los 5 días siguientes el colegio ve el aviso de pago y al terminar el quinto día se cierra el acceso. Lo normal es el último día del mes pagado.</p>
    <div class="formgrid">${fIn('phFec', 'Pagado hasta', c.pagado_hasta || hoy(), 'type="date"')}</div>
    <div class="modal-foot"><button class="btn ghost" type="button" onclick="closeModal()">Cancelar</button><button class="btn" type="button" onclick="guardarPagadoHasta('${id}')">Guardar</button></div>`);
}
async function guardarPagadoHasta(id) {
  const f = vv('phFec'); if (!f) return toast('Elija la fecha');
  const ok = await guard(async () => { await q(db.rpc('plataforma_pagado_hasta', { p_colegio: id, p_fecha: f })); return true; }, 'Fecha guardada');
  if (ok) { closeModal(); await guard(prepPlataforma); render(); }
}
function panelCfgPlat() {
  return `<div class="panel"><h2>Datos de pago que ven los colegios</h2><p class="muted">Los colegios le pagan la suscripción únicamente en línea con Bold. El botón usa el firmador de skynetgenesis.com y el pago se aplica solo.</p><div class="formgrid">${fIn('cfWa', 'WhatsApp de soporte', platCfg.whatsapp || SOPORTE_TEL)}</div>
    <div class="toolbar" style="margin-top:10px"><button class="btn" type="button" onclick="guardarCfgPlat()">Guardar datos de pago</button></div></div>`;
}
async function guardarCfgPlat() {
  const d = { llave: null, titular: null, whatsapp: vv('cfWa') || SOPORTE_TEL, actualizado_en: new Date().toISOString() };
  const ok = await guard(async () => { await uno(db.from('plataforma_config').update(d).eq('id', 1).select('id')); return true; }, 'Datos de pago guardados');
  if (ok) { await guard(prepPlataforma); render(); }
}
function formColegio() {
  openModal('Nuevo colegio', `<div class="formgrid">
    <label class="field"><span>Nombre del colegio</span><input id="cNom"></label>
    <label class="field"><span>Ciudad</span><input id="cCiu"></label>
    <label class="field"><span>Rector(a)</span><input id="cRec"></label>
    <label class="field"><span>Correo del rector(a)</span><input id="cEmail" type="email"></label>
    <label class="field"><span>Teléfono del rector(a), para WhatsApp</span><input id="cTel" inputmode="tel"></label>
    <label class="field"><span>Año lectivo inicial</span><select id="cAnio">${[0, 1].map(i => { const y = new Date().getFullYear() + i; return opt(y, y + (i ? ' (si el colegio inicia con Colegio-IA el próximo año)' : ' (en curso)'), new Date().getFullYear()); }).join('')}</select></label></div>
    <p class="muted">El año lectivo va del 1 de enero al 31 de diciembre.</p>
    <p class="muted">Se crea el colegio con el plan de estudios base y una invitación para el rector(a).</p>
    <div class="modal-foot"><button class="btn ghost" type="button" onclick="closeModal()">Cancelar</button><button class="btn" type="button" onclick="crearColegio()">Crear colegio</button></div>`);
}
async function crearColegio() {
  const d = { p_nombre: $('#cNom').value.trim(), p_ciudad: $('#cCiu').value.trim(), p_rector_nombre: $('#cRec').value.trim(), p_rector_email: $('#cEmail').value.trim(), p_anio: +$('#cAnio').value };
  const tel = $('#cTel').value.trim();
  if (!d.p_nombre || !d.p_rector_nombre || !correoOk(d.p_rector_email)) return toast('Completa nombre del colegio, rector(a) y un correo válido');
  const r = await guard(() => q(db.rpc('crear_colegio', d)), 'Colegio creado');
  if (!r) return;
  const url = location.origin + location.pathname;
  const txt = `Hola, ${d.p_rector_nombre}. Bienvenido(a) a Colegio-IA.\n\n1. Entre a ${url}\n2. Elija "Cree su cuenta" y regístrese con este correo: ${d.p_rector_email.toLowerCase()}\n3. Escriba el código de activación: ${r.codigo}\n\nEl colegio queda listo para el año lectivo ${r.anio}. Desde su cuenta podrá configurar el colegio, crear grupos, matricular estudiantes e invitar a su equipo.`;
  await guard(prepPlataforma);
  openModal('Colegio creado', `<p>Envíe este mensaje al rector(a):</p><textarea id="invTxt" readonly style="min-height:170px">${esc(txt)}</textarea>
    <div class="modal-foot"><button class="btn ghost" type="button" onclick="closeModal();render()">Cerrar</button><button class="btn ghost" type="button" onclick="copiar('#invTxt')">Copiar mensaje</button>${waBtn(tel, txt)}</div>`);
}
const PLANES = [100, 250, 500, 1000];
const precioPlan = n => n <= 100 ? 120000 : n <= 250 ? 220000 : n <= 500 ? 350000 : n <= 1000 ? 550000 : 550000 + Math.ceil((n - 1000) / 100) * 40000;
function formPlanColegio(id) {
  const c = plat.find(x => x.colegio_id === id), p = c.plan_max || 100, otro = !PLANES.includes(p);
  openModal(`Plan: ${c.nombre}`, `<p class="muted">Estudiantes activos hoy: <strong>${nf(c.estudiantes_activos)}</strong>. El colegio no podrá matricular por encima del tope del plan.</p>
    <div class="formgrid"><label class="field"><span>Plan</span><select id="plSel" onchange="document.getElementById('plOtroBox').hidden=this.value!=='otro'">${PLANES.map(n => opt(n, `Hasta ${n.toLocaleString('es-CO')} estudiantes: ${cop(precioPlan(n))}`, otro ? '' : p)).join('')}${opt('otro', 'Más de 1.000 estudiantes', otro ? 'otro' : '')}</select></label>
      <label class="field" id="plOtroBox" ${otro ? '' : 'hidden'}><span>Tope de estudiantes</span><input id="plOtro" type="number" min="1001" step="100" value="${otro ? p : 1100}"></label>
      <label class="chk full"><input type="checkbox" id="plDemo" ${c.demo ? 'checked' : ''}> Colegio de demostración (sin cobro y sin bloqueo)</label></div>
    <div class="modal-foot"><button class="btn ghost" type="button" onclick="closeModal()">Cancelar</button><button class="btn" type="button" onclick="guardarPlanColegio('${id}')">Guardar plan</button></div>`);
}
async function guardarPlanColegio(id) {
  const v = $('#plSel').value, n = v === 'otro' ? +$('#plOtro').value : +v;
  if (!n || n < 1) return toast('Escriba el tope de estudiantes');
  const ok = await guard(async () => { await q(db.rpc('plataforma_plan', { p_colegio: id, p_plan: n, p_demo: $('#plDemo').checked })); return true; }, 'Plan guardado');
  if (ok) { closeModal(); await guard(prepPlataforma); render(); }
}
function formPagoSusc(id) {
  const c = plat.find(x => x.colegio_id === id);
  const sig = new Date((c.pagado_hasta ? c.pagado_hasta.slice(0, 7) : String(c.creado_en).slice(0, 7)) + '-15T12:00:00');
  if (c.pagado_hasta) sig.setMonth(sig.getMonth() + 1);
  const mes = `${sig.getFullYear()}-${String(sig.getMonth() + 1).padStart(2, '0')}`;
  openModal(`Pago de suscripción: ${c.nombre}`, `<div class="formgrid">
    ${fIn('sMes', 'Mes que paga', mes, 'type="month"')}${fIn('sVal', 'Valor', c.valor_mensual, DIN)}
    ${fIn('sFec', 'Fecha de pago', hoy(), 'type="date"')}
    <label class="field"><span>Medio de pago</span><select id="sMed">${['Transferencia', 'Consignación', 'Nequi', 'Daviplata', 'Efectivo', 'Otro'].map(x => opt(x, x)).join('')}</select></label>
    ${fIn('sRef', 'Referencia', '')}</div>
    <div class="modal-foot"><button class="btn ghost" type="button" onclick="closeModal()">Cancelar</button><button class="btn" type="button" onclick="guardarPagoSusc('${id}')">Registrar pago</button></div>`);
}
async function guardarPagoSusc(id) { if (dinMalEn()) return;
  const m = vv('sMes'); if (!/^\d{4}-\d{2}$/.test(m || '')) return toast('Elija el mes que paga');
  const d = { colegio_id: id, mes: m + '-01', valor: +vv('sVal') || 0, fecha: vv('sFec') || hoy(), medio: vv('sMed'), referencia: vv('sRef') };
  if (d.valor <= 0) return toast('Escriba el valor pagado');
  const ok = await guard(() => q(db.from('plataforma_pagos').insert(d)), `Pago de ${mesTxt(d.mes)} registrado`);
  if (ok !== undefined) { await guard(prepPlataforma); closeModal(); render(); }
}
async function toggleColegio(id, activo) {
  if (!activo && !await confirmar('Mientras esté suspendido, nadie del colegio podrá ingresar. Los datos se conservan. ¿Suspender?')) return;
  const ok = await guard(async () => { await q(db.rpc('plataforma_activar_colegio', { p_colegio: id, p_activo: activo })); return true; }, activo ? 'Colegio reactivado' : 'Colegio suspendido');
  if (ok) { await guard(prepPlataforma); render(); }
}

/* =====================================================================
   Utilidades de los paquetes de mejora
   ===================================================================== */
async function setPorClase(v) { const r = await guardarColegio({ asistencia_por_clase: v }, v ? 'Asistencia por clase activada' : 'Asistencia diaria activada'); if (r) S.loadedG.clear(); }
const BANCO_OBS = [
  'Felicitaciones por su excelente desempeño académico y su compromiso en clase.',
  'Muestra interés y participa activamente en las actividades propuestas.',
  'Es respetuoso(a) con sus compañeros y docentes; contribuye a la sana convivencia.',
  'Debe mejorar la puntualidad en la entrega de tareas y trabajos.',
  'Se recomienda reforzar en casa los hábitos de estudio y la lectura diaria.',
  'Requiere mayor concentración y atención durante las explicaciones.',
  'Presenta dificultades en algunas asignaturas; se recomienda acompañamiento familiar y asistir a las actividades de recuperación.',
  'Ha mostrado avances significativos con respecto al periodo anterior. ¡Siga así!',
  'Debe traer completos sus útiles y materiales de trabajo.',
  'Se destaca por su liderazgo, creatividad y trabajo en equipo.',
  'Es importante mejorar la asistencia; las fallas afectan su proceso de aprendizaje.',
  'Se invita al acudiente a acercarse a la institución para dialogar sobre el proceso del estudiante.',
];
function agregarFrase(eid, i) {
  const ta = $('#ob-' + eid), f = BANCO_OBS[+i]; if (!ta || !f) return;
  ta.value = (ta.value.trim() ? ta.value.trim() + ' ' : '') + f; setObs(eid, ta);
}
// v0.30: «Exportar a Excel» descarga un archivo de Excel (.xlsx), no un .csv
async function descargarCSV(nombre, filas) {
  try { return descargarBlob(await escribirXlsx([{ nombre: 'Datos', filas: [...filas, [], [`Generado con Colegio-IA · SkyNet Genesis · ${SG_CORREO} · WhatsApp 304 437 5758`]] }]), nombre.replace(/[^\wáéíóúñÁÉÍÓÚÑ .-]/g, '') + '.xlsx'); } catch (e) { console.warn(e); }
  const c = v => { const t = v == null ? '' : String(v); return /[;"\n\r]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t; };
  filas = [...filas, [], [`Generado con Colegio-IA · SkyNet Genesis · ${SG_CORREO} · WhatsApp 304 437 5758`]];
  const txt = '﻿' + filas.map(f => f.map(c).join(';')).join('\r\n');
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([txt], { type: 'text/csv;charset=utf-8' }));
  a.download = nombre.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\w .-]/g, '') + '.csv'; document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  toast('Archivo descargado. Ábralo con Excel');
}
function exportarEstudiantes() {
  const maxA = Math.max(1, ...S.ests.map(e => acudDe(e.id).length));
  const cab = ['Folio', 'Matrícula', 'Apellidos', 'Nombres', 'Tipo doc.', 'Documento', 'Fecha nacimiento', 'Grupo', 'Jornada', 'Estado', 'EPS', 'RH', 'Dirección', 'Teléfono', 'PIAR', 'Autoriza datos'];
  for (let i = 1; i <= maxA; i++) cab.push(`Acudiente ${i}`, `Parentesco ${i}`, `Teléfono ${i}`, `Correo ${i}`);
  const filas = S.ests.slice().sort((a, b) => (a.folio || 0) - (b.folio || 0)).map(e => {
    const f = [e.folio, e.matricula, e.apellidos, e.nombres, e.tipo_doc, e.doc, fmtF(e.fnac), grupo(e.grupo_id)?.nombre || '', e.jornada, e.estado, e.eps, e.rh, e.direccion, e.telefono, e.piar ? 'Sí' : 'No', e.autoriza_datos ? 'Sí' : 'No'];
    const ac = acudDe(e.id); if (!ac.length && e.acudiente_nombre) ac.push({ nombres: e.acudiente_nombre, telefono: e.acudiente_tel });
    for (let i = 0; i < maxA; i++) { const a = ac[i] || {}; f.push(a.nombres, a.parentesco, a.telefono, a.email); }
    return f;
  });
  descargarCSV(`Estudiantes ${S.k.nombre} ${S.k.anio}`, [cab, ...filas]);
}
function exportarCartera() {
  descargarCSV(`Cartera ${anioCartera()} corte ${hoy()}`, [['Estudiante', 'Curso', 'Estado', 'Cobrado', 'Pagado', 'Saldo vencido', 'Saldo del año'],
    ...cartera.map(x => [x.nombre, x.grupo, x.estado, +x.cobrado, +x.pagado, +x.saldo_vencido, +x.saldo_total])]);
}
function exportarPlanilla() {
  const g = grupo(sel.ag), p = sel.app || S.k.periodo_actual, as = asigsDe(g);
  const val = (e, a) => p === 'acum' ? defin(e, a) : nota(e, a, p);
  descargarCSV(`Planilla ${g.nombre} ${p === 'acum' ? 'acumulado' : 'periodo ' + p} ${S.k.anio}`, [['Estudiante', ...as.map(a => a.nombre), 'Promedio'],
    ...estsDe(g.id).map(e => { const vs = as.map(a => val(e.id, a.id)), ok = vs.filter(x => x != null); return [`${e.apellidos} ${e.nombres}`, ...vs.map(v => N(v)), ok.length ? N(ok.reduce((a, b) => a + b, 0) / ok.length) : '']; })]);
}
// Reduce una foto a JPEG liviano para guardarla en la base de datos
function leerImagen(file, max = 1100) {
  return new Promise((ok, mal) => {
    if (!file) return ok(null);
    if (!/^image\//.test(file.type)) return mal(new Error('Adjunte una foto o imagen (JPG o PNG)'));
    const img = new Image(), url = URL.createObjectURL(file);
    img.onload = () => {
      let lado = max, cal = 0.62, out = '';
      for (let i = 0; i < 8; i++) {
        const k = Math.min(1, lado / Math.max(img.width, img.height)), c = document.createElement('canvas');
        c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        out = c.toDataURL('image/jpeg', cal); if (out.length < 140000) break;
        lado *= 0.85; cal = Math.max(0.45, cal - 0.05);
      }
      URL.revokeObjectURL(url); out.length < 240000 ? ok(out) : mal(new Error('La imagen es muy grande'));
    };
    img.onerror = () => mal(new Error('No se pudo leer la imagen'));
    img.src = url;
  });
}
const diasEntre = (a, b) => Math.round((new Date(b + 'T12:00:00') - new Date(a + 'T12:00:00')) / 864e5);
function avisoCierre() {
  const pa = S.k.periodo_actual, ci = cierreDe(pa, null); if (!ci) return '';
  const d = diasEntre(hoy(), ci);
  if (d >= 0) return `<div class="note">Cierre de calificaciones del periodo ${pa}: <strong>${fechaLarga(ci)}</strong> (${d === 0 ? 'es hoy' : d === 1 ? 'falta 1 día' : `faltan ${d} días`}).${isDir() ? ' <button class="linkbtn" type="button" onclick="sel.atab=\'avance\';go(\'academico\')">Ver avance por docente</button>' : ''}</div>`;
  return isDir() ? `<div class="note">El periodo ${pa} cerró el ${fechaLarga(ci)}. Cuando termine de revisar, cambie el periodo en curso en <button class="linkbtn" type="button" onclick="irPtab('periodos')">Parametrización</button>.</div>` : `<div class="note">El periodo ${pa} cerró el ${fechaLarga(ci)}.</div>`;
}
const EST_TXT = { A: 'Ausente', T: 'Llegó tarde', E: 'Excusa justificada' };
function detalleFallas(eid) {
  const l = [];
  if (porClase()) Object.entries(S.asisC).forEach(([k, v]) => { const [f, e, a] = k.split('|'); if (e === eid) l.push({ f, t: EST_TXT[v], a: S.asigs.find(x => x.id === a)?.nombre || '' }); });
  else Object.entries(S.asis).forEach(([k, v]) => { const [f, e] = k.split('|'); if (e === eid) l.push({ f, t: EST_TXT[v] }); });
  l.sort((x, y) => y.f.localeCompare(x.f));
  openModal(`Asistencia de ${est(eid).nombres}`, l.length ? `<div class="tbl"><table><thead><tr><th>Fecha</th>${porClase() ? '<th>Clase</th>' : ''}<th>Novedad</th></tr></thead><tbody>${l.map(x => `<tr><td>${fmtF(x.f)}</td>${porClase() ? `<td>${esc(x.a)}</td>` : ''}<td>${x.t}</td></tr>`).join('')}</tbody></table></div>
    ${isAcud() ? '<p class="muted">Si su hijo(a) faltó por un motivo justificado, envíe la excusa desde la sección <button class="linkbtn" type="button" onclick="closeModal();go(\'excusas\')">Excusas</button>.</p>' : ''}` : '<p class="muted">No hay fallas ni llegadas tarde registradas este año.</p>');
}
// v0.35: la actividad que guarda la nota puesta antes de crear actividades se explica a la familia
const nomActFam = n => /^calificaci[oó]n anterior del periodo$/i.test(String(n || '').trim()) ? 'Calificación registrada directamente <span class="muted">(se puso antes de crear las actividades del periodo y cuenta como una actividad más)</span>' : esc(n);
function detalleAsig(aid) {
  const e = est(propio()), g = grupo(e.grupo_id), a = S.asigs.find(x => x.id === aid), pre = g.nivel === 'preescolar';
  const html = perG(g).filter(p => p.n <= paG(g)).map(p => {
    const v = nota(e.id, aid, p.n), acts = actsDe(g.id, aid, p.n), r = S.rec[`${e.id}|${aid}|${p.n}`], lo = S.logros[`${g.id}|${aid}|${p.n}`];
    const parcial = v == null && acts.some(x => S.nact[`${x.id}|${e.id}`] != null);   // v0.30: hay actividades calificadas pero falta alguna (p. ej. un cuestionario que aún no cierra)
    return `<div class="item" style="margin-bottom:10px"><h3>Periodo ${p.n}: ${parcial ? '<span class="muted">En proceso: la calificación del periodo se ve cuando estén todas las actividades (algunas se publican al cierre del cuestionario)</span>' : pre ? (v == null ? 'Sin valorar' : desem(v)) : chip(v)}</h3>
      ${lo ? `<div class="meta">Logros</div>${logroLista(lo)}` : ''}
      ${acts.length ? `<div class="tbl"><table><thead><tr><th>Actividad</th><th>Calificación</th></tr></thead><tbody>${acts.map(x => { const n = S.nact[`${x.id}|${e.id}`]; return `<tr><td>${nomActFam(x.nombre)}${x.fecha ? ` <span class="muted">${fmtF(x.fecha)}</span>` : ''}</td><td>${n == null ? '<span class="muted">Pendiente</span>' : N(n)}</td></tr>`; }).join('')}</tbody></table></div>` : ''}
      ${r ? `<p><strong>Plan de recuperación:</strong> ${esc(r.plan)}${r.fecha ? ` (fecha: ${fmtF(r.fecha)})` : ''}${r.nota != null ? `. Calificación obtenida: ${N(r.nota)}` : ''}</p>` : ''}
      ${porClase() ? `<p class="muted">Fallas en la asignatura: ${fallasAsig(e.id, aid)}</p>` : ''}</div>`;
  }).join('');
  openModal(a.nombre, html || '<p class="muted">Aún no hay información.</p>');
}

/* =====================================================================
   Comunicados y circulares con confirmación de lectura
   ===================================================================== */
const TIPOS_COM = ['Circular', 'Citación', 'Recordatorio', 'Evento'];
const COM_COLS = 'id,colegio_id,tipo,titulo,cuerpo,destino,grupo_id,estudiante_id,fecha_evento,requiere_confirmacion,creado_por,autor_nombre,creado_en,con_imagen,aprobado';
let lectAll = {};
async function cargarComs() {
  S.coms = await all(() => db.from('comunicados').select(COM_COLS).eq('colegio_id', ctx.colegio_id).order('creado_en', { ascending: false }));
  S.lect = {}; lectAll = {};
  if (isFam()) (await q(db.from('lecturas').select('comunicado_id').eq('user_id', me.id))).forEach(x => S.lect[x.comunicado_id] = true);
  else for (const part of chunks(S.coms.map(c => c.id), 80)) (await all(() => db.from('lecturas').select('comunicado_id,user_id,nombre,leido_en').in('comunicado_id', part).order('comunicado_id').order('user_id'))).forEach(x => (lectAll[x.comunicado_id] ||= []).push(x));
}
const comsMios = () => (S.coms || []).filter(c => !isFam() || c.destino !== 'estudiante' || c.estudiante_id === propio()).filter(c => !isFam() || c.destino !== 'grupo' || c.grupo_id === est(propio())?.grupo_id);
const noLeidos = () => isAcud() ? comsMios().filter(c => !S.lect[c.id]).length : 0;
async function prepComunicados() {
  await cargarComs();
  if (isDir()) { await cargarMiembros().catch(() => {}); S.acud = await all(() => db.from('acudientes').select('estudiante_id,nombres,telefono,orden,responsable_pago').eq('colegio_id', ctx.colegio_id).order('estudiante_id').order('orden')).catch(() => S.acud); }
  if (isAcud()) { // los que no piden confirmación se marcan leídos al abrir (solo el acudiente: la lectura del estudiante no cuenta como la de la familia)
    const auto = comsMios().filter(c => !c.requiere_confirmacion && !S.lect[c.id]);
    if (auto.length) { await q(db.from('lecturas').upsert(auto.map(c => ({ comunicado_id: c.id, user_id: me.id, nombre: ctx.nombre })), { onConflict: 'comunicado_id,user_id', ignoreDuplicates: true })).catch(() => {}); auto.forEach(c => S.lect[c.id] = 'nuevo'); }
  }
}
const destinoTxt = c => c.destino === 'todos' ? 'Toda la comunidad' : c.destino === 'grupo' ? `Curso ${grupo(c.grupo_id)?.nombre || ''}` : `Familia de ${est(c.estudiante_id) ? nom(est(c.estudiante_id)) : 'un estudiante'}`;
const fechaHora = t => new Date(t).toLocaleString('es-CO', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' });
const puedeComunicar = () => isDir() || isDoc();
function agendaHTML() {
  const h = hoy(), items = [];
  (S.coms || []).forEach(c => { if (c.fecha_evento && c.fecha_evento.slice(0, 10) >= h && (!isFam() || comsMios().includes(c))) items.push({ f: c.fecha_evento.slice(0, 10), t: `${c.tipo}: ${c.titulo}`, h: fechaHora(c.fecha_evento) }); });
  calsVis().forEach(([ps, l]) => ps.forEach(p => {
    if (p.cierre && p.cierre >= h && !isFam()) items.push({ f: p.cierre, t: `Cierre de calificaciones del periodo ${p.n}${l}` });
    if (p.fin && p.fin >= h) items.push({ f: p.fin, t: `Termina el periodo ${p.n}${l}` });
    if (p.inicio && p.inicio >= h) items.push({ f: p.inicio, t: `Inicia el periodo ${p.n}${l}` });
  }));
  items.sort((a, b) => a.f.localeCompare(b.f));
  return items.length ? `<section class="panel"><h2>Próximas fechas</h2><ul class="list">${items.slice(0, 8).map(x => `<li><strong>${x.h || fechaLarga(x.f)}</strong> · ${esc(x.t)}</li>`).join('')}</ul></section>` : '';
}
function vComunicados() {
  setTimeout(() => cargarImgs('comunicados', 'imagen', 'img.foto-com'), 0);
  const l = isFam() ? comsMios() : (S.coms || []).filter(c => isDir() || isTes() || c.destino === 'todos' || gruposVis().some(g => g.id === c.grupo_id || g.id === est(c.estudiante_id)?.grupo_id));
  return head('Comunicados', isFam() ? 'Circulares, citaciones y avisos del colegio. Confirme la lectura de los que lo solicitan.' : (isTes() ? 'Circulares y avisos del colegio. Los publica la rectoría, coordinación, secretaría o los docentes.' : 'Envíe circulares, citaciones y recordatorios, y vea quién los ha leído.'),
    puedeComunicar() ? '<button class="btn" type="button" onclick="formComunicado()">Nuevo comunicado</button>' : '') + agendaHTML() +
    (l.length ? `<div class="card-list">${l.map(c => {
      const leido = S.lect[c.id], lects = lectAll[c.id] || [], mio = isDir() || c.creado_por === me.id;
      return `<article class="item ${isAcud() && (!leido || leido === 'nuevo') ? 'unread' : ''}"><div style="display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap"><h3>${esc(c.titulo)}</h3><span class="tag ${c.tipo === 'Citación' ? 't3' : c.tipo === 'Evento' ? 't2' : ''}">${c.tipo}</span></div>
        <div class="meta">${fechaHora(c.creado_en)} · ${esc(c.autor_nombre || '')}${isFam() ? '' : ' · ' + esc(destinoTxt(c))}</div>
        ${c.fecha_evento ? `<p><strong>Fecha:</strong> ${fechaHora(c.fecha_evento)}</p>` : ''}
        <p style="white-space:pre-wrap">${esc(c.cuerpo)}</p>
        ${c.con_imagen && Date.now() - new Date(c.creado_en) < 15 * 864e5 ? `<div class="foto-box com-foto"><img class="foto-com" data-id="${c.id}" alt="Foto del comunicado" onclick="verFotoEl(this)"></div>` : ''}
        <div class="toolbar" style="margin:6px 0 0">${isEst() ? '' : isFam()
          ? (leido ? `<span class="ok">Leído</span>` : c.requiere_confirmacion ? `<button class="btn sm" type="button" onclick="marcarLeido('${c.id}')">Confirmar que lo leí</button>` : '')
          : c.aprobado === false ? `<span class="tag t2">Pendiente de aprobación: las familias aún no lo ven</span>${['rector', 'coordinador'].includes(ctx.rol) ? ` <button class="btn sm" type="button" onclick="aprobarComunicado('${c.id}')">Aprobar y publicar</button>` : ''}${mio ? ` <button class="btn ghost sm" type="button" onclick="borrarComunicado('${c.id}')">Eliminar</button>` : ''}`
          : `<span class="muted">Leído por ${lects.length}</span> <button class="btn ghost sm" type="button" onclick="verLecturas('${c.id}')">Ver quién leyó</button>
             <button class="btn ghost sm" type="button" onclick="copiarCom('${c.id}')">Copiar para WhatsApp</button>${c.destino === 'estudiante' ? waCom(c) : ''}
             ${mio ? `<button class="btn ghost sm" type="button" onclick="borrarComunicado('${c.id}')">Eliminar</button>` : ''}`}</div></article>`;
    }).join('')}</div>` : '<div class="panel empty">Aún no hay comunicados.</div>');
}
function textoCom(c) { return `*${S.k.nombre}*\n${c.tipo}: ${c.titulo}\n\n${c.cuerpo}${c.fecha_evento ? `\n\nFecha: ${fechaHora(c.fecha_evento)}` : ''}\n\nConfirme la lectura en Colegio-IA: ${location.origin + location.pathname}`; }
function waCom(c) {
  const a = (S.acud || []).filter(x => x.estudiante_id === c.estudiante_id).sort((x, y) => x.orden - y.orden)[0];
  const tel = a?.telefono || est(c.estudiante_id)?.acudiente_tel; return tel ? waBtn(tel, textoCom(c), 'WhatsApp al acudiente') : '';
}
async function copiarCom(id) {
  const t = textoCom(S.coms.find(c => c.id === id));
  try { await navigator.clipboard.writeText(t); toast('Texto copiado. Péguelo en el grupo de WhatsApp'); } catch { openModal('Copiar texto', `<textarea id="cpT" style="width:100%;min-height:200px">${esc(t)}</textarea><div class="modal-foot"><button class="btn" type="button" onclick="copiar('#cpT')">Copiar</button></div>`); }
}
// Revisión 20 oct: desde el Cronograma todo evento lleva fecha (si no, no aparece en el calendario); citaciones también.
let comCrono = false;
const conFecha = t => comCrono || ['Citación', 'Evento'].includes(t);
function formComunicado(tipo0 = 'Circular', desdeCrono = false) {
  comCrono = !!desdeCrono;
  const gs = isDir() ? S.grupos : gruposVis();
  if (!gs.length && !isDir()) return toast('No tiene grupos asignados');
  openModal('Nuevo comunicado', `<div class="formgrid">
    <label class="field"><span>Tipo</span><select id="cTipo" onchange="document.getElementById('cFevBox').hidden=!conFecha(this.value)">${TIPOS_COM.map(t => opt(t, t, tipo0)).join('')}</select></label>
    <label class="field"><span>Para</span><select id="cDest" onchange="destCom()">${isDir() ? opt('todos', 'Toda la comunidad', 'todos') : ''}${opt('grupo', 'Un curso')}${opt('estudiante', 'La familia de un estudiante')}</select></label>
    <label class="field" id="cGBox" ${isDir() ? 'hidden' : ''}><span>Curso</span><select id="cGrupo" onchange="destCom()">${gs.map(g => opt(g.id, g.nombre, sel.g)).join('')}</select></label>
    <label class="field" id="cEBox" hidden><span>Estudiante</span><select id="cEst"></select></label>
    ${fIn('cTit', 'Título', '', 'maxlength="120"')}
    <div id="cFevBox" ${conFecha(tipo0) ? '' : 'hidden'}>${fFH('cFev', `Fecha y hora${comCrono ? ' (aparece en el cronograma)' : ''}`)}</div>
    ${fTa('cCue', 'Mensaje', '', 'Escriba el comunicado…')}
    <label class="field full"><span>Foto (opcional): afiche, invitación o imagen del evento. Se borra sola a los 15 días</span><input type="file" id="cImg" accept="image/*"></label>
    <label class="chk full"><input type="checkbox" id="cConf" checked> Pedir confirmación de lectura a las familias</label></div>
    ${puede('comunicar') ? '' : '<p class="muted">Su comunicado queda pendiente hasta que lo apruebe coordinación o rectoría; las familias lo verán después de aprobado.</p>'}
    <div class="modal-foot"><button class="btn ghost" type="button" onclick="closeModal()">Cancelar</button><button class="btn" type="button" id="cEnv" onclick="guardarComunicado()">Enviar</button></div>`);
  destCom();
}
function destCom() {
  const d = $('#cDest').value; $('#cGBox').hidden = d === 'todos'; $('#cEBox').hidden = d !== 'estudiante';
  if (d === 'estudiante') $('#cEst').innerHTML = estsDe($('#cGrupo').value).map(e => opt(e.id, `${e.apellidos} ${e.nombres}`)).join('');
}
async function guardarComunicado() {
  const d = $('#cDest').value, fev = $('#cFev').value;
  const c = { colegio_id: ctx.colegio_id, tipo: $('#cTipo').value, titulo: vv('cTit'), cuerpo: vv('cCue'), destino: d,
    grupo_id: d === 'todos' ? null : $('#cGrupo').value, estudiante_id: d === 'estudiante' ? $('#cEst').value || null : null,
    fecha_evento: fev && !$('#cFevBox').hidden ? new Date(fev).toISOString() : null, requiere_confirmacion: $('#cConf').checked };
  if (!c.titulo || !c.cuerpo) return toast('Escriba el título y el mensaje');
  if (d === 'estudiante' && !c.estudiante_id) return toast('Elija el estudiante');
  if (d === 'estudiante') c.grupo_id = null;
  if (conFecha(c.tipo) && !c.fecha_evento) return toast(`Escriba la fecha y hora ${c.tipo === 'Citación' ? 'de la citación' : 'del evento'}${comCrono ? ': sin fecha no aparece en el cronograma' : ''}`);
  const r = await busy('#cEnv', () => guard(async () => { c.imagen = await leerImagen($('#cImg')?.files[0]); return q(db.from('comunicados').insert(c).select(COM_COLS).single()); }, 'Comunicado enviado'));
  if (r) { if (c.imagen) imgCache[r.id] = c.imagen; S.coms.unshift(r); closeModal(); render(); if (r.aprobado === false) toast('Comunicado guardado. Queda pendiente de aprobación de coordinación o rectoría: las familias lo verán cuando lo aprueben'); }
}
async function aprobarComunicado(id) {
  const r = await guard(() => q(db.from('comunicados').update({ aprobado: true }).eq('id', id).select(COM_COLS).single()), 'Comunicado aprobado y publicado');
  if (r) { S.coms = S.coms.map(c => c.id === id ? r : c); render(); }
}
window.aprobarComunicado = aprobarComunicado;
async function marcarLeido(id) {
  const ok = await guard(async () => { await q(db.from('lecturas').upsert({ comunicado_id: id, user_id: me.id, nombre: ctx.nombre }, { onConflict: 'comunicado_id,user_id', ignoreDuplicates: true })); return true; }, 'Gracias, lectura confirmada');
  if (ok) { S.lect[id] = true; render(); }
}
function verLecturas(id) {
  const c = S.coms.find(x => x.id === id), l = (lectAll[id] || []).slice().sort((a, b) => a.leido_en.localeCompare(b.leido_en));
  let pend = '';
  if (S.miembros) {
    const ok = new Set(l.map(x => x.user_id));
    const dest0 = S.miembros.filter(m => m.activo && m.user_id && m.estudiante_id && m.rol === 'acudiente' && (c.destino === 'todos' || (c.destino === 'grupo' && est(m.estudiante_id)?.grupo_id === c.grupo_id) || (c.destino === 'estudiante' && m.estudiante_id === c.estudiante_id)) && !ok.has(m.user_id));
    // v0.30: una persona por fila (el acudiente de varios hijos sale una vez); los estudiantes no confirman lectura
    const porU = new Map(); dest0.forEach(m => { const x = porU.get(m.user_id) || { nombre: m.nombre, hijos: [] }; x.hijos.push(est(m.estudiante_id)?.nombres || ''); porU.set(m.user_id, x); });
    const dest = [...porU.values()];
    pend = `<h3 style="margin-top:14px">Familias sin leer (${dest.length})</h3>${dest.length ? `<ul class="list">${dest.map(m => `<li>${esc(m.nombre)} <span class="muted">acudiente de ${esc(m.hijos.filter(Boolean).join(', '))}</span></li>`).join('')}</ul>` : '<p class="muted">Todas las familias con cuenta activa lo leyeron.</p>'}`;
  }
  openModal(`Lecturas: ${c.titulo}`, `<h3>Leído (${l.length})</h3>${l.length ? `<ul class="list">${l.map(x => `<li>${esc(x.nombre || 'Usuario')} <span class="muted">${fechaHora(x.leido_en)}</span></li>`).join('')}</ul>` : '<p class="muted">Nadie lo ha leído todavía.</p>'}${pend}`);
}
async function borrarComunicado(id) {
  if (!await confirmar('¿Eliminar este comunicado? Las familias ya no lo verán.')) return;
  const ok = await guard(async () => { await q(db.from('comunicados').delete().eq('id', id)); return true; }, 'Comunicado eliminado');
  if (ok) { S.coms = S.coms.filter(c => c.id !== id); render(); }
}

/* =====================================================================
   Etapa 2: fotos de la semana, carnet digital, contactos de emergencia,
   personas autorizadas para recoger, cronograma y redes sociales
   ===================================================================== */
const DIAS_SEM = ['', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo'];
const isoDow = f => { const d = new Date(f + 'T12:00:00').getDay(); return d === 0 ? 7 : d; };
const sumarDias = (f, n) => { const d = new Date(f + 'T12:00:00'); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };
const lunesDe = f => sumarDias(f, 1 - isoDow(f));
const esPersonal = () => isDir() || isDoc() || isTes();
const gruposGaleria = () => isFam() ? [grupo(est(propio())?.grupo_id)].filter(Boolean) : isDir() ? S.grupos : gruposVis();

// Carga perezosa de imágenes guardadas en la base (solo las que están en pantalla)
const imgCache = {};
async function cargarImgs(tabla, campo, sel_) {
  const els = [...document.querySelectorAll(sel_)].filter(x => !x.src);
  const faltan = els.map(x => x.dataset.id).filter(id => !(id in imgCache));
  for (const part of chunks([...new Set(faltan)], 12)) {
    const l = await q(db.from(tabla).select(`id,${campo}`).in('id', part)).catch(() => []);
    l.forEach(x => imgCache[x.id] = x[campo] || '');
  }
  els.forEach(x => { if (imgCache[x.dataset.id]) x.src = imgCache[x.dataset.id]; else x.closest('.foto-box')?.remove(); });
}
function verFoto(src, pie = '') { openModal('Foto', `<img src="${imgSrc(src)}" alt="${esc(pie)}" style="width:100%;border-radius:8px">${pie ? `<p>${esc(pie)}</p>` : ''}`); }
function verFotoEl(el) { if (el.src) verFoto(el.src, el.alt); }

/* ---------- Fotos de la semana (galería de clase) ---------- */
let fotos = [];
async function prepGaleria() {
  const gs = gruposGaleria();
  if (!gs.some(g => g.id === sel.gal)) sel.gal = gs[0]?.id || '';
  const lun = lunesDe(hoy());
  if (!sel.gdia || sel.gdia < lun || sel.gdia > hoy()) sel.gdia = hoy();
  fotos = sel.gal ? await all(() => db.from('fotos_clase').select('id,grupo_id,fecha,pie,autor_nombre,creado_por,creado_en').eq('grupo_id', sel.gal).gte('fecha', lun).order('creado_en').order('id')) : [];
}
function vGaleria() {
  const gs = gruposGaleria(), g = grupo(sel.gal), lun = lunesDe(hoy()), h = hoy();
  const puede = isDir() || (isDoc() && gruposVis().some(x => x.id === sel.gal));
  if (!gs.length) return head('Fotos de la semana') + '<div class="panel empty">No hay cursos para mostrar.</div>';
  const delDia = fotos.filter(f => f.fecha === sel.gdia);
  setTimeout(() => cargarImgs('fotos_clase', 'imagen', 'img.foto-cl'), 0);
  return head('Fotos de la semana', isFam() ? `Lo que hizo ${esc(est(propio())?.nombres || 'su hijo(a)')} en clase esta semana.` : 'Comparta con las familias las actividades del día. Cada curso ve solo sus fotos.') +
    `<div class="panel">${gs.length > 1 ? `<div class="toolbar"><label class="field"><span>Curso</span><select onchange="sel.gal=this.value;go('galeria')">${gs.map(x => opt(x.id, x.nombre, sel.gal)).join('')}</select></label></div>` : ''}
      <div class="tabs" role="tablist">${[1, 2, 3, 4, 5, 6, 7].map(n => { const f = sumarDias(lun, n - 1), c = fotos.filter(x => x.fecha === f).length; if (f > h && !c) return ''; return `<button type="button" role="tab" aria-selected="${f === sel.gdia}" onclick="sel.gdia='${f}';render()">${DIAS_SEM[n]}${c ? ` <span class="badge">${c}</span>` : ''}</button>`; }).join('')}</div>
      <p class="muted">${fechaLarga(sel.gdia)} · ${esc(g?.nombre || '')}. Las fotos se borran automáticamente al terminar la semana (domingo a medianoche).</p>
      ${puede && sel.gdia <= h ? `<div class="toolbar"><label class="btn" id="galBtn">Subir fotos del ${sel.gdia === h ? 'día de hoy' : DIAS_SEM[isoDow(sel.gdia)].toLowerCase()}<input type="file" accept="image/*" multiple hidden onchange="subirFotosClase(this)"></label><span class="muted">Para subir fotos de otro día de esta semana, toque ese día arriba. Hasta 8 fotos por curso cada día. Las ven solo las familias y estudiantes de ${esc(g?.nombre || 'este curso')}. Sirven para que las familias vean las actividades y para que quien faltó vea el tablero y los cuadernos.</span></div>` : ''}
      ${delDia.length ? `<div class="galeria">${delDia.map(f => `<figure class="foto-box"><img class="foto-cl" data-id="${f.id}" alt="${esc(f.pie || 'Foto de clase')}" onclick="verFotoEl(this)">
        <figcaption>${f.pie ? esc(f.pie) + '<br>' : ''}<span class="muted">${esc(f.autor_nombre || '')}</span>${f.creado_por === me.id || isDir() ? ` <button class="linkbtn" type="button" onclick="editarPieFoto('${f.id}')">${f.pie ? 'Editar texto' : 'Agregar texto'}</button> · <button class="linkbtn" type="button" onclick="borrarFotoClase('${f.id}')">Borrar</button>` : ''}</figcaption></figure>`).join('')}</div>`
        : `<p class="empty">${sel.gdia === h ? 'Aún no hay fotos de hoy.' : 'No hubo fotos este día.'}</p>`}</div>`;
}
async function subirFotosClase(input) {
  const files = [...input.files]; if (!files.length) return;
  const pie = files.length === 1 ? (await pedirTexto('Escriba una frase para la foto (opcional):') || '').slice(0, 200) : '';
  let n = 0;
  await busy('#galBtn', async () => {
    for (const f of files) {
      const r = await guard(async () => { const imagen = await leerImagen(f, 900); return q(db.from('fotos_clase').insert({ grupo_id: sel.gal, imagen, pie: pie || null, fecha: sel.gdia }).select('id').single()); });
      if (!r) break; n++;
    }
  });
  if (n) { toast(n === 1 ? 'Foto publicada' : `${n} fotos publicadas`); await go('galeria'); }
}
async function editarPieFoto(id) {
  const f = fotos.find(x => x.id === id); if (!f) return;
  const t = await pedirTexto('Texto de la foto (deje vacío para quitarlo):', 'Ej.: Así quedó el experimento de hoy', f.pie || ''); if (t === null || t === undefined) return;
  const pie = t.trim().slice(0, 200) || null;
  const ok = await guard(() => uno(db.from('fotos_clase').update({ pie }).eq('id', id).select('id')), 'Texto guardado');
  if (ok !== undefined) { f.pie = pie; render(); }
}
async function borrarFotoClase(id) {
  if (!await confirmar('¿Borrar esta foto?')) return;
  const ok = await guard(async () => { await q(db.from('fotos_clase').delete().eq('id', id)); return true; }, 'Foto borrada');
  if (ok) { fotos = fotos.filter(f => f.id !== id); render(); }
}

/* ---------- Carnet digital y contactos (familia) ---------- */
let contactos = [], fotoEst = {};
async function cargarFotoEst(ids) {
  for (const part of chunks(ids.filter(id => !(id in fotoEst)), 40)) {
    const l = await q(db.from('fotos_est').select('estudiante_id,foto').in('estudiante_id', part)).catch(() => []);
    part.forEach(id => fotoEst[id] = ''); l.forEach(x => fotoEst[x.estudiante_id] = x.foto);
  }
}
async function prepFamilia() {
  const e = propio(); if (!e) return;
  await cargarFotoEst([e]);
  contactos = await q(db.from('contactos_est').select('*').eq('estudiante_id', e).order('creado_en'));
}
function carnetHTML(eid) {
  const e = est(eid), g = grupo(e?.grupo_id), k = S.k, f = fotoEst[eid];
  return `<div class="carnet">
    <div class="carnet-top">${k.logo ? `<img src="${imgSrc(k.logo)}" alt="">` : ''}<div><strong>${esc(k.nombre)}</strong><span>Carnet estudiantil ${k.anio}</span></div></div>
    <div class="carnet-body"><div class="carnet-foto">${f ? `<img src="${imgSrc(f)}" alt="Foto de ${esc(e.nombres)}">` : '<span>Sin foto</span>'}</div>
      <div class="carnet-datos"><div class="carnet-nom">${esc(e.nombres)}<br>${esc(e.apellidos)}</div>
        <div>${esc(e.tipo_doc)} ${esc(e.doc)}</div><div>Curso: <strong>${esc(g?.nombre || '—')}</strong></div>
        <div class="carnet-est">${e.estado === 'Activo' ? 'Estudiante activo' : esc(e.estado)}</div></div></div>
    <div class="carnet-pie">${esc([k.ciudad, k.telefono ? 'Tel. ' + k.telefono : ''].filter(Boolean).join(' · '))}</div></div>`;
}
const TIPO_CONT = { emergencia: 'Contactos de emergencia', recoger: 'Personas autorizadas para recoger' };
// Las personas retiradas no se borran: quedan en el historial con fecha y quién las retiró (respaldo del colegio)
function listaContactos(l, tipo, borrar) {
  const xs = l.filter(c => c.tipo === tipo && c.activo !== false), ret = l.filter(c => c.tipo === tipo && c.activo === false);
  const desde = c => `<span class="muted" style="font-size:.85rem">Registrado el ${fmtF(c.creado_en)}${c.creado_nombre ? ' por ' + esc(c.creado_nombre) : ''}</span>`;
  return (xs.length ? `<ul class="list">${xs.map(c => `<li><strong>${esc(c.nombre)}</strong>${c.parentesco ? ` <span class="muted">(${esc(c.parentesco)})</span>` : ''}<br>${c.telefono ? `<a href="tel:${esc(c.telefono)}">${esc(c.telefono)}</a>` : ''}${c.doc ? ` · Doc. ${esc(c.doc)}` : ''}${borrar ? ` <button class="linkbtn" type="button" onclick="borrarContacto('${c.id}')">Retirar</button>` : ''}<br>${desde(c)}</li>`).join('')}</ul>`
    : `<p class="muted">${tipo === 'emergencia' ? 'No hay contactos de emergencia registrados.' : 'No hay personas autorizadas registradas.'}</p>`) +
    (ret.length ? `<details class="hist"><summary>Historial: ${ret.length} ${ret.length === 1 ? 'persona retirada' : 'personas retiradas'}</summary><ul class="list">${ret.map(c => `<li class="dim"><strong>${esc(c.nombre)}</strong>${c.parentesco ? ` (${esc(c.parentesco)})` : ''}${c.doc ? ` · Doc. ${esc(c.doc)}` : ''}<br><span class="muted" style="font-size:.85rem">Autorizado(a) del ${fmtF(c.creado_en)} al ${fmtF(c.retirado_en)}${c.retirado_nombre ? '; retirado(a) por ' + esc(c.retirado_nombre) : ''}</span></li>`).join('')}</ul></details>` : '');
}
function vFamilia() {
  const e = est(propio()); if (!e) return head('Carnet y contactos') + '<div class="panel empty">No encontramos la información del estudiante.</div>';
  const acud = isAcud();
  return head(`Carnet y contactos de ${esc(e.nombres)}`, 'El carnet digital sirve para identificar al estudiante. Los contactos los ve el colegio en caso de emergencia o a la hora de la salida.') +
    `<div class="cols"><section class="panel"><h2>Carnet digital</h2>${carnetHTML(e.id)}
      <div class="toolbar" style="margin-top:12px">${acud ? `<label class="btn ghost" id="fotoBtn">${fotoEst[e.id] ? 'Cambiar foto' : 'Subir foto'}<input type="file" accept="image/*" hidden onchange="subirFotoEst('${e.id}',this)"></label>` : ''}<button class="btn ghost" type="button" onclick="imprimirCarnet('${e.id}')">Descargar carnet</button></div>
      ${acud ? '<p class="muted">Use una foto tipo documento: de frente, con fondo claro y buena luz.</p>' : ''}</section>
    <section class="panel"><h2>${TIPO_CONT.emergencia}</h2>${listaContactos(contactos, 'emergencia', acud)}
      <h2 style="margin-top:18px">${TIPO_CONT.recoger}</h2><p class="muted">Solo estas personas pueden recoger a ${esc(e.nombres)} en el colegio. Deben presentar su documento.</p>${listaContactos(contactos, 'recoger', acud)}
      ${acud ? `<div class="toolbar" style="margin-top:12px"><button class="btn sm" type="button" onclick="formContacto('emergencia')">Agregar contacto de emergencia</button><button class="btn sm ghost" type="button" onclick="formContacto('recoger')">Agregar persona autorizada</button></div>` : ''}</section></div>`;
}
async function subirFotoEst(eid, input) {
  const f = input.files[0]; if (!f) return;
  await busy('#fotoBtn', async () => {
    const r = await guard(async () => { const foto = await leerImagen(f, 300); await q(db.from('fotos_est').upsert({ estudiante_id: eid, foto }, { onConflict: 'estudiante_id' })); return foto; }, 'Foto guardada');
    if (r) { fotoEst[eid] = r; render(); }
  });
}
function imprimirCarnet(eid) {
  showDocs(`<section class="doc"><div style="display:flex;justify-content:center;padding:20px 0">${carnetHTML(eid)}</div></section>`, 'Carnet estudiantil', nomArchivo('Carnet', est(eid)));
}
function formContacto(tipo, eid = '') {
  openModal(tipo === 'emergencia' ? 'Contacto de emergencia' : 'Persona autorizada para recoger', `<div class="formgrid">
    ${fIn('ctN', 'Nombre completo', '', 'maxlength="120"')}${fIn('ctP', 'Parentesco', '', 'maxlength="60" placeholder="Ejemplo: abuela, tío, vecino"')}
    ${fIn('ctT', 'Teléfono celular', '', 'type="tel" maxlength="30"')}${tipo === 'recoger' ? fIn('ctD', 'Número de documento', '', 'maxlength="30"') : ''}</div>
    <div class="modal-foot"><button class="btn ghost" type="button" onclick="closeModal()">Cancelar</button><button class="btn" type="button" onclick="guardarContacto('${tipo}','${eid}')">Guardar</button></div>`);
}
async function guardarContacto(tipo, eid = '') {
  const d = { estudiante_id: eid || propio(), tipo, nombre: vv('ctN'), parentesco: vv('ctP') || null, telefono: vv('ctT') || null, doc: tipo === 'recoger' ? vv('ctD') || null : null };
  if (d.nombre.length < 3) return toast('Escriba el nombre completo');
  if (!d.telefono) return toast('Escriba el teléfono');
  if (tipo === 'recoger' && !d.doc) return toast('Escriba el número de documento');
  const r = await guard(() => q(db.from('contactos_est').insert(d).select().single()), 'Guardado');
  if (r) { if (eid) contactosG.push(r); else contactos.push(r); closeModal(); render(); }
}
async function borrarContacto(id) {
  if (!await confirmar('¿Retirar a esta persona? Desde ahora no aparecerá como autorizada, pero queda en el historial con la fecha de hoy.', 'Sí, retirar')) return;
  const ok = await guard(async () => { await q(db.rpc('retirar_contacto', { p_id: id })); return true; }, 'Persona retirada. Queda en el historial');
  if (ok) { const c = (isFam() ? contactos : contactosG).find(x => x.id === id); if (c) Object.assign(c, { activo: false, retirado_en: new Date().toISOString(), retirado_nombre: ctx.nombre }); render(); }
}

/* ---------- Contactos y recogida (personal del colegio) ---------- */
let contactosG = [];
async function prepContactos() {
  const gs = isDir() ? S.grupos : gruposVis();
  if (!gs.some(g => g.id === sel.cg)) sel.cg = gs[0]?.id || '';
  if (!sel.cg) { contactosG = []; return; }
  await cargarGrupo(sel.cg);
  const ids = estsDe(sel.cg).map(e => e.id);
  contactosG = [];
  for (const part of chunks(ids, 80)) contactosG.push(...await all(() => db.from('contactos_est').select('*').in('estudiante_id', part).order('estudiante_id').order('creado_en').order('id')));
}
function vContactos() {
  const gs = isDir() ? S.grupos : gruposVis();
  if (!gs.length) return head('Contactos y recogida') + '<div class="panel empty">No tiene cursos asignados.</div>';
  const es = estsDe(sel.cg);
  const pc = puede('contactos');
  return head('Contactos y recogida', `Contactos de emergencia y personas autorizadas para recoger a cada estudiante. Los registra la familia desde su cuenta (Carnet y contactos)${pc ? ' o usted desde aquí' : ''}.`) +
    `<div class="panel"><div class="toolbar"><label class="field"><span>Curso</span><select onchange="sel.cg=this.value;go('contactos')">${gs.map(g => opt(g.id, g.nombre, sel.cg)).join('')}</select></label>
      <label class="field"><span>Buscar</span><input type="search" placeholder="Nombre del estudiante" oninput="filtrarFilas(this.value)"></label></div>
      <div class="tbl"><table><thead><tr><th>Estudiante</th><th>Emergencia</th><th>Autorizados para recoger</th><th></th></tr></thead><tbody>
      ${es.map(e => { const l = contactosG.filter(c => c.estudiante_id === e.id && c.activo !== false), em = l.filter(c => c.tipo === 'emergencia'), rc = l.filter(c => c.tipo === 'recoger'), nr = contactosG.filter(c => c.estudiante_id === e.id && c.activo === false && c.tipo === 'recoger');
        return `<tr class="fila-busca" data-n="${esc(nom(e).toLowerCase())}"><td><strong>${esc(e.apellidos)}</strong> ${esc(e.nombres)}</td>
          <td>${em.length ? em.map(c => `${esc(c.nombre)}${c.parentesco ? ` <span class="muted">(${esc(c.parentesco)})</span>` : ''}<br>${c.telefono ? `<a href="tel:${esc(c.telefono)}">${esc(c.telefono)}</a>` : ''}`).join('<hr>') : '<span class="muted">Sin registrar</span>'}</td>
          <td>${rc.length ? rc.map(c => `${esc(c.nombre)}${c.parentesco ? ` <span class="muted">(${esc(c.parentesco)})</span>` : ''}<br><span class="muted">Doc. ${esc(c.doc || '—')}</span>`).join('<hr>') : '<span class="muted">Sin registrar</span>'}${nr.length ? `<details class="hist"><summary>${nr.length} retirado(s)</summary>${nr.map(c => `<div class="dim">${esc(c.nombre)} · ${fmtF(c.creado_en)} al ${fmtF(c.retirado_en)}</div>`).join('')}</details>` : ''}</td>
          <td style="white-space:nowrap"><button class="btn ghost sm" type="button" onclick="verCarnet('${e.id}')">Carnet</button>${pc ? `<br><button class="linkbtn" type="button" onclick="formContacto('emergencia','${e.id}')">+ Emergencia</button><br><button class="linkbtn" type="button" onclick="formContacto('recoger','${e.id}')">+ Quién recoge</button>` : ''}</td></tr>`; }).join('')}</tbody></table></div></div>`;
}
function filtrarFilas(t) { const x = sinTilde(t); document.querySelectorAll('.fila-busca').forEach(r => r.hidden = !!x && !x.split(/\s+/).every(w => sinTilde(r.dataset.n).includes(w))); }
async function verCarnet(eid) {
  await guard(() => cargarFotoEst([eid]));
  const puede = isDir() || ctx.rol === 'secretaria';
  openModal('Carnet estudiantil', `<div style="display:flex;justify-content:center">${carnetHTML(eid)}</div>
    <div class="modal-foot">${puede ? `<label class="btn ghost" id="fotoBtn">${fotoEst[eid] ? 'Cambiar foto' : 'Subir foto'}<input type="file" accept="image/*" hidden onchange="subirFotoEstModal('${eid}',this)"></label>` : ''}${isDoc() ? '' : `<button class="btn" type="button" onclick="imprimirCarnet('${eid}')">Descargar carnet</button>`}</div>`);
}
async function subirFotoEstModal(eid, input) {
  const f = input.files[0]; if (!f) return;
  const r = await guard(async () => { const foto = await leerImagen(f, 300); await q(db.from('fotos_est').upsert({ estudiante_id: eid, foto }, { onConflict: 'estudiante_id' })); return foto; }, 'Foto guardada');
  if (r) { fotoEst[eid] = r; verCarnet(eid); }
}

/* ---------- Cronograma del colegio ---------- */
const FECHAS_ESP = [['03-22', 'Día Mundial del Agua'], ['04-22', 'Día de la Tierra']];
async function prepCronograma() { await cargarComs(); }
function eventosCrono() {
  const items = [], vis = isFam() ? comsMios() : (S.coms || []).filter(c => isDir() || isTes() || c.destino === 'todos' || gruposVis().some(g => g.id === c.grupo_id || g.id === est(c.estudiante_id)?.grupo_id));
  vis.forEach(c => { if (c.fecha_evento) items.push({ id: c.id, mio: isDir() || c.creado_por === me.id, f: new Date(c.fecha_evento).toLocaleDateString('en-CA', { timeZone: 'America/Bogota' }), hora: new Date(c.fecha_evento).toLocaleTimeString('es-CO', { hour: 'numeric', minute: '2-digit' }), t: c.titulo, tipo: c.tipo, d: c.destino === 'todos' ? '' : destinoTxt(c) }); });
  calsVis().forEach(([ps, l]) => ps.forEach(p => {
    if (p.inicio) items.push({ f: p.inicio, t: `Inicia el periodo ${p.n}${l}`, tipo: 'Académico' });
    if (p.fin) items.push({ f: p.fin, t: `Termina el periodo ${p.n}${l}`, tipo: 'Académico' });
    if (p.cierre && !isFam()) items.push({ f: p.cierre, t: `Cierre de calificaciones del periodo ${p.n}${l}`, tipo: 'Académico' });
  }));
  // Fechas especiales que aparecen solas cada año (pedido del señor, 23 dic 2026)
  const an = S?.k?.anio || new Date().getFullYear();
  FECHAS_ESP.forEach(([md, t]) => items.push({ f: `${an}-${md}`, t, tipo: 'Fecha especial' }));
  return items.sort((a, b) => a.f.localeCompare(b.f) || (a.hora || '').localeCompare(b.hora || ''));
}
function vCronograma() {
  const h = hoy(), todos = eventosCrono(), l = sel.cpas ? todos : todos.filter(x => x.f >= h);
  const meses = {}; l.forEach(x => (meses[x.f.slice(0, 7)] ||= []).push(x));
  return head('Cronograma', 'Fechas importantes del año: eventos, citaciones, reuniones y periodos académicos.', puedeComunicar() ? `<button class="btn" type="button" onclick="formComunicado('Evento', true)">Nuevo evento</button>` : '') +
    `<div class="panel"><label class="chk"><input type="checkbox" ${sel.cpas ? 'checked' : ''} onchange="sel.cpas=this.checked;render()"> Mostrar también las fechas pasadas</label>
    ${Object.keys(meses).length ? Object.entries(meses).map(([m, xs]) => `<h2 style="margin-top:16px">${(t => t[0].toUpperCase() + t.slice(1))(new Date(m + '-15T12:00:00').toLocaleDateString('es-CO', { month: 'long', year: 'numeric' }))}</h2>
      <ul class="list crono">${xs.map(x => `<li class="${x.f < h ? 'dim' : ''}"><span class="crono-f"><strong>${new Date(x.f + 'T12:00:00').getDate()}</strong>${DIAS_SEM[isoDow(x.f)].slice(0, 3)}</span><div><strong>${esc(x.t)}</strong> <span class="tag ${x.tipo === 'Citación' ? 't3' : x.tipo === 'Evento' ? 't2' : x.tipo === 'Fecha especial' ? 't1' : ''}">${esc(x.tipo)}</span><br><span class="muted">${x.hora ? x.hora : ''}${x.d ? (x.hora ? ' · ' : '') + esc(x.d) : ''}</span>${x.id && x.mio && !isFam() ? `<br><button class="linkbtn" type="button" onclick="formEditarEvento('${x.id}')">Editar</button> · <button class="linkbtn" type="button" onclick="borrarComunicado('${x.id}')">Eliminar</button>` : ''}</div></li>`).join('')}</ul>`).join('')
      : '<p class="empty">No hay fechas próximas. Los eventos y citaciones con fecha aparecen aquí automáticamente.</p>'}</div>`;
}

// Revisión 20 oct (44a): los eventos del cronograma se pueden corregir (título, detalle, fecha y hora) o eliminar.
function formEditarEvento(id) {
  const c = (S.coms || []).find(x => x.id === id); if (!c) return;
  openModal(`Editar: ${c.titulo}`, `<p class="muted">Los cambios los ven de inmediato las familias que reciben este ${c.tipo === 'Citación' ? 'aviso' : 'evento'}.</p><div class="formgrid">
    ${fIn('eeTit', 'Título', c.titulo, 'maxlength="150"')}
    ${fFH('eeF', 'Fecha y hora', aLocal(c.fecha_evento))}
    <label class="field full"><span>Mensaje</span><textarea id="eeCue" rows="4">${esc(c.cuerpo || '')}</textarea></label></div>
    <div class="modal-foot"><button class="btn ghost" type="button" onclick="closeModal()">Cancelar</button><button class="btn" id="eeBtn" type="button" onclick="guardarEvento('${id}')">Guardar cambios</button></div>`);
}
async function guardarEvento(id) {
  const titulo = vv('eeTit'), cuerpo = vv('eeCue'), f = $('#eeF').value;
  if (!titulo || !cuerpo) return toast('Escriba el título y el mensaje');
  if (!f) return toast('Escriba la fecha y la hora: sin fecha no aparece en el cronograma');
  const d = { titulo, cuerpo, fecha_evento: new Date(f).toISOString() };
  const r = await busy('#eeBtn', () => guard(() => uno(db.from('comunicados').update(d).eq('id', id).select(COM_COLS).single()), 'Evento actualizado'));
  if (r) { S.coms = S.coms.map(x => x.id === id ? r : x); closeModal(); render(); }
}

/* ---------- Redes sociales del colegio ---------- */
const REDES = [['red_facebook', 'Facebook'], ['red_instagram', 'Instagram'], ['red_youtube', 'YouTube'], ['red_tiktok', 'TikTok']];
const urlSegura = u => /^https:\/\/[^\s"'<>]+$/.test(u || '') ? u : '';
// Acepta el enlace como lo pegue la persona (con o sin https://) y lo deja en https://
function normUrl(v) {
  let t = String(v || '').trim(); if (!t) return '';
  t = t.replace(/^http:\/\//i, 'https://'); if (!/^https:\/\//i.test(t)) t = 'https://' + t.replace(/^\/+/, '');
  try { const u = new URL(t); return /\./.test(u.hostname) && !/[\s"'<>]/.test(t) ? u.href : null; } catch { return null; }
}
function redesHTML() {
  const k = S.k, l = REDES.filter(([c]) => urlSegura(k[c])).map(([c, n]) => `<a class="btn ghost sm" href="${esc(k[c])}" target="_blank" rel="noopener">${n}</a>`);
  if (urlSegura(k.web)) l.push(`<a class="btn ghost sm" href="${esc(k.web)}" target="_blank" rel="noopener">Página web</a>`);
  return l.length ? `<section class="panel redes"><h2>Síganos</h2><div class="toolbar" style="margin:0">${l.join('')}</div></section>` : '';
}
function panelRedes() {
  const r = esRector(), k = S.k;
  return `<div class="panel"><h2>Redes sociales</h2><p class="muted">Aparecen en el inicio de las familias y del personal. Pegue el enlace completo de cada red (empieza por https://).</p>
    <div class="formgrid">${REDES.map(([c, n]) => fIn('rs_' + c, n, k[c] || '', `placeholder="https://" ${r ? '' : 'disabled'}`)).join('')}</div>
    ${r ? '<div class="toolbar" style="margin-top:12px"><button class="btn" type="button" onclick="guardarRedes()">Guardar redes</button></div>' : ''}</div>`;
}
async function guardarRedes() {
  const d = {};
  for (const [c, n] of REDES) { const v = vv('rs_' + c), u = v ? normUrl(v) : ''; if (u === null) return toast(`El enlace de ${n} no parece válido. Cópielo desde la barra de direcciones`); d[c] = u || null; }
  await guardarColegio(d, 'Redes guardadas');
}

/* =====================================================================
   Etapa 2B: campana de avisos, "Hoy" para las familias, mensajes privados,
   autorizaciones y citas
   ===================================================================== */
function llenarEsts(id, gid) { const el = document.getElementById(id); if (el) el.innerHTML = estsDe(gid).map(e => opt(e.id, `${e.apellidos} ${e.nombres}`)).join(''); }
const atiende = () => ctx && ['rector', 'coordinador', 'docente'].includes(ctx.rol);
const fechaHoraCorta = t => new Date(t).toLocaleString('es-CO', { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
// Revisión 20 oct: fecha y hora en dos casillas claras (día en calendario + hora en lista) con el resultado escrito debajo.
// El valor combinado queda en un campo oculto con el mismo id, así el resto del código lo lee igual (AAAA-MM-DDTHH:MM).
const HORAS_FH = (() => { const l = []; for (let h = 6; h <= 21; h++) for (const m of ['00', '15', '30', '45']) l.push(`${String(h).padStart(2, '0')}:${m}`); return l; })();
function fFH(id, l, v = '') {
  const [d, t0] = (v || '').split('T'), t = (t0 || '').slice(0, 5), hs = t && !HORAS_FH.includes(t) ? [...HORAS_FH, t].sort() : HORAS_FH;
  return `<div class="field fh"><span>${l}</span><div class="fh-row"><input type="date" id="${id}D" value="${d || ''}" onchange="fhTxt('${id}')" aria-label="Día">
    <select id="${id}H" onchange="fhTxt('${id}')" aria-label="Hora"><option value="">Hora…</option>${hs.map(h => opt(h, hora12(h), t)).join('')}</select></div>
    <small class="muted fh-txt" id="${id}T">${d && t ? '✓ ' + fechaHoraCorta(`${d}T${t}`) : 'Elija el día y la hora'}</small><input type="hidden" id="${id}" value="${d && t ? `${d}T${t}` : ''}"></div>`;
}
function fhTxt(id) {
  const d = $('#' + id + 'D').value, h = $('#' + id + 'H').value;
  $('#' + id).value = d && h ? `${d}T${h}` : '';
  $('#' + id + 'T').textContent = d && h ? '✓ ' + fechaHoraCorta(`${d}T${h}`) : d ? 'Ahora elija la hora' : 'Elija el día y la hora';
}

const aplicaAut = (a, eid) => a.destino === 'todos' || a.grupo_id === est(eid)?.grupo_id;
const autAbierta = a => !a.fecha_limite || a.fecha_limite >= hoy();

/* ---------- Novedades (campana) ---------- */
async function cargarNovedades() {
  const n = { msg: 0, aut: [], citasPend: 0, citasProx: [], fotosHoy: 0, horarioHoy: [], pedidos: 0, pedidosStaff: 0, pedCambios: [] };
  try {
    if (isFam()) {
      const e = propio(); if (!e) { S.nov = n; return; }
      const [m, au, ra, ci] = await Promise.all([
        q(db.from('mensajes').select('id').eq('estudiante_id', e).eq('de_familia', false).is('leido_en', null).limit(200)),
        q(db.from('autorizaciones').select('id,titulo,detalle,fecha_evento,fecha_limite,destino,grupo_id,autor_nombre,creado_en').eq('colegio_id', ctx.colegio_id).order('creado_en', { ascending: false }).limit(60)),
        q(db.from('respuestas_aut').select('autorizacion_id,autoriza').eq('estudiante_id', e)),
        q(db.from('citas').select('id,fecha,estado,modalidad,personal_id,motivo').eq('estudiante_id', e).in('estado', ['Solicitada', 'Confirmada']).order('creado_en')),
      ]);
      n.msg = isAcud() ? m.length : 0;   // el estudiante no usa mensajes ni citas (son de la familia)
      const resp = new Set(ra.map(r => r.autorizacion_id));
      if (isAcud()) n.aut = au.filter(a => aplicaAut(a, e) && autAbierta(a) && !resp.has(a.id));
      n.citasProx = isAcud() ? ci.filter(c => c.estado === 'Confirmada' && c.fecha && c.fecha.slice(0, 10) >= hoy()) : [];
      if (isAcud() && S.k?.tienda_activa) { n.pedCambios = await q(db.from('pedidos').select('id,numero,estado').eq('estudiante_id', e).eq('visto_familia', false).limit(20)).catch(() => []); n.pedidos = n.pedCambios.length; }
      const g = est(e)?.grupo_id;
      if (g) {
        const [fo, ho] = await Promise.all([
          q(db.from('fotos_clase').select('id').eq('grupo_id', g).eq('fecha', hoy()).limit(20)).catch(() => []),
          q(db.from('horario').select('*').eq('grupo_id', g).order('id')).catch(() => []),
        ]);
        n.fotosHoy = fo.length; n.horarioHoy = ho.filter(h => h.dia === isoDow(hoy())).sort((a, b) => a.bloque - b.bloque);
      }
    } else if (atiende()) {
      const [m, ci] = await Promise.all([
        q(db.from('mensajes').select('id').eq('personal_id', ctx.id).eq('de_familia', true).is('leido_en', null).limit(500)),
        q(db.from('citas').select('id,fecha,estado,estudiante_id,motivo,modalidad').eq('personal_id', ctx.id).in('estado', ['Solicitada', 'Confirmada']).order('creado_en')),
      ]);
      n.msg = m.length; n.citasPend = ci.filter(c => c.estado === 'Solicitada').length;
      n.citasProx = ci.filter(c => c.estado === 'Confirmada' && c.fecha && c.fecha.slice(0, 10) >= hoy());
    }
    if (manejaPagos() && S.k?.pago_bold_auto) await verificarBold().catch(() => 0);
    if (manejaPagos()) n.pedidosStaff = (await q(db.from('pedidos').select('id').eq('colegio_id', ctx.colegio_id).in('estado', ['Por confirmar', 'Pagado']).limit(500)).catch(() => [])).length;
  } catch (e) { console.warn(e); }
  S.nov = n;
}
function totalNov() {
  if (isEst() && !alDia()) return 0;
  if (isFam() && !alDia()) return noLeidos();
  const n = S.nov || {}; let t = (n.msg || 0) + (n.aut?.length || 0) + (n.citasPend || 0) + (n.pedidos || 0) + (n.pedidosStaff || 0) + (n.citasProx || []).filter(c => c.fecha.slice(0, 10) <= sumarDias(hoy(), 1)).length;
  if (isFam()) t += noLeidos() + (S.camPend || 0);
  return t;
}
function verAvisos() {
  if (isEst() && !alDia()) return openModal('Avisos', '<p class="muted">No tiene avisos.</p>');
  const n = S.nov || {}, items = [];
  const it = (txt, vista, extra = '') => restringida(vista) ? null : items.push(`<button type="button" class="perfil" onclick="closeModal();${extra}go('${vista}')"><strong>${txt}</strong></button>`);
  if (isFam() && noLeidos()) it(`${noLeidos()} ${noLeidos() === 1 ? 'comunicado sin leer' : 'comunicados sin leer'}`, 'comunicados');
  if (isFam() && S.camPend && verCampus() && alDia()) it(`${S.camPend} ${S.camPend === 1 ? 'actividad pendiente' : 'actividades pendientes'} en el campus virtual`, 'campus');
  if (n.msg) it(`${n.msg} ${n.msg === 1 ? 'mensaje nuevo' : 'mensajes nuevos'}`, 'mensajes');
  if (n.aut?.length) it(`${n.aut.length} ${n.aut.length === 1 ? 'autorización por responder' : 'autorizaciones por responder'}`, 'autorizaciones');
  if (n.citasPend) it(`${n.citasPend} ${n.citasPend === 1 ? 'solicitud de cita por responder' : 'solicitudes de cita por responder'}`, 'citas');
  (n.citasProx || []).filter(c => c.fecha.slice(0, 10) <= sumarDias(hoy(), 1)).forEach(c => it(`Cita ${c.fecha.slice(0, 10) === hoy() ? 'hoy' : 'mañana'}: ${fechaHoraCorta(c.fecha)}`, 'citas'));
  (n.pedCambios || []).forEach(p => it(`Su pedido No. ${p.numero}: ${p.estado.toLowerCase()}`, 'tienda'));
  if (n.pedidosStaff) it(`${n.pedidosStaff} ${n.pedidosStaff === 1 ? 'pedido de la tienda por atender' : 'pedidos de la tienda por atender'}`, 'pedidos', "sel.ttab='pedidos';sel.pfil='atender';");
  openModal('Avisos', items.length ? `<div class="perfiles">${items.join('')}</div>` : '<p class="muted">No tiene avisos pendientes. Aquí le aparecerán los mensajes nuevos, las autorizaciones por responder y las citas próximas.</p>');
}

// v0.34: docentes y directivos ven en su inicio los mensajes y citas nuevos (antes solo el número de la campana)
function novStaffHTML() {
  const n = S.nov || {}, l = [];
  if (n.msg) l.push(`<button class="linkbtn" type="button" onclick="go('mensajes')">${n.msg} ${n.msg === 1 ? 'mensaje nuevo' : 'mensajes nuevos'} de familias</button>`);
  if (n.citasPend) l.push(`<button class="linkbtn" type="button" onclick="go('citas')">${n.citasPend} ${n.citasPend === 1 ? 'solicitud de cita por responder' : 'solicitudes de cita por responder'}</button>`);
  (n.citasProx || []).filter(c => c.fecha.slice(0, 10) <= sumarDias(hoy(), 1)).forEach(c => l.push(`<button class="linkbtn" type="button" onclick="go('citas')">Cita ${c.fecha.slice(0, 10) === hoy() ? 'hoy' : 'mañana'}: ${fechaHoraCorta(c.fecha)}</button>`));
  return l.length ? `<div class="note nov-staff"><strong>Novedades:</strong> ${l.join(' · ')}</div>` : '';
}

/* ---------- "Hoy" para la familia (arriba del inicio) ---------- */
function hoyFamilia() {
  const e = est(propio()); if (!e) return '';
  const n = S.nov || {}, h = hoy(), aviso = [];
  const a = S.asis?.[`${h}|${e.id}`];
  if (a === 'A' && isAcud()) aviso.push(`<div class="note bloqueo"><strong>Hoy ${esc(e.nombres)} no asistió al colegio.</strong> Si faltó por un motivo justificado, envíe la excusa. <button class="btn sm" type="button" onclick="go('excusas')">Enviar excusa</button></div>`);
  else if (a === 'T') aviso.push(`<div class="note"><strong>Hoy ${esc(e.nombres)} llegó tarde al colegio.</strong></div>`);
  const eventos = (S.coms ? comsMios() : []).filter(c => c.fecha_evento && c.fecha_evento.slice(0, 10) >= h && c.fecha_evento.slice(0, 10) <= sumarDias(h, 7));
  const fil = [];
  if (noLeidos()) fil.push(`<li><button class="linkbtn" type="button" onclick="go('comunicados')">${noLeidos()} ${noLeidos() === 1 ? 'comunicado sin leer' : 'comunicados sin leer'}</button></li>`);
  if (n.msg) fil.push(`<li><button class="linkbtn" type="button" onclick="go('mensajes')">${n.msg} ${n.msg === 1 ? 'mensaje nuevo del colegio' : 'mensajes nuevos del colegio'}</button></li>`);
  if (n.aut?.length) fil.push(`<li><button class="linkbtn" type="button" onclick="go('autorizaciones')">${n.aut.length} ${n.aut.length === 1 ? 'autorización por responder' : 'autorizaciones por responder'}</button></li>`);
  (n.citasProx || []).forEach(c => fil.push(`<li><button class="linkbtn" type="button" onclick="go('citas')">Cita: ${fechaHoraCorta(c.fecha)} (${esc(c.modalidad)})</button></li>`));
  eventos.forEach(c => fil.push(`<li><button class="linkbtn" type="button" onclick="go('cronograma')">${esc(c.tipo)}: ${esc(c.titulo)} · ${fechaHoraCorta(c.fecha_evento)}</button></li>`));
  (n.pedCambios || []).forEach(p => fil.push(`<li><button class="linkbtn" type="button" onclick="go('tienda')">Su pedido No. ${p.numero} de la tienda: ${esc(p.estado.toLowerCase())}</button></li>`));
  if (n.fotosHoy) fil.push(`<li><button class="linkbtn" type="button" onclick="sel.gdia='${h}';go('galeria')">${n.fotosHoy} ${n.fotosHoy === 1 ? 'foto nueva' : 'fotos nuevas'} de la clase de hoy</button></li>`);
  const clases = (n.horarioHoy || []).map(x => `${x.hora ? esc(x.hora) + ' · ' : ''}${esc(nomAsig(x.asignatura_id) || '')}`).filter(t => t.trim());
  return `${aviso.join('')}<section class="panel hoy"><h2>Hoy, ${fechaLarga(h)}</h2>
    <div class="cols"><div><h3>Pendientes y novedades</h3>${fil.length ? `<ul class="list">${fil.join('')}</ul>` : '<p class="muted">No hay novedades por ahora.</p>'}</div>
    <div><h3>Clases de hoy</h3>${clases.length ? `<ul class="list">${clases.map(c => `<li>${c}</li>`).join('')}</ul>` : `<p class="muted">${isoDow(h) >= 6 ? 'Hoy no hay clases.' : 'El colegio aún no ha publicado el horario.'}</p>`}</div></div>
    ${isAcud() ? `<div class="toolbar" style="margin-top:10px"><button class="btn sm" type="button" onclick="go('mensajes')">Escribir al colegio</button><button class="btn ghost sm" type="button" onclick="go('citas')">Pedir una cita</button></div>` : ''}</section>`;
}

/* ---------- Mensajes privados ---------- */
let msjs = [], contactos2 = [];
async function prepMensajes() {
  if (isFam()) {
    const e = propio();
    [msjs, contactos2] = await Promise.all([
      all(() => db.from('mensajes').select('*').eq('estudiante_id', e).order('creado_en').order('id')),
      q(db.rpc('contactos_colegio', { p_estudiante: e })).catch(() => []),
    ]);
    if (!sel.hilo || !contactos2.some(c => c.id === sel.hilo)) sel.hilo = (msjs.length ? msjs[msjs.length - 1].personal_id : '') || '';
  } else {
    msjs = await all(() => db.from('mensajes').select('*').eq('personal_id', ctx.id).order('creado_en').order('id'));
    if (sel.hilo && !est(sel.hilo)) sel.hilo = '';
  }
  if (sel.hilo) await leerHilo();
}
async function leerHilo() {
  const [e, p] = isFam() ? [propio(), sel.hilo] : [sel.hilo, ctx.id];
  const sin = msjs.filter(m => m.estudiante_id === e && m.personal_id === p && !m.leido_en && m.de_familia === !isFam());
  if (!sin.length) return;
  await q(db.rpc('leer_mensajes', { p_estudiante: e, p_personal: p })).catch(() => {});
  sin.forEach(m => m.leido_en = new Date().toISOString());
  if (S.nov) S.nov.msg = Math.max(0, (S.nov.msg || 0) - sin.length);
}
function hilosPersonal() {
  const map = new Map();
  msjs.forEach(m => { const h = map.get(m.estudiante_id) || { eid: m.estudiante_id, ult: m, sin: 0 }; h.ult = m; if (m.de_familia && !m.leido_en) h.sin++; map.set(m.estudiante_id, h); });
  return [...map.values()].sort((a, b) => b.ult.creado_en.localeCompare(a.ult.creado_en));
}
const ROL_CONT = c => c.director ? 'Director(a) de grupo' : c.rol === 'docente' ? 'Docente' + (c.asignaturas ? ' de ' + c.asignaturas : '') : ROL_TXT[c.rol];
function vMensajes() {
  const fam = isFam();
  if (fam && !isAcud()) return head('Mensajes') + '<div class="panel empty">Los mensajes con el colegio los maneja el acudiente.</div>';
  if (!fam && !atiende()) return head('Mensajes') + '<div class="panel empty">Esta sección es para rectoría, coordinación y docentes.</div>';
  let lista, titulo = '', hilo = [];
  if (fam) {
    lista = contactos2.map(c => { const sin = msjs.filter(m => m.personal_id === c.id && !m.de_familia && !m.leido_en).length;
      return `<button type="button" class="hilo ${c.id === sel.hilo ? 'act' : ''}" onclick="abrirHilo('${c.id}')"><strong>${esc(c.nombre)}</strong>${sin ? ` <span class="badge">${sin}</span>` : ''}<span>${esc(ROL_CONT(c))}</span></button>`; }).join('');
    const c = contactos2.find(x => x.id === sel.hilo); if (c) { titulo = `${esc(c.nombre)} · ${esc(ROL_CONT(c))}`; hilo = msjs.filter(m => m.personal_id === c.id); }
  } else {
    const hs = hilosPersonal();
    lista = hs.map(h => { const e = est(h.eid); return `<button type="button" class="hilo ${h.eid === sel.hilo ? 'act' : ''}" onclick="abrirHilo('${h.eid}')"><strong>Familia de ${esc(e ? nom(e) : 'un estudiante')}</strong>${h.sin ? ` <span class="badge">${h.sin}</span>` : ''}<span>${esc(grupo(e?.grupo_id)?.nombre || '')} · ${fechaHoraCorta(h.ult.creado_en)}</span></button>`; }).join('');
    const e = est(sel.hilo); if (e) { titulo = `Familia de ${esc(nom(e))} · ${esc(grupo(e.grupo_id)?.nombre || '')}`; hilo = msjs.filter(m => m.estudiante_id === e.id); }
  }
  const sinLista = fam ? '<p class="muted">Aún no hay docentes asignados al curso.</p>' : '<p class="muted">Aún no tiene conversaciones. Use "Nuevo mensaje" para escribirle a una familia.</p>';
  setTimeout(() => { const b = $('#hiloMsjs'); if (b) b.scrollTop = b.scrollHeight; }, 0);
  return head('Mensajes', fam ? 'Escríbale directamente al director de grupo, a los docentes o a coordinación. Solo usted y esa persona ven la conversación.' : 'Conversaciones privadas con las familias. Solo usted y la familia ven cada conversación.',
    fam ? '' : '<button class="btn" type="button" onclick="nuevoMensaje()">Nuevo mensaje</button>') +
    `<div class="mensajes ${sel.hilo ? 'con-hilo' : ''}"><aside class="panel hilos">${lista || sinLista}</aside>
      <section class="panel conv">${titulo ? `<div class="conv-head"><button class="btn ghost sm volver-hilos" type="button" onclick="sel.hilo='';render()">← Conversaciones</button><h2>${titulo}</h2></div>
        <div class="burbujas" id="hiloMsjs">${hilo.length ? hilo.map(m => { const mio = fam ? m.de_familia : !m.de_familia; return `<div class="burbuja ${mio ? 'mia' : ''}"><p>${esc(m.texto)}</p><span>${esc(mio ? 'Usted' : m.autor_nombre || '')} · ${fechaHoraCorta(m.creado_en)}${mio && m.leido_en ? ' · Leído' : ''}</span></div>`; }).join('') : '<p class="muted">Aún no hay mensajes. Escriba el primero.</p>'}</div>
        <div class="enviar"><textarea id="msjTxt" maxlength="2000" placeholder="Escriba su mensaje…"></textarea><button class="btn" type="button" id="msjBtn" onclick="enviarMensaje()">Enviar</button></div>
        <p class="muted" style="font-size:.85rem;margin:6px 0 0">Para algo urgente, comuníquese con el colegio por teléfono.</p>`
      : '<p class="empty">Elija una conversación.</p>'}</section></div>`;
}
async function abrirHilo(id) { sel.hilo = id; await guard(leerHilo); render(); }
async function enviarMensaje() {
  const t = vv('msjTxt'); if (!t) return toast('Escriba el mensaje');
  const d = isFam() ? { estudiante_id: propio(), personal_id: sel.hilo, texto: t } : { estudiante_id: sel.hilo, personal_id: ctx.id, texto: t };
  await busy('#msjBtn', async () => {
    const r = await guard(() => q(db.from('mensajes').insert(d).select().single()));
    if (r) { msjs.push(r); render(); }
  });
}
function nuevoMensaje() {
  const gs = isDir() ? S.grupos : gruposVis(); if (!gs.length) return toast('No tiene cursos asignados');
  openModal('Nuevo mensaje a una familia', `<div class="formgrid"><label class="field"><span>Curso</span><select id="nmG" onchange="llenarEsts('nmE',this.value)">${gs.map(g => opt(g.id, g.nombre)).join('')}</select></label>
    <label class="field"><span>Estudiante</span><select id="nmE">${estsDe(gs[0].id).map(e => opt(e.id, `${e.apellidos} ${e.nombres}`)).join('')}</select></label></div>
    <div class="modal-foot"><button class="btn ghost" type="button" onclick="closeModal()">Cancelar</button><button class="btn" type="button" onclick="const e=document.getElementById('nmE').value;if(!e)return;closeModal();sel.hilo=e;render()">Abrir conversación</button></div>`);
}

/* ---------- Autorizaciones ---------- */
let auts = [], resps = [];
async function prepAutorizaciones() {
  auts = await all(() => db.from('autorizaciones').select('*').eq('colegio_id', ctx.colegio_id).order('creado_en', { ascending: false }).order('id'));
  if (isFam()) resps = await q(db.from('respuestas_aut').select('*').eq('estudiante_id', propio()));
  else {
    const ids = auts.map(a => a.id); resps = [];
    for (const part of chunks(ids, 60)) resps.push(...await all(() => db.from('respuestas_aut').select('*').in('autorizacion_id', part).order('autorizacion_id').order('estudiante_id')));
  }
}
function vAutorizaciones() {
  if (isFam()) {
    const e = propio(), l = auts.filter(a => aplicaAut(a, e));
    return head('Autorizaciones', `Permisos que el colegio le pide para ${esc(est(e)?.nombres || 'su hijo(a)')}: salidas pedagógicas, eventos, uso de imagen. Responda Sí o No.`) +
      (l.length ? `<div class="card-list">${l.map(a => { const r = resps.find(x => x.autorizacion_id === a.id), ab = autAbierta(a);
        return `<article class="item ${!r && ab ? 'unread' : ''}"><h3>${esc(a.titulo)}</h3><div class="meta">${esc(a.autor_nombre || '')} · ${fechaHora(a.creado_en)}${a.fecha_evento ? ` · Fecha: ${fechaLarga(a.fecha_evento)}` : ''}${a.fecha_limite ? ` · Responder hasta: ${fechaLarga(a.fecha_limite)}` : ''}</div>
          <p style="white-space:pre-wrap">${esc(a.detalle)}</p>
          ${r ? `<p><span class="tag ${r.autoriza ? '' : 't3'}">${r.autoriza ? 'Usted autorizó' : 'Usted no autorizó'}</span> <span class="muted">${fechaHora(r.respondido_en)}</span></p>` : ''}
          ${isAcud() && ab && !r ? `<div class="toolbar" style="margin:6px 0 0"><button class="btn sm" type="button" onclick="responderAut('${a.id}', true)">Sí autorizo</button><button class="btn ghost sm" type="button" onclick="responderAut('${a.id}', false)">No autorizo</button></div>` : ''}
          ${isAcud() && r ? (r.cambio_pedido_en ? `<p class="note">Usted pidió cambiar esta respuesta el ${fechaHora(r.cambio_pedido_en)}. Coordinación la revisará.</p>` : `<div class="toolbar" style="margin:6px 0 0"><button class="btn ghost sm" type="button" onclick="pedirCambioAut('${a.id}')">Pedir cambio de respuesta</button></div>`) : ''}
          ${!ab && !r ? '<p class="muted">El plazo para responder venció.</p>' : ''}</article>`; }).join('')}</div>`
      : '<div class="panel empty">No hay autorizaciones por ahora.</div>');
  }
  const puede = isDir() || isDoc();
  const vis = auts.filter(a => isDir() || isTes() || a.destino === 'todos' || gruposVis().some(g => g.id === a.grupo_id));
  return head('Autorizaciones', 'Pida a las familias autorización para salidas pedagógicas, eventos o uso de imagen, y vea quién respondió.', puede ? '<button class="btn" type="button" onclick="formAutorizacion()">Nueva autorización</button>' : '') +
    (vis.length ? `<div class="card-list">${vis.map(a => { const es = S.ests.filter(e => e.estado === 'Activo' && !e.control && (a.destino === 'todos' || e.grupo_id === a.grupo_id)), rs = resps.filter(r => r.autorizacion_id === a.id);
      const si = rs.filter(r => r.autoriza).length, no = rs.filter(r => !r.autoriza).length;
      return `<article class="item"><div style="display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap"><h3>${esc(a.titulo)}</h3><span class="tag">${a.destino === 'todos' ? 'Todo el colegio' : esc(grupo(a.grupo_id)?.nombre || '')}</span></div>
        <div class="meta">${esc(a.autor_nombre || '')} · ${fechaHora(a.creado_en)}${a.fecha_evento ? ` · Fecha: ${fechaLarga(a.fecha_evento)}` : ''}${a.fecha_limite ? ` · Responder hasta: ${fechaLarga(a.fecha_limite)}` : ''}</div>
        <p><span class="ok">${si} autorizaron</span> · <span class="malo">${no} no autorizaron</span> · <span class="muted">${Math.max(0, es.length - si - no)} sin responder</span></p>
        ${rs.filter(r => r.cambio_pedido_en).map(r => { const e = est(r.estudiante_id); return `<div class="note">Solicitud de cambio · ${esc(e ? nom(e) : '')}: hoy dice <strong>${r.autoriza ? 'Sí autoriza' : 'No autoriza'}</strong> y pide cambiarla. Motivo: ${esc(r.cambio_motivo || '')} <span class="muted">(${esc(r.cambio_por || '')}, ${fechaHora(r.cambio_pedido_en)})</span>
          ${puede('autorizaciones') ? `<div class="toolbar" style="margin:6px 0 0"><button class="btn sm" type="button" onclick="resolverCambioAut('${a.id}','${r.estudiante_id}',true)">Aprobar cambio</button><button class="btn ghost sm" type="button" onclick="resolverCambioAut('${a.id}','${r.estudiante_id}',false)">Negar</button></div>` : '<p class="muted">La aprueba coordinación o rectoría.</p>'}</div>`; }).join('')}
        <div class="toolbar" style="margin:6px 0 0"><button class="btn ghost sm" type="button" onclick="detalleAut('${a.id}')">Ver respuestas</button>${isDir() || a.creado_por === me.id ? `<button class="btn ghost sm" type="button" onclick="borrarAut('${a.id}')">Eliminar</button>` : ''}</div></article>`; }).join('')}</div>`
    : '<div class="panel empty">Aún no hay autorizaciones.</div>');
}
function formAutorizacion() {
  const gs = isDir() ? S.grupos : gruposVis();
  openModal('Nueva autorización', `<div class="formgrid">
    <label class="field"><span>Para</span><select id="auD" onchange="document.getElementById('auGB').hidden=this.value==='todos'">${isDir() ? opt('todos', 'Todo el colegio', 'todos') : ''}${opt('grupo', 'Un curso', isDir() ? '' : 'grupo')}</select></label>
    <label class="field" id="auGB" ${isDir() ? 'hidden' : ''}><span>Curso</span><select id="auG">${gs.map(g => opt(g.id, g.nombre)).join('')}</select></label>
    ${fIn('auT', 'Título', '', 'maxlength="150" placeholder="Ejemplo: Salida pedagógica al acuario"')}
    ${fIn('auF', 'Fecha de la actividad (opcional)', '', 'type="date"')}${fIn('auL', 'Responder hasta (opcional)', '', 'type="date"')}
    ${fTa('auX', 'Detalle', '', 'Lugar, horario, transporte, costo, qué deben llevar…')}</div>
    <div class="modal-foot"><button class="btn ghost" type="button" onclick="closeModal()">Cancelar</button><button class="btn" type="button" id="auBtn" onclick="guardarAut()">Enviar a las familias</button></div>`);
}
async function guardarAut() {
  const d = $('#auD').value, a = { colegio_id: ctx.colegio_id, destino: d, grupo_id: d === 'grupo' ? $('#auG').value : null, titulo: vv('auT'), detalle: vv('auX'), fecha_evento: vv('auF') || null, fecha_limite: vv('auL') || null };
  if (a.titulo.length < 3 || !a.detalle) return toast('Escriba el título y el detalle');
  if (a.fecha_limite && a.fecha_limite < hoy()) return toast('La fecha límite no puede ser anterior a hoy');
  const r = await busy('#auBtn', () => guard(() => q(db.from('autorizaciones').insert(a).select().single()), 'Autorización enviada'));
  if (r) { auts.unshift(r); closeModal(); render(); }
}
// Revisión 20 oct: la familia responde una sola vez; si necesita cambiar, lo pide y coordinación lo aprueba (queda el historial)
async function responderAut(id, si) {
  if (!await confirmar(`¿Confirmar "${si ? 'Sí autorizo' : 'No autorizo'}"? Después no podrá cambiarla usted mismo: tendrá que pedir el cambio a coordinación.`, si ? 'Sí, autorizo' : 'Sí, no autorizo')) return;
  const r = await guard(() => q(db.from('respuestas_aut').upsert({ autorizacion_id: id, estudiante_id: propio(), autoriza: si }, { onConflict: 'autorizacion_id,estudiante_id' }).select().single()), si ? 'Gracias, quedó autorizado' : 'Gracias, quedó registrada su respuesta');
  if (r) { resps = resps.filter(x => x.autorizacion_id !== id).concat(r); if (S.nov) S.nov.aut = (S.nov.aut || []).filter(a => a.id !== id); render(); }
}
async function pedirCambioAut(id) {
  const m = await pedirTexto('¿Por qué necesita cambiar su respuesta? Coordinación revisará su solicitud.', 'Ejemplo: el niño tiene cita médica ese día');
  if (!m) return;
  const ok = await guard(async () => { await q(db.rpc('pedir_cambio_aut', { p_aut: id, p_est: propio(), p_motivo: m })); return true; }, 'Solicitud enviada a coordinación');
  if (ok) { const r = resps.find(x => x.autorizacion_id === id); if (r) Object.assign(r, { cambio_pedido_en: new Date().toISOString(), cambio_motivo: m }); render(); }
}
async function resolverCambioAut(aid, eid, si) {
  const nota = si ? '' : await pedirTexto('Motivo para negar el cambio (la familia lo verá):', 'Opcional');
  if (nota === null) return;
  const ok = await guard(async () => { await q(db.rpc('resolver_cambio_aut', { p_aut: aid, p_est: eid, p_aprobar: si, p_nota: nota || null })); return true; }, si ? 'Cambio aprobado: la respuesta quedó cambiada' : 'Cambio negado');
  if (ok) { await prepAutorizaciones(); render(); }
}
function detalleAut(id) {
  const a = auts.find(x => x.id === id), es = S.ests.filter(e => e.estado === 'Activo' && !e.control && (a.destino === 'todos' || e.grupo_id === a.grupo_id)).sort((x, y) => (grupo(x.grupo_id)?.nombre || '').localeCompare(grupo(y.grupo_id)?.nombre || '') || nom(x).localeCompare(nom(y)));
  const rs = resps.filter(r => r.autorizacion_id === id);
  const fila = e => { const r = rs.find(x => x.estudiante_id === e.id); return `<tr><td>${esc(e.apellidos)} ${esc(e.nombres)}</td><td>${esc(grupo(e.grupo_id)?.nombre || '')}</td><td>${r ? (r.autoriza ? 'Sí autoriza' : 'No autoriza') : 'Sin responder'}</td><td>${r ? esc(r.nombre || '') + '<br>' + fechaHora(r.respondido_en) : ''}</td></tr>`; };
  lastDocs = `<section class="doc">${docHead('Autorización: ' + esc(a.titulo), a.fecha_evento ? fechaLarga(a.fecha_evento) : '')}<p style="white-space:pre-wrap">${esc(a.detalle)}</p><table><thead><tr><th>Estudiante</th><th>Curso</th><th>Respuesta</th><th>Quién respondió</th></tr></thead><tbody>${es.map(fila).join('')}</tbody></table></section>`;
  showDocs(lastDocs, 'Respuestas de la autorización', `Autorizacion ${a.titulo}`);
}
async function borrarAut(id) {
  if (!await confirmar('¿Eliminar esta autorización y sus respuestas?')) return;
  const ok = await guard(async () => { await q(db.from('autorizaciones').delete().eq('id', id)); return true; }, 'Autorización eliminada');
  if (ok) { auts = auts.filter(a => a.id !== id); render(); }
}

/* ---------- Citas ---------- */
let citas = [];
const ESTADO_CITA = { Solicitada: 't2', Confirmada: '', Cancelada: 't3', Realizada: '' };
async function prepCitas() {
  if (isFam()) {
    [citas, contactos2] = await Promise.all([
      all(() => db.from('citas').select('*').eq('estudiante_id', propio()).order('creado_en', { ascending: false }).order('id')),
      q(db.rpc('contactos_colegio', { p_estudiante: propio() })).catch(() => []),
    ]);
  } else {
    if (isDir()) await cargarMiembros().catch(() => {});
    const base = () => db.from('citas').select('*').order('creado_en', { ascending: false }).order('id');
    citas = await all(() => sel.citTodas && isDir() ? base().eq('colegio_id', ctx.colegio_id) : base().eq('personal_id', ctx.id));
  }
}
const nomPersonal = id => (contactos2.find(c => c.id === id) || (S.miembros || []).find(m => m.id === id))?.nombre || (id === ctx.id ? ctx.nombre : '');
function vCitas() {
  const fam = isFam();
  if (fam && !isAcud()) return head('Citas') + '<div class="panel empty">Las citas con el colegio las maneja el acudiente.</div>';
  const act = citas.filter(c => ['Solicitada', 'Confirmada'].includes(c.estado)), pas = citas.filter(c => !['Solicitada', 'Confirmada'].includes(c.estado));
  // Revisión 20 oct: quien tenga el permiso "Citas de otros" (por defecto rectoría y coordinación) también confirma o cambia
  const card = c => { const e = est(c.estudiante_id), mia = !fam && (c.personal_id === ctx.id || puede('citas'));
    return `<article class="item ${c.estado === 'Solicitada' && mia ? 'unread' : ''}"><div style="display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap"><h3>${fam ? esc(nomPersonal(c.personal_id) || 'Colegio') : 'Familia de ' + esc(e ? nom(e) : '')}</h3><span class="tag ${ESTADO_CITA[c.estado]}">${c.estado}</span></div>
      <div class="meta">${c.fecha ? fechaHoraCorta(c.fecha) + ' · ' : ''}${esc(c.modalidad)}${!fam ? ` · ${esc(grupo(e?.grupo_id)?.nombre || '')}` : ''}${!fam && c.personal_id !== ctx.id ? ` · Con ${esc(nomPersonal(c.personal_id))}` : ''} · ${c.pedida_por === 'familia' ? 'Pedida por la familia' : 'Programada por el colegio'}</div>
      <p><strong>Motivo:</strong> ${esc(c.motivo)}</p>${!fam && c.estado === 'Solicitada' && c.personal_id !== ctx.id ? `<p class="muted">La confirma ${esc(nomPersonal(c.personal_id) || 'la persona a quien la pidieron')}${mia ? ', o usted desde aquí' : ''}.</p>` : ''}${c.fecha_propuesta && c.estado === 'Solicitada' ? `<p class="muted">Fecha propuesta por la familia: ${fechaHoraCorta(c.fecha_propuesta)}</p>` : c.preferencia ? `<p class="muted">Horario que prefiere la familia: ${esc(c.preferencia)}</p>` : ''}${c.respuesta ? `<p><strong>Nota del colegio:</strong> ${esc(c.respuesta)}</p>` : ''}
      ${['Solicitada', 'Confirmada'].includes(c.estado) ? `<div class="toolbar" style="margin:6px 0 0">${mia ? `<button class="btn sm" type="button" onclick="formConfirmarCita('${c.id}')">${c.estado === 'Solicitada' ? 'Confirmar fecha' : 'Cambiar fecha'}</button>${c.estado === 'Confirmada' && c.fecha && c.fecha.slice(0, 10) <= hoy() ? `<button class="btn ghost sm" type="button" onclick="estadoCita('${c.id}','Realizada')">Marcar realizada</button>` : ''}` : ''}${mia || (fam && isAcud()) ? `<button class="btn ghost sm" type="button" onclick="estadoCita('${c.id}','Cancelada')">Cancelar cita</button>` : ''}</div>` : ''}</article>`; };
  return head('Citas', fam ? 'Pida una cita con el director de grupo, un docente o coordinación. El colegio le confirma la fecha y la hora.' : 'Solicitudes de cita de las familias y citas que usted programa.',
    fam ? '<button class="btn" type="button" onclick="formCita()">Pedir una cita</button>' : (atiende() ? '<button class="btn" type="button" onclick="formCita()">Programar una cita</button>' : '')) +
    (!fam && isDir() ? `<div class="panel"><label class="chk"><input type="checkbox" ${sel.citTodas ? 'checked' : ''} onchange="sel.citTodas=this.checked;go('citas')"> Ver las citas de todo el colegio</label></div>` : '') +
    `<h2>Próximas y pendientes</h2>${act.length ? `<div class="card-list">${act.map(card).join('')}</div>` : '<div class="panel empty">No hay citas pendientes.</div>'}
    ${pas.length ? `<h2 style="margin-top:18px">Anteriores</h2><div class="card-list">${pas.slice(0, 30).map(card).join('')}</div>` : ''}`;
}
// Horario de atención a padres (Parametrización → Institución)
const DSEM = ['', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo'];
const atn = () => S.k.atencion || { dias: [1, 2, 3, 4, 5], desde: '07:00', hasta: '12:00' };
const atnTxt = () => { const a = atn(), d = a.dias.slice().sort(); const seg = d.length && d.every((x, i) => !i || x === d[i - 1] + 1) && d.length > 2 ? `${DSEM[d[0]]} a ${DSEM[d[d.length - 1]]}` : d.map(x => DSEM[x]).join(', '); return `${seg}, de ${a.desde} a ${a.hasta}`; };
function franjasAtn() { const a = atn(), out = []; let [h, m] = a.desde.split(':').map(Number); const [hh, mm] = a.hasta.split(':').map(Number); while (h * 60 + m < hh * 60 + mm) { out.push(`${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`); m += 30; if (m >= 60) { h++; m -= 60; } } return out; }
const hora12 = t => { const [h, m] = t.split(':').map(Number); return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h < 12 ? 'a. m.' : 'p. m.'}`; };
function revisarDiaCita(el) { const ok = !el.value || atn().dias.includes(isoDow(el.value)); $('#ciAviso').textContent = ok ? '' : `Ese día el colegio no atiende a padres. Horario de atención: ${atnTxt()}.`; }
function formCita() {
  const fam = isFam(), gs = isDir() ? S.grupos : gruposVis();
  if (fam && !contactos2.length) return toast('Aún no hay docentes asignados al curso');
  if (!fam && !gs.length) return toast('No tiene cursos asignados');
  openModal(fam ? 'Pedir una cita' : 'Programar una cita con una familia', `<div class="formgrid">
    ${fam ? `<label class="field"><span>Con quién</span><select id="ciP">${contactos2.map(c => opt(c.id, `${c.nombre} · ${ROL_CONT(c)}`)).join('')}</select></label>`
      : `<label class="field"><span>Curso</span><select id="ciG" onchange="llenarEsts('ciE',this.value)">${gs.map(g => opt(g.id, g.nombre)).join('')}</select></label>
         <label class="field"><span>Estudiante</span><select id="ciE">${estsDe(gs[0].id).map(e => opt(e.id, `${e.apellidos} ${e.nombres}`)).join('')}</select></label>
         ${fFH('ciF', 'Fecha y hora')}`}
    <label class="field"><span>Modalidad</span><select id="ciM">${['Presencial', 'Virtual', 'Llamada'].map(m => opt(m, m, 'Presencial')).join('')}</select></label>
    ${fTa('ciX', 'Motivo', '', fam ? 'Cuéntele al colegio de qué quiere hablar' : 'Motivo de la cita')}
    ${fam ? `<div class="field full"><span>¿Cuándo le queda bien? El colegio atiende a padres los ${atnTxt()}.</span></div>
       <label class="field"><span>Día</span><input id="ciD" type="date" min="${sumarDias(hoy(), 1)}" max="${sumarDias(hoy(), 60)}" onchange="revisarDiaCita(this)"></label>
       <label class="field"><span>Hora</span><select id="ciH">${franjasAtn().map(t => opt(t, hora12(t))).join('')}</select></label>
       <p class="err full" id="ciAviso"></p>` : fIn('ciR', 'Indicaciones para la familia (opcional)', '', 'maxlength="500" placeholder="Ejemplo: sala de profesores, traer el cuaderno"')}</div>
    <div class="modal-foot"><button class="btn ghost" type="button" onclick="closeModal()">Cancelar</button><button class="btn" type="button" id="ciBtn" onclick="guardarCita()">${fam ? 'Enviar solicitud' : 'Programar y avisar'}</button></div>`);
}
async function guardarCita() {
  const fam = isFam(), d = { motivo: vv('ciX'), modalidad: $('#ciM').value };
  if (d.motivo.length < 3) return toast('Escriba el motivo');
  if (fam) {
    const dia = $('#ciD').value; if (!dia) return toast('Elija el día de la cita');
    if (!atn().dias.includes(isoDow(dia))) return toast(`Ese día no hay atención a padres. Horario: ${atnTxt()}`);
    Object.assign(d, { estudiante_id: propio(), personal_id: $('#ciP').value, fecha_propuesta: new Date(`${dia}T${$('#ciH').value}:00-05:00`).toISOString() });
  }
  else {
    const f = $('#ciF').value; if (!f) return toast('Escriba la fecha y hora');
    if (new Date(f) < new Date()) return toast('La fecha ya pasó');
    Object.assign(d, { estudiante_id: $('#ciE').value, personal_id: ctx.id, fecha: new Date(f).toISOString(), respuesta: vv('ciR') || null });
  }
  const r = await busy('#ciBtn', () => guard(() => q(db.from('citas').insert(d).select().single()), fam ? 'Solicitud enviada. El colegio le confirmará la fecha.' : 'Cita programada. La familia la verá en su cuenta.'));
  if (r) { citas.unshift(r); closeModal(); render(); }
}
function formConfirmarCita(id) {
  const c = citas.find(x => x.id === id), e = est(c.estudiante_id);
  const fx = c.fecha || c.fecha_propuesta, loc = fx ? new Date(new Date(fx).getTime() - new Date().getTimezoneOffset() * 6e4).toISOString().slice(0, 16) : '';
  openModal(`Cita con la familia de ${e ? nom(e) : ''}`, `<p><strong>Motivo:</strong> ${esc(c.motivo)}</p>${c.fecha_propuesta ? `<p class="muted">La familia propuso: <strong>${fechaHoraCorta(c.fecha_propuesta)}</strong>; puede confirmarla o cambiarla.</p>` : c.preferencia ? `<p class="muted">Prefiere: ${esc(c.preferencia)}</p>` : ''}
    <div class="formgrid">${fFH('ccF', 'Fecha y hora', loc)}
    <label class="field"><span>Modalidad</span><select id="ccM">${['Presencial', 'Virtual', 'Llamada'].map(m => opt(m, m, c.modalidad)).join('')}</select></label>
    ${fIn('ccR', 'Indicaciones para la familia (opcional)', c.respuesta || '', 'maxlength="500"')}</div>
    <div class="modal-foot"><button class="btn ghost" type="button" onclick="closeModal()">Cancelar</button><button class="btn" type="button" id="ccBtn" onclick="confirmarCita('${id}')">Confirmar cita</button></div>`);
}
async function confirmarCita(id) {
  const f = $('#ccF').value; if (!f) return toast('Escriba la fecha y hora');
  if (new Date(f) < new Date()) return toast('La fecha ya pasó');
  const r = await busy('#ccBtn', () => guard(() => uno(db.from('citas').update({ estado: 'Confirmada', fecha: new Date(f).toISOString(), modalidad: $('#ccM').value, respuesta: vv('ccR') || null }).eq('id', id).select().single()), 'Cita confirmada. La familia la verá en su cuenta.'));
  if (r) { citas = citas.map(c => c.id === id ? r : c); closeModal(); await cargarNovedades(); render(); }
}
async function estadoCita(id, estado) {
  if (estado === 'Cancelada' && !await confirmar('¿Cancelar esta cita?')) return;
  const r = await guard(() => uno(db.from('citas').update({ estado }).eq('id', id).select().single()), estado === 'Cancelada' ? 'Cita cancelada' : 'Cita marcada como realizada');
  if (r) { citas = citas.map(c => c.id === id ? r : c); await cargarNovedades(); render(); }
}

/* =====================================================================
   Horario de clases
   ===================================================================== */
const nomAsig = id => S.asigs.find(a => a.id === id)?.nombre || '';
const DIAS = ['', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];
let horario = [];
async function prepHorario() {
  if (isDir()) await cargarMiembros().catch(() => {});
  if (isFam()) { const e = est(propio()); sel.hg = e?.grupo_id || ''; }
  else { const gs = gruposVis(); if (!sel.hg || !(gs.find(g => g.id === sel.hg) || sel.hg === 'mio')) sel.hg = isDoc() ? 'mio' : gs.length ? primerConEst(gs).id : ''; }
  horario = !sel.hg ? [] : sel.hg === 'mio' ? await all(() => db.from('horario').select('*').eq('colegio_id', ctx.colegio_id).order('id')) : await all(() => db.from('horario').select('*').eq('grupo_id', sel.hg).order('id'));
}
// v0.34: en el celular el horario se ve (y se edita) un día a la vez, con un selector de día; en pantallas grandes y al imprimir, la semana completa
const diaHoyH = () => { const w = new Date().getDay(); return w >= 1 && w <= 6 ? w : 1; };
function selDiaH(dias) {
  const d = dias.includes(sel.hDia) ? sel.hDia : dias.includes(diaHoyH()) ? diaHoyH() : dias[0]; sel.hDia = d;
  return { d, html: `<label class="field solo-movil"><span>Día</span><select onchange="sel.hDia=+this.value;document.querySelectorAll('.hor-dias').forEach(t=>t.dataset.dia=this.value)">${dias.map(x => opt(x, DIAS[x], d)).join('')}</select></label>` };
}
function gridHorario(l, celda, porDia) {
  const sab = l.some(x => x.dia === 6), nb = Math.max(0, ...l.map(x => x.bloque));
  if (!nb) return '<div class="empty">Aún no hay horario registrado.</div>';
  const dias = [1, 2, 3, 4, 5].concat(sab ? [6] : []), sd = porDia ? selDiaH(dias) : null;
  return `${sd ? sd.html : ''}<div class="tbl"><table class="planilla${sd ? ' hor-dias' : ''}"${sd ? ` data-dia="${sd.d}"` : ''}><thead><tr><th>Hora</th>${dias.map(d => `<th class="hd-${d}">${DIAS[d]}</th>`).join('')}</tr></thead><tbody>
    ${Array.from({ length: nb }, (_, i) => i + 1).map(b => { const fila = l.filter(x => x.bloque === b); return `<tr><td><strong>${b}</strong>${fila.find(x => x.hora)?.hora ? `<br><span class="muted">${esc(fila.find(x => x.hora).hora)}</span>` : ''}</td>${dias.map(d => `<td class="hd-${d}">${fila.filter(x => x.dia === d).map(celda).join('<br>') || ''}</td>`).join('')}</tr>${S.k?.horario_cfg?.desc_despues === b && b < nb ? `<tr class="h-desc"><td colspan="${dias.length + 1}">☕ Descanso · ${S.k.horario_cfg.desc_min} minutos</td></tr>` : ''}`; }).join('')}
  </tbody></table></div>`;
}
function vHorario() {
  const gs = isFam() ? [] : gruposVis();
  if (!isFam() && !gs.length) return head('Horario') + sinGrupos();
  if (sel.hEdit && isDir()) return editorHorario();
  const mio = sel.hg === 'mio', mn = (ctx.nombre || '').toLowerCase().trim();
  const l = mio ? horario.filter(x => (x.docente || '').toLowerCase().trim() === mn) : horario;
  const celda = x => `<div class="h-cel" style="--c:${colorCurso(x.asignatura_id)}"><strong>${esc(nomAsig(x.asignatura_id) || '—')}</strong>${mio ? `<br><span>${esc(grupo(x.grupo_id)?.nombre || '')}</span>` : x.docente ? `<br><span>${esc(x.docente)}</span>` : ''}</div>`;
  return head('Horario de clases', isFam() ? esc(grupo(sel.hg)?.nombre || '') : 'Horario semanal por curso.', (l.length ? '<button class="btn ghost" type="button" onclick="imprimirHorario()">Imprimir</button>' : '') + (isDir() && sel.hg ? '<button class="btn" type="button" onclick="sel.hEdit=true;render()">Editar horario</button>' : '')) +
    (isFam() ? '' : `<div class="panel"><div class="toolbar"><label class="field"><span>Ver</span><select onchange="sel.hg=this.value;go('horario')">${isDoc() ? opt('mio', 'Mi horario', sel.hg) : ''}${gs.map(g => opt(g.id, g.nombre, sel.hg)).join('')}</select></label></div></div>`) +
    `<div class="panel">${gridHorario(l, celda, true)}${mio && !l.length && horario.length ? '<p class="muted">Su nombre no aparece en el horario de ningún curso. Pida a coordinación que lo asigne.</p>' : ''}</div>`;
}
function imprimirHorario() {
  const mio = sel.hg === 'mio', mn = (ctx.nombre || '').toLowerCase().trim(), l = mio ? horario.filter(x => (x.docente || '').toLowerCase().trim() === mn) : horario;
  const celda = x => `<div class="h-cel" style="--c:${colorCurso(x.asignatura_id)}"><strong>${esc(nomAsig(x.asignatura_id) || '—')}</strong>${x.docente && !mio ? `<br><span>${esc(x.docente)}</span>` : mio ? `<br><span>${esc(grupo(x.grupo_id)?.nombre || '')}</span>` : ''}</div>`;
  showDocs(`<section class="doc">${docHead('Horario de clases', mio ? esc(ctx.nombre) : esc(grupo(sel.hg)?.nombre || ''))}${gridHorario(l, celda)}</section>`, 'Horario', `Horario ${mio ? ctx.nombre : grupo(sel.hg)?.nombre || ''}`);
}
function editorHorario() {
  const g = grupo(sel.hg), as = asigsDe(g), docs = (() => { const t = (S.miembros || []).filter(m => m.rol === 'docente' && m.activo), del = t.filter(m => (S.dg || []).some(d => d.miembro_id === m.id && d.grupo_id === sel.hg)); return (del.length ? del : t).map(m => m.nombre); })();   // primero los docentes asignados al curso
  const nb = sel.hNb || Math.max(6, ...horario.map(x => x.bloque)), sab = sel.hSab ?? horario.some(x => x.dia === 6);
  const dias = [1, 2, 3, 4, 5].concat(sab ? [6] : []), hc = { inicio: '07:00', min: 45, desc_despues: 3, desc_min: 30, ...(S.k.horario_cfg || {}) };
  const c = (d, b) => horario.find(x => x.dia === d && x.bloque === b) || {};
  return head(`Editar horario: ${esc(g.nombre)}`, 'Elija la asignatura y el docente de cada hora. Deje en blanco los descansos o las horas libres.') +
    `<div class="panel"><div class="toolbar"><label class="field"><span>Horas de clase por día</span><select onchange="sel.hNb=+this.value;render()">${[4, 5, 6, 7, 8, 9, 10, 11, 12].map(n => opt(n, n, nb)).join('')}</select></label>
      <label class="chk"><input type="checkbox" ${sab ? 'checked' : ''} onchange="sel.hSab=this.checked;render()"> Incluir sábado</label></div>
      <fieldset class="revision"><legend>Jornada del colegio (para calcular las horas)</legend>
        <p class="muted" style="margin:0 0 8px">Cada colegio define cuánto dura cada clase y cuándo es el descanso. Pulse "Calcular horas" y se escriben solas en la columna Hora.</p>
        <div class="formgrid">${fIn('hjIni', 'Hora de entrada', hc.inicio, 'type="time"')}
        <label class="field"><span>Duración de cada clase</span><select id="hjMin">${[40, 45, 50, 55, 60, 90].map(n => opt(n, n === 60 ? '1 hora' : n === 90 ? '1 hora y media' : n + ' minutos', hc.min)).join('')}</select></label>
        <label class="field"><span>Descanso después de la hora</span><select id="hjDes">${opt(0, 'Sin descanso', hc.desc_despues)}${Array.from({ length: nb - 1 }, (_, i) => opt(i + 1, `${i + 1}.ª hora`, hc.desc_despues)).join('')}</select></label>
        <label class="field"><span>Duración del descanso</span><select id="hjDm">${[15, 20, 25, 30, 40, 45].map(n => opt(n, n + ' minutos', hc.desc_min)).join('')}</select></label></div>
        <div class="toolbar" style="margin-top:8px"><button class="btn ghost" type="button" onclick="calcularHoras()">Calcular horas</button></div></fieldset>
    ${(() => { const sd = selDiaH(dias); return `${sd.html}<div class="tbl"><table class="planilla hor-dias" data-dia="${sd.d}">`; })()}<thead><tr><th>Hora</th>${dias.map(d => `<th class="hd-${d}">${DIAS[d]}</th>`).join('')}</tr></thead><tbody>
    ${Array.from({ length: nb }, (_, i) => i + 1).map(b => `<tr><td><strong>${b}</strong><br><input class="hHora" data-b="${b}" style="width:110px" placeholder="7:00 a 7:50" value="${esc(horario.find(x => x.bloque === b && x.hora)?.hora || '')}"></td>
      ${dias.map(d => { const x = c(d, b); return `<td class="hd-${d}"><select class="hAs" data-d="${d}" data-b="${b}"><option value="">—</option>${as.map(a => opt(a.id, a.nombre, x.asignatura_id || '')).join('')}</select><br>
        <select class="hDoc" data-d="${d}" data-b="${b}"><option value="">Docente…</option>${[...new Set(docs.concat(x.docente ? [x.docente] : []))].map(n => opt(n, n, x.docente || '')).join('')}</select></td>`; }).join('')}</tr>`).join('')}
    </tbody></table></div>
    <div class="toolbar" style="margin-top:12px"><button class="btn ghost" type="button" onclick="sel.hEdit=false;render()">Cancelar</button><button class="btn" type="button" onclick="guardarHorario()">Guardar horario</button></div></div>`;
}
// Revisión 20 oct: horas calculadas según la duración de las clases y el descanso que defina el colegio
const h12c = m => { const H = Math.floor(m / 60), M = m % 60; return `${(H % 12) || 12}:${String(M).padStart(2, '0')}`; };
async function calcularHoras() {
  const cfg = { inicio: vv('hjIni') || '07:00', min: +vv('hjMin'), desc_despues: +vv('hjDes'), desc_min: +vv('hjDm') };
  let [h, m] = cfg.inicio.split(':').map(Number), t = h * 60 + m;
  document.querySelectorAll('.hHora').forEach(i => { const b = +i.dataset.b; i.value = `${h12c(t)} a ${h12c(t + cfg.min)}`; t += cfg.min; if (b === cfg.desc_despues) t += cfg.desc_min; });
  if (esRector() || isDir()) await guard(async () => { await q(db.rpc('colegio_horario_cfg', { p_colegio: S.k.id, p_cfg: cfg })); return true; }).then(r => { if (r) S.k.horario_cfg = cfg; });
  toast('Horas calculadas. Revise y pulse "Guardar horario"');
}
async function guardarHorario() {
  const horas = {}; document.querySelectorAll('.hHora').forEach(i => horas[i.dataset.b] = i.value.trim());
  const filas = [...document.querySelectorAll('.hAs')].map(s => { const doc = document.querySelector(`.hDoc[data-d="${s.dataset.d}"][data-b="${s.dataset.b}"]`).value;
    return { colegio_id: ctx.colegio_id, grupo_id: sel.hg, dia: +s.dataset.d, bloque: +s.dataset.b, hora: horas[s.dataset.b] || null, asignatura_id: s.value || null, docente: doc || null }; })
    .filter(x => x.asignatura_id || x.docente);
  // Revisión 20 oct: un docente no puede quedar en dos cursos a la misma hora
  const otros = (await guard(() => all(() => db.from('horario').select('grupo_id,dia,bloque,docente').eq('colegio_id', ctx.colegio_id).neq('grupo_id', sel.hg).not('docente', 'is', null).order('id')))) || [];
  const cruces = filas.filter(f => f.docente && otros.some(o => o.docente === f.docente && o.dia === f.dia && o.bloque === f.bloque))
    .map(f => `${f.docente}: ${DIAS[f.dia]} hora ${f.bloque} (ya está en ${grupo(otros.find(o => o.docente === f.docente && o.dia === f.dia && o.bloque === f.bloque).grupo_id)?.nombre || 'otro curso'})`);
  // v0.33: docentes puestos en un curso que no tienen asignado
  if (!cruces.length) {
    const dg = await q(db.from('docente_grupos').select('miembro_id').eq('grupo_id', sel.hg)).catch(() => []);
    const mm = dg.length ? await q(db.from('miembros').select('nombre').in('id', [...new Set(dg.map(x => x.miembro_id))])).catch(() => []) : [];
    const ok0 = new Set(mm.map(x => sinTilde(x.nombre))), sinAsig = [...new Set(filas.filter(f => f.docente && !ok0.has(sinTilde(f.docente))).map(f => f.docente))];
    if (sinAsig.length && !(await confirmar(`${sinAsig.join(', ')} no ${sinAsig.length === 1 ? 'tiene' : 'tienen'} asignado este curso. Se asigna en Usuarios y accesos › (tarjeta del docente) › «Asignar grupos y asignaturas». Si guarda así, no podrá${sinAsig.length === 1 ? '' : 'n'} tomar asistencia ni calificar aquí. ¿Guardar el horario de todas formas?`, 'Sí, guardar'))) return;
  }
  if (cruces.length) return dialogo(`<h3 style="margin-top:0">Hay cruces de horario</h3><p>Estos docentes ya tienen clase a esa hora en otro curso:</p><ul>${cruces.map(c => `<li>${esc(c)}</li>`).join('')}</ul><p class="muted">Cambie el docente o la hora y vuelva a guardar.</p><div class="modal-foot"><button class="btn" type="button" onclick="dlgFin(true)">Entendido</button></div>`);
  const ok = await guard(async () => { await q(db.from('horario').delete().eq('grupo_id', sel.hg)); if (filas.length) await q(db.from('horario').insert(filas)); return true; }, 'Horario guardado');
  if (ok) { sel.hEdit = false; sel.hNb = 0; sel.hSab = undefined; await go('horario'); }
}

/* =====================================================================
   Excusas de inasistencia
   ===================================================================== */
let excusas = [];
const COLS_EXC = 'id,estudiante_id,desde,hasta,motivo,estado,respuesta,enviada_por,revisada_por,creado_en,con_soporte';
async function prepExcusas() {
  if (isFam()) { excusas = await all(() => db.from('excusas').select(COLS_EXC).eq('estudiante_id', propio()).order('creado_en', { ascending: false })); return; }
  excusas = await all(() => db.from('excusas').select(COLS_EXC).eq('colegio_id', ctx.colegio_id).order('creado_en', { ascending: false }));
}
const tagExc = s => `<span class="tag ${s === 'Aprobada' ? '' : s === 'Rechazada' ? 't3' : 't2'}">${s}</span>`;
function filaExc(x, staff) {
  const e = est(x.estudiante_id);
  return `<article class="item ${x.estado === 'Pendiente' && staff ? 'unread' : ''}"><div style="display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap"><h3>${staff ? esc(e ? `${nom(e)} · ${grupo(e.grupo_id)?.nombre || ''}` : '') : (x.desde === x.hasta ? fechaLarga(x.desde) : `Del ${fmtF(x.desde)} al ${fmtF(x.hasta)}`)}</h3>${tagExc(x.estado)}</div>
    <div class="meta">${staff ? (x.desde === x.hasta ? fechaLarga(x.desde) : `Del ${fmtF(x.desde)} al ${fmtF(x.hasta)}`) + ' · ' : ''}Enviada por ${esc(x.enviada_por || 'el colegio')} el ${fechaHora(x.creado_en)}</div>
    <p style="white-space:pre-wrap">${esc(x.motivo)}</p>
    ${x.respuesta ? `<p class="muted">Respuesta: ${esc(x.respuesta)}</p>` : ''}${x.revisada_por ? `<p class="muted">Revisó: ${esc(x.revisada_por)}</p>` : ''}
    <div class="toolbar" style="margin:6px 0 0">${x.estado === 'Pendiente' && x.con_soporte !== false ? `<button class="btn ghost sm" type="button" onclick="verSoporte('${x.id}')">Ver soporte</button>` : ''}
    ${staff && x.estado === 'Pendiente' ? (puedeExcusa(x.estudiante_id) ? `<button class="btn sm" type="button" onclick="revisarExcusa('${x.id}','Aprobada')">Aprobar</button><button class="btn ghost sm" type="button" onclick="revisarExcusa('${x.id}','Rechazada')">Rechazar</button>` : '<span class="muted">La revisa coordinación o el director(a) de grupo</span>') : ''}
    ${staff && x.estado === 'Aprobada' && x.con_soporte !== false ? `<button class="btn ghost sm" type="button" onclick="verSoporte('${x.id}')">Ver soporte</button>` : ''}</div></article>`;
}
// v0.29: aprueban excusas quienes tengan el permiso «Aprobar excusas» y el director(a) del grupo del estudiante
function puedeExcusa(eid) { return puede('excusas') || (isDoc() && grupo(est(eid)?.grupo_id)?.director_miembro_id === ctx.id); }
function vExcusas() {
  if (isFam()) {
    const e = est(propio());
    return head('Excusas', `Envíe la excusa cuando ${esc(e?.nombres || 'el estudiante')} falte a clase. Puede adjuntar una foto de la incapacidad o del soporte.`) +
      `<div class="panel"><h2>Nueva excusa</h2><div class="formgrid">${fIn('xDes', 'Desde', hoy(), 'type="date"')}${fIn('xHas', 'Hasta', hoy(), 'type="date"')}
        ${fTa('xMot', 'Motivo (máximo 500 caracteres)', '', 'Ejemplo: cita médica, incapacidad, calamidad familiar…')}
        <label class="field full"><span>Soporte (opcional): foto de la incapacidad o constancia</span><input type="file" id="xSop" accept="image/*"></label></div>
        <div class="toolbar" style="margin-top:12px"><button class="btn" type="button" id="xBtn" onclick="enviarExcusa()">Enviar excusa</button></div></div>` +
      (excusas.length ? `<h2>Excusas enviadas</h2><div class="card-list">${excusas.map(x => filaExc(x)).join('')}</div>` : '');
  }
  const vis = excusas.filter(x => isDir() || gruposVis().some(g => g.id === est(x.estudiante_id)?.grupo_id));
  const pen = vis.filter(x => x.estado === 'Pendiente'), rev = vis.filter(x => x.estado !== 'Pendiente').slice(0, 30);
  return head('Excusas', 'Excusas enviadas por las familias desde su cuenta, o registradas aquí cuando las traen en papel. Al aprobar una excusa, las fallas de esas fechas quedan justificadas.', '<button class="btn" type="button" onclick="formExcusaStaff()">Registrar excusa</button>') +
    (pen.length ? `<h2>Por revisar (${pen.length})</h2><div class="card-list">${pen.map(x => filaExc(x, true)).join('')}</div>` : '<div class="panel empty">No hay excusas por revisar.</div>') +
    (rev.length ? `<h2 style="margin-top:20px">Revisadas</h2><div class="card-list">${rev.map(x => filaExc(x, true)).join('')}</div>` : '');
}
// v0.34: fechas de excusas dentro de lo razonable (hasta 4 meses atrás y 2 meses adelante) y motivo de máximo 500 caracteres
function errExcusa(d) {
  const dd = (f, n) => { const x = new Date(f + 'T12:00:00'); x.setDate(x.getDate() + n); return x.toISOString().slice(0, 10); };
  if (!fechaReal(d.desde) || !fechaReal(d.hasta)) return 'Revise las fechas';
  if (d.hasta < d.desde) return 'La fecha final no puede ser anterior a la inicial';
  if (d.desde < dd(hoy(), -120) || +d.desde.slice(0, 4) < +S.k.anio) return 'La excusa solo puede ser de los últimos 4 meses del año lectivo. Para fechas más antiguas, comuníquese con coordinación';
  if (d.hasta > dd(hoy(), 60)) return 'La excusa puede ser como máximo para los próximos 2 meses';
  if (d.motivo.length > 500) return `El motivo es muy largo (${d.motivo.length} caracteres; máximo 500). Resúmalo`;
  return '';
}
async function enviarExcusa() {
  const d = { estudiante_id: propio(), colegio_id: ctx.colegio_id, desde: vv('xDes'), hasta: vv('xHas'), motivo: vv('xMot') };
  if (!d.desde || !d.hasta || !d.motivo) return toast('Complete las fechas y el motivo');
  { const er = errExcusa(d); if (er) return toast(er); }
  await busy('#xBtn', async () => {
    const r = await guard(async () => { d.soporte = await leerImagen($('#xSop').files[0]); return q(db.from('excusas').insert(d).select(COLS_EXC).single()); }, 'Excusa enviada al colegio');
    if (r) { excusas.unshift(r); render(); }
  });
}
async function verSoporte(id) {
  const r = await guard(() => q(db.from('excusas').select('soporte').eq('id', id).single()));
  if (r === undefined) return;
  if (!r?.soporte) { const x = excusas.find(y => y.id === id); return toast(x?.estado === 'Aprobada' ? 'Esta excusa no tiene foto del soporte (o ya pasó más de un año)' : x?.estado === 'Rechazada' ? 'Esta excusa no tiene foto (las fotos de excusas rechazadas se borran a los 30 días)' : 'Esta excusa no tiene soporte adjunto'); }
  openModal('Soporte de la excusa', `<img src="${imgSrc(r.soporte)}" alt="Soporte" style="max-width:100%">`);
}
function formExcusaStaff() {
  const gs = gruposVis(); if (!gs.length) return toast('No tiene grupos asignados');
  const g0 = sel.g && gs.find(g => g.id === sel.g) ? sel.g : gs[0].id;
  openModal('Registrar excusa', `<div class="formgrid">
    <label class="field"><span>Curso</span><select id="xG" onchange="document.getElementById('xE').innerHTML=this.selectedOptions[0].dataset.e">${gs.map(g => `<option value="${g.id}" ${g.id === g0 ? 'selected' : ''} data-e="${esc(estsDe(g.id).map(e => opt(e.id, `${e.apellidos} ${e.nombres}`)).join(''))}">${esc(g.nombre)}</option>`).join('')}</select></label>
    <label class="field"><span>Estudiante</span><select id="xE">${estsDe(g0).map(e => opt(e.id, `${e.apellidos} ${e.nombres}`)).join('')}</select></label>
    ${fIn('xDes', 'Desde', hoy(), 'type="date"')}${fIn('xHas', 'Hasta', hoy(), 'type="date"')}
    ${fTa('xMot', 'Motivo (máximo 500 caracteres)', '', 'Ejemplo: incapacidad médica presentada por el acudiente')}
    <label class="field full"><span>Foto del soporte (opcional; se conserva durante el año)</span><input type="file" id="xSop" accept="image/*"></label>
    ${puede('excusas') || (isDoc() && S.grupos.some(g => g.director_miembro_id === ctx.id)) ? `<label class="chk full"><input type="checkbox" id="xApr" ${puede('excusas') ? 'checked' : ''}> Aprobar de una vez y justificar las fallas${puede('excusas') ? '' : ' (solo si es director(a) de ese curso)'}</label>` : ''}</div>
    <div class="modal-foot"><button class="btn ghost" type="button" onclick="closeModal()">Cancelar</button><button class="btn" type="button" id="xBtn2" onclick="guardarExcusaStaff()">Guardar</button></div>`);
}
async function guardarExcusaStaff() {
  const d = { estudiante_id: $('#xE').value, colegio_id: ctx.colegio_id, desde: vv('xDes'), hasta: vv('xHas'), motivo: vv('xMot') };
  if (!d.estudiante_id || !d.desde || !d.hasta || !d.motivo) return toast('Complete el estudiante, las fechas y el motivo');
  { const er = errExcusa(d); if (er) return toast(er); }
  const aprobar = !!$('#xApr')?.checked && puedeExcusa(d.estudiante_id);
  await busy('#xBtn2', async () => {
    const r = await guard(async () => { d.soporte = await leerImagen($('#xSop').files[0]); return q(db.from('excusas').insert(d).select(COLS_EXC).single()); }, aprobar ? 'Excusa registrada' : 'Excusa registrada. Queda pendiente: la aprueba coordinación o el director(a) de ese curso');
    if (!r) return;
    excusas.unshift(r); closeModal();
    if (aprobar) await revisarExcusa(r.id, 'Aprobada'); else render();
  });
}
function diasHabiles(a, b) { const l = []; const d = new Date(a + 'T12:00:00'), f = new Date(b + 'T12:00:00'); while (d <= f && l.length < 62) { const w = d.getDay(); if (w >= 1 && w <= 5) l.push(d.toISOString().slice(0, 10)); d.setDate(d.getDate() + 1); } return l; }
async function revisarExcusa(id, estado) {
  const x = excusas.find(y => y.id === id);
  const respuesta = estado === 'Rechazada' ? await pedirTexto('Motivo del rechazo (la familia lo verá):') : '';
  if (estado === 'Rechazada' && !respuesta) return;
  const r = await guard(async () => {
    const u = await uno(db.from('excusas').update({ estado, respuesta: respuesta || null }).eq('id', id).select(COLS_EXC).single());
    if (estado === 'Aprobada') {
      const dias = diasHabiles(x.desde, x.hasta);
      if (porClase()) await q(db.from('asistencia_clase').update({ estado: 'E' }).eq('estudiante_id', x.estudiante_id).gte('fecha', x.desde).lte('fecha', x.hasta).eq('estado', 'A'));
      else if (dias.length) await q(db.from('asistencia').upsert(dias.map(f => ({ colegio_id: ctx.colegio_id, estudiante_id: x.estudiante_id, fecha: f, estado: 'E' })), { onConflict: 'estudiante_id,fecha' }));
      const g = est(x.estudiante_id)?.grupo_id; if (g) S.loadedG.delete(g);
    }
    return u;
  }, estado === 'Aprobada' ? 'Excusa aprobada; la asistencia quedó justificada. El soporte se conserva durante el año' : 'Excusa rechazada');
  if (r) { Object.assign(x, r); render(); }
}

/* =====================================================================
   Comprobantes de pago y paz y salvo
   ===================================================================== */
let comps = [];
const tagComp = s => `<span class="tag ${s === 'Confirmado' ? '' : s === 'Rechazado' ? 't3' : 't2'}">${s}</span>`;
function panelComprobantes() {
  if (!comps.length) return '';
  return `<div class="panel"><h2>Comprobantes enviados por las familias <span class="badge">${comps.length}</span></h2>
    <div class="tbl fija-der"><table><thead><tr><th>Estudiante</th><th>Fecha</th><th>Valor</th><th>Medio</th><th>Enviado por</th><th></th></tr></thead><tbody>
    ${comps.map(c => { const e = est(c.estudiante_id); return `<tr><td><strong>${esc(e ? nom(e) : '')}</strong><br><span class="muted">${esc(grupo(e?.grupo_id)?.nombre || '')}</span></td><td>${fmtF(c.fecha)}</td><td>${cop(c.valor)}</td>
      <td>${esc(c.medio || '')}${c.referencia ? `<br><span class="muted">${esc(c.referencia)}</span>` : ''}${c.nota ? `<br><span class="muted">${esc(c.nota)}</span>` : ''}</td><td>${esc(c.enviado_por || '')}</td>
      <td style="white-space:nowrap"><button class="btn ghost sm" type="button" onclick="verComprobante('${c.id}')">Ver</button> <button class="btn sm" type="button" onclick="confirmarComp('${c.id}')">Confirmar y registrar</button> <button class="btn ghost sm" type="button" onclick="rechazarComp('${c.id}')">Rechazar</button></td></tr>`; }).join('')}
    </tbody></table></div></div>`;
}
async function verComprobante(id) {
  const r = await guard(() => q(db.from('comprobantes').select('imagen').eq('id', id).single()));
  if (r === undefined) return;
  if (!r?.imagen) return toast('El comprobante no tiene imagen adjunta');
  openModal('Comprobante de pago', `<img src="${imgSrc(r.imagen)}" alt="Comprobante" style="max-width:100%">`);
}
async function confirmarComp(id) {
  const c = comps.find(x => x.id === id); if (!c) return;
  compPend = { id, estudiante_id: c.estudiante_id, medio: c.medio };
  await abrirCuenta(c.estudiante_id, anioSig() && new RegExp(`\\b${anioSig()}\\b`).test(c.nota || '') && !new RegExp(`\\b${S.k.anio}\\b`).test(c.nota || '') ? anioSig() : undefined);
  const set = (s, v) => { const el = $(s); if (el && v) el.value = v; };
  set('#pFec', c.fecha); set('#pRef', c.referencia || ''); set('#pVal', nf(c.valor)); previewPago();
  if ([...($('#pMed')?.options || [])].some(o => o.value === c.medio)) set('#pMed', c.medio);
  toast(`Revise los datos del comprobante de ${cop(c.valor)} y pulse «Registrar pago». El comprobante queda confirmado cuando el pago se registre; si cierra sin registrar, sigue en la lista`);
}
async function rechazarComp(id) {
  const m = await pedirTexto('Motivo del rechazo (la familia lo verá):'); if (!m) return;
  const ok = await guard(async () => { await uno(db.from('comprobantes').update({ estado: 'Rechazado', respuesta: m }).eq('id', id).select('id')); return true; }, 'Comprobante rechazado');
  if (ok) { comps = comps.filter(x => x.id !== id); render(); }
}
const MEDIOS = ['Transferencia', 'Consignación', 'Nequi', 'Daviplata', 'PSE', 'Efectivo', 'Otro'];
// Medios con los que la familia puede enviar comprobante: solo los que el colegio recibe
const mediosComprobante = () => [S.k.pago_llave && S.k.pago_llave_valor ? 'Llave Bre-B' : null, S.k.pago_bold && S.k.pago_bold_url && !S.k.pago_bold_auto ? 'Bold (en línea)' : null].filter(Boolean);
function panelPagarFam(venc) {
  if (!isAcud()) return '';
  const k = S.k, llave = k.pago_llave && k.pago_llave_valor;
  return `<div class="panel"><h2>Cómo pagar</h2>${venc > 0 ? `<p>Valor pendiente por pagar a hoy: <strong>${cop(venc)}</strong>.</p>` : ''}
    <div class="medios">
      ${k.pago_bold && k.pago_bold_auto ? bloqueBoldFam() : k.pago_bold && k.pago_bold_url ? `<div class="medio"><h3>En línea con Bold</h3><p class="muted">Tarjeta, PSE o Nequi.</p><a class="btn" href="${esc(urlSegura(k.pago_bold_url))}" target="_blank" rel="noopener">Pagar en línea</a></div>` : ''}
      ${llave ? `<div class="medio"><h3>Con llave Bre-B</h3><p>Llave Bre-B: <strong class="code">${esc(k.pago_llave_valor)}</strong> <button class="btn ghost sm" type="button" onclick="copiarTexto('${esc(k.pago_llave_valor)}')">Copiar</button>${k.pago_llave_titular ? `<br><span class="muted">A nombre de ${esc(k.pago_llave_titular)}</span>` : ''}</p><p class="muted">Después de pagar, oprima "Ya pagué" abajo y adjunte el comprobante.</p></div>` : ''}
      ${k.pago_efectivo ? `<div class="medio"><h3>En efectivo en el colegio</h3><p class="muted">${esc(k.pago_efectivo_texto || 'En la tesorería del colegio.')} Le entregan el recibo en el momento.</p></div>` : ''}
    </div></div>
  ${(comps || []).some(c => c.estado === 'Pendiente') ? '<div class="note"><strong>Su comprobante está en revisión.</strong> La tesorería del colegio lo revisa; cuando confirme que el dinero llegó, el pago queda registrado. No necesita enviarlo otra vez.</div>' : ''}
  ${mediosComprobante().length ? `<div class="panel"><h2>Ya pagué</h2><p class="muted">Si pagó con ${mediosComprobante().join(' o ').toLowerCase().replace('llave bre-b', 'llave Bre-B').replace(/\bbold\b/g, 'Bold').replace(/\bpse\b/g, 'PSE').replace(/\bnequi\b/g, 'Nequi').replace(/\bdaviplata\b/g, 'Daviplata')}, envíe aquí el comprobante. Cuando el colegio confirme que el dinero llegó, el pago queda registrado y le llega el recibo. Puede pagar una cuota completa o hacer un abono.</p>
    <div class="formgrid">${fIn('cVal', 'Valor pagado (puede ser un abono)', venc || '', DIN + ' oninput="this.dataset.manual=1;marcarPorValor()"')}${fIn('cFec', 'Fecha del pago', hoy(), 'type="date"')}
      <label class="field"><span>Medio de pago</span><select id="cMed">${mediosComprobante().map(m => opt(m, m)).join('')}</select></label>${fIn('cRef', 'Número de referencia o aprobación', '')}
      <div class="field full"><span>¿Qué cuotas pagó? Marque las que corresponden a este pago</span>${cuotasFam().length ? `<div class="cuotas">${cuotasFam().map((x, i) => `<label class="chk"><input type="checkbox" class="cCuota" value="${i}" onchange="sumarCuotas()"${x.vencido ? ' checked' : ''}> ${esc(x.concepto)}${x.mes ? ' ' + MESES[x.mes] : ''} ${x.anioCobro || cuenta.anio} <span class="muted">${cop(x.saldo)}</span></label>`).join('')}</div>` : '<p class="muted">No tiene cuotas pendientes.</p>'}</div>
      <label class="field"><span>Foto o captura del comprobante (se borra al confirmarse; quedan el valor y la referencia)</span><input type="file" id="cImg" accept="image/*"></label></div>
    <div class="toolbar" style="margin-top:12px"><button class="btn" type="button" id="cBtn" onclick="enviarComprobante()">Ya pagué: enviar comprobante</button>
      <button class="btn ghost" type="button" onclick="${venc > 0 ? `pazYSalvo('${propio()}')` : `pedirDoc('pazysalvo')`}">${venc > 0 ? 'Ver constancia de lo que se debe' : docPrecio('pazysalvo') ? `Pedir paz y salvo (${cop(docPrecio('pazysalvo'))})` : 'Descargar paz y salvo'}</button></div>
    ${comps.length ? `<h3 style="margin-top:14px">Comprobantes enviados</h3><div class="tbl"><table><thead><tr><th>Fecha</th><th>Valor</th><th>Medio</th><th>Estado</th></tr></thead><tbody>
      ${comps.map(c => `<tr><td>${fmtF(c.fecha)}</td><td>${cop(c.valor)}</td><td>${esc(c.medio || '')}${c.referencia ? ` <span class="muted">${esc(c.referencia)}</span>` : ''}</td><td>${tagComp(c.estado)}${c.respuesta ? `<br><span class="muted">${esc(c.respuesta)}</span>` : ''}</td></tr>`).join('')}</tbody></table></div>` : ''}</div>` : ''}`;
}
// Cuotas pendientes de la familia (años anteriores primero, luego las del año); de aquí sale la nota del comprobante
const cuotasFam = () => [...cuenta.prevFilas, ...cuenta.filas.filter(x => +x.saldo > 0), ...(S.cuentaSig || [])];
const cuotasMarcadas = () => [...document.querySelectorAll('.cCuota:checked')].map(c => cuotasFam()[+c.value]).filter(Boolean);
// Al escribir el valor, se marcan las cuotas más antiguas que ese valor alcanza a cubrir (la familia puede cambiarlas)
function marcarPorValor() {
  let resto = +vv('cVal') || 0;
  document.querySelectorAll('.cCuota').forEach(c => { const x = cuotasFam()[+c.value]; const ok = resto > 0; c.checked = ok; if (ok) resto -= +x.saldo; });
}
window.marcarPorValor = marcarPorValor;
function sumarCuotas() { const el = $('#cVal'); if (el && !el.dataset.manual) { const t = cuotasMarcadas().reduce((a, x) => a + +x.saldo, 0); el.value = t ? nf(t) : ''; } }
async function enviarComprobante() { if (dinMalEn()) return;
  const marc = cuotasMarcadas();
  const suma = marc.reduce((a, x) => a + +x.saldo, 0), val = +vv('cVal') || 0;
  const nota = (val > 0 && val < suma ? 'Abono a: ' : '') + marc.map(x => `${x.concepto}${x.mes ? ' ' + MESES[x.mes] : ''} ${x.anioCobro || cuenta.anio}`).join(', ');
  const d = { estudiante_id: propio(), colegio_id: ctx.colegio_id, valor: +vv('cVal') || 0, fecha: vv('cFec') || hoy(), medio: vv('cMed'), referencia: vv('cRef'), nota };
  if (cuotasFam().length && !marc.length) return toast('Marque qué cuotas pagó');
  if (d.valor <= 0) return toast('Escriba el valor pagado');
  const totF = cuotasFam().reduce((a, x) => a + +x.saldo, 0);   // v0.31: valor mayor que todo lo pendiente
  if (totF > 0 && d.valor > totF) return toast(`El valor (${cop(d.valor)}) es mayor que todo lo pendiente (${cop(totF)}). Revise el valor: el colegio no puede registrar más de lo que se debe`);   // v0.34: antes solo preguntaba
  if (fFuturo(d.fecha)) return toast('La fecha del pago no puede ser posterior a hoy');
  if (!$('#cImg').files[0] && !d.referencia) return toast('Adjunte la foto del comprobante o escriba la referencia');
  const rep = comps.find(c => c.estado !== 'Rechazado' && ((d.referencia && c.referencia && c.referencia.trim().toLowerCase() === d.referencia.trim().toLowerCase()) || (+c.valor === d.valor && c.fecha === d.fecha)));
  if (rep && !(await confirmar(`Ya envió un comprobante de ${cop(rep.valor)} del ${fmtF(rep.fecha)}${rep.referencia ? ` (referencia ${rep.referencia})` : ''} y está ${rep.estado === 'Confirmado' ? 'confirmado' : 'en revisión'}. ¿Es un pago distinto?`, 'Sí, es otro pago'))) return;
  await busy('#cBtn', async () => {
    const r = await guard(async () => { d.imagen = await leerImagen($('#cImg').files[0]); return q(db.from('comprobantes').insert(d).select('id,estudiante_id,fecha,valor,medio,referencia,nota,estado,respuesta,creado_en').single()); }, 'Comprobante enviado. Tesorería lo revisará');
    if (r) { comps.unshift(r); render(); }
  });
}
async function pazYSalvo(eid) {
  if (cuenta.eid !== eid) return toast('Abra primero el estado de cuenta');
  // lo que debe a la fecha: vencido o que vence hoy (también la matrícula de quien llega a mitad de año)
  const e = est(eid), vencidas = [...cuenta.prevFilas, ...cuenta.filas.filter(x => esVenc(x, cuenta.anio || S.k.anio))];
  const venc = vencidas.reduce((a, x) => a + +x.saldo, 0);
  // v0.34: con saldo no hay paz y salvo: se explica antes de mostrar el detalle (constancia de saldo pendiente)
  if (venc > 0 && isFam() && !(await confirmar(`No se puede expedir el paz y salvo: hay un saldo pendiente a la fecha de ${cop(venc)} (vencido o que vence hoy). ¿Ver el detalle en una constancia de saldo pendiente?`, 'Ver el detalle'))) return;
  const vHoy = x => !x.vencido && !x.anioCobro;   // en la lista solo está lo que debe a la fecha: lo no vencido vence hoy
  const quien = `el(la) estudiante <strong>${esc(nom(e))}</strong>, identificado(a) con ${e.tipo_doc} ${esc(e.doc)}, del curso <strong>${esc(grupo(e.grupo_id)?.nombre || '')}</strong>`;
  const cuerpo = venc > 0
    ? `<p style="margin-top:18px">La tesorería de <strong>${esc(S.k.nombre)}</strong> informa que ${quien}, presenta a la fecha un <strong>saldo pendiente de ${cop(venc)}</strong>, así:</p>
       <table><thead><tr><th>Concepto</th><th>Mes</th><th>Estado</th><th style="text-align:right">Saldo</th></tr></thead><tbody>${vencidas.map(x => `<tr><td>${esc(x.concepto)}</td><td>${MESES[x.mes] || ''}${x.anioCobro ? ' ' + x.anioCobro : ''}</td><td>${vHoy(x) ? 'Vence hoy' : 'Vencido'}</td><td style="text-align:right">${cop(x.saldo)}</td></tr>`).join('')}
       <tr><td colspan="3"><strong>Total adeudado a la fecha</strong></td><td style="text-align:right"><strong>${cop(venc)}</strong></td></tr></tbody></table>
       <p>El paz y salvo se expide una vez se cancele este saldo.</p>`
    : `<p style="margin-top:18px">La tesorería de <strong>${esc(S.k.nombre)}</strong> certifica que ${quien}, se encuentra a <strong>paz y salvo</strong> por todo concepto vencido a la fecha. Deuda a la fecha: <strong>${cop(0)}</strong>.</p>`;
  const html = `<section class="doc">${docHead(venc > 0 ? 'Constancia de saldo pendiente' : 'Paz y salvo', `${e.estado === 'Activo' ? `Año lectivo ${cuenta.anio || S.k.anio}<br>` : ''}Corte ${fmtF(hoy())}`)}${cuerpo}
    <p>Se expide en ${esc(S.k.ciudad || '')}, el ${fechaLarga()}.</p>
    ${isFam() ? (venc > 0 ? `<p class="dnote">Documento informativo del estado de cuenta, consultado por la familia en Colegio-IA el ${fechaLarga()}. No requiere firma.</p>` : firmas([tRec(), S.k.rector_nombre])) : ctx.rol === 'rector' ? firmas(['Rector(a)', ctx.nombre]) : firmas([ROL_TXT[ctx.rol], ctx.nombre], [tRec(), S.k.rector_nombre])}</section>`;
  // el paz y salvo lleva código de verificación (es el documento que más se falsifica); la constancia de deuda no
  if (venc > 0) return showDocs(html, 'Constancia de saldo pendiente', nomArchivo('Constancia de saldo', e));
  return verDocSellado(html, 'Paz y salvo', nomArchivo('Paz y salvo', e), 'paz_salvo', eid, cuenta.anio || S.k.anio, { deuda_a_la_fecha: cop(0), corte: fmtF(hoy()) });
}

/* =====================================================================
   Certificados de años anteriores (historial del cierre de año)
   ===================================================================== */
async function certAnteriores(eid) {
  const h = await guard(() => q(db.from('historial').select('*').eq('estudiante_id', eid).order('anio')));
  if (!h) return;
  openModal(`Años anteriores: ${nom(est(eid))}`, h.length ? `<ul class="list">${h.map(x => `<li style="display:flex;justify-content:space-between;gap:10px;align-items:center"><span><strong>${x.anio}</strong> · ${esc(x.grupo_nombre || gradoTxt(x.grado))} · ${x.resultado}</span><button class="btn sm" type="button" onclick="certAnio('${eid}',${x.anio},${x.grado ?? 'null'})">Certificado</button></li>`).join('')}</ul>`
    : '<p class="muted">Aún no hay años anteriores registrados. Se registran automáticamente al hacer el cierre de año en Parametrización.</p>');
}
async function certAnio(eid, anio, grado) {
  const r = await guard(async () => {
    // v0.23: en ciclos un estudiante puede terminar dos ciclos el mismo año (CLEI 5 y CLEI 6): se elige el del certificado
    const hs = await q(db.from('historial').select('*').eq('estudiante_id', eid).eq('anio', anio).order('grado'));
    const h = hs.find(x => grado == null || x.grado === grado) || hs[hs.length - 1];
    const ns = await q(db.from('notas').select('asignatura_id,periodo,valor').eq('estudiante_id', eid).eq('anio', anio));
    const rc = await q(db.from('recuperaciones').select('asignatura_id,periodo,nota').eq('estudiante_id', eid).eq('anio', anio));
    const [cfg] = await q(db.from('anios_cerrados').select('periodos,escala,periodos_ciclos').eq('colegio_id', ctx.colegio_id).eq('anio', anio));
    return { h, ns, rc, cfg };
  });
  if (!r?.h) return;
  // periodos y escala tal como estaban ese año (si el colegio los cambió después, el certificado no cambia)
  const { h, ns, rc } = r, e = est(eid), pre = h.nivel === 'preescolar', pers = (h.nivel === 'ciclos' && (r.cfg ? r.cfg.periodos_ciclos?.length : calCiclos()) ? (r.cfg ? r.cfg.periodos_ciclos : calCiclos()) : r.cfg?.periodos?.length ? r.cfg.periodos : periodos()).filter(p => !h.periodos?.length || h.periodos.includes(p.n)), escAnio = r.cfg?.escala?.length ? r.cfg.escala : escala();
  const as = S.asigs.filter(a => a.nivel === h.nivel).sort((a, b) => a.orden - b.orden);
  const def = aid => { let s = 0, w = 0; pers.forEach(p => { const n = ns.find(x => x.asignatura_id === aid && x.periodo === p.n), x = rc.find(y => y.asignatura_id === aid && y.periodo === p.n); let v = n ? +n.valor : null; if (x?.nota != null && (v == null || +x.nota > v)) v = +x.nota; if (v != null) { s += v * p.peso; w += p.peso; } }); return w ? Math.round(s / w) : null; };
  const filas = as.map(a => ({ a, v: def(a.id) })).filter(x => x.v != null);
  await verDocSellado(`<section class="doc">${docHead('Certificado de estudios', `Año lectivo ${anio}`)}
    <p style="margin-top:14px">El suscrito rector(a) de <strong>${esc(S.k.nombre)}</strong> certifica que <strong>${esc(nom(e))}</strong>, identificado(a) con ${e.tipo_doc} ${esc(e.doc)}, cursó en esta institución el grado <strong>${esc(gradoTxt(h.grado))}</strong>${h.grupo_nombre ? ` (${esc(h.grupo_nombre)})` : ''} durante el año lectivo ${anio}, con resultado <strong>${h.resultado.toLowerCase()}</strong>, y obtuvo las siguientes valoraciones finales:</p>
    <table><thead><tr><th>${pre ? 'Dimensión' : 'Asignatura'}</th><th>IH</th>${pre ? '' : '<th>Valoración</th>'}<th>Desempeño</th></tr></thead><tbody>
    ${filas.length ? filas.map(({ a, v }) => `<tr><td>${esc(a.nombre)}</td><td>${a.ih}</td>${pre ? '' : `<td>${N(v)}</td>`}<td>${desem(v, escAnio)}</td></tr>`).join('') : `<tr><td colspan="4">No hay calificaciones registradas en Colegio-IA para ese año.</td></tr>`}</tbody></table>
    <p class="dnote">Escala institucional: ${escAnio.map(s => `${s.d} de ${N(s.min)} a ${N(s.max)}`).join(', ')}. Decreto 1290 de 2009.</p>
    <p>Se expide a solicitud del interesado en ${esc(S.k.ciudad || '')}, el ${fechaLarga()}.</p>
    ${firmas([tRec(), S.k.rector_nombre], ['Secretaría académica', S.k.secretaria_nombre])}</section>`, `Certificado ${anio}`, nomArchivo(`Certificado ${anio}`, e), 'certificado_anio', eid, anio, { grado: gradoTxt(h.grado), resultado: h.resultado || '' });
}

/* =====================================================================
   Seguimiento académico: planilla, estadísticas, avance y cambios
   ===================================================================== */
const ATABS = { planilla: 'Planilla consolidada', estadisticas: 'Estadísticas', graficos: 'Gráficos y cruces', avance: 'Avance de calificaciones', cambios: 'Cambios de calificaciones' };
let acad = { p: 0, notas: [], log: [] };
async function prepAcademico() {
  const tabs = isDir() ? Object.keys(ATABS) : ['planilla'];
  if (!tabs.includes(sel.atab)) sel.atab = 'planilla';
  if (!sel.app) sel.app = S.k.periodo_actual;
  if (sel.atab === 'planilla') {
    const gs = isDir() ? S.grupos : S.grupos.filter(g => S.dirGrupos.includes(g.id));
    if (!sel.ag || !gs.find(g => g.id === sel.ag)) sel.ag = (gs.find(g => estsDe(g.id).length) || gs[0])?.id || '';   // abre en un curso con estudiantes
    if (sel.ag) await cargarGrupo(sel.ag);
  }
  if (sel.atab === 'estadisticas' && !sel.appElegido) { const pp = await periodoConDatos(S.k.periodo_actual); sel.app = pp; acad.aviso = pp !== S.k.periodo_actual ? `El periodo ${S.k.periodo_actual} aún no tiene calificaciones: se muestra el periodo ${pp}.` : ''; }
  if (sel.atab === 'estadisticas' || sel.atab === 'avance') {
    const p = sel.app === 'acum' ? S.k.periodo_actual : sel.app;
    acad.p = p; acad.notas = await all(() => db.from('notas').select('estudiante_id,asignatura_id,valor').eq('colegio_id', ctx.colegio_id).eq('anio', S.k.anio).eq('periodo', p).order('estudiante_id').order('asignatura_id'));
    // v0.34: la recuperación aprobada cuenta en las estadísticas, como en la planilla, el boletín y la lista de riesgo
    const rcs = await all(() => db.from('recuperaciones').select('estudiante_id,asignatura_id,nota,aprobada').eq('colegio_id', ctx.colegio_id).eq('anio', S.k.anio).eq('periodo', p).not('nota', 'is', null).order('estudiante_id').order('asignatura_id')).catch(() => []);
    const rm = {}; rcs.forEach(r => { if (r.aprobada !== false) rm[`${r.estudiante_id}|${r.asignatura_id}`] = +r.nota; });
    acad.notas = acad.notas.map(n => { const r = rm[`${n.estudiante_id}|${n.asignatura_id}`]; return r != null && r > +n.valor ? { ...n, valor: r } : n; });
    if (sel.atab === 'avance') await cargarMiembros();
  }
  if (sel.atab === 'graficos') await prepGraficos();
  if (sel.atab === 'cambios') acad.log = await q(db.from('notas_log').select('*').eq('colegio_id', ctx.colegio_id).order('fecha', { ascending: false }).range(0, 399));
}
function vAcademico() {
  const tabs = isDir() ? Object.keys(ATABS) : ['planilla'], t = sel.atab;
  const cuerpo = { planilla: acPlanilla, estadisticas: acEstadisticas, graficos: acGraficos, avance: acAvance, cambios: acCambios }[t]();
  return head('Informes académicos', isDir() ? 'Para directivos: planilla consolidada por curso, estadísticas de estudiantes en bajo, gráficos que cruzan calificaciones, fallas y convivencia, cuánto lleva calificado cada docente antes del cierre y quién cambió una calificación.' : 'Calificaciones de su grupo como director(a).') +
    (tabs.length > 1 ? `<div class="tabs" role="tablist">${tabs.map(k => `<button type="button" role="tab" aria-selected="${k === t}" onclick="sel.atab='${k}';go('academico')">${ATABS[k]}</button>`).join('')}</div>` : '') + cuerpo;
}
const selPerAc = (acum = true) => `${acad.aviso && !sel.appElegido ? `<div class="note full">${acad.aviso}</div>` : ''}<label class="field"><span>Periodo</span><select onchange="sel.appElegido=1;sel.app=this.value==='acum'?'acum':+this.value;go('academico')">${perOpts(sel.app)}${acum ? opt('acum', 'Acumulado del año', sel.app) : ''}</select></label>`;
function acPlanilla() {
  const gs = isDir() ? S.grupos : S.grupos.filter(g => S.dirGrupos.includes(g.id));
  if (!gs.length) return '<div class="panel empty">Aún no hay cursos.</div>';
  const g = grupo(sel.ag);
  return `<div class="panel"><div class="toolbar"><label class="field"><span>Curso</span><select onchange="sel.ag=this.value;go('academico')">${gs.map(x => opt(x.id, x.nombre, sel.ag)).join('')}</select></label>${selPerAc()}
    ${isDoc() ? '' : `<button class="btn ghost" type="button" style="margin-left:auto" onclick="exportarPlanilla()">Exportar a Excel</button><button class="btn ghost" type="button" onclick="showDocs(planillaDoc(),'Planilla')">Imprimir</button>`}</div>
    ${isDoc() ? '<div class="note">Esta es la planilla de su curso como director(a) de grupo: muestra cómo va cada estudiante en todas las asignaturas, para hacer seguimiento y hablar con las familias a tiempo. Las impresiones y documentos los hace coordinación o rectoría.</div>' : ''}
    ${sinNotasPlanilla(g) ? `<div class="panel empty">Todavía no hay calificaciones registradas ${sel.app === 'acum' ? 'en el año' : `en el periodo ${sel.app}`} para ${esc(g.nombre)}. Aparecerán aquí a medida que los docentes califiquen.</div>` : planillaHTML(g, sel.app)}
    <p class="muted" style="margin-top:8px">Las calificaciones en rojo están en desempeño bajo. Pase el cursor sobre la abreviatura para ver el nombre completo de la asignatura.</p></div>`;
}
function sinNotasPlanilla(g) { const es = estsDe(g.id), as = asigsDe(g); return es.length > 0 && !es.some(e => as.some(a => (sel.app === 'acum' ? defin(e.id, a.id) : nota(e.id, a.id, sel.app)) != null)); }
function planillaDoc() { const g = grupo(sel.ag); return `<section class="doc">${docHead(`Planilla consolidada: ${esc(g.nombre)}`, sel.app === 'acum' ? `Acumulado ${S.k.anio}` : `Periodo ${sel.app}, año ${S.k.anio}`)}${planillaHTML(g, sel.app)}</section>`; }
function statsDe(lista) { const v = lista.map(n => +n.valor), b = v.filter(x => desem(x) === 'Bajo').length; return { n: v.length, bajo: b, pct: v.length ? Math.round(b / v.length * 100) : 0, prom: v.length ? v.reduce((a, c) => a + c, 0) / v.length : null }; }
function acEstadisticas() {
  const ns = acad.notas;
  const grupos = S.grupos.filter(g => g.nivel !== 'preescolar').map(g => {
    const ids = new Set(estsDe(g.id).map(e => e.id)), l = ns.filter(n => ids.has(n.estudiante_id)), esperadas = ids.size * asigsDe(g).length;
    return { g, ...statsDe(l), esperadas, ids };
  });
  const pares = [];
  grupos.forEach(({ g, ids }) => asigsDe(g).forEach(a => { const l = ns.filter(n => n.asignatura_id === a.id && ids.has(n.estudiante_id)); if (l.length) pares.push({ g, a, ...statsDe(l) }); }));
  pares.sort((x, y) => y.pct - x.pct || y.bajo - x.bajo);
  const porAsig = {}; pares.forEach(p => { const k = p.a.nombre; porAsig[k] ||= { n: 0, bajo: 0 }; porAsig[k].n += p.n; porAsig[k].bajo += p.bajo; });
  const asigOrden = Object.entries(porAsig).map(([k, v]) => ({ k, ...v, pct: Math.round(v.bajo / v.n * 100) })).sort((a, b) => b.pct - a.pct);
  const bar = pct => `<div class="bar" style="min-width:90px"><i style="width:${pct}%;background:${pct >= 30 ? 'var(--red)' : pct >= 15 ? 'var(--pencil)' : 'var(--green)'}"></i></div>`;
  return `<div class="panel"><div class="toolbar">${selPerAc(false)}<span class="muted" style="margin-left:auto">${ns.length} calificaciones registradas en el periodo ${acad.p}</span></div></div>
    <div class="cols"><section class="panel"><h2>Por curso</h2><div class="tbl"><table><thead><tr><th>Curso</th><th>Registradas</th><th>Promedio</th><th>En bajo</th><th></th></tr></thead><tbody>
      ${grupos.map(x => `<tr><td>${esc(x.g.nombre)}</td><td>${x.esperadas ? Math.round(x.n / x.esperadas * 100) : 0}%</td><td>${x.prom == null ? '—' : N(x.prom)}</td><td>${x.bajo} (${x.pct}%)</td><td>${bar(x.pct)}</td></tr>`).join('') || '<tr><td colspan="5">Sin datos</td></tr>'}</tbody></table></div></section>
    <section class="panel"><h2>Por asignatura (todo el colegio)</h2><div class="tbl"><table><thead><tr><th>Asignatura</th><th>Calificaciones</th><th>En bajo</th><th></th></tr></thead><tbody>
      ${asigOrden.map(x => `<tr><td>${esc(x.k)}</td><td>${x.n}</td><td>${x.bajo} (${x.pct}%)</td><td>${bar(x.pct)}</td></tr>`).join('') || '<tr><td colspan="4">Sin datos</td></tr>'}</tbody></table></div></section></div>
    <section class="panel"><h2>Cursos y asignaturas con mayor pérdida</h2><div class="tbl"><table><thead><tr><th>Curso</th><th>Asignatura</th><th>Promedio</th><th>En bajo</th><th></th></tr></thead><tbody>
      ${pares.filter(p => p.bajo).slice(0, 15).map(p => `<tr><td>${esc(p.g.nombre)}</td><td>${esc(p.a.nombre)}</td><td>${N(p.prom)}</td><td>${p.bajo} de ${p.n} (${p.pct}%)</td><td>${bar(p.pct)}</td></tr>`).join('') || '<tr><td colspan="5">Ninguna asignatura tiene estudiantes en bajo en este periodo.</td></tr>'}</tbody></table></div></section>`;
}
function acAvance() {
  const ns = new Set(acad.notas.map(n => `${n.estudiante_id}|${n.asignatura_id}`)), ci = cierreDe(acad.p, null);
  const docs = (S.miembros || []).filter(m => m.rol === 'docente' && m.activo).map(m => {
    let esp = 0, reg = 0; const falt = [];
    (S.dg || []).filter(d => d.miembro_id === m.id).forEach(d => {
      const g = grupo(d.grupo_id); if (!g || !perG(g).some(x => x.n === +acad.p)) return;
      const as = d.asignatura_id ? asigsDe(g).filter(a => a.id === d.asignatura_id) : asigsDe(g);
      as.forEach(a => { const es = estsDe(g.id); let r = 0; es.forEach(e => { esp++; if (ns.has(`${e.id}|${a.id}`)) { reg++; r++; } }); if (r < es.length) falt.push(`${g.nombre} ${a.nombre} (${es.length - r})`); });
    });
    return { m, esp, reg, pct: esp ? Math.round(reg / esp * 100) : 100, falt };
  }).sort((a, b) => a.pct - b.pct);
  return `<div class="panel"><div class="toolbar">${selPerAc(false)}${ci ? `<span class="muted" style="margin-left:auto">Cierre de calificaciones: ${fmtF(ci)}</span>` : ''}</div>
    ${docs.length ? `<div class="tbl"><table><thead><tr><th>Docente</th><th>Avance</th><th>Pendientes</th><th></th></tr></thead><tbody>
    ${docs.map(x => `<tr><td><strong>${esc(x.m.nombre)}</strong><br><span class="muted">${esc(x.m.email)}</span></td><td style="min-width:140px">${x.reg} de ${x.esp} (${x.pct}%)<div class="bar"><i style="width:${x.pct}%"></i></div></td>
      <td>${x.esp === 0 ? '<span class="muted">Sin grupos asignados</span>' : x.falt.length ? esc(x.falt.join(', ')) : '<span class="ok">Completo</span>'}</td>
      <td>${x.falt.length ? `<button class="btn ghost sm" type="button" onclick="recordarDoc('${x.m.id}')">Copiar recordatorio</button>` : ''}</td></tr>`).join('')}</tbody></table></div>` : '<p class="muted">No hay docentes registrados.</p>'}</div>`;
}
async function recordarDoc(mid) {
  const m = S.miembros.find(x => x.id === mid), ci = cierreDe(acad.p, null);
  const t = `Hola, ${m.nombre.split(' ')[0]}. Le recordamos registrar en Colegio-IA las calificaciones pendientes del periodo ${acad.p}${ci ? ` antes del ${fechaLarga(ci)}` : ''}: ${location.origin + location.pathname}. Gracias.`;
  try { await navigator.clipboard.writeText(t); toast('Recordatorio copiado. Péguelo en WhatsApp o en un correo'); } catch { openModal('Recordatorio', `<textarea id="cpT" style="width:100%;min-height:120px">${esc(t)}</textarea><div class="modal-foot"><button class="btn" type="button" onclick="copiar('#cpT')">Copiar</button></div>`); }
}
function acCambios() {
  const l = acad.log.filter(x => !sel.acq || (est(x.estudiante_id) && nom(est(x.estudiante_id)).toLowerCase().includes(sel.acq.toLowerCase())) || (x.nombre || '').toLowerCase().includes(sel.acq.toLowerCase()));
  const v = n => n == null ? '—' : N(n);
  return `<div class="panel"><p class="muted">Cada vez que alguien registra, cambia o borra una calificación del periodo queda aquí, con la fecha y el nombre de quien lo hizo. Se muestran los últimos 400 movimientos.</p>
    <div class="toolbar"><label class="field"><span>Buscar estudiante o usuario</span><input type="search" value="${esc(sel.acq || '')}" onchange="sel.acq=this.value;render()"></label></div>
    ${l.length ? `<div class="tbl"><table><thead><tr><th>Fecha</th><th>Usuario</th><th>Estudiante</th><th>Asignatura</th><th>Periodo</th><th>Antes</th><th>Después</th></tr></thead><tbody>
    ${l.map(x => { const e = est(x.estudiante_id); return `<tr><td>${fechaHora(x.fecha)}</td><td>${esc(x.nombre || '')}</td><td>${esc(e ? nom(e) : '')}</td><td>${esc(nomAsig(x.asignatura_id))}</td><td>${x.periodo}${x.anio !== S.k.anio ? ` (${x.anio})` : ''}</td><td>${v(x.antes)}</td><td>${x.despues == null ? '<span class="tag t3">Borrada</span>' : `<strong>${v(x.despues)}</strong>`}</td></tr>`; }).join('')}
    </tbody></table></div>` : '<p class="muted">Aún no hay cambios registrados.</p>'}</div>`;
}

/* =====================================================================
   Etapa 3: tienda del colegio, pedidos, lista de útiles y gráficos
   ===================================================================== */
const CATS = ['Uniformes', 'Libros y textos', 'Agendas y útiles', 'Stickers y marcación', 'Ruta escolar', 'Alimentación', 'Refuerzos y cursos', 'Derechos de grado', 'Eventos y salidas', 'Otros'];
const EST_PED = ['Por pagar', 'Por confirmar', 'Pagado', 'Listo para entregar', 'Entregado', 'Cancelado'];
const MEDIO_PED = { efectivo: 'Efectivo en el colegio', llave: 'Llave Bre-B', bold: 'En línea con Bold' };
const PROD_COLS = 'id,colegio_id,categoria,nombre,descripcion,precio,opciones,grados,con_imagen,activo,orden';
const PED_COLS = 'id,numero,estudiante_id,estado,medio,total,nota,referencia,con_comprobante,respuesta,visto_familia,creado_nombre,atendido_nombre,creado_en,actualizado_en,pagado_en,entregado_en';
const opcionesDe = p => String(p.opciones || '').split(',').map(x => x.trim()).filter(Boolean);
const medioOk = m => { const k = S.k; return m === 'efectivo' ? k.pago_efectivo : m === 'llave' ? !!(k.pago_llave && k.pago_llave_valor) : !!(k.pago_bold && k.pago_bold_url); };
const mediosTienda = () => ['efectivo', 'llave', 'bold'].filter(medioOk);
function tagPed(e) {
  const c = { 'Por pagar': 't2', 'Por confirmar': 't2', Pagado: 'piar', 'Listo para entregar': 'piar', Entregado: '', Cancelado: 't3' }[e] ?? '';
  return `<span class="tag ${c}">${esc(e)}</span>`;
}
let productos = [], pedidos = [], pedItems = {}, carrito = [];
async function cargarItems(ids) {
  pedItems = {};
  for (const part of chunks(ids, 60)) {
    const l = await q(db.from('pedido_items').select('pedido_id,nombre,categoria,opcion,cantidad,precio,subtotal').in('pedido_id', part).order('pedido_id').order('nombre'));
    l.forEach(x => (pedItems[x.pedido_id] ||= []).push(x));
  }
}
const itemsTxt = id => (pedItems[id] || []).map(x => `${x.cantidad} × ${x.nombre}${x.opcion ? ` (${x.opcion})` : ''}`).join(', ');

/* ---------- Tienda para la familia ---------- */
let carritoDe = '';
async function prepTienda() {
  const e = propio();
  if (carritoDe !== e) { try { carrito = JSON.parse(store.get('carrito:' + e) || '[]'); } catch { carrito = []; } carritoDe = e; }   // v0.29: el pedido armado no se pierde al cerrar sesión
  const [pr, pe] = await Promise.all([
    q(db.from('productos').select(PROD_COLS).eq('colegio_id', ctx.colegio_id).eq('activo', true).order('orden').order('nombre')),
    q(db.from('pedidos').select(PED_COLS).eq('estudiante_id', e).order('creado_en', { ascending: false }).limit(40)),
  ]);
  const g = grupo(est(e)?.grupo_id)?.grado;
  productos = pr.filter(p => !p.grados?.length || p.grados.includes(g));
  pedidos = pe; await cargarItems(pe.map(p => p.id));
  if (pe.some(p => !p.visto_familia)) { await q(db.rpc('pedidos_vistos', { p_estudiante: e })).catch(() => {}); if (S.nov) S.nov.pedidos = 0; }
  carrito = carrito.filter(c => productos.some(p => p.id === c.producto));
  if (!CATS.includes(sel.tcat)) sel.tcat = '';
}
function vTienda() {
  const e = est(propio());
  if (!S.k.tienda_activa) return head('Tienda del colegio') + '<div class="panel empty">La tienda del colegio no está disponible en este momento.</div>';
  if (sel.pedOk) return resultadoPedido();
  const cats = CATS.filter(c => productos.some(p => p.categoria === c));
  const lista = productos.filter(p => !sel.tcat || p.categoria === sel.tcat);
  setTimeout(() => cargarImgs('productos', 'imagen', 'img.prod-img'), 0);
  const abiertos = pedidos.filter(p => !['Entregado', 'Cancelado'].includes(p.estado));
  return head('Tienda del colegio', `Compre para ${esc(e?.nombres || 'su hijo(a)')} lo que ofrece el colegio. Agregue los artículos a su pedido y páguelo con el medio que prefiera.`) +
    (S.k.tienda_texto ? `<div class="note">${esc(S.k.tienda_texto)}</div>` : '') +
    (abiertos.length ? `<div class="note">Tiene ${abiertos.length} ${abiertos.length === 1 ? 'pedido en curso' : 'pedidos en curso'}. <button class="linkbtn" type="button" onclick="document.getElementById('misPed').scrollIntoView()">Ver mis pedidos</button></div>` : '') +
    `<div class="tienda"><div>
      ${cats.length > 1 ? `<div class="tabs" role="tablist"><button type="button" role="tab" aria-selected="${!sel.tcat}" onclick="sel.tcat='';render()">Todo</button>${cats.map(c => `<button type="button" role="tab" aria-selected="${sel.tcat === c}" onclick="sel.tcat='${c}';render()">${esc(c)}</button>`).join('')}</div>` : ''}
      ${lista.length ? `<div class="productos">${lista.map(tarjetaProd).join('')}</div>` : '<div class="panel empty">El colegio aún no tiene artículos en la tienda para este grado.</div>'}
    </div>${panelPedido()}</div>
    <section class="panel" id="misPed"><h2>Mis pedidos</h2>${pedidos.length ? tablaPedidosFam() : '<p class="muted">Aún no ha hecho pedidos.</p>'}</section>`;
}
function tarjetaProd(p) {
  const ops = opcionesDe(p);
  return `<article class="prod">${p.con_imagen ? `<div class="foto-box"><img class="prod-img" data-id="${p.id}" alt="${esc(p.nombre)}" onclick="verFotoEl(this)"></div>` : `<div class="prod-sin" aria-hidden="true">${esc(p.categoria)}</div>`}
    <div class="prod-b">${p.con_imagen ? `<span class="muted" style="font-size:.8rem">${esc(p.categoria)}</span>` : ''}<h3>${esc(p.nombre)}</h3>${p.descripcion ? `<p class="muted">${esc(p.descripcion)}</p>` : ''}
      <div class="precio">${cop(p.precio)}</div>
      <div class="prod-f">${ops.length ? `<label class="field"><span>Talla u opción</span><select id="op_${p.id}"><option value="">Elija…</option>${ops.map(o => opt(o, o)).join('')}</select></label>` : ''}
        <label class="field"><span>Cantidad</span><input id="ca_${p.id}" type="number" min="1" max="20" value="1"></label></div>
      <button class="btn sm" type="button" onclick="agregarCarrito('${p.id}')">Agregar al pedido</button></div></article>`;
}
function agregarCarrito(id) {
  const p = productos.find(x => x.id === id); if (!p) return;
  const opcion = $('#op_' + id)?.value || '', cantidad = Math.round(+($('#ca_' + id)?.value || 1));
  if (opcionesDe(p).length && !opcion) return toast('Elija la talla u opción');
  if (!(cantidad >= 1 && cantidad <= 20)) return toast('La cantidad debe estar entre 1 y 20');
  const ya = carrito.find(c => c.producto === id && c.opcion === opcion);
  if (ya) ya.cantidad = Math.min(20, ya.cantidad + cantidad); else {
    if (carrito.length >= 15) return toast('Un pedido puede tener hasta 15 artículos distintos');
    carrito.push({ producto: id, opcion, cantidad });
  }
  guardarCarrito(); toast(`Agregado: ${p.nombre}`); render();
}
function guardarCarrito() { try { store.set('carrito:' + carritoDe, JSON.stringify(carrito)); } catch {} }
function quitarCarrito(i) { carrito.splice(i, 1); guardarCarrito(); render(); }
function cambiarCant(i, v) { const n = Math.round(+v); if (n >= 1 && n <= 20) carrito[i].cantidad = n; guardarCarrito(); render(); }
const totalCarrito = () => carrito.reduce((a, c) => a + (productos.find(p => p.id === c.producto)?.precio || 0) * c.cantidad, 0);
function panelPedido() {
  const ms = mediosTienda();
  if (!sel.tmed || !ms.includes(sel.tmed)) sel.tmed = ms[0] || '';
  return `<aside class="panel su-pedido"><h2>Su pedido</h2>
    ${carrito.length ? `<ul class="lineas">${carrito.map((c, i) => { const p = productos.find(x => x.id === c.producto); return `<li><div><strong>${esc(p.nombre)}</strong>${c.opcion ? ` <span class="muted">(${esc(c.opcion)})</span>` : ''}<br>
        <span class="muted">${cop(p.precio)} c/u</span></div><div class="ln-d"><input type="number" min="1" max="20" value="${c.cantidad}" aria-label="Cantidad" onchange="cambiarCant(${i},this.value)"><strong>${cop(p.precio * c.cantidad)}</strong>
        <button class="linkbtn" type="button" onclick="quitarCarrito(${i})">Quitar</button></div></li>`; }).join('')}</ul>
      <div class="total"><span>Total</span><strong>${cop(totalCarrito())}</strong></div>
      ${ms.length ? `<div class="field"><span>¿Cómo va a pagar?</span>${ms.map(m => `<label class="chk"><input type="radio" name="tmed" value="${m}" ${sel.tmed === m ? 'checked' : ''} onchange="sel.tmed=this.value"> ${MEDIO_PED[m]}</label>`).join('')}</div>
        <label class="field"><span>Nota para el colegio (opcional)</span><input id="tNota" maxlength="300" placeholder="Ejemplo: entregar a la mamá en la salida"></label>
        <button class="btn" type="button" id="tBtn" style="width:100%;margin-top:10px" onclick="hacerPedido()">Hacer pedido por ${cop(totalCarrito())}</button>`
        : '<p class="muted">El colegio aún no ha configurado cómo recibir los pagos. Comuníquese con la secretaría.</p>'}`
      : '<p class="muted">Su pedido está vacío. Elija los artículos y oprima "Agregar al pedido".</p>'}</aside>`;
}
async function hacerPedido() {
  if (!carrito.length) return toast('Su pedido está vacío');
  if (!sel.tmed) return toast('Elija cómo va a pagar');
  const nota = vv('tNota');
  await busy('#tBtn', async () => {
    const id = await guard(() => q(db.rpc('crear_pedido', { p_estudiante: propio(), p_items: carrito, p_medio: sel.tmed, p_nota: nota || null })));
    if (id) { carrito = []; guardarCarrito(); sel.pedOk = id; await go('tienda'); }
  });
}
function instruccionesPago(p) {
  const k = S.k;
  if (p.medio === 'efectivo') return `<p>Pague <strong>${cop(p.total)}</strong> en efectivo en el colegio${k.pago_efectivo_texto ? `: ${esc(k.pago_efectivo_texto)}` : ''}. Diga el número del pedido: <strong>${p.numero}</strong>. Allí registran el pago y le avisamos por aquí.</p>`;
  if (p.medio === 'llave') return `<p>Transfiera <strong>${cop(p.total)}</strong> a la llave Bre-B <strong class="code">${esc(k.pago_llave_valor)}</strong> <button class="btn ghost sm" type="button" onclick="copiarTexto('${esc(k.pago_llave_valor)}')">Copiar</button>${k.pago_llave_titular ? ` <span class="muted">a nombre de ${esc(k.pago_llave_titular)}</span>` : ''}. Después oprima <strong>"Ya pagué"</strong> y adjunte el comprobante.</p>`;
  return `<p>Pague <strong>${cop(p.total)}</strong> en línea con el enlace de pago del colegio. Escriba el valor exacto del pedido. Después oprima <strong>"Ya pagué"</strong> y adjunte el comprobante.</p><p><a class="btn" href="${esc(urlSegura(k.pago_bold_url))}" target="_blank" rel="noopener">Pagar en línea con Bold</a></p>`;
}
function resultadoPedido() {
  const p = pedidos.find(x => x.id === sel.pedOk);
  if (!p) { sel.pedOk = ''; return vTienda(); }
  return head(`Pedido No. ${p.numero} recibido`, 'El colegio ya puede verlo. Le avisamos aquí cada vez que cambie de estado.') +
    `<div class="panel"><h2>Lo que pidió</h2><ul class="list">${(pedItems[p.id] || []).map(x => `<li>${x.cantidad} × ${esc(x.nombre)}${x.opcion ? ` (${esc(x.opcion)})` : ''} <span class="muted">${cop(x.subtotal)}</span></li>`).join('')}</ul>
      <p><strong>Total: ${cop(p.total)}</strong></p><h2>Cómo pagar</h2>${instruccionesPago(p)}
      <div class="toolbar" style="margin-top:12px">${p.medio !== 'efectivo' ? `<button class="btn" type="button" onclick="formComprobantePed('${p.id}')">Ya pagué: enviar comprobante</button>` : ''}
        <button class="btn ghost" type="button" onclick="sel.pedOk='';render()">Seguir comprando</button><button class="btn ghost" type="button" onclick="sel.pedOk='';render();setTimeout(()=>document.getElementById('misPed')?.scrollIntoView(),50)">Ver mis pedidos</button></div></div>`;
}
function tablaPedidosFam() {
  return `<div class="tbl"><table><thead><tr><th>No.</th><th>Fecha</th><th>Artículos</th><th>Total</th><th>Estado</th><th></th></tr></thead><tbody>
    ${pedidos.map(p => `<tr><td>${p.numero}</td><td>${fmtF(p.creado_en)}</td><td>${esc(itemsTxt(p.id))}${p.nota ? `<br><span class="muted">Nota: ${esc(p.nota)}</span>` : ''}</td><td>${cop(p.total)}<br><span class="muted">${MEDIO_PED[p.medio]}</span></td>
      <td>${tagPed(p.estado)}${p.respuesta ? `<br><span class="muted">${esc(p.respuesta)}</span>` : ''}${p.estado === 'Por confirmar' ? '<br><span class="muted">El colegio está revisando su comprobante.</span>' : ''}</td>
      <td><div class="toolbar">${p.estado === 'Por pagar' ? `<button class="btn sm" type="button" onclick="sel.pedOk='${p.id}';render()">Cómo pagar</button>` : ''}
        ${p.estado === 'Por pagar' && p.medio !== 'efectivo' ? `<button class="btn ghost sm" type="button" onclick="formComprobantePed('${p.id}')">Ya pagué</button>` : ''}
        ${['Pagado', 'Listo para entregar', 'Entregado'].includes(p.estado) ? `<button class="btn ghost sm" type="button" onclick="reciboPedido('${p.id}')">Comprobante</button>` : ''}
        ${['Por pagar', 'Por confirmar'].includes(p.estado) ? `<button class="linkbtn" type="button" onclick="cancelarPedidoFam('${p.id}')">Cancelar</button>` : ''}</div></td></tr>`).join('')}</tbody></table></div>`;
}
function formComprobantePed(id) {
  const p = pedidos.find(x => x.id === id);
  openModal(`Ya pagué el pedido No. ${p.numero}`, `<p>Total del pedido: <strong>${cop(p.total)}</strong> (${MEDIO_PED[p.medio]}).</p><div class="formgrid">
    ${fIn('pcRef', 'Número de referencia o aprobación', p.referencia || '', 'maxlength="60"')}
    <label class="field"><span>Foto o captura del comprobante</span><input type="file" id="pcImg" accept="image/*"></label></div>
    <p class="muted">La foto se borra cuando el colegio confirma el pago; quedan el valor y la referencia.</p>
    <div class="modal-foot"><button class="btn ghost" type="button" onclick="closeModal()">Cancelar</button><button class="btn" type="button" id="pcBtn" onclick="enviarComprobantePed('${id}')">Enviar comprobante</button></div>`);
}
async function enviarComprobantePed(id) {
  const ref = vv('pcRef'), f = $('#pcImg').files[0];
  if (!f && !ref) return toast('Adjunte la foto del comprobante o escriba la referencia');
  await busy('#pcBtn', async () => {
    const ok = await guard(async () => { const img = await leerImagen(f); await q(db.rpc('comprobante_pedido', { p_pedido: id, p_imagen: img, p_referencia: ref || null })); return true; }, 'Comprobante enviado. El colegio lo revisará');
    if (ok) { closeModal(); sel.pedOk = ''; await go('tienda'); }
  });
}
async function cancelarPedidoFam(id) {
  const p = pedidos.find(x => x.id === id);
  if (!await confirmar(`¿Cancelar el pedido No. ${p.numero}?`)) return;
  const ok = await guard(async () => { await q(db.rpc('estado_pedido', { p_pedido: id, p_estado: 'Cancelado' })); return true; }, 'Pedido cancelado');
  if (ok) { sel.pedOk = ''; await go('tienda'); }
}
function reciboPedido(id) {
  const p = pedidos.find(x => x.id === id), e = est(p.estudiante_id);
  showDocs(`<section class="doc">${docHead(`Comprobante de pedido No. ${p.numero}`, fmtF(p.creado_en))}
    <div class="dgrid">${dato('Estudiante', e ? nom(e) : '')}${dato('Curso', e ? grupo(e.grupo_id)?.nombre : '')}${dato('Pedido por', p.creado_nombre)}
    ${dato('Medio de pago', MEDIO_PED[p.medio] + (p.referencia ? ` (${p.referencia})` : ''))}${dato('Pago confirmado', p.pagado_en ? fmtF(p.pagado_en) : '')}${dato('Estado', p.estado + (p.entregado_en ? ` el ${fmtF(p.entregado_en)}` : ''))}</div>
    <table><thead><tr><th>Artículo</th><th>Cantidad</th><th style="text-align:right">Valor unitario</th><th style="text-align:right">Subtotal</th></tr></thead><tbody>
    ${(pedItems[p.id] || []).map(x => `<tr><td>${esc(x.nombre)}${x.opcion ? ` (${esc(x.opcion)})` : ''}</td><td>${x.cantidad}</td><td style="text-align:right">${cop(x.precio)}</td><td style="text-align:right">${cop(x.subtotal)}</td></tr>`).join('')}
    <tr><td colspan="3"><strong>Total</strong></td><td style="text-align:right"><strong>${cop(p.total)}</strong></td></tr></tbody></table>
    ${p.atendido_nombre ? `<p class="dnote">Atendido por ${esc(p.atendido_nombre)}.</p>` : ''}</section>`, 'Comprobante de pedido', `Pedido ${p.numero}`);
}

/* ---------- Tienda y pedidos para el colegio ---------- */
const TTABS = { pedidos: 'Pedidos', productos: 'Artículos', ajustes: 'Configuración' };
async function prepPedidos() {
  if (!TTABS[sel.ttab]) sel.ttab = 'pedidos';
  if (sel.ttab === 'pedidos') {
    if (!sel.pfil) sel.pfil = 'atender';
    let qy = () => db.from('pedidos').select(PED_COLS).eq('colegio_id', ctx.colegio_id);
    const f = sel.pfil;
    const mk = f === 'atender' ? () => qy().in('estado', ['Por pagar', 'Por confirmar', 'Pagado', 'Listo para entregar'])
      : f === 'todos' ? () => qy().gte('creado_en', sumarDias(hoy(), -120)) : () => qy().eq('estado', f).gte('creado_en', sumarDias(hoy(), -365));
    pedidos = await all(() => mk().order('creado_en', { ascending: false }).order('id'));
    await cargarItems(pedidos.map(p => p.id));
  }
  if (sel.ttab === 'productos') productos = await q(db.from('productos').select(PROD_COLS).eq('colegio_id', ctx.colegio_id).order('orden').order('nombre'));
}
function vPedidos() {
  const t = sel.ttab;
  const cuerpo = { pedidos: tabPedidos, productos: tabProductos, ajustes: tabAjustesTienda }[t]();
  return head('Tienda y pedidos', 'Artículos que el colegio vende a las familias (uniformes, libros, agendas, ruta, alimentación, refuerzos, derechos de grado, eventos), pedidos y su entrega.') +
    (!S.k.tienda_activa ? `<div class="note">La tienda está <strong>apagada</strong>: las familias no la ven. ${esRector() ? `<button class="btn sm" type="button" onclick="encenderTienda()">Encender la tienda</button>` : 'El rector o la rectora pueden encenderla.'}</div>` : '') +
    `<div class="tabs" role="tablist">${Object.keys(TTABS).map(k => `<button type="button" role="tab" aria-selected="${k === t}" onclick="sel.ttab='${k}';go('pedidos')">${TTABS[k]}</button>`).join('')}</div>${cuerpo}`;
}
const filtroPedTxt = { atender: 'Por atender', todos: 'Todos (últimos 4 meses)' };
function tabPedidos() {
  const qq = (sel.pq || '').toLowerCase();
  const l = pedidos.filter(p => { if (!qq) return true; const e = est(p.estudiante_id); return String(p.numero) === qq || (e && nom(e).toLowerCase().includes(qq)); });
  const cnt = s => pedidos.filter(p => p.estado === s).length;
  return `${sel.pfil === 'atender' ? `<div class="stats"><div class="stat"><div class="n">${cnt('Por confirmar')}</div><div class="l">Comprobantes por confirmar</div></div>
      <div class="stat"><div class="n">${cnt('Pagado')}</div><div class="l">Pagados por preparar</div></div><div class="stat"><div class="n">${cnt('Listo para entregar')}</div><div class="l">Listos para entregar</div></div>
      <div class="stat"><div class="n">${cnt('Por pagar')}</div><div class="l">Esperando el pago</div></div></div>` : ''}
    <div class="panel"><div class="toolbar"><label class="field"><span>Ver</span><select onchange="sel.pfil=this.value;go('pedidos')">${[['atender', filtroPedTxt.atender], ...EST_PED.map(s => [s, s]), ['todos', filtroPedTxt.todos]].map(([v, x]) => opt(v, x, sel.pfil)).join('')}</select></label>
      <label class="field"><span>Buscar estudiante o número</span><input type="search" value="${esc(sel.pq || '')}" onchange="sel.pq=this.value;render()"></label>
      <button class="btn ghost" type="button" style="margin-left:auto" onclick="listaPreparar()">Lista para preparar</button></div>
    ${l.length ? `<div class="tbl fija-der"><table><thead><tr><th>No.</th><th>Fecha</th><th>Estudiante</th><th>Artículos</th><th>Total</th><th>Estado</th><th></th></tr></thead><tbody>
      ${l.map(p => { const e = est(p.estudiante_id); return `<tr><td>${p.numero}</td><td>${fmtF(p.creado_en)}</td><td><strong>${esc(e ? nom(e) : '')}</strong><br><span class="muted">${esc(e ? grupo(e.grupo_id)?.nombre || '' : '')}</span></td>
        <td>${esc(itemsTxt(p.id))}${p.nota ? `<br><span class="muted">Nota: ${esc(p.nota)}</span>` : ''}</td><td>${cop(p.total)}<br><span class="muted">${MEDIO_PED[p.medio]}</span></td><td>${tagPed(p.estado)}</td>
        <td><button class="btn sm" type="button" onclick="verPedido('${p.id}')">Atender</button></td></tr>`; }).join('')}</tbody></table></div>` : '<p class="empty">No hay pedidos en esta lista.</p>'}</div>`;
}
function verPedido(id) {
  const p = pedidos.find(x => x.id === id), e = est(p.estudiante_id);
  const b = (estado, l, cls = '') => `<button class="btn ${cls}" type="button" onclick="cambiarEstadoPed('${id}','${estado}')">${l}</button>`;
  const acciones = {
    'Por pagar': b('Pagado', p.medio === 'efectivo' ? 'Recibí el pago' : 'Confirmar pago') + b('Cancelado', 'Cancelar pedido', 'ghost'),
    'Por confirmar': b('Pagado', 'El dinero llegó: confirmar pago') + b('Por pagar', 'Rechazar comprobante', 'ghost') + b('Cancelado', 'Cancelar pedido', 'ghost'),
    Pagado: b('Listo para entregar', 'Marcar listo para entregar') + b('Entregado', 'Marcar entregado', 'ghost') + b('Cancelado', 'Cancelar pedido', 'ghost'),
    'Listo para entregar': b('Entregado', 'Marcar entregado') + b('Cancelado', 'Cancelar pedido', 'ghost'),
  }[p.estado] || '';
  openModal(`Pedido No. ${p.numero}`, `<div class="dgrid">${dato('Estudiante', e ? nom(e) : '')}${dato('Curso', e ? grupo(e.grupo_id)?.nombre : '')}${dato('Pedido por', p.creado_nombre)}${dato('Fecha', fechaHora(p.creado_en))}${dato('Medio de pago', MEDIO_PED[p.medio])}${dato('Referencia', p.referencia)}</div>
    <div class="tbl" style="margin-top:10px"><table><thead><tr><th>Artículo</th><th>Cant.</th><th>Subtotal</th></tr></thead><tbody>${(pedItems[p.id] || []).map(x => `<tr><td>${esc(x.nombre)}${x.opcion ? ` (${esc(x.opcion)})` : ''}</td><td>${x.cantidad}</td><td>${cop(x.subtotal)}</td></tr>`).join('')}
      <tr><td colspan="2"><strong>Total</strong></td><td><strong>${cop(p.total)}</strong></td></tr></tbody></table></div>
    ${p.nota ? `<p><strong>Nota de la familia:</strong> ${esc(p.nota)}</p>` : ''}${p.respuesta ? `<p class="muted">Última respuesta: ${esc(p.respuesta)}</p>` : ''}
    <p>Estado: ${tagPed(p.estado)}${p.atendido_nombre ? ` <span class="muted">· ${esc(p.atendido_nombre)}</span>` : ''}</p>
    ${p.con_comprobante ? `<div class="foto-box"><img class="cmp-ped" data-id="${p.id}" alt="Comprobante" style="max-width:100%;border-radius:8px" onclick="verFotoEl(this)"></div>` : ''}
    ${acciones ? `<label class="field full"><span>Mensaje para la familia (obligatorio al rechazar o al cancelar un pedido pagado)</span><input id="peResp" maxlength="300"></label>
      <div class="modal-foot" style="flex-wrap:wrap">${acciones}</div>` : '<div class="modal-foot"><button class="btn ghost" type="button" onclick="closeModal()">Cerrar</button></div>'}`);
  if (p.con_comprobante) cargarImgs('pedidos', 'comprobante', 'img.cmp-ped');
}
async function cambiarEstadoPed(id, estado) {
  const resp = vv('peResp'), p = pedidos.find(x => x.id === id);
  if (estado === 'Por pagar' && !resp) return toast('Escriba el motivo para la familia');
  if (estado === 'Cancelado' && ['Pagado', 'Listo para entregar'].includes(p?.estado) && !resp) return toast('El pedido ya está pagado: escriba el motivo de la cancelación');
  if (estado === 'Cancelado' && !await confirmar('¿Cancelar este pedido? La familia verá el mensaje que escribió.')) return;
  const ok = await guard(async () => { await q(db.rpc('estado_pedido', { p_pedido: id, p_estado: estado, p_respuesta: resp || null })); return true; }, `Pedido: ${estado.toLowerCase()}`);
  if (ok) { delete imgCache[id]; closeModal(); await cargarNovedades(); await go('pedidos'); }
}
function listaPreparar() {
  const l = pedidos.filter(p => p.estado === 'Pagado');
  if (!l.length) return toast('No hay pedidos pagados por preparar en esta lista');
  const tot = {};
  l.forEach(p => (pedItems[p.id] || []).forEach(x => { const k = `${x.nombre}${x.opcion ? ` (${x.opcion})` : ''}`; tot[k] = (tot[k] || 0) + x.cantidad; }));
  const filas = l.map(p => ({ p, e: est(p.estudiante_id) })).sort((a, b) => (grupo(a.e?.grupo_id)?.nombre || '').localeCompare(grupo(b.e?.grupo_id)?.nombre || '', 'es') || (a.e?.apellidos || '').localeCompare(b.e?.apellidos || '', 'es'));
  showDocs(`<section class="doc">${docHead('Pedidos pagados por preparar', `Corte ${fmtF(hoy())}`)}
    <h3>Total por artículo</h3><table><thead><tr><th>Artículo</th><th>Cantidad</th></tr></thead><tbody>${Object.entries(tot).sort((a, b) => a[0].localeCompare(b[0], 'es')).map(([k, v]) => `<tr><td>${esc(k)}</td><td>${v}</td></tr>`).join('')}</tbody></table>
    <h3>Por estudiante</h3><table><thead><tr><th>No.</th><th>Curso</th><th>Estudiante</th><th>Artículos</th><th>Entregado</th></tr></thead><tbody>
    ${filas.map(({ p, e }) => `<tr><td>${p.numero}</td><td>${esc(e ? grupo(e.grupo_id)?.nombre || '' : '')}</td><td>${esc(e ? nom(e) : '')}</td><td>${esc(itemsTxt(p.id))}${p.nota ? `<br><em>${esc(p.nota)}</em>` : ''}</td><td></td></tr>`).join('')}</tbody></table></section>`, 'Lista para preparar');
}
function tabProductos() {
  setTimeout(() => cargarImgs('productos', 'imagen', 'img.prod-mini'), 0);
  return `<div class="panel"><div class="toolbar"><button class="btn" type="button" onclick="formProducto()">Agregar artículo</button><span class="muted">Las familias solo ven los artículos activos y, si marca grados, solo los de su grado.</span></div>
    ${productos.length ? `<div class="tbl"><table><thead><tr><th></th><th>Artículo</th><th>Categoría</th><th>Precio</th><th>Tallas u opciones</th><th>Grados</th><th>Estado</th><th></th></tr></thead><tbody>
    ${productos.map(p => `<tr class="${p.activo ? '' : 'dim'}"><td>${p.con_imagen ? `<span class="foto-box"><img class="prod-mini" data-id="${p.id}" alt=""></span>` : ''}</td><td><strong>${esc(p.nombre)}</strong>${p.descripcion ? `<br><span class="muted">${esc(p.descripcion)}</span>` : ''}</td><td>${esc(p.categoria)}</td><td>${cop(p.precio)}</td>
      <td>${esc(opcionesDe(p).join(', ')) || '—'}</td><td>${p.grados?.length ? esc(p.grados.map(gradoTxt).join(', ')) : 'Todos'}</td><td>${p.activo ? '<span class="tag piar">Activo</span>' : '<span class="tag">Oculto</span>'}</td>
      <td><div class="toolbar"><button class="btn ghost sm" type="button" onclick="formProducto('${p.id}')">Editar</button><button class="linkbtn" type="button" onclick="borrarProducto('${p.id}')">Borrar</button></div></td></tr>`).join('')}</tbody></table></div>`
      : '<p class="empty">Aún no hay artículos. Agregue el primero: uniforme, agenda, libro, ruta, alimentación, refuerzo, derechos de grado o una salida.</p>'}</div>`;
}
// Muestra la foto elegida antes de guardar
function previaImg(input, id) {
  const f = input.files[0]; if (!f) return; let im = document.getElementById(id);
  if (!im) { im = document.createElement('img'); im.id = id; im.className = 'prod-prev'; input.before(im); }
  im.src = URL.createObjectURL(f);
}
function formProducto(id) {
  const p = productos.find(x => x.id === id) || { categoria: 'Uniformes', activo: true, grados: [], orden: productos.length + 1 };
  const grados = GRADOS_TODOS_FN();
  openModal(id ? 'Editar artículo' : 'Agregar artículo', `<div class="formgrid">
    <label class="field"><span>Categoría</span><select id="prCat">${CATS.map(c => opt(c, c, p.categoria)).join('')}</select></label>
    ${fIn('prNom', 'Nombre', p.nombre, 'maxlength="120"')}${fIn('prPre', 'Precio (pesos)', p.precio || '', DIN)}
    ${fIn('prOp', 'Tallas u opciones (opcional): la familia elige una al pedir', p.opciones || '', 'maxlength="300" placeholder="Ej.: tallas 6, 8, 10, 12 · o colores Azul, Blanco · sepárelas con coma"')}
    ${fTa('prDes', 'Descripción (opcional)', p.descripcion || '', 'Qué incluye, fechas, horarios…')}
    <div class="field full"><span>Para qué grados (si no marca ninguno, lo ven todos)</span><div class="cuotas">${grados.map(g => `<label class="chk"><input type="checkbox" class="prG" value="${g}" ${p.grados?.includes(g) ? 'checked' : ''}> ${gradoEtq(g)}</label>`).join('')}</div></div>
    <label class="field"><span>Foto (opcional, se guarda liviana)</span>${p.con_imagen ? `<img class="prod-prev" id="prPrev" alt="Foto actual">` : ''}<input type="file" id="prImg" accept="image/*" onchange="previaImg(this,'prPrev')"></label>
    ${fIn('prOrd', 'Orden en la tienda', p.orden ?? 0, 'type="number"')}
    <div class="field full"><label class="chk"><input type="checkbox" id="prAct" ${p.activo ? 'checked' : ''}> Activo (visible para las familias)</label>${p.con_imagen ? `<label class="chk"><input type="checkbox" id="prSinImg"> Quitar la foto actual</label>` : ''}</div></div>
    <div class="modal-foot"><button class="btn ghost" type="button" onclick="closeModal()">Cancelar</button><button class="btn" type="button" id="prBtn" onclick="guardarProducto('${id || ''}')">Guardar</button></div>`);
  if (p.con_imagen) { const im = $('#prPrev'); im.dataset.id = p.id; im.classList.add('prod-ed'); cargarImgs('productos', 'imagen', 'img.prod-ed'); }
}
async function guardarProducto(id) { if (dinMalEn()) return;
  const d = { categoria: vv('prCat'), nombre: vv('prNom'), precio: Math.round(+vv('prPre') || 0), opciones: vv('prOp') || null, descripcion: vv('prDes') || null,
    grados: [...document.querySelectorAll('.prG:checked')].map(x => +x.value), orden: Math.round(+vv('prOrd') || 0), activo: $('#prAct').checked };
  if ((d.nombre || '').length < 3) return toast('Escriba el nombre del artículo');
  if (!(d.precio > 0)) return toast('Escriba el precio');
  if (d.precio > 20000000) return toast('El precio máximo de un artículo es $20.000.000. Revise los ceros');   // v0.36
  await busy('#prBtn', async () => {
    const ok = await guard(async () => {
      const f = $('#prImg').files[0];
      if (f) d.imagen = await leerImagen(f, 600); else if ($('#prSinImg')?.checked) d.imagen = null;
      if (id) await uno(db.from('productos').update(d).eq('id', id).select('id')); else await q(db.from('productos').insert({ ...d, colegio_id: ctx.colegio_id }));
      return true;
    }, 'Artículo guardado');
    if (ok) { if (id) delete imgCache[id]; closeModal(); await go('pedidos'); }
  });
}
async function borrarProducto(id) {
  const p = productos.find(x => x.id === id);
  if (!await confirmar(`¿Borrar "${p.nombre}"? Los pedidos que ya lo incluyen no cambian. Si solo quiere dejar de venderlo, edítelo y desmarque "Activo".`)) return;
  const ok = await guard(async () => { await q(db.from('productos').delete().eq('id', id)); return true; }, 'Artículo borrado');
  if (ok) await go('pedidos');
}
function tabAjustesTienda() {
  const k = S.k, ro = !esRector(), ms = mediosTienda();
  return `<div class="panel"><h2>Tienda del colegio</h2><div class="formgrid">
    <div class="field full"><label class="chk"><input type="checkbox" id="tiAct" ${k.tienda_activa ? 'checked' : ''} ${ro ? 'disabled' : ''}> <strong>Tienda encendida</strong>: los acudientes ven la tienda y pueden hacer pedidos.</label></div>
    ${fTa('tiTxt', 'Información de entrega para las familias (opcional)', k.tienda_texto || '', 'Ejemplo: los pedidos pagados se entregan en la secretaría de lunes a viernes de 7:00 a 12:00.')}</div>
    <p class="muted">Medios de pago de la tienda: los mismos del estado de cuenta (${ms.length ? ms.map(m => MEDIO_PED[m]).join(', ') : 'ninguno configurado'}). Se cambian en Parametrización → Costos del año.</p>
    ${ro ? '<p class="muted">Solo el rector o la rectora pueden cambiar esta configuración.</p>' : `<div class="toolbar" style="margin-top:12px"><button class="btn" type="button" onclick="guardarTienda()">Guardar</button>${isDir() ? `<button class="btn ghost" type="button" onclick="sel.ptab='costos';go('config')">Ir a los medios de pago</button>` : ''}</div>`}</div>`;
}
async function encenderTienda() {
  if (!mediosTienda().length) { sel.ttab = 'ajustes'; go('pedidos'); return toast('Primero configure al menos un medio de pago en Parametrización → Costos del año'); }
  if (await guardarColegio({ tienda_activa: true }, 'Tienda encendida: las familias ya la ven')) { renderSide(); render(); }
}
async function guardarTienda() {
  const d = { tienda_activa: $('#tiAct').checked, tienda_texto: vv('tiTxt') || null };
  if (d.tienda_activa && !mediosTienda().length) return toast('Primero configure al menos un medio de pago en Parametrización → Costos del año');
  if (await guardarColegio(d, d.tienda_activa ? 'Tienda encendida' : 'Tienda apagada')) { renderSide(); render(); }
}

/* ---------- Lista de útiles por grado ---------- */
let utiles = [];
async function prepUtiles() {
  utiles = await q(db.from('utiles').select('*').eq('colegio_id', ctx.colegio_id).eq('anio', S.k.anio).order('grado'));
  const grados = gradosUtiles();
  if (isFam()) sel.ugr = grupo(est(propio())?.grupo_id)?.grado;
  else if (!grados.includes(sel.ugr)) sel.ugr = grados[0];
}
const gradosUtiles = () => [...new Set((isDoc() ? gruposVis() : S.grupos).map(g => g.grado))].sort((a, b) => a - b);
// Revisión 20 oct: la lista de útiles se ve organizada por categorías, con íconos, cantidades y casillas para ir marcando.
// El colegio puede escribir sus propias categorías con una línea que termine en dos puntos (ejemplo: "Cuadernos:");
// si no las escribe, cada útil se ubica solo según sus palabras.
const CAT_UTILES = [
  ['Cuadernos', '📒', /cuaderno|libreta|block|bloc|carpeta|folder|hojas?\b|resma/i],
  ['Escritura', '✏️', /l[aá]piz|lapicero|bol[ií]grafo|borrador|sacapunta|tajalapiz|corrector|resaltador|marcador|regla|escuadra|transportador|comp[aá]s|cartuchera|estuche/i],
  ['Arte', '🎨', /color|crayola|cray[oó]n|vinilo|pintura|pincel|plastilina|pegante|pega|colb[oó]n|tijera|cartulina|papel(?! higi)|silicona|escarcha|foami|lana|plumon|plumón|acuarela/i],
  ['Libros', '📚', /libro|texto|diccionario|cartilla|plan lector/i],
  ['Aseo y cuidado', '🧴', /jab[oó]n|toalla|gel|antibacterial|pañuelo|papel higi|cepillo|crema|bloqueador|termo|botella|lonchera/i],
  ['Uniforme', '👕', /uniforme|camis|pantal[oó]n|sudadera|zapat|tenis|media|delantal|bata|gorra/i],
  ['Tecnología', '💻', /computador|tablet|aud[ií]fono|usb|memoria|calculadora/i]];
function utilesGrupos(lista) {
  const out = []; let actual = null;
  (lista || '').split('\n').map(x => x.trim()).filter(Boolean).forEach(l => {
    if (/:$/.test(l) && l.length < 60) { actual = { cat: l.replace(/:$/, ''), ico: (CAT_UTILES.find(c => c[2].test(l)) || [])[1] || '📌', items: [] }; out.push(actual); return; }
    const m = l.match(/^(\d+)\s*(?:x\s*)?(.*)$/i), it = { cant: m ? +m[1] : null, txt: m ? m[2] : l };
    if (actual) return actual.items.push(it);
    const c = CAT_UTILES.find(x => x[2].test(l)) || ['Otros', '📦'];
    let gr = out.find(x => x.cat === c[0] && x.auto); if (!gr) { gr = { cat: c[0], ico: c[1], items: [], auto: true }; out.push(gr); }
    gr.items.push(it);
  });
  // Primero los títulos que escribió el colegio (en su orden); después las categorías automáticas en orden fijo y "Otros" al final
  const rk = (x, i) => x.auto ? 1000 + (x.cat === 'Otros' ? 99 : CAT_UTILES.findIndex(c => c[0] === x.cat)) : i;
  return out.map((x, i) => [rk(x, i), x]).sort((a, b) => a[0] - b[0]).map(y => y[1]);
}
function utilesHTML(lista) {
  return `<div class="utiles-grid">${utilesGrupos(lista).map(gr => `<section class="util-cat"><h3><span aria-hidden="true">${gr.ico}</span> ${esc(gr.cat)} <span class="muted">(${gr.items.length})</span></h3>
    <ul>${gr.items.map(it => `<li><label><input type="checkbox"> ${it.cant ? `<span class="cant">${it.cant}</span>` : ''}${esc(it.txt)}</label></li>`).join('')}</ul></section>`).join('')}</div>`;
}
function utilesDoc(u, g) {
  return `<section class="doc">${docHead(`Lista de útiles escolares`, `${esc(gradoTxt(g))} · Año ${S.k.anio}`)}
    ${utilesGrupos(u?.lista).map(gr => `<h3 class="util-doc-h">${gr.ico} ${esc(gr.cat)}</h3><table class="util-doc"><tbody>${gr.items.map(it => `<tr><td class="cb">☐</td><td class="cn">${it.cant || ''}</td><td>${esc(it.txt)}</td></tr>`).join('')}</tbody></table>`).join('')}
    ${u?.nota ? `<p class="dnote"><strong>Nota:</strong> ${esc(u.nota)}</p>` : ''}</section>`;
}
function vUtiles() {
  const g = sel.ugr, u = utiles.find(x => x.grado === g), grados = gradosUtiles();
  if (g == null) return head('Lista de útiles') + '<div class="panel empty">No hay cursos para mostrar.</div>';
  const items = (u?.lista || '').split('\n').map(x => x.trim()).filter(Boolean);
  const puede = isDir();
  return head('Lista de útiles', isFam() ? `Útiles de ${esc(gradoTxt(g))} para el año ${S.k.anio}.` : `Lista de útiles por grado para el año ${S.k.anio}. Las familias ven la del grado de su hijo(a).`) +
    `<div class="panel">${!isFam() && grados.length > 1 ? `<div class="toolbar"><label class="field"><span>Grado</span><select onchange="sel.ugr=+this.value;render()">${grados.map(x => opt(x, `${gradoTxt(x)}${utiles.some(y => y.grado === x && y.lista.trim()) ? '' : ' (sin lista)'}`, g)).join('')}</select></label></div>` : ''}
      ${puede ? `<div class="formgrid">${fTa('utL', 'Útiles: uno por línea, con la cantidad al comienzo (se organizan solos por categorías; si quiere sus propias categorías escriba una línea que termine en dos puntos, por ejemplo "Cuadernos:")', u?.lista || '', '2 cuadernos cuadriculados de 100 hojas')}${fTa('utN', 'Nota para las familias (opcional)', u?.nota || '', 'Ejemplo: marque todo con el nombre; se recibe la primera semana.')}</div>
        <div class="toolbar" style="margin-top:12px"><button class="btn" type="button" id="utBtn" onclick="guardarUtiles()">Guardar lista</button>${items.length ? `<button class="btn ghost" type="button" onclick="verUtiles()">Imprimir</button>` : ''}
        ${utiles.some(x => x.grado !== g && x.lista.trim()) ? `<label class="field"><span>Copiar la lista de</span><select onchange="copiarUtiles(this.value)"><option value="">Elija un grado…</option>${utiles.filter(x => x.grado !== g && x.lista.trim()).map(x => opt(x.grado, gradoTxt(x.grado))).join('')}</select></label>` : ''}</div>
        ${u?.actualizado_nombre ? `<p class="muted">Actualizada por ${esc(u.actualizado_nombre)} el ${fmtF(u.actualizado_en)}.</p>` : ''}
        ${items.length ? `<h3 style="margin-top:14px">Así la ven las familias</h3>${utilesHTML(u.lista)}` : ''}`
      : items.length ? `${u.nota ? `<p class="note">${esc(u.nota)}</p>` : ''}<p class="muted">Puede ir marcando lo que ya compró (se marca solo en esta pantalla).</p>${utilesHTML(u.lista)}
        <div class="toolbar">${isDoc() ? '' : `<button class="btn ghost" type="button" onclick="verUtiles()">Imprimir o guardar en PDF</button>`}${isAcud() && S.k.tienda_activa ? `<button class="btn" type="button" onclick="go('tienda')">Ver la tienda del colegio</button>` : ''}</div>`
      : '<p class="empty">El colegio aún no ha publicado la lista de útiles de este grado.</p>'}</div>`;
}
function verUtiles() { const g = sel.ugr; showDocs(utilesDoc(utiles.find(x => x.grado === g), g), 'Lista de útiles', `Lista de útiles ${gradoTxt(g)} ${S.k.anio}`); }
function copiarUtiles(gr) { const u = utiles.find(x => x.grado === +gr); if (!u) return; $('#utL').value = u.lista; $('#utN').value = u.nota || ''; toast(`Copiada la lista de ${gradoTxt(+gr)}. Revísela y guarde`); }
async function guardarUtiles() {
  const d = { colegio_id: ctx.colegio_id, anio: S.k.anio, grado: sel.ugr, lista: vv('utL').split('\n').map(x => x.trim()).filter(Boolean).join('\n'), nota: vv('utN') || null };
  if (d.lista.length > 6000) return toast('La lista es muy larga');
  await busy('#utBtn', async () => {
    const r = await guard(() => q(db.from('utiles').upsert(d, { onConflict: 'colegio_id,anio,grado' }).select().single()), 'Lista guardada');
    if (r) { utiles = utiles.filter(x => x.grado !== r.grado).concat(r); render(); }
  });
}

/* ---------- Gráficos que cruzan variables (Informes académicos) ---------- */
const notaTope = () => 100;
const VARS = { prom: 'Promedio del periodo', bajo: 'Asignaturas en bajo', fallas: 'Fallas en el año', conv: 'Anotaciones de convivencia' };
async function periodoConDatos(p) {
  // Si el periodo aún no tiene calificaciones, se abre el último que sí tenga (y se avisa)
  for (let x = p; x >= 1; x--) { const r = await q(db.from('notas').select('periodo').eq('colegio_id', ctx.colegio_id).eq('anio', S.k.anio).eq('periodo', x).limit(1)).catch(() => []); if (r.length) return x; }
  return p;
}
async function prepGraficos() {
  if (!sel.appElegido) { const pp = await periodoConDatos(S.k.periodo_actual); if (pp !== S.k.periodo_actual) { sel.app = pp; acad.aviso = `El periodo ${S.k.periodo_actual} aún no tiene calificaciones: se muestra el periodo ${pp}.`; } else acad.aviso = ''; }
  const p = sel.app === 'acum' ? S.k.periodo_actual : sel.app; acad.p = p;
  const c = ctx.colegio_id, a = S.k.anio;
  const [ns, as, ob] = await Promise.all([
    all(() => db.from('notas').select('estudiante_id,asignatura_id,valor').eq('colegio_id', c).eq('anio', a).eq('periodo', p).order('estudiante_id').order('asignatura_id')),
    all(() => (porClase() ? db.from('asistencia_clase').select('estudiante_id,fecha,asignatura_id') : db.from('asistencia').select('estudiante_id,fecha')).eq('colegio_id', c).eq('estado', 'A').gte('fecha', `${a}-01-01`).lte('fecha', `${a}-12-31`).order('estudiante_id').order('fecha')),
    all(() => db.from('observador').select('id,estudiante_id,tipo').eq('colegio_id', c).eq('anio', a).order('id')),
  ]);
  acad.notas = ns;
  const fa = {}, cv = {};
  as.forEach(x => fa[x.estudiante_id] = (fa[x.estudiante_id] || 0) + 1);
  ob.filter(o => o.tipo === 'Convivencia' || o.tipo === 'Citación a acudiente').forEach(o => cv[o.estudiante_id] = (cv[o.estudiante_id] || 0) + 1);
  const porEst = {};
  ns.forEach(n => (porEst[n.estudiante_id] ||= []).push(+n.valor));
  acad.filas = S.ests.filter(e => e.estado === 'Activo' && !e.control && grupo(e.grupo_id) && grupo(e.grupo_id).nivel !== 'preescolar').map(e => {
    const v = porEst[e.id] || [];
    return { e, g: grupo(e.grupo_id), prom: v.length ? v.reduce((s, x) => s + x, 0) / v.length : null, bajo: v.filter(x => desem(x) === 'Bajo').length, fallas: fa[e.id] || 0, conv: cv[e.id] || 0, n: v.length };
  });
}
function correlacion(xs, ys) {
  const n = xs.length; if (n < 5) return null;
  const mx = xs.reduce((a, b) => a + b, 0) / n, my = ys.reduce((a, b) => a + b, 0) / n;
  let sxy = 0, sx = 0, sy = 0; for (let i = 0; i < n; i++) { const dx = xs[i] - mx, dy = ys[i] - my; sxy += dx * dy; sx += dx * dx; sy += dy * dy; }
  return sx && sy ? sxy / Math.sqrt(sx * sy) : null;
}
function lecturaR(r, vx, vy) {
  if (r == null) return 'No hay suficientes datos para comparar (se necesitan al menos 5 estudiantes con datos).';
  const f = Math.abs(r) >= 0.6 ? 'fuerte' : Math.abs(r) >= 0.3 ? 'moderada' : 'débil o nula';
  const sentido = r > 0 ? `cuando sube "${VARS[vx].toLowerCase()}" también tiende a subir "${VARS[vy].toLowerCase()}"` : `cuando sube "${VARS[vx].toLowerCase()}" tiende a bajar "${VARS[vy].toLowerCase()}"`;
  return `Relación ${f} (coeficiente ${r.toFixed(2)})${Math.abs(r) >= 0.3 ? `: ${sentido}` : ': las dos variables no se mueven juntas de forma clara'}. Una relación no prueba que una cosa cause la otra; sirve para decidir a quién acompañar primero.`;
}
function dispersionSVG(pts, vx, vy) {
  const W = 640, H = 360, L = 52, B = 40, T = 14, R = 16;
  const xs = pts.map(p => p.x), ys = pts.map(p => p.y);
  const rango = (v, k) => { let lo = Math.min(...v), hi = Math.max(...v); if (k === 'prom') { lo = Math.min(lo, escala().length ? Math.min(...escala().map(s => s.min)) : 1); hi = Math.max(hi, notaTope()); } else { lo = 0; hi = Math.max(hi, 4); } if (hi === lo) hi = lo + 1; return [lo, hi]; };
  const [x0, x1] = rango(xs, vx), [y0, y1] = rango(ys, vy);
  const sx = v => L + (v - x0) / (x1 - x0) * (W - L - R), sy = v => H - B - (v - y0) / (y1 - y0) * (H - B - T);
  const ticks = (a, b, k) => { if (k !== 'prom') { const st = Math.max(1, Math.ceil((b - a) / 5)); const r = []; for (let v = a; v <= b + 1e-9; v += st) r.push(v); return r; } const st = (b - a) / 5; return Array.from({ length: 6 }, (_, i) => a + st * i); };
  const fmt = (v, k) => Math.round(v);
  const color = p => p.alerta ? 'var(--red)' : 'var(--pen)';
  const jit = (i, k) => k === 'prom' ? 0 : ((i * 37) % 9 - 4) * 0.035 * (k === 'x' ? (x1 - x0) / 10 : (y1 - y0) / 10);
  return `<svg class="graf" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(VARS[vx])} frente a ${esc(VARS[vy])}">
    ${ticks(y0, y1, vy).map(v => `<line x1="${L}" x2="${W - R}" y1="${sy(v)}" y2="${sy(v)}" class="g-grid"/><text x="${L - 6}" y="${sy(v) + 4}" text-anchor="end" class="g-t">${fmt(v, vy)}</text>`).join('')}
    ${ticks(x0, x1, vx).map(v => `<text x="${sx(v)}" y="${H - B + 16}" text-anchor="middle" class="g-t">${fmt(v, vx)}</text>`).join('')}
    <line x1="${L}" x2="${W - R}" y1="${H - B}" y2="${H - B}" class="g-ax"/><line x1="${L}" x2="${L}" y1="${T}" y2="${H - B}" class="g-ax"/>
    <text x="${(L + W - R) / 2}" y="${H - 4}" text-anchor="middle" class="g-l">${esc(VARS[vx])}</text>
    <text transform="translate(14 ${(T + H - B) / 2}) rotate(-90)" text-anchor="middle" class="g-l">${esc(VARS[vy])}</text>
    ${pts.map((p, i) => `<circle cx="${sx(p.x + (vx === 'prom' ? 0 : jit(i, 'x')))}" cy="${sy(p.y + (vy === 'prom' ? 0 : jit(i + 3, 'y')))}" r="5" fill="${color(p)}" fill-opacity=".7"><title>${esc(nom(p.e))} (${esc(p.g.nombre)}): ${esc(VARS[vx])} ${fmt(p.x, vx)}, ${esc(VARS[vy])} ${fmt(p.y, vy)}</title></circle>`).join('')}
  </svg>`;
}
function barrasSVG(filas) {
  const W = 640, fila = 26, L = 150, R = 70, H = filas.length * fila + 10, max = Math.max(notaTope(), ...filas.map(f => f.v));
  return `<svg class="graf" viewBox="0 0 ${W} ${H}" role="img" aria-label="Promedio por curso">${filas.map((f, i) => { const w = f.v / max * (W - L - R), y = i * fila + 4;
    return `<text x="${L - 8}" y="${y + 15}" text-anchor="end" class="g-t">${esc(f.l)}</text><rect x="${L}" y="${y}" width="${Math.max(2, w)}" height="18" rx="3" fill="${desem(f.v) === 'Bajo' ? 'var(--red)' : 'var(--pencil)'}"/><text x="${L + w + 6}" y="${y + 15}" class="g-t">${N(f.v)}${f.extra ? ` · ${f.extra}` : ''}</text>`; }).join('')}</svg>`;
}
function acGraficos() {
  const vx = VARS[sel.gvx] ? sel.gvx : (sel.gvx = 'fallas'), vy = VARS[sel.gvy] ? sel.gvy : (sel.gvy = 'prom');
  const filas = (acad.filas || []).filter(f => !sel.ggr || f.g.id === sel.ggr);
  const academica = k => k === 'prom' || k === 'bajo';
  const pts = filas.filter(f => (!academica(vx) && !academica(vy)) || f.n > 0).filter(f => (vx !== 'prom' || f.prom != null) && (vy !== 'prom' || f.prom != null)).map(f => ({ ...f, x: f[vx], y: f[vy], alerta: f.bajo >= (S.k.max_perdidas || 3) }));
  const r = vx === vy ? null : correlacion(pts.map(p => p.x), pts.map(p => p.y));
  const cursos = S.grupos.filter(g => g.nivel !== 'preescolar').map(g => { const l = (acad.filas || []).filter(f => f.g.id === g.id && f.prom != null); return { g, l }; }).filter(x => x.l.length);
  const barras = cursos.map(({ g, l }) => ({ l: g.nombre, v: l.reduce((s, f) => s + f.prom, 0) / l.length, extra: `${l.filter(f => f.bajo > 0).length} con alguna en bajo` }));
  // Mapa de calor curso × asignatura
  const asigsAll = [...new Map(S.grupos.filter(g => g.nivel !== 'preescolar').flatMap(g => asigsDe(g)).map(a => [a.nombre, a])).values()];
  const prCelda = (g, nomA) => { const a = asigsDe(g).find(x => x.nombre === nomA); if (!a) return null; const ids = new Set(estsDe(g.id).map(e => e.id)); const v = acad.notas.filter(n => n.asignatura_id === a.id && ids.has(n.estudiante_id)).map(n => +n.valor); return v.length ? v.reduce((s, x) => s + x, 0) / v.length : null; };
  const celda = v => v == null ? '<td class="muted">—</td>' : `<td class="hm hm-${desem(v)}">${N(v)}</td>`;
  const riesgo = (acad.filas || []).filter(f => (f.bajo >= (S.k.max_perdidas || 3) ? 1 : 0) + (f.fallas >= 10 ? 1 : 0) + (f.conv >= 2 ? 1 : 0) >= 2).sort((a, b) => b.bajo - a.bajo || b.fallas - a.fallas);
  const selV = (id, v) => `<select onchange="sel.${id}=this.value;render()">${Object.entries(VARS).map(([k, l]) => opt(k, l, v)).join('')}</select>`;
  return `<div class="panel"><div class="toolbar">${selPerAc(false)}<label class="field"><span>Curso</span><select onchange="sel.ggr=this.value;render()"><option value="">Todo el colegio</option>${cursos.map(({ g }) => opt(g.id, g.nombre, sel.ggr)).join('')}</select></label>
      <button class="btn ghost" type="button" style="margin-left:auto" onclick="imprimirGraficos()">Imprimir</button></div></div>
    <section class="panel"><h2>Cruce de dos variables</h2><div class="toolbar"><label class="field"><span>Eje horizontal</span>${selV('gvx', vx)}</label><label class="field"><span>Eje vertical</span>${selV('gvy', vy)}</label></div>
      ${pts.length ? dispersionSVG(pts, vx, vy) : `<p class="empty">Aún no hay calificaciones en el periodo ${acad.p}. Elija otro periodo o cruce fallas con convivencia.</p>`}
      <p class="muted">Cada punto es un estudiante (pase el cursor o toque para ver quién es). En rojo, los que tienen ${S.k.max_perdidas || 3} o más asignaturas en bajo.</p>
      ${vx !== vy && pts.length ? `<p class="note">${lecturaR(r, vx, vy)}</p>` : ''}</section>
    <section class="panel"><h2>Estudiantes que coinciden en dos o más alertas</h2><p class="muted">Alertas: ${S.k.max_perdidas || 3} o más asignaturas en bajo, 10 o más fallas en el año, 2 o más anotaciones de convivencia.</p>
      ${riesgo.length ? `<div class="tbl"><table><thead><tr><th>Estudiante</th><th>Curso</th><th>En bajo</th><th>Fallas</th><th>Convivencia</th></tr></thead><tbody>${riesgo.map(f => `<tr><td>${esc(nom(f.e))}</td><td>${esc(f.g.nombre)}</td><td>${f.bajo}</td><td>${f.fallas}</td><td>${f.conv}</td></tr>`).join('')}</tbody></table></div>` : '<p class="muted">Ningún estudiante coincide en dos alertas.</p>'}</section>
    <section class="panel"><h2>Promedio por curso</h2>${barras.length ? barrasSVG(barras) : '<p class="empty">Sin datos.</p>'}</section>
    <section class="panel"><h2>Promedio por curso y asignatura</h2><p class="muted">Los colores siguen la escala de desempeño del colegio. Muestra dónde se concentran las dificultades.</p>
      ${cursos.length ? `<div class="tbl"><table class="heat"><thead><tr><th>Curso</th>${asigsAll.map(a => `<th title="${esc(a.nombre)}">${esc(abrev(a.nombre))}</th>`).join('')}</tr></thead><tbody>
        ${cursos.map(({ g }) => `<tr><td><strong>${esc(g.nombre)}</strong></td>${asigsAll.map(a => celda(prCelda(g, a.nombre))).join('')}</tr>`).join('')}</tbody></table></div>` : '<p class="empty">Sin datos.</p>'}</section>`;
}
function imprimirGraficos() {
  const html = $('#view').innerHTML.split('<section class="panel">').slice(1).map(s => '<div>' + s.replace(/<\/section>[\s\S]*$/, '') + '</div>').join('');
  showDocs(`<section class="doc">${docHead('Gráficos y cruces de variables', `Periodo ${acad.p}, año ${S.k.anio}${sel.ggr ? ' · ' + esc(grupo(sel.ggr)?.nombre || '') : ''}`)}<div class="doc-graf">${html.replace(/<div class="toolbar">[\s\S]*?<\/div>/g, '').replace(/<select[\s\S]*?<\/select>/g, '')}</div></section>`, 'Gráficos', `Graficos periodo ${acad.p}`);
}

/* =====================================================================
   Campus virtual (entrega 2, como el de AcademIA) y gemas
   ===================================================================== */
const isEst = () => ctx && ctx.rol === 'estudiante';
const campusOn = () => !!S?.k?.campus_activo;
const campusGrado = g => !!g && campusOn() && (!(S.k.campus_grados || []).length || S.k.campus_grados.includes(g.grado));
const gemasOn = () => S?.k?.gemas_activas !== false;
function verCampus() {
  if (!campusOn()) return false;
  if (isDir()) return true;
  if (isDoc()) return gruposVis().some(campusGrado);
  if (isFam()) { const e = est(propio()); return campusGrado(e && grupo(e.grupo_id)); }
  return false;
}
const TIPO_IT = { recurso: ['📄', 'Recurso o lectura'], video: ['🎬', 'Video'], clase: ['🎥', 'Clase en vivo'], tarea: ['📝', 'Tarea'], cuestionario: ['❓', 'Cuestionario'], juego: ['🎮', 'Juego'] };
const RANGOS = [[0, 'Semilla', '🌱'], [50, 'Cuarzo', '💠'], [150, 'Amatista', '🟣'], [350, 'Esmeralda', '💚'], [700, 'Rubí', '❤️'], [1200, 'Zafiro', '🔷'], [2000, 'Diamante', '💎'], [3500, 'Leyenda', '👑']];
function rango(t) {
  let i = 0; RANGOS.forEach((r, k) => { if (t >= r[0]) i = k; });
  const sig = RANGOS[i + 1];
  return { n: RANGOS[i][1], ico: RANGOS[i][2], sig: sig ? sig[1] : null, sigIco: sig ? sig[2] : '', faltan: sig ? sig[0] - t : 0, pct: sig ? Math.round((t - RANGOS[i][0]) / (sig[0] - RANGOS[i][0]) * 100) : 100 };
}
const MOTIVO_G = { entrada: 'Entró al campus', racha: 'Cinco días seguidos', recurso: 'Abrió un recurso', tarea: 'Entregó una tarea', cuestionario: 'Respondió un cuestionario', excelente: 'Calificación excelente', felicitacion: 'Felicitación del observador', positiva: 'Anotación positiva', participacion: 'Participación en clase' };
// Tablero de gemas como el del portal de AcademIA (pedido del dueño, 21 oct 2026): rango, gemas de hoy, racha e insignias
const INSIGNIAS = [
  ['primer', 'Primer paso', 'Entró al campus por primera vez', '🚪', (d, c) => (c.entrada || 0) >= 1],
  ['racha3', 'En marcha', '3 días seguidos entrando', '🔥', d => d.racha_max >= 3],
  ['racha7', 'Imparable', '7 días seguidos entrando', '⚡', d => d.racha_max >= 7],
  ['racha30', 'Constancia de hierro', '30 días seguidos entrando', '🛡️', d => d.racha_max >= 30],
  ['lector', 'Explorador', 'Abrió 10 recursos del campus', '📖', (d, c) => (c.recurso || 0) >= 10],
  ['tarea', 'Tarea cumplida', 'Entregó su primera tarea', '📤', (d, c) => (c.tarea || 0) >= 1],
  ['tareas10', 'Responsable', 'Entregó 10 tareas', '🎒', (d, c) => (c.tarea || 0) >= 10],
  ['cuest', 'Pensador', 'Respondió su primer cuestionario', '📝', (d, c) => (c.cuestionario || 0) >= 1],
  ['excelente', 'Excelencia', 'Sacó 92 o más en un cuestionario', '🌟', (d, c) => (c.excelente || 0) >= 1],
  ['estrella', 'Estrella del salón', 'Recibió una felicitación, una anotación positiva o un reconocimiento por participar', '⭐', (d, c) => (c.felicitacion || 0) + (c.positiva || 0) + (c.participacion || 0) >= 1],
  ['mil', 'Coleccionista', 'Juntó 1.000 gemas', '💎', d => d.total >= 1000],
];
function juegoHTML(d, abierto) {
  if (!d) return '';
  const r = rango(d.total), c = d.cnt || {}, ins = INSIGNIAS.map(x => ({ x, ok: !!x[4](d, c) })), gan = ins.filter(i => i.ok).length, rac = d.racha || 0;
  return `<section class="panel juego">${isAcud() ? `<p class="jg-quien" style="margin:0 0 6px">Logros de ${esc(est(propio())?.nombres || 'su hijo(a)')} en el campus virtual</p>` : ''}<div class="jg-top"><div class="jg-rango"><span class="jg-ico" aria-hidden="true">${r.ico}</span><div><small>${isEst() ? 'Su rango' : 'Rango'}</small><b>${esc(r.n)}</b></div></div>
      <div class="jg-gemas"><small>Gemas</small><b>💎 ${Number(d.total).toLocaleString('es-CO')}</b>${d.hoy ? `<span class="jg-hoy">+${d.hoy} hoy</span>` : ''}</div>
      <div class="jg-racha" title="Días seguidos entrando al campus"><small>Racha</small><b>🔥 ${rac} día${rac === 1 ? '' : 's'}</b></div>
      ${d.de ? `<div class="jg-puesto"><small>Puesto</small><b>${d.puesto}° de ${d.de}</b></div>` : ''}</div>
    ${r.sig ? `<div class="jg-prog"><span class="jg-bar"><i style="width:${Math.max(2, r.pct)}%"></i></span><small>${r.faltan.toLocaleString('es-CO')} gemas para ${r.sigIco} ${r.sig}</small></div>` : '<div class="jg-prog"><small>¡Llegó al rango más alto!</small></div>'}
    <details class="jg-mas"${abierto ? ' open' : ''}><summary>Insignias (${gan} de ${INSIGNIAS.length}) · toque para ver cómo ganarlas</summary>
      <div class="jg-logros">${ins.map(({ x, ok }) => `<div class="jg-logro${ok ? ' on' : ''}" title="${esc(x[2])}"><span aria-hidden="true">${x[3]}</span><b>${esc(x[1])}</b><small>${ok ? '✓ ' : ''}${esc(x[2])}</small></div>`).join('')}</div></details></section>`;
}
const fechaHoraTxt = f => f ? new Date(f).toLocaleString('es-CO', { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone: 'America/Bogota' }) : '';
const aLocal = f => { if (!f) return ''; const d = new Date(new Date(f).getTime() - 5 * 3600e3); return d.toISOString().slice(0, 16); };   // hora de Colombia para el campo de fecha
const deLocal = v => v ? v + ':00-05:00' : null;
const vencido = it => it.fecha && new Date(it.fecha) < new Date();

// ---------- Carga de datos ----------
const CAM = { uns: [], its: [], ent: {}, vis: new Set(), cnt: {}, pend: [], gem: null };
async function cargarCampusFam() {
  const e = est(propio()); if (!e || !campusGrado(grupo(e.grupo_id)) || !alDia()) { CAM.uns = []; CAM.its = []; CAM.pend = []; S.camPend = 0; return; }
  CAM.uns = await q(db.from('campus_unidades').select('*').eq('grupo_id', e.grupo_id).eq('anio', S.k.anio).order('periodo').order('orden').order('creado_en'));
  CAM.its = CAM.uns.length ? await q(db.from('campus_items').select('*').in('unidad_id', CAM.uns.map(u => u.id)).order('orden').order('creado_en')) : [];
  const ids = CAM.its.map(i => i.id);
  CAM.cursos = await q(db.from('campus_cursos').select('*').eq('grupo_id', e.grupo_id)).catch(() => []);
  const [en, vi] = ids.length ? await Promise.all([
    q(db.rpc('campus_mis_entregas', { p_est: e.id, p_items: ids })),
    q(db.from('campus_vistos').select('item_id').eq('estudiante_id', e.id).in('item_id', ids))]) : [[], []];
  CAM.ent = {}; en.forEach(x => CAM.ent[x.item_id] = x); CAM.vis = new Set(vi.map(x => x.item_id));
  CAM.pend = CAM.its.filter(i => ['tarea', 'cuestionario'].includes(i.tipo) && pendienteFam(i)).sort((a, b) => String(a.fecha || '9').localeCompare(String(b.fecha || '9')));
  S.camPend = CAM.pend.filter(i => !vencido(i)).length;
}
function pendienteFam(i) {
  const x = CAM.ent[i.id];
  if (i.tipo === 'tarea') return !x;
  if (i.tipo === 'cuestionario') return !x && i.n_preg > 0;
  return false;
}
async function cargarCampusStaff() {
  const g = grupo(sel.cg); if (!g) return;
  CAM.curso = (await q(db.from('campus_cursos').select('*').eq('grupo_id', g.id).eq('asignatura_id', sel.ca)).catch(() => []))[0] || null;
  if (sel.ctab === 'part') CAM.part = await q(db.rpc('campus_participantes', { p_grupo: g.id, p_asig: sel.ca })).catch(() => []);

  CAM.uns = await q(db.from('campus_unidades').select('*').eq('grupo_id', g.id).eq('asignatura_id', sel.ca).eq('anio', S.k.anio).order('orden').order('creado_en'));
  CAM.its = CAM.uns.length ? await q(db.from('campus_items').select('*').in('unidad_id', CAM.uns.map(u => u.id)).order('orden').order('creado_en')) : [];
  const ids = CAM.its.map(i => i.id); CAM.cnt = {};
  if (ids.length) {
    const [en, vi] = await Promise.all([all(() => db.from('campus_entregas').select('item_id,estado').in('item_id', ids).order('id')), all(() => db.from('campus_vistos').select('item_id').in('item_id', ids).order('item_id').order('estudiante_id'))]);
    en.forEach(x => { const c = CAM.cnt[x.item_id] ||= { ent: 0, cal: 0, vis: 0 }; c.ent++; if (x.estado === 'Calificada') c.cal++; });
    vi.forEach(x => { (CAM.cnt[x.item_id] ||= { ent: 0, cal: 0, vis: 0 }).vis++; });
  }
  if (sel.ctab === 'calif') CAM.notas = ids.length ? await all(() => db.from('campus_entregas').select('item_id,estudiante_id,nota,estado').in('item_id', ids).order('id')) : [];
}
async function prepCampus() {
  if (isFam()) { await cargarCampusFam(); if (!sel.cp) sel.cp = paG(grupo(est(propio())?.grupo_id)); return; }
  const gs = gruposVis().filter(campusGrado); if (!gs.length) return;
  if (!sel.cg || !gs.find(g => g.id === sel.cg)) sel.cg = gs[0].id;
  const as = asigsVis(grupo(sel.cg)); if (!as.find(a => a.id === sel.ca)) sel.ca = as[0]?.id || '';
  if (!sel.cp) sel.cp = paG(grupo(sel.cg)); ajustarPer(grupo(sel.cg), 'cp');
  await cargarCampusStaff();
}
async function campusSel(k, v) { sel[k] = k === 'cp' ? +v : v; if (k === 'cg') sel.ca = ''; $('#view').innerHTML = '<div class="loading">Cargando…</div>'; await guard(prepCampus); render(); }

// ---------- Pantalla del campus ----------
function vCampus() {
  if (!campusOn()) return head(esc(nomCampus())) + '<div class="panel empty">El campus virtual no está activo en el colegio.</div>';
  return isFam() ? vCampusFam() : vCampusStaff();
}
function estadoItemFam(i) {
  const x = CAM.ent[i.id];
  if (i.tipo === 'tarea') return x?.estado === 'Calificada' ? `<span class="tag ok-t">Calificada: ${N(x.nota)}</span>` : x ? '<span class="tag ent-t">Entregada</span>' : vencido(i) ? '<span class="tag t3">Fecha vencida</span>' : '<span class="tag t2">Por entregar</span>';
  if (i.tipo === 'cuestionario') return x ? (x.oculto ? '<span class="tag ent-t">Enviado · nota al cierre</span>' : `<span class="tag ok-t">Calificación: ${N(x.nota)}</span>`) : vencido(i) ? '<span class="tag t3">Cerrado</span>' : i.n_preg ? '<span class="tag t2">Por responder</span>' : '<span class="tag">En preparación</span>';
  if (i.tipo === 'clase' && !i.url) return '<span class="tag t2">Enlace pendiente</span>';
  return CAM.vis.has(i.id) ? '<span class="tag ok-t">✓ Visto</span>' : '<span class="tag nuevo-t">Nuevo</span>';
}
function itemFamHTML(i, conAsig) {
  const [ico, tl] = TIPO_IT[i.tipo], u = CAM.uns.find(x => x.id === i.unidad_id), a = S.asigs.find(x => x.id === u?.asignatura_id);
  const meta = [conAsig && a ? esc(a.nombre) : '', tl, i.fecha ? (i.tipo === 'clase' ? 'Clase: ' : 'Hasta: ') + fechaHoraTxt(i.fecha) : ''].filter(Boolean).join(' · ');
  const btn = isAcud() && ['tarea', 'cuestionario'].includes(i.tipo) ? 'Ver estado' : i.tipo === 'tarea' ? 'Ver tarea' : i.tipo === 'cuestionario' ? (CAM.ent[i.id] ? 'Ver resultado' : 'Responder') : i.tipo === 'clase' ? 'Entrar a la clase' : i.tipo === 'juego' ? 'Jugar' : 'Abrir';
  return `<li class="cam-it${colorIt(i)}"><span class="cam-ico" aria-hidden="true">${ico}</span><div class="cam-tx"><strong>${esc(i.titulo)}</strong><br><span class="muted">${meta}</span></div>
    <div class="cam-ac">${estadoItemFam(i)}<button class="btn sm" type="button" onclick="abrirItem('${i.id}')">${btn}</button></div></li>`;
}
function vCampusFam() {
  const e = est(propio()), g = grupo(e?.grupo_id);
  if (!e || !g) return head(esc(nomCampus())) + '<div class="panel empty">El estudiante aún no tiene curso asignado.</div>';
  if (!campusGrado(g)) return head(esc(nomCampus())) + `<div class="panel empty">El campus virtual todavía no está activo para ${esc(gradoTxt(g.grado))}.</div>`;
  if (S.k.campus_desde && hoy() < S.k.campus_desde) return head(esc(nomCampus())) + bannerCampus() + `<div class="panel"><h2>${esc(nomCampus())} abre el ${fechaLarga(S.k.campus_desde)}</h2><p>Ese día ${isEst() ? 'encontrará' : `${esc(e.nombres)} encontrará`} aquí sus clases, recursos, tareas y juegos. Por ahora no tiene que hacer nada más.</p></div>`;
  const asIds = [...new Set(CAM.uns.map(u => u.asignatura_id))], as = asigsDe(g).filter(a => asIds.includes(a.id));
  if (!sel.cfa || !as.find(a => a.id === sel.cfa)) sel.cfa = 'todas';
  const pend = CAM.pend.filter(i => !vencido(i)), clases = CAM.its.filter(i => i.tipo === 'clase' && i.fecha && new Date(i.fecha) > new Date(Date.now() - 2 * 3600e3)).sort((a, b) => a.fecha.localeCompare(b.fecha)).slice(0, 3);
  const uns = CAM.uns.filter(u => u.periodo === +sel.cp && (sel.cfa === 'todas' || u.asignatura_id === sel.cfa));
  const quien = isEst() ? 'usted' : esc(e.nombres);
  return head(isEst() ? (S.k.campus_nombre ? esc(nomCampus()) : `Mi campus virtual`) : `${esc(nomCampus())} de ${esc(e.nombres)}`, `${esc(g.nombre)} · Clases, recursos, tareas y evaluaciones de cada asignatura.`) + bannerCampus() + avisoCuota() +
    (gemasOn() ? `<div class="note gem-note">💎 Cada vez que ${quien} entra, abre un recurso, entrega una tarea o responde un cuestionario gana gemas. <button class="linkbtn" type="button" onclick="go('gemas')">Ver gemas y top del curso</button></div>` : '') +
    `<div class="cols"><section class="panel"><h2>Pendientes${pend.length ? ` (${pend.length})` : ''}</h2>${pend.length ? `<ul class="list cam-list">${pend.slice(0, 6).map(i => itemFamHTML(i, true)).join('')}</ul>` : '<p class="muted">¡Al día! No hay tareas ni cuestionarios por hacer.</p>'}</section>
      <section class="panel"><h2>Próximas clases en vivo</h2>${clases.length ? `<ul class="list cam-list">${clases.map(i => itemFamHTML(i, true)).join('')}</ul>` : '<p class="muted">No hay clases en vivo programadas.</p>'}</section></div>
    <h2 style="margin:14px 0 6px">${isEst() ? 'Mis cursos' : 'Cursos'}</h2>
    <div class="cursos-grid">${as.map(a => { const c = (CAM.cursos || []).find(x => x.asignatura_id === a.id), np = CAM.pend.filter(i => !vencido(i) && CAM.uns.find(u => u.id === i.unidad_id)?.asignatura_id === a.id).length;
      return `<button type="button" class="curso-card" aria-pressed="${sel.cfa === a.id}" onclick="sel.cfa=sel.cfa==='${a.id}'?'todas':'${a.id}';render()">${portadaCurso(a, c)}<span class="cc-t"><strong>${esc(a.nombre)}</strong><br><span class="muted">${esc(g.nombre)}${np ? ` · ${np} pendiente${np > 1 ? 's' : ''}` : ''}</span>${progresoHTML(a.id)}</span></button>`; }).join('')}</div>
    <div class="panel"><div class="toolbar"><label class="field"><span>Asignatura</span><select onchange="sel.cfa=this.value;render()">${opt('todas', 'Todas las asignaturas', sel.cfa)}${as.map(a => opt(a.id, a.nombre, sel.cfa)).join('')}</select></label>
      <label class="field"><span>Periodo</span><select onchange="sel.cp=+this.value;render()">${perOpts(sel.cp, grupo(est(propio())?.grupo_id))}</select></label>${temaSelector()}</div>
      ${sel.cfa !== 'todas' && (CAM.cursos || []).find(x => x.asignatura_id === sel.cfa)?.descripcion ? `<p class="muted">${esc(CAM.cursos.find(x => x.asignatura_id === sel.cfa).descripcion)}</p>` : ''}
      ${uns.length ? uns.map(u => { const its = CAM.its.filter(i => i.unidad_id === u.id), a = S.asigs.find(x => x.id === u.asignatura_id);
        return `<section class="cam-unidad">${u.banner ? `<img class="banner-u" src="${imgSrc(u.banner)}" alt="">` : ''}<h3><span class="tag">${esc(a?.nombre || '')}</span> ${esc(u.titulo)}</h3>${u.descripcion ? `<p class="muted txt-cam">${textoRico(u.descripcion)}</p>` : ''}
          ${its.length ? `<ul class="list cam-list">${its.map(i => itemFamHTML(i)).join('')}</ul>` : '<p class="muted">Esta unidad aún no tiene contenidos.</p>'}</section>`; }).join('')
      : `<p class="empty">No hay unidades publicadas en el periodo ${sel.cp}${sel.cfa !== 'todas' ? ' para esta asignatura' : ''}.</p>`}</div>`;
}
// v0.46.0: color para destacar un contenido (borde de color en la lista del campus)
const COLORES_IT = [['', 'Sin color'], ['azul', 'Azul'], ['verde', 'Verde'], ['naranja', 'Naranja'], ['rojo', 'Rojo (importante)'], ['morado', 'Morado']];
const colorIt = i => i?.color ? ` it-${i.color}` : '';
// Temas de color del campus: cada estudiante escoge el suyo (se recuerda en este dispositivo)
const TEMAS = [['', 'Colegio'], ['rosa', 'Rosado'], ['morado', 'Morado'], ['verde', 'Verde'], ['naranja', 'Naranja'], ['noche', 'Oscuro']];
function temaSelector() { const t = store.get('tema') || ''; return isEst() ? `<label class="field"><span>Color de mi campus</span><select onchange="ponerTema(this.value)">${TEMAS.map(([v, l]) => opt(v, l, t)).join('')}</select></label>` : ''; }
function ponerTema(t) { if (t) store.set('tema', t); else store.del('tema'); aplicarTema(); }
function aplicarTema() { document.body.dataset.tema = isEst() ? (store.get('tema') || '') : ''; }
async function gemasToast(n, por) { if (n > 0 && gemasOn()) toast(`+${n} gemas 💎 ${por || ''}`.trim()); }
async function abrirItem(id) {
  const i = CAM.its.find(x => x.id === id); if (!i) return;
  if (isAcud() && ['tarea', 'cuestionario'].includes(i.tipo)) return estadoItemAcud(i);
  if (i.tipo === 'tarea') return formTareaFam(i);
  if (i.tipo === 'cuestionario') return abrirCuestionario(i);
  if (i.tipo === 'juego') { jugar(i); if (isAcud()) return; const nj = await guard(() => q(db.rpc('campus_abrir', { p_item: id, p_est: propio() }))); if (nj !== undefined) { CAM.vis.add(id); gemasToast(nj, 'por jugar'); } return; }
  const w = i.url ? window.open(i.url, '_blank', 'noopener') : null;
  if (!i.url || !w) openModal(i.titulo, `${i.fecha ? `<p><strong>${i.tipo === 'clase' ? 'Fecha de la clase' : 'Fecha'}:</strong> ${fechaHoraTxt(i.fecha)}</p>` : ''}${i.texto ? `<p class="txt-cam">${textoRico(i.texto)}</p>` : ''}
    ${i.url ? `<p><a class="btn" href="${esc(i.url)}" target="_blank" rel="noopener">Abrir enlace</a></p>` : ''}<div class="modal-foot"><button class="btn ghost" type="button" onclick="closeModal()">Cerrar</button></div>`);
  if (isAcud()) return; // solo cuenta (y da gemas) cuando lo abre el estudiante
  const n = await guard(() => q(db.rpc('campus_abrir', { p_item: id, p_est: propio() })));
  if (n !== undefined) { CAM.vis.add(id); gemasToast(n, 'por abrir el recurso'); if (view === 'campus') render(); }
}
// Revisión 20 oct: el acudiente ve si la tarea o evaluación está pendiente, entregada o calificada, pero no la responde
function estadoItemAcud(i) {
  const x = CAM.ent[i.id], e = est(propio());
  const est_ = !x ? (vencido(i) ? '<span class="tag t3">Vencida sin entregar</span>' : '<span class="tag t2">Pendiente</span>') : x.oculto ? '<span class="tag ok-tag">Enviada · la nota se verá al cierre</span>' : x.estado === 'Calificada' || x.nota != null ? `Calificada: ${chip(x.nota)}` : '<span class="tag ok-tag">Entregada</span>';
  openModal(i.titulo, `${i.fecha ? `<p><strong>Fecha límite:</strong> ${fechaHoraTxt(i.fecha)}</p>` : ''}<p><strong>Estado:</strong> ${est_}</p>
    <div class="note">${i.tipo === 'cuestionario' ? 'Las evaluaciones' : 'Las tareas'} las responde ${esc(e?.nombres || 'el estudiante')} desde su propia cuenta de estudiante. Usted puede acompañarlo y ver aquí cómo va.</div>
    <div class="modal-foot"><button class="btn ghost" type="button" onclick="closeModal()">Cerrar</button></div>`);
}
function formTareaFam(i) {
  const x = CAM.ent[i.id], cal = x?.estado === 'Calificada';
  openModal(i.titulo, `${i.fecha ? `<p><strong>Fecha límite:</strong> ${fechaHoraTxt(i.fecha)}${vencido(i) && !x ? ' <span class="tag t3">Vencida: todavía puede entregarla, quedará como tardía</span>' : ''}</p>` : ''}
    ${i.texto ? `<div class="note txt-cam">${textoRico(i.texto)}</div>` : ''}${i.url ? `<p><a href="${esc(i.url)}" target="_blank" rel="noopener">Material de apoyo</a></p>` : ''}
    ${cal ? `<div class="panel"><h3>Calificación: ${chip(x.nota)}</h3>${x.comentario ? `<p><strong>Comentario del docente:</strong> ${esc(x.comentario)}</p>` : ''}<p class="muted">Entregada el ${fechaHoraTxt(x.entregado_en) || '—'}</p></div>` :
    `${x ? `<p class="ok">✓ Entregada el ${fechaHoraTxt(x.entregado_en)}. Puede corregirla mientras el docente no la califique.</p>` : ''}
    <label class="field full"><span>Su respuesta</span><textarea id="tTx" rows="6" maxlength="4000" placeholder="Escriba aquí su respuesta">${esc(x?.texto || '')}</textarea></label>
    ${fIn('tUrl', 'Enlace a su trabajo (opcional: Google Drive, foto, documento)', x?.url || '', 'maxlength="500" placeholder="https://"')}`}
    <div class="modal-foot"><button class="btn ghost" type="button" onclick="closeModal()">Cerrar</button>${cal ? '' : `<button class="btn" type="button" id="tBtn" onclick="entregarTarea('${i.id}')">${x ? 'Guardar cambios' : 'Entregar tarea'}</button>`}</div>`);
}
async function entregarTarea(id) {
  const t = vv('tTx'), u = vv('tUrl');
  if (!t && !u) return toast('Escriba su respuesta o pegue el enlace de su trabajo');
  let url = u; if (u) { url = normUrl(u); if (!url) return toast('El enlace no parece válido. Cópielo completo desde el navegador'); }
  const n = await busy('#tBtn', () => guard(() => q(db.rpc('campus_entregar', { p_item: id, p_est: propio(), p_texto: t, p_url: url }))));
  if (n === undefined) return;
  closeModal(); toast(n > 0 && gemasOn() ? `Tarea entregada. +${n} gemas 💎` : 'Tarea guardada');
  await guard(cargarCampusFam); render();
}
let quiz = null;
async function abrirCuestionario(i) {
  const d = await guard(() => q(db.rpc('campus_cuestionario', { p_item: i.id, p_est: propio() }))); if (!d) return;
  quiz = { i, d };
  const quedan = d.intentos - d.usados, cerrado = vencido(i);
  const info = `${i.texto ? `<div class="note txt-cam">${textoRico(i.texto)}</div>` : ''}<p class="muted">${pl(d.preguntas.length, 'pregunta', 'preguntas')} · ${d.intentos === 1 ? 'un intento' : d.intentos + ' intentos (queda la mejor calificación)'}${i.fecha ? ' · hasta ' + fechaHoraTxt(i.fecha) : ''}</p>`;
  if (d.usados && (quedan <= 0 || cerrado)) return openModal(i.titulo, `${info}<div class="panel"><h3>${d.oculto ? `Respuestas enviadas. La calificación se verá ${d.ver_desde ? 'desde el ' + fechaHoraTxt(d.ver_desde) : 'cuando el docente la publique'}` : `Su calificación: ${chip(d.nota)}`}</h3><p class="muted">${quedan <= 0 ? 'Ya usó todos los intentos.' : 'El cuestionario ya cerró.'}</p></div><div class="modal-foot"><button class="btn" type="button" onclick="closeModal()">Cerrar</button></div>`);
  if (cerrado) return openModal(i.titulo, `${info}<p class="empty">El cuestionario cerró el ${fechaHoraTxt(i.fecha)}.</p><div class="modal-foot"><button class="btn" type="button" onclick="closeModal()">Cerrar</button></div>`);
  if (!d.preguntas.length) return openModal(i.titulo, `${info}<p class="empty">El docente aún está preparando las preguntas.</p><div class="modal-foot"><button class="btn" type="button" onclick="closeModal()">Cerrar</button></div>`);
  openModal(i.titulo, `${info}${d.usados ? `<p>${d.oculto ? 'Ya envió un intento (la calificación se verá después del cierre).' : `Su mejor calificación hasta ahora: ${chip(d.nota)}.`} Le ${quedan === 1 ? 'queda 1 intento' : 'quedan ' + quedan + ' intentos'}.</p>` : ''}
    <ol class="quiz">${d.preguntas.map((p, k) => `<li class="qz"><p><strong>${esc(p.q)}</strong> <span class="muted">(${p.pts} ${p.pts === 1 ? 'punto' : 'puntos'})</span></p>${preguntaHTML(p, k)}</li>`).join('')}</ol>
    <div class="modal-foot"><button class="btn ghost" type="button" onclick="closeModal()">Cancelar</button><button class="btn" type="button" id="qBtn" onclick="enviarCuestionario()">Enviar respuestas</button></div>`);
}
function preguntaHTML(p, k) {
  if (p.t === 'om') return `<div class="qz-op">${p.o.map((o, j) => `<label class="chk"><input type="radio" name="qz${k}" value="${j}"> ${esc(o)}</label>`).join('')}</div>`;
  if (p.t === 'vf') return `<div class="qz-op"><label class="chk"><input type="radio" name="qz${k}" value="true"> Verdadero</label><label class="chk"><input type="radio" name="qz${k}" value="false"> Falso</label></div>`;
  if (p.t === 'corta') return `<input id="qz${k}" maxlength="200" placeholder="Escriba su respuesta" style="width:100%">`;
  return `<table class="qz-emp"><tbody>${p.izq.map((l, j) => `<tr><td>${esc(l)}</td><td><select id="qz${k}_${j}"><option value="">Elija…</option>${p.der.map(r => opt(r, r)).join('')}</select></td></tr>`).join('')}</tbody></table>`;
}
async function enviarCuestionario() {
  const ps = quiz.d.preguntas; let vacias = 0;
  const resp = ps.map((p, k) => {
    if (p.t === 'om') { const r = document.querySelector(`input[name="qz${k}"]:checked`); if (!r) vacias++; return r ? +r.value : null; }
    if (p.t === 'vf') { const r = document.querySelector(`input[name="qz${k}"]:checked`); if (!r) vacias++; return r ? r.value === 'true' : null; }
    if (p.t === 'corta') { const v = $('#qz' + k).value.trim(); if (!v) vacias++; return v || null; }
    const r = p.izq.map((_, j) => $(`#qz${k}_${j}`).value); if (r.some(x => !x)) vacias++; return r;
  });
  if (vacias && !(await confirmar(`Tiene ${vacias === 1 ? 'una pregunta' : vacias + ' preguntas'} sin responder. ¿Enviar de todas formas?`, 'Enviar'))) return;
  const r = await busy('#qBtn', () => guard(() => q(db.rpc('campus_responder', { p_item: quiz.i.id, p_est: propio(), p_resp: resp }))));
  if (!r) return;
  // Revisión 20 oct: si el docente eligió mostrar el resultado después del cierre, no se ve la nota ni las respuestas todavía
  if (r.oculto) {
    openModal(quiz.i.titulo, `<div class="cam-res"><p class="cam-nota" style="font-size:2rem">✓</p><p><strong>Sus respuestas quedaron enviadas.</strong></p>
      <p class="muted">${r.ver_desde ? `Podrá ver su calificación${r.detalle ? '' : ' y las respuestas correctas'} después del cierre: ${fechaHoraTxt(r.ver_desde)}` : 'El docente publicará los resultados.'}</p>
      ${r.gemas && gemasOn() ? `<p class="gem-win">+${r.gemas} gemas 💎 por responder</p>` : ''}${r.quedan ? `<p class="muted">Le ${r.quedan === 1 ? 'queda 1 intento' : 'quedan ' + r.quedan + ' intentos'}.</p>` : ''}</div>
      <div class="modal-foot"><button class="btn" type="button" onclick="closeModal()">Listo</button></div>`);
    await guard(cargarCampusFam); render(); return;
  }
  openModal(quiz.i.titulo, `<div class="cam-res"><div class="cam-nota">${N(r.nota)}</div><p>${r.correctas != null ? `<strong>${r.correctas} de ${r.total}</strong> preguntas correctas · ` : ''}${desem(r.nota)}</p>${r.detalle ? '' : `<p class="muted">Las respuestas correctas se verán ${quiz.i.ver_respuestas === 'nunca' ? 'cuando el docente las comente en clase' : 'después del cierre'}.</p>`}
    ${r.mejor > r.nota ? `<p class="muted">Se conserva su mejor calificación: ${N(r.mejor)}.</p>` : ''}${r.gemas && gemasOn() ? `<p class="gem-win">+${r.gemas} gemas 💎</p>` : ''}
    <ol class="qz-det">${(r.detalle || []).map((ok, k) => `<li class="${ok ? 'ok' : 'err'}">${ok ? '✓' : '✗'} ${esc(ps[k].q)}</li>`).join('')}</ol>
    ${r.quedan ? `<p class="muted">Le ${r.quedan === 1 ? 'queda 1 intento' : 'quedan ' + r.quedan + ' intentos'} para mejorar.</p>` : ''}</div>
    <div class="modal-foot"><button class="btn" type="button" onclick="closeModal()">Listo</button></div>`);
  await guard(cargarCampusFam); render();
}

// ---------- Campus del docente y directivos ----------
function vCampusStaff() {
  const gs = gruposVis().filter(campusGrado);
  if (!gs.length) return head(esc(nomCampus())) + `<div class="panel empty">${isDir() ? 'El campus está activo, pero ningún curso está en los grados habilitados. Revíselo en Parametrización › Campus y gemas.' : 'Ninguno de sus cursos tiene el campus virtual activo.'}</div>`;
  const g = grupo(sel.cg), as = asigsVis(g), a = as.find(x => x.id === sel.ca);
  const edita = isDir() || (isDoc() && S.misGrupos.includes(g.id) && (!S.misAsig[g.id] || S.misAsig[g.id].includes(sel.ca)));
  const uns = CAM.uns.filter(u => u.periodo === +sel.cp), nEst = estsDe(g.id).length;
  return head(esc(nomCampus()), 'Arme cada unidad con recursos, videos, clases en vivo, tareas y cuestionarios. Las calificaciones de tareas y cuestionarios pasan solas a Calificaciones como actividades del periodo.') +
    (S.k.campus_desde && hoy() < S.k.campus_desde ? `<div class="note">Estudiantes y familias verán ${esc(nomCampus())} desde el <strong>${fechaLarga(S.k.campus_desde)}</strong>. Mientras tanto puede ir cargando los contenidos.</div>` : '') +
    `<div class="panel"><div class="toolbar"><label class="field"><span>Curso</span><select onchange="campusSel('cg',this.value)">${gs.map(x => opt(x.id, x.nombre, sel.cg)).join('')}</select></label>
      <label class="field"><span>${g.nivel === 'preescolar' ? 'Dimensión' : 'Asignatura'}</span><select onchange="campusSel('ca',this.value)">${as.map(x => opt(x.id, x.nombre, sel.ca)).join('')}</select></label>
      <label class="field"><span>Periodo</span><select onchange="sel.cp=+this.value;render()">${perOpts(sel.cp, grupo(sel.cg))}</select></label>
      ${edita && a && sel.ctab !== 'part' && sel.ctab !== 'calif' ? `<button class="btn" type="button" style="margin-left:auto" onclick="formUnidad()">+ Nueva unidad</button>` : ''}</div>
      ${a ? cursoCabecera(g, a, edita) : ''}
      <div class="tabs" role="tablist">${[['cont', 'Contenidos'], ['part', 'Participantes'], ['calif', 'Calificador']].map(([k, l]) => `<button type="button" role="tab" aria-selected="${(sel.ctab || 'cont') === k}" onclick="campusTab('${k}')">${l}</button>`).join('')}</div>
      ${!a ? `<div class="empty">${esc(g.nombre)} todavía no tiene ${g.nivel === 'preescolar' ? 'dimensiones' : 'asignaturas'} en el plan de estudios, por eso no se pueden crear unidades.${isDir() ? ` <br><button class="btn sm" type="button" style="margin-top:8px" onclick="irPtab('plan')">Agregarlas en Parametrización</button>` : ' Pídale a la coordinación que las agregue.'}</div>` : sel.ctab === 'part' ? participantesHTML() : sel.ctab === 'calif' ? calificadorHTML(g) : uns.length ? uns.map(u => unidadStaffHTML(u, edita, nEst)).join('')
        : `<div class="empty">Aún no hay unidades en el periodo ${sel.cp}.${edita ? ' Oprima <strong>+ Nueva unidad</strong> y luego agregue sus contenidos.' : ''}</div>`}</div>
    ${edita ? `<div class="note"><strong>¿Cómo funciona?</strong> 1) Cree una unidad. 2) Agregue contenidos: recursos y videos (con su enlace), clases en vivo (enlace de Meet, Zoom o Teams), tareas y cuestionarios.
      3) Los estudiantes de ${esc(g.nombre)} los ven en su campus y ganan gemas al participar. 4) Califique las tareas en <em>Entregas</em>; los cuestionarios se califican solos.</div>` : ''}`;
}
async function campusTab(k) { sel.ctab = k; $('#view').innerHTML = '<div class="loading">Cargando…</div>'; await guard(cargarCampusStaff); render(); }
// Revisión 20 oct (como Moodle): cada curso con imagen, descripción y fechas; tarjetas para el estudiante
const COLORES_CURSO = ['#0B508B', '#1866B0', '#8E44AD', '#D35400', '#C0392B', '#16A085', '#2C3E50', '#B7950B', '#1F8A4C', '#6C3483'];
const colorCurso = id => COLORES_CURSO[[...String(id)].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7) % COLORES_CURSO.length];
function portadaCurso(a, c, chica) {
  return c?.imagen ? `<img class="curso-img${chica ? ' chica' : ''}" src="${imgSrc(c.imagen)}" alt="">` : `<div class="curso-img${chica ? ' chica' : ''} sin" style="background:${colorCurso(a.id)}"><span>${esc(a.nombre.split(' ').filter(w => w.length > 2).slice(0, 2).map(w => w[0]).join('').toUpperCase() || a.nombre[0])}</span></div>`;
}
function cursoCabecera(g, a, edita) {
  const c = CAM.curso;
  return `<div class="curso-cab">${portadaCurso(a, c, true)}<div><strong>${esc(a.nombre)} · ${esc(g.nombre)}</strong>${c?.descripcion ? `<br><span class="muted">${esc(c.descripcion)}</span>` : ''}
    ${c?.inicio || c?.fin ? `<br><span class="muted">${c.inicio ? 'Inicia ' + fechaLarga(c.inicio) : ''}${c.inicio && c.fin ? ' · ' : ''}${c.fin ? 'Termina ' + fechaLarga(c.fin) : ''}</span>` : ''}</div>
    ${edita ? `<div class="toolbar" style="margin-left:auto"><button class="btn ghost sm" type="button" onclick="formCurso()">Configurar curso</button><button class="btn ghost sm" type="button" onclick="reiniciarCurso()">Reiniciar curso</button></div>` : ''}</div>`;
}
function formCurso() {
  const c = CAM.curso || {}, a = S.asigs.find(x => x.id === sel.ca);
  openModal(`Configurar ${a?.nombre || 'curso'}`, `<p class="muted">La imagen aparece en la tarjeta del curso que ven los estudiantes. Se guarda liviana (no suba videos).</p>
    <div class="formgrid"><label class="field"><span>Imagen del curso</span>${c.imagen ? `<img class="prod-prev" id="cuPrev" src="${imgSrc(c.imagen)}" alt="">` : ''}<input type="file" id="cuImg" accept="image/*" onchange="previaImg(this,'cuPrev')"></label>
    ${fIn('cuIni', 'Fecha de inicio (opcional)', c.inicio || '', 'type="date"')}${fIn('cuFin', 'Fecha de terminación (opcional)', c.fin || '', 'type="date"')}</div>
    ${fTa('cuDes', 'Descripción para los estudiantes (opcional)', c.descripcion || '', 'De qué se trata el curso, cómo se evalúa…')}
    ${c.imagen ? '<label class="chk"><input type="checkbox" id="cuSin"> Quitar la imagen</label>' : ''}
    <div class="modal-foot"><button class="btn ghost" type="button" onclick="closeModal()">Cancelar</button><button class="btn" type="button" id="cuBtn" onclick="guardarCurso()">Guardar</button></div>`);
}
async function guardarCurso() {
  const d = { grupo_id: sel.cg, asignatura_id: sel.ca, colegio_id: ctx.colegio_id, descripcion: vv('cuDes') || null, inicio: vv('cuIni') || null, fin: vv('cuFin') || null, actualizado_en: new Date().toISOString() };
  if (d.inicio && d.fin && d.fin < d.inicio) return toast('La fecha de terminación debe ser posterior a la de inicio');
  const f = $('#cuImg').files[0];
  const r = await busy('#cuBtn', () => guard(async () => {
    if (f) d.imagen = await leerImagen(f, 800); else if ($('#cuSin')?.checked) d.imagen = null; else if (CAM.curso?.imagen) d.imagen = CAM.curso.imagen;
    return q(db.from('campus_cursos').upsert(d, { onConflict: 'grupo_id,asignatura_id' }).select().single());
  }, 'Curso guardado'));
  if (r) { CAM.curso = r; closeModal(); render(); }
}
async function reiniciarCurso() {
  const a = S.asigs.find(x => x.id === sel.ca), g = grupo(sel.cg);
  if (!await confirmarEscribiendo(`Reiniciar ${a?.nombre} de ${g?.nombre}: se borran las entregas, respuestas y registros de quién abrió cada contenido, para empezar un año nuevo. Se CONSERVAN todas las unidades, lecturas, enlaces, videos y cuestionarios con sus preguntas. Las calificaciones que ya pasaron a Calificaciones no se tocan.`, 'reiniciar', 'Reiniciar curso')) return;
  const r = await guard(() => q(db.rpc('campus_reiniciar', { p_grupo: sel.cg, p_asig: sel.ca })));
  if (r) { toast(`Curso reiniciado: ${r.entregas} entregas y ${r.vistos} registros borrados. Los contenidos quedaron intactos`); await guard(cargarCampusStaff); render(); }
}
async function copiarUnidad(uid) {
  const u = CAM.uns.find(x => x.id === uid), gs = gruposVis().filter(g => campusGrado(g) && asigsDe(g).length);
  if (!gs.length) return toast('No hay cursos con el campus activo y plan de estudios');
  const g0 = gs.find(g => g.id !== sel.cg && asigsDe(g).some(a => a.id === sel.ca)) || grupo(sel.cg);
  openModal('Copiar unidad', `<p>Se copia "${esc(u.titulo)}" con sus contenidos, juegos y las preguntas de sus cuestionarios (sin entregas). Puede copiarla a otro curso, a otra asignatura o a otro periodo. Después revise las fechas.</p>
    <div class="formgrid"><label class="field"><span>Curso</span><select id="cpG" onchange="cpAsigs()">${gs.map(g => opt(g.id, g.nombre, g0.id)).join('')}</select></label>
      <label class="field"><span>Asignatura o dimensión</span><select id="cpA"></select></label><label class="field"><span>Periodo</span><select id="cpP">${perOpts(sel.cp, grupo(sel.cg))}</select></label></div>
    <div class="modal-foot"><button class="btn ghost" type="button" onclick="closeModal()">Cancelar</button><button class="btn" type="button" id="cpBtn" onclick="hacerCopiaUnidad('${uid}')">Copiar</button></div>`); cpAsigs();
}
function cpAsigs() { const g = grupo(vv('cpG')), as = g ? asigsDe(g) : [], el = $('#cpA'); if (el) el.innerHTML = as.map(a => opt(a.id, a.nombre, as.some(x => x.id === sel.ca) ? sel.ca : as[0]?.id)).join(''); }
async function hacerCopiaUnidad(uid) {
  if (!vv('cpA')) return toast('Ese curso no tiene asignaturas en el plan de estudios');
  const mismo = vv('cpG') === sel.cg && vv('cpA') === sel.ca;
  const r = await busy('#cpBtn', () => guard(() => q(db.rpc('campus_copiar_unidad', { p_unidad: uid, p_grupo: vv('cpG'), p_periodo: +vv('cpP'), p_asig: vv('cpA') })), 'Unidad copiada. Revise las fechas de tareas y cuestionarios'));
  if (!r) return; closeModal(); if (mismo) { await guard(cargarCampusStaff); render(); }
}
function participantesHTML() {
  const l = CAM.part || [];
  if (!l.length) return '<p class="empty">Este curso no tiene estudiantes activos.</p>';
  return `<p class="muted">Último acceso de cada estudiante y de su acudiente, y su actividad en esta asignatura. Sirve cuando alguien dice "no me funciona el campus": aquí se ve si ha entrado.</p>
    <div class="tbl"><table><thead><tr><th>Estudiante</th><th>Último acceso del estudiante</th><th>Último acceso del acudiente</th><th>Contenidos abiertos</th><th>Entregas</th><th>Última entrega</th></tr></thead><tbody>
    ${l.map(x => `<tr><td><strong>${esc(x.nombre)}</strong></td><td>${x.cuenta_est ? haceCuanto(x.acceso_est) : '<span class="muted">Sin cuenta de estudiante</span>'}</td><td>${haceCuanto(x.acceso_acu)}</td><td class="num">${x.vistos}</td><td class="num">${x.entregas}</td><td>${x.ultima_entrega ? fechaHoraTxt(x.ultima_entrega) : '—'}</td></tr>`).join('')}</tbody></table></div>`;
}
function calificadorHTML(g) {
  const its = CAM.its.filter(i => ['tarea', 'cuestionario'].includes(i.tipo)).sort((a, b) => (CAM.uns.findIndex(u => u.id === a.unidad_id) - CAM.uns.findIndex(u => u.id === b.unidad_id)) || a.orden - b.orden);
  if (!its.length) return '<p class="empty">Aún no hay tareas ni cuestionarios en este curso.</p>';
  const es = estsDe(g.id), m = {}; (CAM.notas || []).forEach(x => { m[x.item_id + '|' + x.estudiante_id] = x; });
  return `<p class="muted">Todas las tareas y cuestionarios del curso (todos los periodos). El promedio es simple, de 0 a 100, como en Calificaciones.</p>
    <div class="tbl"><table class="calificador"><thead><tr><th>Estudiante</th>${its.map(i => `<th title="${esc(i.titulo)}">${TIPO_IT[i.tipo][0]} ${esc(i.titulo.length > 22 ? i.titulo.slice(0, 22) + '…' : i.titulo)}<br><span class="muted">P${CAM.uns.find(u => u.id === i.unidad_id)?.periodo || ''}</span></th>`).join('')}<th>Promedio</th></tr></thead><tbody>
    ${es.map(e => { const vs = its.map(i => m[i.id + '|' + e.id]); const nums = vs.filter(x => x?.nota != null).map(x => +x.nota);
      return `<tr><td><strong>${esc(e.apellidos)}</strong> ${esc(e.nombres)}</td>${vs.map(x => `<td class="num">${x ? (x.nota != null ? chip(x.nota) : '<span class="muted">Entregada</span>') : '—'}</td>`).join('')}<td class="num">${nums.length ? chip(Math.round(nums.reduce((s, v) => s + v, 0) / nums.length)) : '—'}</td></tr>`; }).join('')}
    </tbody></table></div>`;
}
function unidadStaffHTML(u, edita, nEst) {
  const its = CAM.its.filter(i => i.unidad_id === u.id);
  return `<section class="cam-unidad">${u.banner ? `<img class="banner-u" src="${imgSrc(u.banner)}" alt="">` : ''}<div class="cam-uh"><h3>${esc(u.titulo)} ${u.visible ? '' : '<span class="tag">Oculta para los estudiantes</span>'}</h3>
    ${edita ? `<div class="toolbar"><button class="btn sm" type="button" onclick="elegirTipo('${u.id}')">+ Agregar contenido</button><button class="btn ghost sm" type="button" onclick="formUnidad('${u.id}')">Editar unidad</button><button class="btn ghost sm" type="button" onclick="copiarUnidad('${u.id}')">Copiar</button></div>` : ''}</div>
    ${u.descripcion ? `<p class="muted txt-cam">${textoRico(u.descripcion)}</p>` : ''}
    ${its.length ? `<ul class="list cam-list">${its.map(i => { const [ico, tl] = TIPO_IT[i.tipo], c = CAM.cnt[i.id] || { ent: 0, cal: 0, vis: 0 };
      const cuenta = i.tipo === 'tarea' ? `Entregas: ${c.ent} de ${nEst} · Calificadas: ${c.cal}` : i.tipo === 'cuestionario' ? `${pl(i.n_preg, 'pregunta', 'preguntas')} · Respondieron: ${c.ent} de ${nEst} · Los estudiantes ven su nota: ${({ cierre: 'después del cierre', intento: 'al terminar', nunca: 'nunca' })[i.ver_nota || 'cierre']}` : `Lo abrieron: ${c.vis} de ${nEst}${i.tipo === 'clase' && !i.url ? ' · <span class="err" style="font-weight:400">Falta el enlace de la clase</span>' : ''}`;
      return `<li class="cam-it${colorIt(i)}"><span class="cam-ico" aria-hidden="true">${ico}</span><div class="cam-tx"><strong>${esc(i.titulo)}</strong> ${i.visible ? '' : '<span class="tag">Oculto</span>'} ${i.calificable ? '<span class="tag piar">Cuenta para calificaciones</span>' : ''}
        <br><span class="muted">${tl}${i.fecha ? ' · ' + (i.tipo === 'clase' ? 'Clase: ' : 'Hasta: ') + fechaHoraTxt(i.fecha) : ''} · ${cuenta}</span>${i.tipo === 'cuestionario' && !i.n_preg ? '<br><span class="err" style="font-weight:400">Sin preguntas: los estudiantes aún no pueden responder.</span>' : ''}</div>
        <div class="cam-ac">${i.tipo === 'cuestionario' && edita ? `<button class="btn sm" type="button" onclick="editorPreguntas('${i.id}')">Preguntas</button>` : ''}
          ${['tarea', 'cuestionario'].includes(i.tipo) ? `<button class="btn ${i.tipo === 'tarea' ? 'sm' : 'ghost sm'}" type="button" onclick="verEntregas('${i.id}')">${i.tipo === 'tarea' ? 'Entregas' : 'Resultados'}</button>` : ''}
          ${i.url && !['tarea', 'cuestionario', 'juego'].includes(i.tipo) ? `<a class="btn ghost sm" href="${esc(i.url)}" target="_blank" rel="noopener">Abrir</a>` : ''}${i.tipo === 'juego' ? `<button class="btn ghost sm" type="button" onclick="jugarId('${i.id}')">▶ Jugar</button>` : ''}
          ${edita ? `<button class="btn ghost sm" type="button" onclick="formItem('${u.id}','${i.tipo}','${i.id}')">Editar</button>` : ''}</div></li>`; }).join('')}</ul>`
      : '<p class="muted">Sin contenidos todavía.</p>'}</section>`;
}
// v0.44.2: textos del campus con enlaces que se abren con un clic e imágenes de internet (pegue la dirección de la imagen en una línea)
const RX_URL = /https?:\/\/[^\s<>"']+/g, RX_IMG = /^https?:\/\/\S+\.(?:png|jpe?g|gif|webp|svg)(?:\?\S*)?$|^https:\/\/(?:[a-z0-9-]+\.)*(?:googleusercontent|gstatic|fbcdn|twimg|pinimg|staticflickr)\.[a-z.]+\/\S+$/i;
function textoRico(t) {
  return String(t || '').split('\n').map(l => { const x = l.trim();
    if (RX_IMG.test(x)) return `<img class="img-cam" src="${esc(x)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.replaceWith(Object.assign(document.createElement('a'),{href:this.src,target:'_blank',rel:'noopener',textContent:'Ver imagen'}))">`;
    let o = '', k = 0; for (const m of l.matchAll(RX_URL)) { const u = m[0].replace(/[.,;:)]+$/, ''); o += esc(l.slice(k, m.index)) + `<a href="${esc(u)}" target="_blank" rel="noopener">${esc(u.length > 60 ? u.slice(0, 57) + '…' : u)}</a>`; k = m.index + u.length; }
    return o + esc(l.slice(k)); }).join('<br>');
}
// pegar una imagen (copiada de internet o una captura) en la ventana de la unidad la pone como imagen de encabezado
document.addEventListener('paste', e => {
  const inp = $('#uBan'); if (!inp || $('#modal').hidden) return;
  const f = [...(e.clipboardData?.files || [])].find(x => x.type.startsWith('image/')); if (!f) return;
  e.preventDefault(); const dt = new DataTransfer(); dt.items.add(f); inp.files = dt.files; previaImg(inp, 'uPrev'); toast('Imagen pegada como encabezado de la unidad');
});
function formUnidad(id) {
  const n = CAM.uns.filter(x => x.periodo === +sel.cp).length + 1;
  const u = id ? CAM.uns.find(x => x.id === id) : { titulo: '', descripcion: '', visible: true };
  // Revisión 20 oct: el número de la unidad va aparte y el campo del título queda vacío y señalado, para que se entienda qué escribir
  openModal(id ? 'Editar unidad' : `Nueva unidad (Unidad ${n})`, `<div class="formgrid"><label class="field full"><span>Título de la unidad ${id ? '' : `<span class="muted">(quedará "Unidad ${n}: …")</span>`}</span><input id="uTit" value="${esc(u.titulo)}" maxlength="110" placeholder="Ej.: Los seres vivos y su entorno" data-pref="${id ? '' : `Unidad ${n}: `}"></label></div>
    ${fTa('uDes', 'Descripción (opcional)', u.descripcion, 'Qué se trabajará en esta unidad')}
    <label class="field full"><span>Imagen de encabezado (banner) de la unidad, opcional. Se guarda liviana</span>${u.banner ? `<img class="banner-u" id="uPrev" src="${imgSrc(u.banner)}" alt="">` : ''}<input type="file" id="uBan" accept="image/*" onchange="previaImg(this,'uPrev')"><small class="muted">También puede copiar una imagen (clic derecho › Copiar imagen) y pegarla aquí con Ctrl+V. Para mostrar más imágenes o enlaces, pegue su dirección en la descripción, cada una en su propia línea.</small></label>
    ${u.banner ? '<label class="chk"><input type="checkbox" id="uSinBan"> Quitar la imagen</label><br>' : ''}
    <label class="chk"><input type="checkbox" id="uVis" ${u.visible ? 'checked' : ''}> Visible para los estudiantes</label>
    <p class="muted">La unidad queda en el periodo ${sel.cp} de ${esc(S.asigs.find(a => a.id === sel.ca)?.nombre || '')}, ${esc(grupo(sel.cg)?.nombre || '')}.</p>
    <div class="modal-foot">${id ? `<button class="btn ghost" type="button" onclick="borrarUnidad('${id}')">Borrar unidad</button>` : ''}<button class="btn ghost" type="button" onclick="closeModal()">Cancelar</button><button class="btn" type="button" id="uBtn" onclick="guardarUnidad('${id || ''}')">Guardar</button></div>`);
}
async function guardarUnidad(id) {
  if (!id && !sel.ca) return toast('Primero escoja la asignatura o dimensión del curso');
  if (vv('uDes').length > 1000) return toast(`La descripción es muy larga (${vv('uDes').length} letras; máximo 1.000). Ponga el resto como un contenido «Recurso o lectura» dentro de la unidad`);
  const t = vv('uTit').replace(/^Unidad \d+:\s*/i, '');
  if (t.length < 3) { $('#uTit').closest('.field').classList.add('falta'); $('#uTit').focus(); return toast('Escriba el título de la unidad (por ejemplo: Los seres vivos)'); }
  const d = { titulo: ($('#uTit').dataset.pref || (vv('uTit').match(/^Unidad \d+:\s*/i)?.[0] ?? '')) + t, descripcion: vv('uDes') || null, visible: $('#uVis').checked };
  const fb = $('#uBan')?.files[0];
  if (fb) d.banner = await guard(() => leerImagen(fb, 1200)); else if ($('#uSinBan')?.checked) d.banner = null;
  const r = await busy('#uBtn', () => guard(() => id ? uno(db.from('campus_unidades').update(d).eq('id', id).select().single())
    : q(db.from('campus_unidades').insert({ ...d, grupo_id: sel.cg, asignatura_id: sel.ca, periodo: +sel.cp, colegio_id: ctx.colegio_id, anio: S.k.anio, orden: CAM.uns.length + 1 }).select().single()), id ? 'Unidad guardada' : 'Unidad creada. Ahora agregue sus contenidos'));
  if (!r) return; closeModal(); await guard(cargarCampusStaff); render();
}
async function borrarUnidad(id) {
  const n = CAM.its.filter(i => i.unidad_id === id).length;
  if (!(await confirmar(n ? `La unidad tiene ${n} contenidos. Se borrarán con sus entregas y las calificaciones que pasaron a Calificaciones. ¿Borrar la unidad?` : '¿Borrar la unidad?', 'Sí, borrar'))) return;
  if (await guard(() => q(db.from('campus_unidades').delete().eq('id', id)), 'Unidad borrada') !== undefined) { closeModal(); await guard(cargarCampusStaff); render(); }
}
/* =====================================================================
   v0.44.0 · Juegos en el campus: memoria, sopa de letras, laberinto,
   adivina la palabra, ordena las letras y actividades de Wordwall.
   La dificultad sale sola de la edad del curso (el docente puede cambiarla).
   ===================================================================== */
const JUEGOS = {
  memoria: ['🃏', 'Memoria (parejas)', 'Una pareja por línea, separada con =. Ejemplos: perro = dog · 2 + 2 = 4 · 🐶 = perro. Si escribe una sola palabra, la pareja es la misma palabra.'],
  sopa: ['🔤', 'Sopa de letras', 'Una palabra por línea. Ejemplo: GATO. Las tildes y los espacios se quitan solos.'],
  adivina: ['🔡', 'Adivina la palabra', 'Una palabra por línea y, si quiere, su pista después de =. Ejemplo: ELEFANTE = Animal con trompa.'],
  ordenar: ['🔀', 'Ordena las letras', 'Una palabra por línea y, si quiere, su pista después de =. Ejemplo: MARIPOSA = Insecto con alas de colores.'],
  laberinto: ['🌀', 'Laberinto', 'No necesita palabras. Si quiere, escriba en la descripción el mensaje que verá al llegar a la meta.'],
  wordwall: ['🧩', 'Actividad de Wordwall', 'En Wordwall abra su actividad › Compartir › «Insertar» y pegue aquí ese código (o el enlace de la actividad).'],
};
const NIVELES_J = [['', 'Según la edad del curso (recomendado)'], ['1', 'Muy fácil (preescolar)'], ['2', 'Fácil (1.º y 2.º)'], ['3', 'Medio (3.º a 5.º)'], ['4', 'Difícil (6.º en adelante)']];
const NIVEL_TXT = ['', 'muy fácil', 'fácil', 'medio', 'difícil'];
const nivelGrado = gr => { const x = +(gr ?? 3); return x <= 0 ? 1 : x <= 2 ? 2 : x <= 5 ? 3 : 4; };
const barajarJ = a => { const b = [...a]; for (let k = b.length - 1; k > 0; k--) { const j = Math.floor(Math.random() * (k + 1)); [b[k], b[j]] = [b[j], b[k]]; } return b; };
// v0.44.1: la pareja se separa con =, :, →, | o un guion con espacios (perro = dog · perro: dog · perro - dog)
const lineasJ = t => String(t || '').split(/\n/).map(x => x.trim()).filter(Boolean).slice(0, 40).map(x => { const m = x.match(/^(.*?)\s*(?:=|→|->|\||:|\s[-–]\s)\s*(.*)$/); return m ? [m[1].trim(), m[2].trim()] : [x, '']; }).filter(x => x[0]);
const letrasJ = w => String(w || '').toUpperCase().normalize('NFD').replace(/Ñ/g, 'Ñ').replace(/[̀-ͯ]/g, '').replace(/[^A-ZÑ]/g, '');
const wwSrc = s => { const m = String(s || '').match(/https:\/\/(?:www\.)?wordwall\.net\/[^\s"'<>]*embed\/[^\s"'<>]+/i); return m ? m[0].replace(/&amp;/g, '&') : null; };
const wwLink = s => { const m = String(s || '').match(/https:\/\/(?:www\.)?wordwall\.net\/[^\s"'<>]+/i); return m ? m[0].replace(/&amp;/g, '&') : null; };
function nivelDeItem(i) {
  const u = CAM.uns.find(x => x.id === i.unidad_id), g = grupo(u?.grupo_id) || grupo(est(propio())?.grupo_id);
  return +(i.juego?.nivel) || nivelGrado(g?.grado);
}

// Formulario del docente
function formJuego(uid, id) {
  const i = id ? CAM.its.find(x => x.id === id) : { titulo: '', texto: '', url: '', visible: true, juego: { clase: 'memoria', items: [], nivel: '' } };
  const j = i.juego || { clase: i.url ? 'wordwall' : 'memoria', items: [] }, u = CAM.uns.find(x => x.id === uid), g = grupo(u?.grupo_id);
  const txt = j.clase === 'wordwall' ? (i.url || '') : (j.items || []).map(([a, b]) => b ? `${a} = ${b}` : a).join('\n');
  openModal(`🎮 ${id ? 'Editar' : 'Nuevo'} juego`, `<div class="formgrid">
      <label class="field full"><span>Tipo de juego</span><select id="jCla" onchange="ayudaJuego()">${Object.entries(JUEGOS).map(([k, [ic, l]]) => opt(k, `${ic} ${l}`, j.clase)).join('')}</select></label>
      ${fIn('iTit', 'Título', i.titulo, 'maxlength="120" placeholder="Ejemplo: Animales de la granja"')}
      <label class="field"><span>Dificultad</span><select id="jNiv">${NIVELES_J.map(([v, l]) => opt(v, l, String(j.nivel || ''))).join('')}</select></label></div>
    <p class="muted" id="jNivTxt">Este curso (${esc(g?.nombre || '')}) juega en nivel <strong>${NIVEL_TXT[nivelGrado(g?.grado)]}</strong> si deja «Según la edad del curso».</p>
    <label class="field full"><span id="jLbl">Palabras</span><textarea id="jTxt" rows="7" maxlength="3500" oninput="verJuego()">${esc(txt)}</textarea></label>
    <p class="muted" id="jAyu"></p><div class="note" id="jVer" hidden></div>
    ${fTa('iTxt', 'Instrucciones para el estudiante (opcional)', i.texto, '')}
    <label class="chk"><input type="checkbox" id="iVis" ${i.visible ? 'checked' : ''}> Visible para los estudiantes</label>
    <div class="modal-foot">${id ? `<button class="btn ghost" type="button" onclick="borrarItem('${id}')">Borrar</button>` : ''}<button class="btn ghost" type="button" onclick="probarJuego('${uid}')">▶ Probar</button><button class="btn ghost" type="button" onclick="closeModal()">Cancelar</button><button class="btn" type="button" id="iBtn" onclick="guardarJuego('${uid}','${id || ''}')">Guardar</button></div>`);
  ayudaJuego();
}
function ayudaJuego() {
  const c = $('#jCla')?.value; if (!c) return;
  $('#jAyu').textContent = JUEGOS[c][2];
  $('#jLbl').textContent = c === 'wordwall' ? 'Código para insertar o enlace de Wordwall' : c === 'memoria' ? 'Parejas (una por línea)' : c === 'laberinto' ? 'No hace falta escribir nada aquí' : 'Palabras (una por línea)';
  $('#jTxt').disabled = c === 'laberinto';
  $('#jNiv').closest('.field').style.display = c === 'wordwall' ? 'none' : '';
  verJuego();
}
// Muestra al docente cómo quedaron las parejas o palabras mientras escribe (evita errores al digitar)
function verJuego() {
  const c = $('#jCla')?.value, el = $('#jVer'); if (!el) return;
  if (!['memoria', 'sopa', 'adivina', 'ordenar'].includes(c)) { el.hidden = true; return; }
  const it = lineasJ(vv('jTxt')); el.hidden = !it.length;
  if (c === 'memoria') {
    const solas = it.filter(([, b]) => !b).length;
    el.innerHTML = `<strong>${it.length} pareja${it.length === 1 ? '' : 's'}:</strong> ${it.map(([a, b]) => `${esc(a)} ↔ ${esc(b || a)}`).join(' · ')}${solas ? `<br><span class="err" style="font-weight:400">${solas === 1 ? 'Una línea no tiene' : solas + ' líneas no tienen'} pareja: esa carta se empareja con una carta igual. Para dos cartas distintas escriba las dos en la misma línea con =, por ejemplo: perro = dog</span>` : ''}`;
  } else el.innerHTML = `<strong>${it.length} palabra${it.length === 1 ? '' : 's'}:</strong> ${it.map(([a, b]) => esc(letrasJ(a)) + (b ? ` <span class="muted">(${esc(b)})</span>` : '')).join(' · ')}`;
}
function leerJuego() {
  const clase = $('#jCla').value, raw = vv('jTxt'), d = { titulo: vv('iTit'), texto: vv('iTxt') || null, visible: $('#iVis').checked, url: null, juego: { clase, nivel: $('#jNiv').value || '', items: [] } };
  if (d.titulo.length < 3) return [null, 'Escriba el título del juego'];
  if (clase === 'wordwall') {
    const s = wwSrc(raw) || wwLink(raw);
    if (!s) return [null, 'Pegue el código «Insertar» o el enlace de la actividad de Wordwall (empieza por https://wordwall.net)'];
    if (s.length > 500) return [null, 'Ese enlace es demasiado largo. Copie el código «Insertar» de Wordwall'];
    d.url = s; d.juego.items = []; return [d];
  }
  if (clase !== 'laberinto') {
    let it = lineasJ(raw).map(([a, b]) => [a.slice(0, 40), b.slice(0, 80)]);
    if (clase === 'sopa' || clase === 'adivina' || clase === 'ordenar') it = it.filter(([a]) => letrasJ(a).length >= 2);
    const min = clase === 'memoria' ? 2 : 1;
    if (it.length < min) return [null, clase === 'memoria' ? 'Escriba al menos 2 parejas, una por línea' : 'Escriba al menos una palabra (de 2 letras o más)'];
    d.juego.items = it;
  }
  return [d];
}
async function guardarJuego(uid, id) {
  const [d, err] = leerJuego(); if (!d) return toast(err);
  const r = await busy('#iBtn', () => guard(() => id ? uno(db.from('campus_items').update(d).eq('id', id).select().single())
    : q(db.from('campus_items').insert({ ...d, unidad_id: uid, tipo: 'juego', colegio_id: ctx.colegio_id, orden: CAM.its.filter(x => x.unidad_id === uid).length + 1 }).select().single()), 'Juego guardado'));
  if (!r) return; closeModal(); await guard(cargarCampusStaff); S.loadedG.delete(sel.cg); render();
}
function probarJuego(uid) {
  const [d, err] = leerJuego(); if (!d) return toast(err);
  const vista = $('#mb').innerHTML, t = $('#mt').textContent, vals = [...$('#mb').querySelectorAll('input,select,textarea')].map(x => [x.id, x.type === 'checkbox' ? x.checked : x.value]);
  window._volverJuego = () => { $('#mt').textContent = t; $('#mb').innerHTML = vista; vals.forEach(([k, v]) => { const x = $('#' + k); if (x) x.type === 'checkbox' ? (x.checked = v) : (x.value = v); }); ayudaJuego(); };
  jugar({ ...d, unidad_id: uid, tipo: 'juego' }, true);
}

// Abrir el juego (estudiante, acudiente o docente)
function jugar(i, prueba) {
  const j = i.juego || {}, clase = j.clase || (i.url ? 'wordwall' : 'memoria');
  const pie = prueba ? '<button class="btn" type="button" onclick="_volverJuego()">← Volver al formulario</button>' : '<button class="btn ghost" type="button" onclick="closeModal()">Cerrar</button>';
  if (clase === 'wordwall') {
    const src = wwSrc(i.url);
    if (!src) { window.open(i.url, '_blank', 'noopener'); return openModal(i.titulo, `<p>La actividad se abrió en otra pestaña.</p><p><a class="btn" href="${esc(i.url)}" target="_blank" rel="noopener">Abrir la actividad</a></p><div class="modal-foot">${pie}</div>`); }
    return openModal(i.titulo, `${i.texto ? `<p class="muted" style="white-space:pre-wrap">${esc(i.texto)}</p>` : ''}<div class="jg-ww"><iframe src="${esc(src)}" title="${esc(i.titulo)}" allowfullscreen loading="lazy" referrerpolicy="strict-origin-when-cross-origin"></iframe></div><div class="modal-foot">${pie}</div>`);
  }
  const nv = nivelDeItem(i);
  openModal(`${JUEGOS[clase][0]} ${i.titulo}`, `${i.texto && clase !== 'laberinto' ? `<p class="muted" style="white-space:pre-wrap">${esc(i.texto)}</p>` : ''}<div class="juego" id="jg"></div><div class="modal-foot">${pie}</div>`);
  const el = $('#jg'), ini = () => ({ memoria: jMemoria, sopa: jSopa, adivina: jAdivina, ordenar: jOrdenar, laberinto: jLaberinto }[clase] || jMemoria)(el, j, nv, i, ini);
  ini();
}
function finJuego(el, msg, otraVez) {
  const d = document.createElement('div'); d.className = 'jg-fin';
  d.innerHTML = `<div class="jg-conf" aria-hidden="true">🎉⭐🎉</div><p><strong>${esc(msg)}</strong></p><button class="btn" type="button">Jugar otra vez</button>`;
  d.querySelector('button').onclick = otraVez; el.appendChild(d);
}

// 1) Memoria
function jMemoria(el, j, nv, i, otra) {
  const pares = barajarJ((j.items || []).map(([a, b]) => [a, b || a])).slice(0, [0, 4, 6, 8, 10][nv]);
  const cartas = barajarJ(pares.flatMap((p, k) => [{ k, t: p[0] }, { k, t: p[1] }]));
  let ab = [], hechas = 0, intentos = 0, bloq = false;
  el.innerHTML = `<p class="jg-info">Encuentre las parejas · Intentos: <b>0</b></p><div class="jg-mem" style="--c:${cartas.length <= 8 ? 4 : cartas.length <= 12 ? 4 : 5}"></div>`;
  const tab = el.querySelector('.jg-mem'), cont = el.querySelector('.jg-info b');
  cartas.forEach((c, n) => {
    const b = document.createElement('button'); b.type = 'button'; b.className = 'jg-carta'; b.innerHTML = `<span>${esc(c.t)}</span>`; b.setAttribute('aria-label', 'Carta ' + (n + 1));
    b.onclick = () => {
      if (bloq || b.classList.contains('vista') || b.classList.contains('ok')) return;
      b.classList.add('vista'); ab.push([b, c]);
      if (ab.length < 2) return;
      intentos++; cont.textContent = intentos; const [[b1, c1], [b2, c2]] = ab; ab = [];
      if (c1.k === c2.k) { b1.classList.add('ok'); b2.classList.add('ok'); if (++hechas === pares.length) finJuego(el, `¡Muy bien! Encontró todas las parejas en ${intentos} intentos.`, otra); }
      else { bloq = true; setTimeout(() => { b1.classList.remove('vista'); b2.classList.remove('vista'); bloq = false; }, 900); }
    };
    tab.appendChild(b);
  });
}

// 2) Sopa de letras
function jSopa(el, j, nv, i, otra) {
  const n = [0, 7, 9, 11, 13][nv], DIRS = [[[0, 1]], [[0, 1], [1, 0]], [[0, 1], [1, 0], [1, 1]], [[0, 1], [1, 0], [1, 1], [-1, 1], [0, -1], [-1, 0]]][nv - 1];
  const pal = barajarJ([...new Set((j.items || []).map(([a]) => letrasJ(a)).filter(w => w.length >= 2 && w.length <= n))]).slice(0, [0, 4, 6, 8, 10][nv]);
  const G = Array.from({ length: n }, () => Array(n).fill('')), puestas = [];
  for (const w of pal) {
    for (let t = 0; t < 300; t++) {
      const [dr, dc] = DIRS[Math.floor(Math.random() * DIRS.length)], r0 = Math.floor(Math.random() * n), c0 = Math.floor(Math.random() * n);
      const re = r0 + dr * (w.length - 1), ce = c0 + dc * (w.length - 1);
      if (re < 0 || re >= n || ce < 0 || ce >= n) continue;
      let ok = true; for (let k = 0; k < w.length; k++) { const v = G[r0 + dr * k][c0 + dc * k]; if (v && v !== w[k]) { ok = false; break; } }
      if (!ok) continue;
      for (let k = 0; k < w.length; k++) G[r0 + dr * k][c0 + dc * k] = w[k];
      puestas.push(w); break;
    }
  }
  const ABC = 'ABCDEFGHIJKLMNÑOPQRSTUVWXYZ';
  G.forEach(f => f.forEach((v, c) => { if (!v) f[c] = ABC[Math.floor(Math.random() * ABC.length)]; }));
  const hall = new Set(); let ini = null;
  el.innerHTML = `<p class="jg-info">Toque la primera letra y luego la última de cada palabra.</p><div class="jg-sopa-w"><div class="jg-sopa" style="--n:${n}"></div><ul class="jg-pal">${puestas.map(w => `<li data-w="${w}">${w}</li>`).join('')}</ul></div>`;
  const tab = el.querySelector('.jg-sopa'), cel = [];
  G.forEach((f, r) => f.forEach((v, c) => {
    const b = document.createElement('button'); b.type = 'button'; b.className = 'jg-l'; b.textContent = v; cel.push(b);
    b.onclick = () => {
      if (!ini) { ini = [r, c]; b.classList.add('sel'); return; }
      const [r0, c0] = ini; cel[r0 * n + c0].classList.remove('sel'); ini = null;
      const dr = Math.sign(r - r0), dc = Math.sign(c - c0), len = Math.max(Math.abs(r - r0), Math.abs(c - c0)) + 1;
      if (!(r0 === r || c0 === c || Math.abs(r - r0) === Math.abs(c - c0)) || len < 2) return;
      let s = '', idx = []; for (let k = 0; k < len; k++) { s += G[r0 + dr * k][c0 + dc * k]; idx.push((r0 + dr * k) * n + c0 + dc * k); }
      const w = puestas.find(p => !hall.has(p) && (p === s || p === [...s].reverse().join('')));
      if (!w) { idx.forEach(x => cel[x].classList.add('mal')); setTimeout(() => idx.forEach(x => cel[x].classList.remove('mal')), 500); return; }
      hall.add(w); idx.forEach(x => cel[x].classList.add('ok')); el.querySelector(`[data-w="${w}"]`).classList.add('ok');
      if (hall.size === puestas.length) finJuego(el, '¡Excelente! Encontró todas las palabras.', otra);
    };
    tab.appendChild(b);
  }));
}

// 3) Adivina la palabra (sin dibujos de ahorcado: solo vidas con corazones)
function jAdivina(el, j, nv, i, otra) {
  const lista = barajarJ((j.items || []).map(([a, b]) => [letrasJ(a), b]).filter(([w]) => w.length >= 2)).slice(0, 5);
  let p = 0, aciertos = 0;
  const ronda = () => {
    if (p >= lista.length) return finJuego(el, `¡Terminó! Adivinó ${aciertos} de ${lista.length} palabras.`, otra);
    const [w, pista] = lista[p], vis = new Set(), usadas = new Set(); let vidas = [0, 8, 7, 6, 6][nv];
    if (nv <= 2) { vis.add(w[0]); vis.add(w[w.length - 1]); }
    const pinta = () => {
      const listo = [...w].every(x => vis.has(x));
      el.innerHTML = `<p class="jg-info">Palabra ${p + 1} de ${lista.length} · ${'❤️'.repeat(Math.max(vidas, 0))}</p>${pista ? `<p class="jg-pista">Pista: ${esc(pista)}</p>` : ''}
        <div class="jg-hueco">${[...w].map(x => `<span>${vis.has(x) ? x : ''}</span>`).join('')}</div>
        <div class="jg-tecl">${[...'ABCDEFGHIJKLMNÑOPQRSTUVWXYZ'].map(x => `<button type="button" data-l="${x}" ${usadas.has(x) || listo || vidas <= 0 ? 'disabled' : ''} class="${usadas.has(x) ? (w.includes(x) ? 'ok' : 'mal') : ''}">${x}</button>`).join('')}</div>
        ${listo || vidas <= 0 ? `<p class="jg-res"><strong>${listo ? '¡Correcto!' : 'La palabra era: ' + w}</strong> <button class="btn sm" type="button" id="jSig">Siguiente</button></p>` : ''}`;
      el.querySelectorAll('[data-l]').forEach(b => b.onclick = () => { const x = b.dataset.l; usadas.add(x); if (w.includes(x)) vis.add(x); else vidas--; if ([...w].every(y => vis.has(y))) aciertos++; pinta(); });
      el.querySelector('#jSig')?.addEventListener('click', () => { p++; ronda(); });
    };
    pinta();
  };
  ronda();
}

// 4) Ordena las letras
function jOrdenar(el, j, nv, i, otra) {
  const lista = barajarJ((j.items || []).map(([a, b]) => [letrasJ(a), b]).filter(([w]) => w.length >= 2)).slice(0, [0, 4, 5, 6, 8][nv]);
  let p = 0, aciertos = 0;
  const ronda = () => {
    if (p >= lista.length) return finJuego(el, `¡Terminó! Ordenó bien ${aciertos} de ${lista.length} palabras.`, otra);
    const [w, pista] = lista[p]; let fichas = [...w].map((x, k) => ({ x, k })); do { fichas = barajarJ(fichas); } while (w.length > 1 && fichas.map(f => f.x).join('') === w && new Set(w).size > 1);
    const elegidas = [];
    const pinta = (res) => {
      el.innerHTML = `<p class="jg-info">Palabra ${p + 1} de ${lista.length}</p>${pista ? `<p class="jg-pista">Pista: ${esc(pista)}</p>` : ''}${nv <= 1 ? `<p class="muted">Empieza por <b>${w[0]}</b></p>` : ''}
        <div class="jg-hueco">${[...w].map((_, k) => `<span>${elegidas[k] ? elegidas[k].x : ''}</span>`).join('')}</div>
        <div class="jg-fichas">${fichas.map(f => `<button type="button" data-k="${f.k}" ${elegidas.includes(f) || res ? 'disabled' : ''}>${f.x}</button>`).join('')}</div>
        ${res ? `<p class="jg-res"><strong>${res === 'ok' ? '¡Correcto!' : 'Era: ' + w}</strong> <button class="btn sm" type="button" id="jSig">Siguiente</button></p>` : `<p><button class="btn ghost sm" type="button" id="jBor">Borrar última</button></p>`}`;
      el.querySelectorAll('[data-k]').forEach(b => b.onclick = () => { elegidas.push(fichas.find(f => f.k === +b.dataset.k)); if (elegidas.length === w.length) { const ok = elegidas.map(f => f.x).join('') === w; if (ok) aciertos++; pinta(ok ? 'ok' : 'mal'); } else pinta(); });
      el.querySelector('#jBor')?.addEventListener('click', () => { elegidas.pop(); pinta(); });
      el.querySelector('#jSig')?.addEventListener('click', () => { p++; ronda(); });
    };
    pinta();
  };
  ronda();
}

// 5) Laberinto (se genera uno distinto cada vez)
function jLaberinto(el, j, nv, i, otra) {
  const n = [0, 5, 7, 10, 13][nv], W = Array.from({ length: n * n }, () => [1, 1, 1, 1]), vis = new Set([0]), pila = [0];   // paredes: arriba, derecha, abajo, izquierda
  const DR = [[-1, 0], [0, 1], [1, 0], [0, -1]];
  while (pila.length) {
    const c = pila[pila.length - 1], r = Math.floor(c / n), k = c % n;
    const op = DR.map(([dr, dc], d) => [r + dr, k + dc, d]).filter(([a, b]) => a >= 0 && b >= 0 && a < n && b < n && !vis.has(a * n + b));
    if (!op.length) { pila.pop(); continue; }
    const [a, b, d] = op[Math.floor(Math.random() * op.length)], x = a * n + b;
    W[c][d] = 0; W[x][(d + 2) % 4] = 0; vis.add(x); pila.push(x);
  }
  let pos = 0, pasos = 0, fin = false;
  el.innerHTML = `<p class="jg-info">Lleve a 🐣 hasta la ⭐ · use las flechas o toque una casilla vecina.</p><div class="jg-lab" style="--n:${n}"></div>
    <div class="jg-flechas"><button type="button" data-d="0" aria-label="Arriba">▲</button><button type="button" data-d="3" aria-label="Izquierda">◀</button><button type="button" data-d="2" aria-label="Abajo">▼</button><button type="button" data-d="1" aria-label="Derecha">▶</button></div>`;
  const tab = el.querySelector('.jg-lab'), cel = [];
  W.forEach((w, c) => { const d = document.createElement('div'); d.className = 'jg-c'; d.style.cssText = `border-top-width:${w[0] ? 2 : 0}px;border-right-width:${w[1] ? 2 : 0}px;border-bottom-width:${w[2] ? 2 : 0}px;border-left-width:${w[3] ? 2 : 0}px`; d.onclick = () => { const r = Math.floor(c / n) - Math.floor(pos / n), k = c % n - pos % n; const dd = DR.findIndex(([a, b]) => a === r && b === k); if (dd >= 0) mover(dd); }; cel.push(d); tab.appendChild(d); });
  const pinta = () => cel.forEach((d, c) => { d.textContent = c === pos ? '🐣' : c === n * n - 1 ? '⭐' : ''; d.classList.toggle('pas', c === pos); });
  const mover = d => {
    if (fin || W[pos][d]) return;
    pos += DR[d][0] * n + DR[d][1]; pasos++; pinta();
    if (pos === n * n - 1) { fin = true; document.removeEventListener('keydown', tecla); finJuego(el, (i.texto || '¡Llegó a la meta!') + ` (${pasos} pasos)`, otra); }
  };
  const tecla = e => { if (!document.body.contains(tab)) return document.removeEventListener('keydown', tecla); const d = { ArrowUp: 0, ArrowRight: 1, ArrowDown: 2, ArrowLeft: 3 }[e.key]; if (d !== undefined) { e.preventDefault(); mover(d); } };
  document.addEventListener('keydown', tecla);
  el.querySelectorAll('[data-d]').forEach(b => b.onclick = () => mover(+b.dataset.d));
  pinta();
}
window.jugarId = id => { const i = CAM.its.find(x => x.id === id); if (i) jugar(i); };
window.formJuego = formJuego; window.verJuego = verJuego; window.ayudaJuego = ayudaJuego; window.guardarJuego = guardarJuego; window.probarJuego = probarJuego;

function elegirTipo(uid) {
  const ayuda = { recurso: 'Lectura, guía, documento o página web (enlace).', video: 'Enlace de YouTube u otro sitio de videos.', clase: 'Enlace de Meet, Zoom o Teams con fecha y hora.', tarea: 'El estudiante escribe su respuesta o envía un enlace. Usted la califica.', cuestionario: 'Preguntas de opción múltiple, verdadero o falso, emparejamiento o respuesta corta. Se califica solo.', juego: 'Memoria, sopa de letras, laberinto, adivina la palabra, ordena las letras o una actividad de Wordwall. Se ajusta a la edad del curso.' };
  openModal('Agregar contenido', `<div class="tipos-cam">${Object.entries(TIPO_IT).map(([t, [ico, l]]) => `<button type="button" class="tipo-cam" onclick="formItem('${uid}','${t}')"><span>${ico}</span><strong>${l}</strong><small>${ayuda[t]}</small></button>`).join('')}</div>
    <div class="modal-foot"><button class="btn ghost" type="button" onclick="closeModal()">Cancelar</button></div>`);
}
const VER_OPC = [['cierre', 'Después del cierre (recomendado)'], ['intento', 'Apenas termine el intento'], ['nunca', 'Nunca (el docente las comenta en clase)']];
function formItem(uid, tipo, id) {
  if (tipo === 'juego') return formJuego(uid, id);
  const i = id ? CAM.its.find(x => x.id === id) : { titulo: '', texto: '', url: '', fecha: null, calificable: true, intentos: 1, visible: true };
  const [ico, tl] = TIPO_IT[tipo], conFecha = ['clase', 'tarea', 'cuestionario'].includes(tipo), cal = ['tarea', 'cuestionario'].includes(tipo);
  const lUrl = { recurso: 'Enlace del recurso (opcional si escribe el texto)', video: 'Enlace del video', clase: 'Enlace de la reunión (Meet, Zoom, Teams)', tarea: 'Material de apoyo (enlace, opcional)', cuestionario: 'Material de apoyo (enlace, opcional)' }[tipo];
  openModal(`${ico} ${id ? 'Editar' : 'Nuevo'}: ${tl.toLowerCase()}`, `<div class="formgrid">${fIn('iTit', 'Título', i.titulo, 'maxlength="120"')}
      ${conFecha ? fFH('iFec', tipo === 'clase' ? 'Fecha y hora de la clase' : 'Fecha y hora límite (opcional)', aLocal(i.fecha)) : ''}
      ${fIn('iUrl', lUrl, i.url, 'maxlength="500" placeholder="https://"')}
      ${tipo === 'cuestionario' ? `<label class="field"><span>Intentos permitidos</span><select id="iInt">${[1, 2, 3].map(n => opt(n, n === 1 ? '1 intento' : n + ' intentos (queda la mejor)', i.intentos)).join('')}</select></label>` : ''}</div>
    ${tipo === 'cuestionario' ? `<fieldset class="revision"><legend>Opciones de revisión</legend>
      <p class="muted" style="margin:0 0 8px">Para que los estudiantes no se pasen las respuestas, lo recomendado es mostrar todo después del cierre (la fecha y hora límite).</p>
      <div class="formgrid"><label class="field"><span>¿Cuándo ve el estudiante su calificación?</span><select id="iVerN">${VER_OPC.map(([v, l]) => opt(v, l, i.ver_nota || 'cierre')).join('')}</select></label>
      <label class="field"><span>¿Cuándo ve las respuestas correctas?</span><select id="iVerR">${VER_OPC.map(([v, l]) => opt(v, l, i.ver_respuestas || 'cierre')).join('')}</select></label></div></fieldset>` : ''}
    ${tipo === 'clase' ? '<p class="muted">Si todavía no tiene el enlace, guarde la clase y agréguelo después: los estudiantes verán "Enlace pendiente". Puede pegar la invitación completa de Zoom o Meet en la descripción.</p>' : ''}
    ${fTa('iTxt', tipo === 'tarea' || tipo === 'cuestionario' ? 'Instrucciones para el estudiante' : 'Descripción o texto (opcional)', i.texto, '')}
    ${cal ? `<label class="chk"><input type="checkbox" id="iCal" ${i.calificable ? 'checked' : ''}> Cuenta para calificaciones (crea una actividad del periodo ${sel.cp} en Calificaciones)</label><br>` : ''}
    <label class="field"><span>Color para destacarlo (opcional)</span><select id="iCol">${COLORES_IT.map(([v, l]) => opt(v, l, i.color || '')).join('')}</select></label>
    <label class="chk"><input type="checkbox" id="iVis" ${i.visible ? 'checked' : ''}> Visible para los estudiantes</label>
    ${id && i.calificable ? '<p class="muted">Si quita "Cuenta para calificaciones", se borra su actividad en Calificaciones y se recalcula la calificación del periodo.</p>' : ''}
    <div class="modal-foot">${id ? `<button class="btn ghost" type="button" onclick="borrarItem('${id}')">Borrar</button>` : ''}<button class="btn ghost" type="button" onclick="closeModal()">Cancelar</button><button class="btn" type="button" id="iBtn" onclick="guardarItem('${uid}','${tipo}','${id || ''}')">${tipo === 'cuestionario' && !id ? 'Guardar y escribir preguntas' : 'Guardar'}</button></div>`);
}
async function guardarItem(uid, tipo, id) {
  const d = { titulo: vv('iTit'), texto: vv('iTxt') || null, visible: $('#iVis').checked, color: vv('iCol') || null };
  if (d.titulo.length < 3) return toast('Escriba el título');
  const u = vv('iUrl');
  if (u) { d.url = normUrl(u); if (!d.url) return toast('El enlace no parece válido. Cópielo completo desde el navegador'); } else d.url = null;
  if (tipo === 'video' && !d.url) return toast('Pegue el enlace del video');
  if (tipo === 'recurso' && !d.url && !d.texto) return toast('Pegue el enlace o escriba el texto del recurso');
  if ($('#iFec')) { d.fecha = deLocal(vv('iFec')); if (tipo === 'clase' && !d.fecha) return toast('Escriba la fecha y la hora de la clase'); }
  if ($('#iCal')) d.calificable = $('#iCal').checked;
  if ($('#iInt')) d.intentos = +$('#iInt').value;
  // v0.30: un cuestionario o tarea calificable no puede cerrar después del cierre de calificaciones de su periodo
  if (d.fecha && (d.calificable ?? CAM.its.find(x => x.id === id)?.calificable) && tipo !== 'clase') {
    const un = CAM.uns.find(u => u.id === uid), c = un ? cierreDe(un.periodo, grupo(un.grupo_id)) : '';
    if (c && vv('iFec').slice(0, 10) > c) return toast(`La fecha límite debe ser antes del cierre de calificaciones del periodo ${un.periodo} (${fmtF(c)}). Si no, la calificación no alcanza a salir en el boletín`);
  }
  if ($('#iVerN')) { d.ver_nota = $('#iVerN').value; d.ver_respuestas = $('#iVerR').value;
    if ((d.ver_nota === 'cierre' || d.ver_respuestas === 'cierre') && !d.fecha) return toast('Para mostrar los resultados después del cierre, escriba la fecha y hora límite del cuestionario'); }
  if (id) {
    const o = CAM.its.find(x => x.id === id);
    if (o.calificable && d.calificable === false && CAM.cnt[id]?.cal && !(await confirmar('Este contenido ya tiene calificaciones. Si deja de contar, se borran de Calificaciones y se recalcula el periodo. ¿Continuar?', 'Sí, continuar'))) return;
  }
  const r = await busy('#iBtn', () => guard(() => id ? uno(db.from('campus_items').update(d).eq('id', id).select().single())
    : q(db.from('campus_items').insert({ ...d, unidad_id: uid, tipo, colegio_id: ctx.colegio_id, orden: CAM.its.filter(x => x.unidad_id === uid).length + 1 }).select().single()), 'Guardado'));
  if (!r) return; closeModal(); await guard(cargarCampusStaff);
  S.loadedG.delete(sel.cg);
  if (tipo === 'cuestionario' && !id) return editorPreguntas(r.id);
  render();
}
async function borrarItem(id) {
  const i = CAM.its.find(x => x.id === id), c = CAM.cnt[id];
  if (!(await confirmar(`¿Borrar "${i.titulo}"?${c?.ent ? ` Tiene ${c.ent} entregas o respuestas que también se borrarán${i.calificable ? ', y su calificación sale de Calificaciones' : ''}.` : ''}`, 'Sí, borrar'))) return;
  if (await guard(() => q(db.from('campus_items').delete().eq('id', id)), 'Borrado') !== undefined) { closeModal(); S.loadedG.delete(sel.cg); await guard(cargarCampusStaff); render(); }
}
// ---------- Editor de preguntas ----------
let QE = { id: '', ps: [] };
const TIPO_P = { om: 'Opción múltiple', vf: 'Verdadero o falso', emp: 'Emparejamiento', corta: 'Respuesta corta' };
async function editorPreguntas(id) {
  const r = await guard(() => q(db.from('campus_preguntas').select('preguntas').eq('item_id', id))); if (r === undefined) return;
  QE = { id, ps: JSON.parse(JSON.stringify(r[0]?.preguntas || [])) };
  pintarEditor();
}
function pintarEditor() {
  const i = CAM.its.find(x => x.id === QE.id), tot = QE.ps.reduce((a, p) => a + (+p.pts || 0), 0);
  openModal(`Preguntas: ${i?.titulo || ''}`, `<p class="muted">Escriba cada pregunta, marque la respuesta correcta y asigne sus puntos. La calificación se calcula sobre 100${tot ? `: las preguntas suman ${tot} puntos, así que cada punto vale ${(100 / tot).toLocaleString('es-CO', { maximumFractionDigits: 1 })}` : ' (cuando agregue preguntas verá cuánto vale cada punto)'}.</p>
    ${CAM.cnt[QE.id]?.ent ? '<div class="note">Ya hay estudiantes que respondieron. Si cambia las respuestas correctas, sus calificaciones ya registradas no cambian.</div>' : ''}
    <ol class="qe-list">${QE.ps.map((p, k) => preguntaEditHTML(p, k)).join('')}</ol>
    ${QE.ps.length ? '' : '<p class="empty">Aún no hay preguntas. Elija el tipo de la primera:</p>'}
    <div class="toolbar">${Object.entries(TIPO_P).map(([t, l]) => `<button class="btn ghost sm" type="button" onclick="agregarPregunta('${t}')">+ ${l}</button>`).join('')}<button class="btn ghost sm" type="button" onclick="bancoPreguntas()">📚 Traer de otro cuestionario</button></div>
    <div class="modal-foot guardar-fijo"><span class="muted" style="margin-right:auto">${pl(QE.ps.length, 'pregunta', 'preguntas')} · ${tot} puntos</span><button class="btn ghost" type="button" onclick="closeModal()">Cerrar sin guardar</button><button class="btn" type="button" id="qeBtn" onclick="guardarPreguntas()">Guardar preguntas</button></div>`);
}
// Banco de preguntas: reutilizar preguntas de cuestionarios de la misma asignatura (este año o anteriores, otros cursos)
async function bancoPreguntas() {
  leerEditor();
  const l = (await guard(() => q(db.rpc('campus_banco', { p_asig: sel.ca })))) || [];
  const otros = l.filter(x => x.id !== QE.id);
  if (!otros.length) return toast('No hay otros cuestionarios de esta asignatura con preguntas');
  const elegido = await dialogo(`<h3 style="margin-top:0">Traer preguntas</h3><p class="muted">Se agregan al final; puede editarlas o quitarlas antes de guardar.</p>
    <select id="bpSel" style="width:100%">${otros.map(x => opt(x.id, `${x.titulo} · ${x.curso} ${x.anio} (${pl(x.n, 'pregunta', 'preguntas')})`)).join('')}</select>
    <div class="modal-foot"><button class="btn ghost" type="button" onclick="dlgFin(null)">Cancelar</button><button class="btn" type="button" onclick="dlgFin(document.getElementById('bpSel').value)">Traer</button></div>`);
  if (!elegido) return pintarEditor();
  const ps = await guard(() => q(db.rpc('campus_preguntas_de', { p_item: elegido })));
  if (ps?.length) { QE.ps.push(...JSON.parse(JSON.stringify(ps))); toast(`Se agregaron ${pl(ps.length, 'pregunta', 'preguntas')}. Revise y pulse Guardar`); }
  pintarEditor();
}
function preguntaEditHTML(p, k) {
  let cuerpo = '';
  if (p.t === 'om') cuerpo = `<p class="muted" style="margin:6px 0">Escriba las opciones y marque la correcta:</p>${(p.o || []).map((o, j) => `<div class="qe-op"><label class="chk" title="Marcar como correcta"><input type="radio" name="qc${k}" value="${j}" ${+p.c === j ? 'checked' : ''}> Correcta</label><input class="qe-o" data-k="${k}" value="${esc(o)}" maxlength="200" placeholder="Opción ${j + 1}"></div>`).join('')}
    ${(p.o || []).length < 6 ? `<button class="linkbtn" type="button" onclick="masOpcion(${k})">+ Agregar opción</button>` : ''}`;
  if (p.t === 'vf') cuerpo = `<div class="qz-op"><label class="chk"><input type="radio" name="qc${k}" value="true" ${p.c === true ? 'checked' : ''}> Es verdadera</label><label class="chk"><input type="radio" name="qc${k}" value="false" ${p.c === false ? 'checked' : ''}> Es falsa</label></div>`;
  if (p.t === 'corta') cuerpo = `${fIn('qa' + k, 'Respuestas aceptadas (separe con punto y coma; no importan mayúsculas ni tildes)', (p.c || []).join('; '), 'maxlength="300"')}`;
  if (p.t === 'emp') cuerpo = `<p class="muted" style="margin:6px 0">Escriba cada pareja. Al estudiante le aparecen las de la derecha en desorden.</p>${(p.p || []).map((x, j) => `<div class="qe-par"><input class="qe-l" data-k="${k}" value="${esc(x[0])}" maxlength="120" placeholder="Izquierda ${j + 1}"><span>↔</span><input class="qe-r" data-k="${k}" value="${esc(x[1])}" maxlength="120" placeholder="Derecha ${j + 1}"></div>`).join('')}
    ${(p.p || []).length < 8 ? `<button class="linkbtn" type="button" onclick="masOpcion(${k})">+ Agregar pareja</button>` : ''}`;
  return `<li class="qe"><div class="qe-h"><span class="tag">${TIPO_P[p.t]}</span><label class="field qe-pts"><span>Puntos</span><input id="qp${k}" type="number" min="1" max="100" value="${esc(p.pts ?? 10)}"></label>
    <button class="linkbtn" type="button" onclick="quitarPregunta(${k})">Quitar</button></div>
    <label class="field full"><span>${p.t === 'vf' ? 'Afirmación' : 'Pregunta'}</span><textarea id="qq${k}" rows="2" maxlength="600">${esc(p.q || '')}</textarea></label>${cuerpo}</li>`;
}
function leerEditor() {
  QE.ps = QE.ps.map((p, k) => {
    const n = { t: p.t, q: ($('#qq' + k)?.value || '').trim(), pts: +($('#qp' + k)?.value || 0) };
    const c = document.querySelector(`input[name="qc${k}"]:checked`);
    if (p.t === 'om') { n.o = [...document.querySelectorAll(`.qe-o[data-k="${k}"]`)].map(x => x.value); n.c = c ? +c.value : null; }
    if (p.t === 'vf') n.c = c ? c.value === 'true' : null;
    if (p.t === 'corta') n.c = ($('#qa' + k)?.value || '').split(';').map(x => x.trim()).filter(Boolean);
    if (p.t === 'emp') { const l = [...document.querySelectorAll(`.qe-l[data-k="${k}"]`)], r = [...document.querySelectorAll(`.qe-r[data-k="${k}"]`)]; n.p = l.map((x, j) => [x.value, r[j].value]); }
    return n;
  });
}
function agregarPregunta(t) {
  leerEditor();
  QE.ps.push({ t, q: '', pts: 10, o: t === 'om' ? ['', '', '', ''] : undefined, c: t === 'corta' ? [] : null, p: t === 'emp' ? [['', ''], ['', ''], ['', '']] : undefined });
  pintarEditor(); setTimeout(() => $('#qq' + (QE.ps.length - 1))?.focus(), 30);
}
function quitarPregunta(k) { leerEditor(); QE.ps.splice(k, 1); pintarEditor(); }
function masOpcion(k) { leerEditor(); const p = QE.ps[k]; if (p.t === 'om') p.o.push(''); else p.p.push(['', '']); pintarEditor(); }
async function guardarPreguntas() {
  leerEditor();
  for (const [k, p] of QE.ps.entries()) {
    const n = k + 1;
    if (!p.q) return toast(`Escriba el enunciado de la pregunta ${n}`);
    if (!(p.pts >= 1 && p.pts <= 100)) return toast(`Los puntos de la pregunta ${n} deben estar entre 1 y 100`);
    if (p.t === 'om') { const llenas = p.o.filter(x => x.trim()).length; if (llenas < 2) return toast(`La pregunta ${n} necesita al menos 2 opciones`); if (p.c == null || !p.o[p.c]?.trim()) return toast(`Marque la opción correcta de la pregunta ${n}`); }
    if (p.t === 'vf' && p.c == null) return toast(`Marque si la afirmación ${n} es verdadera o falsa`);
    if (p.t === 'corta' && !p.c.length) return toast(`Escriba la respuesta aceptada de la pregunta ${n}`);
    if (p.t === 'emp' && p.p.filter(x => x[0].trim() && x[1].trim()).length < 2) return toast(`La pregunta ${n} necesita al menos 2 parejas completas`);
  }
  // la opción correcta se reubica si hay opciones vacías antes de ella
  const envio = QE.ps.map(p => { if (p.t !== 'om') return p; const o = []; let c = null; p.o.forEach((x, j) => { if (x.trim()) { if (j === p.c) c = o.length; o.push(x.trim()); } }); return { ...p, o, c }; });
  const r = await busy('#qeBtn', () => guard(() => q(db.rpc('campus_guardar_preguntas', { p_item: QE.id, p_preg: envio })), 'Preguntas guardadas'));
  if (r === undefined) return; closeModal(); await guard(cargarCampusStaff); render();
}
// ---------- Entregas y calificación ----------
let ENT = { id: '', l: [] };
async function verEntregas(id) {
  const i = CAM.its.find(x => x.id === id), g = grupo(sel.cg);
  const l = await guard(() => q(db.from('campus_entregas').select('*').eq('item_id', id))); if (!l) return;
  ENT = { id, l };
  const edita = isDir() || (isDoc() && S.misGrupos.includes(g.id));
  const fila = e => { const x = l.find(y => y.estudiante_id === e.id);
    const resp = i.tipo === 'tarea' ? (x?.texto || x?.url ? `${x.texto ? `<details><summary>${esc(x.texto.slice(0, 60))}${x.texto.length > 60 ? '…' : ''}</summary><p style="white-space:pre-wrap">${esc(x.texto)}</p></details>` : ''}${x.url ? `<a href="${esc(x.url)}" target="_blank" rel="noopener">Abrir trabajo</a>` : ''}` : '<span class="muted">No ha entregado</span>')
      : x?.intentos ? `${x.intentos} ${x.intentos === 1 ? 'intento' : 'intentos'}` : '<span class="muted">No ha respondido</span>';
    const tarde = i.fecha && x?.entregado_en && new Date(x.entregado_en) > new Date(i.fecha);
    return `<tr><td>${esc(e.apellidos)} ${esc(e.nombres)}${x?.entregado_en ? `<br><span class="muted" style="font-size:.85rem">${fechaHoraTxt(x.entregado_en)}${tarde ? ' · <span class="err" style="font-weight:400">tardía</span>' : ''}</span>` : ''}</td>
      <td><div class="ent-cal"><input class="actnota" ${NOTA_ATTR} id="en-${e.id}" value="${N(x?.nota)}" ${edita ? '' : 'disabled'} aria-label="Calificación de ${esc(nom(e))}">${edita ? `<button class="btn ghost sm" type="button" onclick="calificarEntrega('${e.id}',this)">Guardar</button>` : ''}<span class="ok" id="eo-${e.id}"></span></div></td>
      <td><input id="ec-${e.id}" value="${esc(x?.comentario || '')}" maxlength="1000" placeholder="Comentario" ${edita ? '' : 'disabled'}></td><td>${resp}</td></tr>`; };   // v0.36: calificación, Guardar y ✓ juntos al lado del nombre
  openModal(`${i.tipo === 'tarea' ? 'Entregas' : 'Resultados'}: ${i.titulo}`, `<p class="muted">${i.tipo === 'cuestionario' ? 'La calificación de los cuestionarios es automática (sobre 100). Puede corregirla si es necesario.' : 'Escriba la calificación de 0 a 100 y un comentario; el estudiante y su familia los ven en el campus.'}
      ${i.calificable ? ' La calificación pasa a Calificaciones como actividad del periodo.' : ' Este contenido no cuenta para calificaciones.'}</p>
    <div class="tbl fija-der"><table><thead><tr><th>Estudiante</th><th>Calificación</th><th>Comentario</th><th>${i.tipo === 'tarea' ? 'Entrega' : 'Respuestas'}</th></tr></thead><tbody>${estsDe(g.id).map(fila).join('')}</tbody></table></div>
    <div class="modal-foot"><button class="btn" type="button" onclick="closeModal();render()">Cerrar</button></div>`);
}
async function calificarEntrega(eid, btn) {
  const ln = leerNota($('#en-' + eid).value); if (ln.err) return toast(ln.err);
  btn.disabled = true;
  const r = await guard(() => q(db.rpc('campus_calificar', { p_item: ENT.id, p_est: eid, p_nota: ln.v, p_coment: $('#ec-' + eid).value })));
  btn.disabled = false;
  if (r === undefined) return;
  $('#eo-' + eid).textContent = ' ✓ Guardada'; S.loadedG.delete(sel.cg);
  await guard(cargarCampusStaff);
}

// ---------- Gemas ----------
async function prepGemas() {
  if (isFam()) { CAM.gem = await q(db.rpc('gemas_resumen', { p_est: propio() })); return; }
  const gs = gruposVis().filter(campusGrado); if (!gs.length) return;
  if (!sel.gg || !gs.find(g => g.id === sel.gg)) sel.gg = gs[0].id;
  CAM.gemG = await q(db.rpc('gemas_grupo', { p_grupo: sel.gg }));
}
function vGemas() {
  if (!gemasOn()) return head('Gemas') + '<div class="panel empty">Las gemas están apagadas en el colegio.</div>';
  const como = `<section class="panel"><h2>Cómo se ganan</h2><ul class="list gem-como">
    <li>💻 Entrar al campus cada día <strong>+3</strong> · cinco días seguidos <strong>+10</strong></li><li>📄 Abrir un recurso, video o clase <strong>+2</strong></li>
    <li>📝 Entregar una tarea a tiempo <strong>+10</strong> (tarde <strong>+5</strong>)</li><li>❓ Responder un cuestionario <strong>+5</strong> y hasta <strong>+10</strong> más según la calificación</li>
    <li>🏆 Calificación de 92 o más <strong>+10</strong></li><li>⭐ Felicitación en el observador <strong>+15</strong> · anotación positiva <strong>+5</strong> · participación en clase <strong>+5</strong></li></ul>
    <p class="muted">Rangos: ${RANGOS.map(r => `${r[2]} ${r[1]} (${r[0]})`).join(' · ')}</p></section>`;
  if (isFam()) {
    const d = CAM.gem || { total: 0, semana: 0, top: [], ultimas: [] }, r = rango(d.total), e = est(propio());
    return head(isEst() ? 'Mis gemas' : `Gemas de ${esc(e?.nombres || '')}`, 'Las gemas premian la constancia y la participación en el campus virtual.') +
      `${juegoHTML(d, true)}
      <div class="cols"><section class="panel"><h2>🏆 Top del curso</h2><ol class="gem-top">${d.top.map((x, k) => `<li class="${x.yo ? 'yo' : ''}"><span class="gem-pos">${['🥇', '🥈', '🥉'][k] || k + 1}</span><span>${esc(x.n)}${x.yo ? ' (' + (isEst() ? 'usted' : esc(e?.nombres || '')) + ')' : ''}</span><span class="gem-v">${rango(x.g).ico} ${x.g}</span></li>`).join('')}</ol></section>
        <section class="panel"><h2>Últimas gemas</h2>${d.ultimas.length ? `<ul class="list">${d.ultimas.map(x => `<li>+${x.c} 💎 ${esc(MOTIVO_G[x.m] || x.m)} <span class="muted">· ${fechaHoraTxt(x.f)}</span></li>`).join('')}</ul>` : '<p class="muted">Aún no hay gemas. ¡Entre al campus y empiece a ganarlas!</p>'}</section></div>${como}`;
  }
  const gs = gruposVis().filter(campusGrado);
  if (!gs.length) return head('Gemas del curso') + '<div class="panel empty">Ninguno de sus cursos tiene el campus virtual activo.</div>';
  const l = (CAM.gemG || []).map(x => ({ ...x, e: est(x.estudiante_id) })).filter(x => x.e);
  return head('Gemas del curso', 'Ranking de participación. Reconozca la participación en clase con 5 gemas (una vez al día por estudiante).') +
    `<div class="panel"><div class="toolbar"><label class="field"><span>Curso</span><select onchange="sel.gg=this.value;go('gemas')">${gs.map(x => opt(x.id, x.nombre, sel.gg)).join('')}</select></label></div>
    <div class="tbl"><table><thead><tr><th>#</th><th>Estudiante</th><th>Rango</th><th class="num">Gemas</th><th class="num">Esta semana</th><th></th></tr></thead><tbody>
    ${l.map((x, k) => { const r = rango(x.total); return `<tr><td>${['🥇', '🥈', '🥉'][k] || k + 1}</td><td>${esc(x.e.apellidos)} ${esc(x.e.nombres)}</td><td>${r.ico} ${r.n}</td><td class="num"><strong>${x.total}</strong></td><td class="num">+${x.semana}</td>
      <td><button class="btn ghost sm" type="button" onclick="darParticipacion('${x.estudiante_id}',this)">⭐ Participación +5</button></td></tr>`; }).join('')}</tbody></table></div></div>${como}`;
}
async function darParticipacion(eid, btn) {
  btn.disabled = true;
  const n = await guard(() => q(db.rpc('gemas_participacion', { p_est: eid })));
  if (n === undefined) { btn.disabled = false; return; }
  toast(n ? `+5 gemas para ${est(eid)?.nombres || 'el estudiante'}` : 'Hoy ya reconoció la participación de este estudiante');
  if (n) { CAM.gemG = await q(db.rpc('gemas_grupo', { p_grupo: sel.gg })).catch(() => CAM.gemG); render(); }
}
// Tarjeta del campus y gemas en el inicio de la familia y del estudiante
function juegoInicioHTML() {
  const e = est(propio()); if (!e || !campusGrado(grupo(e.grupo_id)) || !gemasOn() || !CAM.gem) return '';
  return juegoHTML(CAM.gem) + `<div class="jg-ver"><button class="linkbtn" type="button" onclick="go('gemas')">Ver ${isEst() ? 'mis gemas' : 'sus gemas'} y el top del curso →</button></div>`;
}
function campusInicioHTML() {
  const e = est(propio()); if (!e || !campusGrado(grupo(e.grupo_id))) return '';
  const pend = CAM.pend.filter(i => !vencido(i));
  return `<section class="panel cam-ini"><h2>💻 Campus virtual</h2>${pend.length ? `<p><strong>${pend.length}</strong> ${pend.length === 1 ? 'actividad pendiente' : 'actividades pendientes'}:</p><ul class="list cam-list">${pend.slice(0, 3).map(i => itemFamHTML(i, true)).join('')}</ul>` : '<p class="muted">¡Al día! No hay tareas ni cuestionarios por hacer.</p>'}
      <div class="toolbar"><button class="btn sm" type="button" onclick="go('campus')">Entrar al campus</button></div></section>`;
}
async function prepCampusInicio() {
  const e = est(propio()); if (!e || !campusGrado(grupo(e.grupo_id)) || !alDia()) return;
  await cargarCampusFam().catch(() => {});
  if (gemasOn()) {
    const n = await q(db.rpc('gemas_entrada', { p_est: e.id })).catch(() => 0);
    if (n > 0) setTimeout(() => toast(`+${n} gemas 💎 por entrar hoy${n > 3 ? ' (¡cinco días seguidos!)' : ''}`), 600);
    CAM.gem = await q(db.rpc('gemas_resumen', { p_est: e.id })).catch(() => null);
  }
}
// v0.45.0: cada colegio le pone su propio nombre e imagen al campus (ej. «Akademy» en el Anglocolombiano)
const nomCampus = () => S?.k?.campus_nombre || 'Campus virtual';
const bannerCampus = () => S?.k?.campus_banner ? `<img class="banner-campus" src="${imgSrc(S.k.campus_banner)}" alt="${esc(nomCampus())}">` : '';
// ---------- Parametrización: campus y gemas ----------
function paramCampus() {
  const k = S.k, r = isDir(), dis = r ? '' : 'disabled', grados = GRADOS_TODOS_FN(), sg = k.campus_grados || [];
  return `<div class="panel"><h2>Campus virtual</h2><p class="muted">Cada docente arma sus unidades con recursos, videos, clases en vivo, tareas y cuestionarios. Los estudiantes y sus familias entran desde Colegio-IA; quien tiene pagos pendientes no puede usarlo.</p>
    <label class="chk"><input type="checkbox" id="cAct" ${k.campus_activo ? 'checked' : ''} ${dis}> Campus virtual activo</label>
    <div class="formgrid" style="margin-top:10px">${fIn('cNom', 'Nombre del campus (como lo ven estudiantes y familias)', k.campus_nombre || '', `maxlength="40" placeholder="Campus virtual" ${dis}`)}
      <label class="field full"><span>Imagen del campus (encabezado). Se guarda liviana</span>${k.campus_banner ? `<img class="banner-campus" id="cBanPrev" src="${imgSrc(k.campus_banner)}" alt="">` : ''}<input type="file" id="cBan" accept="image/*" onchange="previaImg(this,'cBanPrev')" ${dis}></label>
      ${k.campus_banner && r ? '<label class="chk full"><input type="checkbox" id="cSinBan"> Quitar la imagen</label>' : ''}</div>
    <div class="formgrid">${fIn('cDesde', 'Abre para estudiantes y familias el (opcional)', k.campus_desde || '', `type="date" ${dis}`)}</div>
    <p class="muted" style="margin:2px 0 0">Antes de esa fecha, estudiantes y familias ven «abre el …»; docentes y directivos pueden ir cargando los contenidos. Vacío: abre de una vez.</p>
    <p style="margin:12px 0 4px"><strong>Grados con campus</strong> <span class="muted">(si no marca ninguno, funciona en todos)</span></p>
    <div class="cuotas">${grados.map(g => `<label class="chk"><input type="checkbox" class="cGr" value="${g}" ${sg.includes(g) ? 'checked' : ''} ${dis}> ${gradoEtq(g)}</label>`).join('')}</div>
    <label class="chk" style="margin-top:12px"><input type="checkbox" id="cGem" ${k.gemas_activas !== false ? 'checked' : ''} ${dis}> Gemas, rangos y top del curso (gamificación)</label>
    ${r ? '<div class="toolbar guardar-fijo"><button class="btn" type="button" onclick="guardarCampusCfg()">Guardar</button></div>' : ''}</div>` + paramAviso();
}
async function guardarCampusCfg() {
  const d = { campus_activo: $('#cAct').checked, campus_grados: [...document.querySelectorAll('.cGr:checked')].map(x => +x.value), gemas_activas: $('#cGem').checked, campus_nombre: vv('cNom').trim() || null, campus_desde: vv('cDesde') || null };
  const fb = $('#cBan')?.files[0];
  if (fb) { d.campus_banner = await guard(() => leerImagen(fb, 1400)); if (!d.campus_banner) return; } else if ($('#cSinBan')?.checked) d.campus_banner = null;
  await guardarColegio(d, 'Campus y gemas guardados');
  renderSide();
}

/* ---------- v0.46.0: aviso emergente (ventana grande al entrar, con fechas y público) ---------- */
const AV_PUB = [['familias', 'Familias (acudientes)'], ['estudiantes', 'Estudiantes'], ['docentes', 'Docentes'], ['directivos', 'Directivos y administrativos']];
function paramAviso() {
  const a = S.k.aviso_emergente || {}, r = isDir(), dis = r ? '' : 'disabled', pub = a.publico || ['familias', 'estudiantes'];
  return `<div class="panel"><h2>Aviso emergente</h2><p class="muted">Una ventana grande que aparece al entrar a Colegio-IA (una vez al día por persona) entre las fechas que elija. Sirve para el inicio de clases, una reunión de padres o un cambio importante.</p>
    <label class="chk"><input type="checkbox" id="avAct" ${a.activo ? 'checked' : ''} ${dis}> Mostrar el aviso</label>
    <div class="formgrid" style="margin-top:8px">${fIn('avTit', 'Título', a.titulo || '', `maxlength="80" placeholder="Ej.: ¡Bienvenidos al año escolar 2027!" ${dis}`)}${fIn('avDe', 'Desde', a.desde || '', `type="date" ${dis}`)}${fIn('avHa', 'Hasta', a.hasta || '', `type="date" ${dis}`)}</div>
    ${fTa('avTxt', 'Mensaje (los enlaces se abren con un clic)', a.texto || '', 'Escriba el aviso. Puede pegar enlaces, cada uno en su línea.')}
    <p style="margin:10px 0 4px"><strong>¿Quiénes lo ven?</strong></p><div class="cuotas">${AV_PUB.map(([v, l]) => `<label class="chk"><input type="checkbox" class="avPub" value="${v}" ${pub.includes(v) ? 'checked' : ''} ${dis}> ${l}</label>`).join('')}</div>
    ${r ? `<div class="toolbar" style="margin-top:10px"><button class="btn ghost" type="button" onclick="verAvisoPrueba()">Ver cómo se ve</button><button class="btn" type="button" onclick="guardarAviso()">Guardar aviso</button></div>` : ''}</div>`;
}
function leerAvisoForm() { return { activo: $('#avAct').checked, titulo: vv('avTit').trim(), texto: vv('avTxt').trim(), desde: vv('avDe') || null, hasta: vv('avHa') || null, publico: [...document.querySelectorAll('.avPub:checked')].map(x => x.value) }; }
async function guardarAviso() {
  const a = leerAvisoForm();
  if (a.activo) {
    if (a.titulo.length < 3) return toast('Escriba el título del aviso');
    if (!a.texto) return toast('Escriba el mensaje del aviso');
    if (a.texto.length > 1500) return toast(`El mensaje es muy largo (${a.texto.length} letras; máximo 1.500)`);
    if (!a.publico.length) return toast('Marque quiénes ven el aviso');
    if (a.desde && a.hasta && a.hasta < a.desde) return toast('La fecha «Hasta» debe ser después de «Desde»');
  }
  a.v = Date.now();   // cada vez que se guarda, se vuelve a mostrar una vez
  await guardarColegio({ aviso_emergente: a }, a.activo ? 'Aviso guardado: lo verán al entrar' : 'Aviso guardado (apagado)');
}
function avisoHTML(a) { return `<div class="aviso-em">${S.k.logo ? `<img class="aviso-logo" src="${imgSrc(S.k.logo)}" alt="">` : ''}<div class="aviso-txt">${textoRico(a.texto)}</div></div><div class="modal-foot"><button class="btn" type="button" onclick="closeModal()">Entendido</button></div>`; }
function verAvisoPrueba() { const a = leerAvisoForm(); if (!a.titulo || !a.texto) return toast('Escriba el título y el mensaje'); openModal(a.titulo, avisoHTML(a)); }
function publicoMio() { return isFam() ? (isEst() ? 'estudiantes' : 'familias') : isDoc() && !isDir() ? 'docentes' : 'directivos'; }
function mostrarAvisoEmergente() {
  const a = S.k?.aviso_emergente, h = hoy();
  if (!a?.activo || !a.titulo || !a.texto || (a.desde && h < a.desde) || (a.hasta && h > a.hasta) || !(a.publico || []).includes(publicoMio())) return;
  const k = `aviso:${S.k.id}:${a.v || 0}:${h}`;
  try { if (localStorage.getItem(k)) return; localStorage.setItem(k, '1'); } catch {}
  setTimeout(() => { if ($('#modal')?.hidden !== false) openModal(a.titulo, avisoHTML(a)); }, 900);
}

/* =====================================================================
   Registro del colegio con 15 días gratis y embudo de venta de la demostración (entrega 3)
   ===================================================================== */
const PLAN_TXT = { 100: 'Hasta 100 estudiantes', 250: 'De 101 a 250 estudiantes', 500: 'De 251 a 500 estudiantes', 1000: 'De 501 a 1.000 estudiantes' };
const INCLUYE = ['Calificaciones, boletines y libros reglamentarios', 'Asistencia, observador y PIAR', 'Campus virtual con tareas, cuestionarios y gemas', 'Comunicados, mensajes, citas y autorizaciones', 'Estado de cuenta, pagos y tienda del colegio', 'Perfiles para rectoría, coordinación, secretaría, tesorería, docentes, familias y estudiantes'];
const waAsesor = (l = 'Hablar con un asesor') => waBtn(SOPORTE_TEL, 'Hola. Estoy probando Colegio-IA y quiero información para mi colegio.', l);
function planesHTML(cta = true) {
  return `<div class="planes">${PLANES.map((n, i) => `<div class="plan ${i === 1 ? 'plan-dest' : ''}">${i === 1 ? '<span class="plan-tag">Recomendado</span>' : ''}<h3>${PLAN_TXT[n]}</h3>
      <div class="plan-precio">${cop(precioPlan(n))}<small> al mes</small></div><p class="muted">Usuarios ilimitados. Todo incluido.</p></div>`).join('')}</div>
    <p class="muted">Más de 1.000 estudiantes: desde ${cop(590000)} al mes (de 1.001 a 1.100) y ${cop(40000)} adicionales por cada 100 más. La capacitación se cotiza aparte.</p>
    <ul class="incluye">${INCLUYE.map(x => `<li>✓ ${x}</li>`).join('')}</ul>
    ${cta ? `<div class="toolbar"><button class="btn" type="button" onclick="quiereRegistro()">Empezar 15 días gratis</button>${waAsesor()}</div>
    <p class="muted">Sin tarjeta y sin compromiso. Al terminar la prueba, paga en línea con Bold (tarjeta, PSE, Nequi o Bancolombia) y sigue trabajando con todo lo que registró.</p>` : ''}`;
}
function verPlanes() { openModal('Planes de Colegio-IA', planesHTML()); }
// Invitación a contratar al salir de la demostración
function invitacionDemo() {
  return dialogo(`<h2 style="margin-top:0">¿Le gustó Colegio-IA?</h2>
    <p>Registre su colegio y úselo <strong>15 días gratis</strong>, con sus cursos, docentes y familias. No pedimos tarjeta.</p>
    <p class="muted">Desde ${cop(precioPlan(100))} al mes, con usuarios ilimitados y todos los módulos incluidos.</p>
    <div class="modal-foot" style="flex-wrap:wrap"><button class="btn ghost" type="button" onclick="dlgFin('salir')">Salir de la demostración</button>
      <button class="btn ghost" type="button" onclick="dlgFin('planes')">Ver planes</button><button class="btn" type="button" onclick="dlgFin('registro')">Registrar mi colegio gratis</button></div>`);
}
function ctaDemo() {
  // En Mensajes la barra no queda fija: tapaba el botón Enviar (revisión 20 oct)
  return `<div class="cta-demo${view === 'mensajes' ? ' quieta' : ''}"><div><strong>¿Quiere esto para su colegio?</strong> <span class="muted">15 días gratis, sin tarjeta.</span></div>
    <div class="toolbar"><button class="btn sm" type="button" onclick="quiereRegistro()">Registrar mi colegio gratis</button><button class="btn ghost sm" type="button" onclick="verPlanes()">Ver planes</button>${waAsesor('Asesor')}</div></div>`;
}
function quiereRegistro() {
  closeModal(); store.set('regcol', '1');
  if (!me) { store.del('demo'); return setAuth('registro'); }
  if (modo === 'colegio' && ctx) return openModal('Registre su colegio · 15 días gratis', formRegistroHTML());
  authMode = 'colegio'; authScreen();
}
const GR_NIVEL = [['Preescolar', [-2, -1, 0]], ['Primaria', [1, 2, 3, 4, 5]], ['Bachillerato', [6, 7, 8, 9, 10, 11]], ['Bachillerato por ciclos para adultos (CLEI)', [23, 24, 25, 26]]];   // v0.34: ciclos desde el registro
function formRegistroHTML() {
  return `<p class="muted">Usted quedará como rector(a) del colegio con el correo <strong>${esc(me?.email || '')}</strong>. Después podrá invitar a coordinación, secretaría, docentes y familias.</p>
    <div class="formgrid">${fIn('rgNom', 'Nombre del colegio', '', 'maxlength="120" placeholder="Ejemplo: Colegio Nuevo Horizonte"')}${fIn('rgCiu', 'Ciudad o municipio', '', 'maxlength="80"')}
      ${fIn('rgTel', 'Celular o WhatsApp de contacto', '', 'inputmode="tel" maxlength="15"')}
      <label class="field"><span>Número de estudiantes</span><select id="rgPlan" onchange="rgMasBox.hidden=this.value!=='mas'">${PLANES.map(n => opt(n, `${PLAN_TXT[n]} · ${cop(precioPlan(n))} al mes`, 100)).join('')}<option value="mas">Más de 1.000 estudiantes · ${cop(precioPlan(1100))} o más al mes</option></select></label>
      <label class="field" id="rgMasBox" hidden><span>¿Cuántos estudiantes tiene? (hasta 3.000)</span><input id="rgMas" type="number" min="1001" max="3000" step="1" inputmode="numeric" oninput="rgMasVal.textContent=+this.value>1000&&+this.value<=3000?'Plan hasta '+Math.ceil(this.value/100)*100+' estudiantes: '+cop(precioPlan(Math.ceil(this.value/100)*100))+' al mes':''"><small class="muted" id="rgMasVal"></small></label></div>
    <p style="margin:12px 0 4px"><strong>Grados que ofrece</strong> <span class="muted">(se crea un curso "A" por cada grado; luego puede agregar más)</span></p>
    ${GR_NIVEL.map(([n, gs]) => `<div class="rg-niv"><button class="linkbtn" type="button" onclick="document.querySelectorAll('.rgN${gs[0] + 2}').forEach(x=>x.checked=!x.checked)">${n}</button>
      <div class="cuotas">${gs.map(g => `<label class="chk"><input type="checkbox" class="rgGr rgN${gs[0] + 2}" value="${g}"> ${esc(gradoTxt(g))}</label>`).join('')}</div></div>`).join('')}
    <div class="note">✓ 15 días gratis desde hoy &nbsp; ✓ Sin tarjeta &nbsp; ✓ Al terminar, paga en línea con Bold o su información queda guardada</div>
    <p class="err" id="rgErr" role="alert"></p>
    <div class="modal-foot"><button class="btn ghost" type="button" onclick="cancelarRegistro()">Cancelar</button><button class="btn" type="button" id="rgBtn" onclick="registrarColegio()">Crear mi colegio</button></div>`;
}
function cancelarRegistro() { store.del('regcol'); if (modo === 'colegio' && ctx && $('#auth').hidden) return closeModal(); authMode = ctxs.length ? 'login' : 'activar'; if (ctxs.length && ctx) volverApp(); else authScreen(); }
async function registrarColegio() {
  const err = t => { const e = $('#rgErr'); if (e) e.textContent = t; else toast(t); };
  const mas = $('#rgPlan').value === 'mas', nm = +vv('rgMas') || 0;
  if (mas && (nm <= 1000 || nm > 3000)) return err('Escriba cuántos estudiantes tiene (de 1.001 a 3.000). Si tiene más, escríbanos por WhatsApp.');
  const d = { p_nombre: vv('rgNom'), p_ciudad: vv('rgCiu'), p_telefono: vv('rgTel'), p_plan: mas ? Math.ceil(nm / 100) * 100 : +$('#rgPlan').value, p_grados: [...document.querySelectorAll('.rgGr:checked')].map(x => +x.value) };
  if (d.p_nombre.length < 5) return err('Escriba el nombre completo del colegio');
  if (d.p_ciudad.length < 3) return err('Escriba la ciudad o el municipio');
  if (!telOk(d.p_telefono)) return err('Escriba un número de celular o WhatsApp (solo números, de 7 a 13 cifras)');
  if (!d.p_grados.length) return err('Marque los grados que ofrece el colegio');
  // v0.34: aviso si ya hay un colegio registrado con el mismo nombre en la misma ciudad
  if (await q(db.rpc('colegio_nombre_existe', { p_nombre: d.p_nombre, p_ciudad: d.p_ciudad })).catch(() => false) && !(await confirmar(`Ya hay un colegio registrado en Colegio-IA con el nombre «${d.p_nombre.toUpperCase()}» en ${d.p_ciudad.toUpperCase()}. Si es su colegio, pida al rector(a) que le dé acceso con un código (no hace falta registrarlo otra vez). ¿Registrar otro colegio con ese nombre?`, 'Sí, es otro colegio'))) return;
  let r;
  await busy('#rgBtn', async () => { try { r = await q(db.rpc('registrar_colegio', d)); } catch (e) { err(msg(e)); } });
  if (!r) return;
  store.del('regcol'); store.del('demo'); store.set('ctx', r.miembro_id); store.set('bienvenida', r.prueba_hasta);
  closeModal(); authMode = 'login'; await arrancar();
}
function bienvenidaColegio() {
  const f = store.get('bienvenida'); if (!f) return; store.del('bienvenida');
  openModal('¡Su colegio ya está en Colegio-IA!', `<p>La prueba gratis va hasta el <strong>${fechaLarga(f)}</strong>. Estos son los primeros pasos:</p>
    <ol class="pasos"><li><strong>Revise los datos del colegio</strong> y suba el logo (Parametrización › Institución).</li>
      <li><strong>Revise los cursos</strong> que se crearon y el plan de estudios (Parametrización › Cursos y Plan de estudios).</li>
      <li><strong>Ponga las fechas de los periodos y los costos del año</strong> (Parametrización › Periodos y escala, y Costos del año).</li>
      <li><strong>Matricule a los estudiantes</strong> uno por uno o desde Excel con la plantilla (Estudiantes y matrícula).</li>
      <li><strong>Invite a docentes y familias</strong> (Usuarios y accesos): cada uno recibe su código.</li></ol>
    <p class="muted">¿Quiere ayuda para empezar? Escríbanos y le acompañamos.</p>
    <div class="modal-foot" style="flex-wrap:wrap">${waAsesor('Pedir acompañamiento')}<button class="btn ghost" type="button" onclick="closeModal();pagarSuscripcion()">Pagar ya el primer mes</button><button class="btn" type="button" onclick="closeModal();irPtab('inst')">Empezar</button></div>`);
}
// Aviso de la prueba gratis para los directivos (todas las pantallas)
function avisoPrueba() {
  const e = S.estado, d = e.dias_prueba;
  return `<div class="note prueba-note"><strong>Prueba gratis: ${d === 0 ? 'termina hoy' : d === 1 ? 'queda 1 día' : `quedan ${d} días`}</strong> (hasta el ${fechaLarga(e.prueba_hasta)}).
    Para seguir usando Colegio-IA sin interrupciones, pague el primer mes: ${cop(e.valor_mes)}.
    <div class="toolbar" style="margin:8px 0 0">${esRector() ? `<button class="btn sm" type="button" onclick="pagarSuscripcion()">Pagar con Bold</button>${waAsesor()}` : '<span class="muted">El pago lo hace la rectoría.</span>'}</div></div>`;
}
// Superadministrador: colegios registrados por su cuenta
function panelPruebasPlat() {
  if (!pruebas.length) return `<div class="panel"><h2>Colegios registrados desde la app</h2><p class="muted">Aún no hay colegios registrados por su cuenta.</p></div>`;
  return `<div class="panel"><h2>Colegios registrados desde la app (${pruebas.length})</h2><div class="tbl"><table><thead><tr><th>Colegio</th><th>Registró</th><th>Fecha</th><th>Estado</th><th>Estudiantes</th><th></th></tr></thead><tbody>
    ${pruebas.map(p => `<tr><td><strong>${esc(p.nombre)}</strong><br><span class="muted">${esc(p.ciudad || '')} · plan ${p.plan_max}</span></td><td>${esc(p.rector || '')}<br><span class="muted">${esc(p.email || '')}</span></td><td>${fmtF(p.creado)}</td>
      <td>${p.pagos ? '<span class="tag ok-t">Pagando</span>' : p.en_prueba && p.dias > 0 ? `<span class="tag t2">Prueba: ${p.dias} ${p.dias === 1 ? 'día' : 'días'}</span>` : '<span class="tag t3">Prueba terminada</span>'}</td><td>${p.estudiantes}</td>
      <td>${p.tel ? waBtn(p.tel, `Hola, ${(p.rector || '').split(' ')[0]}. Le escribimos de Colegio-IA para acompañarle en la prueba de ${p.nombre}.`, 'WhatsApp') : ''}</td></tr>`).join('')}</tbody></table></div></div>`;
}

/* =====================================================================
   Pagos de las familias con el Bold propio del colegio (pago en línea que se registra solo)
   ===================================================================== */
let boldOrdenes = [], boldVerif = 0, boldDup = [];
async function cargarBoldScript() {
  if (!window.BoldCheckout) await new Promise((ok, ko) => { const sc = document.createElement('script'); sc.src = 'https://checkout.bold.co/library/boldPaymentButton.js'; sc.onload = ok; sc.onerror = ko; document.head.appendChild(sc); });
}
function panelBoldColegio() {
  const k = S.k, r = esRector();
  return `<div class="panel"><h2>Pago en línea con el Bold del colegio</h2>
    <p class="muted">Conecte la cuenta de Bold del colegio y las familias pagarán sus cuotas en línea (tarjeta, PSE, Nequi o Bancolombia) desde su estado de cuenta, sin enviar comprobantes. Cada pago aprobado se registra solo, con su recibo, y la familia recupera el acceso completo.</p>
    ${k.demo ? '<div class="note">En el colegio de demostración no se conectan llaves reales.</div>' : k.pago_bold_auto
      ? `<p><span class="tag ok-t">✓ Conectado</span> Llave de identidad terminada en <strong>…${esc((k.bold_llave_id || '').slice(-6))}</strong>.</p>${r ? '<div class="toolbar"><button class="btn ghost" type="button" onclick="formBoldColegio()">Cambiar llaves</button><button class="btn ghost" type="button" onclick="quitarBoldColegio()">Desconectar</button></div>' : ''}`
      : r ? '<div class="toolbar"><button class="btn" type="button" onclick="formBoldColegio()">Conectar el Bold del colegio</button></div>' : '<p class="muted">Solo el rector o la rectora pueden conectar el Bold del colegio.</p>'}</div>`;
}
function formBoldColegio() {
  openModal('Conectar el Bold del colegio', `<ol class="pasos"><li>Entre al panel de Bold del colegio (bold.co) con la cuenta del colegio.</li>
      <li>Busque la sección de <strong>integraciones</strong> y el <strong>Botón de pagos</strong>: allí están la <strong>llave de identidad</strong> y la <strong>llave secreta</strong>.</li>
      <li>Copie cada una y péguela aquí.</li></ol>
    <div class="formgrid">${fIn('bkId', 'Llave de identidad', '', 'autocomplete="off" spellcheck="false"')}
      <label class="field"><span>Llave secreta</span><span class="pw"><input id="bkSe" type="password" autocomplete="new-password" spellcheck="false">${ojo('bkSe', true)}</span></label></div>
    <p class="muted">La llave secreta queda guardada en la base de datos y nadie la vuelve a ver en la aplicación, ni siquiera el rector: solo la usa el servidor para firmar los pagos.</p>
    <div class="modal-foot"><button class="btn ghost" type="button" onclick="closeModal()">Cancelar</button><button class="btn" type="button" id="bkBtn" onclick="guardarBoldColegio()">Conectar</button></div>`);
}
async function guardarBoldColegio() {
  const l = vv('bkId'), s = $('#bkSe').value.trim();
  if (!l || !s) return toast('Pegue las dos llaves');
  const r = await busy('#bkBtn', () => guard(() => q(db.rpc('bold_colegio_guardar', { p_colegio: ctx.colegio_id, p_llave_id: l, p_secreto: s })), 'Bold del colegio conectado'));
  if (r === undefined) return;
  closeModal(); S.k = await leerColegio(ctx.colegio_id); render();
}
async function quitarBoldColegio() {
  if (!(await confirmar('¿Desconectar el Bold del colegio? Las familias ya no podrán pagar en línea con él.', 'Sí, desconectar'))) return;
  if (await guard(() => q(db.rpc('bold_colegio_quitar', { p_colegio: ctx.colegio_id })), 'Bold desconectado') === undefined) return;
  S.k = await leerColegio(ctx.colegio_id); render();
}
// Familia: pagar las cuotas marcadas
const ESTADO_ORDEN = { Pendiente: '<span class="tag t2">En verificación</span>', Aprobada: '<span class="tag ok-t">Pagado</span>', Rechazada: '<span class="tag t3">Rechazado por Bold</span>', 'Sin completar': '<span class="tag">Sin completar</span>', Duplicado: '<span class="tag t3">Pagado dos veces: el colegio lo revisa y le abona o devuelve el valor</span>' };
function bloqueBoldFam() {
  const cs = cuotasFam();
  return `<div class="medio medio-bold"><h3>En línea con Bold</h3><p class="muted">Tarjeta, PSE, Nequi o Bancolombia. El pago se registra solo: no necesita enviar comprobante.</p>
    ${cs.length ? `<div class="cuotas">${cs.map((x, i) => `<label class="chk"><input type="checkbox" class="bCuota" value="${i}" onchange="sumarBold()"${x.vencido ? ' checked' : ''}> ${esc(x.concepto)}${x.mes ? ' ' + MESES[x.mes] : ''} ${x.anioCobro || cuenta.anio} <span class="muted">${cop(x.saldo)}</span></label>`).join('')}</div>
      <p style="margin:10px 0 6px">Total a pagar: <strong id="bTot">${cop(cs.filter(x => x.vencido).reduce((a, x) => a + +x.saldo, 0))}</strong></p>
      <button class="btn" type="button" id="bBtn" onclick="pagarBoldFam()">Pagar con Bold</button>
      <p class="muted" style="margin-top:6px"><strong>Si ya pagó, no pague de nuevo:</strong> el recibo aparece aquí en unos minutos. Si Nequi falla, use PSE o tarjeta.</p>` : '<p>No tiene cuotas pendientes.</p>'}
    ${boldOrdenes.length ? `<h4 style="margin:14px 0 4px">Sus pagos en línea</h4><ul class="list">${boldOrdenes.slice(0, 5).map(o => `<li>${fechaHoraTxt(o.creado_en)} · ${cop(o.valor)} ${ESTADO_ORDEN[o.estado] || ''}${o.estado === 'Pendiente' ? '<br><span class="muted">Si Bold aprobó el pago, el colegio lo registra en minutos y le llega el recibo.</span>' : ''}${o.recibo ? ` · Recibo No. ${o.recibo}` : ''}${+o.abonado > 0 ? `<br><span class="muted">Ya estaba pagado: ${cop(o.abonado)} se abonaron a sus siguientes cuotas.</span>` : ''}</li>`).join('')}</ul>` : ''}</div>`;
}
const marcadasBold = () => [...document.querySelectorAll('.bCuota:checked')].map(c => cuotasFam()[+c.value]).filter(Boolean);
function sumarBold() { const t = $('#bTot'); if (t) t.textContent = cop(marcadasBold().reduce((a, x) => a + +x.saldo, 0)); }
async function pagarBoldFam() {
  const m = marcadasBold(); if (!m.length) return toast('Marque las cuotas que va a pagar');
  const items = m.map(x => ({ concepto_id: x.concepto_id, anio: x.anioCobro || cuenta.anio, mes: x.mes }));
  await busy('#bBtn', async () => {
    const d = await guard(() => q(db.rpc('bold_familia_orden', { p_est: propio(), p_items: items }))); if (!d) return;
    try {
      await cargarBoldScript();
      new window.BoldCheckout({ orderId: d.orderId, currency: d.currency, amount: String(d.amount), apiKey: d.apiKey, integritySignature: d.signature, description: d.description, redirectionUrl: location.origin + '/' }).open();
    } catch { toast('No se pudo abrir el pago con Bold. Intente de nuevo o use otro medio de pago.'); }
  });
}
async function cargarOrdenesFam() { boldOrdenes = S.k.pago_bold_auto ? await q(db.from('bold_ordenes').select('orden,valor,estado,creado_en,recibo,abonado').eq('estudiante_id', propio()).order('creado_en', { ascending: false }).limit(10)).catch(() => []) : []; }
// Tesorería, secretaría y rectoría: la app consulta a Bold las órdenes pendientes y registra las aprobadas
async function verificarBold(forzar) {
  if (!manejaPagos() || !S.k?.pago_bold_auto || !S.k.bold_llave_id) return 0;
  if (!forzar && Date.now() - boldVerif < 120000) return 0;
  boldVerif = Date.now();
  const desde = new Date(Date.now() - 10 * 864e5).toISOString();
  const pend = await q(db.from('bold_ordenes').select('orden,valor,creado_en').eq('colegio_id', ctx.colegio_id).eq('estado', 'Pendiente').gte('creado_en', desde).order('creado_en').limit(40));
  let ok = 0, fallos = 0;
  for (const o of pend) {
    let est = null, total = 0, ref = '';
    try {
      const r = await fetch('https://payments.api.bold.co/v2/payment-voucher/' + encodeURIComponent(o.orden), { headers: { Authorization: 'x-api-key ' + S.k.bold_llave_id } });
      if (r.status === 404) est = 'NO_ENCONTRADA';
      else if (r.ok) { const d = await r.json(); est = String(d.payment_status || d.status || '').toUpperCase(); total = +(d.total ?? d.amount?.total ?? d.amount ?? 0); ref = d.payment_id || d.transaction_id || ''; }
      else { fallos++; boldErr = r.status === 401 || r.status === 403 ? 'Bold no aceptó la llave de identidad del colegio (revísela en Parametrización › Costos)' : 'Bold respondió con error ' + r.status; }
    } catch { fallos++; boldErr = 'No hubo conexión con Bold'; continue; }
    if (!est) continue;
    const res = await q(db.rpc('bold_familia_aplicar', { p_orden: o.orden, p_estado: est, p_valor: total, p_ref: String(ref) })).catch(e => { console.warn(e); fallos++; boldErr = e?.message || 'Error al registrar el pago'; return null; });
    if (res?.estado === 'Aprobada' && !res.repetido) ok++;
  }
  if (ok) toast(`Se registraron ${ok} ${ok === 1 ? 'pago en línea' : 'pagos en línea'} de familias con Bold`);
  boldFallos = fallos;
  if (fallos && forzar) toast(`No se pudo verificar ${fallos} ${fallos === 1 ? 'orden' : 'órdenes'} con Bold: ${boldErr}. Intente más tarde o revise su panel de Bold.`);
  boldDup = await q(db.from('bold_ordenes').select('orden,valor,estado,creado_en,estudiante_id,bold_ref').eq('colegio_id', ctx.colegio_id).eq('estado', 'Duplicado').gte('creado_en', new Date(Date.now() - 30 * 864e5).toISOString()).order('creado_en', { ascending: false })).catch(() => []);
  return ok;
}
function panelBoldStaff() {
  if (!S.k.pago_bold_auto) return '';
  const avF = boldFallos ? `<div class="panel"><p><strong>⚠ No se pudo verificar ${boldFallos} ${boldFallos === 1 ? 'orden' : 'órdenes'} con Bold.</strong> ${esc(boldErr)}</p></div>` : '';
  const dup = boldDup.length ? `<div class="panel"><h2>Pagos en línea duplicados <span class="badge">${boldDup.length}</span></h2><p class="muted">Bold aprobó estos pagos, pero las cuotas ya estaban pagadas. Devuelva el dinero a la familia desde el panel de Bold.</p>
    <ul class="list">${boldDup.map(o => { const e = est(o.estudiante_id); return `<li><strong>${esc(e ? nom(e) : '')}</strong> · ${cop(o.valor)} · ${fechaHoraTxt(o.creado_en)} · orden <span class="code">${esc(o.orden)}</span>${o.bold_ref ? ` · Bold ${esc(o.bold_ref)}` : ''}</li>`; }).join('')}</ul></div>` : '';
  if (!boldOrdenes.length) return avF + dup;
  return avF + dup + `<div class="panel"><h2>Pagos en línea con Bold en verificación <span class="badge">${boldOrdenes.length}</span></h2>
    <p class="muted">Colegio-IA consulta a Bold cada vez que alguien de tesorería, secretaría o rectoría abre esta pantalla y registra solo los pagos aprobados. Si un pago aparece aprobado en su panel de Bold y sigue aquí, regístrelo a mano.</p>
    <div class="tbl"><table><thead><tr><th>Estudiante</th><th>Fecha</th><th>Valor</th><th>Orden</th><th></th></tr></thead><tbody>
    ${boldOrdenes.map(o => { const e = est(o.estudiante_id); return `<tr><td>${esc(e ? nom(e) : '')}</td><td>${fechaHoraTxt(o.creado_en)}</td><td>${cop(o.valor)}</td><td><span class="code">${esc(o.orden)}</span></td>
      <td><button class="btn ghost sm" type="button" onclick="manualBold('${o.orden}')">Registrar a mano</button></td></tr>`; }).join('')}</tbody></table></div>
    <div class="toolbar"><button class="btn sm" type="button" onclick="verificarBoldAhora()">Verificar ahora con Bold</button></div></div>`;
}
let boldFallos = 0, boldErr = '';
async function verificarBoldAhora() { const n = await guard(() => verificarBold(true)); if (n == null) return; if (!n && !boldFallos) toast('No hay pagos nuevos aprobados'); await prepPagos(); render(); }
async function manualBold(orden) {
  const ref = await pedirTexto(`Confirme que el pago de la orden ${orden} aparece APROBADO en el panel de Bold del colegio y escriba la referencia de Bold:`, 'Referencia de la transacción');
  if (!ref) return;
  const r = await guard(() => q(db.rpc('bold_familia_aplicar', { p_orden: orden, p_estado: 'MANUAL', p_valor: 0, p_ref: ref })));
  if (r) { toast(`Pago registrado. Recibo No. ${r.recibo}`); await prepPagos(); render(); }
}

/* =====================================================================
   Exponer funciones usadas en el HTML y arrancar
   ===================================================================== */
Object.assign(window, { formBoldColegio, guardarBoldColegio, quitarBoldColegio, sumarBold, pagarBoldFam, verificarBoldAhora, manualBold, verPlanes, quiereRegistro, registrarColegio, cancelarRegistro, abrirItem, entregarTarea, enviarCuestionario, campusSel, formUnidad, guardarUnidad, borrarUnidad, elegirTipo, formItem, guardarItem, borrarItem, editorPreguntas, agregarPregunta, quitarPregunta, masOpcion, guardarPreguntas, verEntregas, calificarEntrega, darParticipacion, guardarCampusCfg,
  subirFirma, guardarColegio, guardarAtencion, revisarDiaCita, formGradosAsig, guardarGradosAsig, toggleSec, volver, dlgFin, agregarCarrito, quitarCarrito, cambiarCant, hacerPedido, formComprobantePed, enviarComprobantePed, cancelarPedidoFam, reciboPedido, verPedido, cambiarEstadoPed, listaPreparar, formProducto, guardarProducto, borrarProducto, guardarTienda, encenderTienda, verUtiles, copiarUtiles, guardarUtiles, imprimirGraficos,
  llenarEsts, verAvisos, abrirHilo, enviarMensaje, nuevoMensaje, formAutorizacion, guardarAut, responderAut, detalleAut, borrarAut, formCita, guardarCita, formConfirmarCita, confirmarCita, estadoCita, elegirPerfil, salirApp, verFotoEl, subirFotosClase, borrarFotoClase, editarPieFoto, moverAsig, formEditarEvento, guardarEvento, subirFotoEst, imprimirCarnet, formContacto, guardarContacto, borrarContacto, filtrarFilas, verCarnet, subirFotoEstModal, guardarRedes, quiereDemo, entrarDemo, store, setPorClase, agregarFrase, exportarEstudiantes, exportarCartera, exportarPlanilla, detalleFallas, detalleAsig,
  formActividad, guardarActividad, borrarActividad, setNotaAct, formRecup, guardarRecup, borrarRecup,
  formComunicado, destCom, guardarComunicado, marcarLeido, verLecturas, borrarComunicado, copiarCom,
  guardarHorario, verBoletin, formExcusaStaff, guardarExcusaStaff, guardarPlanColegio, formPlanColegio, previewPago, enviarExcusa, verSoporte, revisarExcusa,
  verComprobante, confirmarComp, rechazarComp, enviarComprobante, sumarCuotas, pazYSalvo, certAnteriores, certAnio,
  planillaDoc, recordarDoc, guardarDiaLimite, guardarLogros, setLogro, formPagoSusc, guardarPagoSusc, abrirObs, guardarObs, borrarObs, setSegObs, observadorHTML, verObservador,
  sel, go, render, refrescar, closeModal, showDocs, printDocs, boletinHTML, copiar,
  setAuth, doLogin, doRegistro, doActivar, doLogout, volverApp, irPlataforma, entrarContexto,
  drawEst, formEst, guardarEst, toggleRetiro, formFamilia, invitar, verInvitacion, nuevoCodigo, toggleMiembro,
  formUsuario, formGruposDoc, guardarGruposDoc, cambiarGrupo, setNota, setNotaPre, setAsis, setObs,
  imprimirBoletin, boletinesGrupo, formGrupo, guardarGrupo, borrarGrupo, editAsig, nuevaAsig, borrarAsig,
  formColegio, crearColegio, toggleColegio, irColegio,
  accionEst, agregarAcud, guardarRetiro, libroMatricula, irPtab, guardarInst, subirLogo, quitarLogo, cambiarNumPeriodos, guardarPeriodos, guardarPeriodosCiclos,
  guardarResolucion, formConcepto, guardarConcepto, setCierre, confirmarCierre, abrirCuenta, registrarPago, anularPago, reciboPago,
  imprimirCartera, guardarMediosPago, cambiarAnioCartera, cambiarPerfilDemo, pagarSuscripcion, pagarBoldSusc, copiarTexto, reciboSusc, revisarCompPlat, decidirCompPlat, formPagadoHasta, guardarPagadoHasta, guardarCfgPlat, abrirPiar, guardarPiar, piarHTML, formRetiro,
});
Object.assign(window, { marcarPiar, guardarMarcaPiar, calcularHoras, imprimirHorario, bancoPreguntas, ponerTema, toast, dlgFin, previaImg, conFecha, fhTxt, guardarPermisos, permisosDefecto, pedirCambioAut, resolverCambioAut, campusTab, formCurso, guardarCurso, reiniciarCurso, copiarUnidad, hacerCopiaUnidad });
Object.assign(window, { cpAsigs, guardarAviso, verAvisoPrueba });   // v0.46.0
Object.assign(window, { flashOk, admNombreColegio, cargarRet });   // v0.34
Object.assign(window, { matricularAnt, matAntiguos, matNuevo, guardarNuevoSig, verComoEst, entrarVista, salirVista });   // v0.40–0.42
resetS();
admTomarEnlace();
verifTomarEnlace();
try { const u = new URL(location.href), ir = u.searchParams.get('ir'); if (ir && /^[a-z]+$/.test(ir)) { sessionStorage.setItem('genesis:ir', ir); u.searchParams.delete('ir'); history.replaceState(null, '', u.pathname + (u.search || '') + u.hash); } } catch {}
arrancar();

/* =====================================================================
   Documentos que la familia paga antes de descargarlos (revisión 21 oct, SQL 032)
   El colegio fija el precio de cada documento (0 = gratis). La familia lo pide, paga y el documento se libera solo:
   con Bold al confirmarse el pago en línea; con llave Bre-B o transferencia al confirmar tesorería el comprobante.
   ===================================================================== */
const DOC_TIPOS = [
  ['boletin', 'Boletín (informe académico) de cada periodo', 'Uno por cada periodo. Una vez pagado, queda disponible siempre.'],
  ['constancia', 'Constancia de estudio', 'Certifica que el estudiante está matriculado este año. Se descarga durante 30 días.'],
  ['certificado', 'Constancia con calificaciones', 'Con las calificaciones del año en curso. Se descarga durante 30 días.'],
  ['anteriores', 'Certificado de un año anterior', 'Calificaciones de un año ya cerrado. Una vez pagado, queda disponible siempre.'],
  ['pazysalvo', 'Paz y salvo', 'Solo si no tiene saldo pendiente a la fecha (ni vencido ni que venza hoy). Se descarga durante 30 días.'],
  ['retiro', 'Constancia de retiro (SIMAT)', 'Solo para estudiantes retirados. Se descarga durante 30 días.'],
];
const DOC_TXT = Object.fromEntries(DOC_TIPOS.map(([k, l]) => [k, l]));
const docPrecio = t => Math.max(0, +((S.k?.doc_precios || {})[t] || 0));
const DOC_COLS = 'id,estudiante_id,tipo,periodo,anio,valor,medio,estado,referencia,con_comprobante,respuesta,bold_orden,creado_nombre,atendido_nombre,creado_en,pagado_en,recibo';
let docSols = [], docHist = [];
const docVigente = d => d.estado === 'Pagado' && (['boletin', 'anteriores'].includes(d.tipo) || Date.now() - new Date(d.pagado_en).getTime() < 30 * 864e5);
const docPagado = (eid, tipo, periodo, anio) => docPrecio(tipo) === 0 || docSols.some(d => d.estudiante_id === eid && d.tipo === tipo && docVigente(d)
  && (tipo !== 'boletin' || d.periodo === periodo) && (tipo !== 'anteriores' || d.anio === anio));
async function cargarDocSols(eid) { docSols = await q(db.from('doc_solicitudes').select(DOC_COLS).eq('estudiante_id', eid).order('creado_en', { ascending: false }).limit(60)).catch(() => []); }
async function prepDocumentos() {
  const e = propio(); if (!e) return;
  await Promise.all([cargarDocSols(e), cargarOrdenesFam(), est(e)?.grupo_id ? cargarGrupo(est(e).grupo_id).catch(() => {}) : null, q(db.from('historial').select('anio,grado').eq('estudiante_id', e).order('anio')).then(h => docHist = h).catch(() => docHist = [])]);
}
const DOC_ESTADO = { 'Por pagar': '<span class="tag t2">Por pagar</span>', 'Por confirmar': '<span class="tag t2">Comprobante enviado: el colegio lo está revisando</span>', Pagado: '<span class="tag ok-t">Pagado</span>', Cancelado: '<span class="tag">Cancelado</span>' };
const boldPend = d => !!d.bold_orden && boldOrdenes.some(o => o.orden === d.bold_orden && o.estado === 'Pendiente');
const docNombre = d => DOC_TXT[d.tipo].replace(' de cada periodo', '') + (d.tipo === 'boletin' ? ` · periodo ${d.periodo}` : d.tipo === 'anteriores' ? ` · año ${d.anio}` : '');
function vDocumentos() {
  const eid = propio(), e = est(eid); if (!e) return head('Documentos') + '<div class="panel empty">No hay estudiante seleccionado.</div>';
  const pend = docSols.filter(d => ['Por pagar', 'Por confirmar'].includes(d.estado)), listos = docSols.filter(docVigente);
  const fila = ([t, l, d]) => {
    const p = docPrecio(t);
    if (t === 'retiro' && e.estado === 'Activo') return '';
    // v0.34: solo se piden (y pagan) boletines de periodos ya publicados
    // v0.35: y solo de periodos en los que el estudiante tiene calificaciones (no se vende un boletín vacío)
    const gE = grupo(e.grupo_id), pubs = perG(gE).filter(p => perPublicado(gE, p.n) && conNotas(e.id, p.n)).map(p => p.n);
    const accion = t === 'boletin' ? (pubs.length ? `<select id="dsP" aria-label="Periodo">${pubs.map(n => opt(n, 'Periodo ' + n, Math.max(...pubs))).join('')}</select> <button class="btn sm" type="button" onclick="pedirDoc('boletin')">Pedir</button>` : '<span class="muted">Aún no hay boletines publicados con calificaciones: cada uno se publica cuando termina su periodo</span>')
      : t === 'anteriores' ? (docHist.length ? `<select id="dsA" aria-label="Año">${docHist.map(h => opt(h.anio, h.anio)).join('')}</select> <button class="btn sm" type="button" onclick="pedirDoc('anteriores')">Pedir</button>` : '<span class="muted">Aún no hay años anteriores</span>')
      : pend.some(d => d.tipo === t) ? '<span class="muted">Ya lo pidió: está arriba, en «Por pagar o en revisión»</span>' : `<button class="btn sm" type="button" onclick="pedirDoc('${t}')">${t === 'pazysalvo' ? 'Obtener el paz y salvo' : p ? 'Pedir' : 'Descargar'}</button>`;
    return `<tr><td><strong>${l}</strong><br><span class="muted">${d}</span></td><td style="white-space:nowrap">${p ? cop(p) : 'Gratis'}</td><td style="white-space:nowrap">${accion}</td></tr>`;
  };
  return head('Documentos', `Documentos de ${esc(nom(e))}. Primero se paga y el documento queda listo para descargar.`) +
    (pend.length ? `<div class="panel"><h2>Por pagar o en revisión</h2><ul class="list">${pend.map(d => `<li><div><strong>${esc(docNombre(d))}</strong> · ${cop(d.valor)} ${DOC_ESTADO[d.estado]}${d.respuesta ? `<br><span class="muted">Respuesta del colegio: ${esc(d.respuesta)}</span>` : ''}</div>
      ${d.estado === 'Por pagar' && boldPend(d) ? '<div class="note" style="margin:6px 0 0">Pago en línea en verificación: si Bold lo aprobó, el documento se libera solo en unos minutos.</div>' : d.estado === 'Por pagar' ? `<div class="toolbar" style="margin:6px 0 0"><button class="btn sm" type="button" onclick="pagarDoc('${d.id}')">Pagar</button><button class="btn ghost sm" type="button" onclick="cancelarDoc('${d.id}')">Cancelar</button></div>` : ''}</li>`).join('')}</ul></div>` : '') +
    (listos.length ? `<div class="panel"><h2>Listos para descargar</h2><ul class="list">${listos.map(d => `<li style="display:flex;justify-content:space-between;gap:10px;align-items:center;flex-wrap:wrap"><span><strong>${esc(docNombre(d))}</strong> <span class="tag ok-t">${d.medio === 'gratis' ? 'Gratis' : 'Pagado'}</span>${['boletin', 'anteriores'].includes(d.tipo) ? '' : `<br><span class="muted">Disponible hasta el ${fmtF(new Date(new Date(d.pagado_en).getTime() + 30 * 864e5).toISOString().slice(0, 10))}</span>`}</span>
      ${d.tipo === 'boletin' && !perPublicado(grupo(e.grupo_id), d.periodo) ? `<span class="muted">Se publica cuando termine el periodo${(() => { const pp = perG(grupo(e.grupo_id)).find(x => x.n === d.periodo); return pp?.cierre || pp?.fin ? ` (${fmtF(pp.cierre || pp.fin)})` : ''; })()}</span>` : `<button class="btn sm" type="button" onclick="descargarDoc('${d.tipo}',${d.periodo || 0},${d.anio})">${d.tipo === 'pazysalvo' ? 'Obtener el paz y salvo' : 'Descargar'}</button>`}</li>`).join('')}</ul></div>` : '') +
    `<div class="panel"><h2>Pedir un documento</h2><div class="tbl fija-der"><table><thead><tr><th>Documento</th><th>Valor</th><th></th></tr></thead><tbody>${DOC_TIPOS.map(fila).join('')}</tbody></table></div>
      <p class="muted">${[S.k.pago_bold_auto ? 'Con Bold el documento se libera solo cuando el pago queda aprobado.' : '', S.k.pago_llave && S.k.pago_llave_valor ? 'Con llave Bre-B o transferencia, envíe el comprobante: el documento se libera cuando tesorería lo confirma.' : '', S.k.pago_efectivo ? 'En efectivo, pague en la caja del colegio: el documento se libera cuando tesorería registra el pago.' : ''].filter(Boolean).join(' ')}</p></div>`;
}
const mediosDoc = () => [S.k.pago_bold_auto ? ['bold', 'En línea con Bold (PSE, Nequi o tarjeta): se libera solo'] : null, S.k.pago_llave && S.k.pago_llave_valor ? ['llave', 'Llave Bre-B o transferencia: enviar comprobante'] : null, S.k.pago_efectivo ? ['efectivo', 'Efectivo en la caja del colegio'] : null].filter(Boolean);
async function pedirDoc(tipo, periodo, anio) {
  const eid = propio(); periodo = periodo || (tipo === 'boletin' ? +($('#dsP')?.value || sel.p || 1) : null); anio = anio || (tipo === 'anteriores' ? +$('#dsA')?.value : S.k.anio);
  if (tipo === 'boletin' && !perPublicado(grupo(est(eid)?.grupo_id), periodo)) return toast('Ese boletín aún no está publicado: se publica cuando termine el periodo y se cierre la digitación de calificaciones');
  if (tipo === 'boletin' && !conNotas(eid, periodo)) return toast(`El periodo ${periodo} no tiene calificaciones registradas: el boletín saldría vacío`);
  // v0.35: con saldo, un solo mensaje (la ventana del paz y salvo, que ofrece ver el detalle), sin pedir ni cobrar nada
  if (tipo === 'pazysalvo') {
    if (!(await guard(async () => { await cargarCuenta(eid); return true; }))) return;
    const venc = [...(cuenta.prevFilas || []), ...cuenta.filas.filter(x => esVenc(x, cuenta.anio))].reduce((a, x) => a + +x.saldo, 0);
    if (venc > 0) return pazYSalvo(eid);
  }
  if (docPagado(eid, tipo, periodo, anio)) {
    if (docPrecio(tipo) === 0) await guard(() => q(db.rpc('pedir_documento', { p_est: eid, p_tipo: tipo, p_periodo: periodo, p_anio: anio, p_medio: null })));
    return descargarDoc(tipo, periodo, anio);
  }
  const ms = mediosDoc(); if (!ms.length) return toast('El colegio aún no ha configurado los medios de pago. Comuníquese con la secretaría');
  openModal(`Pedir: ${DOC_TXT[tipo].replace(' de cada periodo', '')}${tipo === 'boletin' ? ' · periodo ' + periodo : tipo === 'anteriores' ? ' · año ' + anio : ''}`,
    `<p>Valor: <strong>${cop(docPrecio(tipo))}</strong>. Elija cómo va a pagar:</p><div class="cuotas">${ms.map(([v, l], i) => `<label class="chk"><input type="radio" name="dsM" value="${v}" ${i ? '' : 'checked'}> ${l}</label>`).join('')}</div>
    <div class="modal-foot"><button class="btn ghost" type="button" onclick="closeModal()">Cancelar</button><button class="btn" type="button" id="dsBtn" onclick="crearDoc('${tipo}',${periodo || 'null'},${anio || 'null'})">Continuar</button></div>`);
}
async function crearDoc(tipo, periodo, anio) {
  const medio = document.querySelector('input[name=dsM]:checked')?.value;
  const d = await busy('#dsBtn', () => guard(() => q(db.rpc('pedir_documento', { p_est: propio(), p_tipo: tipo, p_periodo: periodo, p_anio: anio, p_medio: medio }))));
  if (!d) return;
  closeModal(); await cargarDocSols(propio());
  if (d.estado === 'Pagado') { render(); return descargarDoc(tipo, periodo, anio); }
  pagarDoc(d.id);
}
function pagarDoc(id) {
  const d = docSols.find(x => x.id === id); if (!d) return;
  if (d.medio === 'bold' && S.k.pago_bold_auto) return pagarDocBold(id);
  if (d.medio === 'efectivo') { render(); return openModal('Pago en efectivo', `<p>Pague <strong>${cop(d.valor)}</strong> en la caja del colegio${S.k.pago_efectivo_texto ? ` (${esc(S.k.pago_efectivo_texto)})` : ''} y diga que es para: <strong>${esc(docNombre(d))}</strong> de ${esc(nom(est(d.estudiante_id)))}.</p><p class="muted">Cuando tesorería registre el pago, el documento aparecerá en "Listos para descargar".</p><div class="modal-foot"><button class="btn" type="button" onclick="closeModal()">Entendido</button></div>`); }
  openModal('Pagar con llave Bre-B o transferencia', `<p>Transfiera <strong>${cop(d.valor)}</strong> a la llave Bre-B <strong class="code">${esc(S.k.pago_llave_valor || '')}</strong>${S.k.pago_llave_titular ? ` (a nombre de ${esc(S.k.pago_llave_titular)})` : ''}.</p>
    <p>Luego envíe aquí el comprobante. Cuando tesorería lo confirme, el documento queda listo para descargar.</p>
    <div class="formgrid">${fIn('dsRef', 'Número de referencia o aprobación', '')}<label class="field full"><span>Foto o captura del comprobante</span><input type="file" id="dsImg" accept="image/*"></label></div>
    <div class="modal-foot"><button class="btn ghost" type="button" onclick="closeModal();render()">Después</button><button class="btn" type="button" id="dsCBtn" onclick="enviarComprobanteDoc('${id}')">Enviar comprobante</button></div>`);
}
async function enviarComprobanteDoc(id) {
  const ok = await busy('#dsCBtn', () => guard(async () => { const f = $('#dsImg')?.files[0], img = f ? await leerImagen(f, 1100) : null; await q(db.rpc('doc_comprobante', { p_id: id, p_imagen: img, p_referencia: vv('dsRef') })); return true; }, 'Comprobante enviado. Le avisaremos cuando el documento esté listo'));
  if (ok) { closeModal(); await cargarDocSols(propio()); render(); }
}
async function pagarDocBold(id) {
  const d = await guard(() => q(db.rpc('doc_bold_orden', { p_id: id }))); if (!d) return;
  try {
    await cargarBoldScript();
    new window.BoldCheckout({ orderId: d.orderId, currency: d.currency, amount: String(d.amount), apiKey: d.apiKey, integritySignature: d.signature, description: d.description, redirectionUrl: location.origin + '/' }).open();
  } catch { toast('No se pudo abrir el pago con Bold. Intente de nuevo o use otro medio de pago.'); }
}
async function cancelarDoc(id) {
  if (!(await confirmar('¿Cancelar este documento? Podrá pedirlo de nuevo cuando quiera.', 'Sí, cancelar'))) return;
  if (await guard(async () => { await q(db.rpc('doc_estado', { p_id: id, p_estado: 'Cancelado', p_respuesta: null })); return true; }, 'Cancelado')) { await cargarDocSols(propio()); render(); }
}
// Genera el documento ya pagado
async function descargarDoc(tipo, periodo, anio) {
  const eid = propio(), e = est(eid);
  if (!docPagado(eid, tipo, periodo, anio)) return toast('Primero debe pagar este documento');
  if (tipo === 'boletin' && !perPublicado(grupo(e.grupo_id), periodo)) return toast('Ese boletín aún no está publicado: se publica cuando termine el periodo y se cierre la digitación de calificaciones');
  if (!(await guard(async () => { await prepDocsEst([eid]); if (['boletin', 'certificado'].includes(tipo)) await cargarGrupo(e.grupo_id); return true; }))) return;
  if (tipo === 'boletin') return showDocs(boletinHTML(eid, periodo), 'Boletín', nomArchivo(`Boletín P${periodo}`, e));
  if (tipo === 'constancia') return verDocSellado(constancia(eid, anio), 'Constancia de estudio', nomArchivo('Constancia de estudio', e), 'constancia', eid, anio || S.k.anio, { grado: grupo(e.grupo_id)?.nombre || '', estado: e.estado });
  if (tipo === 'certificado' && e.estado === 'Graduado') { const ua = await ultimoAnioHist(eid); if (ua) return certAnio(eid, ua); }
  if (tipo === 'certificado') return verDocSellado(certificado(eid), 'Constancia con calificaciones', nomArchivo('Constancia con calificaciones', e), 'certificado', eid, S.k.anio, { grado: grupo(e.grupo_id)?.nombre || '' });
  if (tipo === 'anteriores') return certAnio(eid, anio);
  if (tipo === 'retiro') return e.estado === 'Activo' ? showDocs(constanciaRetiro(eid), 'Constancia de retiro', nomArchivo('Constancia de retiro', e)) : verDocSellado(constanciaRetiro(eid), 'Constancia de retiro', nomArchivo('Constancia de retiro', e), 'retiro', eid, S.k.anio, { fecha_retiro: e.fecha_retiro || '' });
  if (tipo === 'pazysalvo') { await guard(() => cargarCuenta(eid)); return pazYSalvo(eid); }
}
// Constancia de retiro (para el SIMAT)
function constanciaRetiro(eid) {
  const e = est(eid), g = grupo(e.grupo_id);
  if (e.estado === 'Activo') return constancia(eid);
  return `<section class="doc">${docHead('Constancia de retiro', `Año lectivo ${S.k.anio}`)}${fotoDoc(eid)}
  <p style="margin-top:18px">El suscrito rector(a) y la secretaría académica de <strong>${esc(S.k.nombre)}</strong> hacen constar que <strong>${esc(nom(e))}</strong>, identificado(a) con ${esc(e.tipo_doc)} ${esc(e.doc)}, estuvo matriculado(a) en esta institución en el grado <strong>${esc(g?.nombre || '')}</strong>, con matrícula No. ${esc(e.matricula || '')}, folio ${esc(e.folio)}, y fue <strong>retirado(a) el ${e.fecha_retiro ? fechaLarga(e.fecha_retiro) : '(sin fecha registrada)'}</strong>${e.motivo_retiro ? `, por el siguiente motivo: ${esc(String(e.motivo_retiro).split('. ')[0])}` : ''}.</p>
  <p>Se expide para que el retiro se registre en el Sistema Integrado de Matrícula (SIMAT) y el estudiante pueda ser matriculado en otra institución.</p>
  <p>Se expide a solicitud del interesado en ${esc(S.k.ciudad || '')}, el ${fechaLarga()}.</p>
  ${firmas([tRec(), S.k.rector_nombre], ['Secretaría académica', S.k.secretaria_nombre])}</section>`;
}

/* ---------- Tesorería: documentos pedidos por las familias ---------- */
let docStaff = [];
async function prepDocSol() {
  await verificarBold().catch(() => 0);
  docStaff = await all(() => db.from('doc_solicitudes').select(DOC_COLS).eq('colegio_id', ctx.colegio_id).neq('estado', 'Cancelado').gte('creado_en', new Date(Date.now() - 400 * 864e5).toISOString()).order('creado_en', { ascending: false })).catch(() => []);
  S.docPorConf = docStaff.filter(d => d.estado === 'Por confirmar').length;
}
function vDocSol() {
  const ed = manejaPagos(), f = sel.dsf || 'pend';
  const l = docStaff.filter(d => f === 'todos' || (f === 'pend' ? ['Por pagar', 'Por confirmar'].includes(d.estado) : d.estado === 'Pagado'));
  const precios = DOC_TIPOS.some(([t]) => docPrecio(t) > 0);
  return head('Documentos pedidos', 'Documentos que las familias pagan antes de descargarlos. Al confirmar el pago, el documento queda listo para la familia.') +
    (precios ? '' : `<div class="note">Todos los documentos están gratis. Fije sus precios en Parametrización › Costos del año. <button class="linkbtn" type="button" onclick="irPtab('costos')">Ir a costos</button></div>`) +
    `<div class="panel"><div class="tabs" role="tablist">${[['pend', 'Por pagar o por confirmar'], ['pagados', 'Pagados'], ['todos', 'Todos']].map(([k, t]) => `<button type="button" role="tab" aria-selected="${f === k}" onclick="sel.dsf='${k}';render()">${t}</button>`).join('')}</div>
    ${l.length ? `<div class="tbl fija-der"><table><thead><tr><th>Estudiante</th><th>Documento</th><th>Valor</th><th>Medio</th><th>Estado</th><th></th></tr></thead><tbody>${l.map(d => { const e = est(d.estudiante_id); return `<tr>
      <td>${esc(e ? nom(e) : '')}<br><span class="muted">${esc(grupo(e?.grupo_id)?.nombre || '')} · pidió ${esc(d.creado_nombre || '')} el ${fmtF(d.creado_en)}</span></td>
      <td>${esc(docNombre(d))}</td><td>${cop(d.valor)}</td><td>${{ bold: 'Bold', llave: 'Llave / transferencia', efectivo: 'Efectivo', gratis: 'Gratis' }[d.medio]}${d.referencia ? `<br><span class="muted">${esc(d.referencia)}</span>` : ''}</td>
      <td>${DOC_ESTADO[d.estado] || esc(d.estado)}${d.atendido_nombre && d.estado === 'Pagado' ? `<br><span class="muted">${esc(d.atendido_nombre)}</span>` : ''}</td>
      <td style="white-space:nowrap">${ed && d.estado !== 'Pagado' ? `${d.con_comprobante ? `<button class="btn ghost sm" type="button" onclick="verComprobanteDoc('${d.id}')">Ver comprobante</button> ` : ''}<button class="btn sm" type="button" onclick="confirmarDoc('${d.id}')">${d.estado === 'Por confirmar' ? 'Confirmar pago' : 'Registrar pago'}</button>${d.estado === 'Por confirmar' ? ` <button class="btn ghost sm" type="button" onclick="rechazarDoc('${d.id}')">Rechazar</button>` : ''}` : ''}</td></tr>`; }).join('')}</tbody></table></div>`
      : '<p class="empty">No hay documentos en esta lista.</p>'}</div>`;
}
async function verComprobanteDoc(id) {
  const r = await guard(() => q(db.from('doc_solicitudes').select('comprobante').eq('id', id).single())); if (!r?.comprobante) return toast('Sin comprobante');
  openModal('Comprobante', `<img src="${imgSrc(r.comprobante)}" alt="Comprobante" style="max-width:100%"><div class="modal-foot"><button class="btn" type="button" onclick="closeModal();confirmarDoc('${id}')">Confirmar pago</button></div>`);
}
async function confirmarDoc(id) {
  const d = docStaff.find(x => x.id === id);
  const medio = { efectivo: 'Efectivo', llave: 'Llave Bre-B', bold: 'Bold (en línea)', gratis: 'Sin costo' }[d?.medio] || d?.medio || '';
  if (!(await confirmar(`¿Confirmar que llegó el pago de ${cop(d?.valor)} (${medio}) por ${docNombre(d)}${d?.referencia ? `, referencia «${d.referencia}»` : ''}? El documento quedará listo para la familia y se genera el recibo.`, 'Sí, confirmar'))) return;
  if (await guard(async () => { await q(db.rpc('doc_estado', { p_id: id, p_estado: 'Pagado', p_respuesta: null })); return true; }, 'Pago confirmado: el documento quedó listo para la familia')) {
    await prepDocSol(); render();
    // v0.30: recibo del pago del documento
    const d2 = docStaff.find(x => x.id === id) || d, e = est(d.estudiante_id), n = d2.recibo ? `D-${d2.recibo}` : 'D-' + d.id.replace(/-/g, '').slice(0, 8).toUpperCase();   // v0.34: consecutivo propio de los recibos de documentos
    showDocs(`<section class="doc">${docHead(`Recibo de pago No. ${n}`, fmtF(hoy()))}
      <div class="dgrid">${dato('Estudiante', e ? nom(e) : '')}${dato('Documento', e ? `${e.tipo_doc} ${e.doc}` : '')}${dato('Concepto', docNombre(d))}${dato('Medio de pago', medio + (d.referencia ? ` (${d.referencia})` : ''))}${dato('Total pagado', cop(d.valor))}</div>
      <p class="dnote">Recibido por ${esc(ctx.nombre || '')} el ${fechaLarga(hoy())}.</p>${firmas(['Recibido por', ctx.nombre])}</section>`, 'Recibo', `Recibo ${n}`);
  }
}
async function rechazarDoc(id) {
  const m = await pedirTexto('Motivo para la familia (por ejemplo: el comprobante no se ve o el valor no coincide):'); if (!m) return;
  if (await guard(async () => { await q(db.rpc('doc_estado', { p_id: id, p_estado: 'Por pagar', p_respuesta: m })); return true; }, 'Comprobante rechazado')) { await prepDocSol(); render(); }
}
// Parametrización › Costos: precios de los documentos
function panelDocPrecios() {
  const ed = puede('costos');
  return `<div class="panel"><h2>Precio de los documentos</h2><p class="muted">Las familias pagan estos documentos antes de descargarlos (en "Documentos"). Deje 0 si un documento es gratis. El valor mínimo para cobrar es $1.000.</p>
    <div class="formgrid">${DOC_TIPOS.map(([t, l]) => fIn('dp_' + t, l, docPrecio(t), `${DIN} ${ed ? '' : 'disabled'}`)).join('')}</div>
    ${ed ? '<div class="toolbar" style="margin-top:10px"><button class="btn" type="button" onclick="guardarDocPrecios()">Guardar precios</button></div>' : ''}</div>`;
}
async function guardarDocPrecios() { if (dinMalEn()) return;
  const p = Object.fromEntries(DOC_TIPOS.map(([t]) => [t, +vv('dp_' + t) || 0]));
  const ok = await guard(async () => { await q(db.rpc('colegio_doc_precios', { p_colegio: S.k.id, p_precios: p })); return true; }, 'Precios de los documentos guardados');
  if (ok) { S.k.doc_precios = p; render(); }
}
// Foto del estudiante desde la ficha de matrícula (la misma del carnet, la hoja de matrícula y el boletín)
let fotoNueva = null;
async function cargarFotoFicha(id) {
  if (!id) return; await cargarFotoEst([id]).catch(() => {});
  const b = $('#fichaFoto'); if (b) b.innerHTML = fotoEst[id] ? `<img src="${imgSrc(fotoEst[id])}" alt="Foto del estudiante">` : '<span>Sin foto</span>';
}
async function elegirFotoFicha(input, id) {
  const f = input.files[0]; if (!f) return;
  const img = await guard(() => leerImagen(f, 300)); if (!img) return;
  if (id) { const ok = await guard(async () => { await q(db.from('fotos_est').upsert({ estudiante_id: id, foto: img }, { onConflict: 'estudiante_id' })); return true; }, 'Foto guardada'); if (!ok) return; fotoEst[id] = img; }
  else fotoNueva = img;
  const b = $('#fichaFoto'); if (b) b.innerHTML = `<img src="${imgSrc(img)}" alt="Foto del estudiante">`;
}
Object.assign(window, { pedirDoc, crearDoc, pagarDoc, enviarComprobanteDoc, cancelarDoc, descargarDoc, verComprobanteDoc, confirmarDoc, rechazarDoc, guardarDocPrecios, elegirFotoFicha });

/* =====================================================================
   Becas, subsidios y descuentos (SQL 033). Se aplican como descuento en la pensión y/o la matrícula:
   el estado de cuenta, la cartera, el pago con Bold y el contrato ya traen el valor rebajado.
   ===================================================================== */
const TIPOS_BECA = ['Beca', 'Subsidio', 'Descuento por hermanos', 'Convenio', 'Otro'];
const APLICA_BECA = { pension: 'Pensión', matricula: 'Matrícula', ambos: 'Matrícula y pensión' };
const becaTxt = b => `${b.modo === 'porcentaje' ? `${+b.valor}%` : `${cop(b.valor)} por cuota`} en ${APLICA_BECA[b.aplica].toLowerCase()}${b.aplica !== 'matricula' && !(b.mes_desde === 1 && b.mes_hasta === 12) ? ` (${MESES[b.mes_desde].toLowerCase()} a ${MESES[b.mes_hasta].toLowerCase()})` : ''}`;
async function cargarBecas(anio = S.k.anio) {
  becasAnio = anio;
  becas = await all(() => db.from('becas').select('*').eq('colegio_id', ctx.colegio_id).eq('anio', anio).order('creado_en')).catch(() => []);
}
const becasDe = eid => becas.filter(b => b.estudiante_id === eid && b.activa);
function filasBecas(l, conEst) {
  return `<div class="tbl"><table><thead><tr>${conEst ? '<th>Estudiante</th>' : ''}<th>Tipo</th><th>Descuento</th><th>Motivo</th><th>Registró</th><th></th></tr></thead><tbody>
    ${l.map(b => { const e = est(b.estudiante_id); return `<tr class="${b.activa ? '' : 'dim'}">${conEst ? `<td><strong>${e ? esc(e.apellidos + ' ' + e.nombres) : '—'}</strong><br><span class="muted">${esc(grupo(e?.grupo_id)?.nombre || '')}</span></td>` : ''}
      <td>${esc(b.tipo)}</td><td>${esc(becaTxt(b))}</td><td>${esc(b.motivo)}</td><td>${esc(b.creado_nombre || '')}<br><span class="muted">${fmtF(b.creado_en)}</span></td>
      <td>${b.activa ? (puede('becas') ? `<button class="btn ghost sm" type="button" onclick="anularBeca('${b.id}')">Anular</button>` : '<span class="tag">Vigente</span>') : `<span class="tag t3">Anulada</span><br><span class="muted">${esc(b.anulada_nombre || '')}: ${esc(b.anulada_motivo || '')}${b.mes_corte >= b.mes_desde ? `. Se mantiene hasta ${MESES[Math.min(b.mes_corte, b.mes_hasta)].toLowerCase()}` : ''}</span>`}</td></tr>`; }).join('')}
    </tbody></table></div>`;
}
async function modalBecas() {
  becaVuelve = 'lista';
  if (becasAnio !== anioCartera()) await guard(() => cargarBecas(anioCartera()));
  const actual = anioCartera() === S.k.anio, act = becas.filter(b => b.activa).length;
  openModal(`Becas, subsidios y descuentos ${anioCartera()}`, `<p class="muted">El descuento se aplica solo en el estado de cuenta, la cartera, el pago en línea y el contrato de matrícula. Las becas son por año lectivo: al empezar el año siguiente se vuelven a asignar. No se aplican a cuotas que ya tienen pagos. No se borran: si se retira un beneficio se anula con el motivo, deja de aplicarse desde el mes siguiente y queda el historial.</p>
    ${actual && puede('becas') ? '<div class="toolbar"><button class="btn" type="button" onclick="formBeca()">Asignar beca o descuento</button></div>' : !puede('becas') ? '<div class="note">Asignar o anular becas lo hace quien tenga el permiso "Becas y descuentos" (Parametrización › Permisos).</div>' : ''}
    ${becas.length ? `<p><strong>${act}</strong> beneficio(s) vigente(s).</p>${filasBecas(becas.slice().sort((a, b) => (b.activa - a.activa) || (est(a.estudiante_id)?.apellidos || '').localeCompare(est(b.estudiante_id)?.apellidos || '', 'es')), true)}` : '<p class="muted">Aún no hay becas ni descuentos en este año.</p>'}`);
}
async function formBeca(eid) {
  if (!conceptos.length) await cargarCostos().catch(() => {});
  if (!puede('becas')) return toast('No tiene permiso para asignar becas');
  if (eid) becaVuelve = 'cuenta';
  const acts = S.ests.filter(e => e.estado === 'Activo' && !e.control).sort((a, b) => a.apellidos.localeCompare(b.apellidos, 'es'));
  const ultPag = eid && cuenta.eid === eid && cuenta.anio === S.k.anio ? Math.max(0, ...cuenta.filas.filter(x => x.tipo === 'pension' && +x.pagado > 0).map(x => x.mes)) : 0;
  const mesOpt = (id, v) => `<select id="${id}" onchange="previewBeca()">${MESES.slice(1).map((m, i) => opt(i + 1, m, v)).join('')}</select>`;
  openModal('Asignar beca o descuento', `<div class="formgrid">
    ${eid ? `<input type="hidden" id="bEst" value="${eid}"><div class="field full"><span class="muted">Estudiante</span><br><strong>${esc(nom(est(eid)))}</strong></div>`
      : `<label class="field full"><span>Buscar estudiante</span><input type="search" placeholder="Escriba parte del nombre o del documento" oninput="const t=this.value.toUpperCase();[...document.querySelectorAll('#bEst option')].forEach(o=>{o.hidden=!!o.value&&!o.textContent.toUpperCase().includes(t)})"></label><label class="field full"><span>Estudiante</span><select id="bEst" onchange="previewBeca()"><option value="">Elija…</option>${acts.map(e => opt(e.id, `${e.apellidos} ${e.nombres} · ${e.doc} · ${grupo(e.grupo_id)?.nombre || ''}`, '')).join('')}</select></label>`}
    <label class="field"><span>Tipo</span><select id="bTipo">${TIPOS_BECA.map(t => opt(t, t, 'Beca')).join('')}</select></label>
    ${fIn('bMot', 'Motivo o entidad que lo otorga', '', 'maxlength="300" placeholder="Ejemplo: RENDIMIENTO ACADÉMICO, CONVENIO CAJA DE COMPENSACIÓN"')}
    <label class="field"><span>Descuento en</span><select id="bModo" onchange="previewBeca()">${opt('porcentaje', 'Porcentaje (%)', 'porcentaje')}${opt('valor', 'Valor fijo por cuota ($)', '')}</select></label>
    ${fIn('bVal', 'Valor del descuento', '', DIN + ' oninput="previewBeca()"')}
    <label class="field"><span>Se aplica a</span><select id="bApl" onchange="previewBeca()">${Object.entries(APLICA_BECA).map(([v, l]) => opt(v, l, 'pension')).join('')}</select></label>
    <label class="field"><span>Pensión desde</span>${mesOpt('bD1', Math.min(ultPag + 1, 12))}</label><label class="field"><span>Pensión hasta</span>${mesOpt('bD2', 12)}</label></div>
    <div id="bPrev" class="note" style="margin-top:10px">Escriba el valor del descuento para ver cómo queda la cuota.</div>
    <div class="modal-foot"><button class="btn ghost" type="button" onclick="volverBecas()">Cancelar</button><button class="btn" type="button" onclick="guardarBeca()">Guardar beca</button></div>`);
}
function previewBeca() {
  const el = $('#bPrev'); if (!el) return;
  const eid = vv('bEst'), v = +vv('bVal') || 0, modo = vv('bModo'), e = eid && est(eid), g = e && grupo(e.grupo_id);
  if (!e || v <= 0) { el.textContent = 'Elija el estudiante y escriba el valor del descuento para ver cómo queda la cuota.'; return; }
  if (modo === 'porcentaje' && v > 100) { el.textContent = 'El porcentaje no puede pasar de 100.'; return; }
  const tipos = vv('bApl') === 'ambos' ? ['matricula', 'pension'] : [vv('bApl')];
  const l = conceptos.filter(c => c.activo && tipos.includes(c.tipo)).map(c => { const b = +(c.valores_grado?.[g?.grado] ?? c.valor) || 0, d = Math.min(b, modo === 'porcentaje' ? Math.round(b * v / 100) : v); return `${esc(c.nombre)}: ${cop(b)} → <strong>${cop(b - d)}</strong>`; });
  el.innerHTML = l.length ? `Así queda: ${l.join('; ')}${tipos.includes('pension') ? ` (de ${MESES[+vv('bD1')].toLowerCase()} a ${MESES[+vv('bD2')].toLowerCase()})` : ''}. Si el estudiante ya tiene otra beca, los descuentos se suman.` : 'No hay conceptos de ese tipo en los costos del año.';
}
async function volverBecas() { if (becaVuelve === 'cuenta' && cuenta.eid) { await cargarCuenta(cuenta.eid, cuenta.anio); modalCuenta(); } else modalBecas(); }
let guardandoBeca = false;
async function guardarBeca() { if (dinMalEn()) return; if (guardandoBeca) return; guardandoBeca = true; try { await guardarBeca0(); } finally { guardandoBeca = false; } }
async function guardarBeca0() {
  const d = { tipo: vv('bTipo'), motivo: vv('bMot'), modo: vv('bModo'), valor: Math.round(+vv('bVal') || 0), aplica: vv('bApl'), mes_desde: +vv('bD1'), mes_hasta: +vv('bD2') };
  const eid = vv('bEst');
  if (!eid) return toast('Elija el estudiante');
  if ((d.motivo || '').trim().length < 3) return toast('Escriba el motivo o la entidad que otorga el beneficio');
  if (d.valor <= 0) return toast('Escriba el valor del descuento');
  if (d.modo === 'porcentaje' && d.valor > 100) return toast('El porcentaje no puede pasar de 100');
  if (d.mes_hasta < d.mes_desde) return toast('El mes final no puede ser anterior al inicial');
  const r = await guard(() => q(db.rpc('beca_guardar', { p_est: eid, p_datos: d })), `Se asignó «${d.tipo}» a ${nom(est(eid))}`);
  if (!r) return;
  closeModal();
  await cargarBecas(S.k.anio);
  if (view === 'pagos') { await prepPagos().catch(() => {}); render(); }
  if (becaVuelve === 'cuenta') { cuenta.eid = eid; await guard(() => cargarCuenta(eid, S.k.anio)); modalCuenta(); } else modalBecas();
}
async function anularBeca(id) {
  const b = becas.find(x => x.id === id); if (!b) return;
  const m = await pedirTexto(`Motivo para anular ${b.tipo.toLowerCase()} de ${nom(est(b.estudiante_id) || { nombres: '', apellidos: '' })} (queda registrado). Las cuotas hasta este mes conservan el descuento; desde el mes siguiente se cobra el valor completo:`);
  if (!m) return volverBecas();
  const ok = await guard(() => q(db.rpc('beca_anular', { p_beca: id, p_motivo: m })), 'Beca anulada');
  if (!ok) return;
  await cargarBecas(becasAnio || S.k.anio);
  if (view === 'pagos') { await prepPagos().catch(() => {}); render(); }
  volverBecas();
}
// Becas del estudiante dentro de su estado de cuenta (Pagos y cartera)
function panelBecasEst(eid) {
  becaVuelve = 'cuenta';
  const l = becas.filter(b => b.estudiante_id === eid);
  return `<h3 style="margin-top:14px">Becas y descuentos</h3>${l.length ? filasBecas(l, false) : '<p class="muted">Sin becas ni descuentos en este año.</p>'}
    ${cuenta.anio === S.k.anio && puede('becas') && est(eid)?.estado === 'Activo' ? `<div class="toolbar"><button class="btn ghost sm" type="button" onclick="formBeca('${eid}')">Asignar beca o descuento</button></div>` : ''}`;
}

/* =====================================================================
   Contrato de matrícula + pagaré en blanco + carta de instrucciones (SQL 033)
   Firman los dos acudientes como deudores solidarios. El colegio fija sus datos en Parametrización › Costos.
   ===================================================================== */
function numLetras(n) {
  n = Math.round(Math.abs(+n || 0));
  const U = ['', 'uno', 'dos', 'tres', 'cuatro', 'cinco', 'seis', 'siete', 'ocho', 'nueve', 'diez', 'once', 'doce', 'trece', 'catorce', 'quince', 'dieciséis', 'diecisiete', 'dieciocho', 'diecinueve', 'veinte',
    'veintiuno', 'veintidós', 'veintitrés', 'veinticuatro', 'veinticinco', 'veintiséis', 'veintisiete', 'veintiocho', 'veintinueve'];
  const D = ['', '', '', 'treinta', 'cuarenta', 'cincuenta', 'sesenta', 'setenta', 'ochenta', 'noventa'];
  const C = ['', 'ciento', 'doscientos', 'trescientos', 'cuatrocientos', 'quinientos', 'seiscientos', 'setecientos', 'ochocientos', 'novecientos'];
  const m999 = x => { if (x === 0) return ''; if (x === 100) return 'cien'; const c = Math.floor(x / 100), r = x % 100;
    const dr = r < 30 ? U[r] : D[Math.floor(r / 10)] + (r % 10 ? ' y ' + U[r % 10] : ''); return [C[c], dr].filter(Boolean).join(' '); };
  if (n === 0) return 'cero';
  const mill = Math.floor(n / 1e6), miles = Math.floor((n % 1e6) / 1000), resto = n % 1000;
  const p = [];
  if (mill) p.push(mill === 1 ? 'un millón' : m999(mill).replace(/veintiuno$/, 'veintiún').replace(/uno$/, 'un') + ' millones');
  if (miles) p.push(miles === 1 ? 'mil' : m999(miles).replace(/veintiuno$/, 'veintiún').replace(/uno$/, 'un') + ' mil');
  if (resto) p.push(m999(resto));
  return p.join(' ').replace(/\s+/g, ' ');
}
const pesosLetras = n => `${numLetras(n).replace(/veintiuno$/, "veintiún").replace(/uno$/, "un")}${Math.round(+n) % 1e6 === 0 && +n >= 1e6 ? ' de' : ''} pesos m/cte`.toUpperCase();
const raya = (v, w = 220) => v ? `<strong>${esc(v)}</strong>` : `<span style="display:inline-block;min-width:${w}px;border-bottom:1px solid #111">&nbsp;</span>`;
// v0.36: datos legales que faltan para contratos y acuerdos (se avisa al generar; en el documento no se imprimen huecos)
const faltaLegal = () => { const c = S.k.contrato_cfg || {}; return [!(c.titular_nit || S.k.nit) && 'el NIT', !(c.rep_nombre || S.k.rector_nombre) && 'el nombre del representante legal'].filter(Boolean); };
const avisoLegal = doc => confirmar(`Faltan datos legales del colegio: ${faltaLegal().join(', ')}. El ${doc} saldrá sin ellos (no se imprimen espacios vacíos) y puede quedar incompleto como documento legal.\nComplételos en Parametrización › Institución (NIT) y Costos del año › Contrato de matrícula. ¿Generar el ${doc} así?`, 'Sí, generar');
// v0.36: sin titular aparte, el colegio no se nombra dos veces («X, propietario(a) de X»); sin cédula no se imprime «C.C. No.» vacío
const titularTxt = (titular, nit, k) => titular && titular !== k.nombre ? `<strong>${esc(titular)}</strong>${nit ? `, NIT ${esc(nit)}` : ''}, propietario(a) del establecimiento educativo <strong>${esc(k.nombre)}</strong>` : `el establecimiento educativo <strong>${esc(k.nombre)}</strong>${nit ? `, NIT ${esc(nit)}` : ''}`;
function firmaContrato(rol, n, doc, conHuella) {
  return `<div class="fc"><div class="fc-l">${conHuella ? '<div class="fc-h">Huella</div>' : ''}</div><div class="fc-t"><strong>${esc(rol)}</strong><br>${n ? esc(n) : 'Nombre: ______________________________'}<br>${doc ? esc(doc) : 'C.C. No. ____________________'}</div></div>`;
}
const docAcud = a => a?.doc ? `${a.tipo_doc || 'CC'} ${a.doc}` : '';
const fichaAcud = a => a?.nombres ? `<strong>${esc(a.nombres)}</strong>, mayor de edad, identificado(a) con ${esc(docAcud(a) || '__________')}, ${esc((a.parentesco || 'acudiente').toLowerCase())} del estudiante, con domicilio en ${esc(a.direccion || '__________')}, teléfono ${esc(a.telefono || '__________')}${a.email ? ` y correo ${esc(a.email)}` : ''}`
  : `<em>(codeudor, para llenar a mano)</em> ${raya('', 260)}, mayor de edad, identificado(a) con C.C. No. ${raya('', 120)}, domiciliado(a) en ${raya('', 200)}`;
// v0.38: al matricular (o confirmar la matrícula) se ofrecen de una vez los documentos para firmar
function ofrecerContrato(eid, anio) {
  const e = est(eid); if (!e || !(puede('matricula') || vePagos()) || e.estado !== 'Activo') return;
  openModal('Documentos para firmar la matrícula', `<p>La matrícula${+anio > S.k.anio ? ` ${anio}` : ''} de <strong>${esc(nom(e))}</strong> quedó registrada. Imprima y haga firmar:</p>
    <ol><li><strong>Contrato de matrícula</strong> (firman el colegio, el padre, madre o acudiente y el codeudor).</li>
    <li><strong>Carta de instrucciones del pagaré</strong> (firman el deudor y el codeudor).</li>
    <li><strong>Pagaré</strong> (firman el deudor y el codeudor con su huella; el valor y la fecha de vencimiento quedan en blanco, como lo exige la carta de instrucciones).</li></ol>
    <p class="muted">Todo sale lleno con los datos de la ficha de matrícula. Si falta un dato, corríjalo en la ficha y vuelva a generar los documentos.</p>
    <div class="modal-foot"><button class="btn ghost" type="button" onclick="closeModal()">Después</button><button class="btn" type="button" onclick="closeModal();generarContrato('${eid}', ${+anio || 0})">Ver e imprimir los documentos</button></div>`);
}
window.ofrecerContrato = ofrecerContrato;
async function generarContrato(eid, anio) {
  const e = est(eid); if (!e) return;
  if (isFam() || !(puede('matricula') || vePagos())) return toast('El contrato es un documento del colegio: lo genera la secretaría o la tesorería');   // v0.43.8: las familias no ven ni descargan el contrato
  if (e.estado !== 'Activo') return toast('El contrato se genera para estudiantes activos');
  // siempre frescos y completos (Pagos y cartera carga solo algunas columnas de los acudientes)
  const ac = await q(db.from('acudientes').select('*').eq('estudiante_id', eid).order('orden')).catch(() => []);
  if (!ac.length || !ac[0].nombres || !ac[0].doc) return toast('Antes de generar el contrato registre en la ficha del estudiante al menos un acudiente con nombre y documento');
  toast('Preparando el contrato…');
  const r = await guard(async () => {
    const d = await q(db.rpc('contrato_datos', +anio ? { p_est: eid, p_anio: +anio } : { p_est: eid }));
    const ca = await q(db.from('costos_anio').select('*').eq('colegio_id', ctx.colegio_id).eq('anio', d.anio || S.k.anio)).catch(() => []);
    return { d, ca: ca[0] || {} };
  });
  if (!r) return;
  if (+r.d.anio > +S.k.anio && !r.d.conceptos.length) return toast(`Los costos del año ${r.d.anio} aún no están: la rectoría o tesorería deben ponerlos en Parametrización › Costos del año (año ${r.d.anio}) antes de generar el contrato`);
  if (faltaLegal().length && !isFam() && !(await avisoLegal('contrato'))) return;
  let html; try { html = contratoHTML(e, ac, r.d, r.ca); } catch (err) { console.warn(err); return toast('No se pudo armar el contrato: faltan datos del colegio. Complételos en Parametrización › Costos › Contrato de matrícula'); }
  const falta = [];
  const cfg = S.k.contrato_cfg || {};
  if (!(cfg.titular_nit || S.k.nit)) falta.push('el NIT');
  if (ac.filter(a => a.nombres && a.doc).length < 2) falta.push('el codeudor (queda para escribirlo a mano)');
  if (!r.d.conceptos.length) falta.push('los costos del año');
  showDocs(html, 'Contrato de matrícula, carta de instrucciones y pagaré', nomArchivo('Contrato de matrícula', e));
  if (falta.length) setTimeout(() => toast(`Faltan datos: ${falta.join(', ')}. Quedan líneas para llenar a mano. `), 400);
}
function contratoHTML(e, ac, d, ca) {
  const k = S.k, cfg = k.contrato_cfg || {}, g0 = grupo(e.grupo_id), anio = d.anio || k.anio;
  // matrícula del año siguiente: el grado al que pasa (el curso se asigna al cerrar el año)
  const g = +anio > +k.anio && g0 ? { grado: g0.grado + 1, nombre: '' } : g0;
  const titular = cfg.titular || k.nombre, nit = cfg.titular_nit || k.nit || '', rep = '', repDoc = '';   // v0.42.8: por seguridad el contrato no nombra al representante (se escribe a mano al firmar)
  const repCargo = cfg.rep_cargo || 'RECTOR(A) Y REPRESENTANTE LEGAL', ciudad = cfg.ciudad || k.ciudad || '', nMora = cfg.cuotas_mora || 2;
  // v0.38: firma como DEUDOR el acudiente responsable de pagos y como CODEUDOR el otro (o quien se escriba a mano)
  const a1 = ac.find(a => a.responsable_pago && a.nombres) || ac[0], a2 = ac.find(a => a !== a1 && a.nombres) || null;
  const num = `${anio}-${String(e.folio || 0).padStart(4, '0')}`;
  const ps = (k.periodos || []).filter(p => p.inicio || p.fin);
  const vigencia = +anio === +k.anio && ps.length && ps[0].inicio && ps[ps.length - 1].fin ? `del ${fechaLarga(ps[0].inicio)} al ${fechaLarga(ps[ps.length - 1].fin)}` : `de enero a diciembre de ${anio}`;
  const cs = d.conceptos || [], bs = d.becas || [];
  const total = cs.reduce((a, c) => a + +c.total, 0), totalBase = cs.reduce((a, c) => a + +c.total_base, 0);
  const pen = cs.find(c => c.tipo === 'pension'), mat = cs.find(c => c.tipo === 'matricula');
  const dia = k.dia_limite_pago || 5;
  // v0.34: estudiante migrado con pagos «al día hasta» un mes: el contrato dice desde cuándo se cobra (no «total del año»)
  const migr = e.al_dia_hasta && +String(e.al_dia_hasta).slice(0, 4) === +anio ? +String(e.al_dia_hasta).slice(5, 7) : 0;
  const rotTot = migr ? `Valor por cobrar desde ${migr < 12 ? MESES[migr + 1].toLowerCase() : 'el año siguiente'} (pagos anteriores al día en el sistema anterior)` : 'Valor total del año lectivo';
  const resN = String(ca.resolucion || '').replace(/^\s*resoluci[oó]n\s*(n[oº°.]*\s*)?/i, '').trim();   // v0.35: sin «Resolución No. RESOLUCIÓN …»
  const res = resN ? `la Resolución No. ${esc(resN)}${ca.fecha_resolucion ? ` del ${fechaLarga(ca.fecha_resolucion)}` : ''}${ca.entidad ? ` de la ${esc(ca.entidad)}` : ''}` : 'la resolución de costos educativos expedida por la Secretaría de Educación para el año lectivo';
  const contratantes = `${fichaAcud(a1)}, como DEUDOR(A); y ${fichaAcud(a2)}, como CODEUDOR(A)`;
  const tabla = cs.length ? `<table style="margin:6px 0 8px"><thead><tr><th>Concepto</th><th>Cuotas</th><th style="text-align:right">Valor por cuota</th>${bs.length ? '<th style="text-align:right">Con beca</th>' : ''}<th style="text-align:right">Total del año</th></tr></thead><tbody>
    ${cs.map(c => `<tr><td>${esc(c.nombre)}</td><td>${c.cuotas > 1 ? `${c.cuotas} (${c.meses.map(m => MESES[m].slice(0, 3).toLowerCase()).join(', ')})` : `1 (${MESES[c.meses[0]].toLowerCase()})`}</td><td style="text-align:right">${cop(c.valor_cuota)}</td>${bs.length ? `<td style="text-align:right">${+c.descuento_cuota ? cop(+c.valor_cuota - +c.descuento_cuota) + (c.meses_beca.length < c.cuotas ? `<br><span style="font-size:.85em">(${c.meses_beca.map(m => MESES[m].slice(0, 3).toLowerCase()).join(', ')})</span>` : '') : '—'}</td>` : ''}<td style="text-align:right">${cop(c.total)}</td></tr>`).join('')}
    </tbody></table>` : `<p>Matrícula: ${raya('', 140)}; pensión mensual: ${raya('', 140)} por ${raya('', 40)} cuotas; otros cobros: ${raya('', 140)}. Valor total del año: ${raya('', 160)}.</p>`;
  const ORD = ['PRIMERA', 'SEGUNDA', 'TERCERA', 'CUARTA', 'QUINTA', 'SEXTA', 'SÉPTIMA', 'OCTAVA', 'NOVENA', 'DÉCIMA', 'UNDÉCIMA', 'DUODÉCIMA', 'DECIMOTERCERA', 'DECIMOCUARTA', 'DECIMOQUINTA', 'DECIMOSEXTA', 'DECIMOSÉPTIMA', 'DECIMOCTAVA', 'DECIMONOVENA', 'VIGÉSIMA'];
  let n = 0; const cl = t => { const o = ORD[n] || `CLÁUSULA ${n + 1}`; n++; return `<p><strong>${o}.</strong> ${t}</p>`; };
  const extra = (cfg.clausulas || '').split(/\n\s*\n/).map(x => x.trim()).filter(Boolean);
  const contrato = `<section class="doc contrato">${docHead('Contrato de prestación de servicios educativos', `No. ${num}<br>Año lectivo ${anio}`)}
    <p>Entre los suscritos, ${titularTxt(titular, nit, k)}${k.resolucion ? ` (${esc(k.resolucion)})` : ''}${k.dane ? `, código DANE ${esc(k.dane)}` : ''}, representado(a) legalmente por quien firma al pie de este documento, identificado(a) como aparece al pie de su firma, en calidad de ${esc(repCargo.toLowerCase())}, quien en adelante se denomina <strong>EL COLEGIO</strong>; y ${contratantes}, quienes obran en nombre propio y en representación del estudiante, y en adelante se denominan <strong>LOS PADRES O ACUDIENTES</strong>; en beneficio de <strong>${esc(nom(e))}</strong>, identificado(a) con ${esc(e.tipo_doc)} ${esc(e.doc)}, matrícula No. ${esc(e.matricula || '')}, folio ${e.folio}, en adelante <strong>EL ESTUDIANTE</strong>, hemos celebrado el presente contrato de prestación de servicios educativos, regido por la Constitución Política, la Ley 115 de 1994, la Ley 1098 de 2006, la Ley 1620 de 2013, el Decreto 1075 de 2015 y las demás normas que los modifiquen, y por las siguientes cláusulas:</p>
    ${cl(`<u>Objeto.</u> EL COLEGIO prestará a EL ESTUDIANTE el servicio público de educación formal en el grado <strong>${esc(gradoTxt(g?.grado) || g?.nombre || '')}</strong>${g?.nombre ? ` (curso ${esc(g.nombre)})` : ''}${e.jornada ? `, jornada ${esc(e.jornada.toLowerCase())}` : ''}, conforme a su Proyecto Educativo Institucional (PEI), su plan de estudios, su Sistema Institucional de Evaluación (SIEE) y su Manual de Convivencia. LOS PADRES O ACUDIENTES se obligan a pagar el valor del servicio y a cumplir los deberes que les corresponden en la formación de EL ESTUDIANTE.`)}
    ${cl(`<u>Duración.</u> El contrato rige durante el año lectivo ${anio}, ${vigencia}. No se renueva automáticamente: para el año siguiente debe renovarse la matrícula (artículo 95 de la Ley 115 de 1994), renovación que EL COLEGIO puede negar cuando LOS PADRES O ACUDIENTES hayan incumplido de manera injustificada sus obligaciones de pago de este contrato.`)}
    ${cl(`<u>Valor y forma de pago.</u> El valor del servicio corresponde a las tarifas autorizadas mediante ${res}, así:${tabla}${mat ? 'La matrícula se paga al firmar este contrato y las pensiones' : 'Las pensiones'} mensuales a más tardar el día <strong>${dia}</strong> de cada mes, por los medios que EL COLEGIO informe (caja del colegio, transferencia o pago en línea). Cada pago tiene su recibo. ${migr ? `El valor por cobrar (desde ${migr < 12 ? MESES[migr + 1].toLowerCase() : 'el año siguiente'}) es el que resulta de sumar las cuotas de la tabla anterior` : 'El valor total del año lectivo es el que resulta de sumar la matrícula y las pensiones de la tabla anterior'}${totalBase !== total ? ', ya aplicados los descuentos de la cláusula CUARTA' : ''}. Si EL ESTUDIANTE ingresa después de iniciado el año, solo se cobran los meses que cursa.`)}
    ${bs.length ? cl(`<u>Becas, subsidios y descuentos.</u> EL COLEGIO reconoce a EL ESTUDIANTE: ${bs.map(b => `<strong>${esc(b.tipo)}</strong> de ${esc(becaTxt(b))}, por ${esc(b.motivo.toLowerCase())}${b.activa ? '' : ` (retirada; aplica solo hasta ${MESES[Math.min(b.mes_corte || 1, b.mes_hasta)].toLowerCase()})`}`).join('; ')}.${totalBase > total ? ` <strong>Con este beneficio, LOS PADRES O ACUDIENTES ahorran en el año lectivo ${anio} un total de ${cop(totalBase - total)} (${pesosLetras(totalBase - total)})</strong>, que corresponde a la diferencia entre los valores plenos autorizados y los valores con el beneficio de la tabla de la cláusula anterior.` : ''} El beneficio es personal e intransferible, rige solo para el año lectivo ${anio}, no constituye derecho adquirido ni se renueva automáticamente, y podrá retirarse para las cuotas siguientes, previo aviso escrito, si dejan de cumplirse las condiciones por las que se otorgó. <strong>Condición de pago oportuno:</strong> el beneficio se concede a condición de que LOS PADRES O ACUDIENTES paguen cumplidamente. Si incumplen este contrato, en especial si no pagan a tiempo o quedan debiendo cuotas, pierden el beneficio y deberán pagar los <strong>valores plenos autorizados por la Secretaría de Educación para el año lectivo ${anio}</strong> (${res}), sin descuento alguno, por todo el año, incluidas las cuotas en las que se aplicó el beneficio; la diferencia podrá cobrarse junto con el saldo pendiente y llenarse en el pagaré conforme a la carta de instrucciones.`) : ''}
    ${cl(`<u>Mora.</u> Si LOS PADRES O ACUDIENTES no pagan dentro del plazo, reconocerán intereses de mora, que se pactan a la tasa máxima legal certificada por la Superintendencia Financiera de Colombia (artículo 884 del Código de Comercio), además de los gastos razonables de cobranza que la ley permita. Los intereses pactados nunca excederán el límite legal (usura). Este contrato podrá prestar mérito ejecutivo en los términos del artículo 422 del Código General del Proceso.`)}
    ${cl(`<u>Derecho a la educación.</u> La mora en los pagos no impedirá que EL ESTUDIANTE asista a clases ni presente sus evaluaciones durante el año lectivo contratado. EL COLEGIO cobrará lo debido por los medios previstos en este contrato y en la ley, y solo podrá retener informes o certificados en los casos y con los límites que permitan la ley y la jurisprudencia de la Corte Constitucional.`)}
    ${cl(`<u>Garantía.</u> Para respaldar las obligaciones de este contrato, el padre, madre o acudiente (DEUDOR) y el CODEUDOR firman en este acto, como deudores solidarios, un <strong>pagaré con espacios en blanco</strong> y su <strong>carta de instrucciones</strong> (artículo 622 del Código de Comercio), que hacen parte de este contrato. EL COLEGIO solo podrá llenarlo según esa carta. Al terminar el contrato a paz y salvo, el pagaré se devuelve o se anula a solicitud de LOS PADRES O ACUDIENTES.`)}
    ${cl(`<u>Solidaridad.</u> Quienes firman como DEUDOR(A) y CODEUDOR(A) responden de manera solidaria e indivisible por todas las obligaciones económicas de este contrato; EL COLEGIO puede exigir el pago total a cualquiera de ellos.`)}
    ${cl(`<u>Obligaciones de EL COLEGIO.</u> (1) Prestar el servicio educativo con calidad, conforme al PEI y a las normas vigentes; (2) contar con docentes idóneos y los recursos necesarios; (3) informar periódicamente el desempeño de EL ESTUDIANTE mediante los informes académicos de cada periodo; (4) respetar el debido proceso en toda actuación de convivencia; (5) proteger los derechos de EL ESTUDIANTE y velar por su integridad y bienestar; (6) expedir los certificados, constancias y documentos que se soliciten, con los costos autorizados; (7) proteger los datos personales conforme a la Ley 1581 de 2012; (8) no exigir que los uniformes, útiles escolares o textos se compren a un proveedor determinado ni de una marca específica.`)}
    ${cl(`<u>Obligaciones de LOS PADRES O ACUDIENTES.</u> (1) Pagar oportunamente la matrícula, las pensiones y los demás cobros; (2) cumplir y hacer cumplir el Manual de Convivencia, que declaran conocer y aceptar; (3) acompañar el proceso formativo de EL ESTUDIANTE y asistir a las reuniones y citaciones (artículo 39 de la Ley 1098 de 2006 y artículo 22 de la Ley 1620 de 2013); (4) proporcionar a EL ESTUDIANTE los útiles, uniformes y elementos necesarios; (5) informar oportunamente las condiciones de salud, de inclusión o las situaciones especiales de EL ESTUDIANTE; (6) mantener actualizados sus datos de contacto; (7) responder por los daños que EL ESTUDIANTE cause a los bienes del colegio o de terceros; (8) asistir a la Escuela de Padres y Madres de Familia y Cuidadores que programe EL COLEGIO (Ley 2025 de 2020).`)}
    ${cl(`<u>Obligaciones de EL ESTUDIANTE.</u> Cumplir el Manual de Convivencia, asistir puntualmente, desarrollar las actividades académicas y respetar a todos los miembros de la comunidad educativa, de acuerdo con su edad y su proceso de formación.`)}
    ${cl(`<u>Retiro y terminación.</u> El contrato termina: (1) al finalizar el año lectivo; (2) por mutuo acuerdo; (3) por retiro voluntario, que LOS PADRES O ACUDIENTES deben avisar por escrito a la secretaría; en ese caso pagan las pensiones causadas hasta el mes del retiro, inclusive; (4) por las causales previstas en el Manual de Convivencia, con aplicación del debido proceso; (5) por las demás causas legales. La matrícula y los demás cobros únicos no se devuelven una vez iniciado el año lectivo, salvo lo que la ley disponga.`)}
    ${cl(`<u>Datos personales y comunicaciones.</u> LOS PADRES O ACUDIENTES autorizan el tratamiento de los datos personales suyos y de EL ESTUDIANTE para fines académicos, administrativos y de cobro, conforme a la Ley 1581 de 2012 y a la política de tratamiento de datos del colegio. Aceptan recibir comunicaciones, avisos de cobro y estados de cuenta en las direcciones, teléfonos y correos aquí registrados y en la plataforma institucional del colegio; las gestiones de cobro respetarán los horarios y la frecuencia que permite la Ley 2300 de 2023.`)}
    ${cl(`<u>Uso de la imagen de EL ESTUDIANTE.</u> Esta autorización es voluntaria y no afecta la matrícula. LOS PADRES O ACUDIENTES marcan su decisión: &#9744; SÍ autorizo &#9744; NO autorizo a EL COLEGIO para tomar y publicar fotografías y videos de EL ESTUDIANTE en actividades escolares, solo con fines institucionales y educativos (sitio web, redes sociales y piezas del colegio), sin uso comercial, respetando su dignidad y su interés superior (Ley 1098 de 2006 y Ley 1581 de 2012). La autorización puede revocarse en cualquier momento por escrito.`)}
    ${extra.map(t => cl(esc(t).replace(/\n/g, '<br>'))).join('')}
    ${cl(`<u>Aceptación.</u> Las partes declaran haber leído y entendido este contrato. Se firma en ${raya(ciudad, 140)}, el ${fechaLarga(hoy())}, en dos ejemplares del mismo valor, uno para cada parte.`)}
    <div class="firmas-c">${firmaContrato('EL COLEGIO', rep, repDoc ? `C.C. No. ${repDoc} · ${repCargo}` : `C.C. No. ____________________ · ${repCargo}`, false)}${firmaContrato('ACUDIENTE (DEUDOR)', a1.nombres, docAcud(a1), true)}${firmaContrato('CODEUDOR(A)', a2?.nombres, docAcud(a2), true)}</div></section>`;
  const deud = [a1, a2];
  const lineaDeudores = deud.map((a, i) => (a?.nombres ? `<strong>${esc(a.nombres)}</strong>, identificado(a) con ${esc(docAcud(a))}` : `${raya('', 240)}, identificado(a) con C.C. No. ${raya('', 110)}`) + (i ? ', en calidad de CODEUDOR(A)' : ', en calidad de DEUDOR(A)')).join(' y ');
  // v0.38: el pagaré sale con el deudor y el codeudor de la ficha de matrícula; el valor y la fecha de vencimiento quedan EN BLANCO
  // (solo se llenan según la carta de instrucciones, artículo 622 del Código de Comercio)
  const parte = (a, rol) => a?.nombres ? `<strong>${esc(a.nombres)}</strong>, identificado(a) con ${esc(docAcud(a) || 'C.C. No. ______________')}, en calidad de ${rol}` : `${raya('', 260)}, identificado(a) con C.C. No. ${raya('', 130)}, en calidad de ${rol}`;
  const pagare = `<section class="doc contrato">${docHead('Pagaré', `No. ${num}<br>Respalda el contrato No. ${num}`)}
    <div class="dgrid" style="grid-template-columns:1fr 1fr"><div><span>Valor</span>$ ____________________</div><div><span>Fecha de vencimiento</span>_____ de ______________ de ______</div><div><span>Beneficiario</span>${esc(titular)}${nit ? ` · NIT ${esc(nit)}` : ''}</div><div><span>Lugar de pago</span>${ciudad ? esc(ciudad) : '____________________'}</div></div>
    <p>Nosotros, ${parte(a1, 'DEUDOR(A)')}, y ${parte(a2, 'CODEUDOR(A)')}, mayores de edad, obrando en nombre propio, nos obligamos a pagar de manera <strong>solidaria, incondicional e indivisible</strong> a la orden de <strong>${esc(titular)}</strong>${nit ? `, NIT ${esc(nit)}` : ''}, o a quien represente sus derechos, en la ciudad de ${raya(ciudad, 160)}, la suma de <strong>$ ____________________ (________________________________________________ pesos m/cte)</strong>, el día ______ del mes de ______________ del año ________.</p>
    <p>En caso de mora pagaremos, sobre el capital, intereses moratorios a la tasa máxima legal certificada por la Superintendencia Financiera de Colombia, sin perjuicio de las acciones legales del acreedor. Serán de nuestro cargo los gastos de cobranza judicial y extrajudicial que la ley permita.</p>
    <p>Renunciamos a la presentación para el pago, al aviso de rechazo y al protesto. Autorizamos expresamente al tenedor para llenar los espacios en blanco de este pagaré conforme a la carta de instrucciones que firmamos en la misma fecha (artículo 622 del Código de Comercio). Cualquiera de los firmantes puede ser requerido por el total.</p>
    <p>Se firma en ${raya(ciudad, 140)}, el ${fechaLarga(hoy())}.</p>
    <div class="firmas-c">${firmaContrato('DEUDOR(A)', a1.nombres, docAcud(a1), true)}${firmaContrato('CODEUDOR(A)', a2?.nombres, docAcud(a2), true)}</div></section>`;
  const carta = `<section class="doc contrato">${docHead('Carta de instrucciones', `Pagaré No. ${num}`)}
    <p>${raya(ciudad, 140)}, ${fechaLarga(hoy())}</p>
    <p>Señores<br><strong>${esc(titular)}</strong>${nit ? `<br>NIT ${esc(nit)}` : ''}<br>${esc(k.nombre)}<br>${esc([k.direccion, k.ciudad].filter(Boolean).join(', '))}</p>
    <p><strong>Referencia:</strong> instrucciones para llenar el pagaré No. ${num}, firmado en blanco.</p>
    <p>Nosotros, ${lineaDeudores}, de conformidad con el artículo 622 del Código de Comercio, autorizamos de manera expresa e irrevocable a ${esc(titular)}, o a quien represente sus derechos, para llenar los espacios en blanco del pagaré de la referencia, que firmamos como deudor(a) y codeudor(a) solidarios para respaldar el contrato de prestación de servicios educativos No. ${num} de <strong>${esc(nom(e))}</strong> (${esc(e.tipo_doc)} ${esc(e.doc)}), según estas instrucciones:</p>
    <ol class="carta">
      <li><strong>Cuándo:</strong> el pagaré podrá llenarse cuando estemos en mora en el pago de <strong>${nMora}</strong> o más cuotas o cobros de ese contrato, o cuando el contrato termine (por cualquier causa) y quede un saldo pendiente.</li>
      <li><strong>Valor:</strong> será la suma de lo que debamos al momento de llenarlo por matrícula, pensiones y demás cobros de este contrato y de sus renovaciones para años siguientes, según el estado de cuenta del colegio. Los intereses de mora y los gastos de cobranza no se suman al capital del pagaré: se cobran aparte, conforme a la ley.</li>
      <li><strong>Fecha de vencimiento:</strong> será el día en que se llene el pagaré.</li>
      <li><strong>Lugar de pago:</strong> la ciudad de ${raya(ciudad, 140)}.</li>
      <li><strong>Intereses:</strong> desde el vencimiento, intereses de mora a la tasa máxima legal certificada por la Superintendencia Financiera de Colombia.</li>
      <li><strong>Aviso:</strong> antes de llenar el pagaré, el colegio nos enviará un estado de cuenta con el saldo a los datos de contacto registrados en el contrato.</li>
      <li><strong>Consulta y reporte:</strong> autorizamos al colegio para consultar y reportar nuestro comportamiento de pago ante los operadores de información (centrales de riesgo), conforme a la Ley 1266 de 2008 y la Ley 2157 de 2021. Todo reporte negativo irá precedido de una comunicación con al menos veinte (20) días calendario de anticipación.</li>
      <li>Declaramos que recibimos copia de esta carta y del pagaré, y que conocemos que el pagaré, una vez lleno, presta mérito ejecutivo.</li>
    </ol>
    <p>Atentamente,</p>
    <div class="firmas-c">${firmaContrato('DEUDOR(A)', a1.nombres, docAcud(a1), true)}${firmaContrato('CODEUDOR(A)', a2?.nombres, docAcud(a2), true)}</div></section>`;
  return contrato + carta + pagare;   // v0.38: en el orden en que se firman
}
// Parametrización › Costos: datos del contrato de matrícula
function panelContrato() {
  const c = S.k.contrato_cfg || {}, ed = puede('costos'), dis = ed ? '' : 'disabled';
  return `<div class="panel"><h2>Contrato de matrícula y pagaré</h2><p class="muted">Con estos datos Colegio-IA arma el contrato de prestación de servicios educativos de cada estudiante (Estudiantes y matrícula › Acciones › Contrato de matrícula y pagaré), con los costos del año, sus becas y los dos acudientes como deudores solidarios del pagaré. Pida a su abogado que revise el modelo una vez; lo propio del colegio se agrega en "Cláusulas adicionales".</p>
    <div class="formgrid">${fIn('ctTit', 'Propietario o razón social (a quien se le paga)', c.titular || '', `placeholder="${esc(S.k.nombre)}" ${dis}`)}${fIn('ctNit', 'NIT', c.titular_nit || S.k.nit || '', dis)}
      ${fIn('ctRep', 'Representante legal (quien firma)', c.rep_nombre || '', `placeholder="${esc(S.k.rector_nombre || '')}" ${dis}`)}${fIn('ctRepD', 'Cédula del representante legal (opcional: si se deja vacía, el contrato dice «identificado como aparece al pie de su firma»)', c.rep_doc || '', `inputmode="numeric" ${dis}`)}
      ${fIn('ctCar', 'Cargo de quien firma', c.rep_cargo || 'RECTOR(A) Y REPRESENTANTE LEGAL', dis)}${fIn('ctCiu', 'Ciudad donde se firma y se paga', c.ciudad || S.k.ciudad || '', dis)}
      <label class="field"><span>El pagaré se puede llenar con</span><select id="ctMora" ${dis}>${[1, 2, 3, 4, 6].map(n => opt(n, `${n} cuota(s) en mora`, c.cuotas_mora || 2)).join('')}</select></label>
      ${fTa('ctCla', 'Cláusulas adicionales (opcional; separe cada cláusula con una línea en blanco)', c.clausulas || '', 'Ejemplo: Transporte escolar. El servicio de ruta se contrata aparte…')}</div>
    ${ed ? '<div class="toolbar guardar-fijo"><button class="btn" type="button" onclick="guardarContratoCfg()">Guardar datos del contrato</button></div>' : '<p class="muted">Los cambia quien tenga el permiso "Costos y medios de pago".</p>'}</div>`;
}
async function guardarContratoCfg() {
  const cfg = { titular: vv('ctTit'), titular_nit: vv('ctNit'), rep_nombre: vv('ctRep'), rep_doc: vv('ctRepD'), rep_cargo: vv('ctCar'), ciudad: vv('ctCiu'), cuotas_mora: +vv('ctMora') || 2, clausulas: $('#ctCla').value };
  { const mn = revisarNit(cfg.titular_nit); if (mn) return toast(mn); }
  if (cfg.rep_doc && !docOk('CC', cfg.rep_doc)) return toast('La cédula del representante legal lleva solo números (sin puntos ni letras)');
  if (cfg.rep_doc) cfg.rep_doc = cfg.rep_doc.replace(/[\s.]/g, '');
  const r = await guard(() => q(db.rpc('colegio_contrato', { p_colegio: S.k.id, p_cfg: cfg })), 'Datos del contrato guardados');
  if (r) { S.k.contrato_cfg = r; render(); }
}
Object.assign(window, { revisarNit, revisarPeriodos, formAcuerdo, planAcuerdo, previewAcuerdo, generarAcuerdo, terminarAcuerdo, modalBecas, formBeca, previewBeca, volverBecas, guardarBeca, anularBeca, generarContrato, guardarContratoCfg });

/* =====================================================================
   Acuerdo de pago (familias que ya deben cuotas vencidas): reconoce la deuda, fija cuota inicial y cuotas
   con fechas, y dice qué pasa si se incumple (se puede llenar el pagaré). Se imprime y se firma a mano.
   ===================================================================== */
const deudaVencida = () => [...cuenta.prevFilas.map(x => ({ ...x, anioX: x.anioCobro })), ...cuenta.filas.filter(x => esVenc(x, cuenta.anio)).map(x => ({ ...x, anioX: cuenta.anio }))];
async function aprobarAcuerdo(id) {
  const r = await guard(() => q(db.rpc('acuerdo_aprobar', { p_id: id })), 'Visto bueno registrado: el acuerdo ya cuenta para el acceso de la familia');
  if (r) { acuerdos = acuerdos.map(a => a.id === id ? r : a); modalCuenta(); }
}
window.aprobarAcuerdo = aprobarAcuerdo;
function formAcuerdo() {
  if (!manejaPagos()) return toast('Los acuerdos de pago los hace quien tenga el permiso "Registrar pagos"');
  const l = deudaVencida(), tot = l.reduce((a, x) => a + +x.saldo, 0);
  if (tot <= 0) return toast('Este estudiante no tiene deuda a la fecha (nada vencido ni que venza hoy)');
  const [hy, hm] = hoy().split('-').map(Number), f = new Date(hy, hm, Math.min(S.k.dia_limite_pago || 5, 28));
  const fIni = `${f.getFullYear()}-${String(f.getMonth() + 1).padStart(2, '0')}-${String(f.getDate()).padStart(2, '0')}`;
  openModal(`Acuerdo de pago: ${nom(est(cuenta.eid))}`, `<p>Deuda a la fecha (vencida o que vence hoy): <strong>${cop(tot)}</strong> (${pl(l.length, 'cobro', 'cobros')}${cuenta.prevFilas.length ? ', incluye años anteriores' : ''}). Las cuotas que aún no vencen no entran: se siguen pagando normalmente.</p>
    <div class="formgrid">${fIn('agIni', 'Cuota inicial (al firmar)', 0, DIN + ' oninput="previewAcuerdo()"')}
      <label class="field"><span>Número de cuotas para el resto</span><select id="agN" onchange="previewAcuerdo()">${[1, 2, 3, 4, 5, 6, 8, 10, 12].map(n => opt(n, n, 3)).join('')}</select></label>
      ${fIn('agF', 'Fecha de la primera cuota (luego, cada mes)', fIni, 'type="date" onchange="previewAcuerdo()"')}
      <label class="field chk"><input type="checkbox" id="agInt" checked> Sin intereses de mora mientras cumpla el acuerdo</label>
      ${fTa('agObs', 'Observaciones (opcional)', '', 'Ejemplo: se compromete a pagar además la pensión de cada mes')}</div>
    <div id="agPrev" class="note" style="margin-top:10px"></div>
    <div class="modal-foot"><button class="btn ghost" type="button" onclick="modalCuenta()">Volver</button><button class="btn" type="button" onclick="generarAcuerdo()">Generar acuerdo para imprimir</button></div>`);
  previewAcuerdo();
}
function planAcuerdo() {
  const tot = deudaVencida().reduce((a, x) => a + +x.saldo, 0), ini = Math.max(0, Math.round(+vv('agIni') || 0)), n = +vv('agN') || 1, f0 = vv('agF');
  if (ini > tot) return { error: 'La cuota inicial no puede ser mayor que la deuda' };
  if (!f0) return { error: 'Elija la fecha de la primera cuota' };
  if (f0 < hoy()) return { error: 'La primera cuota no puede ser en una fecha pasada' };
  const resto = tot - ini, base = Math.floor(resto / n / 100) * 100, cuotas = [];
  if (resto > 0 && n > 1 && base < 1000) return { error: 'El saldo es muy pequeño para tantas cuotas: elija menos cuotas' };
  const [y, m, d] = f0.split('-').map(Number);
  for (let i = 0; i < n; i++) {
    const dt = new Date(y, m - 1 + i, 1); const ult = new Date(dt.getFullYear(), dt.getMonth() + 1, 0).getDate();
    const fecha = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(Math.min(d, ult)).padStart(2, '0')}`;
    cuotas.push({ n: i + 1, fecha, valor: i === n - 1 ? resto - base * (n - 1) : base });
  }
  return { tot, ini, cuotas: resto > 0 ? cuotas : [] };
}
function previewAcuerdo() {
  const el = $('#agPrev'); if (!el) return; const p = planAcuerdo();
  el.innerHTML = p.error ? esc(p.error) : `${p.ini ? `Cuota inicial ${cop(p.ini)} al firmar. ` : ''}${p.cuotas.length ? p.cuotas.map(c => `${c.n}) ${fmtF(c.fecha)}: <strong>${cop(c.valor)}</strong>`).join(' · ') : 'Paga todo al firmar.'}`;
}
async function generarAcuerdo() { if (dinMalEn()) return;
  const p = planAcuerdo(); if (p.error) return toast(p.error);
  const e = est(cuenta.eid), l = deudaVencida(), sinInt = $('#agInt').checked, obs = vv('agObs');
  const ac = await q(db.from('acudientes').select('*').eq('estudiante_id', cuenta.eid).order('orden')).catch(() => []);
  const k = S.k, cfg = k.contrato_cfg || {}, titular = cfg.titular || k.nombre, nit = cfg.titular_nit || k.nit || '';
  const rep = '', repDoc = '', ciudad = cfg.ciudad || k.ciudad || '', nMora = cfg.cuotas_mora || 2;
  const a1 = ac[0]?.nombres ? ac[0] : null, a2 = ac[1]?.nombres ? ac[1] : null;
  if (!a1) setTimeout(() => toast('El estudiante no tiene acudientes registrados en la ficha: los datos de los deudores quedan en blanco para llenar a mano'), 400);
  // v0.30: numeración propia del colegio (antes usaba el folio del estudiante y parecía compartida entre colegios)
  const rAc = await db.from('acuerdos_pago').select('id', { count: 'exact' }).eq('colegio_id', ctx.colegio_id).limit(1); if (rAc.error) return toast('No se pudo calcular el número del acuerdo. Intente de nuevo en unos segundos.');
  const nAc = (rAc.count ?? (await all(() => db.from('acuerdos_pago').select('id').eq('colegio_id', ctx.colegio_id).order('id'))).length) + 1;   // ECC: sin tope de 1000 ni reinicio en 0001
  const num = `${k.anio}-${String(nAc).padStart(4, '0')}`;
  // v0.34: el acuerdo cita el número real del contrato de matrícula (año del cobro + folio del estudiante, como en el contrato), no su propio número
  const aniosD = [...new Set(l.map(x => +x.anioX))].sort(), numC = (aniosD.length ? aniosD : [+(cuenta.anio || k.anio)]).map(a => `${a}-${String(e.folio || 0).padStart(4, '0')}`);
  const refC = numC.length > 1 ? `de los contratos de prestación de servicios educativos Nos. ${numC.slice(0, -1).join(', ')} y ${numC[numC.length - 1]}` : `del contrato de prestación de servicios educativos No. ${numC[0]}`;
  const deudores = (a1 ? [a1, a2].filter(Boolean) : [null]).map(a => a ? `<strong>${esc(a.nombres)}</strong>, identificado(a) con ${esc(docAcud(a) || '__________')}` : `${raya('', 240)}, identificado(a) con C.C. No. ${raya('', 110)}`).join(' y ');
  if (faltaLegal().length && !(await avisoLegal('acuerdo'))) return;
  let n = 0; const ORD = ['PRIMERA', 'SEGUNDA', 'TERCERA', 'CUARTA', 'QUINTA', 'SEXTA', 'SÉPTIMA', 'OCTAVA', 'NOVENA', 'DÉCIMA'];
  const cl = t => `<p><strong>${ORD[n++] || 'CLÁUSULA ' + n}.</strong> ${t}</p>`;
  const html = `<section class="doc contrato">${docHead('Acuerdo de pago', `Acuerdo de pago No. ${num}<br>${numC.length > 1 ? 'Contratos' : 'Contrato'} de matrícula No. ${numC.join(', ')}<br>${fechaLarga(hoy())}`)}
    <p>Entre ${titularTxt(titular, nit, k)}, representado(a) legalmente por quien firma al pie de este documento, identificado(a) como aparece al pie de su firma, en adelante <strong>EL COLEGIO</strong>; y ${deudores}, ${a1 && !a2 ? 'acudiente' : 'acudientes'} de <strong>${esc(nom(e))}</strong> (${esc(e.tipo_doc)} ${esc(e.doc)}), en adelante <strong>LOS DEUDORES</strong>, se celebra el siguiente acuerdo de pago:</p>
    ${cl(`<u>Reconocimiento de la deuda.</u> LOS DEUDORES reconocen que a la fecha deben a EL COLEGIO la suma de <strong>${cop(p.tot)} (${pesosLetras(p.tot)})</strong> por los siguientes cobros del servicio educativo, vencidos o que vencen hoy:
      <table style="margin:6px 0"><thead><tr><th>Año</th><th>Concepto</th><th>Mes</th><th style="text-align:right">Saldo</th></tr></thead><tbody>
      ${l.map(x => `<tr><td>${x.anioX}</td><td>${esc(x.concepto)}</td><td>${MESES[x.mes] || ''}</td><td style="text-align:right">${cop(x.saldo)}</td></tr>`).join('')}
      <tr><td colspan="3"><strong>Total</strong></td><td style="text-align:right"><strong>${cop(p.tot)}</strong></td></tr></tbody></table>
      Este reconocimiento interrumpe la prescripción de la deuda (artículo 2539 del Código Civil).`)}
    ${cl(`<u>Forma de pago.</u> LOS DEUDORES pagarán ${p.ini ? `una cuota inicial de <strong>${cop(p.ini)}</strong> al firmar este acuerdo${p.cuotas.length ? ' y el saldo así' : ''}` : 'la deuda así'}:${p.cuotas.length ? `
      <table style="margin:6px 0"><thead><tr><th>Cuota</th><th>Fecha límite</th><th style="text-align:right">Valor</th></tr></thead><tbody>
      ${p.cuotas.map(c => `<tr><td>${c.n}</td><td>${fechaLarga(c.fecha)}</td><td style="text-align:right">${cop(c.valor)}</td></tr>`).join('')}</tbody></table>` : '.'}
      Cada pago se hace por los medios que informe EL COLEGIO y tendrá su recibo. Pueden pagar antes de las fechas, sin penalidad.`)}
    ${cl(`<u>Pensiones siguientes.</u> Este acuerdo no cubre las pensiones y cobros que se causen después de su firma: LOS DEUDORES seguirán pagándolos en las fechas del contrato de matrícula.`)}
    ${cl(sinInt ? `<u>Intereses.</u> Mientras LOS DEUDORES cumplan este acuerdo, EL COLEGIO no cobrará intereses de mora sobre la suma reconocida.` : `<u>Intereses.</u> Sobre los saldos en mora se causarán intereses a la tasa máxima legal certificada por la Superintendencia Financiera de Colombia, sin exceder el límite de usura.`)}
    ${cl(`<u>Incumplimiento.</u> Si LOS DEUDORES no pagan una cuota de este acuerdo en su fecha, o dejan de pagar ${nMora} o más pensiones siguientes, EL COLEGIO podrá exigir de inmediato todo el saldo pendiente${sinInt ? ', con los intereses de mora causados desde el incumplimiento' : ''}, y llenar el pagaré firmado con el contrato de matrícula, si lo hubiere, conforme a su carta de instrucciones, además de las demás acciones legales de cobro.`)}
    ${cl(`<u>Paz y salvo.</u> EL COLEGIO expedirá el paz y salvo cuando se haya pagado la totalidad de lo acordado y no haya otros cobros vencidos.`)}
    ${obs ? cl(`<u>Observaciones.</u> ${esc(obs).replace(/\n/g, '<br>')}`) : ''}
    ${cl(`<u>Aceptación.</u> Se firma en ${raya(ciudad, 140)}, el ${fechaLarga(hoy())}, en dos ejemplares, uno para cada parte. Este acuerdo hace parte ${refC}.`)}
    <div class="firmas-c">${firmaContrato('EL COLEGIO', rep, repDoc ? `C.C. No. ${repDoc}` : 'C.C. No. ____________________ · Representante legal', false)}${firmaContrato('DEUDOR(A)', a1?.nombres, docAcud(a1), true)}${!a1 || a2 ? firmaContrato('DEUDOR(A)', a2?.nombres, docAcud(a2), true) : ''}</div></section>`;
  const g = await guard(() => q(db.rpc('acuerdo_guardar', { p_est: cuenta.eid, p_numero: num, p_total: p.tot, p_inicial: p.ini || 0, p_cuotas: p.cuotas.map(c => ({ fecha: c.fecha, valor: c.valor })) })));
  if (g) { acuerdos = [g, ...acuerdos.filter(a => a.estudiante_id !== cuenta.eid)]; toast(g.aprobado === false ? 'Acuerdo de pago registrado. Queda pendiente del visto bueno de la rectoría: lo verá en su inicio, en «Esperan su aprobación». Mientras tanto, el documento sale como borrador' : `Acuerdo de pago registrado.${+g.inicial ? ' La familia recupera el acceso completo cuando pague la cuota inicial (se registra como un pago normal).' : ' Mientras se cumpla, la familia tiene acceso completo.'}`); }
  const borrador = g && g.aprobado === false;
  showDocs(borrador ? html.replace('<section class="doc contrato">', '<section class="doc contrato"><p style="border:2px dashed #B42318;color:#B42318;padding:6px 10px;font-weight:700;text-align:center">BORRADOR: pendiente del visto bueno de la rectoría. No se firma hasta que se apruebe.</p>') : html, 'Acuerdo de pago', nomArchivo('Acuerdo de pago', e));
}
function acuerdoHTML(eid) {
  const a = acuerdoDe(eid); if (!a) return '';
  const cs = a.cuotas || [];
  if (isFam()) return `<div class="panel"><h2>Su acuerdo de pago</h2><p>Deuda reconocida ${cop(a.total)}, acuerdo No. ${esc(a.numero || '')} del ${fmtF(a.creado_en)}.${a.aprobado === false ? ' <span class="tag t2">Pendiente del visto bueno del colegio</span>' : ''}</p>
    <div class="tbl"><table><thead><tr><th>Cuota</th><th>Fecha límite</th><th>Valor</th></tr></thead><tbody>${+a.inicial ? `<tr><td>Inicial</td><td>Al firmar</td><td>${cop(a.inicial)}</td></tr>` : ''}${cs.map((c, i) => `<tr><td>${i + 1}</td><td>${fmtF(c.fecha)}</td><td>${cop(c.valor)}</td></tr>`).join('')}</tbody></table></div>
    <p class="muted">Mientras pague cada cuota en su fecha (hay 5 días de margen), su familia tiene acceso completo. Las pensiones nuevas se siguen pagando cada mes. Los cobros de abajo aparecen como pendientes porque son la deuda que cubre el acuerdo.</p></div>`;
  return `<div class="note"><strong>Acuerdo de pago vigente (No. ${esc(a.numero || '')}, del ${fmtF(a.creado_en)}).</strong>${a.aprobado === false ? ` <span class="tag t2">Pendiente del visto bueno de la rectoría</span>${puede('aprobar_acuerdos') ? ` <button class="btn sm" type="button" onclick="aprobarAcuerdo('${a.id}')">Dar visto bueno</button>` : ''}` : ''} Deuda reconocida ${cop(a.total)}${+a.inicial ? `; cuota inicial ${cop(a.inicial)}` : ''}${cs.length ? `; ${cs.length} ${cs.length === 1 ? 'cuota' : 'cuotas'} hasta el ${fmtF(cs[cs.length - 1].fecha)}` : ''}.
    Con el visto bueno de la rectoría y mientras los pagos registrados cubran lo acordado a cada fecha (la cuota inicial, al firmar), la familia tiene acceso completo y sus boletines no quedan retenidos. Si se atrasa más de 5 días en una cuota, el acuerdo se da por incumplido solo.
    ${puede("aprobar_acuerdos") ? `<div class="toolbar" style="margin:6px 0 0"><button class="btn ghost sm" type="button" onclick="terminarAcuerdo('${a.id}')">Terminar el acuerdo</button></div>` : ''}</div>`;
}
async function terminarAcuerdo(id) {
  const m = await pedirTexto('Motivo para terminar el acuerdo (por ejemplo: cumplido, incumplido, se firmó uno nuevo):'); if (!m) return;
  const r = await guard(() => q(db.rpc('acuerdo_terminar', { p_id: id, p_motivo: m })), 'Acuerdo terminado');
  if (r !== undefined) { acuerdos = acuerdos.filter(a => a.id !== id); modalCuenta(); }
}

/* =====================================================================
   Cumpleaños (SQL 034): solo directivos (rector, coordinación y secretaría). Ventana una vez al día al entrar
   y recuadro en el Inicio: los de hoy y los de los próximos 7 días (estudiantes, directivos y docentes).
   ===================================================================== */
const diaMes = f => { const d = new Date(String(f).slice(0, 10) + 'T12:00:00'); return d.toLocaleDateString('es-CO', { day: 'numeric', month: 'long' }); };
async function cargarCumples() {
  if (!isDir()) { S.cumples = []; return; }
  S.cumples = await q(db.rpc('cumpleanos', { p_colegio: ctx.colegio_id, p_dias: 7 })).catch(() => []) || [];
}
const cuandoCumple = x => x.dias === 0 ? 'Hoy' : x.dias === 1 ? 'Mañana' : `${diaMes(x.fecha)} (en ${x.dias} días)`;
function felicitar(x) {
  if (x.tipo !== 'estudiante' || !x.telefono) return '';
  const a = (x.acudiente || '').split(' ')[0];
  const txt = `Hola${a ? ', ' + a : ''}. Toda la familia de ${S.k.nombre} le desea un muy feliz cumpleaños a ${x.nombre}. ¡Que tenga un día maravilloso!`;
  return waBtn(x.telefono, txt, 'Felicitar por WhatsApp');
}
function filaCumple(x) {
  const edad = x.edad > 0 ? ` · cumple ${x.edad} ${x.edad === 1 ? 'año' : 'años'}` : '';
  return `<li class="cumple-it"><span><strong>${esc(x.nombre)}</strong> <span class="tag">${x.tipo === 'estudiante' ? 'Estudiante' : esc(x.detalle)}</span><br>
    <span class="muted">${x.tipo === 'estudiante' ? esc(x.detalle) + ' · ' : ''}${cuandoCumple(x)}${edad}</span></span>${x.dias === 0 ? felicitar(x) : ''}</li>`;
}
function listaCumples() {
  const l = S.cumples || [], h = l.filter(x => x.dias === 0), p = l.filter(x => x.dias > 0);
  return `${h.length ? `<h3 class="cumple-h">🎂 Hoy cumplen años</h3><ul class="list">${h.map(filaCumple).join('')}</ul>` : '<p class="muted">Hoy nadie cumple años.</p>'}
    ${p.length ? `<h3 class="cumple-h">Próximos 7 días</h3><ul class="list">${p.map(filaCumple).join('')}</ul>` : ''}`;
}
function panelCumples() {
  if (!isDir() || !(S.cumples || []).length) return '';
  return `<section class="panel cumple-panel"><h2>🎂 Cumpleaños</h2>${listaCumples()}
    <p class="muted" style="margin-top:8px">Los de los estudiantes salen de la ficha de matrícula; los de directivos y docentes, de Usuarios y accesos.</p></section>`;
}
async function cumpleDiario(n) {
  const k = 'cumple:' + ctx.id;
  if (store.get(k) === hoy()) return;
  // si se entró por el Inicio, prepInicio ya los cargó; si no, se consultan aquí (sin pisar otro colegio)
  const l = view === 'inicio' && S.cumples ? S.cumples : await q(db.rpc('cumpleanos', { p_colegio: ctx.colegio_id, p_dias: 7 })).catch(() => []) || [];
  if (n !== cargaN || modo !== 'colegio' || !l.length) return;
  S.cumples = l;
  if (!$('#modal').hidden) return;   // otra ventana abierta: se mostrará la próxima vez que entre hoy
  store.set(k, hoy());
  const nh = S.cumples.filter(x => x.dias === 0).length;
  openModal(nh ? `🎂 ${nh === 1 ? 'Hoy hay un cumpleaños' : `Hoy hay ${nh} cumpleaños`}` : '🎂 Cumpleaños de la semana', `${listaCumples()}
    <div class="modal-foot"><button class="btn" type="button" onclick="closeModal()">Entendido</button></div>`);
}
function formFnacMiembro(id) {
  const m = S.miembros.find(x => x.id === id); if (!m) return;
  openModal(`Fecha de nacimiento: ${m.nombre}`, `<p class="muted">Se usa para el recordatorio de cumpleaños que ven los directivos al entrar.</p>
    <div class="formgrid">${fIn('mFnac', 'Fecha de nacimiento', m.fnac || '', 'type="date" min="1920-01-01" max="2015-12-31"')}</div>
    <div class="modal-foot">${m.fnac ? `<button class="btn ghost" type="button" onclick="guardarFnacMiembro('${id}', true)">Quitar fecha</button>` : ''}<button class="btn ghost" type="button" onclick="closeModal()">Cancelar</button><button class="btn" type="button" onclick="guardarFnacMiembro('${id}')">Guardar</button></div>`);
}
async function guardarFnacMiembro(id, quitar) {
  const f = quitar ? null : vv('mFnac');
  if (!quitar && !f) return toast('Elija la fecha de nacimiento');
  if (f && (f < '1920-01-01' || f > '2015-12-31')) return toast('Revise la fecha de nacimiento');
  const r = await guard(() => uno(db.from('miembros').update({ fnac: f }).eq('id', id).select().single()), quitar ? 'Fecha quitada' : 'Fecha de nacimiento guardada');
  if (r) { Object.assign(S.miembros.find(x => x.id === id), r); closeModal(); await cargarCumples(); render(); }
}

/* =====================================================================
   Superadministrador: instituciones internas y «Cuentas y accesos» (SQL 034)
   ===================================================================== */
async function marcarInterna(id, interna) {
  const c = plat.find(x => x.colegio_id === id); if (!c) return;
  const motivo = await pedirTexto(interna
    ? `${c.nombre} quedará activo de forma permanente: sin prueba, sin cobros y sin límite de estudiantes. Úselo solo para instituciones propias. Escriba el motivo (queda registrado):`
    : `${c.nombre} dejará de ser interna: queda al día hasta el fin de este mes y desde el próximo mes paga su plan. Escriba el motivo (queda registrado):`, 'Motivo');
  if (!motivo) return;
  const ok = await guard(async () => { await q(db.rpc('plataforma_interna', { p_colegio: id, p_interna: interna, p_motivo: motivo })); return true; }, interna ? 'Institución marcada como interna' : 'La institución dejó de ser interna');
  if (ok) { await guard(prepPlataforma); render(); }
}
let cuentas = [];
const ROL_CUENTA = { rector: 'Rector(a)', coordinador: 'Coordinación', secretaria: 'Secretaría', tesoreria: 'Tesorería', docente: 'Docente', acudiente: 'Acudiente', estudiante: 'Estudiante' };
async function verCuentas() {
  const r = await guard(() => all(() => db.rpc('plataforma_cuentas'))); if (!r) return;
  cuentas = r; dibujarCuentas();
}
function dibujarCuentas() {
  const qq = (sel.cq || '').toLowerCase().trim();
  const l = cuentas.filter(c => !qq || `${c.colegio} ${c.nombre} ${c.email} ${c.estudiante || ''}`.toLowerCase().includes(qq));
  openModal('🔐 Cuentas y accesos', `<p class="muted">Todas las cuentas de todos los colegios (sin el de demostración). Las contraseñas se guardan cifradas: nadie puede verlas, ni siquiera el Superadministrador (Ley 1581 de 2012). Si alguien no puede entrar, el colegio le genera un código nuevo en Usuarios y accesos.</p>
    <div class="toolbar"><label class="field"><span>Buscar</span><input type="search" id="cuQ" value="${esc(sel.cq || '')}" placeholder="Colegio, nombre o correo" oninput="sel.cq=this.value;clearTimeout(window._cuT);window._cuT=setTimeout(dibujarCuentasLista,250)"></label>
      <button class="btn ghost sm" type="button" onclick="descargarCuentas()">Descargar CSV</button><span class="muted" id="cuN">${l.length} de ${cuentas.length} cuentas</span></div>
    <div class="tbl" id="cuTbl">${tablaCuentas(l)}</div>`);
}
function dibujarCuentasLista() {
  const qq = (sel.cq || '').toLowerCase().trim();
  const l = cuentas.filter(c => !qq || `${c.colegio} ${c.nombre} ${c.email} ${c.estudiante || ''}`.toLowerCase().includes(qq));
  $('#cuTbl').innerHTML = tablaCuentas(l); $('#cuN').textContent = `${l.length} de ${cuentas.length} cuentas`;
}
function tablaCuentas(l) {
  return l.length ? `<table><thead><tr><th>Colegio</th><th>Persona</th><th>Correo</th><th>Perfil</th><th>Contraseña</th><th>Último ingreso</th><th>Estado</th><th></th></tr></thead><tbody>
    ${l.slice(0, 400).map(c => `<tr class="${c.activo ? '' : 'dim'}"><td>${esc(c.colegio)}</td><td><strong>${esc(c.nombre)}</strong>${c.estudiante ? `<br><span class="muted">${esc(c.estudiante)}</span>` : ''}</td><td>${esc(c.email)}</td>
      <td>${ROL_CUENTA[c.rol] || esc(c.rol)}</td><td>${c.cuenta_creada ? 'Creada' : '<span class="tag t2">Invitación pendiente</span>'}</td><td>${c.ultimo_acceso ? fechaHora(c.ultimo_acceso) : '—'}</td>
      <td>${c.activo ? '<span class="tag">Activa</span>' : `<span class="tag t3">Bloqueada</span>${c.bloqueo_motivo ? `<br><span class="muted">${esc(c.bloqueo_motivo)}</span>` : ''}`}</td>
      <td><button class="btn ghost sm" type="button" onclick="bloquearCuenta('${c.miembro_id}', ${c.activo})">${c.activo ? 'Bloquear' : 'Activar'}</button></td></tr>`).join('')}</tbody></table>
    ${l.length > 400 ? '<p class="muted">Se muestran las primeras 400: use el buscador o descargue el CSV.</p>' : ''}` : '<p class="muted">No hay cuentas con ese filtro.</p>';
}
async function bloquearCuenta(id, bloquear) {
  const c = cuentas.find(x => x.miembro_id === id); if (!c) return;
  const motivo = bloquear ? await pedirTexto(`Motivo para bloquear a ${c.nombre} (${c.colegio}). No podrá entrar a ese colegio hasta que se active:`, 'Motivo') : 'Activada por el Superadministrador';
  if (!motivo) return dibujarCuentas();
  const ok = await guard(async () => { await q(db.rpc('plataforma_bloquear', { p_miembro: id, p_bloquear: bloquear, p_motivo: motivo })); return true; }, bloquear ? 'Cuenta bloqueada' : 'Cuenta activada');
  if (ok) { Object.assign(c, { activo: !bloquear, bloqueo_motivo: bloquear ? motivo : null }); }
  dibujarCuentas();
}
function descargarCuentas() {
  const cab = ['Colegio', 'Persona', 'Estudiante', 'Correo', 'Perfil', 'Contraseña', 'Último ingreso', 'Estado', 'Motivo del bloqueo'];
  const csv = [cab, ...cuentas.map(c => [c.colegio, c.nombre, c.estudiante || '', c.email, ROL_CUENTA[c.rol] || c.rol, c.cuenta_creada ? 'Creada' : 'Invitación pendiente',
    c.ultimo_acceso ? fechaHora(c.ultimo_acceso) : '', c.activo ? 'Activa' : 'Bloqueada', c.bloqueo_motivo || ''])]
    .map(r => r.map(v => { let t = String(v ?? ''); if (/^[=+\-@\t\r]/.test(t)) t = "'" + t; return `"${t.replace(/"/g, '""')}"`; }).join(';')).join('\r\n');
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' }));
  a.download = `Cuentas Colegio-IA ${hoy()}.csv`; document.body.appendChild(a); a.click(); a.remove();
  toast('Archivo descargado');
}
Object.assign(window, { formFnacMiembro, guardarFnacMiembro, marcarInterna, verCuentas, dibujarCuentasLista, bloquearCuenta, descargarCuentas });

/* =====================================================================
   v0.22 · Simulación del ciclo de un colegio nuevo (31 oct 2026)
   1) Carga inicial de estudiantes desde Excel  2) Descargar toda la información  3) Ampliar el plan pagando la diferencia con Bold
   ===================================================================== */
const CARGA_COLS = [
  ['nombres', 'Nombres', 1], ['apellidos', 'Apellidos', 1], ['tipo_doc', 'Tipo de documento', 1, TIPOS_DOC], ['doc', 'Número de documento', 1],
  ['lugar_expedicion', 'Lugar de expedición', 0], ['fnac', 'Fecha de nacimiento (AAAA-MM-DD)', 1], ['lugar_nacimiento', 'Lugar de nacimiento', 0],
  ['sexo', 'Sexo', 1, LISTAS.sexo], ['direccion', 'Dirección', 1], ['barrio', 'Barrio', 1], ['municipio', 'Municipio', 1], ['zona', 'Zona', 1, LISTAS.zona],
  ['estrato', 'Estrato', 1, LISTAS.estrato], ['eps', 'EPS', 1], ['rh', 'Grupo sanguíneo y RH', 0, LISTAS.rh], ['sisben', 'SISBÉN (o No tiene)', 0],
  ['curso', 'Curso', 1], ['jornada', 'Jornada', 1, LISTAS.jornada], ['situacion', 'Situación', 1, LISTAS.situacion],
  ['etnia', 'Grupo étnico', 0, LISTAS.etnia], ['discapacidad', 'Discapacidad', 0, LISTAS.discapacidad], ['institucion_procedencia', 'Institución de procedencia', 0],
  ['a_parentesco', 'Acudiente: parentesco', 0, LISTAS.parentesco], ['a_nombres', 'Acudiente: nombres y apellidos', 1], ['a_tipo_doc', 'Acudiente: tipo de documento', 0, ['CC', 'CE', 'PPT', 'PEP', 'Pasaporte']],
  ['a_doc', 'Acudiente: número de documento', 1], ['a_telefono', 'Acudiente: teléfono', 1], ['a_email', 'Acudiente: correo', 1], ['a_direccion', 'Acudiente: dirección', 1], ['a_ocupacion', 'Acudiente: ocupación', 0], ['aut_datos', 'Autoriza tratamiento de datos (Sí o No)', 0, ['Sí', 'No']], ['aut_imagen', 'Autoriza uso de imagen (Sí o No)', 0, ['Sí', 'No']],
  ['fecha_matricula', 'Fecha de matrícula (opcional)', 0], ['al_dia_hasta', 'Pagos al día hasta el mes (1 a 12, opcional)', 0]];
// v0.29: lo que traen otros programas (fechas dd/mm/aaaa, «T.I.», «Registro civil», sexo F/M, «x» en autorizaciones)
const SINONIMOS = { tipo_doc: { 'ti': 'TI', 't.i': 'TI', 't.i.': 'TI', 'tarjeta de identidad': 'TI', 'rc': 'RC', 'r.c': 'RC', 'r.c.': 'RC', 'registro civil': 'RC', 'registro civil de nacimiento': 'RC', 'cc': 'CC', 'c.c': 'CC', 'c.c.': 'CC', 'cedula': 'CC', 'cedula de ciudadania': 'CC', 'ce': 'CE', 'c.e.': 'CE', 'cedula de extranjeria': 'CE', 'nuip': 'NUIP' },
  a_tipo_doc: { 'cc': 'CC', 'c.c': 'CC', 'c.c.': 'CC', 'cedula': 'CC', 'cedula de ciudadania': 'CC', 'ce': 'CE', 'c.e.': 'CE', 'cedula de extranjeria': 'CE', 'pasaporte': 'Pasaporte' },
  sexo: { 'f': 'Femenino', 'm': 'Masculino', 'femenino': 'Femenino', 'masculino': 'Masculino', 'mujer': 'Femenino', 'hombre': 'Masculino' },
  aut_datos: { 'x': 'Sí', 'si': 'Sí', 's': 'Sí', 'no': 'No', 'n': 'No' }, aut_imagen: { 'x': 'Sí', 'si': 'Sí', 's': 'Sí', 'no': 'No', 'n': 'No' } };
// dd/mm/aaaa, d-m-aaaa o aaaa-m-d → AAAA-MM-DD
function fechaFlexible(v) {
  const t = String(v || '').trim(); let m;
  if ((m = t.match(/^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4})$/))) { let [d, mm] = [m[1], m[2]]; if (+mm > 12 && +d <= 12) [d, mm] = [mm, d]; return `${m[3]}-${mm.padStart(2, '0')}-${d.padStart(2, '0')}`; }   // mes/día de otros programas
  if ((m = t.match(/^(\d{4})[\/.-](\d{1,2})[\/.-](\d{1,2})$/))) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  return t;
}
const sinTilde = t => String(t ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
let carga = null;
function avisoTopePlan(n) {
  const pm = S.estado?.plan_max; if (!pm || S.k.demo || S.k.interna || n < pm * 0.9) return '';
  return `<div class="note ${n >= pm ? 'bloqueo' : ''}"><strong>${n >= pm ? 'Su plan está completo' : 'Su plan está casi completo'}:</strong> ${n.toLocaleString("es-CO")} de ${pm.toLocaleString("es-CO")} estudiantes activos.
    ${esRector() ? '<button class="btn sm" type="button" onclick="formAmpliarPlan()">Ampliar el plan</button>' : 'La rectoría puede ampliar el plan.'}</div>`;
}
async function plantillaCarga() {
  const ej = ['SOFÍA', 'GÓMEZ RÍOS', 'RC', '1081234567', 'CIÉNAGA', '2019-05-10', 'CIÉNAGA', 'Femenino', 'CRA 3 # 4-5', 'CENTRO', 'CIÉNAGA', 'Urbana', '2', 'NUEVA EPS', 'O+', 'B4',
    S.grupos[0]?.nombre || 'PRIMERO A', 'Mañana', 'Nuevo', 'No aplica', 'No aplica', '', 'Madre', 'ANA RÍOS', 'CC', '57111222', '3015556677', 'ana@correo.com', 'CRA 3 # 4-5', 'COMERCIANTE', 'Sí', 'Sí', '', ''];
  const opciones = CARGA_COLS.filter(c => c[3]).map(c => [c[1], c[3].filter(Boolean).join(' · ')]);
  const b = await escribirXlsx([{ nombre: 'Estudiantes', filas: [CARGA_COLS.map(c => c[1] + (c[2] ? ' *' : '')), ej] },
    { nombre: 'Opciones', filas: [['Columna', 'Valores permitidos'], ['Curso', S.grupos.map(g => g.nombre).join(' · ')], ...opciones,
      ['Instrucciones', 'Borre la fila de ejemplo. Una fila por estudiante. Las columnas con * son obligatorias (las pide el SIMAT). Las fechas en formato AAAA-MM-DD o DD/MM/AAAA.'],
      ['Si viene de otro programa a mitad de año', 'En «Pagos al día hasta el mes» escriba el último mes que cada familia ya pagó en el sistema anterior (por ejemplo 10 = octubre): esas cuotas no se cobran en Colegio-IA. Si lo deja vacío, al subir el archivo se le pregunta qué hacer con los meses ya corridos.']] }]);
  descargarBlob(b, `Plantilla de matrícula ${S.k.nombre}.xlsx`);
}
function formCargaExcel() {
  carga = null;
  openModal('Cargar estudiantes desde Excel', `<ol class="pasos"><li><button class="btn ghost sm" type="button" onclick="plantillaCarga()">Descargue la plantilla</button> y llénela en Excel: una fila por estudiante, con su acudiente responsable de pagos.</li>
    <li>Súbala aquí. Antes de guardar, Colegio-IA le muestra qué filas están completas y cuáles tienen datos por corregir.</li></ol>
    <label class="btn">Elegir archivo (.xlsx o .csv)<input type="file" accept=".xlsx,.csv" hidden onchange="leerCarga(this.files[0]);this.value=''"></label>
    <div id="cargaRes" style="margin-top:12px"></div>
    <div class="modal-foot"><button class="btn ghost" type="button" onclick="closeModal()">Cerrar</button></div>`);
}
function validarFilaCarga(o, docs) {
  const f = [];
  CARGA_COLS.forEach(([k, l, ob, lista]) => {
    if (ob && !o[k]) return f.push(l);
    if (lista && o[k]) { const s = SINONIMOS[k]?.[sinTilde(o[k]).replace(/\s+/g, ' ')], m = s || lista.find(x => sinTilde(x) === sinTilde(o[k])); if (m == null) f.push(`${l} (no válido: escriba ${lista.filter(Boolean).join(', ')})`); else o[k] = m; }
  });
  if (o.fecha_matricula && (!fechaReal(o.fecha_matricula) || o.fecha_matricula > hoy())) f.push('Fecha de matrícula (AAAA-MM-DD, que exista y no sea futura)');
  if (o.al_dia_hasta && !(/^\d{1,2}$/.test(o.al_dia_hasta) && +o.al_dia_hasta >= 1 && +o.al_dia_hasta <= 12)) f.push('Pagos al día hasta el mes (un número de 1 a 12)');
  if (o.doc && !docOk(o.tipo_doc, o.doc)) f.push(['CC', 'TI', 'RC', 'NUIP'].includes(o.tipo_doc) ? 'Número de documento (solo números, sin puntos ni letras)' : 'Número de documento (letras y números, sin puntos)');
  if (o.doc && docs.has(o.doc)) f.push('Documento repetido en el archivo');
  if (o.fnac && !fechaReal(o.fnac)) f.push('Fecha de nacimiento (AAAA-MM-DD y que exista en el calendario)');
  else if (o.fnac && (o.fnac > hoy() || o.fnac < '1990-01-01')) f.push('Fecha de nacimiento (no puede ser futura ni anterior a 1990)');
  if (o.a_email && !correoOk(o.a_email)) f.push('Correo del acudiente');
  if (o.a_telefono && !telOk(o.a_telefono)) f.push('Teléfono del acudiente');
  if (o.a_doc && !docOk(o.a_tipo_doc || 'CC', o.a_doc)) f.push('Documento del acudiente (sin puntos; la cédula solo con números)');
  // v0.35: «CLEI 5» también sirve para el curso «CLEI 5 SEMESTRE 1» si es el único que empieza así
  const g = S.grupos.find(x => sinTilde(x.nombre) === sinTilde(o.curso)) || (o.curso ? (l => l.length === 1 ? l[0] : null)(S.grupos.filter(x => sinTilde(x.nombre).startsWith(sinTilde(o.curso) + ' '))) : null); if (o.curso && !g) f.push(`Curso "${o.curso}" no existe`); else if (g) o.grupo_id = g.id;
  return f;
}
async function leerCarga(file) {
  try { await leerCarga0(file); }
  catch (e) { console.warn(e); const b = $('#cargaRes'); if (b) b.innerHTML = `<p class="err">No se pudo revisar el archivo (${esc(msg(e))}). Revise que las fechas estén como AAAA-MM-DD o DD/MM/AAAA y vuelva a subirlo.</p>`; }
}
async function leerCarga0(file) {
  const box = $('#cargaRes'); if (!file) return; box.innerHTML = '<p class="muted">Leyendo el archivo…</p>';
  let filas;
  try { filas = /\.csv$/i.test(file.name) ? leerCsv(await file.text()) : await leerXlsx(await file.arrayBuffer()); }
  catch (e) { box.innerHTML = `<p class="err">No se pudo leer el archivo: ${esc(e.message || e)}. Use la plantilla en formato .xlsx.</p>`; return; }
  const cab = (filas.shift() || []).map(x => sinTilde(String(x).replace(/\*/g, '')));
  const idx = CARGA_COLS.map(([, l]) => cab.indexOf(sinTilde(l)));
  if (idx.filter(i => i >= 0).length < 10) { box.innerHTML = '<p class="err">El archivo no tiene las columnas de la plantilla. Descargue la plantilla y copie allí sus datos.</p>'; return; }
  const docs = new Set(), yaEst = new Map(S.ests.map(e => [e.doc, e]));
  carga = filas.filter(r => r.some(v => String(v).trim())).map((r, n) => {
    const o = {}; CARGA_COLS.forEach(([k], i) => { let v = idx[i] >= 0 ? String(r[idx[i]] ?? '').trim().replace(/\s+/g, ' ') : ''; if (['fnac', 'fecha_matricula'].includes(k)) v = /^\d{4,5}(\.\d+)?$/.test(v) ? fechaExcel(v) : fechaFlexible(v); if (['doc', 'a_doc'].includes(k)) v = v.replace(/[\s.]/g, ''); if (k === 'a_email') v = v.toLowerCase(); o[k] = v; });
    const ya = o.doc && yaEst.get(o.doc);
    if (ya) return { fila: n + 2, o, errs: [], ya };
    const errs = validarFilaCarga(o, docs); if (o.doc) docs.add(o.doc); return { fila: n + 2, o, errs };
  });
  const yaL = carga.filter(x => x.ya); carga = carga.filter(x => !x.ya);
  const ok = carga.filter(x => !x.errs.length), mal = carga.filter(x => x.errs.length), pm = S.estado?.plan_max || 0, act = S.ests.filter(e => e.estado === 'Activo' && !e.control).length;
  const mesHoy = +hoy().slice(5, 7), mitad = mesHoy > 2 && S.k.anio === +hoy().slice(0, 4) && ok.some(x => !x.o.al_dia_hasta);
  const cupo = S.k.interna || S.k.demo || !pm ? Infinity : Math.max(0, pm - act);
  box.innerHTML = `<p><strong>${pl(carga.length + yaL.length, 'fila leída', 'filas leídas')}</strong>: <span class="tag ok-tag">${pl(ok.length, "completa", "completas")}</span> ${mal.length ? `<span class="tag t3">${mal.length} por corregir</span>` : ''} ${yaL.length ? `<span class="tag">${yaL.length} ya matriculados (se omiten)</span>` : ''}</p>
    ${yaL.some(x => sinTilde(`${x.o.nombres} ${x.o.apellidos}`) !== sinTilde(nom(x.ya))) ? `<div class="note">Algunos documentos ya están matriculados con otro nombre: ${yaL.filter(x => sinTilde(`${x.o.nombres} ${x.o.apellidos}`) !== sinTilde(nom(x.ya))).slice(0, 5).map(x => `fila ${x.fila} (${esc(x.o.doc)}) ya es ${esc(nom(x.ya))}`).join('; ')}. Revíselos.</div>` : ''}
    ${mitad ? `<div class="note"><strong>Está cargando estudiantes a mitad de año.</strong> ¿Qué hacemos con las cuotas de los meses ya corridos (de las filas sin «Pagos al día hasta»)?
      <label class="field" style="margin-top:6px"><span>Cuotas anteriores</span><select id="cargaDesde">
        <option value="${mesHoy}">Vienen al día hasta ${MESES[mesHoy].toLowerCase()} (pagaron en el sistema anterior): se cobra desde ${MESES[(mesHoy % 12) + 1].toLowerCase()}</option>
        <option value="${mesHoy - 1}" selected>Vienen al día hasta ${MESES[mesHoy - 1].toLowerCase()}: se cobra desde ${MESES[mesHoy].toLowerCase()}</option>
        <option value="0">Se cobran todas las cuotas del año (también la matrícula)</option></select></label></div>` : ''}
    ${ok.length > cupo ? `<div class="note bloqueo">Su plan permite ${pl(cupo, 'estudiante', 'estudiantes')} más. Amplíe el plan antes de cargar todos. <button class="btn sm" type="button" onclick="closeModal();formAmpliarPlan()">Ampliar el plan</button></div>` : ''}
    ${mal.length ? `<div class="tbl" style="max-height:260px;overflow:auto"><table><thead><tr><th>Fila</th><th>Estudiante</th><th>Por corregir</th></tr></thead><tbody>${mal.map(x => `<tr><td>${x.fila}</td><td>${esc(`${x.o.nombres} ${x.o.apellidos}`)}</td><td>${x.errs.map(esc).join(', ')}</td></tr>`).join('')}</tbody></table></div><p class="muted">Corrija esas filas en el Excel y vuelva a subirlo; los estudiantes ya matriculados se omiten solos.</p>` : ''}
    ${ok.length ? `<div class="toolbar"><button class="btn" type="button" id="cargaBtn" onclick="guardarCarga()">Matricular ${Math.min(ok.length, cupo)} ${Math.min(ok.length, cupo) === 1 ? 'estudiante' : 'estudiantes'}</button></div>` : ''}`;
}
async function guardarCarga() {
  const ok = (carga || []).filter(x => !x.errs.length); if (!ok.length) return;
  const malG = (carga || []).filter(x => x.errs.length).map(x => `Fila ${x.fila} (${x.o.nombres || ''} ${x.o.apellidos || ''}): ${x.errs.join(', ')}`);   // v0.33: se recuerdan las filas que no se cargaron
  let n = 0, fallas = [];
  const desde = $('#cargaDesde') ? +$('#cargaDesde').value : null, an = S.k.anio, finMes = m => new Date(an, m, 0).toISOString().slice(0, 10);
  const cerrarBtn = document.querySelector('#modal .modal-foot .btn.ghost'); if (cerrarBtn) { cerrarBtn.disabled = true; cerrarBtn.title = 'Espere a que termine la carga'; }
  const xBtn = document.querySelector('#modal .modal-head .btn'); if (xBtn) xBtn.disabled = true; window.cargandoExcel = true;
  await busy('#cargaBtn', async () => {
    for (const { o, fila } of ok) {
      if (n % 10 === 0) { const b = $('#cargaBtn'); if (b) b.textContent = `Guardando ${nf(n)} de ${nf(ok.length)}… no cierre esta ventana`; }
      const d = { nombres: o.nombres, apellidos: o.apellidos, tipo_doc: o.tipo_doc, doc: o.doc, lugar_expedicion: o.lugar_expedicion, fnac: o.fnac, lugar_nacimiento: o.lugar_nacimiento,
        sexo: o.sexo, pais_origen: 'Colombia', direccion: o.direccion, barrio: o.barrio, municipio: o.municipio, zona: o.zona, estrato: o.estrato, eps: o.eps, rh: o.rh, sisben: o.sisben,
        etnia: o.etnia || 'No aplica', discapacidad: o.discapacidad || 'No aplica', capacidades_excepcionales: 'No aplica', grupo_id: o.grupo_id, jornada: o.jornada, situacion: o.situacion,
        fecha_matricula: o.fecha_matricula || hoy(), al_dia_hasta: o.al_dia_hasta ? finMes(+o.al_dia_hasta) : desde ? finMes(desde) : null, institucion_procedencia: o.institucion_procedencia, autoriza_datos: o.aut_datos === 'Sí', autoriza_imagen: o.aut_imagen === 'Sí', autoriza_por: o.aut_datos === 'Sí' ? o.a_nombres || null : null, autoriza_fecha: o.aut_datos === 'Sí' ? hoy() : null, acudiente_nombre: o.a_nombres, acudiente_tel: o.a_telefono, colegio_id: ctx.colegio_id };
      try {
        const e = await q(db.from('estudiantes').insert(d).select().single());
        await q(db.from('acudientes').insert({ colegio_id: ctx.colegio_id, estudiante_id: e.id, orden: 1, parentesco: o.a_parentesco || 'Madre', nombres: o.a_nombres, tipo_doc: o.a_tipo_doc || 'CC',
          doc: o.a_doc, telefono: o.a_telefono, email: o.a_email, direccion: o.a_direccion, ocupacion: o.a_ocupacion, responsable_pago: true }));
        S.ests.push(e); n++;
      } catch (er) { fallas.push(`Fila ${fila}: ${msg(er)}`); if (/plan permite/i.test(msg(er))) { const resto = ok.length - n - fallas.length; if (resto > 0) fallas.push(`y ${pl(resto, 'fila más que no se intentó', 'filas más que no se intentaron')} porque el plan llegó a su tope: amplíe el plan y vuelva a subir el archivo (las ya matriculadas se omiten)`); break; } }
    }
  });
  if (cerrarBtn) cerrarBtn.disabled = false; if (xBtn) xBtn.disabled = false; window.cargandoExcel = false;
  S.acud = await all(() => db.from('acudientes').select('*').eq('colegio_id', ctx.colegio_id).order('orden'));
  carga = null; toast(pl(n, 'estudiante matriculado', 'estudiantes matriculados')); render();   // v0.32: el resultado se muestra después de redibujar
  await new Promise(r => setTimeout(r, 50)); const cr = $('#cargaRes'); if (cr) $('#cargaRes').innerHTML = `<div class="note"><strong>${pl(n, 'estudiante matriculado', 'estudiantes matriculados')}.</strong>${fallas.length ? `<br>No se pudieron guardar ${pl(ok.length - n, 'fila', 'filas')}: ${fallas.slice(0, 5).map(esc).join('; ')}${fallas.length > 5 ? '…' : ''}` : ''}<br>Ahora puede dar acceso a cada familia desde la ficha del estudiante.</div>${malG.length ? `<div class="note bloqueo"><strong>${pl(malG.length, 'fila quedó', 'filas quedaron')} sin cargar por datos por corregir:</strong><ul class="list">${malG.slice(0, 50).map(t => `<li>${esc(t)}</li>`).join('')}</ul>Corríjalas en el Excel y súbalo de nuevo: los ya matriculados se omiten solos.</div>` : ''}`;
}

// Descargar toda la información del colegio en un solo Excel (una hoja por tema)
async function descargarTodo(btn) {
  if (!esRector()) return toast('Solo la rectoría puede descargar toda la información');
  const c = ctx.colegio_id, tx = (t, sel = '*', ord = 'id') => all(() => db.from(t).select(sel).eq('colegio_id', c).order(ord));
  await busy(btn, async () => {
    toast('Preparando el archivo con toda la información…');
    const [ests, acs, mie, pag, obs, asi, act, nac, hist, con, dsol] = await Promise.all([tx('estudiantes'), tx('acudientes'), tx('miembros', 'nombre,email,rol,activo,estudiante_id,ultimo_acceso'),
      tx('pagos'), tx('observador'), tx('asistencia', '*', 'fecha'), tx('actividades'), tx('notas_act', '*', 'actividad_id'), tx('historial', '*', 'anio'), tx('conceptos'),
      tx('doc_solicitudes', 'id,estudiante_id,tipo,periodo,anio,valor,medio,estado,referencia,atendido_nombre,pagado_en')]);
    const nts = await tx('notas', 'estudiante_id,asignatura_id,anio,periodo,valor', 'estudiante_id');
    const gOx = new Map(S.grupos.map(g => [g.nombre, g.grado]));   // v0.35: por grado y por estudiante, como la pantalla de cartera
    const cart = (await q(db.rpc('cartera', { p_colegio: c, p_anio: S.k.anio }))).sort((x, y) => (gOx.get(x.grupo) ?? 999) - (gOx.get(y.grupo) ?? 999) || String(x.grupo || '').localeCompare(String(y.grupo || ''), 'es') || String(x.nombre).localeCompare(String(y.nombre), 'es'));   // v0.34: saldos por estudiante
    const nomE = Object.fromEntries(ests.map(e => [e.id, `${e.apellidos} ${e.nombres}`])), gN = id => grupo(id)?.nombre || '', aN = id => S.asigs.find(a => a.id === id)?.nombre || '';
    const actN = Object.fromEntries(act.map(a => [a.id, a])), conN = Object.fromEntries(con.map(x => [x.id, x.nombre]));
    const tabla = (l, cols) => [cols.map(x => x[0]), ...l.map(r => cols.map(x => { const v = x[1](r); return v == null ? '' : typeof v === 'boolean' ? (v ? 'Sí' : 'No') : v; }))];
    const campos = l => l.length ? Object.keys(l[0]).filter(k => !/^(id|colegio_id|foto|imagen)$/.test(k)) : [];
    // encabezados en palabras (no los nombres técnicos de la base)
    const CT = { nombres: 'Nombres', apellidos: 'Apellidos', tipo_doc: 'Tipo de documento', doc: 'Documento', fnac: 'Fecha de nacimiento', acudiente_tel: 'Teléfono del acudiente', fecha_matricula: 'Fecha de matrícula', fecha_retiro: 'Fecha de retiro', motivo_retiro: 'Motivo del retiro', lugar_expedicion: 'Lugar de expedición', lugar_nacimiento: 'Lugar de nacimiento', rh: 'RH', eps: 'EPS', sisben: 'SISBÉN', aut_datos: 'Autoriza datos', aut_imagen: 'Autoriza imagen', al_dia_hasta: 'Al día hasta', condicion_especial: 'Condición especial', recomendaciones_medicas: 'Recomendaciones médicas', estudiante_id: 'Estudiante', responsable_pago: 'Responsable del pago', creado_en: 'Creado el' };
    const ct = k => CT[k] || (k.charAt(0).toUpperCase() + k.slice(1)).replace(/_/g, ' ');
    const hojas = [
      { nombre: 'Estudiantes', filas: tabla(ests, [['Curso', r => gN(r.grupo_id)], ...campos(ests).filter(k => k !== 'grupo_id').map(k => [ct(k), r => r[k]])]) },
      { nombre: 'Acudientes', filas: tabla(acs, [['Estudiante', r => nomE[r.estudiante_id]], ...campos(acs).filter(k => k !== 'estudiante_id').map(k => [ct(k), r => r[k]])]) },
      { nombre: 'Usuarios', filas: tabla(mie, [['Nombre', r => r.nombre], ['Correo', r => r.email], ['Perfil', r => ROL_TXT[r.rol] || r.rol], ['Estudiante', r => nomE[r.estudiante_id]], ['Activo', r => r.activo], ['Último acceso', r => r.ultimo_acceso]]) },
      { nombre: 'Notas de actividades', filas: tabla(nac, [['Estudiante', r => nomE[r.estudiante_id]], ['Curso', r => gN(actN[r.actividad_id]?.grupo_id)], ['Asignatura', r => aN(actN[r.actividad_id]?.asignatura_id)], ['Año', r => actN[r.actividad_id]?.anio], ['Periodo', r => actN[r.actividad_id]?.periodo], ['Actividad', r => actN[r.actividad_id]?.nombre], ['Calificación', r => +r.valor]]) },
      { nombre: 'Definitivas por periodo', filas: tabla(nts, [['Estudiante', r => nomE[r.estudiante_id]], ['Asignatura', r => aN(r.asignatura_id)], ['Año', r => r.anio], ['Periodo', r => r.periodo], ['Calificación', r => r.valor == null ? '' : +r.valor]]) },
      { nombre: 'Asistencia', filas: tabla(asi, [['Fecha', r => r.fecha], ['Estudiante', r => nomE[r.estudiante_id]], ['Estado', r => ({ P: 'Presente', A: 'Ausente', T: 'Tarde', E: 'Excusa' })[String(r.estado).trim()] || r.estado]]) },
      { nombre: 'Observador', filas: tabla(obs, [['Fecha', r => r.fecha], ['Estudiante', r => nomE[r.estudiante_id]], ['Tipo', r => r.tipo], ['Descripción', r => r.descripcion], ['Compromiso', r => r.compromiso], ['Seguimiento', r => r.seguimiento], ['Registró', r => r.autor_nombre]]) },
      { nombre: 'Pagos', filas: tabla(pag, [['Recibo', r => r.recibo], ['Fecha', r => r.fecha], ['Estudiante', r => nomE[r.estudiante_id]], ['Concepto', r => conN[r.concepto_id]], ['Año', r => r.anio], ['Mes', r => r.mes], ['Valor', r => +r.valor], ['Medio', r => r.medio], ['Referencia', r => r.referencia], ['Anulado', r => r.anulado], ['Registró', r => r.registrado_nombre]]) },
      { nombre: 'Documentos pagados', filas: tabla(dsol.filter(d => d.estado === 'Pagado' && +d.valor > 0), [['Fecha de pago', r => String(r.pagado_en || '').slice(0, 10)], ['Estudiante', r => nomE[r.estudiante_id]], ['Documento', r => DOC_TXT[r.tipo] || r.tipo], ['Periodo', r => r.periodo], ['Año', r => r.anio], ['Valor', r => +r.valor], ['Medio', r => ({ bold: 'Bold', llave: 'Llave Bre-B / transferencia', efectivo: 'Efectivo' })[r.medio] || r.medio], ['Referencia', r => r.referencia], ['Confirmó', r => r.atendido_nombre]]) },
      { nombre: `Cartera ${S.k.anio}`, filas: tabla(cart, [['Estudiante', r => r.nombre], ['Curso', r => r.grupo], ['Estado', r => r.estado], ['Cobrado en el año', r => +r.cobrado], ['Pagado', r => +r.pagado], ['Saldo vencido', r => +r.saldo_vencido], ['Saldo total del año', r => +r.saldo_total]]) },
      { nombre: 'Historial de años', filas: tabla(hist, [['Año', r => r.anio], ['Estudiante', r => nomE[r.estudiante_id]], ['Curso', r => r.grupo_nombre], ['Resultado', r => r.resultado]]) },
      { nombre: 'Costos', filas: tabla(con, [['Año', r => r.anio], ['Concepto', r => r.nombre], ['Periodicidad', r => r.periodicidad], ['Valor', r => +r.valor], ['Meses', r => (r.meses || []).join(', ')]]) },
      { nombre: 'Acerca de este archivo', filas: [['Colegio', S.k.nombre], ['Fecha', fechaLarga()], ['Generado con', 'Colegio-IA · SkyNet Genesis'], ['Correo', 'soporte@skynetgenesis.com'], ['WhatsApp', '304 437 5758']] },
    ];
    descargarBlob(await escribirXlsx(hojas), `Información completa ${S.k.nombre} ${hoy()}.xlsx`);
    return true;
  });
}

// Ampliar el plan: en prueba o sin meses pagados por delante se cambia de inmediato; con meses ya pagados se paga la diferencia con Bold
const PLANES_AMPLIAR = [100, 250, 500, 1000, ...Array.from({ length: 20 }, (_, i) => 1100 + i * 100)];
const planTxt = n => PLAN_TXT[n] || `Hasta ${n.toLocaleString('es-CO')} estudiantes`;
async function formAmpliarPlan() {
  if (!esRector()) return toast('Solo la rectoría puede ampliar el plan');
  const e = S.estado = await q(db.rpc('estado_colegio', { p_colegio: ctx.colegio_id })).catch(() => S.estado) || {};
  const pm = e.plan_max || 100, ops = PLANES_AMPLIAR.filter(n => n > pm);
  // v0.29: si hay menos estudiantes activos, también se puede bajar de plan (desde el próximo pago)
  const act = S.ests.filter(x => x.estado === 'Activo' && !x.control).length, bajar = PLANES_AMPLIAR.filter(n => n < pm && n >= act);
  if (!ops.length && !bajar.length) return toast('Para más de 3.000 estudiantes escríbanos por WhatsApp al 304 437 5758');
  openModal('Plan del colegio', `<p>Plan actual: <strong>${planTxt(pm)}</strong> (${cop(precioPlan(pm))} al mes). Estudiantes activos hoy: <strong>${act.toLocaleString('es-CO')}</strong>.</p>
    ${ops.length ? `<label class="field"><span>Ampliar a</span><select id="apPlan" onchange="calcAmpliar()">${ops.map(n => opt(n, `${planTxt(n)} · ${cop(precioPlan(n))} al mes`)).join('')}</select></label>
    <div id="apRes" style="margin-top:10px"><p class="muted">Calculando…</p></div>` : ''}
    ${bajar.length ? `<div class="note" style="margin-top:12px"><strong>¿Tiene menos estudiantes?</strong> Puede bajar a un plan menor (mínimo el de sus ${act.toLocaleString('es-CO')} activos). Aplica desde su próximo pago; lo ya pagado no se devuelve.
      <div class="toolbar" style="margin-top:6px"><select id="bjPlan">${bajar.map(n => opt(n, `${planTxt(n)} · ${cop(precioPlan(n))} al mes`, bajar[0])).join('')}</select><button class="btn ghost" type="button" onclick="bajarPlan()">Bajar el plan</button></div></div>` : ''}
    <div class="modal-foot"><button class="btn ghost" type="button" onclick="closeModal()">Cancelar</button></div>`);
  calcAmpliar();
}
async function bajarPlan() {
  const p = +$('#bjPlan').value;
  if (!(await confirmar(`¿Bajar el plan a ${planTxt(p).toLowerCase()} (${cop(precioPlan(p))} al mes)? Si después matricula más estudiantes, tendrá que ampliarlo de nuevo.`, 'Sí, bajar el plan'))) return;
  const r = await guard(() => q(db.rpc('plan_bajar', { p_colegio: ctx.colegio_id, p_plan: p })), `Plan ajustado: ${planTxt(p).toLowerCase()}`);
  if (r) { S.estado = await q(db.rpc('estado_colegio', { p_colegio: ctx.colegio_id })).catch(() => S.estado); closeModal(); render(); }
}
window.bajarPlan = bajarPlan;
async function calcAmpliar() {
  const p = +$('#apPlan')?.value, box = $('#apRes'); if (!p || !box) return;
  const r = await q(db.rpc('plan_cambio', { p_colegio: ctx.colegio_id, p_plan: p, p_aplicar: false })).catch(er => ({ error: msg(er) }));
  if (r.error) { box.innerHTML = `<p class="err">${esc(r.error)}</p>`; return; }
  box.innerHTML = r.total > 0
    ? `<p>Ya tiene ${r.meses} ${r.meses === 1 ? 'mes pagado' : 'meses pagados'} con el plan actual. Para ampliar hoy, pague la diferencia: ${cop(r.dif_mes)} × ${r.meses} = <strong>${cop(r.total)}</strong>.</p>
       <p class="muted">Apenas Bold confirme el pago, el plan nuevo queda activo (puede tardar unos minutos). Desde el siguiente mes pagará ${cop(precioPlan(p))}.</p>
       <button class="btn" type="button" onclick="pagarAmpliar(this,${p},${r.total})">Pagar la diferencia con Bold</button>`
    : `<p>${r.en_prueba ? 'Está en la prueba gratis: el cambio no tiene costo ahora.' : 'No tiene meses pagados por delante: el cambio no tiene costo ahora.'} Desde su próximo pago, la mensualidad será de <strong>${cop(precioPlan(p))}</strong>.</p>
       <button class="btn" type="button" onclick="aplicarAmpliar(this,${p})">Ampliar ahora</button>`;
}
async function aplicarAmpliar(btn, p) {
  const r = await busy(btn, () => q(db.rpc('plan_cambio', { p_colegio: ctx.colegio_id, p_plan: p, p_aplicar: true })).catch(er => { toast(msg(er)); return null; }));
  if (!r) return;
  S.estado = await q(db.rpc('estado_colegio', { p_colegio: ctx.colegio_id })).catch(() => S.estado);
  S.susc = await q(db.rpc('mi_suscripcion', { p_colegio: ctx.colegio_id })).catch(() => S.susc);
  S.k = await leerColegio(ctx.colegio_id).catch(() => S.k);
  closeModal(); toast(`Plan ampliado: ${planTxt(p)}`); render();
}
async function pagarAmpliar(btn, p, total) {
  if (btn) { btn.disabled = true; btn.textContent = 'Abriendo Bold…'; }
  try {
    const qs = new URLSearchParams({ plan: 'genesis:paq_dif-x' + Math.round(total / 1000), empresa: `${ctx.colegio_id}__s${p}`, meses: '1', org: (ctx.colegios?.nombre || '').slice(0, 40), volver: location.origin + '/' });
    const r = await fetch('https://skynetgenesis.com/bold-firma.php?' + qs.toString(), { cache: 'no-store' }), d = await r.json();
    if (!r.ok || !d.ok) throw new Error(d.error || 'firma');
    if (+d.amount !== total) throw new Error('valor');
    if (!window.BoldCheckout) await new Promise((ok, ko) => { const sc = document.createElement('script'); sc.src = 'https://checkout.bold.co/library/boldPaymentButton.js'; sc.onload = ok; sc.onerror = ko; document.head.appendChild(sc); });
    new window.BoldCheckout({ orderId: d.orderId, currency: d.currency, amount: String(d.amount), apiKey: d.apiKey, integritySignature: d.signature, description: d.description, redirectionUrl: d.redirectionUrl }).open();
  } catch { toast('No se pudo abrir el pago con Bold. Intente de nuevo o escríbanos por WhatsApp al 304 437 5758.'); }
  finally { if (btn) { btn.disabled = false; btn.textContent = 'Pagar la diferencia con Bold'; } }
}
function ocultarArranque() { store.set('arranque:' + ctx.colegio_id, 'oculto'); render(); }
Object.assign(window, { cop, precioPlan, ocultarArranque, formCargaExcel, plantillaCarga, leerCarga, guardarCarga, descargarTodo, formAmpliarPlan, calcAmpliar, aplicarAmpliar, pagarAmpliar });

// Superadministrador: ampliaciones de plan (las pagadas con Bold que no cuadraron quedan "para revisar")
let cambiosPlan = [];
function panelCambiosPlat() {
  if (!cambiosPlan.length) return '';
  const rev = cambiosPlan.filter(c => c.estado === 'revisar'), nom = id => plat.find(x => x.colegio_id === id)?.nombre || id;
  return `<div class="panel"><h2>Ampliaciones de plan${rev.length ? ` <span class="badge">${rev.length} por revisar</span>` : ''}</h2>
    ${rev.length ? '<div class="note bloqueo">Un pago de Bold por diferencia de plan no cubrió el valor o llegó repetido. Revíselo en Bold y, si corresponde, aplique el plan con "Plan" en la tabla de colegios.</div>' : ''}
    <div class="tbl"><table><thead><tr><th>Fecha</th><th>Colegio</th><th>Cambio</th><th>Pagó</th><th>Origen</th><th>Estado</th></tr></thead><tbody>
    ${cambiosPlan.map(c => `<tr><td>${fmtF(c.creado_en)}</td><td>${esc(nom(c.colegio_id))}</td><td>${c.plan_antes} → ${c.plan_nuevo}</td><td>${cop(c.valor)}${c.meses ? ` (${c.meses} ${c.meses === 1 ? 'mes' : 'meses'})` : ''}</td><td>${esc(c.origen)}${c.referencia ? `<br><span class="muted">${esc(c.referencia)}</span>` : ''}</td><td>${c.estado === 'revisar' ? '<span class="tag t3">Por revisar</span>' : '<span class="tag ok-tag">Aplicado</span>'}</td></tr>`).join('')}</tbody></table></div></div>`;
}

/* =====================================================================
   v0.23 · Bachillerato por ciclos (CLEI 3 a 6): crear cursos de ciclos y cerrar el semestre
   ===================================================================== */
async function guardarCiclo() {
  const grado = +$('#gGr').value, ciclo = grado - 20, sem = ciclo >= 5 ? +$('#gSem').value : null;
  const r = await guard(() => q(db.rpc('crear_ciclo', { p_colegio: ctx.colegio_id, p_ciclo: ciclo, p_semestre: sem, p_nombre: $('#gNom').value.trim() })), 'Curso de ciclos creado');
  if (!r) return;
  const dm = $('#gDirM')?.value || null, doc = (S.miembros || []).find(m => m.id === dm);
  if (doc) await guard(() => uno(db.from('grupos').update({ director_nombre: doc.nombre, director_miembro_id: doc.id }).eq('id', r.id).select().single()).then(x => Object.assign(r, x)));
  S.grupos.push(r); S.grupos.sort((a, b) => a.grado - b.grado || a.nombre.localeCompare(b.nombre, 'es'));
  if (!S.asigs.some(a => a.nivel === 'ciclos')) S.asigs = await all(() => db.from('asignaturas').select('*').eq('colegio_id', ctx.colegio_id).order('nivel').order('orden'));
  if (!calCiclos()) S.k = await leerColegio(ctx.colegio_id).catch(() => S.k);   // el primer curso crea el calendario de los ciclos
  closeModal(); render();
}
// Cursos de ciclos del primer semestre (periodos 1 y 2) que aún tienen estudiantes: se cierran a mitad de año
const gruposSemestre = () => S.grupos.filter(g => esCiclo(g) && g.periodos?.length && g.periodos.every(p => p <= 2) && estsDe(g.id).length);
let semDec = {};
function propuestaSem(e) {
  const g = grupo(e.grupo_id), pierde = perdidas(e.id).length >= S.k.max_perdidas;
  if (semDec[e.id]) return semDec[e.id];
  const sig = S.grupos.find(x => x.grado === g.grado + 1 && x.periodos?.some(p => p >= 3)), mismo = S.grupos.find(x => x.grado === g.grado && x.periodos?.some(p => p >= 3));
  return semDec[e.id] = pierde ? { resultado: 'No promovido', destino: mismo?.id || '' } : g.grado === 26 ? { resultado: 'Graduado', destino: '' } : { resultado: 'Promovido', destino: sig?.id || '' };
}
function cierreSemestreHTML() {
  const gs = gruposSemestre(); if (!gs.length) return '';
  return `<div class="panel"><h2>Cierre de semestre · bachillerato por ciclos</h2>
    <p>Los cursos de CLEI 5 y CLEI 6 del <strong>primer semestre</strong> terminan con el periodo 2. Al cerrar el semestre, cada estudiante queda en el historial con su ciclo y pasa al curso del segundo semestre (CLEI 5 → CLEI 6); quien termina CLEI 6 se gradúa de bachiller. El año lectivo no cambia.</p>
    ${gs.map(g => `<h3>${esc(g.nombre)} <span class="muted">${esc(gradoTxt(g.grado))}</span></h3><div class="tbl"><table><thead><tr><th>Estudiante</th><th>En bajo</th><th>Resultado</th><th>Curso del segundo semestre</th></tr></thead><tbody>
      ${estsDe(g.id).map(e => { const c = propuestaSem(e); return `<tr><td>${esc(e.apellidos)} ${esc(e.nombres)}</td><td>${perdidas(e.id).length}</td>
        <td><select onchange="semDec['${e.id}'].resultado=this.value;render()">${['Promovido', 'No promovido', 'Graduado'].map(r => opt(r, r === 'Graduado' ? 'Graduado (bachiller)' : r, c.resultado)).join('')}</select></td>
        <td>${c.resultado === 'Graduado' ? '<span class="muted">Egresa</span>' : `<select onchange="semDec['${e.id}'].destino=this.value"><option value="">Mismo curso</option>${S.grupos.filter(esCiclo).map(x => opt(x.id, `${x.nombre}${x.periodos?.length ? ' · ' + (x.periodos.includes(1) ? 'sem. 1' : 'sem. 2') : ''}`, c.destino)).join('')}</select>`}</td></tr>`; }).join('')}
      </tbody></table></div><div class="toolbar"><button class="btn warn" type="button" onclick="cerrarSemestre('${g.id}')">Cerrar el semestre de ${esc(g.nombre)}</button></div>`).join('')}</div>`;
}
async function cerrarSemestre(gid) {
  const g = grupo(gid), es = estsDe(gid);
  const sin = es.filter(e => { const c = propuestaSem(e); return c.resultado !== 'Graduado' && !c.destino; }).length;
  if (sin && !await confirmar(`${sin} estudiante(s) quedarían en el mismo curso del primer semestre. Cree antes el curso del segundo semestre en Cursos, o elíjalo en la tabla. ¿Cerrar de todas formas?`)) return;
  if (!await confirmar(`Se cerrará el semestre de ${g.nombre} para ${pl(es.length, 'estudiante', 'estudiantes')}. Esto no se puede deshacer. ¿Continuar?`)) return;
  const dec = es.map(e => { const c = propuestaSem(e); return { estudiante_id: e.id, resultado: c.resultado, grupo_destino: c.resultado === 'Graduado' ? '' : c.destino || '' }; });
  const r = await guard(() => q(db.rpc('cerrar_semestre', { p_colegio: ctx.colegio_id, p_grupo: gid, p_decisiones: dec })));
  if (!r) return;
  for (const k in semDec) delete semDec[k]; toast(`Semestre cerrado: ${r.procesados} estudiantes`);
  S.ests = await all(() => db.from('estudiantes').select('*').eq('colegio_id', ctx.colegio_id).order('apellidos').order('nombres').order('id'));
  await prepCierre(); render();
}
Object.assign(window, { guardarCiclo, cerrarSemestre, semDec });

/* =====================================================================
   v0.24: Admisiones (solicitud en línea de familias nuevas) y matrícula en línea (renovación)
   ===================================================================== */
const ADM_TD = ['RC', 'NUIP', 'TI', 'CC', 'CE', 'PPT'];
const ADM_ESTADOS = ['Recibida', 'Entrevista', 'Admitida', 'No admitida', 'Matriculada', 'Retirada'];
const ADM_COLOR = { Recibida: 'info', Entrevista: 'warn', Admitida: 'ok', 'No admitida': 'bad', Matriculada: 'ok', Retirada: 'muted' };
const admChip = e => `<span class="adm-chip adm-${ADM_COLOR[e] || 'info'}">${esc(e)}</span>`;
const fhTxt2 = t => t ? new Date(t).toLocaleString('es-CO', { weekday: 'long', day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit' }) : '';
let admInfo = null;
// --- Familia: enlace ?admision=CODIGO ---
function admTomarEnlace() {
  try {
    const u = new URL(location.href), c = u.searchParams.get('admision');
    if (c) { store.set('adm', c.trim().toUpperCase()); u.searchParams.delete('admision'); history.replaceState(null, '', u.pathname + (u.search || '') + u.hash); if (authMode === 'login') authMode = 'registro'; }
  } catch {}
}
// v0.34: el aviso nombra al colegio antes de crear la cuenta (consulta pública solo del nombre)
async function admNombreColegio() { const c = store.get('adm'), el = $('#admCol'); if (!c || !el) return; try { const n = await q(db.rpc('admision_colegio', { p_codigo: c })); if (n && $('#admCol')) $('#admCol').textContent = ` a ${n}`; } catch {} }
const admAviso = () => store.get('adm') ? `<div class="note adm-aviso"><strong>Solicitud de admisión<span id="admCol"></span>.</strong> Para llenar la solicitud, cree su cuenta con su correo y una contraseña (o inicie sesión si ya tiene una). Así podrá ver después en qué va su solicitud.</div>` : '';
async function cargarAdmision() {
  const box = $('#admBox'); if (!box) return;
  try { admInfo = await q(db.rpc('admision_info', { p_codigo: store.get('adm') })); }
  catch (e) { box.innerHTML = `<p class="err">${esc(msg(e))}</p><div class="toolbar"><button class="btn ghost" type="button" onclick="salirAdmision()">Salir</button></div>`; return; }
  // ya tiene acceso al colegio y no le queda ninguna solicitud en trámite: entra directo a la app (el enlace se puede volver a abrir)
  if (ctxs.length && admInfo.mias?.length && admInfo.mias.every(a => ['Matriculada', 'No admitida', 'Retirada'].includes(a.estado)) && !admVisto) { admVisto = true; return salirAdmision(); }
  admVisto = true;
  box.innerHTML = admisionHTML();
}
let admVisto = false;
const ADM_SIGUE = {
  Recibida: 'El colegio revisa su solicitud y le avisa por correo la fecha de la entrevista. Por ahora no tiene que hacer nada más.',
  Entrevista: 'Asista a la entrevista en la fecha indicada, con el aspirante y su documento de identidad. Después el colegio le avisa la respuesta por correo.',
  Admitida: 'El colegio le avisará por correo cómo hacer la matrícula. No tiene que volver a llenar la solicitud.',
};
function admMiasHTML(l, conColegio) {
  if (!l?.length) return '';
  return `<div class="panel adm-mias"><h3>Sus solicitudes</h3><ul class="list">${l.map(a => `<li><strong>${esc(a.nombre)}</strong> · ${esc(gradoTxt(a.grado))} ${a.anio}${conColegio ? ` · ${esc(a.colegio)}` : ''}<br>${admChip(a.estado)} <span class="muted">enviada el ${fmtF(a.creado_en)}</span>
    ${a.entrevista && a.estado === 'Entrevista' ? `<br>Entrevista: <strong>${esc(fhTxt2(a.entrevista))}</strong>` : ''}${a.mensaje ? `<br><span>Mensaje del colegio: ${esc(a.mensaje)}</span>` : ''}
    ${a.estado === 'Matriculada' ? '<br><span class="ok">¡Bienvenidos! Ya puede entrar a Colegio-IA como acudiente.</span>' : ''}
    ${ADM_SIGUE[a.estado] ? `<div class="note" style="margin:6px 0 0"><strong>¿Qué sigue?</strong> ${ADM_SIGUE[a.estado]}</div>` : ''}
    ${['Recibida', 'Entrevista', 'Admitida'].includes(a.estado) ? `<br><button class="linkbtn" type="button" onclick="retirarAdmision('${a.id}')">Retirar esta solicitud</button>` : ''}</li>`).join('')}</ul></div>`;
}
function admisionHTML() {
  const i = admInfo, logo = i.logo ? `<img src="${esc(i.logo)}" alt="" style="max-height:64px;max-width:160px;display:block;margin:0 auto 8px">` : '';
  const pie = `<p class="muted" style="margin-top:14px">Sesión: ${esc(me?.email || '')}. ${ctxs.length ? '<button class="linkbtn" type="button" onclick="salirAdmision()">Ir a Colegio-IA</button> · ' : ''}<button class="linkbtn" type="button" onclick="store.del(\'adm\');doLogout()">Cerrar sesión</button></p>`;
  const top = `${logo}<h2>Admisiones ${i.anio} · ${esc(i.colegio)}</h2>${i.ciudad ? `<p class="muted">${esc(i.ciudad)}</p>` : ''}${i.texto ? `<div class="note" style="white-space:pre-line">${esc(i.texto)}</div>` : ''}`;
  if (!i.abiertas) return top + `<div class="note">Las admisiones de este colegio están cerradas en este momento.${i.telefono ? ` Comuníquese con el colegio al ${esc(i.telefono)}.` : ''}</div>` + admMiasHTML(i.mias) + pie;
  if (i.mias?.length && !admNueva) return top + admMiasHTML(i.mias) + `<div class="toolbar"><button class="btn" type="button" onclick="admOtra(true)">Enviar otra solicitud (otro hijo o hija)</button></div>` + pie;
  const fi = (id, l, extra = '', v = '') => `<label class="field"><span>${l}</span><input id="${id}" value="${esc(v)}" ${extra}></label>`;
  const td = id => `<select id="${id}">${ADM_TD.map(t => opt(t, t, '')).join('')}</select>`;
  const acud = (n, req) => `<fieldset class="adm-acud"><legend>Acudiente ${n}${req ? ' (en bachillerato por ciclos para adultos es opcional)' : ' (opcional)'}</legend><div class="formgrid">
    ${fi(`ad${n}Nom`, 'Nombres y apellidos')}${fi(`ad${n}Par`, 'Parentesco', 'placeholder="Madre, padre, abuela…"')}
    <label class="field"><span>Tipo de documento</span><select id="ad${n}Td">${['CC', 'CE', 'PPT', 'TI'].map(t => opt(t, t, 'CC')).join('')}</select></label>${fi(`ad${n}Doc`, 'Número de documento', 'inputmode="numeric"')}
    ${fi(`ad${n}Tel`, 'Celular', 'inputmode="tel"')}${fi(`ad${n}Email`, 'Correo', 'type="email"', n === 1 ? me?.email || '' : '')}
    ${fi(`ad${n}Dir`, 'Dirección')}${fi(`ad${n}Ocu`, 'Ocupación')}
    <label class="chk full"><input type="checkbox" id="ad${n}Resp" ${n === 1 ? 'checked' : ''}> Es quien responde por los pagos</label></div></fieldset>`;
  return top + `<form onsubmit="event.preventDefault();enviarAdmision()" class="adm-form">
    <p class="muted">Llene los datos del aspirante tal como aparecen en su documento. Los campos con * son obligatorios.</p>
    <label class="field"><span>Grado al que aspira *</span><select id="adGr" required><option value="">Elija el grado</option>${(i.grados || []).map(g => opt(g, gradoTxt(g), '')).join('')}</select></label>
    <fieldset><legend>Datos del aspirante</legend><div class="formgrid">
      ${fi('adNom', 'Nombres *', 'required')}${fi('adApe', 'Apellidos *', 'required')}
      <label class="field"><span>Tipo de documento *</span>${td('adTd')}</label>${fi('adDoc', 'Número de documento *', 'required inputmode="numeric"')}
      ${fi('adExp', 'Lugar de expedición')}${fi('adNac', 'Fecha de nacimiento *', 'type="date" required')}${fi('adLNac', 'Lugar de nacimiento')}
      <label class="field"><span>Sexo *</span><select id="adSexo" required><option value="">Elija</option>${opt('Femenino', 'Femenino', '')}${opt('Masculino', 'Masculino', '')}</select></label>
      ${fi('adDir', 'Dirección de residencia *', 'required')}${fi('adBar', 'Barrio')}${fi('adMun', 'Municipio *', 'required')}${fi('adTel', 'Teléfono del aspirante')}
      ${fi('adEps', 'EPS')}${fi('adRh', 'Grupo sanguíneo (RH)', 'placeholder="O+"')}${fi('adProc', 'Colegio de donde viene')}
      ${fi('adCond', 'Condición especial o diagnóstico (si aplica)')}${fi('adMed', 'Recomendaciones médicas (si aplica)')}</div></fieldset>
    ${acud(1, true)}${acud(2, false)}
    <label class="field full"><span>¿Algo más que el colegio deba saber?</span><textarea id="adCom" maxlength="1000"></textarea></label>
    <label class="chk"><input type="checkbox" id="adAut" required> Autorizo a ${esc(i.colegio)} a tratar estos datos para el proceso de admisión (Ley 1581 de 2012).</label>
    <p class="err" id="aErr" role="alert"></p>
    <div class="toolbar"><button class="btn" type="submit">Enviar solicitud</button>${i.mias?.length ? '<button class="btn ghost" type="button" onclick="admOtra(false)">Cancelar</button>' : ''}</div></form>` + pie;
}
let admNueva = false;
async function enviarAdmision() {
  authErr('');
  const g = id => ($('#' + id)?.value || '').trim();
  if (!g('adGr')) return authErr('Elija el grado al que aspira');
  if (!$('#adAut').checked) return authErr('Debe autorizar el tratamiento de los datos');
  const datos = { nombres: g('adNom'), apellidos: g('adApe'), tipo_doc: g('adTd'), doc: g('adDoc'), lugar_expedicion: g('adExp'), fnac: g('adNac'), lugar_nacimiento: g('adLNac'),
    sexo: g('adSexo'), direccion: g('adDir'), barrio: g('adBar'), municipio: g('adMun'), telefono: g('adTel'), eps: g('adEps'), rh: g('adRh'), institucion_procedencia: g('adProc'),
    condicion_especial: g('adCond'), recomendaciones_medicas: g('adMed') };
  const acs = [1, 2].map(n => ({ nombres: g(`ad${n}Nom`), parentesco: g(`ad${n}Par`), tipo_doc: g(`ad${n}Td`), doc: g(`ad${n}Doc`), telefono: g(`ad${n}Tel`), email: g(`ad${n}Email`),
    direccion: g(`ad${n}Dir`), ocupacion: g(`ad${n}Ocu`), responsable_pago: $(`#ad${n}Resp`).checked })).filter(a => a.nombres);
  if (+g('adGr') < 21 && (!acs[0] || !acs[0].doc || !acs[0].telefono)) return authErr('Escriba los datos del acudiente: nombre, documento y celular');
  if (acs[1] && (!acs[1].doc || !acs[1].telefono)) return authErr('Del acudiente 2 escriba también el documento y el celular, o deje su nombre en blanco');
  // v0.35: las mismas validaciones de la matrícula (la base también las aplica)
  if (datos.doc && !docOk(datos.tipo_doc, datos.doc)) return authErr(['CC', 'TI', 'RC', 'NUIP'].includes(datos.tipo_doc) ? 'El número de documento del aspirante lleva solo números (sin puntos, letras ni guiones)' : 'Revise el número de documento del aspirante (letras y números, sin puntos)');
  if (datos.telefono && !telOk(datos.telefono)) return authErr('Revise el teléfono del aspirante: solo números, de 7 a 13 cifras');
  for (const [i, a] of acs.entries()) {
    if (a.doc && !docOk(a.tipo_doc, a.doc)) return authErr(`Acudiente ${i + 1}: el documento ${['CC', 'TI', 'RC', 'NUIP'].includes(a.tipo_doc) ? 'lleva solo números' : 'no es válido'} (sin puntos)`);
    if (a.telefono && !telOk(a.telefono)) return authErr(`Acudiente ${i + 1}: escriba un celular válido (solo números, de 7 a 13 cifras)`);
    if (a.email && !correoOk(a.email)) return authErr(`Acudiente ${i + 1}: escriba un correo válido`);
  }
  datos.doc = datos.doc.replace(/[\s.]/g, ''); acs.forEach(a => { a.doc = (a.doc || '').replace(/[\s.]/g, ''); });
  await busy('#admBox button[type=submit]', async () => {
    try {
      await q(db.rpc('admision_enviar', { p_codigo: store.get('adm'), p_grado: +g('adGr'), p_datos: datos, p_acudientes: acs, p_comentarios: g('adCom') }));
      admNueva = false; toast('Solicitud enviada. El colegio la revisará y aquí verá en qué va.');
      await cargarAdmision();
    } catch (e) { authErr(msg(e)); }
  });
}
async function retirarAdmision(id) {
  if (!(await confirmar('¿Retirar esta solicitud de admisión? El colegio ya no la tendrá en cuenta.', 'Sí, retirarla'))) return;
  try { await q(db.rpc('admision_retirar', { p_id: id })); toast('Solicitud retirada'); } catch (e) { return toast(msg(e)); }
  if ($('#admBox')) cargarAdmision(); else cargarMisAdm();
}
function salirAdmision() { store.del('adm'); admNueva = false; authMode = 'login'; arrancar(); }
// v0.29: quien fue bloqueado por el colegio lo sabe (en vez de solo «Código no válido»)
async function revisarBloqueo() {
  const box = $('#miBloqueo'); if (!box || !me) return;
  const l = await q(db.rpc('mis_bloqueos')).catch(() => []);
  if (!l?.length) return;
  // v0.31: quien fue bloqueado ve primero eso (sin la demostración ni el registro de colegios)
  const h2 = [...document.querySelectorAll('h2')].find(h => /Active su acceso/.test(h.textContent)); if (h2) h2.textContent = 'Su acceso está suspendido';
  document.querySelectorAll('.demo-box').forEach(x => { x.hidden = true; }); const ah = $('#actHola'); if (ah) ah.textContent = 'Si otro colegio le entregó un código de activación, puede escribirlo abajo.';
  box.innerHTML = `<div class="note bloqueo">${l.map(m => `Su acceso a <strong>${esc(m.colegio || 'su colegio')}</strong> como ${esc((ROL_TXT[m.rol] || m.rol).toLowerCase())} fue suspendido por el colegio.${m.telefono ? ` Comuníquese al ${esc(m.telefono)}.` : ' Comuníquese con la rectoría o la secretaría.'} Si otro colegio le dio un código, puede escribirlo abajo.`).join('<br>')}</div>`;
}
async function cargarMisAdm() {
  const box = $('#misAdm'); if (!box) return;
  const [l, inv] = await Promise.all([q(db.rpc('mis_admisiones')).catch(() => []), ctxs.length ? true : q(db.rpc('tengo_invitacion')).catch(() => true)]);
  box.innerHTML = admMiasHTML(l, true);
  // v0.34: quien no tiene accesos, ni invitación, ni solicitudes de admisión casi siempre estaba registrando su colegio: se le ofrece primero
  if (!ctxs.length && !inv && !l.length && $('#regArriba')) {
    $('#regArriba').innerHTML = `<div class="demo-box reg-box reg-arriba"><strong>¿Estaba registrando su colegio?</strong><br><span class="muted">Continúe con el paso 2 (datos del colegio) y empiece sus 15 días gratis.</span><br><button class="btn" type="button" onclick="quiereRegistro()">Registrar mi colegio gratis</button></div><p class="muted" style="margin:10px 0 4px">¿El colegio le entregó un código? Escríbalo aquí:</p>`;
    document.querySelector('.reg-abajo')?.remove();
  }
  // v0.34: el aspirante que vuelve a entrar ve primero sus solicitudes (no «Active su acceso»)
  if (l.length && !ctxs.length) {
    const h = $('#auth h2'); if (h) h.textContent = 'Sus solicitudes de admisión';
    const hi = $('#actHola'); if (hi) hi.textContent = `Hola${me?.name ? ', ' + primero(me.name) : ''}. Aquí ve en qué va cada solicitud. Cuando el colegio matricule al aspirante, entrará como acudiente con esta misma cuenta.`;
    const ab = l.find(a => a.codigo && ['Recibida', 'Entrevista', 'Admitida'].includes(a.estado)) || l.find(a => a.codigo);
    if (ab) box.insertAdjacentHTML('beforeend', `<div class="toolbar"><button class="btn ghost" type="button" onclick="store.set('adm','${esc(ab.codigo)}');setAuth('admision')">Abrir la página de admisiones de ${esc(ab.colegio)}</button></div>`);
    const f = $('#actForm'); if (f) { f.hidden = true; f.insertAdjacentHTML('beforebegin', `<p class="muted"><button class="linkbtn" type="button" onclick="this.parentElement.remove();$('#actForm').hidden=false">Tengo un código de activación del colegio</button></p>`); }
  }
}

// --- Colegio: Admisiones y matrícula en línea ---
let ADM = { l: [], ml: [] };
const veAdm = () => isDir() || puede('matricula');
async function prepAdmisiones() {
  if (!sel.amt) sel.amt = 'sol';
  ADM.l = await all(() => db.from('admisiones').select('*').eq('colegio_id', ctx.colegio_id).order('creado_en', { ascending: false }));
  S.admNuevas = ADM.l.filter(a => a.estado === 'Recibida').length;
  if (sel.amt === 'ml' && S.k.matricula_anio) {
    ADM.ml = await all(() => db.from('matricula_linea').select('*').eq('colegio_id', ctx.colegio_id).eq('anio', S.k.matricula_anio).order('id'));
    if (!S.acudsTodos) S.acudsTodos = null;
  }
}
const admLink = () => `${location.origin}/?admision=${S.k.admision_codigo || ''}`;
function vAdmisiones() {
  const t = sel.amt;
  return head('Admisiones y matrícula en línea', 'Reciba solicitudes de familias nuevas por un enlace y haga la renovación de matrícula en línea.') +
    `<div class="tabs" role="tablist">${[['sol', `Solicitudes de admisión${S.admNuevas ? ` (${pl(S.admNuevas, 'nueva', 'nuevas')})` : ''}`], ['ml', 'Matrícula en línea']].map(([k, l]) => `<button type="button" role="tab" aria-selected="${t === k}" onclick="sel.amt='${k}';go('admisiones')">${l}</button>`).join('')}</div>` +
    (t === 'ml' ? mlStaffHTML() : admStaffHTML());
}
function admStaffHTML() {
  const k = S.k, f = sel.amf || 'abiertas', dir = esRector();
  const l = ADM.l.filter(a => f === 'todas' || (f === 'abiertas' ? ['Recibida', 'Entrevista', 'Admitida'].includes(a.estado) : a.estado === f));
  const grs = [...new Set(S.grupos.map(g => g.grado))].sort((a, b) => a - b), anioA = k.admision_anio || k.anio + 1;
  const txt = `Admisiones ${anioA} en ${k.nombre}: llene la solicitud aquí ${admLink()}`;
  return `<div class="panel"><h2>Enlace de admisiones</h2>
    <div class="toolbar"><label class="chk"><input type="checkbox" id="amAb" ${k.admisiones_abiertas ? 'checked' : ''} ${dir ? '' : 'disabled'}> Admisiones abiertas</label>
      <label class="field"><span>Año al que aspiran</span><select id="amAn" ${dir ? '' : 'disabled'}>${[k.anio, k.anio + 1].map(a => opt(a, a, anioA)).join('')}</select></label></div>
    <div class="field full"><span>Grados que reciben solicitudes (si no marca ninguno, todos)</span><div class="chks">${grs.map(g => `<label class="chk"><input type="checkbox" class="amG" value="${g}" ${(k.admision_grados || []).includes(g) ? 'checked' : ''} ${dir ? '' : 'disabled'}> ${esc(gradoTxt(g))}</label>`).join('')}</div></div>
    <label class="field full"><span>Mensaje para las familias (requisitos, fechas, costo de la inscripción…)</span><textarea id="amTx" maxlength="1500" ${dir ? '' : 'disabled'}>${esc(k.admision_texto || '')}</textarea></label>
    ${dir ? '<div class="toolbar"><button class="btn" type="button" onclick="guardarAdmCfg()">Guardar</button></div>' : '<p class="muted">Solo el rector o la rectora abren o cierran las admisiones.</p>'}
    ${k.admisiones_abiertas && k.admision_codigo ? `<div class="note">Comparta este enlace en WhatsApp, redes sociales y la página web del colegio: <strong>${esc(admLink())}</strong>
      <div class="toolbar" style="margin:8px 0 0"><button class="btn ghost sm" type="button" onclick="copiarTexto('${esc(admLink())}')">Copiar enlace</button> <a class="btn wa sm" href="https://wa.me/?text=${encodeURIComponent(txt)}" target="_blank" rel="noopener">Compartir por WhatsApp</a></div></div>`
      : '<p class="muted">Marque «Admisiones abiertas» y guarde para obtener el enlace.</p>'}</div>
    <div class="panel"><div class="tabs" role="tablist">${[['abiertas', 'En proceso'], ['Matriculada', 'Matriculadas'], ['No admitida', 'No admitidas'], ['Retirada', 'Retiradas'], ['todas', 'Todas']].map(([x, t]) => `<button type="button" role="tab" aria-selected="${f === x}" onclick="sel.amf='${x}';render()">${t}</button>`).join('')}</div>
    ${l.length ? `<div class="tbl fija-der"><table><thead><tr><th>Aspirante</th><th>Grado</th><th>Acudiente</th><th>Estado</th><th></th></tr></thead><tbody>${l.map(a => { const c = a.acudientes?.[0] || {}; return `<tr>
      <td><strong>${esc(a.datos.nombres)} ${esc(a.datos.apellidos)}</strong><br><span class="muted">${esc(a.datos.tipo_doc)} ${esc(a.datos.doc)} · ${a.origen === 'oficina' ? 'matriculado(a) en la oficina' : 'enviada'} el ${fmtF(a.creado_en)}</span></td>
      <td>${esc(gradoTxt(a.grado))} ${a.anio}</td><td>${esc(c.nombres || '')}<br><span class="muted">${esc(c.telefono || '')}</span></td>
      <td>${admChip(a.estado)}${a.entrevista && a.estado === 'Entrevista' ? `<br><span class="muted">${esc(fhTxt2(a.entrevista))}</span>` : ''}</td>
      <td><button class="btn ghost sm" type="button" onclick="verAdmision('${a.id}')">Ver</button></td></tr>`; }).join('')}</tbody></table></div>` : '<p class="empty">No hay solicitudes en esta lista.</p>'}</div>`;
}
async function guardarAdmCfg() {
  const gs = [...document.querySelectorAll('.amG:checked')].map(x => +x.value);
  await guardarColegio({ admisiones_abiertas: $('#amAb').checked, admision_anio: +$('#amAn').value, admision_grados: gs.length ? gs : null, admision_texto: $('#amTx').value.trim() || null },
    $('#amAb').checked ? 'Admisiones abiertas: comparta el enlace con las familias' : 'Admisiones cerradas');
}
function verAdmision(id) {
  const a = ADM.l.find(x => x.id === id); if (!a) return;
  const d = a.datos, ed = (isDir() || puede('matricula')) && !['Matriculada', 'Retirada'].includes(a.estado);
  const fila = (l, v) => v ? `<tr><th>${l}</th><td>${esc(v)}</td></tr>` : '';
  const gs = S.grupos.filter(g => g.grado === a.grado), cerrado = a.anio > S.k.anio;
  const ent = a.entrevista ? new Date(new Date(a.entrevista).getTime() - new Date().getTimezoneOffset() * 6e4).toISOString().slice(0, 16) : '';
  const tel = a.acudientes?.[0]?.telefono;
  openModal(`Solicitud de ${d.nombres} ${d.apellidos}`, `<p>${admChip(a.estado)} <span class="muted">${esc(gradoTxt(a.grado))} ${a.anio} · enviada el ${fmtF(a.creado_en)} por ${esc(a.email)}${a.actualizado_por ? ` · último cambio: ${esc(a.actualizado_por)}` : ''}</span></p>
    <div class="tbl"><table><tbody>${fila('Documento', `${d.tipo_doc} ${d.doc}${d.lugar_expedicion ? ' de ' + d.lugar_expedicion : ''}`)}${fila('Nacimiento', `${fmtF(d.fnac)}${d.lugar_nacimiento ? ' · ' + d.lugar_nacimiento : ''}`)}${fila('Sexo', d.sexo)}
      ${fila('Dirección', [d.direccion, d.barrio, d.municipio].filter(Boolean).join(', '))}${fila('Teléfono', d.telefono)}${fila('EPS / RH', [d.eps, d.rh].filter(Boolean).join(' · '))}
      ${fila('Viene de', d.institucion_procedencia)}${fila('Condición especial', d.condicion_especial)}${fila('Recomendaciones médicas', d.recomendaciones_medicas)}
      ${(a.acudientes || []).map((c, i) => fila(`Acudiente ${i + 1}`, `${c.nombres}${c.parentesco ? ' (' + c.parentesco.toLowerCase() + ')' : ''} · ${c.tipo_doc} ${c.doc} · ${c.telefono}${c.email ? ' · ' + c.email : ''}${c.responsable_pago ? ' · responde por los pagos' : ''}`)).join('')}
      ${fila('Comentarios de la familia', a.comentarios)}</tbody></table></div>
    ${ed ? `<div class="formgrid">
      <label class="field"><span>Estado</span><select id="amE">${ADM_ESTADOS.filter(x => x !== 'Matriculada' && x !== 'Retirada').map(x => opt(x, x, a.estado)).join('')}</select></label>
      <label class="field"><span>Entrevista (fecha y hora)</span><input type="datetime-local" id="amEnt" value="${ent}"></label>
      <label class="field full"><span>Mensaje para la familia (lo ve en su solicitud)</span><textarea id="amMsg" maxlength="800">${esc(a.mensaje || '')}</textarea></label>
      <label class="field full"><span>Notas internas (la familia no las ve)</span><textarea id="amNot" maxlength="2000">${esc(a.notas || '')}</textarea></label></div>
      <div class="modal-foot">${tel ? `<a class="btn wa" href="${esc(waLink(tel, `Hola, le escribimos de ${S.k.nombre} sobre la solicitud de admisión de ${d.nombres}.`))}" target="_blank" rel="noopener">WhatsApp</a>` : ''}<button class="btn ghost" type="button" onclick="closeModal()">Cerrar</button><button class="btn" type="button" onclick="guardarAdmision('${a.id}')">Guardar</button></div>
      ${a.estado === 'Admitida' ? `<div class="panel" style="margin-top:12px"><h3>Matricular</h3>${cerrado ? `<p class="muted">La solicitud es para ${a.anio}. Se matricula cuando cierre el año ${S.k.anio} (Parametrización › Cierre de año).</p>`
        : gs.length ? `<p class="muted">Se crea el estudiante con estos datos, sus acudientes y el acceso de la familia con el correo ${esc(a.email)} (sin código de activación).</p><div class="toolbar"><label class="field"><span>Curso</span><select id="amGr">${gs.map(g => opt(g.id, g.nombre, '')).join('')}</select></label><button class="btn" type="button" onclick="matricularAdmision('${a.id}')">Matricular</button></div>`
        : `<p class="muted">No hay cursos de ${esc(gradoTxt(a.grado))}. Créelo en Parametrización › Cursos.</p>`}</div>` : ''}`
      : `${a.mensaje ? `<p><strong>Mensaje para la familia:</strong> ${esc(a.mensaje)}</p>` : ''}${a.notas ? `<p><strong>Notas internas:</strong> ${esc(a.notas)}</p>` : ''}${a.estudiante_id && est(a.estudiante_id) ? `<p class="ok">Matriculado(a) en ${esc(grupo(est(a.estudiante_id).grupo_id)?.nombre || '')}.</p>` : ''}<div class="modal-foot"><button class="btn ghost" type="button" onclick="closeModal()">Cerrar</button></div>`}`);
}
async function guardarAdmision(id) {
  const ent = $('#amEnt').value, est2 = $('#amE').value;
  if (est2 === 'Entrevista' && !ent) return toast('Escriba la fecha y hora de la entrevista');
  const r = await guard(() => uno(db.from('admisiones').update({ estado: est2, entrevista: ent ? new Date(ent).toISOString() : null, mensaje: $('#amMsg').value.trim() || null, notas: $('#amNot').value.trim() || null }).eq('id', id).select().single()), 'Solicitud actualizada');
  if (!r) return;
  Object.assign(ADM.l.find(x => x.id === id), r); S.admNuevas = ADM.l.filter(a => a.estado === 'Recibida').length;
  closeModal(); render(); if (r.estado === 'Admitida') verAdmision(id);
}
async function matricularAdmision(id) {
  const a = ADM.l.find(x => x.id === id), g = grupo($('#amGr').value);
  if (!(await confirmar(`¿Matricular a ${a.datos.nombres} ${a.datos.apellidos} en ${g.nombre}? Se crea el estudiante y la familia entra con su cuenta ${a.email}.`, 'Sí, matricular'))) return;
  const r = await guard(() => q(db.rpc('admision_matricular', { p_id: id, p_grupo: g.id })), 'Estudiante matriculado. Complete en su ficha los datos que falten.');
  if (!r) return;
  closeModal(); S.ests = await all(() => db.from('estudiantes').select('*').eq('colegio_id', ctx.colegio_id).order('apellidos')).catch(() => S.ests);
  await prepAdmisiones(); render();
}

// --- Matrícula en línea: colegio ---
// graduandos: no renuevan matrícula para el año siguiente
const esGraduando = e => { const g = grupo(e.grupo_id); return !!g && g.nivel !== 'preescolar' && (S.k.matricula_anio || 0) > S.k.anio && ([11, 26].includes(g.grado) || g.grado === ultimoGrado()); };
function mlEstado(m) { return !m ? 'Sin empezar' : m.confirmada_en ? 'Confirmada' : m.contrato_en ? 'Contrato aceptado' : m.datos_en ? 'Datos actualizados' : 'Sin empezar'; }
function mlStaffHTML() {
  const k = S.k, dir = isDir() || puede('matricula'), rec = esRector(), an = k.matricula_anio || k.anio + 1;
  const act = S.ests.filter(e => e.estado === 'Activo' && !e.control && !esGraduando(e)).sort((a, b) => (grupo(a.grupo_id)?.grado ?? 0) - (grupo(b.grupo_id)?.grado ?? 0) || nom(a).localeCompare(nom(b), 'es'));
  const m = Object.fromEntries((ADM.ml || []).map(x => [x.estudiante_id, x])), f = sel.mlf || 'todos';
  const cnt = s => act.filter(e => mlEstado(m[e.id]) === s).length;
  const l = act.filter(e => f === 'todos' || mlEstado(m[e.id]) === f);
  return `<div class="panel"><h2>Matrícula en línea</h2><p class="muted">Las familias de los estudiantes activos actualizan los datos desde su celular y se comprometen a firmar en el colegio; la secretaría confirma. El contrato, la carta de instrucciones y el pagaré son documentos del colegio: las familias no los ven ni los descargan, se firman en físico. El pago de la matrícula se hace por Estado de cuenta.</p>
    <div class="toolbar"><label class="chk"><input type="checkbox" id="mlAb" ${k.matricula_linea ? 'checked' : ''} ${rec ? '' : 'disabled'}> Matrícula en línea abierta</label>
      <label class="field"><span>Año que se matricula</span><select id="mlAn" ${rec ? '' : 'disabled'}>${[k.anio, k.anio + 1].map(a => opt(a, a, an)).join('')}</select></label>
      <label class="field"><span>Fecha límite (opcional)</span><input type="date" id="mlHa" value="${k.matricula_hasta || ''}" ${rec ? '' : 'disabled'}></label>
      ${rec ? '<button class="btn" type="button" onclick="guardarMlCfg()">Guardar</button>' : '<span class="muted">Solo el rector o la rectora la abren o la cierran.</span>'}</div></div>
    ${k.matricula_anio ? `<div class="panel"><div class="tabs" role="tablist">${[['todos', `Todos (${act.length})`], ['Sin empezar', `Sin empezar (${cnt('Sin empezar')})`], ['Datos actualizados', `Datos actualizados (${cnt('Datos actualizados')})`], ['Contrato aceptado', `Por confirmar (${cnt('Contrato aceptado')})`], ['Confirmada', `Confirmadas (${cnt('Confirmada')})`]].map(([x, t]) => `<button type="button" role="tab" aria-selected="${f === x}" onclick="sel.mlf='${x}';render()">${t}</button>`).join('')}</div>
    <div class="toolbar"><input type="search" placeholder="Buscar estudiante por nombre o documento" oninput="filtrarFilas(this.value)" style="flex:1;min-width:220px"><button class="btn ghost sm" type="button" onclick="exportarMl()">Descargar lista (CSV)</button></div>
    ${l.length ? `<div class="tbl fija-der"><table><thead><tr><th>Estudiante</th><th>Curso</th><th>Datos</th><th>Contrato</th><th>Estado</th><th></th></tr></thead><tbody>${l.map(e => { const x = m[e.id], s = mlEstado(x); return `<tr class="fila-busca" data-n="${esc((nom(e) + ' ' + (e.doc || '')).toLowerCase())}">
      <td><strong>${esc(nom(e))}</strong><br><span class="muted">${esc(e.doc || '')}</span></td><td>${esc(grupo(e.grupo_id)?.nombre || '')}</td>
      <td>${x?.datos_en ? `✓ ${fmtF(x.datos_en)}<br><span class="muted">${esc(x.datos_por || '')}</span>` : '<span class="muted">—</span>'}</td>
      <td>${x?.contrato_en ? `✓ ${fmtF(x.contrato_en)}<br><span class="muted">${esc(x.firma_nombre || '')} · ${esc(x.firma_doc || '')}</span>` : '<span class="muted">—</span>'}</td>
      <td>${s === 'Confirmada' ? `<span class="ok">Confirmada</span><br><span class="muted">${esc(x.confirmada_por || '')} · ${fmtF(x.confirmada_en)}</span>` : esc(s)}${x?.observacion ? `<br><span class="muted">${esc(x.observacion)}</span>` : ''}</td>
      <td style="white-space:nowrap">${dir ? (s === 'Confirmada' ? `<button class="btn ghost sm" type="button" onclick="confirmarMl('${e.id}', false)">Quitar confirmación</button>` : `<button class="btn sm" type="button" onclick="confirmarMl('${e.id}', true)">Confirmar</button>`) : ''}</td></tr>`; }).join('')}</tbody></table></div>` : '<p class="empty">No hay estudiantes en esta lista.</p>'}</div>` : ''}`;
}
async function guardarMlCfg() {
  const an = +$('#mlAn').value;
  if ($('#mlAb').checked && an > S.k.anio && !(await confirmar(`Al abrir la matrícula ${an}, el contrato que aceptan las familias sale con los costos de ${an}. Si aún no los ha puesto, se copian los de ${S.k.anio} como punto de partida: revíselos en Parametrización › Costos del año (año ${an}) antes de que las familias acepten el contrato.`, 'Entendido, abrir'))) return;
  const r = await guardarColegio({ matricula_linea: $('#mlAb').checked, matricula_anio: an, matricula_hasta: $('#mlHa').value || null },
    $('#mlAb').checked ? 'Matrícula en línea abierta: las familias la ven en su inicio' : 'Matrícula en línea cerrada');
  if (r) { await prepAdmisiones(); render(); }
}
async function confirmarMl(eid, ok) {
  const e = est(eid), x = (ADM.ml || []).find(m => m.estudiante_id === eid);
  let obs = '';
  if (ok && !x?.contrato_en && !(await confirmar(`${nom(e)} aún no ha completado la matrícula en línea. ¿Confirmarla de todos modos (por ejemplo, si la hizo en la secretaría)?`, 'Sí, confirmar'))) return;
  if (ok && !x?.contrato_en) obs = 'Confirmada en la secretaría';
  if (ok && vePagos()) { const [f, prev] = await Promise.all([q(db.rpc('estado_cuenta', { p_estudiante: eid, p_anio: S.k.anio })).catch(() => []), deudasAnteriores(eid).catch(() => [])]);
    const v = f.filter(y => y.vencido).reduce((a, y) => a + +y.saldo, 0) + prev.reduce((a, y) => a + +y.saldo, 0);
    if (v > 0 && !(await confirmar(`La familia de ${nom(e)} tiene ${cop(v)} vencidos. El contrato permite negar la renovación por no pago. ¿Confirmar la matrícula de todos modos?`, 'Sí, confirmar'))) return; }
  const r = await guard(() => q(db.rpc('ml_confirmar', { p_est: eid, p_ok: ok, p_obs: obs })), ok ? 'Matrícula confirmada' : 'Confirmación quitada');
  if (r === undefined) return;
  await prepAdmisiones(); render();
  if (ok) setTimeout(() => ofrecerContrato(eid, S.k.matricula_anio), 300);
}
function exportarMl() {
  const m = Object.fromEntries((ADM.ml || []).map(x => [x.estudiante_id, x]));
  descargarCSV(`Matrícula en línea ${S.k.matricula_anio}`, [['Estudiante', 'Documento', 'Curso', 'Estado', 'Datos actualizados', 'Contrato aceptado', 'Firmó', 'Confirmada', 'Confirmó'],
    ...S.ests.filter(e => e.estado === 'Activo' && !e.control && !esGraduando(e)).map(e => { const x = m[e.id]; return [nom(e), e.doc, grupo(e.grupo_id)?.nombre || '', mlEstado(x), fmtF(x?.datos_en), fmtF(x?.contrato_en), x?.firma_nombre ? `${x.firma_nombre} ${x.firma_doc}` : '', fmtF(x?.confirmada_en), x?.confirmada_por || '']; })]);
}

// --- Matrícula en línea: familia ---
let ML = { m: null, acs: [] };
const mlAbiertaFam = () => isAcud() && S.k?.matricula_linea && S.k?.matricula_anio && (!S.k.matricula_hasta || hoy() <= S.k.matricula_hasta) && !(est(propio()) && esGraduando(est(propio())));
async function prepMlFam() {
  const eid = propio();
  const [m, acs] = await Promise.all([q(db.from('matricula_linea').select('*').eq('estudiante_id', eid).eq('anio', S.k.matricula_anio)).catch(() => []),
    q(db.from('acudientes').select('*').eq('estudiante_id', eid).order('orden')).catch(() => [])]);
  ML = { m: m[0] || null, acs };
}
function vMlFam() {
  const e = est(propio()), m = ML.m, k = S.k, s = mlEstado(m);
  if (!e) return head('Matrícula en línea') + '<div class="panel empty">No se encontró el estudiante.</div>';
  const paso = (n, t, hecho, cuerpo) => `<div class="panel ml-paso ${hecho ? 'hecho' : ''}"><h2>${hecho ? '✓' : n}. ${t}</h2>${cuerpo}</div>`;
  const fi = (id, l, v, extra = '') => `<label class="field"><span>${l}</span><input id="${id}" value="${esc(v ?? '')}" ${extra}></label>`;
  return head(`Matrícula en línea ${k.matricula_anio}`, `${esc(nom(e))}${k.matricula_hasta ? ` · hasta el ${fechaLarga(k.matricula_hasta)}` : ''}`) +
    (s === 'Confirmada' ? `<div class="note"><strong>¡Matrícula confirmada por el colegio!</strong> ${esc(m.confirmada_por || '')} · ${fmtF(m.confirmada_en)}</div>` : '') +
    paso(1, 'Revise y actualice los datos', !!m?.datos_en, `<p class="muted">Corrija lo que haya cambiado. Los nombres y el documento solo los cambia la secretaría.</p><div class="formgrid">
      ${fi('mlDir', 'Dirección *', e.direccion)}${fi('mlBar', 'Barrio', e.barrio)}${fi('mlMun', 'Municipio *', e.municipio)}${fi('mlTel', 'Teléfono del estudiante', e.telefono)}
      ${fi('mlEmail', 'Correo del estudiante', e.email, 'type="email"')}${fi('mlEps', 'EPS', e.eps)}${fi('mlRh', 'Grupo sanguíneo (RH)', e.rh)}${fi('mlEstr', 'Estrato', e.estrato)}
      ${fi('mlCond', 'Condición especial o diagnóstico', e.condicion_especial)}${fi('mlMed', 'Recomendaciones médicas', e.recomendaciones_medicas)}</div>
      ${ML.acs.map(a => `<fieldset class="adm-acud"><legend>${esc(a.nombres)}${a.parentesco ? ` (${esc(a.parentesco.toLowerCase())})` : ''}</legend><div class="formgrid" data-acud="${a.id}">
        ${fi('mlAT' + a.id, 'Celular', a.telefono, 'class="mlAT"')}${fi('mlAE' + a.id, 'Correo', a.email, 'type="email"')}${fi('mlAD' + a.id, 'Dirección', a.direccion)}${fi('mlAO' + a.id, 'Ocupación', a.ocupacion)}</div></fieldset>`).join('')}
      <div class="toolbar"><button class="btn" type="button" onclick="guardarMlDatos()">${m?.datos_en ? 'Guardar cambios' : 'Guardar y seguir'}</button>${m?.datos_en ? ` <span class="muted">Actualizados el ${fmtF(m.datos_en)}</span>` : ''}</div>`) +
    paso(2, 'Compromiso de firma en el colegio', !!m?.contrato_en, !m?.datos_en ? '<p class="muted">Primero guarde los datos (paso 1).</p>'
      : m.contrato_en ? `<p>Compromiso registrado por <strong>${esc(m.firma_nombre)}</strong> (documento ${esc(m.firma_doc)}) el ${fmtF(m.contrato_en)}. El contrato, la carta de instrucciones y el pagaré se firman en el colegio.</p>`
      : `<p class="muted">El contrato de matrícula es un documento del colegio: se lee y se firma en el colegio, junto con la carta de instrucciones y el pagaré.</p>
        <div class="formgrid">${fi('mlFN', 'Su nombre completo', ML.acs[0]?.nombres || '')}${fi('mlFD', 'Su número de documento', '', 'inputmode="numeric"')}</div>
        <label class="chk"><input type="checkbox" id="mlAcepto"> Me comprometo a firmar en el colegio el contrato de matrícula, la carta de instrucciones y el pagaré.</label>
        <div class="toolbar"><button class="btn" type="button" onclick="aceptarMlContrato()">Registrar compromiso</button></div>`) +
    paso(3, 'Pago y confirmación del colegio', s === 'Confirmada', `<p>${s === 'Confirmada' ? 'El colegio confirmó la matrícula.' : m?.contrato_en ? 'Listo: la secretaría revisará y confirmará la matrícula.' : 'Cuando termine los pasos 1 y 2, la secretaría confirma la matrícula.'}
      Pague la matrícula en <button class="linkbtn" type="button" onclick="go('cuenta')">Estado de cuenta</button>.</p>`) +
    (m?.contrato_en && s !== 'Confirmada' ? `<div class="note"><strong>¿Qué sigue?</strong> Ya hizo todo lo que se hace en línea. Falta: 1) pagar la matrícula en <button class="linkbtn" type="button" onclick="go('cuenta')">Estado de cuenta</button>, si aún no lo ha hecho; 2) ir al colegio a firmar el contrato, la carta de instrucciones y el pagaré. Después la secretaría confirma la matrícula y usted lo verá aquí. No tiene que hacer nada más en la app.</div>` : '');
}
async function guardarMlDatos() {
  const v = id => ($('#' + id)?.value || '').trim();
  if (!v('mlDir') || !v('mlMun')) return toast('Escriba la dirección y el municipio');
  if (ML.acs.some(a => !v('mlAT' + a.id))) return toast('Escriba el celular de cada acudiente');
  const datos = { direccion: v('mlDir'), barrio: v('mlBar'), municipio: v('mlMun'), telefono: v('mlTel'), email: v('mlEmail'), eps: v('mlEps'), rh: v('mlRh'), estrato: v('mlEstr'),
    sisben: est(propio())?.sisben || '', condicion_especial: v('mlCond'), recomendaciones_medicas: v('mlMed') };
  const acs = ML.acs.map(a => ({ id: a.id, telefono: v('mlAT' + a.id), email: v('mlAE' + a.id), direccion: v('mlAD' + a.id), ocupacion: v('mlAO' + a.id) }));
  const r = await guard(() => q(db.rpc('ml_datos', { p_est: propio(), p_datos: datos, p_acudientes: acs })), 'Datos guardados');
  if (r === undefined) return;
  const e = await q(db.from('estudiantes').select('*').eq('id', propio()).single()).catch(() => null); if (e) Object.assign(est(propio()), e);
  await prepMlFam(); render();
}
async function aceptarMlContrato() {
  if (!$('#mlAcepto').checked) return toast('Marque la casilla del compromiso de firma');
  const r = await guard(() => q(db.rpc('ml_contrato', { p_est: propio(), p_nombre: $('#mlFN').value, p_doc: $('#mlFD').value })), 'Compromiso registrado. Firme los documentos en el colegio; la secretaría confirmará la matrícula.');
  if (r === undefined) return;
  await prepMlFam(); render();
}
const mlAvisoInicio = () => mlAbiertaFam() && !S.mlConf ? `<div class="note ml-aviso"><strong>Matrícula en línea ${S.k.matricula_anio} abierta${S.k.matricula_hasta ? ` hasta el ${fechaLarga(S.k.matricula_hasta)}` : ''}.</strong> Actualice los datos y acepte el contrato desde aquí. <button class="btn sm" type="button" onclick="go('matlinea')">Hacer la matrícula</button></div>` : '';
function admOtra(v) { admNueva = v; $('#admBox').innerHTML = admisionHTML(); }
Object.assign(window, { enviarAdmision, retirarAdmision, salirAdmision, admOtra, guardarAdmCfg, verAdmision, guardarAdmision, matricularAdmision, guardarMlCfg, confirmarMl, exportarMl, guardarMlDatos, aceptarMlContrato });

/* =====================================================================
   v0.25: certificados verificables, informe final, libro de calificaciones, grados y actas
   ===================================================================== */
const docMask = e => e ? `${e.tipo_doc} ${'•'.repeat(Math.max(0, String(e.doc || '').length - 4))}${String(e.doc || '').slice(-4)}` : '';
// Registra el documento y le pone su código de verificación (antes del pie de cada hoja)
async function sellar(html, tipo, eid, anio, titulo, extra = {}) {
  const e = est(eid);
  const resumen = { estudiante: e ? nom(e) : '', documento: docMask(e), ...extra };
  try {
    const c = await q(db.rpc('emitir_documento', { p_colegio: ctx.colegio_id, p_est: eid || null, p_tipo: tipo, p_anio: anio || null, p_titulo: titulo, p_resumen: resumen }));
    const url = `${location.origin}/?verificar=${c}`;
    let qr = ''; try { qr = qrSvg(url, { ecc: 'M', escala: 2, margen: 2, color: '#0B508B' }); } catch {}
    const blk = `<div class="verif">${qr ? `<span class="verif-qr">${qr}</span>` : ''}<span><strong>Código de verificación: ${esc(c)}</strong><br>Escanee el código o entre a ${esc(location.origin.replace(/^https?:\/\//, ''))}/?verificar=${esc(c)}</span></div>`;
    return html.replace(/<\/section>/, blk + '</section>');
  } catch (err) { console.warn(err); toast('No se pudo emitir el documento: ' + msg(err)); return null; }   // v0.31: sin código de verificación no se entrega
}
async function verDocSellado(html, titulo, archivo, tipo, eid, anio, extra) { const h = await sellar(html, tipo, eid, anio, titulo, extra); if (h) showDocs(h, titulo, archivo); }

// --- Verificación ---
function verifTomarEnlace() {
  try {
    const u = new URL(location.href), c = u.searchParams.get('verificar');
    if (c) { store.set('verif', c.trim().toUpperCase()); u.searchParams.delete('verificar'); history.replaceState(null, '', u.pathname + (u.search || '') + u.hash); }
  } catch {}
}
const verifAviso = () => store.get('verif') ? `<div class="note adm-aviso"><strong>Verificación de un documento (código ${esc(store.get('verif'))}).</strong> Para proteger los datos de los estudiantes, inicie sesión o cree una cuenta gratis con su correo; enseguida verá el resultado.</div>` : '';
async function cargarVerificacion() {
  const box = $('#verBox'); if (!box) return;
  const c = store.get('verif');
  const otro = `<form class="toolbar" onsubmit="event.preventDefault();store.set('verif',$('#vCod').value.trim().toUpperCase());cargarVerificacion()"><label class="field"><span>Verificar otro código</span><input id="vCod" style="text-transform:uppercase" placeholder="Ej.: AB12-CD34-EF56 (del documento)"></label><button class="btn" type="submit">Verificar</button></form>
    <p class="muted">Sesión: ${esc(me?.email || '')}. ${ctxs.length ? '<button class="linkbtn" type="button" onclick="salirVerificacion()">Ir a Colegio-IA</button> · ' : ''}<button class="linkbtn" type="button" onclick="store.del(\'verif\');doLogout()">Cerrar sesión</button></p>`;
  let r; try { r = await q(db.rpc('verificar_documento', { p_codigo: c })); } catch (e) { box.innerHTML = `<p class="err">${esc(msg(e))}</p>` + otro; return; }
  const R = r.resumen || {};
  box.innerHTML = `<h2>Verificación de documentos</h2>` + (!r.codigo ? `<div class="verif-res bad"><strong>No existe un documento con el código ${esc(c)}.</strong><br>Revise que lo haya escrito igual que en el documento. Si el código no existe, el documento no fue expedido por Colegio-IA.</div>`
    : `<div class="verif-res ${r.valido ? 'ok' : 'bad'}"><strong>${r.valido ? '✓ Documento auténtico' : '✗ Documento anulado'}</strong>${r.anulado ? `<br>Motivo: ${esc(r.motivo || '')}` : ''}</div>
      <div class="tbl"><table><tbody><tr><th>Código</th><td>${esc(r.codigo)}</td></tr><tr><th>Institución</th><td>${esc(r.colegio)}${r.ciudad ? ', ' + esc(r.ciudad) : ''}${r.dane ? ` · DANE ${esc(r.dane)}` : ''}</td></tr>
      <tr><th>Documento</th><td>${esc(r.titulo)}${r.anio ? ` · año ${r.anio}` : ''}</td></tr><tr><th>Expedido el</th><td>${fmtF(r.emitido_en)}</td></tr>
      ${Object.entries(R).map(([k, v]) => v ? `<tr><th>${esc(({ titulo_otorgado: 'Título otorgado', fecha_de_grado: 'Fecha de grado', estudiante: 'Estudiante', documento: 'Documento', grado: 'Grado', estado: 'Estado', resultado: 'Resultado', acta: 'Acta', diploma: 'Diploma' })[k] || k.charAt(0).toUpperCase() + k.slice(1).replace(/_/g, ' '))}</th><td>${esc(v)}</td></tr>` : '').join('')}</tbody></table></div>
      <p class="muted">Compare estos datos con el documento impreso. Si no coinciden, el documento fue alterado.</p>`) + otro;
}
function salirVerificacion() { store.del('verif'); authMode = 'login'; arrancar(); }
function pedirVerificar(c) { if (!c?.trim()) return; store.set('verif', c.trim().toUpperCase()); if (me) { authMode = 'verificar'; authScreen(); } else { setAuth('login'); } }

// --- Informe final del año ---
function informeFinalHTML(eid) {
  const e = est(eid), g = grupo(e.grupo_id); if (!g) return '';
  const as = asigsDe(g), pre = g.nivel === 'preescolar', ps = perG(g), bajo = escala().slice().sort((a, b) => a.min - b.min)[0]?.d || 'Bajo';
  const filas = as.map(a => ({ a, v: defin(eid, a.id) })), perd = filas.filter(x => x.v != null && desem(x.v) === bajo), sinNota = filas.filter(x => x.v == null);
  const fa = faltaAnio(eid), faltan = fa.perSin;
  const res = pre ? 'Promovido(a): en preescolar la evaluación es cualitativa y no se reprueba el grado.'
    : fa.incompleto || fa.abiertos.length ? `Informe parcial: ${[faltan.length ? `faltan calificaciones ${faltan.length === 1 ? 'del periodo ' + faltan[0].n : 'de los periodos ' + faltan.map(p => p.n).join(', ')}` : '', !faltan.length && fa.asigSin.length ? `${fa.asigSin.length} ${fa.asigSin.length === 1 ? 'asignatura no tiene' : 'asignaturas no tienen'} todas sus calificaciones (${fa.asigSin.map(a => a.nombre).join(', ')})` : '', fa.abiertos.length ? `${fa.abiertos.length === 1 ? 'el periodo ' + fa.abiertos[0].n + ' aún no ha cerrado' : 'los periodos ' + fa.abiertos.map(p => p.n).join(', ') + ' aún no han cerrado'}` : ''].filter(Boolean).join('; ')}. El resultado del año se define al cerrar el último periodo.`
    : perd.length >= (S.k.max_perdidas || 1) ? `No cumple los requisitos de promoción: ${perd.length} ${perd.length === 1 ? 'asignatura' : 'asignaturas'} en desempeño ${bajo.toLowerCase()} (${perd.map(x => x.a.nombre).join(', ')}). La decisión final la toma la comisión de evaluación y promoción.`
    : perd.length ? `Cumple los requisitos de promoción, con ${perd.length} ${perd.length === 1 ? 'asignatura' : 'asignaturas'} en desempeño ${bajo.toLowerCase()} para nivelar (${perd.map(x => x.a.nombre).join(', ')}).`
    : 'Cumple los requisitos de promoción al grado siguiente.';
  return `<section class="doc">${docHead('Informe final', `${esCiclo(g) && g.periodos?.length ? esc(gradoTxt(g.grado)) + ', ' + semTxt(g) + ' · ' : ''}Año lectivo ${S.k.anio}`)}
  ${fotoDoc(eid)}<div class="dgrid"><div><span>Estudiante</span>${esc(nom(e))}</div><div><span>Documento</span>${e.tipo_doc} ${esc(e.doc)}</div><div><span>Grado y grupo</span>${esc(g.nombre)}</div>
  ${g.director_nombre ? `<div><span>Director(a) de grupo</span>${esc(g.director_nombre)}</div>` : ''}<div><span>${porClase() ? 'Fallas (horas de clase)' : 'Fallas en el año'}</span>${fallas(eid)}</div></div>
  <table><thead><tr><th>${pre ? 'Dimensión' : 'Asignatura'}</th><th>IH</th>${pre ? '' : ps.map(p => `<th>P${p.n}</th>`).join('') + '<th>Definitiva</th>'}<th>Desempeño</th></tr></thead><tbody>
  ${filas.map(({ a, v }) => `<tr><td>${esc(a.nombre)}</td><td>${a.ih}</td>${pre ? '' : ps.map(p => { const x = nota(eid, a.id, p.n); return `<td>${x == null ? '—' : N(x)}</td>`; }).join('') + `<td><strong>${v == null ? '—' : N(v)}</strong></td>`}<td>${v == null ? '—' : desem(v)}</td></tr>`).join('')}</tbody></table>
  <div class="dobs"><span>Resultado del año</span><p>${esc(res)}</p></div>
  ${sinNota.length && !fa.incompleto && !pre ? `<p class="dnote">Sin calificación: ${sinNota.map(x => esc(x.a.nombre)).join(', ')}.</p>` : ''}
  ${pre ? '' : `<p class="dnote">Escala institucional: ${escala().map(s => `${s.d} de ${N(s.min)} a ${N(s.max)}`).join(', ')}. Definitiva: promedio ponderado de los periodos (Decreto 1290 de 2009).</p>`}
  ${firmas(...[[tRec(), S.k.rector_nombre], ['Director(a) de grupo', g.director_nombre]].filter(f => f[0] !== 'Director(a) de grupo' || f[1]))}</section>`;
}
const resFinal = eid => { const g = grupo(est(eid)?.grupo_id); if (!g || g.nivel === 'preescolar') return 'Promovido(a)'; const as = asigsDe(g); if (faltaAnio(eid).incompleto) return 'Parcial'; const bajo = escala().slice().sort((a, b) => a.min - b.min)[0]?.d || 'Bajo'; const n = as.filter(a => { const v = defin(eid, a.id); return v != null && desem(v) === bajo; }).length; return n >= (S.k.max_perdidas || 1) ? `No cumple (${n} en ${bajo.toLowerCase()})` : 'Cumple'; };
async function verInformeFinal(eid) {
  const e = est(eid); await guard(async () => { await cargarGrupo(e.grupo_id); await cargarFotoEst([eid]); });
  await verDocSellado(informeFinalHTML(eid), 'Informe final', nomArchivo('Informe final', e), 'informe_final', eid, S.k.anio, { grado: grupo(e.grupo_id)?.nombre || '', resultado: resFinal(eid) });
}
async function informesFinalesGrupo() {
  await cargarRet(); const l = estsDe(sel.g).filter(e => !S.ret.has(e.id));
  // v0.36: igual que «Generar boletines del grupo», se avisa si faltan calificaciones
  { const gI = grupo(sel.g), sinN = l.filter(e => !perG(gI).some(p => conNotas(e.id, p.n))), inc = gI?.nivel === 'preescolar' ? [] : l.filter(e => faltaAnio(e.id).incompleto);
    if (l.length && (sinN.length || inc.length) && !(await confirmar(sinN.length === l.length ? `Ningún estudiante de este grupo tiene calificaciones en el año: los informes finales saldrán con guiones. ¿Generarlos de todas formas?` : `${pl(sinN.length || inc.length, 'estudiante no tiene', 'estudiantes no tienen')} ${sinN.length ? 'ninguna calificación' : 'todas sus calificaciones'} del año (por ejemplo ${(sinN.length ? sinN : inc).slice(0, 3).map(e => nom(e)).join(', ')}). Sus informes saldrán con guiones. ¿Generarlos de todas formas?`, 'Sí, generar'))) return; } if (!l.length) return toast('No hay estudiantes en el grupo');
  toast('Preparando los informes finales…');
  await guard(() => cargarFotoEst(l.map(e => e.id)));
  const hs = []; for (const e of l) hs.push(await sellar(informeFinalHTML(e.id), 'informe_final', e.id, S.k.anio, 'Informe final', { grado: grupo(e.grupo_id)?.nombre || '', resultado: resFinal(e.id) }));
  if (hs.some(h => !h)) return; showDocs(hs.join(''), 'Informes finales del grupo', `Informes finales ${grupo(sel.g)?.nombre || ''} ${S.k.anio}`);
}

// --- Certificados, grados y actas (directivos) ---
const CGTABS = { grados: 'Grados', comision: 'Actas de comisión', libro: 'Libro de calificaciones', emitidos: 'Documentos emitidos' };
let CG = { grados: [], emit: [], hist: [], anios: [], acta: null };
async function prepCertGrados() {
  if (!CGTABS[sel.cgt]) sel.cgt = 'grados';
  if (sel.cgt === 'grados') { CG.grados = await all(() => db.from('grados').select('*').eq('colegio_id', ctx.colegio_id).order('acta'));
    const ugM = ultimoGrado(), cands = S.ests.filter(e => e.estado === 'Graduado' || (e.estado === 'Activo' && [11, 26, ugM].includes(grupo(e.grupo_id)?.grado))).map(e => e.id);
    CG.deuda = new Map(cands.length ? (await q(db.rpc('deudas_estudiantes', { p_colegio: ctx.colegio_id, p_ests: cands })).catch(() => [])).map(x => [x.estudiante_id, +x.deuda]) : []); }   // v0.34: saldo pendiente de cada graduando
  if (sel.cgt === 'emitidos') CG.emit = await all(() => db.from('documentos_emitidos').select('*').eq('colegio_id', ctx.colegio_id).gte('emitido_en', new Date(Date.now() - 400 * 864e5).toISOString()).order('emitido_en', { ascending: false }));
  if (sel.cgt === 'libro') {
    CG.anios = [S.k.anio, ...(await q(db.from('anios_cerrados').select('anio').eq('colegio_id', ctx.colegio_id).order('anio', { ascending: false })).catch(() => [])).map(x => x.anio)];
    if (!sel.lba) sel.lba = S.k.anio;
    CG.hist = +sel.lba === S.k.anio ? [] : await all(() => db.from('historial').select('*').eq('colegio_id', ctx.colegio_id).eq('anio', +sel.lba).order('estudiante_id'));
  }
  if (sel.cgt === 'comision') {
    if (!sel.acg || !grupo(sel.acg)) sel.acg = S.grupos.find(g => g.nivel !== 'preescolar')?.id || S.grupos[0]?.id || '';
    if (sel.acp == null) sel.acp = paG(grupo(sel.acg));
    if (sel.acg) await cargarGrupo(sel.acg);
    CG.acta = sel.acg ? (await q(db.from('actas_comision').select('*').eq('colegio_id', ctx.colegio_id).eq('anio', S.k.anio).eq('periodo', +sel.acp).eq('grupo_id', sel.acg)).catch(() => []))[0] || null : null;
  }
}
function vCertGrados() {
  const t = sel.cgt;
  return head('Certificados, grados y actas', 'Grados con acta, libro y folio; actas de la comisión de evaluación; libro de calificaciones y registro de documentos verificables.') +
    `<div class="tabs" role="tablist">${Object.entries(CGTABS).map(([k, l]) => `<button type="button" role="tab" aria-selected="${t === k}" onclick="sel.cgt='${k}';go('certgrados')">${l}</button>`).join('')}</div>` +
    ({ grados: cgGradosHTML, comision: cgComisionHTML, libro: cgLibroHTML, emitidos: cgEmitidosHTML }[t])();
}
// Grados
const ultimoGrado = () => { const gs = S.grupos.filter(g => g.nivel !== 'preescolar'); return gs.length ? Math.max(...gs.map(g => g.grado)) : null; };
function cgGradosHTML() {
  const cfg = S.k.grados_cfg || {}, ug = ultimoGrado(), reg = new Set(CG.grados.map(x => x.estudiante_id));
  // los activos del último grado solo aparecen en el último periodo del año (después del cierre, los nuevos de undécimo aún no se gradúan)
  const ultP = g => paG(g) >= Math.max(...perG(g).map(p => p.n));
  const cand = S.ests.filter(e => !reg.has(e.id) && ((e.estado === 'Activo' && [11, 26, ug].includes(grupo(e.grupo_id)?.grado) && ultP(grupo(e.grupo_id))) || e.estado === 'Graduado'))
    .sort((a, b) => (grupo(a.grupo_id)?.nombre || '').localeCompare(grupo(b.grupo_id)?.nombre || '') || nom(a).localeCompare(nom(b), 'es'));
  const tit = cfg.titulo || (ug >= 11 ? 'BACHILLER ACADÉMICO' : ug === 9 ? 'BÁSICA SECUNDARIA' : ug != null && ug <= 5 ? 'BÁSICA PRIMARIA' : '');
  const sig = CG.grados.length ? Math.max(...CG.grados.map(x => x.acta)) + 1 : 1;
  return `<div class="panel"><h2>Registrar graduandos</h2><p class="muted">Se asigna a cada graduando un número de acta y de folio consecutivos. Después imprima el acta individual, el diploma y el libro de actas de grado.</p>
    <div class="formgrid"><label class="field"><span>Título que se otorga</span><input id="grT" value="${esc(tit)}" placeholder="BACHILLER ACADÉMICO"></label>
      <label class="field"><span>Fecha de la ceremonia</span><input type="date" id="grF" value="${esc(cfg.fecha || '')}"></label>
      <label class="field"><span>Libro de registro de diplomas</span><input id="grL" value="${esc(cfg.libro || '1')}"></label>
      <label class="field"><span>Primera acta</span><input type="number" id="grA" min="1" value="${sig}"></label>
      <label class="field"><span>Primer folio</span><input type="number" id="grFo" min="1" value="${sig}"></label></div>
    ${cand.length ? `<p><label class="chk"><input type="checkbox" onchange="document.querySelectorAll('.grE').forEach(x=>x.checked=this.checked)"> Marcar todos</label></p>
      <ul class="list">${cand.map(e => `<li><label class="chk"><input type="checkbox" class="grE" value="${e.id}"> <strong>${esc(nom(e))}</strong>${CG.deuda?.get(e.id) ? ` <span class="tag t3">Debe ${cop(CG.deuda.get(e.id))}</span>` : ''} <span class="muted">${e.estado === 'Graduado' ? `<span class="tag">Ya cerró su año: graduado(a) ${S.k.anio - 1}</span>` : esc(grupo(e.grupo_id)?.nombre || '')} · ${e.tipo_doc} ${esc(e.doc)}</span></label></li>`).join('')}</ul>
      <div class="toolbar"><button class="btn" type="button" onclick="registrarGrados()">Registrar grados</button></div>`
      : `<p class="muted">No hay graduandos pendientes. Aparecen aquí los estudiantes activos del último grado (${ug != null ? esc(gradoTxt(ug)) : '—'}, 11.º o CLEI 6) cuando el año está en su último periodo, y los graduados sin acta.</p>`}</div>
    <div class="panel"><h2>Grados registrados</h2>${CG.grados.length ? `<div class="toolbar"><button class="btn ghost sm" type="button" onclick="libroActas()">Libro de actas de grado</button></div>
      <div class="tbl"><table><thead><tr><th>Acta</th><th>Graduado(a)</th><th>Título</th><th>Fecha</th><th>Libro / folio</th><th></th></tr></thead><tbody>${CG.grados.map(x => { const e = est(x.estudiante_id); return `<tr>
        <td>${x.acta}</td><td><strong>${esc(e ? nom(e) : '')}</strong><br><span class="muted">${e ? `${e.tipo_doc} ${esc(e.doc)}` : ''}</span></td><td>${esc(x.titulo)}</td><td>${fmtF(x.fecha)}</td><td>${esc(x.libro || '')} / ${esc(x.folio || '')}</td>
        <td style="white-space:nowrap"><button class="btn ghost sm" type="button" onclick="actaGrado('${x.id}')">Acta</button> <button class="btn ghost sm" type="button" onclick="diplomaGrado('${x.id}')">Diploma</button>${esRector() ? ` <button class="btn ghost sm" type="button" onclick="quitarGrado('${x.id}')">Quitar</button>` : ''}</td></tr>`; }).join('')}</tbody></table></div>` : '<p class="muted">Aún no hay grados registrados.</p>'}</div>`;
}
async function registrarGrados() {
  const ids = [...document.querySelectorAll('.grE:checked')].map(x => x.value);
  if (!ids.length) return toast('Marque los graduandos');
  if (!$('#grF').value) return toast('Escriba la fecha de la ceremonia');
  // advertir si alguno no cumple los requisitos de promoción o le faltan calificaciones (decide el colegio)
  const activos = ids.map(est).filter(e => e?.estado === 'Activo' && !e.control && e.grupo_id);
  if (activos.length && !(await guard(async () => { for (const g of new Set(activos.map(e => e.grupo_id))) await cargarGrupo(g); return true; }))) return;
  const malos = activos.map(e => ({ e, r: resFinal(e.id) })).filter(x => x.r !== 'Cumple' && x.r !== 'Promovido(a)');
  // v0.30: si no hay acta de la comisión de promoción (definitivas, periodo 0) de esos cursos, se dice
  let sinActa = [];
  if (malos.length) { const gs = [...new Set(malos.map(x => x.e.grupo_id))]; const ac = await q(db.from('actas_comision').select('grupo_id').eq('colegio_id', ctx.colegio_id).eq('anio', S.k.anio).eq('periodo', 0).in('grupo_id', gs)).catch(() => []); sinActa = gs.filter(g => !ac.some(a => a.grupo_id === g)).map(g => grupo(g)?.nombre || ''); }
  if (malos.length && sinActa.length && !(await confirmar(`No hay acta de la comisión de evaluación y promoción (definitivas del año) para ${sinActa.join(', ')}. Guárdela en Certificados, grados y actas › Actas de comisión antes de graduar a quien no cumple. ¿Seguir de todas formas?`, 'Seguir'))) return;
  if (malos.length && !(await confirmar(`Atención: ${malos.length === 1 ? 'este graduando no cumple' : 'estos graduandos no cumplen'} los requisitos de promoción o ${malos.length === 1 ? 'le faltan' : 'les faltan'} calificaciones:\n${malos.slice(0, 12).map(x => `• ${nom(x.e)}: ${x.r === 'Parcial' ? 'faltan calificaciones' : x.r}`).join('\n')}${malos.length > 12 ? `\n… y ${malos.length - 12} más` : ''}\n\n¿Registrar el grado de todas formas? Hágalo solo si la comisión de evaluación y promoción lo aprobó.`, 'Sí, la comisión lo aprobó'))) return;
  // v0.35: una sola confirmación final, que incluye a quien tiene saldo pendiente con el colegio (antes eran dos o tres ventanas seguidas)
  const dd = ids.filter(i => CG.deuda?.get(i));
  if (!(await confirmar(`¿Registrar ${ids.length} ${ids.length === 1 ? 'graduando' : 'graduandos'} con el título ${$('#grT').value.trim().toUpperCase()}? Se asignan actas y folios consecutivos.${dd.length ? `\n\nPara su información, ${dd.length === 1 ? 'este graduando tiene' : 'estos graduandos tienen'} saldo pendiente con el colegio:\n${dd.slice(0, 12).map(i => `• ${nom(est(i))}: ${cop(CG.deuda.get(i))}`).join('\n')}${dd.length > 12 ? `\n… y ${dd.length - 12} más` : ''}` : ''}`, 'Sí, registrar'))) return;
  const n = await guard(() => q(db.rpc('registrar_grados', { p_colegio: ctx.colegio_id, p_ests: ids, p_titulo: $('#grT').value, p_fecha: $('#grF').value, p_libro: $('#grL').value, p_acta_desde: +$('#grA').value || 1, p_folio_desde: +$('#grFo').value || 1 })));
  if (n == null) return;
  toast(`${n} ${n === 1 ? 'grado registrado' : 'grados registrados'}`);
  S.k = await leerColegio(ctx.colegio_id).catch(() => S.k);
  await prepCertGrados(); render();
}
async function quitarGrado(id) {
  if (!(await confirmar('¿Quitar este registro de grado? El número de acta queda libre.', 'Sí, quitar'))) return;
  if ((await guard(() => q(db.rpc('quitar_grado', { p_id: id })), 'Registro quitado')) === undefined) return;
  await prepCertGrados(); render();
}
const fechaLetras = f => fechaLarga(String(f).slice(0, 10));
function actaGradoHTML(x) {
  const e = est(x.estudiante_id);
  return `<section class="doc">${docHead(`Acta de grado No. ${x.acta}`, `Libro ${esc(x.libro || '')} · folio ${esc(x.folio || '')}`)}
  <p style="margin-top:18px">En ${esc(S.k.ciudad || '')}, el ${fechaLetras(x.fecha)}, en ceremonia de graduación de <strong>${esc(S.k.nombre)}</strong>${S.k.resolucion ? `, institución aprobada por ${esc(S.k.resolucion)}` : ''}, el rector(a) y la secretaría académica hacen constar que <strong>${esc(nom(e))}</strong>, identificado(a) con ${e.tipo_doc} ${esc(e.doc)}, cumplió los requisitos del plan de estudios y las normas legales vigentes (Ley 115 de 1994 y Decreto 1075 de 2015), y en consecuencia se le otorga el título de</p>
  <p style="text-align:center;font-size:1.3rem;font-weight:700;margin:16px 0">${esc(x.titulo)}</p>
  <p>Diploma No. ${esc(x.diploma || '')}, registrado en el libro ${esc(x.libro || '')}, folio ${esc(x.folio || '')}. Para constancia se firma la presente acta.</p>
  ${firmas([tRec(), S.k.rector_nombre], ['Secretaría académica', S.k.secretaria_nombre])}</section>`;
}
function diplomaHTML(x) {
  const e = est(x.estudiante_id), k = S.k;
  return `<section class="doc diploma"><div style="text-align:center">${k.logo ? `<img src="${esc(k.logo)}" alt="" style="max-height:90px">` : ''}<div class="dh-inst" style="font-size:1.4rem">${esc(k.nombre)}</div>
    <div class="dh-meta">${esc(k.resolucion || '')}${k.dane ? ` · DANE ${esc(k.dane)}` : ''} · ${esc(k.ciudad || '')}</div>
    <p style="margin-top:22px">Teniendo en cuenta que</p><p style="font-size:1.6rem;font-weight:700;margin:6px 0">${esc(nom(e))}</p><p>${e.tipo_doc} ${esc(e.doc)}</p>
    <p>cursó y aprobó los estudios correspondientes y cumplió los requisitos legales, le confiere el título de</p>
    <p style="font-size:1.5rem;font-weight:700;margin:10px 0">${esc(x.titulo)}</p>
    <p>En testimonio de ello se firma en ${esc(k.ciudad || '')}, el ${fechaLetras(x.fecha)}.</p>
    <p class="muted">Acta de grado No. ${x.acta} · Diploma No. ${esc(x.diploma || '')} · Libro ${esc(x.libro || '')}, folio ${esc(x.folio || '')}</p></div>
    ${firmas([tRec(), k.rector_nombre], ['Secretaría académica', k.secretaria_nombre])}</section>`;
}
// v0.36: al imprimir el acta o el diploma de quien tiene saldo pendiente, se avisa (decide el colegio)
const avisoDeudaGrado = (e, doc) => !e || !CG.deuda?.get(e.id) ? Promise.resolve(true) : confirmar(`${nom(e)} tiene un saldo pendiente con el colegio de ${cop(CG.deuda.get(e.id))}. ¿Expedir ${doc} de todas formas? Es decisión del colegio.`, 'Sí, expedir');
async function actaGrado(id) { const x = CG.grados.find(g => g.id === id), e = est(x.estudiante_id); if (!(await avisoDeudaGrado(e, 'el acta de grado'))) return; await verDocSellado(actaGradoHTML(x), `Acta de grado No. ${x.acta}`, nomArchivo(`Acta de grado ${x.acta}`, e), 'acta_grado', e.id, x.anio, { titulo_otorgado: x.titulo, acta: String(x.acta), fecha_de_grado: fmtF(x.fecha) }); }
async function diplomaGrado(id) { const x = CG.grados.find(g => g.id === id), e = est(x.estudiante_id); if (!(await avisoDeudaGrado(e, 'el diploma'))) return; await verDocSellado(diplomaHTML(x), 'Diploma', nomArchivo('Diploma', e), 'diploma', e.id, x.anio, { titulo_otorgado: x.titulo, diploma: x.diploma, fecha_de_grado: fmtF(x.fecha) }); }
function libroActas() {
  const l = CG.grados; if (!l.length) return;
  showDocs(`<section class="doc">${docHead('Libro de actas de grado', `${l.length} ${l.length === 1 ? 'graduado' : 'graduados'}`)}<table><thead><tr><th>Acta</th><th>Fecha</th><th>Graduado(a)</th><th>Documento</th><th>Título</th><th>Diploma</th><th>Libro / folio</th></tr></thead><tbody>
    ${l.map(x => { const e = est(x.estudiante_id); return `<tr><td>${x.acta}</td><td>${fmtF(x.fecha)}</td><td>${esc(e ? nom(e) : '')}</td><td>${e ? `${e.tipo_doc} ${esc(e.doc)}` : ''}</td><td>${esc(x.titulo)}</td><td>${esc(x.diploma || '')}</td><td>${esc(x.libro || '')} / ${esc(x.folio || '')}</td></tr>`; }).join('')}</tbody></table>
    ${firmas([tRec(), S.k.rector_nombre], ['Secretaría académica', S.k.secretaria_nombre])}</section>`, 'Libro de actas de grado', `Libro de actas de grado ${S.k.nombre}`);
}
// Actas de la comisión de evaluación y promoción
function casosComision(g, p) {
  const bajo = escala().slice().sort((a, b) => a.min - b.min)[0]?.d || 'Bajo';
  return estsDe(g.id).map(e => ({ e, as: asigsDe(g).filter(a => { const v = p === 0 ? defin(e.id, a.id) : nota(e.id, a.id, p); return v != null && desem(v) === bajo; }) })).filter(x => x.as.length);
}
function cgComisionHTML() {
  const gs = S.grupos.filter(g => g.nivel !== 'preescolar'), g = grupo(sel.acg), p = +sel.acp;
  if (!g) return '<div class="panel empty">Primero cree los cursos.</div>';
  const a = CG.acta, casos = casosComision(g, p), dec = Object.fromEntries((Array.isArray(a?.casos) ? a.casos : []).map(c => [c.estudiante_id, c.decision]));
  return `<div class="panel"><div class="toolbar"><label class="field"><span>Curso</span><select onchange="sel.acg=this.value;go('certgrados')">${gs.map(x => opt(x.id, x.nombre, g.id)).join('')}</select></label>
      <label class="field"><span>Comisión</span><select onchange="sel.acp=+this.value;go('certgrados')">${perG(g).map(x => opt(x.n, 'Periodo ' + x.n, p)).join('')}${opt(0, 'Promoción (fin de año)', p)}</select></label></div>
    <p class="muted">${a ? `Acta No. ${a.numero} de ${S.k.anio}, guardada por ${esc(a.creado_por || '')}.` : 'Aún no se ha guardado el acta de esta comisión.'} La lista de estudiantes con desempeño bajo sale de las calificaciones ${p === 0 ? 'definitivas del año' : 'del periodo ' + p}.</p>
    <div class="formgrid"><label class="field"><span>Fecha de la reunión</span><input type="date" id="acF" value="${esc(a?.fecha || hoy())}"></label>
      <label class="field full"><span>Asistentes (nombre y cargo)</span><textarea id="acAs">${esc(a?.asistentes || [S.k.rector_nombre && S.k.rector_nombre + ' (rector/a)', g.director_nombre && g.director_nombre + ' (director/a de grupo)'].filter(Boolean).join('\n'))}</textarea></label></div>
    ${casos.length ? `<div class="tbl"><table><thead><tr><th>Estudiante</th><th>Asignaturas en desempeño bajo</th><th>Recomendación o decisión de la comisión</th></tr></thead><tbody>${casos.map(c => `<tr><td><strong>${esc(nom(c.e))}</strong></td><td>${c.as.map(x => esc(x.nombre)).join(', ')}</td>
      <td><textarea class="acDec" data-e="${c.e.id}" placeholder="${p === 0 ? 'Promovido / No promovido / Promovido con plan de nivelación…' : 'Plan de mejoramiento, citación al acudiente…'}">${esc(dec[c.e.id] || '')}</textarea></td></tr>`).join('')}</tbody></table></div>` : '<p class="ok">Ningún estudiante tiene desempeño bajo.</p>'}
    <label class="field full"><span>Conclusiones y compromisos</span><textarea id="acCon">${esc(a?.conclusiones || '')}</textarea></label>
    <div class="toolbar"><button class="btn" type="button" onclick="guardarActa()">Guardar acta</button>${a ? ' <button class="btn ghost" type="button" onclick="imprimirActa()">Imprimir acta</button>' : ''}</div></div>`;
}
async function guardarActa() {
  const g = grupo(sel.acg), p = +sel.acp, casos = casosComision(g, p);
  const dec = Object.fromEntries([...document.querySelectorAll('.acDec')].map(x => [x.dataset.e, x.value.trim()]));
  const d = { colegio_id: ctx.colegio_id, anio: S.k.anio, periodo: p, grupo_id: g.id, fecha: $('#acF').value || hoy(), asistentes: $('#acAs').value.trim(), conclusiones: $('#acCon').value.trim(),
    casos: casos.map(c => ({ estudiante_id: c.e.id, nombre: nom(c.e), asignaturas: c.as.map(a => a.nombre), decision: dec[c.e.id] || '' })) };
  const r = await guard(() => q(db.from('actas_comision').upsert(d, { onConflict: 'colegio_id,anio,periodo,grupo_id' }).select().single()), 'Acta guardada');
  if (r) { CG.acta = r; render(); }
}
function imprimirActa() {
  const a = CG.acta, g = grupo(a.grupo_id); if (!a) return;
  showDocs(`<section class="doc">${docHead(`Acta No. ${a.numero} · Comisión de evaluación y promoción`, `${esc(g?.nombre || '')} · ${a.periodo === 0 ? 'Promoción, fin del año' : 'Periodo ' + a.periodo} ${a.anio}`)}
    <p style="margin-top:14px">En ${esc(S.k.ciudad || '')}, el ${fechaLetras(a.fecha)}, se reunió la comisión de evaluación y promoción del curso ${esc(g?.nombre || '')} de ${esc(S.k.nombre)}, conforme al Decreto 1290 de 2009 y al sistema institucional de evaluación (SIEE).</p>
    <div class="dobs"><span>Asistentes</span><p style="white-space:pre-line">${esc(a.asistentes || '')}</p></div>
    <table><thead><tr><th>Estudiante</th><th>Asignaturas en desempeño bajo</th><th>Decisión o recomendación</th></tr></thead><tbody>${Array.isArray(a.casos) && a.casos.length ? a.casos.map(c => `<tr><td>${esc(c.nombre)}</td><td>${esc((c.asignaturas || []).join(', '))}</td><td>${esc(c.decision || '')}</td></tr>`).join('') : '<tr><td colspan="3">Ningún estudiante con desempeño bajo.</td></tr>'}</tbody></table>
    <div class="dobs"><span>Conclusiones y compromisos</span><p style="white-space:pre-line">${esc(a.conclusiones || 'Ninguna.')}</p></div>
    ${firmas([tRec(), S.k.rector_nombre], ['Director(a) de grupo', g?.director_nombre])}</section>`, `Acta de comisión No. ${a.numero}`, `Acta comision ${a.numero} ${g?.nombre || ''} ${a.anio}`);
}
// Libro de calificaciones (año en curso o años cerrados)
function cgLibroHTML() {
  const an = +sel.lba, actual = an === S.k.anio;
  const cursos = actual ? S.grupos.map(g => [g.id, g.nombre]) : [...new Set(CG.hist.filter(h => h.resultado !== 'Retirado' || true).map(h => h.grupo_nombre).filter(Boolean))].sort().map(n => [n, n]);
  if (!cursos.find(c => c[0] === sel.lbc)) sel.lbc = cursos[0]?.[0] || '';
  return `<div class="panel"><p class="muted">Registro escolar de valoración: las definitivas de cada estudiante por asignatura y el resultado del año, por curso. Los años cerrados salen del historial del cierre de año.</p>
    <div class="toolbar"><label class="field"><span>Año</span><select onchange="sel.lba=+this.value;sel.lbc='';go('certgrados')">${CG.anios.map(a => opt(a, a, an)).join('')}</select></label>
      <label class="field"><span>Curso</span><select id="lbC" onchange="sel.lbc=this.value">${cursos.map(([v, l]) => opt(v, l, sel.lbc)).join('')}</select></label>
      <button class="btn" type="button" onclick="libroCalif()">Ver el libro</button> <button class="btn ghost" type="button" onclick="libroCalif(true)">Todos los cursos</button></div>
    ${cursos.length ? '' : '<p class="muted">No hay cursos para ese año.</p>'}</div>`;
}
async function libroCurso(an, key) {
  const actual = an === S.k.anio;
  let ests, nivel, nombre, pers, escA = escala(), resultado = () => '';
  const [cfg] = actual ? [null] : await q(db.from('anios_cerrados').select('periodos,escala,periodos_ciclos').eq('colegio_id', ctx.colegio_id).eq('anio', an)).catch(() => []);
  if (actual) { const g = grupo(key); ests = estsDe(g.id).map(e => e.id); nivel = g.nivel; nombre = g.nombre; pers = perG(g); resultado = id => resFinal(id); }
  else {
    const hs = CG.hist.filter(h => h.grupo_nombre === key); ests = [...new Set(hs.map(h => h.estudiante_id))]; nivel = hs[0]?.nivel; nombre = key;
    const ps0 = nivel === 'ciclos' && cfg?.periodos_ciclos?.length ? cfg.periodos_ciclos : cfg?.periodos?.length ? cfg.periodos : periodos();
    pers = ps0.filter(p => !hs[0]?.periodos?.length || hs[0].periodos.includes(p.n)); if (cfg?.escala?.length) escA = cfg.escala;
    resultado = id => hs.find(h => h.estudiante_id === id)?.resultado || '';
  }
  const ns = [], rc = [];
  for (let i = 0; i < ests.length; i += 80) { const ids = ests.slice(i, i + 80); ns.push(...await all(() => db.from('notas').select('estudiante_id,asignatura_id,periodo,valor').eq('anio', an).in('estudiante_id', ids).order('estudiante_id'))); rc.push(...await q(db.from('recuperaciones').select('estudiante_id,asignatura_id,periodo,nota').eq('anio', an).in('estudiante_id', ids)).catch(() => [])); }
  const as = S.asigs.filter(a => a.nivel === nivel).sort((a, b) => a.orden - b.orden), pre = nivel === 'preescolar';
  const def = (eid, aid) => { let s = 0, w = 0; pers.forEach(p => { const n = ns.find(x => x.estudiante_id === eid && x.asignatura_id === aid && x.periodo === p.n), x = rc.find(y => y.estudiante_id === eid && y.asignatura_id === aid && y.periodo === p.n); let v = n ? +n.valor : null; if (x?.nota != null && (v == null || +x.nota > v)) v = +x.nota; if (v != null) { s += v * p.peso; w += p.peso; } }); return w ? Math.round(s / w) : null; };
  const filas = ests.map(id => est(id)).filter(Boolean).sort((a, b) => nom(a).localeCompare(nom(b), 'es'));
  const asU = as.filter(a => filas.some(e => def(e.id, a.id) != null));
  return `<section class="doc libro">${docHead('Libro de calificaciones', `${esc(nombre)} · año lectivo ${an}`)}
    <table class="libro-t"><thead><tr><th>#</th><th>Estudiante</th>${asU.map(a => `<th title="${esc(a.nombre)}">${esc(a.codigo || a.nombre.slice(0, 6))}</th>`).join('')}<th>Resultado</th></tr></thead><tbody>
    ${filas.map((e, i) => `<tr><td>${i + 1}</td><td>${esc(e.apellidos)} ${esc(e.nombres)}<br><span class="muted">${e.tipo_doc} ${esc(e.doc)}</span></td>${asU.map(a => { const v = def(e.id, a.id); return `<td>${v == null ? '—' : pre ? desem(v, escA).slice(0, 1) : N(v)}</td>`; }).join('')}<td>${esc(resultado(e.id))}</td></tr>`).join('') || `<tr><td colspan="${asU.length + 3}">Sin estudiantes.</td></tr>`}</tbody></table>
    <p class="dnote">${asU.map(a => `${esc(a.codigo || a.nombre.slice(0, 6))} = ${esc(a.nombre)}`).join(' · ')}. Escala: ${escA.map(s => `${s.d} ${N(s.min)}-${N(s.max)}`).join(', ')}.</p>
    ${firmas([tRec(), S.k.rector_nombre], ['Secretaría académica', S.k.secretaria_nombre])}</section>`;
}
async function libroCalif(todos) {
  const an = +sel.lba, actual = an === S.k.anio; sel.lbc = $('#lbC')?.value || sel.lbc;
  const keys = todos ? (actual ? S.grupos.map(g => g.id) : [...new Set(CG.hist.map(h => h.grupo_nombre).filter(Boolean))].sort()) : [sel.lbc];
  if (!keys.length || !keys[0]) return toast('Elija el curso');
  toast('Preparando el libro de calificaciones…');
  const r = await guard(async () => { const out = []; for (const k of keys) { if (actual) await cargarGrupo(k); out.push(await libroCurso(an, k)); } return out.join(''); });
  if (r) showDocs(r, 'Libro de calificaciones', `Libro de calificaciones ${an}${todos ? '' : ' ' + (actual ? grupo(sel.lbc)?.nombre : sel.lbc)}`);
}
// Documentos emitidos
const DOC_EMIT_TXT = { constancia: 'Constancia de estudio', certificado: 'Constancia con calificaciones', certificado_anio: 'Certificado de estudios', informe_final: 'Informe final', acta_grado: 'Acta de grado', diploma: 'Diploma', paz_salvo: 'Paz y salvo', retiro: 'Constancia de retiro' };
function cgEmitidosHTML() {
  const f = (sel.emq || '').toLowerCase(), l = CG.emit.filter(d => !f || `${d.codigo} ${d.resumen?.estudiante || ''} ${d.titulo}`.toLowerCase().includes(f));
  return `<div class="panel"><p class="muted">Cada documento impreso queda aquí con su código. Quien lo recibe lo verifica en ${esc(location.origin.replace(/^https?:\/\//, ''))}/?verificar=CÓDIGO. Si un documento se expidió por error, anúlelo: la verificación dirá que está anulado.</p>
    <div class="toolbar"><label class="field"><span>Buscar (código, estudiante o documento)</span><input value="${esc(sel.emq || '')}" oninput="sel.emq=this.value" onchange="render()"></label></div>
    ${l.length ? `<div class="tbl"><table><thead><tr><th>Código</th><th>Documento</th><th>Estudiante</th><th>Expedido</th><th>Estado</th><th></th></tr></thead><tbody>${l.slice(0, 300).map(d => `<tr>
      <td><strong>${esc(d.codigo)}</strong></td><td>${esc(DOC_EMIT_TXT[d.tipo] || d.titulo)}${d.anio ? ` ${d.anio}` : ''}</td><td>${esc(d.resumen?.estudiante || '')}</td><td>${fmtF(d.emitido_en)}<br><span class="muted">${esc(d.emitido_por || '')}</span></td>
      <td>${d.anulado_en ? `<span class="adm-chip adm-bad">Anulado</span><br><span class="muted">${esc(d.motivo_anulacion || '')}</span>` : '<span class="adm-chip adm-ok">Vigente</span>'}</td>
      <td>${d.anulado_en ? '' : `<button class="btn ghost sm" type="button" onclick="anularDoc('${d.id}')">Anular</button>`}</td></tr>`).join('')}</tbody></table></div>` : '<p class="empty">No hay documentos emitidos en el último año.</p>'}</div>`;
}
function anularDoc(id) {
  const d = CG.emit.find(x => x.id === id);
  openModal(`Anular ${d.codigo}`, `<p>${esc(DOC_EMIT_TXT[d.tipo] || d.titulo)} de ${esc(d.resumen?.estudiante || '')}. Quien verifique el código verá que está anulado y el motivo.</p>
    <label class="field full"><span>Motivo de la anulación</span><textarea id="anM" maxlength="300" required></textarea></label>
    <div class="modal-foot"><button class="btn ghost" type="button" onclick="closeModal()">Cancelar</button><button class="btn" type="button" onclick="hacerAnularDoc('${id}')">Anular</button></div>`);
}
async function hacerAnularDoc(id) {
  const m = $('#anM').value.trim(); if (m.length < 4) return toast('Escriba el motivo');
  if ((await guard(() => q(db.rpc('anular_documento', { p_id: id, p_motivo: m })), 'Documento anulado')) === undefined) return;
  closeModal(); await prepCertGrados(); render();
}
Object.assign(window, { verInformeFinal, informesFinalesGrupo, salirVerificacion, pedirVerificar, cargarVerificacion, registrarGrados, quitarGrado, actaGrado, diplomaGrado, libroActas, guardarActa, imprimirActa, libroCalif, anularDoc, hacerAnularDoc });

/* =====================================================================
   v0.26: avisos al celular, manuales del usuario y progreso del campus
   ===================================================================== */
const b64u = s => { const p = '='.repeat((4 - s.length % 4) % 4), r = atob((s + p).replace(/-/g, '+').replace(/_/g, '/')); return Uint8Array.from(r, c => c.charCodeAt(0)); };
const avisosSoportados = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
async function avisosSub() { try { const r = await navigator.serviceWorker.getRegistration(); return r ? await r.pushManager.getSubscription() : null; } catch { return null; } }
async function formAvisos() {
  if (!avisosSoportados()) return openModal('Avisos en este equipo', `<p>Este navegador no permite avisos.</p><p class="muted">En Android use Chrome. En iPhone, primero agregue Colegio-IA a la pantalla de inicio (Compartir › Agregar a inicio), ábrala desde ese ícono y vuelva aquí.</p><div class="modal-foot"><button class="btn" type="button" onclick="closeModal()">Entendido</button></div>`);
  const s = await avisosSub(), on = !!s && Notification.permission === 'granted';
  openModal('Avisos en este equipo', `<p>${on ? '✓ Los avisos están <strong>activados</strong> en este equipo.' : 'Reciba un aviso en este celular o computador cuando llegue un comunicado, un mensaje, una cita o una novedad de su solicitud, aunque no tenga Colegio-IA abierto.'}</p>
    ${Notification.permission === 'denied' ? '<div class="note">Los avisos están bloqueados para Colegio-IA en este navegador. Permítalos en la configuración del sitio (ícono del candado junto a la dirección) y vuelva a intentarlo.</div>' : ''}
    <p class="muted">Los avisos llegan en unos minutos. Puede activarlos en cada equipo que use.</p>
    <div class="modal-foot"><button class="btn ghost" type="button" onclick="closeModal()">Cerrar</button>${on ? '<button class="btn ghost" type="button" onclick="desactivarAvisos()">Desactivar en este equipo</button><button class="btn" type="button" onclick="probarAviso()">Probar</button>' : '<button class="btn" type="button" onclick="activarAvisos()">Activar avisos</button>'}</div>`);
}
async function activarAvisos() {
  try {
    if (await Notification.requestPermission() !== 'granted') return toast('No se dio permiso para los avisos');
    const reg = await navigator.serviceWorker.register('sw.js'); await navigator.serviceWorker.ready;
    const s = (await reg.pushManager.getSubscription()) || await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64u(VAPID_PUB) });
    const j = s.toJSON();
    await q(db.rpc('avisos_activar', { p_endpoint: j.endpoint, p_p256dh: j.keys.p256dh, p_auth: j.keys.auth, p_equipo: navigator.userAgent.slice(0, 120) }));
    toast('Avisos activados en este equipo'); closeModal();
  } catch (e) { console.warn(e); toast('No se pudieron activar los avisos: ' + msg(e)); }
}
async function desactivarAvisos() {
  const s = await avisosSub(); if (s) { await q(db.rpc('avisos_quitar', { p_endpoint: s.endpoint })).catch(() => {}); await s.unsubscribe().catch(() => {}); }
  toast('Avisos desactivados en este equipo'); closeModal();
}
async function probarAviso() { const r = await navigator.serviceWorker.getRegistration(); if (r) r.showNotification('Colegio-IA', { body: 'Así se verán sus avisos.', icon: 'icono-192.png' }); }

// Manuales del usuario (cada persona descarga solo el de su cargo)
const MAN_ROL = { general: 'Manual general', rector: 'Rector(a)', coordinador: 'Coordinación', secretaria: 'Secretaría', tesoreria: 'Tesorería', docente: 'Docente', acudiente: 'Acudiente', estudiante: 'Estudiante' };
async function verManuales() {
  if (S?.k?.demo) return openModal('Manual del usuario', '<p>En la demostración los manuales no se descargan. Cuando su colegio use Colegio-IA, cada persona encuentra aquí el manual de su cargo, en PDF.</p><div class="modal-foot"><button class="btn" type="button" onclick="closeModal()">Entendido</button></div>');
  const l = await guard(() => q(db.rpc('mis_manuales', { p_colegio: ctx.colegio_id }))); if (!l) return;
  openModal('Manual del usuario', l.length ? `<p class="muted">Guía paso a paso en PDF para su cargo.</p><ul class="list">${l.map(m => `<li style="display:flex;justify-content:space-between;align-items:center;gap:10px"><span><strong>${esc(m.titulo)}</strong><br><span class="muted">Versión ${esc(m.version)}</span></span><button class="btn sm" type="button" onclick="abrirManual('${m.rol}')">Abrir PDF</button></li>`).join('')}</ul>` : '<p>El manual de su cargo aún no está disponible.</p>');
}
async function abrirManual(rol) {
  toast('Abriendo el manual…');
  const r = await guard(() => q(db.rpc('manual_pdf', { p_colegio: ctx.colegio_id, p_rol: rol }))); if (!r) return;
  const bl = new Blob([b64u(r.pdf.replace(/\+/g, '-').replace(/\//g, '_').replace(/\s/g, ''))], { type: 'application/pdf' });
  const u = URL.createObjectURL(bl), w = window.open(u, '_blank');
  if (!w) descargarBlob(bl, `${r.titulo}.pdf`);
}
// Superadministrador: subir los PDF (nombre del archivo NN-Manual-<Cargo>.pdf)
const MAN_ARCH = { general: 'general', rector: 'rector', coordinador: 'coordinador', secretaria: 'secretaria', tesoreria: 'tesoreria', docente: 'docente', acudiente: 'acudiente', estudiante: 'estudiante' };
function panelManualesPlat() {
  return `<section class="panel"><h2>Manuales del usuario</h2><p class="muted">Suba los PDF (00-Manual-general.pdf, 01-Manual-Rector.pdf…). Cada persona descarga desde la app solo el de su cargo.</p>
    <div class="toolbar"><label class="field"><span>Versión</span><input id="manV" value="${esc(VERSION.split('.').slice(0, 2).join('.'))}"></label><label class="field"><span>Archivos PDF</span><input type="file" id="manF" accept="application/pdf" multiple></label><button class="btn" type="button" onclick="subirManuales()">Subir</button></div><p class="muted" id="manR"></p></section>`;
}
async function subirManuales() {
  const fs = [...($('#manF')?.files || [])]; if (!fs.length) return toast('Elija los PDF');
  let ok = 0; const r = $('#manR');
  for (const f of fs) {
    const n = f.name.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, ''), rol = Object.keys(MAN_ARCH).find(k => n.includes(k));
    if (!rol) { r.textContent += ` ${f.name}: no se reconoce el cargo.`; continue; }
    const b = new Uint8Array(await f.arrayBuffer()); let s = ''; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000));
    try { await q(db.rpc('subir_manual', { p_rol: rol, p_titulo: rol === 'general' ? 'Manual general de Colegio-IA' : `Manual del usuario · ${MAN_ROL[rol]}`, p_version: $('#manV').value.trim() || VERSION, p_b64: btoa(s) })); ok++; r.textContent = `Subidos ${ok} de ${fs.length}…`; }
    catch (e) { r.textContent += ` ${f.name}: ${msg(e)}.`; }
  }
  toast(`${ok} ${ok === 1 ? 'manual subido' : 'manuales subidos'}`);
}

// Progreso del estudiante en cada curso del campus (contenidos vistos y actividades entregadas)
function progresoCurso(aid) {
  const its = CAM.its.filter(i => CAM.uns.find(u => u.id === i.unidad_id)?.asignatura_id === aid && i.tipo !== 'clase');
  if (!its.length) return null;
  const hechos = its.filter(i => ['tarea', 'cuestionario'].includes(i.tipo) ? !!CAM.ent[i.id] : CAM.vis.has(i.id)).length;
  return Math.round(hechos / its.length * 100);
}
const progresoHTML = aid => { const p = progresoCurso(aid); return p == null ? '' : `<span class="cc-prog" title="Avance en el curso"><i style="width:${p}%"></i></span><span class="cc-pct">${p}% completado</span>`; };
Object.assign(window, { formAvisos, activarAvisos, desactivarAvisos, probarAviso, verManuales, abrirManual, subirManuales });
