import type { LearningTrail } from '../domain/learning'

function formatDuration(duration: { amount: number; unit: string }): string {
  return `${duration.amount} ${duration.unit}`
}

function plainText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\x20-\x7E]/g, '-')
}

export function trailToPdfLines(trail: LearningTrail): string[] {
  const lines = [
    trail.title,
    '',
    trail.summary,
    `Objetivo: ${trail.objective.topic} — ${trail.objective.outcome}`,
    `Periodo: ${trail.schedule.startDate} a ${trail.schedule.endDate}`,
    `Carga prevista: ${trail.schedule.totalStudyHours} horas`,
    '',
  ]

  for (const module of trail.modules) {
    lines.push(`${module.title} — nivel ${module.level}`, module.description, '')
    for (const activity of module.activities) {
      lines.push(
        `${activity.scheduledDate} | ${activity.title} (${formatDuration(activity.duration)})`,
        activity.description,
      )
      for (const material of activity.materials) {
        lines.push(`Material: ${material.title}${material.url ? ` — ${material.url}` : ''}`)
      }
      lines.push('')
    }
  }

  return lines.map(plainText)
}

function escapePdfText(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)')
}

export function wrapPdfLines(lines: string[], maximumCharacters = 88): string[] {
  return lines.flatMap((line) => {
    if (!line) {
      return ['']
    }

    const words = line.split(' ')
    const wrapped: string[] = []
    let current = ''

    const chunks = words.flatMap(
      (word) => word.match(new RegExp(`.{1,${maximumCharacters}}`, 'g')) ?? [],
    )
    for (const word of chunks) {
      const candidate = current ? `${current} ${word}` : word
      if (candidate.length <= maximumCharacters) {
        current = candidate
        continue
      }

      if (current) {
        wrapped.push(current)
      }
      current = word
    }

    if (current) {
      wrapped.push(current)
    }

    return wrapped
  })
}

function createContent(lines: string[]): string {
  const commands = ['BT', '/F1 9 Tf', '50 790 Td']
  for (const line of lines) {
    commands.push(`(${escapePdfText(line)}) Tj`, '0 -14 Td')
  }
  commands.push('ET')
  return commands.join('\n')
}

export function buildPdf(lines: string[]): Blob {
  const linesPerPage = 52
  const wrappedLines = wrapPdfLines(lines)
  const pages = Array.from(
    { length: Math.max(1, Math.ceil(wrappedLines.length / linesPerPage)) },
    (_, index) => wrappedLines.slice(index * linesPerPage, (index + 1) * linesPerPage),
  )
  const objects: string[] = []
  const addObject = (value: string) => {
    objects.push(value)
    return objects.length
  }

  addObject('<< /Type /Catalog /Pages 2 0 R >>')
  addObject('')
  const fontObject = addObject('<< /Type /Font /Subtype /Type1 /BaseFont /Courier >>')
  const pageObjects: number[] = []

  for (const pageLines of pages) {
    const content = createContent(pageLines)
    const contentObject = addObject(
      `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
    )
    const pageObject = addObject(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 ${fontObject} 0 R >> >> /Contents ${contentObject} 0 R >>`,
    )
    pageObjects.push(pageObject)
  }

  objects[1] = `<< /Type /Pages /Kids [${pageObjects.map((object) => `${object} 0 R`).join(' ')}] /Count ${pageObjects.length} >>`

  const header = '%PDF-1.4\n'
  let pdf = header
  const offsets = [0]
  objects.forEach((object, index) => {
    offsets.push(pdf.length)
    pdf += `${index + 1} 0 obj\n${object}\nendobj\n`
  })
  const xrefOffset = pdf.length
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`
  for (const offset of offsets.slice(1)) {
    pdf += `${String(offset).padStart(10, '0')} 00000 n \n`
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`

  return new Blob([pdf], { type: 'application/pdf' })
}

export function downloadTrailPdf(trail: LearningTrail): void {
  const blob = buildPdf(trailToPdfLines(trail))
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = `${
    trail.title
      .toLowerCase()
      .replace(/[^a-z0-9]+/gi, '-')
      .replace(/^-|-$/g, '') || 'trilha'
  }.pdf`
  link.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 0)
}
