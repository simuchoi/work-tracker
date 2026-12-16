import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

// The app uses classic scripts. Resolve references by symbol, so local names,
// property keys and comments cannot create spurious dependencies.
const root = new URL('../', import.meta.url);
const html = readFileSync(new URL('index.html', root), 'utf8');
const paths = [...html.matchAll(/<script src="(js\/[^"]+\.js)"><\/script>/g)].map(match => match[1]);
if (!paths.length) throw Error('No application scripts in index.html');
const files = paths.map(path => fileURLToPath(new URL(path, root)));
const program = ts.createProgram(files, { allowJs: true, noLib: true, target: ts.ScriptTarget.ES2022 });
const checker = program.getTypeChecker();
const scripts = files.map((file, index) => ({
  path: paths[index],
  source: program.getSourceFile(file),
  globals: [],
  dependencies: new Set(),
  consumers: new Set()
}));

const declarations = new Map();
for (const script of scripts) {
  for (const statement of script.source.statements) {
    const nodes = ts.isVariableStatement(statement) ? statement.declarationList.declarations : [statement];
    for (const node of nodes) {
      if (!node.name) continue;
      if (!ts.isIdentifier(node.name)) throw Error('Unsupported declaration in ' + script.path);
      const symbol = checker.getSymbolAtLocation(node.name);
      if (!symbol || declarations.has(symbol)) throw Error('Ambiguous global: ' + node.name.text);
      const entry = {
        name: node.name.text, script, node,
        kind: ts.isFunctionDeclaration(node) ? 'function' :
          node.parent.flags & ts.NodeFlags.Const ? 'const' : 'variable',
        usedBy: new Set(),
        line: script.source.getLineAndCharacterOfPosition(node.getStart()).line + 1,
        references: 0
      };
      declarations.set(symbol, entry);
      script.globals.push(entry);
    }
  }
}

for (const script of scripts) {
  function visit(node) {
    if (ts.isIdentifier(node)) {
      const symbol = ts.isShorthandPropertyAssignment(node.parent)
        ? checker.getShorthandAssignmentValueSymbol(node.parent)
        : checker.getSymbolAtLocation(node);
      const entry = declarations.get(symbol);
      if (entry && node !== entry.node.name) {
        entry.references++;
        if (script !== entry.script) {
          entry.usedBy.add(script.path);
          script.dependencies.add(entry.script.path);
          entry.script.consumers.add(script.path);
        }
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(script.source);
}

// A missing static reference is a review candidate, never proof of dead code.
console.log(JSON.stringify(scripts.map(({ path, source, globals, dependencies, consumers }) => ({
  path, lines: source.text.trimEnd().split('\n').length,
  dependencies: [...dependencies].sort(), consumers: [...consumers].sort(),
  globals: globals.map(({ name, line, kind, references, usedBy }) => ({
    name, line, kind, references, usedBy: [...usedBy].sort()
  }))
})), null, 2));
