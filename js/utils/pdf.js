/** Informes PDF listos para firmar (jsPDF, se descarga solo al usarlo). */
import { CONFIG } from '../config.js';
import { loadScript } from './loadScript.js';
import { fmtNumber, fmtMoney, fmtDate, fmtPeriod, todayISO } from './format.js';
import { urlFoto } from './imagenes.js';

const AZUL = [15, 23, 42];
// La tipografía estándar del PDF no incluye flechas, emojis ni comillas especiales.
const limpio = (v) => String(v ?? '').replace(/→/g, 'al').replace(/[“”]/g, '"').replace(/[‘’]/g, "'").replace(/[–—]/g, '-').replace(/…/g, '...').replace(/•/g, '-')
  .replace(/[^\n\x20-\x7E\u00A0-\u00FF]/g, '');
const raya = (v) => limpio(v).trim() || '-';

async function crear(orientation) {
  await loadScript(CONFIG.JSPDF_URL);
  await loadScript(CONFIG.AUTOTABLE_URL);
  return new window.jspdf.jsPDF({ orientation, unit: 'mm', format: 'a4' });
}

function encabezado(doc, titulo, detalle) {
  const w = doc.internal.pageSize.getWidth();
  doc.setFont('helvetica', 'bold').setFontSize(9).setTextColor(100);
  doc.text('MINISTERIO DE AGRICULTURA Y GANADERÍA · UNIDAD DE GESTIÓN DE RIESGOS', 14, 14);
  doc.setFontSize(15).setTextColor(...AZUL).text(limpio(titulo), 14, 22);
  doc.setFont('helvetica', 'normal').setFontSize(9).setTextColor(90);
  const lineas = doc.splitTextToSize(limpio(detalle), w - 28);
  doc.text(lineas, 14, 28);
  const y = 28 + lineas.length * 4;
  doc.setDrawColor(200).line(14, y, w - 14, y);
  return y + 5;
}

function pie(doc) {
  const n = doc.getNumberOfPages();
  for (let i = 1; i <= n; i += 1) {
    doc.setPage(i);
    const w = doc.internal.pageSize.getWidth();
    const h = doc.internal.pageSize.getHeight();
    doc.setFont('helvetica', 'normal').setFontSize(8).setTextColor(120);
    doc.text(`Emitido el ${fmtDate(todayISO())} · ${CONFIG.APP_NAME}`, 14, h - 8);
    doc.text(`Página ${i} de ${n}`, w - 14, h - 8, { align: 'right' });
  }
}

/** Dos firmas al final; pasa a una hoja nueva si no entran. */
function firmas(doc, y, nombre) {
  const w = doc.internal.pageSize.getWidth();
  if (y + 32 > doc.internal.pageSize.getHeight() - 14) { doc.addPage(); y = 20; }
  const linea = y + 22;
  const ancho = 70;
  [[w * 0.27, raya(nombre) === '-' ? 'Funcionario' : limpio(nombre), 'Firma del funcionario'], [w * 0.73, 'Aclaración:', 'V.º B.º del superior']].forEach(([x, a, b]) => {
    doc.setDrawColor(60).line(x - ancho / 2, linea, x + ancho / 2, linea);
    doc.setFontSize(9).setTextColor(...AZUL).text(a, x, linea + 5, { align: 'center' });
    doc.setFontSize(8).setTextColor(110).text(b, x, linea + 9.5, { align: 'center' });
  });
}

const estilo = { font: 'helvetica', fontSize: 8, cellPadding: 1.8, textColor: 40, lineColor: 220, overflow: 'linebreak' };

export async function informeListado(rows, { titulo, nombre, archivo }) {
  const doc = await crear('landscape');
  const orden = [...rows].sort((a, b) => (String(a.fecha_desde) < String(b.fecha_desde) ? -1 : 1));
  const suma = (f, c) => rows.reduce((t, r) => t + (!f || f(r) ? Number(r[c]) || 0 : 0), 0);
  const y = encabezado(doc, 'Informe de viajes y viáticos', titulo);
  doc.autoTable({
    startY: y, margin: { left: 14, right: 14, bottom: 16 }, theme: 'grid', styles: estilo,
    headStyles: { fillColor: AZUL, textColor: 255 }, footStyles: { fillColor: [238, 242, 247], textColor: 20 }, showFoot: 'lastPage', rowPageBreak: 'avoid',
    head: [['N.º', 'Período', 'Actividad', 'Lugar', 'Expediente', 'Km', 'Viático', 'Monto (Gs)']],
    body: orden.map((r, i) => [i + 1, raya(fmtPeriod(r.fecha_desde, r.fecha_hasta)), raya(r.actividad), raya(r.lugar), raya(r.numero_expediente), fmtNumber(r.km_recorrido), raya(r.estado_viatico), fmtNumber(r.monto)]),
    foot: [['', `${rows.length} registro(s)`, '', '', '', fmtNumber(suma(null, 'km_recorrido')), '', fmtNumber(suma(null, 'monto'))]],
    columnStyles: { 0: { cellWidth: 10 }, 1: { cellWidth: 40 }, 3: { cellWidth: 40 }, 4: { cellWidth: 32 }, 5: { cellWidth: 16, halign: 'right' }, 6: { cellWidth: 24 }, 7: { cellWidth: 27, halign: 'right' } },
    didParseCell: (d) => { if ([5, 7].includes(d.column.index)) d.cell.styles.halign = 'right'; },
  });
  let fin = doc.lastAutoTable.finalY + 6;
  if (fin > doc.internal.pageSize.getHeight() - 16) { doc.addPage(); fin = 20; }
  const si = (r) => r.viatico === 'Sí';
  doc.setFont('helvetica', 'bold').setFontSize(9).setTextColor(...AZUL);
  doc.text(`Cobrado: ${fmtMoney(suma(si, 'monto'))}     Sin cobrar: ${fmtMoney(suma((r) => !si(r), 'monto'))}`, 14, fin);
  doc.setFont('helvetica', 'normal');
  firmas(doc, fin, nombre);
  pie(doc);
  doc.save(archivo);
}

async function foto(u) {
  const r = await fetch(urlFoto(u));
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  const bmp = await createImageBitmap(await r.blob(), { imageOrientation: 'from-image' });
  const k = Math.min(1, 1200 / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
  const g = c.getContext('2d');
  g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(bmp, 0, 0, c.width, c.height);
  return { data: c.toDataURL('image/jpeg', 0.82), w: c.width, h: c.height };
}

export async function informeViaje(r, nombre) {
  const doc = await crear('portrait');
  const w = doc.internal.pageSize.getWidth();
  const y = encabezado(doc, 'Informe de viaje', fmtPeriod(r.fecha_desde, r.fecha_hasta));
  const etapas = [['Solicitado', r.fecha_solicitud], ['Aprobado', r.fecha_aprobacion], ['Cobrado', r.fecha_cobro], ['Rendido', r.fecha_rendicion]]
    .filter(([, f]) => f).map(([n, f]) => `${n}: ${fmtDate(f)}`).join(' · ');
  doc.autoTable({
    startY: y, margin: { left: 14, right: 14, bottom: 16 }, theme: 'grid', styles: { ...estilo, fontSize: 9.5, cellPadding: 2.4 },
    columnStyles: { 0: { cellWidth: 46, fontStyle: 'bold', fillColor: [244, 246, 250] } },
    body: [
      ['Actividad', raya(r.actividad)], ['Lugar / Institución', raya(r.lugar)],
      ['N.º de cuaderno', raya(r.numero_cuaderno)], ['N.º de expediente', raya(r.numero_expediente)], ['Estado del expediente', raya(r.permiso)],
      ['Kilometraje', `${fmtNumber(r.km_inicial)} a ${fmtNumber(r.km_final)} (${fmtNumber(r.km_recorrido)} km recorridos)`],
      ['Viático', `${raya(r.estado_viatico)}${etapas ? `\n${etapas}` : ''}`], ['Monto', fmtMoney(r.monto)], ['Observaciones', raya(r.observaciones)],
    ],
  });
  let fin = doc.lastAutoTable.finalY + 8;
  const fotos = [];
  let fallidas = 0;
  for (const u of r.imagenes || []) { try { fotos.push(await foto(u)); } catch { fallidas += 1; } }
  const alto = 58;
  if (fotos.length) {
    if (fin + alto + 8 > doc.internal.pageSize.getHeight() - 16) { doc.addPage(); fin = 20; }
    doc.setFont('helvetica', 'bold').setFontSize(10).setTextColor(...AZUL).text('Evidencias fotográficas', 14, fin);
    const caja = (w - 28 - 8) / 3;
    fotos.slice(0, 3).forEach((f, i) => {
      const k = Math.min(caja / f.w, alto / f.h);
      doc.addImage(f.data, 'JPEG', 14 + i * (caja + 4) + (caja - f.w * k) / 2, fin + 4, f.w * k, f.h * k);
    });
    fin += alto + 8;
  }
  if (fallidas) { doc.setFont('helvetica', 'normal').setFontSize(8).setTextColor(150).text(`${fallidas} foto(s) no se pudieron incluir.`, 14, fin); fin += 5; }
  doc.setFont('helvetica', 'normal');
  firmas(doc, fin, nombre);
  pie(doc);
  doc.save(`Informe_viaje_${r.fecha_desde}.pdf`);
}
