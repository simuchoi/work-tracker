import { generate, parse, walk } from 'css-tree';

const colorFunctions = new Set([
  'rgb', 'rgba', 'hsl', 'hsla', 'hwb', 'lab', 'lch', 'oklab', 'oklch', 'color'
]);

// Paths are relative to css/. A definition can appear after its consumer.
// This checks names across stylesheets, not the cascade of a particular element.
export function auditStyles(sources) {
  const definitions = new Set();
  const references = [];
  const problems = [];
  const ids = new Map();
  let important = 0;

  for (const [file, source] of sources) {
    const report = (line, message) => problems.push(`css/${file}:${line} ${message}`);
    const tree = parse(source, {
      positions: true,
      parseCustomProperty: true,
      onParseError: error => report(error.line, error.message)
    });

    walk(tree, function (node) {
      const line = node.loc?.start.line;
      if (node.type === 'Atrule' && node.name.toLowerCase() === 'import') {
        report(line, 'Use a stylesheet link in index.html so the offline build includes this file');
      }
      if (node.type === 'IdSelector') {
        ids.set(node.name, (ids.get(node.name) ?? 0) + 1);
        if (file.startsWith('history/') || file.startsWith('settings/')) {
          report(line, `Use a component class instead of #${node.name}`);
        }
      }
      if (node.type === 'Declaration') {
        if (node.property.startsWith('--')) definitions.add(node.property);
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
  return { problems, ids, important, variables: definitions.size };
}
