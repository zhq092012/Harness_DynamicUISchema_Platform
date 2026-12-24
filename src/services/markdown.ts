import MarkdownIt from "markdown-it";

export const markdown = new MarkdownIt({ html: false, linkify: true, breaks: true });

export function renderMarkdown(source: string): { html: string; error: string } {
  try {
    return { html: markdown.render(source), error: "" };
  } catch (error) {
    return { html: "", error: error instanceof Error ? error.message : String(error) };
  }
}
