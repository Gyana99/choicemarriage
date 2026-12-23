import { Pipe, PipeTransform } from '@angular/core';

/**
 * CMS content (About / Privacy / Terms) is stored either as HTML or as simple
 * Markdown. HTML passes through unchanged; Markdown is converted to basic HTML
 * (headings, bold/italic, links, lists, paragraphs). Output is bound with
 * [innerHTML], so Angular's sanitizer still applies.
 */
@Pipe({ name: 'richText' })
export class RichTextPipe implements PipeTransform {
  transform(value: string | null | undefined): string {
    if (!value) return '';
    if (/<\/?[a-z][\s\S]*>/i.test(value)) return this.cleanHtml(value); // already HTML

    const escape = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const inline = (s: string) =>
      escape(s)
        .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
        .replace(/(^|[^*])\*(?!\s)(.+?)\*(?!\*)/g, '$1<em>$2</em>')
        .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+|\/[^)\s]*)\)/g, '<a href="$2">$1</a>');

    const out: string[] = [];
    let list: 'ul' | 'ol' | null = null;
    let para: string[] = [];
    const flushPara = () => {
      if (para.length) out.push(`<p>${inline(para.join(' '))}</p>`);
      para = [];
    };
    const closeList = () => {
      if (list) out.push(`</${list}>`);
      list = null;
    };

    for (const raw of value.replace(/\r\n?/g, '\n').split('\n')) {
      const line = raw.trim();
      let m: RegExpMatchArray | null;
      if (!line) { flushPara(); closeList(); continue; }
      if ((m = line.match(/^(#{1,6})\s+(.*)$/))) {
        flushPara(); closeList();
        const level = Math.min(Math.max(m[1].length, 2), 4); // keep page <h1> unique
        out.push(`<h${level}>${inline(m[2])}</h${level}>`);
      } else if ((m = line.match(/^[-*+]\s+(.*)$/))) {
        flushPara();
        if (list !== 'ul') { closeList(); out.push('<ul>'); list = 'ul'; }
        out.push(`<li>${inline(m[1])}</li>`);
      } else if ((m = line.match(/^\d+[.)]\s+(.*)$/))) {
        flushPara();
        if (list !== 'ol') { closeList(); out.push('<ol>'); list = 'ol'; }
        out.push(`<li>${inline(m[1])}</li>`);
      } else {
        closeList();
        para.push(line);
      }
    }
    flushPara();
    closeList();
    return out.join('\n');
  }

  /**
   * Rich-editor HTML that still contains pasted Markdown markers
   * (e.g. "<p>## Contact Us</p>", "**Phone**"). Tidy those up.
   */
  private cleanHtml(html: string): string {
    return html
      .replace(/<p>\s*(#{1,6})\s+([\s\S]*?)<\/p>/gi, (_m, hashes: string, text: string) => {
        const level = Math.min(Math.max(hashes.length, 2), 4);
        return `<h${level}>${text}</h${level}>`;
      })
      .replace(/\*\*([\s\S]+?)\*\*/g, '<strong>$1</strong>')
      .replace(/\*\*/g, '')
      .replace(/<p>(\s|&nbsp;|<br\s*\/?>)*<\/p>/gi, '');
  }
}
