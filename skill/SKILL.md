---
name: qld-html-report
description: >-
  Writes HTML reports so they open in the Browser Bar Button panel, with local
  file links relative to the HTML file. Use when building or editing an HTML
  report for lawyers, a dark HTML report, when the user asks for a PDF of that
  report, or a link from that report to a skill, note, letter, another HTML
  page, or a PDF.
---

HTML reports open in the Browser Bar Button panel.

Links to local files must be **relative** to the HTML file (`skills/name/SKILL.md`, `notes/letter.txt`, `pack/other.html`, `scan.pdf`). Do not use `cursor://`, `vscode://`, or `file://`.

`.md` opens in the editor on Preview, with the Markdown source switch. `.txt` opens in the editor. `.html` opens in its own panel tab, and the page that contained the link stays open. `.pdf` opens in a new editor tab; the HTML panel stays open.

## PDF of the report

The editor tab toolbar has Print and PDF for the HTML panel, a Markdown file, and a text file: Print opens the system print dialog, and PDF saves a `.pdf` with the same base name in the same folder. When that PDF button is not available, still export with the chromium command below.

When the user asks for a PDF of the HTML report, export that PDF from this HTML file. The HTML is already the readable report, with the same relative links as above.

Use headless Chromium, Chrome, or Brave. No header or footer (no file path, title, URL, or date):

```bash
chromium --headless=new --disable-gpu \
  --no-pdf-header-footer \
  --print-to-pdf="/absolute/path/output.pdf" \
  "file:///absolute/path/report.html"
```

If `--no-pdf-header-footer` is unavailable on that binary, use DevTools Protocol `Page.printToPDF` with `displayHeaderFooter: false`, `printBackground: true`, and A4 paper (`paperWidth` 8.27 in, `paperHeight` 11.69 in).

Do not use the browser Print dialog with its default headers. Tell the user the PDF path. Leave the HTML file as the source.
