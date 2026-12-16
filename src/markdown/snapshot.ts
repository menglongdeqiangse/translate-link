/**
 * 译文快照组装(纯函数,不依赖 vscode,便于单测)。
 *
 * 给定段序列与各可翻译块的状态,组装虚拟译文文档的全文快照:
 * - 结构保护段原样保留;
 * - **双语对照**(默认):已译块输出「原文块 + 空行 + 弱化译文块」,原文保持
 *   原生 Markdown 渲染;标题译文剥掉 # 前缀避免重复大纲,列表/引用译文保留
 *   结构前缀;邻接表格分隔行的块退回纯译文(防止表格渲染被打碎);
 * - **纯译文形态**:已译块只回填译文,行内保护片段(行内代码、图片、链接
 *   URL、粗/斜体标记等)原样插回译文中,只有可翻片段的位置被译文替换;
 * - 翻译中(pending)块保留原文,每行行尾加 loading 转圈标记(样式随快照注入);
 * - 失败(重试后仍失败)块保留原文,每行行尾加 ⚠️ 警告标记。
 * 标记只加在可翻译块行尾——结构保护元素(代码块等)与行内保护片段不加,
 * 用户才能区分「还没翻到」与「不翻」。
 */
import {
  isTableDelimiterLine,
  type InlinePart,
  type LinePart,
  type MdSegment,
} from './segments.js';

/** 预览呈现形态:双语对照(原文+译文)或纯译文。 */
export type PreviewLayout = 'bilingual' | 'translatedOnly';

/** 默认呈现形态:双语对照。 */
export const DEFAULT_PREVIEW_LAYOUT: PreviewLayout = 'bilingual';

/** 形态切换:双语对照 ↔ 纯译文。 */
export function togglePreviewLayout(layout: PreviewLayout): PreviewLayout {
  return layout === 'bilingual' ? 'translatedOnly' : 'bilingual';
}

/**
 * 可翻译块在快照中的呈现状态。
 * - pending:翻译中(含未发起、重试中),原文 + 行尾 loading 标记;
 * - translated:已译,回填译文;
 * - failed:自动重试后仍失败,原文 + 行尾警告标记;保留送翻文本供聚焦补翻重发。
 */
export type BlockState =
  | { readonly state: 'pending' }
  | { readonly state: 'translated'; readonly translated: string }
  | { readonly state: 'failed'; readonly text: string };

/** loading 转圈标记:空 span,样式由快照顶部注入的 <style> 画出。 */
export const LOADING_MARK = '<span class="tl-loading"></span>';

/** 失败警告标记:⚠️ + 主题色着色(结构保护段不加,与 loading 同理)。 */
export const WARNING_MARK = '<span class="tl-warning">⚠️</span>';

/**
 * 双语对照用的译文标记:含零宽空格的 span,每行译文行尾注入。
 * 快照顶部样式用 :has() 选中包含标记的块级容器并弱化译文前景色。
 */
export const TRANSLATION_MARK = '<span class="tl-translation">\u200B</span>';

/**
 * 标记样式:随快照注入文档顶部。spinner 用主题色变量
 * --vscode-progressBar-background 画 CSS 边框(透明底 + 两条边着色 + 圆角 + 旋转)。
 */
const MARK_STYLE = `<style>
.tl-loading {
  display: inline-block;
  width: 0.75em;
  height: 0.75em;
  box-sizing: border-box;
  border: 0.1em solid transparent;
  border-top-color: var(--vscode-progressBar-background, #3794ff);
  border-left-color: var(--vscode-progressBar-background, #3794ff);
  border-radius: 50%;
  animation: tl-spin 0.8s linear infinite;
  vertical-align: -0.05em;
  margin-left: 0.35em;
}
@keyframes tl-spin {
  to {
    transform: rotate(360deg);
  }
}
.tl-warning {
  margin-left: 0.35em;
  color: var(--vscode-editorWarning-foreground, #f7c14c);
}
p:has(.tl-translation),
li:has(.tl-translation),
blockquote:has(.tl-translation),
td:has(.tl-translation),
th:has(.tl-translation) {
  color: var(--vscode-descriptionForeground, #8b949e);
}
</style>`;

/**
 * 组装快照。blocks 键为段在 segments 中的索引;无记录的可翻译块(如全空白,不送翻)原样保留。
 * layout 为呈现形态:双语对照时已译块按「原文块 + 译文块」上下对照,纯译文时只回填译文。
 */
export function buildSnapshot(
  segments: readonly MdSegment[],
  blocks: ReadonlyMap<number, BlockState>,
  layout: PreviewLayout = DEFAULT_PREVIEW_LAYOUT,
): string {
  const parts: string[] = [];
  let needsStyle = false;
  segments.forEach((segment, index) => {
    if (segment.kind === 'protected') {
      parts.push(segment.text);
      return;
    }
    const block = blocks.get(index);
    if (block === undefined) {
      // 无状态(不送翻的块):原文,无标记
      parts.push(joinOriginal(segment.lines));
    } else if (block.state === 'translated') {
      if (layout === 'bilingual' && !isTableAdjacent(segments, index)) {
        // 双语对照:原文块原样渲染 + 空行 + 弱化译文块(空行防止相邻列表被合并)
        needsStyle = true;
        parts.push(joinOriginal(segment.lines));
        parts.push('');
        parts.push(joinTranslated(segment.lines, block.translated, true, TRANSLATION_MARK));
      } else {
        // 纯译文形态,或双语下的表格邻接块(对照豁免):只回填译文
        parts.push(joinTranslated(segment.lines, block.translated));
      }
    } else {
      // pending:原文 + 行尾 loading;failed:原文 + 行尾警告。均为逐行行尾
      needsStyle = true;
      parts.push(joinOriginal(segment.lines, block.state === 'pending' ? LOADING_MARK : WARNING_MARK));
    }
  });
  // 样式随快照注入;无任何标记时快照保持纯净(纯译文/未翻译无杂质)
  if (needsStyle) {
    parts.unshift(MARK_STYLE);
  }
  return parts.join('\n');
}

/**
 * 表格邻接判定:可翻译块的前一段或后一段是表格分隔行(protected)时,
 * 该块属于表格(表头或内容行),双语上下对照会打碎表格渲染 -> 对照豁免。
 */
function isTableAdjacent(segments: readonly MdSegment[], index: number): boolean {
  return isTableDelimiterSegment(segments[index - 1]) || isTableDelimiterSegment(segments[index + 1]);
}

function isTableDelimiterSegment(segment: MdSegment | undefined): boolean {
  // 表格分隔行在段序列中是独立的单行保护段;多行保护段(围栏代码块、数学块、
  // front matter)即使内含 | --- | 也不是表格分隔行
  return segment?.kind === 'protected' && isTableDelimiterLine(segment.text);
}

/** 未翻/失败块:逐行前缀 + 行内片段(可选行尾标记)原样拼回。 */
function joinOriginal(lines: readonly LinePart[], mark = ''): string {
  return lines.map((l) => joinLine(l) + mark).join('\n');
}

/** 已翻块:译文回填(可选剥标题前缀与注入每行译文标记)。 */
function joinTranslated(
  lines: readonly LinePart[],
  translated: string,
  stripHeading = false,
  mark = '',
): string {
  const prefixOf = (prefix: string): string =>
    stripHeading ? stripHeadingPrefix(prefix) : prefix;
  const translatedLines = translated.split('\n');
  if (!hasInlineProtection(lines)) {
    // 无行内保护:每行恰好一个可翻片段(= 整行内容),按行回填
    if (translatedLines.length === lines.length) {
      // 常规路径:译文行数与块内行数一致,逐行回填各自的结构前缀
      return translatedLines.map((t, i) => prefixOf(lines[i].prefix) + t + mark).join('\n');
    }
    // LLM 译文行数不守恒:按块内首个非空前缀重建,保持列表/引用等块级结构可读
    const dominant = lines.find((l) => l.prefix.trim().length > 0)?.prefix ?? '';
    const rebuilt = prefixOf(dominant);
    return translatedLines.map((t) => rebuilt + t + mark).join('\n');
  }
  // 行内保护:译文行按序分配给可翻片段;不守恒时贪心分配(见 allocateTranslations)
  const flat = lines.flatMap((l) => l.parts);
  const count = flat.filter((p) => p.translatable).length;
  const assigned = allocateTranslations(translatedLines, count);
  let cursor = 0;
  return lines
    .map((line) => {
      const text = line.parts
        .map((p) => {
          if (!p.translatable) {
            return p.text;
          }
          const t = assigned[cursor];
          cursor += 1;
          return t === undefined ? p.text : fitSpacing(p.text, t);
        })
        .join('');
      return prefixOf(line.prefix) + text + mark;
    })
    .join('\n');
}

/** 标题前缀(## 等)在双语译文里剥掉:译文以普通段落呈现,避免重复标题层级/大纲。 */
function stripHeadingPrefix(prefix: string): string {
  return /^\s*#{1,6}\s+$/.test(prefix) ? '' : prefix;
}

/**
 * 译文片段的排版保真:LLM 译文行通常不带原文片段的首尾空白,直接回填会与
 * 相邻的保护片段粘连(如 `使用`code`命令`)。原片段以空白开头/结尾而译文
 * 没有时补回该空白;只增不减,不破坏译文自带的空白。
 */
function fitSpacing(original: string, translated: string): string {
  let out = translated;
  const lead = /^\s*/.exec(original)?.[0] ?? '';
  if (lead !== '' && !/^\s/.test(out)) {
    out = lead + out;
  }
  const trail = /\s*$/.exec(original)?.[0] ?? '';
  if (trail !== '' && !/\s$/.test(out)) {
    out += trail;
  }
  return out;
}

/** 行内是否存在非空白的结构保护片段。 */
function hasInlineProtection(lines: readonly LinePart[]): boolean {
  return lines.some((l) => l.parts.some(isProtectedPart));
}

function isProtectedPart(part: InlinePart): boolean {
  return !part.translatable && part.text.trim().length > 0;
}

/**
 * 译文行分配给块内 count 个可翻片段:
 * - 行数相等:逐片段精确对应;
 * - 行数更多:前 count-1 片段各一行,末片段吸收余下全部行(不丢译文);
 * - 行数更少:前面的片段依次得译文,耗尽后保留原文(不丢已翻内容)。
 */
function allocateTranslations(translatedLines: readonly string[], count: number): Array<string | undefined> {
  if (count === 0) {
    return [];
  }
  if (translatedLines.length === count) {
    return [...translatedLines];
  }
  if (translatedLines.length > count) {
    const head = translatedLines.slice(0, count - 1);
    const tail = translatedLines.slice(count - 1).join('\n');
    return [...head, tail];
  }
  return [...translatedLines, ...new Array<undefined>(count - translatedLines.length).fill(undefined)];
}

/** 拼一行:前缀 + 片段文本。 */
function joinLine(line: LinePart): string {
  return line.prefix + line.parts.map((p) => p.text).join('');
}
