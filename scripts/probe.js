#!/usr/bin/env node
/**
 * Agsoft live connectivity probe (read-only).
 * Signs one request with the V5 scheme from .env and prints the provider's answer.
 * Never prints credentials, signatures or the secret key.
 *
 * Usage: npm run probe        (or: node scripts/probe.js)
 */
import { loadEnv } from '../server/env.js';
loadEnv();
import * as agsoft from '../provider/agsoft.js';

const cfg = agsoft.getConfig();
console.log('Agsoft live probe');
console.log('  merchant      :', cfg.merchantName);
console.log('  merchant code :', agsoft.maskMerchantCode(cfg.merchantCode) || '(missing)');
console.log('  secret key    :', cfg.credentialsPresent ? agsoft.maskSecret(cfg.secretKey) : '(missing)');
console.log('  selected node :', cfg.node, '->', cfg.nodeUrl);
console.log('  DEMO_MODE     :', cfg.demoMode);

const probe = await agsoft.probeLive();
console.log('\nResult:');
console.log(JSON.stringify(probe, null, 2));
console.log('\nNode reachability (per node, direct transport check):');
for (const n of Object.values(agsoft.NODES)) {
  const url = agsoft.nodeUrl(n.key);
  try {
    const res = await fetch(url + agsoft.ENDPOINTS.games, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}', signal: AbortSignal.timeout(6000) });
    let code = null; try { code = (await res.json()).code; } catch { /* ignore */ }
    console.log(`  - ${n.key.padEnd(4)} ${url}  => reachable · HTTP ${res.status} · unsigned code ${code || '—'}`);
  } catch (err) {
    console.log(`  - ${n.key.padEnd(4)} ${url}  => UNREACHABLE (${err?.cause?.code || err?.name || 'error'})`);
  }
}
console.log('\nInterpretation:');
if (probe.authVerified) {
  console.log('  ✅ Signed request accepted (C10000). Live API auth is verified — you may set DEMO_MODE=false.');
} else if (probe.reachable) {
  console.log(`  ⚠️  Host is reachable but the signed request was rejected with ${probe.code} (${probe.msg}).`);
  console.log('     This usually means the merchant integration config is incomplete on the Agsoft side');
  console.log('     (for example the exact X-CONTENT-PROCESSING-TYPE value or an allowlisted IP).');
  console.log('     Keep DEMO_MODE=true until Agsoft confirms the header configuration.');
} else {
  console.log('  ❌ No Agsoft API node could be reached from this machine. Keep DEMO_MODE=true.');
}
process.exit(0);
