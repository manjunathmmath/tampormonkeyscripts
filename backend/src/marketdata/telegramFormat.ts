/** Plain message text as Telegram HTML: the title, section headings and the line naming each plan are bold. */
export function telegramHtml(text: string): string {
  return text.slice(0, 3600).split('\n').map((line, i) => {
    const safe = line.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    return safe && (i === 0 || safe.endsWith(':') || /^(🟢|🔴|⚠️|🎯|✅|❌)/u.test(safe)) ? `<b>${safe}</b>` : safe;
  }).join('\n');
}
