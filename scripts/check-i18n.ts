/*
 * Checks the translation (`npm run check:i18n`): every Serbian text in `tr`, `key` and `plural` has an
 * English one with the same places to fill in, and no Serbian text on the screen was left without `tr`.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import ts from "typescript";
import { english } from "../src/lib/i18n/en";

const files = (dir: string): string[] =>
  readdirSync(dir).flatMap((f) => (statSync(join(dir, f)).isDirectory() ? files(join(dir, f)) : /(?<!\.d)\.tsx?$/.test(f) ? [join(dir, f)] : []));

/** Whether a call runs while its module loads, before the language is known: only getters and functions called later wait for it. */
function atLoad(n: ts.Node): boolean {
  for (let p = n.parent; p; p = p.parent)
    if (ts.isFunctionLike(p)) {
      let call: ts.Node = p.parent;
      while (ts.isParenthesizedExpression(call)) call = call.parent;
      if (!ts.isCallExpression(call) || /^(use|dynamic|memo|forwardRef)/.test(call.expression.getText())) return false;
    }
  return true;
}

const problems: string[] = [];
const used = new Map<string, string>();
const SERBIAN = /[šđčćžŠĐČĆŽ„]/;

/** Where Serbian text is data or a server's answer, translated where it is shown. */
const DATA =
  /^src\/(db|lib\/(generators|i18n|auth|saveProblem|prices\/(shop|fetchPublic)|viewer3d\/(infer|aims|measure)|sketch\/snap)|app\/global-error|app\/.*actions\.ts|app\/api)/;

for (const file of files("src")) {
  if (file.startsWith("src/lib/i18n/")) continue;
  const source = ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true, file.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const at = (n: ts.Node) => `${file}:${source.getLineAndCharacterOfPosition(n.getStart()).line + 1}`;
  const texts = (n: ts.Node): string[] =>
    ts.isStringLiteralLike(n)
      ? [n.text]
      : ts.isConditionalExpression(n)
        ? [...texts(n.whenTrue), ...texts(n.whenFalse)]
        : ts.isParenthesizedExpression(n)
          ? texts(n.expression)
          : [];
  const visit = (n: ts.Node, translated: boolean): void => {
    let inside = translated;
    if (ts.isCallExpression(n) && ts.isIdentifier(n.expression)) {
      const name = n.expression.text;
      if (name === "tr" || name === "key") {
        const found = n.arguments[0] ? texts(n.arguments[0]) : [];
        found.forEach((t) => used.set(t, at(n)));
        const places = new Set(found.flatMap((t) => [...t.matchAll(/\{(\d)\}/g)].map((m) => m[1]))).size;
        if (found.length === 1 && places !== n.arguments.length - 1) problems.push(`${at(n)}: ${places} places, ${n.arguments.length - 1} values: ${found[0]}`);
        if (name === "tr" && atLoad(n)) problems.push(`${at(n)}: translated once, when the file is loaded: ${found[0]}`);
        n.arguments.forEach((a, i) => visit(a, i === 0 || inside));
        return;
      }
      if (name === "plural") {
        n.arguments.slice(1).forEach((a) => texts(a).forEach((t) => used.set(t, at(n))));
        inside = true;
      }
      if (name === "localName") inside = true;
    }
    if (!inside && !DATA.test(file) && !ts.isImportDeclaration(n)) {
      const text = ts.isStringLiteralLike(n) || ts.isJsxText(n) || ts.isTemplateHead(n) || ts.isTemplateMiddleOrTemplateTail(n) ? n.text : "";
      // A word outside `tr` in the page's text or in a label is suspicious even without a Serbian letter.
      let up = n.parent;
      while (up && (ts.isConditionalExpression(up) || ts.isParenthesizedExpression(up))) up = up.parent;
      if (up && ts.isJsxExpression(up)) up = up.parent;
      const shown =
        ts.isJsxText(n) ||
        (up && ts.isJsxAttribute(up) && /^(title|label|full|short|alt|placeholder|aria-label|pendingLabel|button|hint|note)$/.test(up.name.getText())) ||
        (up && ts.isPropertyAssignment(up) && /^(title|label|message|hint|note|confirmLabel|cancelLabel)$/.test(up.name.getText()));
      const ignored = source.text.split("\n")[source.getLineAndCharacterOfPosition(n.getStart()).line].includes("i18n-ignore");
      if (!ignored && (SERBIAN.test(text) || (shown && /\p{L}{3}/u.test(text) && !text.startsWith("http"))))
        problems.push(`${at(n)}: not translated: ${text.trim().slice(0, 100)}`);
    }
    ts.forEachChild(n, (c) => visit(c, inside));
  };
  visit(source, false);
}

const places = (s: string) => [...new Set([...s.matchAll(/\{\d\}/g)].map((m) => m[0]))].sort().join();
for (const [text, where] of used) if (english.ui[text] === undefined && /\p{L}{2}|„/u.test(text)) problems.push(`${where}: no English text for: ${text}`);
for (const [text, to] of Object.entries(english.ui)) {
  if (places(text) !== places(to)) problems.push(`different places to fill in: ${text} → ${to}`);
  if (SERBIAN.test(to.replace(/Ćaletova|Čelik Soko|Petrović/g, "")) && !/[“”]/.test(to)) problems.push(`Serbian letters in the English text: ${to}`);
}

if (process.argv.includes("--list")) console.log(JSON.stringify([...used]));
else {
  problems.forEach((p) => console.error(p));
  console.log(`${used.size} texts, ${problems.length} problems`);
}
process.exitCode = problems.length ? 1 : 0;
