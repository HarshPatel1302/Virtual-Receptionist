import fs from 'node:fs';
import { NextResponse } from 'next/server';
import { withLogging } from '@/lib/server/withLogging';
import { getServerState } from '../../../lib/server/state.js';
import { authenticateToken } from '../../../lib/server/auth.js';
import { expandMembers, buildIndex } from '@/lib/server/domain/members/memberIndex.cjs';
import { syncMembersToRedis, clearMemberCache } from '@/lib/server/infrastructure/memberRegistry.cjs';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const POST = withLogging('/api/reload-data', async (request) => {
  const auth = authenticateToken(request);
  if (!auth.ok) return auth.response;

  const { sessionStore, memberDataPath, redisMemberKey, setSearchableCount } = await getServerState();

  try {
    console.log('[Admin] Manual data reload requested.');

    const { searchParams } = new URL(request.url);
    let body = {};
    try {
      body = await request.json();
    } catch {
      body = {};
    }

    const force = String(searchParams.get('force') || body?.force || '').toLowerCase() === 'true';
    let data;
    let source;

    if (body && body.member_details) {
      data = body;
      source = 'request-body';
      await syncMembersToRedis(sessionStore, data);
    } else {
      if (force) {
        console.log('[Admin] force=true — clearing Redis member cache before reload.');
        await clearMemberCache(sessionStore);
      }
      if (fs.existsSync(memberDataPath)) {
        const content = await fs.promises.readFile(memberDataPath, 'utf8');
        data = JSON.parse(content);
        source = 'file';
        let fileMtimeMs = null;
        try { fileMtimeMs = (await fs.promises.stat(memberDataPath)).mtimeMs; } catch {}
        await syncMembersToRedis(sessionStore, data, fileMtimeMs);
      } else if (sessionStore?.isConnected) {
        const cached = await sessionStore.client.get(redisMemberKey);
        if (cached) {
          data = JSON.parse(cached);
          source = 'redis';
        }
      }
    }

    if (!data) {
      return NextResponse.json(
        { success: false, message: 'No data source found to reload.' },
        { status: 404 }
      );
    }

    const expanded = expandMembers(data);
    buildIndex(expanded);
    setSearchableCount(expanded.length);

    return NextResponse.json({
      success: true,
      totalMembers: expanded.length,
      source,
      message: 'Stationary data reloaded and Redis synced.',
    });
  } catch (err) {
    console.error('Reload failed:', err);
    return NextResponse.json(
      { success: false, message: 'Failed to reload member data.' },
      { status: 500 }
    );
  }
});
