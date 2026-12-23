/**
 * Escapes text typed by an admin before it is placed inside a quoted SQL string of the read-only
 * /getDataFormQuery endpoint (search boxes of the list pages). Without it a name such as
 * "D'Souza" broke the search.
 */
export function sqlText(value: any): string {
  return String(value ?? '')
    .replace(/\\/g, '\\\\')
    .replace(/'/g, "\\'")
    .replace(/\u0000/g, '');
}
