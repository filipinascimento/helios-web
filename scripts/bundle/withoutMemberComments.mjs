/**
 * A build plugin for the ES files of the package: blanks the comments that
 * stand between the members of a class.
 *
 * The ES files are not minified for white space, because that would remove
 * the `@__PURE__` marks a host's bundler needs to drop what the host does not
 * use. Without it the minifier removes every comment but those in front of a
 * class member, and every public member of the library has one: about a
 * quarter of the interface file was documentation that `src/index.d.ts` and
 * `src/ui/index.d.ts` already carry.
 *
 * A comment is replaced by spaces of the same length, line breaks kept, so no
 * position moves and the source maps stay right. A comment that holds a mark
 * for a bundler (`@__PURE__`, `@__NO_SIDE_EFFECTS__`) or for a licence
 * (`@license`, `@preserve`, `/*!`) is kept.
 */

const COMMENT = /\/\*[\s\S]*?\*\/|\/\/[^\n]*/g;
const KEPT = /@__|@license|@preserve|^\/\*!/;

/**
 * The ranges between the members of every class body of a syntax tree.
 * @param {object} ast - An ESTree program whose nodes have `start` and `end`.
 * @returns {Array<[number, number]>} Half-open ranges of the code, in the order of the tree.
 */
export function classMemberGaps(ast) {
  const gaps = [];
  const visit = (node) => {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) {
      for (const entry of node) visit(entry);
      return;
    }
    if (node.type === 'ClassBody') {
      let from = node.start + 1;
      for (const member of node.body) {
        if (member.start > from) gaps.push([from, member.start]);
        from = member.end;
      }
      if (node.end - 1 > from) gaps.push([from, node.end - 1]);
    }
    for (const key in node) {
      if (key === 'type' || key === 'start' || key === 'end' || key === 'loc') continue;
      const value = node[key];
      if (value && typeof value === 'object') visit(value);
    }
  };
  visit(ast);
  return gaps;
}

/**
 * Blanks the comments inside the given ranges of a code.
 * @param {string} code
 * @param {Array<[number, number]>} gaps - Ranges that hold white space and comments only.
 * @returns {string} A code of the same length.
 */
export function blankComments(code, gaps) {
  if (!gaps.length) return code;
  const pieces = [];
  let at = 0;
  for (const [start, end] of [...gaps].sort((a, b) => a[0] - b[0])) {
    if (start < at) continue;
    pieces.push(code.slice(at, start));
    pieces.push(code.slice(start, end).replace(COMMENT, (comment) => (KEPT.test(comment) ? comment : comment.replace(/[^\n]/g, ' '))));
    at = end;
  }
  pieces.push(code.slice(at));
  return pieces.join('');
}

/**
 * The plugin. It acts on ES output only: the UMD file is minified whole.
 * @returns {import('vite').Plugin}
 */
export function withoutMemberComments() {
  return {
    name: 'helios-without-member-comments',
    apply: 'build',
    renderChunk(code, chunk, options) {
      if (options.format !== 'es') return null;
      const blanked = blankComments(code, classMemberGaps(this.parse(code)));
      // `map: null` says that no position moved.
      return blanked === code ? null : { code: blanked, map: null };
    },
  };
}
