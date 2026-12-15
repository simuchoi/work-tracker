import { generate, parse, walk } from 'css-tree';

const colorFunctions = new Set([
  'rgb', 'rgba', 'hsl', 'hsla', 'hwb', 'lab', 'lch', 'oklab', 'oklch', 'color'
]);

// Compare complete declaration lists only within the same enclosing rules.
// Matching styles can serve independent components, so report them for review.
function inspectBlocks(tree, file, report, blocks) {
  const scope = [];
  walk(tree, {
    enter(node) {
      if (node.type === 'Atrule') {
        scope.push([node.name, node.prelude && generate(node.prelude)]);
      }
      if (node.type !== 'Rule') return;
      const declarations = [];
      for (const child of node.block.children) {
        if (child.type !== 'Declaration') continue;
        const value = generate(child);
        if (declarations.at(-1) === value) {
          report(child.loc.start.line, `Repeated declaration of ${child.property}`);
        }
        declarations.push(value);
      }
      if (declarations.length > 1 && declarations.length === node.block.children.size) {
        const key = JSON.stringify([scope, declarations]);
        if (!blocks.has(key)) blocks.set(key, []);
        blocks.get(key).push(`${file}:${node.loc.start.line}`);
      }
      scope.push(generate(node.prelude));
    },
    leave(node) {
      if (node.type === 'Atrule' || node.type === 'Rule') scope.pop();
    }
  });
}

// Paths are relative to css/. A definition can appear after its consumer.
// This checks names across stylesheets, not the cascade of a particular element.
export function auditStyles(sources) {
  const definitions = new Set();
  const references = [];
  const problems = [];
  const ids = new Map();
  const blocks = new Map();
  let rules = 0;
  let declarations = 0;
  let important = 0;

  for (const [file, source] of sources) {
    const report = (line, message) => problems.push(`css/${file}:${line} ${message}`);
    const tree = parse(source, {
      positions: true,
      parseCustomProperty: true,
      onParseError: error => report(error.line, error.message)
    });

    inspectBlocks(tree, file, report, blocks);
    walk(tree, function (node) {
      if (node.type === 'Rule') rules++;
      const line = node.loc?.start.line;
      if (node.type === 'Atrule' && node.name.toLowerCase() === 'import') {
        report(line, 'Use a stylesheet link in index.html so the offline build includes this file');
      }
      if (node.type === 'IdSelector') {
        ids.set(node.name, (ids.get(node.name) ?? 0) + 1);
        report(line, `Use a component class instead of #${node.name}`);
      }
      if (node.type === 'Declaration') {
        declarations++;
        if (node.property.startsWith('--')) definitions.add(node.property);
        const value = node.value.children?.first;
        if (!file.startsWith('theme/') && node.property === 'font-size' &&
            value?.type === 'Dimension' && value.unit.toLowerCase() === 'px') {
          report(line, 'Use a typography token for a fixed font size');
        }
        if (node.important) {
          important++;
          const hidden = file === 'base/document.css' && this.rule &&
            generate(this.rule.prelude) === '[hidden]' && node.property === 'display' &&
            generate(node.value) === 'none';
          if (!hidden) report(line, 'Unexpected !important');
        }
      }
      if (node.type === 'Function' && node.name.toLowerCase() === 'var') {
        const name = node.children.first?.name;
        const fallback = node.children.some(child => child.type === 'Operator' && child.value === ',');
        if (!name?.startsWith('--')) report(line, 'Invalid var() reference');
        else if (!fallback) references.push({ name, file, line });
      }
      if (!file.startsWith('theme/') && this.declaration &&
          (node.type === 'Hash' || (node.type === 'Function' && colorFunctions.has(node.name.toLowerCase())))) {
        report(line, 'Use a theme variable for this color');
      }
    });
  }

  for (const { name, file, line } of references) {
    if (!definitions.has(name)) problems.push(`css/${file}:${line} Undefined ${name} without fallback`);
  }
  const repeatedBlocks = [...blocks.values()].filter(locations => locations.length > 1);
  return { problems, ids, important, variables: definitions.size, rules, declarations, repeatedBlocks };
}
