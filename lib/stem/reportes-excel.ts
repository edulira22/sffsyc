// Solo servidor. Excel de un reporte del Centro STEM, sin formato (solo encabezados
// en negritas: sin anchos, sin inmovilizar, sin ajuste ni formatos de número), porque
// se copia y se pega en otro lado. Fechas y porcentajes van como texto (29/10/2026, 85%).
//  - Hoja "Reporte": una fila de encabezados y una por registro.
//  - Hoja "Resumen": qué reporte es, el periodo, los filtros y sus cifras.
// Las celdas vacías llevan texto vacío (""): así un texto largo no se desborda sobre
// la vecina y al copiarlo a Google Sheets no llega como celda combinada.
import ExcelJS from "exceljs"

import type { Reporte, TipoColumna, ValorCelda } from "@/lib/stem/reportes"

function valor(v: ValorCelda, tipo?: TipoColumna): string | number {
  if (v == null || v === "") return ""
  if (tipo === "fecha" && typeof v === "string") {
    const [a, m, d] = v.split("-")
    return `${d}/${m}/${a}`
  }
  if (tipo === "porcentaje") return `${v}%`
  return v
}

export async function excelReporte(r: Reporte, generado: string): Promise<ArrayBuffer> {
  const libro = new ExcelJS.Workbook()

  const hoja = libro.addWorksheet("Reporte")
  hoja.columns = r.columnas.map((c) => ({ header: c.titulo, key: c.clave }))
  for (const f of r.filas) hoja.addRow(Object.fromEntries(r.columnas.map((c) => [c.clave, valor(f[c.clave], c.tipo)])))
  hoja.getRow(1).font = { bold: true }

  const resumen = libro.addWorksheet("Resumen")
  resumen.columns = [
    { header: "Concepto", key: "concepto" },
    { header: "Valor", key: "valor" },
  ]
  resumen.addRow({ concepto: "Reporte", valor: r.titulo })
  resumen.addRow({ concepto: "Periodo", valor: r.periodo })
  resumen.addRow({ concepto: "Filtros", valor: r.filtros })
  resumen.addRow({ concepto: "Generado", valor: generado })
  resumen.addRow({ concepto: "Registros en la hoja Reporte", valor: r.filas.length })
  for (const m of r.metricas) resumen.addRow({ concepto: m.etiqueta, valor: m.nota ? `${m.valor} (${m.nota})` : m.valor })
  resumen.getRow(1).font = { bold: true }

  return (await libro.xlsx.writeBuffer()) as ArrayBuffer
}
