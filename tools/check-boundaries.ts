import ts from 'typescript';
import { resolve, relative, sep } from 'node:path';
const glob = new Bun.Glob('packages/*/src/**/*.ts');
const failures: string[] = [];
for await (const path of glob.scan('.')) {
  if (path.endsWith('.test.ts')) continue;
  const owner = path.split('/')[1];
  const file = ts.createSourceFile(path, await Bun.file(path).text(), ts.ScriptTarget.Latest, true);
  const inspect = (node: ts.Node): void => {
    const spec =
      ts.isImportDeclaration(node) || ts.isExportDeclaration(node)
        ? node.moduleSpecifier
        : ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword
          ? node.arguments[0]
          : undefined;
    if (spec && ts.isStringLiteral(spec)) {
      const value = spec.text;
      if (value.startsWith('@askgina/'))
        failures.push(`${path}: product-specific dependency ${value}`);
      if (value.startsWith('.')) {
        const target = relative(resolve('packages'), resolve(path, '..', value)).split(sep)[0];
        if (
          ['core', 'omp', 'collectors', 'cli'].includes(target) &&
          target !== owner &&
          !(owner === 'cli' || target === 'core')
        )
          failures.push(`${path}: ${owner} must not import ${target}`);
      }
    }
    ts.forEachChild(node, inspect);
  };
  inspect(file);
}
if (failures.length) throw new Error(failures.join('\n'));
console.log('Package dependency boundaries pass');
