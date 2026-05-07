import { NextResponse } from 'next/server';
import { z } from 'zod';
import { withLogging } from '@/lib/server/withLogging';
import { getServerState } from '../../../lib/server/state.js';
import { authenticateToken } from '../../../lib/server/auth.js';
import { validate } from '../../../lib/server/validate.js';
import { executeTool } from '@/lib/server/domain/tools/executor.cjs';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const Body = z.object({
  toolName: z.string().min(1, 'toolName is required'),
  params: z.record(z.unknown()).optional().default({}),
  sessionId: z.string().min(1).optional().default('default'),
});

export const POST = withLogging('/api/tool-execute', async (request) => {
  const auth = authenticateToken(request);
  if (!auth.ok) return auth.response;

  const v = await validate(request, Body);
  if (!v.ok) return v.response;
  const { toolName, params, sessionId } = v.data;

  const { sessionStore } = await getServerState();

  try {
    const session = await sessionStore.get(sessionId);
    const result = await executeTool(toolName, params, session, sessionStore);
    await sessionStore.markModified(sessionId);
    return NextResponse.json(result);
  } catch (err) {
    return NextResponse.json(
      { success: false, message: `Tool execution failed: ${err.message}` },
      { status: 500 }
    );
  }
});
