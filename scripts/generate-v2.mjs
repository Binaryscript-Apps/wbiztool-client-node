// Generate the API v2 core of wbiztool-client from WbizTool's OpenAPI document.
//
//   node scripts/generate-v2.mjs [path-or-url]   (default https://wbiztool.com/openapi-v2.json)
//
// Writes src/v2/operations.js (one method per operation, named after its operationId) and types/v2.d.ts (an
// interface per schema and the client's method signatures). Both say "generated" at the top: change this script,
// not them. The transport, errors, retries, pages and webhook checks are hand-written (client.js, errors.js, webhooks.js).
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DEFAULT_SOURCE = 'https://wbiztool.com/openapi-v2.json';
const METHODS = ['get', 'post', 'put', 'patch', 'delete'];

async function load(source) {
  if (source.startsWith('http')) return (await fetch(source)).json();
  return JSON.parse(await readFile(source, 'utf8'));
}

const refName = (ref) => ref.split('/').pop();
const resolve = (spec, schema) => {
  while (schema && schema.$ref) schema = spec.components.schemas[refName(schema.$ref)];
  return schema || {};
};
const parameter = (spec, item) => (item.$ref ? spec.components.parameters[refName(item.$ref)] : item);
const oneLine = (text) => String(text || '').split(/\s+/).join(' ').trim();
const camel = (name) => name.replace(/[-_](\w)/g, (_, c) => c.toUpperCase());

function tsType(schema) {
  if (!schema) return 'unknown';
  if (schema.$ref) return refName(schema.$ref);
  for (const key of ['oneOf', 'anyOf']) {
    if (schema[key]) return [...new Set(schema[key].map(tsType))].join(' | ');
  }
  if (schema.enum) return schema.enum.map((v) => (v === null ? 'null' : JSON.stringify(v))).join(' | ');
  let kind = schema.type;
  let nullable = false;
  if (Array.isArray(kind)) {
    nullable = kind.includes('null');
    kind = kind.find((k) => k !== 'null');
  }
  let base;
  if (kind === 'string') base = schema.format === 'binary' ? 'Blob | Buffer' : 'string';
  else if (kind === 'integer' || kind === 'number') base = 'number';
  else if (kind === 'boolean') base = 'boolean';
  else if (kind === 'null') base = 'null';
  else if (kind === 'array') base = `Array<${tsType(schema.items)}>`;
  else if (schema.properties) base = inlineObject(schema);
  else base = 'Record<string, unknown>';
  return nullable && base !== 'null' ? `${base} | null` : base;
}

function inlineObject(schema) {
  const required = new Set(schema.required || []);
  const fields = Object.entries(schema.properties || {}).map(
    ([name, prop]) => `${JSON.stringify(name)}${required.has(name) ? '' : '?'}: ${tsType(prop)}`);
  return `{ ${fields.join('; ')} }`;
}

function operations(spec) {
  const out = [];
  for (const [route, item] of Object.entries(spec.paths)) {
    for (const method of METHODS) {
      const op = item[method];
      if (!op) continue;
      const pathParams = [...route.matchAll(/{(\w+)}/g)].map((m) => m[1]);
      const query = [];
      let idempotent = false;
      for (const raw of op.parameters || []) {
        const p = parameter(spec, raw);
        if (p.in === 'query') query.push(p);
        if (p.in === 'header' && p.name === 'Idempotency-Key') idempotent = true;
      }
      const content = (op.requestBody || {}).content || {};
      const multipart = Boolean(content['multipart/form-data']);
      const bodySchema = (content['application/json'] || content['multipart/form-data'] || {}).schema;
      const answers = Object.keys(op.responses).filter((c) => c.startsWith('2'))
        .sort((a, b) => (a === '200') - (b === '200') || a.localeCompare(b))
        .map((c) => (((op.responses[c].content || {})['application/json'] || {}).schema))
        .map((s) => (s && s.$ref ? refName(s.$ref) : 'Record<string, unknown>'));
      out.push({ name: camel(op.operationId), method: method.toUpperCase(), route, pathParams, query, idempotent,
        multipart, bodySchema, bodyRequired: Boolean((op.requestBody || {}).required),
        answer: [...new Set(answers)].join(' | ') || 'void', summary: oneLine(op.summary || op.description) });
    }
  }
  return out;
}

function writeJs(ops, header) {
  const lines = [header, "'use strict';", '', '// One method per API v2 operation; the transport is WbizTool#_request (client.js).',
    '// Every method takes its path ids, then one object: the body fields, the query filters and idempotencyKey.', '',
    'module.exports = {'];
  for (const op of ops) {
    const args = [...op.pathParams, 'options = {}'];
    const url = op.pathParams.length
      ? '`' + op.route.replace(/{(\w+)}/g, (_, p) => '${encodeURIComponent(' + p + ')}') + '`'
      : `'${op.route}'`;
    const queryNames = op.query.map((q) => q.name);
    lines.push(`  /** ${op.summary} (${op.method} ${op.route}) */`);
    lines.push(`  ${op.name}(${args.join(', ')}) {`);
    lines.push(`    return this._request('${op.method}', ${url}, options, ${JSON.stringify({ query: queryNames, idempotent: op.idempotent, body: Boolean(op.bodySchema), multipart: op.multipart })});`);
    lines.push('  },');
  }
  lines.push('};');
  return lines.join('\n') + '\n';
}

function writeTypes(spec, ops, header) {
  const lines = [header, '/// <reference types="node" />', '// Types of WbizTool API v2 objects and the client\'s methods.', ''];
  for (const [name, schema] of Object.entries(spec.components.schemas).sort()) {
    if (schema.description) lines.push(`/** ${oneLine(schema.description).replace(/\*\//g, '* /')} */`);
    if (schema.type === 'object' && schema.properties) {
      const required = new Set(schema.required || []);
      lines.push(`export interface ${name} {`);
      for (const [prop, propSchema] of Object.entries(schema.properties)) {
        if (propSchema.description) lines.push(`  /** ${oneLine(propSchema.description).replace(/\*\//g, '* /')} */`);
        lines.push(`  ${JSON.stringify(prop)}${required.has(prop) ? '' : '?'}: ${tsType(propSchema)};`);
      }
      lines.push('}', '');
    } else {
      lines.push(`export type ${name} = ${tsType(schema)};`, '');
    }
  }
  lines.push('export interface RequestOptions {', '  /** POST only: your own key; by default a new one per call, kept across retries. */',
    '  idempotencyKey?: string;', '}', '');
  lines.push('export interface Operations {');
  for (const op of ops) {
    const body = op.bodySchema ? (op.bodySchema.$ref ? refName(op.bodySchema.$ref) : tsType(resolve(spec, op.bodySchema))) : null;
    const query = op.query.length ? `{ ${op.query.map((q) => `${JSON.stringify(q.name)}?: ${tsType(q.schema)}`).join('; ')} }` : null;
    const parts = [body, query, op.idempotent ? 'RequestOptions' : null].filter(Boolean);
    const optional = !op.bodyRequired;
    const params = [...op.pathParams.map((p) => `${p}: string | number`),
      parts.length ? `options${optional ? '?' : ''}: ${parts.join(' & ')}` : null].filter(Boolean);
    lines.push(`  /** ${op.summary} (${op.method} ${op.route}) */`);
    lines.push(`  ${op.name}(${params.join(', ')}): Promise<${op.answer}>;`);
  }
  lines.push('}');
  return lines.join('\n') + '\n';
}

const source = process.argv[2] || DEFAULT_SOURCE;
const spec = await load(source);
const label = source.startsWith('http') ? source : `${DEFAULT_SOURCE} (a saved copy)`;
const header = `// Generated by scripts/generate-v2.mjs from ${label} (API ${spec.info.version}). Do not edit by hand.`;
const ops = operations(spec);
await mkdir(path.join(ROOT, 'src', 'v2'), { recursive: true });
await mkdir(path.join(ROOT, 'types'), { recursive: true });
await writeFile(path.join(ROOT, 'src', 'v2', 'operations.js'), writeJs(ops, header));
await writeFile(path.join(ROOT, 'types', 'v2.d.ts'), writeTypes(spec, ops, header));
console.log(`generated from ${label}: ${Object.keys(spec.components.schemas).length} types, ${ops.length} operations`);
