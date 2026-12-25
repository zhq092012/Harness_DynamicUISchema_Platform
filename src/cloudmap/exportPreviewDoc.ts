/** 把报告预览的已渲染内容保存为 Word 可打开的 HTML 文档。 */
export function buildPreviewDocHtml(previewHtml: string): string {
  return `\uFEFF<!DOCTYPE html><html><head><meta charset="utf-8"><style>
    @page { size: A4; margin: 2cm; }
    body { font-family: "Microsoft YaHei", sans-serif; color: #222; font-size: 10.5pt; line-height: 1.6; }
    h1 { font-size: 20pt; } h2 { font-size: 15pt; } h3 { font-size: 12pt; }
    h1, h2, h3, h4 { page-break-after: avoid; }
    table { width: 100%; border-collapse: collapse; table-layout: fixed; margin: 8pt 0; }
    thead { display: table-header-group; }
    thead tr { mso-table-header: yes; }
    tr { page-break-inside: avoid; }
    th, td { border: 1px solid #888; padding: 4pt; vertical-align: top; overflow-wrap: anywhere; }
    th { background: #e8eff4; }
    caption { text-align: left; font-weight: bold; }
    blockquote { border-left: 3px solid #888; margin-left: 0; padding-left: 10pt; }
    pre { white-space: pre-wrap; }
    img { max-width: 100%; }
  </style></head><body>${previewHtml}</body></html>`;
}

export function downloadPreviewDoc(preview: HTMLElement, title: string): void {
  const html = buildPreviewDocHtml(preview.outerHTML);
  const blob = new Blob([html], { type: "application/msword;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `${title.replace(/[\\/:*?"<>|]/g, "_") || "报告"}.doc`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}
