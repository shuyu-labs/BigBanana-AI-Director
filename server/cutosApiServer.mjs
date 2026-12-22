import { createCutOSApp } from './cutosApiCore.mjs';

const port = Number.parseInt(process.env.CUTOS_API_PORT || '8789', 10);
const app = createCutOSApp();

app.listen(port, '0.0.0.0', () => {
  console.log(`[cutos-api] listening on :${port}`);
});
