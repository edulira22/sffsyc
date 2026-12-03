// Solo servidor. Excel de una entrega: una tabla sin formato (solo encabezados en
// negritas: sin anchos, sin inmovilizar, sin ajuste ni colores), porque se copia y
// se pega en otro lado. El folio es un enlace al escaneo y se ve como vínculo.
// Las celdas vacías llevan texto vacío (""), no quedan en blanco: así un texto largo
// no se desborda sobre la vecina, y al copiarlo a Google Sheets no llega como
// celda combinada.
import ExcelJS from "exceljs"

import type { CampanaDetalle } from "@/lib/data/entregas"
import { CANALIZACIONES, CATEGORIAS, ESTADOS_SOLICITUD, label } from "@/lib/entregas/catalogos"
import { enlaceEscaneo } from "@/lib/entregas/enlace"

export async function excelEntrega(c: CampanaDetalle, origen: string): Promise<ArrayBuffer> {
  const libro = new ExcelJS.Workbook()
  const hoja = libro.addWorksheet(c.prefijo)
  hoja.columns = [
    { header: "Folio", key: "folio" },
    { header: "Fecha de solicitud", key: "fecha" },
    { header: "Categoría", key: "categoria" },
    { header: "Quién solicita", key: "solicitante" },
    { header: "Cargo / organización", key: "organizacion" },
    { header: "Qué solicita", key: "resumen" },
    { header: "Canalización", key: "canalizacion" },
    { header: "Contacto", key: "contacto" },
    ...c.articulos.flatMap((a) => [
      { header: `${a.nombre} solicitados`, key: `s_${a.clave}` },
      { header: `${a.nombre} autorizados`, key: `a_${a.clave}` },
    ]),
    { header: "Estado", key: "estado" },
    { header: "¿Se contactó?", key: "contacto_ok" },
    { header: "¿Se entregó?", key: "entregado" },
    { header: "Fecha de entrega", key: "fechaEntrega" },
    { header: "Recogió", key: "recibio" },
    { header: "Observaciones", key: "observaciones" },
  ]
  hoja.getRow(1).font = { bold: true }

  // La fecha del evento no va en columna propia: se lee en "Qué solicita" y en "Observaciones".
  const fechaLarga = (iso: string) =>
    new Date(`${iso}T12:00:00Z`).toLocaleDateString("es-MX", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" })

  for (const s of c.solicitudes) {
    const evento = s.fechaEvento ? `Fecha del evento: ${fechaLarga(s.fechaEvento)}.` : ""
    const fila: Record<string, unknown> = {
      folio: s.tieneArchivo ? { text: s.folio, hyperlink: enlaceEscaneo(origen, s.id) } : s.folio,
      fecha: s.fechaSolicitud ?? "",
      categoria: label(CATEGORIAS, s.categoria),
      solicitante: s.solicitante,
      organizacion: [s.cargo, s.organizacion].filter(Boolean).join(", "),
      resumen: [s.resumen, evento].filter(Boolean).join(" "),
      canalizacion: label(CANALIZACIONES, s.canalizacion),
      contacto: s.contacto,
      estado: label(ESTADOS_SOLICITUD, s.estado),
      contacto_ok: s.estado === "contactada" || s.estado === "entregada" ? "Sí" : "No",
      entregado: s.estado === "entregada" ? "Sí" : "No",
      fechaEntrega: s.fechaEntrega ?? "",
      recibio: s.recibio,
      observaciones: [evento, s.observaciones].filter(Boolean).join(" "),
    }
    for (const a of c.articulos) {
      fila[`s_${a.clave}`] = s.cantidades[a.clave]?.solicitado ?? null
      fila[`a_${a.clave}`] = s.cantidades[a.clave]?.autorizado ?? null
    }
    for (const k of Object.keys(fila)) if (fila[k] == null) fila[k] = ""
    const r = hoja.addRow(fila)
    // Única excepción al "sin formato": el folio se ve como vínculo (azul y subrayado).
    if (s.tieneArchivo) r.getCell("folio").font = { color: { argb: "FF0563C1" }, underline: true }
  }

  return (await libro.xlsx.writeBuffer()) as ArrayBuffer
}
