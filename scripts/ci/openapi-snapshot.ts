import { writeFileSync } from 'node:fs';
import { app, openApiDocumentConfig } from '../../apps/api/src/app';

const document = app.getOpenAPI31Document(openApiDocumentConfig);
const output = new URL('../../apps/api/openapi.snapshot.json', import.meta.url);

writeFileSync(output, `${JSON.stringify(document, null, 2)}\n`);
console.log(`Wrote ${output.pathname}`);
