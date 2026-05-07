import { NextResponse } from 'next/server';
import { withLogging } from '@/lib/server/withLogging';
import { getServerState } from '../../../lib/server/state.js';
import { findMember } from '@/lib/server/domain/members/memberIndex.cjs';
import { buildResponse, handleNumberReply, getLLMResponse } from '@/lib/server/domain/chat/responseBuilder.cjs';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const GREETINGS = new Set(['hi', 'hello', 'hey', 'help', 'start']);
const PRIYA_GREETING = `Hello! 👋 I am Priya, your CyberOne Assistant. I can help
    you with visitor registration.`;

export const POST = withLogging('/api/chat', async (request) => {
  const { sessionStore } = await getServerState();

  let body = {};
  try {
    body = await request.json();
  } catch {
    body = {};
  }

  const message = typeof body?.message === 'string' ? body.message : '';
  const sessionId = typeof body?.sessionId === 'string' ? body.sessionId : 'default';

  const session = await sessionStore.get(sessionId);
  const trimmed = message.trim();

  if (/^[1-9]$/.test(trimmed)) {
    const reply = handleNumberReply(trimmed, session);
    await sessionStore.markModified(sessionId);
    return NextResponse.json({ reply });
  }

  if (!trimmed) {
    return NextResponse.json({ reply: PRIYA_GREETING });
  }

  const lower = trimmed.toLowerCase();
  if (GREETINGS.has(lower)) {
    return NextResponse.json({ reply: PRIYA_GREETING });
  }

  if (trimmed.length < 3) {
    return NextResponse.json({ reply: 'Please enter at least 3 characters.' });
  }

  const findResult = findMember(trimmed);

  const results = findResult?.results;
  if (results && results.length === 1 && process.env.GEMINI_API_KEY) {
    const llmReply = await getLLMResponse(results[0], trimmed);
    if (llmReply) {
      return NextResponse.json({ reply: llmReply });
    }
  }

  const responseText = buildResponse(findResult, trimmed, session);
  await sessionStore.markModified(sessionId);
  return NextResponse.json({ reply: responseText });
});
