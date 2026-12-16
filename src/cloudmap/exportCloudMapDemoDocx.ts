import { AlignmentType, Document, HeadingLevel, Packer, Paragraph, Table, TableCell, TableRow, TextRun, WidthType } from "docx";
import type { ReportDocument } from "@/schema/reportSchema";

export async function packCloudMapDemoDocx(report: ReportDocument): Promise<Blob> {
  const paragraph = (text: string, heading?: (typeof HeadingLevel)[keyof typeof HeadingLevel]) =>
    new Paragraph({ text, heading, spacing: { after: 105 } });
  return Packer.toBlob(new Document({
    title: report.metadata.title,
    subject: report.metadata.subject,
    creator: report.metadata.author,
    styles: { default: { document: { run: { font: { ascii: "Calibri", eastAsia: "Microsoft YaHei" }, size: 21 } } } },
    sections: [{
      properties: { page: { margin: { top: 1150, bottom: 1150, left: 1250, right: 1250 } } },
      children: [
        paragraph(report.metadata.title, HeadingLevel.TITLE),
        paragraph([report.metadata.subtitle, report.metadata.reportNo].filter(Boolean).join(" · ")),
        ...(report.summary ? [
          paragraph(report.summary.title ?? "摘要", HeadingLevel.HEADING_1),
          ...[report.summary.content, ...(report.summary.keyFindings ?? []), report.summary.conclusion]
            .filter((value): value is string => Boolean(value)).map((value) => paragraph(value)),
        ] : []),
        ...report.sections.flatMap((section) => [
          paragraph(section.title, HeadingLevel.HEADING_1),
          ...(section.description ? [paragraph(section.description)] : []),
          ...section.blocks.flatMap((block): (Paragraph | Table)[] => {
            if (block.type === "paragraph") return [paragraph(block.content)];
            if (block.type !== "table") throw new Error(`文书导出遇到不支持的内容块：${block.type}`);
            return [
              new Paragraph({ alignment: AlignmentType.LEFT, keepNext: true,
                children: [new TextRun({ text: block.caption, bold: true })] }),
              new Table({
                width: { size: 100, type: WidthType.PERCENTAGE },
                rows: [block.headers, ...block.rows].map((cells, index) => new TableRow({
                  tableHeader: index === 0, cantSplit: true,
                  children: cells.map((text) => new TableCell({
                    margins: { top: 75, left: 100, right: 100, bottom: 75 },
                    shading: index === 0 ? { fill: "E5EDF7" } : undefined,
                    children: [new Paragraph({ children: [new TextRun({ text, bold: index === 0 })] })],
                  })),
                })),
              }),
            ];
          }),
        ]),
      ],
    }],
  }));
}

export async function downloadCloudMapDemoDocx(report: ReportDocument): Promise<void> {
  const blob = await packCloudMapDemoDocx(report);
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `${report.metadata.title}_${report.metadata.id}.docx`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}
