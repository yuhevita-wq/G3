import { createRemoteJWKSet, jwtVerify } from 'jose';
import { publishArchiveMonth } from './store.mjs';

const issuer = 'https://token.actions.githubusercontent.com';
const keys = createRemoteJWKSet(new URL(issuer + '/.well-known/jwks'));
const repository = 'yuhevita-wq/keirin-market-analysis-';
const branch = 'refs/heads/audit/laboq-three-pillars-app';
const workflow = repository + '/.github/workflows/keirin-market-publish.yml@' + branch;

export async function importArchive(request, month) {
  const token = request.headers.authorization?.match(/^Bearer (\S+)$/)?.[1];
  if (!token) return { status: 401, body: { error: '認証が必要です' } };
  try {
    const { payload } = await jwtVerify(token, keys, {
      issuer, audience: 'keirin-market-analysis-archive', algorithms: ['RS256'],
    });
    if (payload.repository !== repository || payload.ref !== branch || payload.workflow_ref !== workflow) {
      return { status: 403, body: { error: '指定の取込ワークフローが必要です' } };
    }
  } catch {
    return { status: 403, body: { error: '取込資格を確認できません' } };
  }
  if (!/^20\d{2}-(?:0[1-9]|1[0-2])$/.test(month) || month < '2021-01' || month > '2026-10') {
    return { status: 400, body: { error: '対象月が不正です' } };
  }
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > 4_000_000) return { status: 413, body: { error: '取込サイズの上限を超えています' } };
    chunks.push(chunk);
  }
  const count = await publishArchiveMonth(month, Buffer.concat(chunks, size));
  return { status: 200, body: { month, count } };
}
