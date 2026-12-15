/**
 * Markdown 源文件判定(纯函数,不依赖 vscode,便于离线单测)。
 *
 * 背景(#13):Claude 相关扩展会把技能类 .md 文件注册为独立的「skill」语言,
 * 内容仍是 Markdown 但语言 ID 不是 markdown——按语言 ID 判断会让标题栏按钮、
 * 命令兜底、编辑跟随全部失配。因此判定改为「扩展名优先,语言 ID 兜底」:
 * - `.md` 后缀(不区分大小写)直接命中,不论语言 ID;
 * - languageId === 'markdown' 兜底,覆盖无后缀的 untitled Markdown。
 */

/** 纯函数:该文件(路径 + 语言 ID)是否应视为可翻译的 Markdown 源文档。 */
export function isMarkdownSource(path: string, languageId?: string): boolean {
  if (languageId === 'markdown') {
    return true;
  }
  return path.toLowerCase().endsWith('.md');
}
