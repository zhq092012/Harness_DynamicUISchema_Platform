/** 从 Agent 回答提取完整 HTML。只接受文档形式，避免把说明文字当成生成成功。 */
export function extractStaticHtml(text: string): string | null {
  const trimmed = text.trim();
  const fenced = trimmed.match(/```(?:html)?\s*\n([\s\S]*?)```/i);
  const candidate = (fenced ? fenced[1] : trimmed).trim();
  if (!/^(?:<!doctype\s+html\s*>\s*)?<html(?:\s|>)/i.test(candidate)) return null;
  if (!/<body(?:\s|>)[\s\S]*<\/body\s*>\s*<\/html\s*>\s*$/i.test(candidate)) return null;
  return candidate;
}

/** 预览在独立沙箱中执行；限制外部网络与表单，下载内容保持原样。 */
export function buildSandboxedHtmlPreview(html: string): string {
  const csp = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data: blob:; style-src 'unsafe-inline'; script-src 'unsafe-inline'; font-src data:; media-src data: blob:; connect-src 'none'; form-action 'none'; base-uri 'none'">`;
  return /<head(?:\s[^>]*)?>/i.test(html)
    ? html.replace(/<head(?:\s[^>]*)?>/i, match => `${match}${csp}`)
    : html.replace(/<html(?:\s[^>]*)?>/i, match => `${match}<head>${csp}</head>`);
}
