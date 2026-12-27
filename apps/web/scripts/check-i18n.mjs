import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WEB_ROOT = path.resolve(__dirname, '..');
const SRC_ROOT = path.join(WEB_ROOT, 'src');
const LOCALES_ROOT = path.join(SRC_ROOT, 'i18n', 'locales');

const NAMESPACES = ['common', 'public', 'account', 'admin', 'staff', 'booking'];
const DEFAULT_NS = 'common';
const IGNORED_DIRS = new Set(['generated', 'i18n', 'assets']);

/**
 * Loads every JSON dictionary under `src/i18n/locales/<lang>/<ns>.json`.
 * Returns `{ dicts, errors }`.
 */
function loadLocales() {
  const dicts = { vi: {}, en: {} };
  const errors = [];

  for (const lang of ['vi', 'en']) {
    for (const ns of NAMESPACES) {
      const filePath = path.join(LOCALES_ROOT, lang, `${ns}.json`);
      let parsed;
      try {
        parsed = JSON.parse(readFileSync(filePath, 'utf8'));
      } catch (err) {
        errors.push(`${rel(filePath)}: failed to parse JSON (${err.message})`);
        dicts[lang][ns] = {};
        continue;
      }

      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        errors.push(`${rel(filePath)}: expected a flat JSON object`);
        dicts[lang][ns] = {};
        continue;
      }

      for (const [key, value] of Object.entries(parsed)) {
        if (typeof value !== 'string' || value.trim().length === 0) {
          errors.push(`${rel(filePath)}: key "${key}" must map to a non-empty string`);
        }
      }
      dicts[lang][ns] = parsed;
    }
  }

  return { dicts, errors };
}

function rel(filePath) {
  return path.relative(WEB_ROOT, filePath).replaceAll('\\', '/');
}

function walkSourceFiles(dir, out = []) {
  for (const entry of readdirSync(dir)) {
    const full = path.join(dir, entry);
    const stat = statSync(full);
    if (stat.isDirectory()) {
      if (IGNORED_DIRS.has(entry)) continue;
      walkSourceFiles(full, out);
    } else if (entry.endsWith('.ts') || entry.endsWith('.tsx')) {
      out.push(full);
    }
  }
  return out;
}

function getStringLiteral(node) {
  if (!node) return null;
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
    return node.text;
  }
  if (ts.isParenthesizedExpression(node) || ts.isAsExpression(node)) {
    return getStringLiteral(node.expression);
  }
  return null;
}

function extractStringCandidates(node) {
  if (!node) return { values: [], dynamic: true };
  if (ts.isParenthesizedExpression(node) || ts.isAsExpression(node)) {
    return extractStringCandidates(node.expression);
  }
  const literal = getStringLiteral(node);
  if (literal !== null) return { values: [literal], dynamic: false };
  if (ts.isConditionalExpression(node)) {
    const left = extractStringCandidates(node.whenTrue);
    const right = extractStringCandidates(node.whenFalse);
    return {
      values: [...left.values, ...right.values],
      dynamic: left.dynamic || right.dynamic,
    };
  }
  return { values: [], dynamic: true };
}

function hasDynamicBypassComment(sourceFile, node) {
  const fullText = sourceFile.getFullText();
  const start = node.getFullStart();
  const leading = fullText.slice(Math.max(0, start - 200), node.getStart(sourceFile));
  return leading.includes('i18n-dynamic');
}

function readNamespaceArg(node) {
  const single = getStringLiteral(node);
  if (single) return [single];
  if (node && ts.isArrayLiteralExpression(node)) {
    const list = node.elements.map(getStringLiteral).filter(Boolean);
    if (list.length > 0) return list;
  }
  return [DEFAULT_NS];
}

function readTFunctionParamNamespace(param) {
  if (!param.type || !ts.isTypeReferenceNode(param.type)) return null;
  const typeName = param.type.typeName.getText();
  if (typeName !== 'TFunction') return null;
  const firstTypeArg = param.type.typeArguments?.[0];
  if (!firstTypeArg) return [DEFAULT_NS];
  if (ts.isLiteralTypeNode(firstTypeArg)) {
    const lit = getStringLiteral(firstTypeArg.literal);
    return lit ? [lit] : [DEFAULT_NS];
  }
  if (ts.isTupleTypeNode(firstTypeArg)) {
    const list = firstTypeArg.elements
      .map((el) => (ts.isLiteralTypeNode(el) ? getStringLiteral(el.literal) : null))
      .filter(Boolean);
    return list.length > 0 ? list : [DEFAULT_NS];
  }
  return [DEFAULT_NS];
}

function readOptionsObject(node) {
  const result = { ns: null, hasCount: false, context: null };
  if (!node || !ts.isObjectLiteralExpression(node)) return result;

  for (const prop of node.properties) {
    if (ts.isShorthandPropertyAssignment(prop)) {
      const name = prop.name.text;
      if (name === 'count') result.hasCount = true;
    } else if (ts.isPropertyAssignment(prop)) {
      const name =
        ts.isIdentifier(prop.name) || ts.isStringLiteral(prop.name) ? prop.name.text : null;
      if (name === 'count') result.hasCount = true;
      if (name === 'ns') {
        const nsVal = getStringLiteral(prop.initializer);
        if (nsVal) result.ns = nsVal;
      }
      if (name === 'context') {
        const ctxVal = getStringLiteral(prop.initializer);
        if (ctxVal) result.context = ctxVal;
      }
    }
  }
  return result;
}

function extractPlaceholders(str) {
  const found = new Set();
  for (const match of str.matchAll(/\{\{\s*([\w.-]+)\s*\}\}/g)) {
    found.add(match[1]);
  }
  return found;
}

function analyzeFile(filePath) {
  const content = readFileSync(filePath, 'utf8');
  const scriptKind = filePath.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  const sourceFile = ts.createSourceFile(
    filePath,
    content,
    ts.ScriptTarget.Latest,
    true,
    scriptKind,
  );

  const usages = [];
  const errors = [];
  let hasTKeyInFile = false;

  // First quick pass: detect whether the file registers constant labels with `tKey(...)`.
  function scanForTKey(node) {
    if (
      ts.isCallExpression(node) &&
      ts.isIdentifier(node.expression) &&
      node.expression.text === 'tKey'
    ) {
      hasTKeyInFile = true;
    }
    ts.forEachChild(node, scanForTKey);
  }
  scanForTKey(sourceFile);

  function lineOf(node) {
    return sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile)).line + 1;
  }

  function visit(node, scopeNamespaces) {
    let activeNamespaces = scopeNamespaces;

    // Function-level scope: detect `t: TFunction<'ns'>` parameter or `useTranslation('ns')` inside block.
    if (
      ts.isFunctionDeclaration(node) ||
      ts.isFunctionExpression(node) ||
      ts.isArrowFunction(node)
    ) {
      const inherited = [...scopeNamespaces];
      for (const param of node.parameters) {
        const fromType = readTFunctionParamNamespace(param);
        if (fromType) {
          inherited.splice(0, inherited.length, ...fromType);
        }
      }
      if (node.body && ts.isBlock(node.body)) {
        for (const stmt of node.body.statements) {
          if (!ts.isVariableStatement(stmt)) continue;
          for (const decl of stmt.declarationList.declarations) {
            if (
              decl.initializer &&
              ts.isCallExpression(decl.initializer) &&
              ts.isIdentifier(decl.initializer.expression) &&
              decl.initializer.expression.text === 'useTranslation'
            ) {
              const nsList = readNamespaceArg(decl.initializer.arguments[0]);
              inherited.splice(0, inherited.length, ...nsList);
            }
          }
        }
      }
      activeNamespaces = inherited;
    }

    // Extract `tKey('...', 'ns'?)`
    if (
      ts.isCallExpression(node) &&
      ts.isIdentifier(node.expression) &&
      node.expression.text === 'tKey'
    ) {
      const key = getStringLiteral(node.arguments[0]);
      const nsArg = getStringLiteral(node.arguments[1]);
      if (!key) {
        errors.push(`${rel(filePath)}:${lineOf(node)}: tKey() requires a string literal`);
      } else {
        usages.push({
          file: rel(filePath),
          line: lineOf(node),
          key,
          namespaces: nsArg ? [nsArg] : [DEFAULT_NS],
          hasCount: false,
          context: null,
        });
      }
    }

    // Extract `t(...)` or `i18n.t(...)`
    if (ts.isCallExpression(node)) {
      const isDirectT = ts.isIdentifier(node.expression) && node.expression.text === 't';
      const isMemberT =
        ts.isPropertyAccessExpression(node.expression) &&
        node.expression.name.text === 't' &&
        ts.isIdentifier(node.expression.expression) &&
        node.expression.expression.text === 'i18n';

      if ((isDirectT || isMemberT) && node.arguments.length >= 1) {
        const firstArg = node.arguments[0];
        const opts = readOptionsObject(node.arguments[1]);
        const targetNamespaces = opts.ns ? [opts.ns] : activeNamespaces;
        const { values, dynamic } = extractStringCandidates(firstArg);

        for (const key of values) {
          usages.push({
            file: rel(filePath),
            line: lineOf(node),
            key,
            namespaces: targetNamespaces,
            hasCount: opts.hasCount,
            context: opts.context,
          });
        }

        if (dynamic && !hasDynamicBypassComment(sourceFile, node) && !hasTKeyInFile) {
          errors.push(
            `${rel(filePath)}:${lineOf(node)}: dynamic key passed to t() — wrap constant labels with tKey() or mark intentional runtime translation with // i18n-dynamic`,
          );
        }
      }
    }

    // Extract `<Trans i18nKey="..." ns="..." count={...} />`
    if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
      if (ts.isIdentifier(node.tagName) && node.tagName.text === 'Trans') {
        let i18nKey = null;
        let nsAttr = null;
        let hasCount = false;

        for (const attr of node.attributes.properties) {
          if (!ts.isJsxAttribute(attr) || !ts.isIdentifier(attr.name)) continue;
          const attrName = attr.name.text;
          if (attrName === 'i18nKey' && attr.initializer) {
            if (ts.isStringLiteral(attr.initializer)) {
              i18nKey = attr.initializer.text;
            } else if (ts.isJsxExpression(attr.initializer)) {
              i18nKey = getStringLiteral(attr.initializer.expression);
            }
          } else if (attrName === 'ns' && attr.initializer) {
            if (ts.isStringLiteral(attr.initializer)) {
              nsAttr = attr.initializer.text;
            } else if (ts.isJsxExpression(attr.initializer)) {
              nsAttr = getStringLiteral(attr.initializer.expression);
            }
          } else if (attrName === 'count') {
            hasCount = true;
          }
        }

        if (!i18nKey) {
          errors.push(
            `${rel(filePath)}:${lineOf(node)}: <Trans> must specify a static i18nKey prop so translations can be checked`,
          );
        } else {
          usages.push({
            file: rel(filePath),
            line: lineOf(node),
            key: i18nKey,
            namespaces: nsAttr ? [nsAttr] : activeNamespaces,
            hasCount,
            context: null,
          });
        }
      }
    }

    ts.forEachChild(node, (child) => visit(child, activeNamespaces));
  }

  visit(sourceFile, [DEFAULT_NS]);
  return { usages, errors };
}

function lookupTranslation(langDicts, namespaces, candidateKeys) {
  const searchNamespaces = [...new Set([...namespaces, DEFAULT_NS])];
  for (const ns of searchNamespaces) {
    const dict = langDicts[ns];
    if (!dict) continue;
    for (const key of candidateKeys) {
      if (Object.prototype.hasOwnProperty.call(dict, key)) {
        return { ns, key, value: dict[key] };
      }
    }
  }
  return null;
}

function main() {
  const { dicts, errors } = loadLocales();
  // Untranslated text falls back to readable English, so it is reported without failing CI.
  const warnings = [];
  const files = walkSourceFiles(SRC_ROOT);
  const allUsages = [];

  for (const file of files) {
    const result = analyzeFile(file);
    allUsages.push(...result.usages);
    errors.push(...result.errors);
  }

  for (const usage of allUsages) {
    for (const ns of usage.namespaces) {
      if (!NAMESPACES.includes(ns)) {
        errors.push(`${usage.file}:${usage.line}: unknown i18n namespace "${ns}"`);
      }
    }

    const baseKey = usage.context ? `${usage.key}_${usage.context}` : usage.key;
    const viCandidates = usage.hasCount ? [`${baseKey}_other`, baseKey] : [baseKey];
    const viMatch = lookupTranslation(dicts.vi, usage.namespaces, viCandidates);

    if (!viMatch) {
      const expected = usage.hasCount ? `${baseKey}_other` : baseKey;
      warnings.push(
        `${usage.file}:${usage.line}: missing Vietnamese translation for "${expected}" in [${usage.namespaces.join(', ')}]`,
      );
    } else {
      const expectedVars = extractPlaceholders(usage.key);
      const translatedVars = extractPlaceholders(viMatch.value);
      for (const v of expectedVars) {
        if (!translatedVars.has(v)) {
          errors.push(
            `${usage.file}:${usage.line}: Vietnamese translation for "${viMatch.key}" in vi/${viMatch.ns}.json is missing placeholder "{{${v}}}"`,
          );
        }
      }
      for (const v of translatedVars) {
        if (!expectedVars.has(v)) {
          errors.push(
            `${usage.file}:${usage.line}: Vietnamese translation for "${viMatch.key}" in vi/${viMatch.ns}.json has unexpected placeholder "{{${v}}}"`,
          );
        }
      }
    }

    if (usage.hasCount) {
      for (const suffix of ['one', 'other']) {
        const enKey = `${baseKey}_${suffix}`;
        const enMatch = lookupTranslation(dicts.en, usage.namespaces, [enKey]);
        if (!enMatch) {
          errors.push(
            `${usage.file}:${usage.line}: missing English plural translation "${enKey}" in [${usage.namespaces.join(', ')}]`,
          );
        }
      }
    }
  }

  if (warnings.length > 0) {
    console.warn(`i18n check: ${warnings.length} text(s) without a Vietnamese translation:\n`);
    for (const warning of warnings) {
      console.warn(`  - ${warning}`);
    }
  }

  if (errors.length > 0) {
    console.error(`i18n check failed with ${errors.length} error(s):\n`);
    for (const err of errors) {
      console.error(`  - ${err}`);
    }
    process.exit(1);
  }

  console.log(
    `i18n check passed: ${allUsages.length} key usage(s) verified across ${files.length} file(s).`,
  );
}

main();
