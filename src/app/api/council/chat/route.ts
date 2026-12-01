import { NextResponse } from 'next/server';
import { formatGeminiError } from '@/lib/ai/gemini';
import {
  generateCouncilChatReply,
  loadWikiCoachingContext,
  type CouncilChatTurn,
} from '@/lib/ai/generator';
import { getMondayOfWeek } from '@/lib/dates';
import { isAllowedEmail } from '@/lib/supabase/auth';
import { createClient } from '@/lib/supabase/server';

export const maxDuration = 60;

interface CouncilChatBody {
  messages?: Array<{ role?: string; content?: string }>;
  currentWeekStart?: string;
}

export async function POST(request: Request) {
  try {
    const supabase = await createClient();
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user || !isAllowedEmail(user.email)) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const apiKey = process.env.GEMINI_API_KEY?.trim();
    if (!apiKey) {
      return NextResponse.json(
        { error: 'GEMINI_API_KEY is not configured on the server.' },
        { status: 500 }
      );
    }

    const body = (await request.json()) as CouncilChatBody;
    const cleanedMessages: CouncilChatTurn[] = (
      Array.isArray(body.messages) ? body.messages : []
    )
      .filter(
        (m) =>
          (m.role === 'user' || m.role === 'assistant') &&
          typeof m.content === 'string' &&
          m.content.trim().length > 0
      )
      .map((m) => ({
        role: m.role as 'user' | 'assistant',
        content: (m.content ?? '').trim().slice(0, 4000),
      }));

    if (
      cleanedMessages.length === 0 ||
      cleanedMessages[cleanedMessages.length - 1].role !== 'user'
    ) {
      return NextResponse.json(
        { error: 'Please enter a question for the coaching council.' },
        { status: 400 }
      );
    }

    const referenceWeekStart = getMondayOfWeek(body.currentWeekStart);
    const ctx = await loadWikiCoachingContext({
      supabase,
      userId: user.id,
      referenceWeekStart,
    });

    const result = await generateCouncilChatReply({
      apiKey,
      ctx,
      messages: cleanedMessages,
      thinkingMode: 'low',
    });

    return NextResponse.json({
      reply: {
        content: result.answer.trim(),
        coachesConsulted: Array.isArray(result.coaches_consulted)
          ? result.coaches_consulted.slice(0, 6)
          : [],
        wikiPagesUsed: Array.isArray(result.wiki_pages_used)
          ? result.wiki_pages_used.slice(0, 6)
          : [],
        suggestedFollowups: Array.isArray(result.suggested_followups)
          ? result.suggested_followups.slice(0, 3)
          : [],
      },
    });
  } catch (err) {
    console.error('Error in Council chat:', err);
    const formatted = formatGeminiError(err);
    return NextResponse.json(
      { error: formatted.message },
      { status: formatted.status }
    );
  }
}
