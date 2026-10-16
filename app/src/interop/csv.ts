/** A small CSV reader (RFC 4180): quoted fields with doubled quotes, commas and line breaks inside quotes, CRLF or LF, a leading BOM. */

export interface CsvTable {
  header: string[];
  rows: string[][];
}

/** Throws when the text has more than `maxRows` rows or ends inside a quote; never reads past the end. */
export function parseCsv(text: string, maxRows = 50_000): CsvTable {
  const src = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  let i = 0;
  const endRow = () => {
    row.push(field);
    field = '';
    // A blank line is not a row.
    if (!(row.length === 1 && row[0] === '')) rows.push(row);
    row = [];
    if (rows.length > maxRows + 1) throw new Error(`the file has more than ${maxRows} rows`);
  };
  while (i < src.length) {
    const c = src[i]!;
    if (quoted) {
      if (c === '"') {
        if (src[i + 1] === '"') {
          field += '"';
          i++;
        } else quoted = false;
      } else field += c;
    } else if (c === '"' && field === '') quoted = true;
    else if (c === ',') {
      row.push(field);
      field = '';
    } else if (c === '\n') endRow();
    else if (c === '\r') {
      if (src[i + 1] === '\n') i++;
      endRow();
    } else field += c;
    i++;
  }
  if (quoted) throw new Error('the file ends inside a quoted field');
  if (field !== '' || row.length) endRow();
  const [header = [], ...rest] = rows;
  return { header: header.map((h) => h.trim()), rows: rest };
}
