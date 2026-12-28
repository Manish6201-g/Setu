/**
 * Converts SQLite-style `?` positional placeholders into PostgreSQL `$1, $2, ...`
 * safely while ignoring `?` characters inside single-quoted string literals.
 */
export function toPgPlaceholders(sql) {
  let out = '';
  let paramIndex = 0;
  let inSingleQuote = false;

  for (let i = 0; i < sql.length; i++) {
    const ch = sql[i];
    if (ch === "'") {
      out += ch;
      if (inSingleQuote && sql[i + 1] === "'") {
        // Escaped single quote inside literal: ''
        out += "'";
        i++;
      } else {
        inSingleQuote = !inSingleQuote;
      }
    } else if (ch === '?' && !inSingleQuote) {
      paramIndex += 1;
      out += `$${paramIndex}`;
    } else {
      out += ch;
    }
  }
  return out;
}
