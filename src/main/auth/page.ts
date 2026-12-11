/** The browser tab after the login redirect: a plain black page, text in the app's language. */
export function loginPage(lang: string, text: string): string {
  const escaped = text.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`)
  return (
    `<!doctype html><html lang="${lang}"><meta charset="utf-8"><title>LUNA Desktop</title>` +
    `<body style="background:#000;color:#f7a13a;font:600 1.5rem/1.4 sans-serif;` +
    `text-transform:uppercase;display:grid;place-items:center;height:90vh;margin:0">` +
    `<p>${escaped}</p></body></html>`
  )
}
