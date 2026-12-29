import { getFromDb, setInDb } from '../utils/database.js';
import { logger } from '../utils/logger.js';

const REPORT_CONVERSATION_KEY = (guildId, reportId) =>
  `report_conversation_${guildId}_${reportId}`;

export async function saveReportConversation(guildId, reportId, conversation) {
  await setInDb(REPORT_CONVERSATION_KEY(guildId, reportId), {
    ...conversation,
    updatedAt: new Date().toISOString(),
  });
}

export async function getReportConversation(guildId, reportId) {
  return await getFromDb(REPORT_CONVERSATION_KEY(guildId, reportId), null);
}

export async function runReporterConversation({
  user,
  guild,
  reportId,
  category,
  targetUser,
  reason,
}) {
  const dm = await user.createDM().catch(() => null);
  if (!dm) {
    return { delivered: false, responses: [], fallback: 'DMs disabled' };
  }

  const responses = [];
  let completed = false;
  const saveIncomplete = async (fallback) => {
    await saveReportConversation(guild.id, reportId, {
      reportId,
      userId: user.id,
      targetUserId: targetUser.id,
      category,
      originalReason: reason,
      responses,
      completed: false,
      fallback,
    });
  };
  const ask = async (prompt) => {
    const sent = await dm.send(prompt).then(() => true).catch(() => false);
    if (!sent) return 'unavailable';
    const collected = await dm.awaitMessages({
      filter: (message) => message.author.id === user.id && !message.author.bot,
      max: 1,
      time: 180000,
    }).catch(() => null);
    if (!collected?.size) return null;
    const value = collected.first().content.trim();
    if (value.toLowerCase() === 'cancel') return 'cancel';
    return value;
  };

  const acknowledged = await dm.send(
    `Your report **${reportId}** was received in **${guild.name}**. `
    + 'A staff member will review it. I will ask a few quick questions to collect evidence. '
    + 'Reply `cancel` to stop.'
  ).then(() => true).catch(() => false);
  if (!acknowledged) {
    await saveIncomplete('DMs unavailable');
    return { delivered: false, responses, fallback: 'DMs unavailable' };
  }

  const evidence = await ask(
    'Please provide any message links, screenshots, timestamps, or other evidence. '
    + 'Reply `none` if you have no evidence.'
  );
  if (evidence === null) {
    await saveIncomplete('Response timed out');
    return { delivered: true, responses, completed: false, fallback: 'Response timed out' };
  }
  if (evidence === 'unavailable') {
    await saveIncomplete('DMs unavailable');
    return { delivered: false, responses, fallback: 'DMs unavailable' };
  }
  if (evidence === 'cancel') {
    await saveIncomplete('Conversation cancelled');
    return { delivered: true, responses, cancelled: true };
  }
  if (evidence) responses.push({ question: 'Evidence', answer: evidence });

  const details = await ask(
    'What happened? Add any details that were not in your original report.'
  );
  if (details === null) {
    await saveIncomplete('Response timed out');
    return { delivered: true, responses, completed: false, fallback: 'Response timed out' };
  }
  if (details === 'unavailable') {
    await saveIncomplete('DMs unavailable');
    return { delivered: false, responses, fallback: 'DMs unavailable' };
  }
  if (details === 'cancel') {
    await saveIncomplete('Conversation cancelled');
    return { delivered: true, responses, cancelled: true };
  }
  if (details) responses.push({ question: 'Additional details', answer: details });

  const witnesses = await ask(
    'Were any other users present or able to confirm what happened? '
    + 'Reply `none` if nobody else was involved.'
  );
  if (witnesses === null) {
    await saveIncomplete('Response timed out');
    return { delivered: true, responses, completed: false, fallback: 'Response timed out' };
  }
  if (witnesses === 'unavailable') {
    await saveIncomplete('DMs unavailable');
    return { delivered: false, responses, fallback: 'DMs unavailable' };
  }
  if (witnesses === 'cancel') {
    await saveIncomplete('Conversation cancelled');
    return { delivered: true, responses, cancelled: true };
  }
  if (witnesses) responses.push({ question: 'Witnesses', answer: witnesses });

  await dm.send(
    'Thank you. Your answers were saved to the report. Staff will review it when available.'
  );

  await saveReportConversation(guild.id, reportId, {
    reportId,
    userId: user.id,
    targetUserId: targetUser.id,
    category,
    originalReason: reason,
    responses,
    completed: true,
  });
  completed = true;

  logger.info('Reporter conversation completed', {
    guildId: guild.id,
    reportId,
    userId: user.id,
    responseCount: responses.length,
  });
  return { delivered: true, responses, completed };
}
