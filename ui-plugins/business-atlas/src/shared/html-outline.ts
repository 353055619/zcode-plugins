/**
 * 从既有 HTML 功能版图里提取目录结构（如官网导航、功能清单页）。
 * 只做字符串扫描，不构建 DOM、不加载资源、不执行脚本。
 *
 * 支持范围：
 * - 嵌套的 <ul>/<ol>/<li>，每项的文字作为功能名，第一个 <a href> 作为页面链接；
 * - <h1>–<h6> 作为分组，其后的列表归入该分组；
 * - 标题 <title> 作为来源名称。
 * 不支持：由脚本渲染的目录、表格、画布或 SVG 绘制的版图。
 */

export interface OutlineNode {
  name: string;
  href: string;
  children: OutlineNode[];
}

export interface Outline {
  title: string;
  roots: OutlineNode[];
  warnings: string[];
}

interface Frame {
  tag: string;
  node: OutlineNode | null;
  raw: string[];
}

const VOID = new Set([
  "area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "param", "source", "track", "wbr",
]);
const LIST = new Set(["ul", "ol"]);
const HEADING = /^h[1-6]$/;
const TAG = /<\/?([a-zA-Z][a-zA-Z0-9:-]*)((?:\s+[^\s=>/]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'>]+))?)*)\s*(\/?)>/g;

const ENTITIES: Record<string, string> = {
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", middot: "·", hellip: "…", mdash: "—", ndash: "–",
};

export function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, body: string) => {
    const key = body.toLowerCase();
    if (key[0] === "#") {
      const code = key[1] === "x" ? parseInt(key.slice(2), 16) : parseInt(key.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : whole;
    }
    return key in ENTITIES ? ENTITIES[key] : whole;
  });
}

const squash = (parts: string[]) => decodeEntities(parts.join("")).replace(/\s+/g, " ").trim();

function attribute(attrs: string, name: string): string {
  const match = attrs.match(new RegExp(`(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'>]+))`, "i"));
  return match ? decodeEntities((match[1] ?? match[2] ?? match[3] ?? "").trim()) : "";
}

export function parseHtmlOutline(html: string): Outline {
  const warnings: string[] = [];
  const roots: OutlineNode[] = [];
  const source = html
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<(script|style|noscript|template)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, "");
  const stack: Frame[] = [{ tag: "#root", node: null, raw: [] }];
  const headings: { level: number; node: OutlineNode }[] = [];
  let title = "";
  let inTitle = false;

  const nearestList = () => {
    for (let i = stack.length - 1; i > 0; i--) if (LIST.has(stack[i].tag)) return i;
    return -1;
  };
  const attach = (node: OutlineNode, parent: OutlineNode[] | OutlineNode) => {
    ("length" in parent ? parent : parent.children).push(node);
  };
  const closeThrough = (index: number) => {
    for (const frame of stack.splice(index)) {
      if (frame.node) frame.node.name = squash(frame.raw);
      if (frame.tag === "title") inTitle = false;
    }
  };

  // 文字只记在最近的「有名字的」元素上，也就是当前列表项或标题。
  const onText = (text: string) => {
    if (!text) return;
    if (inTitle) title += text;
    for (let i = stack.length - 1; i > 0; i--) {
      if (stack[i].node) {
        stack[i].raw.push(text);
        break;
      }
    }
  };

  let cursor = 0;
  TAG.lastIndex = 0;
  for (let match = TAG.exec(source); match; match = TAG.exec(source)) {
    const text = source.slice(cursor, match.index);
    cursor = match.index + match[0].length;
    const [whole, rawName, attrs = "", selfClose = ""] = match;
    const name = rawName.toLowerCase();
    onText(text);
    if (whole[1] === "/") {
      let index = -1;
      for (let i = stack.length - 1; i > 0; i--) {
        if (stack[i].tag === name) {
          index = i;
          break;
        }
      }
      if (index > 0) closeThrough(index);
      continue;
    }
    if (name === "title") inTitle = true;
    if (name === "li") {
      // HTML 允许省略 </li>：遇到新的 li 时，先结束同一列表里尚未关闭的那一项。
      const listAt = nearestList();
      for (let i = stack.length - 1; i > Math.max(listAt, 0); i--) {
        if (stack[i].tag === "li") {
          closeThrough(i);
          break;
        }
      }
    }
    const node =
      name === "li" || HEADING.test(name)
        ? { name: "", href: "", children: [] as OutlineNode[] }
        : null;
    if (node) {
      if (HEADING.test(name)) {
        const level = Number(name[1]);
        while (headings.length && headings[headings.length - 1].level >= level) headings.pop();
        attach(node, headings.length ? headings[headings.length - 1].node : roots);
        headings.push({ level, node });
      } else {
        // 父节点是包住这个列表的那一项（位于最近列表之下）；顶层列表则归入当前标题分组。
        let parent: OutlineNode | null = null;
        for (let i = nearestList() - 1; i > 0; i--) {
          if (stack[i].node) {
            parent = stack[i].node;
            break;
          }
        }
        if (!parent && headings.length) parent = headings[headings.length - 1].node;
        attach(node, parent ?? roots);
      }
    }
    if (name === "a") {
      const href = attribute(attrs, "href");
      for (let i = stack.length - 1; i > 0; i--) {
        const owner = stack[i].node;
        if (owner) {
          if (!owner.href && href && !/^javascript:/i.test(href)) owner.href = href;
          break;
        }
      }
    }
    if (VOID.has(name) || selfClose) continue;
    stack.push({ tag: name, node, raw: [] });
  }
  onText(source.slice(cursor));
  closeThrough(1);
  title = squash([title]);

  const prune = (nodes: OutlineNode[]): OutlineNode[] =>
    nodes
      .map((n) => ({ ...n, name: squash([n.name]), children: prune(n.children) }))
      .filter((n) => n.name || n.children.length);
  const cleaned = prune(roots);
  if (!cleaned.length) warnings.push("没有识别出目录结构：需要嵌套列表（ul/ol/li）或标题分组");
  return { title, roots: cleaned, warnings };
}

export function countOutline(nodes: OutlineNode[]): number {
  return nodes.reduce((sum, n) => sum + 1 + countOutline(n.children), 0);
}
