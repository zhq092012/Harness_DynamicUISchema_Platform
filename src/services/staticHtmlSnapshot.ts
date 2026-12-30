/** 将当前 Schema 渲染结果导出成自包含的静态画面，不包含业务运行时代码。 */
export interface StaticHtmlSnapshotResult {
  html: string;
  warnings: string[];
}

function escapeText(text: string): string {
  return text.replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] ?? c);
}

export function snapshotSchemaToHtml(root: HTMLElement, title: string): StaticHtmlSnapshotResult {
  const warnings = new Set<string>();
  if (root.querySelector(".maplibregl-canvas")) warnings.add("地图是 WebGL 画面，导出的快照可能为空或缺少瓦片，请打开下载文件检查。");
  const clone = root.cloneNode(true) as HTMLElement;
  const originals = [root, ...root.querySelectorAll<HTMLElement>("*")];
  const copies = [clone, ...clone.querySelectorAll<HTMLElement>("*")];

  originals.forEach((original, index) => {
    const copy = copies[index];
    if (!copy) return;
    const style = getComputedStyle(original);
    let css = "";
    for (const property of style) {
      const value = style.getPropertyValue(property);
      if (/url\(/i.test(value) && !/url\(["']?data:/i.test(value)) warnings.add("页面含外部样式资源，离线打开时可能不可用。");
      css += `${property}:${value}${style.getPropertyPriority(property) ? " !important" : ""};`;
    }
    copy.setAttribute("style", css);
    for (const attr of Array.from(copy.attributes)) if (/^on/i.test(attr.name)) copy.removeAttribute(attr.name);

    if (original instanceof HTMLCanvasElement) {
      const image = document.createElement("img");
      image.setAttribute("style", css);
      image.alt = "图表或画布快照";
      try {
        image.src = original.toDataURL("image/png");
      } catch {
        warnings.add("部分地图或画布因跨域限制无法导出，请检查生成页面。");
        image.alt = "画布无法导出";
      }
      copy.replaceWith(image);
    } else if (original instanceof HTMLInputElement && copy instanceof HTMLInputElement) {
      copy.setAttribute("value", original.value);
      if (original.checked) copy.setAttribute("checked", ""); else copy.removeAttribute("checked");
      copy.disabled = true;
    } else if (original instanceof HTMLTextAreaElement && copy instanceof HTMLTextAreaElement) {
      copy.textContent = original.value;
      copy.disabled = true;
    } else if (copy instanceof HTMLButtonElement || copy instanceof HTMLSelectElement) {
      copy.disabled = true;
    } else if (original instanceof HTMLImageElement && copy instanceof HTMLImageElement && original.currentSrc && !original.currentSrc.startsWith("data:")) {
      copy.src = original.currentSrc;
      warnings.add("页面含外部图片，离线打开时可能不可用。");
    }
    if (copy instanceof HTMLAnchorElement) copy.removeAttribute("href");
    if (["SCRIPT", "IFRAME", "OBJECT", "EMBED"].includes(copy.tagName)) copy.remove();
  });

  const background = getComputedStyle(document.documentElement).getPropertyValue("--color-surface").trim() || "#fff";
  const html = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeText(title)}</title><style>html,body{margin:0;min-height:100%;background:${background}}body{padding:20px;box-sizing:border-box}*,*::before,*::after{box-sizing:border-box}</style></head><body>${clone.outerHTML}</body></html>`;
  return { html, warnings: [...warnings] };
}
