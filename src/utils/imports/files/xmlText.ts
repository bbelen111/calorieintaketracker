/**
 * The little XML the importers need, read as text (pure). `DOMParser` would
 * build a tree of every GPS point, and Node has none for the tests.
 */
const ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
};

export const decodeXml = (text: string): string =>
  text
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, (_, raw: string) =>
      raw.replace(/&/g, '&amp;')
    )
    .replace(/&(#x?[\da-f]+|\w+);/gi, (match, entity: string) => {
      if (!entity.startsWith('#')) {
        return ENTITIES[entity] ?? match;
      }
      const code = /^#x/i.test(entity)
        ? Number.parseInt(entity.slice(2), 16)
        : Number.parseInt(entity.slice(1), 10);
      return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : match;
    });

export const getAttribute = (tag: string, name: string): string | null => {
  const match = new RegExp(`(?:^|\\s)${name}=(?:"([^"]*)"|'([^']*)')`).exec(
    tag
  );
  const value = match?.[1] ?? match?.[2];
  return value === undefined ? null : decodeXml(value);
};

export interface XmlElement {
  /** The text between the name and the end of the opening tag. */
  attributes: string;
  body: string;
}

const patterns = new Map<string, RegExp>();

/** Elements with this local name, any namespace prefix; not nested in itself. */
const getPattern = (name: string): RegExp => {
  const known = patterns.get(name);
  if (known) {
    return known;
  }
  const pattern = new RegExp(
    `<(?:[\\w.-]+:)?${name}(\\s[^>]*?)?(?:/>|>([\\s\\S]*?)</(?:[\\w.-]+:)?${name}\\s*>)`,
    'g'
  );
  patterns.set(name, pattern);
  return pattern;
};

export const findElements = (xml: string, name: string): XmlElement[] =>
  Array.from(
    xml.matchAll(getPattern(name)),
    ([, attributes = '', body = '']) => ({
      attributes,
      body,
    })
  );

/** The first such element's text, or `null`. */
export const findText = (xml: string, name: string): string | null => {
  const pattern = getPattern(name);
  pattern.lastIndex = 0;
  const body = pattern.exec(xml)?.[2];
  return body === undefined ? null : decodeXml(body).trim();
};

export const findNumber = (xml: string, name: string): number | null => {
  const text = findText(xml, name);
  const value = Number(text);
  return text && Number.isFinite(value) ? value : null;
};
