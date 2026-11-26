export const OUTER_HTML_CAP = 2048;

export type ElementReferenceInput = {
  page?: unknown;
  title?: unknown;
  tag?: unknown;
  id?: unknown;
  classes?: unknown;
  path?: unknown;
  outerHTML?: unknown;
};

export function isCopyElementMessage(
  message: unknown,
): message is ElementReferenceInput & { type: 'copy-element' } {
  if (!message || typeof message !== 'object') {
    return false;
  }
  return (message as { type?: unknown }).type === 'copy-element';
}

/** Plain-text clipboard reference. Null when the message has no tag. */
export function formatElementReference(input: ElementReferenceInput): string | null {
  const tag = oneLine(input.tag, 80);
  if (!tag) {
    return null;
  }
  const page = oneLine(input.page, 2000) || '(unknown)';
  const title = oneLine(input.title, 500) || '(none)';
  const id = oneLine(input.id, 300) || '(none)';
  const classes = oneLine(input.classes, 500) || '(none)';
  const cssPath = oneLine(input.path, 2000) || '(none)';
  const html = clipHtml(input.outerHTML);
  return [
    `page: ${page}`,
    `title: ${title}`,
    `tag: ${tag}`,
    `id: ${id}`,
    `classes: ${classes}`,
    `path: ${cssPath}`,
    'outerHTML:',
    html,
  ].join('\n');
}

function oneLine(value: unknown, max: number): string {
  if (typeof value !== 'string') {
    return '';
  }
  const flat = value.replace(/[\u0000\r\n]+/g, ' ').trim();
  if (flat.length <= max) {
    return flat;
  }
  return `${flat.slice(0, max)}…`;
}

function clipHtml(value: unknown): string {
  if (typeof value !== 'string') {
    return '';
  }
  const clean = value.replace(/\u0000/g, '');
  if (clean.length <= OUTER_HTML_CAP) {
    return clean;
  }
  return `${clean.slice(0, OUTER_HTML_CAP)}…`;
}
