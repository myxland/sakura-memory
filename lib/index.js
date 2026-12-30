/**
 * DSH 插件入口：按宿主**真实契约**挂载（工具 + 提示词段落）。
 *
 * 设计依据：v4.0 §6.7（注入点：稳定前缀 + 动态尾部，永不写进系统提示词中段）、
 * §9.5（表现层只读：不给模型任何自改入口）、§13.1（工具暴露面）、§7.5（主动性默认关闭）。
 *
 * 宿主契约（2026-11-18 实测，来源 `@deepseek-ai` 官方包源码）：
 * - 工具：`ctx.tools.register(defineTool({ name, description, parameters, output, execute, presentCall }))`
 *   `defineTool` 来自 `@deepseek-ai/dsh-tools`，会校验并转换参数/输出 schema。
 * - 提示词：`ctx.systemPrompt.section({ name, order, text })`；
 *   order 必须有限，取 `ctx.systemPrompt.getSectionOrder(name)`；
 *   已知槽位：`DEPLOYMENT_PERSONA_PREFIX = 0`、`DEPLOYMENT_PERSONA_SUFFIX = 10200`。
 * - 插件导出：`{ name, inject, apply }`（`inject` 为服务名数组）。
 *
 * 约束：
 * - **不得**占用 `deployment:persona-prefix` / `deployment:persona-suffix` 这两个段名
 *   （那是部署人格自己的槽位，同名同层会冲突），改用 `mind:` 前缀。
 * - 宿主包用**动态导入**，使 `npm test` / CLI 在没有 DSH 的环境下仍可运行。
 * - 不提供任何改人格 / 改数值 / 改宪法的工具。
 */

import { createMind, METHODS } from './api.js'
import { createBackup, listBackups } from './port/backup.js'
import { BUDGET, VERSIONS, INTERFACE_VERSION } from './constants.js'
import { createL2Client, restoreWithL2, backupDigest } from './freshness/l2/index.js'
import { readLedger, ledgerHeads } from './self/ledger.js'
import { assemble } from './persona/assemble.js'
import { buildConfig } from './config-schema.js'
import { resolveHome, layout } from './sys/paths.js'
import { recordFailure, readFailures } from './sys/failures.js'
import { recordPolicyVersion, latestPolicyVersion } from './sys/policy.js'
import { recentTraces, readTrace, purgeTraces, exportTraces, traceStats } from './sys/traces.js'
import { pathToFileURL, fileURLToPath } from 'node:url'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { createCardLibrary } from './cards/library.js'
import { buildCardMarkdown, patchCardMarkdown } from './cards/markdown.js'
import { composeCardPrefix, parseCard } from './cards/card.js'
import { syncCardPersons } from './cards/person-sync.js'
import { cardContext, contextChunks, cosine, searchContext } from './cards/card-context.js'
import { decryptField } from './sem/store.js'
import { createOnnxEmbedder } from './sem/embedding.js'
import { createOnlineEmbedder, loadOnlineConfig } from './sem/online-embedding.js'
import { lintCard } from './cards/lint.js'
import { CARD_TEMPLATES, templateSpec } from './cards/templates.js'
import { trialChat, diagnose } from './cards/trial.js'
import { recordSample, listSamples } from './cards/samples.js'
import { readSettings, writeSettings, listTaught, teachExperiences, taughtBrief } from './cards/teaching.js'
import { readOutingSettings, writeOutingSettings, recordItem, listItems, createDraft, listDrafts, decideDraft, markDraftSent, nextForum } from './world/outing.js'
import { canPost, notePost } from './world/throttle.js'
import { fetchForum, fetchThread, parseForum, fetchThreadReplies } from './world/tieba.js'
import { openLogin, fetchHtml as fetchBrowserHtml, browserStatus, closeBrowser, edgeProfileDir } from './world/browser.js'
import { fetchLoginStatus, fetchMyThreads, postReply, checkPostTone } from './world/tieba-auth.js'
import { inferFromScenes, behaviorAxes } from './cards/scene-infer.js'
import { ensureTokenTable, recordTokenUsage, tokenStats, checkMuted, cardTokenSummary, withCardDbReadOnly, withCardDb } from './cards/tokens.js'
import { readRelations, writeRelations, resolveSubject, makeRelation, applyRelationEvent, maybeFlipKind, relationBrief } from './cards/relations.js'
import { schemaVersion, getMeta, setMeta } from './db/db.js'
import { getParams, describeParams, resetParams } from './params.js'
import { promiseSummary, promiseLine, makePromise, listPromises, settlePromise } from './self/promises.js'
import { importIdentity, listIdentityImports, getIdentityImport, approveIdentityImport, rejectIdentityImport, exportIdentity, handoverPage, handoverBrief } from './persona/identity.js'
import { startStateServer } from './expose/state.js'
import { readEvents, eventCapacity } from './self/eventlog.js'
import { ingest as ingestLearning, listInterests, listCandidates, confirmInterest, promoteCandidate } from './learn/ingest.js'
import { listPersons, getPerson, addFact, resolvePerson, setPersonAliases, setPersonProfile, mergePersons, applyImpression, impressionOf, addEpisode, episodesFor, deletePerson, memoriesOf, deleteFact, setImpression, updateEpisode, deleteEpisode, addLesson, listLessons, updateLesson, deleteLesson } from './self/persons.js'
import { applyDrift, traitHistory, revertTo, recordHabit, listHabits, autoDriftOnInput } from './persona/drift.js'
import { extractSelfIntroductions } from './self/person-extract.js'
import { extractExplicitFacts, extractExplicitMemoryCommands } from './self/auto-facts.js'
import { addPreference, listPreferences } from './self/preferences.js'
import { addValue, listValues } from './self/values.js'
import { addPlace, listPlaces } from './self/places.js'
import { checkConsistency } from './self/consistency.js'
import { memoryLayers, markUnspoken, unmarkUnspoken, recallBrief, unspokenBrief } from './self/memory-layers.js'
import { memoryIndexBrief } from './self/memory-index.js'
import { humanChatBrief } from './self/chat-style.js'
import { getStyleProfile, learnStyle, rollbackStyle, setStyleKnobs } from './self/style-store.js'
import { learnStyleFromBili, learnStyleFromTieba } from './learn/style-corpus.js'
import { memeBrief, searchMeme, memeToneBrief } from './learn/memewiki.js'
import { emojiPrompt, emojiCatalog, normalizeEmojiSettings } from './self/emoji.js'
import { savePack, listPacks, loadPack } from './self/emoji-packs.js'
import { memoryDigestBrief, buildMemoryDigest } from './self/memory-digest.js'
import { wakeCheck } from './self/wake-check.js'
import { recordAction, recentActions } from './self/action-log.js'
import { appendArchive, readArchiveDay, archiveStats, findArchive, listArchiveSessions, readArchiveSession, archivePlan, deleteArchiveDay, trimArchive, archiveTombstones, getEvent, getArchiveRetention, setArchiveRetention } from './archive/compat.js'
import { buildSegments, listSegmentsFor, getSegmentFor, segmentsForEvent } from './archive/segments.js'
import { buildDayView, writeDayView } from './self/archive-view.js'
import { addFavorite, listFavorites, removeFavorite } from './self/favorites.js'
import { listStyleSources, retrieveStyleSamples } from './self/style-library.js'
import { evolveStyle, evolutionState, pauseStyleEvolution, resumeStyleEvolution, driftReport } from './self/style-evolution.js'
import { styleBrief } from './self/style-profile.js'
import { addStyleFeedback, listStyleFeedback, feedbackBrief } from './self/style-feedback.js'
import { lookupFact } from './self/fact-lookup.js'
import { classifyUtterance } from './self/memory-gate.js'
import { parseTemporal } from './self/temporal.js'
import { buildCheckpointPrompt, fallbackCheckpoint } from './self/checkpoint-summary.js'
import { setPersonBelief, listPersonBeliefs, personBeliefsBrief } from './self/beliefs.js'
import { voiceBrief } from './self/expression-style.js'
import { needsState, touchNeed, needsBrief } from './self/needs.js'
import { attachmentState, setAttachmentStyle, repairAttachment, attachmentBrief } from './self/attachment.js'
import { deliverToSession } from './self/proactive-delivery.js'
import { ChannelRegistry, normalizeInbound } from './channels/registry.js'
import { getChannelConfig, setChannelConfig, redactChannelConfig, checkOutbound } from './channels/policy.js'
import { enqueueOutbox, markOutbox, listOutbox, dueOutbox, sentToday, recentSentTexts } from './channels/outbox.js'
import { createBiliAdapter } from './channels/bili.js'
import { biliLoginStatus, postBiliReply } from './channels/bili-write.js'
import { readThread as readTiebaThread, readSubReplies as readTiebaSubReplies, checkLogin as checkTiebaLogin, parseTid as parseTiebaTid, listForum as listTiebaForum } from './channels/tieba-read/api.mjs'
import { readForumReport } from './channels/tieba-duty.js'
import { checkOutboundText } from './channels/outbound-guard.js'
import { checkTiebaReply } from './channels/tieba-limits.js'
import { createQqAdapter, normalizeOneBot } from './channels/qq.js'
import { startNapcatIngress } from './channels/napcat-ingress.js'
import { createTiebaAdapter, createNgaAdapter } from './channels/read-only.js'
import { createWechatAdapter } from './channels/wechat.js'
import { createDouyinAdapter } from './channels/douyin.js'
import { acceptInbound, listInbox, markInbox, getInbox } from './channels/inbox.js'
import { verifyWebhookToken } from './channels/webhook.js'
import { rotateChannelToken, listChannelTokens, revokeChannelToken, getChannelTokenStatus } from './channels/token-rotation.js'
import { exportChannelConfig, importChannelConfig } from './channels/config-transfer.js'
import { bindChannelIdentity, listChannelIdentities, unlinkChannelIdentity, resolveChannelIdentity, listIdentityConflicts, resolveIdentityConflict } from './channels/identity-linker.js'
import { autoReplyInbox, channelReplySystem, conversationHistory, replyToInbox } from './channels/auto-reply.js'
import { drainDue, startChannelDrainTimer, lastDrainSnapshot } from './channels/drain.js'
import { sanitizeReply } from './channels/sanitize.js'
import { getKek } from './crypto/keys.js'
import { exportMemoryMarkdown } from './memory/audit-export.js'
import { setMemoryProtected } from './memory/protection.js'
import { importDialogue } from './import/dialogue.js'
import { searchKeySentences } from './sem/key-sentences.js'
import { memoryDetail } from './sem/versions.js'
import { embeddingConfigView, saveOnlineConfig } from './sem/embedding-config.js'
import { findEntityMentions } from './sem/entity.js'
import { resolveReference } from './self/coref.js'
import { canAccess } from './self/person-access.js'
import { handleMcp } from './mcp.js'
import { openAiChat } from './openai-compat.js'
import { addScheduledTask, listScheduledTasks, dueScheduledTasks, completeScheduledTask } from './self/task-scheduler.js'
import { buildMemoryGraph, promiseCards } from './self/memory-graph.js'
import { profileSummary } from './port/profiles.js'
import { recordReplyTrace, listReplyTraces } from './cards/reply-trace.js'
import { runEval } from './eval/persona-eval.js'
import { runRound } from './eval/round.js'
import { buildEvalReport, toReportPagePayload } from './eval/report.js'
import { diagnoseDimension } from './persona/consistency.js'
import { recordPersonaAnswer, personaPrior, personaAnchorText, summarizePersonaState } from './persona/consistency-state.js'
import { recordTaskRun, recordDecision, recordReceipt, resolveTaskContext, listTaskRuns } from './self/task-receipts.js'
import { suggestCalibration } from './learn/calibration.js'
import { addMonologue, listMonologue, monologueBrief } from './self/inner-monologue.js'
import { setPersonProactive, personProactiveStatus, notePersonContact } from './self/person-proactive.js'
import { getFocus, isBusy, beginActivity, endActivity, enqueueActivity, takeNextActivity, checkpoint, listCheckpoints, updateLatestCheckpoint } from './self/activity-focus.js'
import { setPersonTrait, listPersonTraits, addConflict, repairConflict, listConflicts } from './self/person-traits.js'
import { setCore } from './persona/traits.js'
import { basePersonaText } from './persona/base-prompt.js'
import { factLine } from './self/source.js'
import { packBlocks } from './prompt/budget.js'
import { loadEmotion, saveEmotion, advance, applyEvent, addScar, describeLayers } from './persona/state.js'
import { listBeliefs, addBelief, updateBelief, deleteBelief, beliefsBrief } from './persona/beliefs.js'
import { listExperiences, listDispositions, addExperience, addDisposition, updateExperience, updateDisposition, deleteExperience, experienceBrief } from './persona/experience.js'
import { introspectAt, introspectBrief } from './persona/introspect.js'
import { consolidateNightly, consolidateWeekly } from './self/consolidate.js'
import { runProbes } from './self/probe.js'
import { addChapter, listChapters, chapterBrief } from './self/selfstory.js'
import { timeSense } from './self/timesense.js'
import { shouldReachOut, noteReachOut, listGoals, addGoal, completeGoal, goalBrief, dueGoals } from './self/goals.js'
import { lifeSentence } from './self/life.js'
import { listBonds, setBond, ensureCanonBonds, bondBrief } from './cards/bonds.js'
import { recordCardSaid, cardSaidBrief } from './world/card-memory.js'
import { getScope, setScope, canShareToOuting } from './cards/scope.js'
import { repairBrief, startConflict, advanceRepair, repairState } from './self/repair.js'
import { rhythmBrief, planReply } from './self/rhythm.js'
import { expressionChoice, expressionBrief } from './self/expression.js'
import { typingPlan } from './self/typing.js'
import { deliveryPlan } from './self/delivery.js'
import { proactiveDecision } from './self/proactive.js'
import { evaluateReplies } from './self/eval.js'
import { listRituals, addRitual, ritualBrief } from './self/rituals.js'
import { listJournals, generateJournal } from './self/journal.js'
import { weeklyDigest } from './self/digest.js'
import { memoryCollections } from './self/collections.js'
import { quizQuestions } from './self/quiz.js'
import { timelineFor, onThisDay } from './self/timeline.js'
import { relationGraph } from './self/relation-graph.js'
import { repairTips } from './self/relation-repair.js'
import { stageBrief } from './self/relationship-stage.js'
import { affectLabels } from './persona/affect-labels.js'
import { deriveBody } from './self/body-state.js'
import { relationHealth } from './self/relation-health.js'
import { listFeed, generateFeed } from './self/feed.js'
import { dailyQuestion, questionBrief } from './self/question.js'
import { getStatus, setStatus, canBeInterrupted, statusBrief, statusHistory } from './self/presence-status.js'
import { listReminders, dueReminders } from './self/reminders.js'
import { listNotices } from './self/notices.js'
import { readMap, markRead, unreadByRoom } from './world/room-read.js'
import { listVisibleNotices, snoozeNotice, dismissNotice } from './self/notice-actions.js'
import { getQuietPrefs, setQuietPrefs } from './self/notice-prefs.js'
import { listEvents, addEvent, completeEvent, upcomingEvents, calendarBrief } from './self/calendar.js'
import { listCapsules, addCapsule, openCapsule, dueCapsules } from './self/capsule.js'
import { privacyReport } from './self/privacy.js'
import { getPrivacySettings, setPrivacySettings, privacyAllowsSecrets, privacyAllowsBoundaries, redactMemoryItem } from './self/privacy-settings.js'
import { findConflicts } from './sem/conflicts.js'
import { memoryNeighbors } from './sem/graph.js'
import { buildMemoryFilter } from './sem/memory-filter.js'
import { ensureLearnTables, ingestArticle, extractCandidates, storeCandidates, promoteInterest, promoteStyle, promoteStance, nudgeTraitsForLearning, listPersonaAudit, recordPersonaAudit, learnSourceAllow, setLearnSourceAllow, listLearned, learnBrief, listAudit, recordAudit, rollbackLearned, rollbackToAudit, clearLearned, exportLearned, importLearned, listLearnHistory, addQueue, listQueue, nextQueue, markQueue, setLearnPaused, isLearnPaused, setLearnAuto, isLearnAuto, learnIntervalMs, learnLastAutoMs, learnLastScanMs, learnForum, setLearnForum, markLearnAutoRun, markLearnScan, decayLearned, listCandidates as listLearnCandidates, learnedStancesPage, summarizeLearnedStances, learnedSummary, learnHistoryChart, reviewCandidates, setLearnSourceWeights, learnSourceWeights, setLearnDiscoverySources, learnDiscoverySources, discoverySourceCatalog } from './learn/autonomous.js'
import { createLlmComplete } from './learn/llm.js'
import { sourceOf, normalizeArticle, isKnowledgeSite } from './learn/sources.js'
import { runChatEval } from './learn/chat-eval.js'
import { planRelationAuto, applyRelationAuto, rollbackRelationAuto } from './cards/relation-auto.js'
import { groupContext } from './world/group.js'
import { personaCausality } from './persona/causality.js'
import { findPersonaConflicts } from './persona/conflict.js'
import { addLifeMoment, listLifeMoments } from './persona/life-feel.js'
import { emotionAuthenticity, emotionBrief } from './persona/emotion-authenticity.js'
import { sceneBrief } from './persona/scene.js'
import { runRetrievalBench } from './eval/retrieval-bench.js'
import { buildCapabilities } from './capabilities.js'
import { cueBrief, cueRecall } from './sem/cues.js'
import { selectMentalState, mentalStateBrief, verifyMentalSelection } from './persona/mental-selector.js'
import { bdiBrief } from './persona/bdi.js'
import { checkMentalEvidence } from './persona/evidence-check.js'
import { planMissingSlots } from './persona/missing-slots.js'
import { planTopicTiming } from './persona/topic-timing.js'
import { consolidateAutoFacts } from './persona/auto-consolidate.js'
import { rebuildMentalStates, rebuildGroupStates, ensureMentalStates, listMentalStates, upsertMentalState } from './persona/mental-state.js'
import { runSMRModel, buildSMRPrompt, buildSMRJudgePrompt, SMR_CASES } from './eval/smr.js'
import { runSMRMulti, MULTI_CASES } from './eval/smr-multiturn.js'
import { selectCallback, callbackBrief } from './persona/callback.js'
import { resolveScene } from './persona/scene.js'
import { planTurn, turnPlanBrief } from './persona/turn-plan.js'
import { applyStyleFeedback, styleFor, styleBrief as styleEvolutionBrief, rollbackStyle as rollbackStyleEvolution } from './persona/style-evolution.js'
import { registerBrief, resolveRegister, resolveRelationKind } from './persona/register.js'
import { proposeTraitChange, listTraitCandidates, commitTraitCandidate } from './persona/trait-pipeline.js'
import { proposeChange, listChanges, approveChange, rejectChange, commitChange, getChange } from './persona/self-change.js'
import { proposeGrowth, listGrowthCandidates, explainGrowth, growthHistory, rollbackGrowth, getGrowthPolicy, setGrowthPolicy, reviewGrowth, lastGrowthReview } from './persona/growth.js'
import { recordMemoryFeedback, listMemoryFeedback, memoryQualityReport, generateMemoryRepairs, listMemoryRepairs, applyMemoryRepair, runMemoryRepairCycle, getMemoryRepairPolicy, setMemoryRepairPolicy } from './sem/quality.js'
import { buildGraph, egoGraph } from './world/graph.js'
import { getRetentionPolicy, setRetentionPolicy, planRetention } from './self/retention.js'
import { socialBatteryState, touchSocialBattery } from './self/social-battery.js'
import { setChannelTarget, listChannelTargets } from './world/channel-target.js'
import { runRedteam } from './learn/redteam.js'
import { fetchBiliComments } from './learn/bili.js'
import { discoverTieba, discoverBilibili, discoverFromSources, SOURCE_WEIGHT } from './learn/discovery.js'
import { isPublicHttpUrl, fetchPublicText } from './learn/safe-fetch.js'
import { muteMemory, unmuteMemory } from './sem/mute.js'
import { listCommands, matchCommand } from './self/commands.js'
import { buildMemoryBook } from './self/book.js'
import { listSecrets, addSecret, secretBrief } from './self/secrets.js'
import { listActivities, addActivity, updateActivity, activityBrief } from './self/activities.js'
import { listStudy, addStudyNote, pickTopic, studyBrief, studyPlan, studyFlow } from './self/study.js'
import { assessSafety, noteSafety, safetyBrief } from './self/safety.js'
import { exportBundle, importBundle, forgetPerson, forgetMemory } from './port/export.js'
import { backupCard, listCardBackups, cardBackupRoot, verifyCardBackup, restoreCardBackupToNew } from './port/card-backup.js'
import { buildDiagnosticsPack, dataCheck } from './port/diag-pack.js'
import { restoreBackup, verifyBackup } from './port/backup.js'
import { restore } from './port/restore.js'
import { restore as restoreLedger } from './port/restore.js'
import { hostCapabilities } from './port/host.js'
import { deliver as deliverHost, wake as wakeHost } from './port/delivery-host.js'
import { take } from './sys/rate-limit.js'
import { getFeatures, setFeature } from './sys/features.js'
import { searchAll } from './search.js'
import { listBoundaries, addBoundary, removeBoundary, boundaryBrief } from './self/boundaries.js'
import { openLoopBrief, listOpenLoops, addOpenLoop, closeOpenLoop } from './self/openloops.js'
import { temperatureReport, archiveCold, warmMemory } from './sem/temperature.js'
import { listQuarantine, approveQuarantine, rejectQuarantine, decideAllQuarantine } from './sem/quarantine.js'
import { editMemory, mergeMemories } from './sem/edit.js'
import { auditEncryption } from './sem/audit.js'
import { attachMedia, listMedia, mediaFor } from './sem/media.js'
import { recordProcedure, listProcedures, procedureBrief, reviseProcedure, procedureFixHint } from './self/procedures.js'
import { getTraits } from './persona/traits.js'
import { createRoom, listRooms, getRoom, roomOfSession, attachRoom, clearMessages, postMessage, viewForUser, relayMessage, autoRelay, takePending, appendReply, closeRoom, deleteRoom, setParticipants, setRoomOptions, wakeCard, summarizeForNewcomer, resolveAgentTarget, assistantTextOf, boundOnly, pickAddressed, MASK } from './world/rooms.js'
import { archiveRoomMessage } from './world/room-archive.js'
import { deriveMood, expressionOf } from './self/mood.js'
import { emotionLabelBrief, labelsOf, topLabels } from './self/emotion-labels.js'
import { decField } from './crypto/fields.js'
import { deriveTrust, trustBrief } from './self/trust.js'
import { accountSummary, accountsBrief } from './self/accounts.js'
import { comboHits, comboBrief } from './self/emotion-combos.js'
import { deriveInnerDrive, innerDriveBrief } from './self/inner-drive.js'
import { emotionDeltasFromText } from './self/emotion-signal.js'
import { conflictState, conflictBrief } from './self/conflict.js'
import { humanizeReason } from './sem/recall.js'
import { queueCounts } from './sem/queue.js'
import { syncPresetBlock, profilePatchPath } from './cards/presets.js'

export const name = 'mind'

/** 服务依赖：只强依赖 tools；systemPrompt 缺失时降级为不注册提示词段 */
export const inject = ['tools']

/**
 * Config schema：宿主据此自动生成设置页（只有部署字段，没有行为旋钮）。
 * 没有宿主时（`@deepseek-ai/schemastery` 不可解析）为 undefined，宿主即不显示表单。
 */
export let Config
try {
  const { default: z } = await import('@deepseek-ai/schemastery')
  Config = buildConfig(z)
} catch {
  Config = undefined
}

/** 我们自己占用的段名（不与他人冲突） */
export const SECTIONS = Object.freeze({
  prefix: 'mind:persona-prefix',
  tail: 'mind:context-tail',
})

/** 从 DSH 的 UserMessage 里取出纯文本（content 是 ContentBlock 数组） */
export function textOfUserMessage(msg) {
  try {
    const blocks = msg?.content
    if (typeof blocks === 'string') return blocks
    if (!Array.isArray(blocks)) return ''
    return blocks
      .filter((b) => b && b.type === 'text' && typeof b.text === 'string')
      .map((b) => b.text)
      .join('\n')
      .slice(0, 4000)
  } catch {
    return ''
  }
}

/** 学习来源与候选状态统计（页面展示用） */
function learningStats(db) {
  const out = { sources: [], candidateStats: [] }
  try {
    out.sources = db.prepare('SELECT status, COUNT(*) AS c FROM learning_sources GROUP BY status').all().map((r) => ({ status: r.status, count: Number(r.c) }))
  } catch { out.sources = [] }
  try {
    out.candidateStats = db.prepare('SELECT status, COUNT(*) AS c FROM learning_candidates GROUP BY status').all().map((r) => ({ status: r.status, count: Number(r.c) }))
  } catch { out.candidateStats = [] }
  return out
}

/**
 * 用 §6.5 的装配生成注入内容。
 * 前缀 = 宪法 + 身份锚（稳定，CUT-P0/P1）；
 * 尾部 = 状态卡 + 记忆包（每轮按 query 重算，尾部预算）。
 * @returns {{prefix:string, tail:string, used?:number, budget?:number, error?:string}}
 */
/** 习惯摘要（注入用）：常聊主题 + 常来的时段 */
function routineNow(routine, nowMs) {
  if (!Array.isArray(routine) || !routine.length) return ''
  const d = new Date(Number.isFinite(nowMs) ? nowMs : Date.now())
  const mins = d.getHours() * 60 + d.getMinutes()
  const toMin = (s) => { const [h, m] = String(s).split(':').map(Number); return Number.isFinite(h) && Number.isFinite(m) ? h * 60 + m : null }
  for (const r of routine) {
    const a = toMin(r.from), z = toMin(r.to)
    if (a === null || z === null) continue
    if (a <= z ? mins >= a && mins < z : mins >= a || mins < z) return String(r.doing)
  }
  return ''
}
function habitBrief(db) {
  try {
    const rows = listHabits(db, { limit: 20 })
    const topics = rows.filter((r) => r.kind === 'topic' && Number(r.count) >= 2).slice(0, 3).map((r) => r.key)
    const time = rows.filter((r) => r.kind === 'time').sort((a, b2) => Number(b2.count) - Number(a.count))[0]
    const parts = []
    if (time) parts.push('常在' + time.key + '来')
    if (topics.length) parts.push('常聊：' + topics.join('、'))
    return parts.length ? '【习惯】' + parts.join('；') : ''
  } catch {
    return ''
  }
}

/** 从一条用户输入记习惯（time 时段 + topic 命中兴趣） */
function noteHabits(db, text, nowMs) {
  try {
    const hour = new Date(Number.isFinite(nowMs) ? nowMs : Date.now()).getHours()
    const bucket = hour < 6 ? '凌晨' : hour < 12 ? '早上' : hour < 18 ? '下午' : hour < 23 ? '晚上' : '深夜'
    recordHabit(db, { kind: 'time', key: bucket, nowMs })
    for (const it of listInterests(db, { limit: 50 })) {
      if (it.topic && String(text).includes(it.topic)) recordHabit(db, { kind: 'topic', key: it.topic, nowMs })
    }
  } catch {
    /* ignore */
  }
}

function roomContextFor(cardsDir, room, cardId) {
  try {
    const rel = readRelations(cardsDir, cardId)
    return groupContext({ room, card: { id: cardId }, relations: rel.relations }).text
  } catch { return '' }
}

async function summarizeSwitch(ctx, card, cardMind, prev) {
  try {
    const complete = createLlmComplete(ctx, { maxTokens: 220 })
    const prompt = buildCheckpointPrompt({ kind: prev.kind, ref: prev.ref, note: '活动切换', recent: listCheckpoints(cardMind.db, { limit: 3 }), name: card.name })
    const summary = String(await complete({ system: '你只输出一段第一人称检查点，不解释。', user: prompt })).trim()
    if (!summary) return
    updateLatestCheckpoint(cardMind.db, { kind: prev.kind, note: summary })
    try { cardMind.memory.remember({ text: summary, gist: '活动检查点：' + prev.kind, sensitivity: 'personal' }) } catch { /* ignore */ }
  } catch { /* keep mechanical checkpoint */ }
}

let cardEmbedder = null
let cardEmbedderTried = false
async function getCardEmbedder() {
  if (cardEmbedderTried) return cardEmbedder
  cardEmbedderTried = true
  if ((String(process.env.DSH_MIND_EMBEDDING_PREFER ?? '') || String(loadOnlineConfig().prefer ?? '')).toLowerCase() === 'online') { try { const online = await createOnlineEmbedder({}); if (online?.available) { cardEmbedder = online; return cardEmbedder } } catch { /* fall through */ } }
  try { const local = await createOnnxEmbedder({ modelDir: process.env.DSH_MIND_MODEL_DIR ?? path.resolve(import.meta.dirname, '..', 'models', 'bge-small-zh-onnx') }); if (local?.available) { local.provider = 'local'; cardEmbedder = local; return cardEmbedder } } catch { /* local unavailable */ }
  try { cardEmbedder = await createOnlineEmbedder({}) } catch { cardEmbedder = null }
  return cardEmbedder
}

const CONTEXT_DEFAULTS = Object.freeze({ memoryK: 8, recentMemories: 3, personLimit: 2, worldLimit: 3, indexChars: 300, stateChars: 600 })
export function buildInjection(mind, { identity, query, k, audienceRole = 'owner', isGroup = false, context = {} } = {}) {
  const ctx = { ...CONTEXT_DEFAULTS, ...(mind.contextConfig ?? {}), ...(context ?? {}) }
  const kk = Number.isFinite(Number(k)) ? Number(k) : ctx.memoryK
  try {
    const st = mind.self.report({})
    const stage = st.data?.stage?.current ?? null
    const band = st.data?.mood?.expression?.band ?? null
    const nowMs = Number.isFinite(Number(context?.nowMs)) ? Number(context.nowMs) : Date.now()
    const bits = []
    let batteryValue = null
    const add = (id, text, priority) => { if (text) bits.push({ id, text: String(text), priority }) }
    try {
      if (getMeta(mind.db, 'wake.pending', '0') === '1') {
        const w = JSON.parse(getMeta(mind.db, 'wake.last', '{}') ?? '{}')
        if (w?.text) add('wake', String(w.text).slice(0, 500), 89)
        setMeta(mind.db, 'wake.pending', '0')
      }
    } catch { /* ignore */ }
    try {
      const emoState = advance(loadEmotion(mind.db), nowMs)
      const emo = describeLayers(emoState)
      if (emo) add('emotion', `【状态】${emo}`, 88)
      const emoLabels = emotionLabelBrief(emoState)
      if (emoLabels) add('emotion_labels', emoLabels, 87)
      const inner = deriveInnerDrive(emoState, { nowMs: nowMs })
      const innerText = innerDriveBrief(inner)
      if (innerText) add('inner_drive', innerText, 86)
    } catch {
      /* ignore */
    }
    const beliefText = beliefsBrief(mind.db)
    if (beliefText) add('belief', beliefText, 70)
    const personBeliefText = personBeliefsBrief(mind.db)
    if (personBeliefText) add('person_belief', personBeliefText, 72)
    const needText = needsBrief(mind.db)
    if (needText) add('need', needText, 74)
    const attachText = attachmentBrief(mind.db)
    if (attachText) add('attachment', attachText, 76)
    const monoText = monologueBrief(mind.db)
    if (monoText) add('monologue', monoText, 78)
    try {
      const expText = experienceBrief(mind.db, { text: String(query ?? '') })
      if (expText) add('experience', expText, 65)
    } catch {
      /* ignore */
    }
    const privacy = getPrivacySettings(mind.db)
      const secretText = privacyAllowsSecrets(privacy) ? secretBrief(mind.db, { kek: mind.kek }) : ''
      if (secretText) add('secret', secretText, 90)
      const capDue = dueCapsules(mind.db, { nowMs: nowMs })
      if (capDue.length) add('capsule', '【时间胶囊】有一封到时间了，可以打开：' + String(capDue[0].text).slice(0, 40), 43)
      const calText = calendarBrief(mind.db, { nowMs: nowMs })
      if (calText) add('calendar', calText, 46)
      const stText = statusBrief(mind.db, { nowMs: nowMs })
      if (stText) add('status', stText, 44)
      const qText = questionBrief(mind.db, { nowMs: nowMs, tz: mind.tz ?? 'Asia/Hong_Kong' })
      if (qText) add('question', qText, 45)
      const ritualText = ritualBrief(mind.db, { nowMs: nowMs, tz: mind.tz ?? 'Asia/Hong_Kong' })
      if (ritualText) add('ritual', ritualText, 52)
      const exprText = expressionBrief({ query, mood: band, nowMs: nowMs })
      if (exprText) add('expression', exprText, 33)
      const voiceText = voiceBrief(identity?.voice)
      if (voiceText) add('voice', voiceText, 31)
      if (query && String(query).trim() && ctx.humanize !== false) add('human', humanChatBrief({ battery: batteryValue, band }), 94)
    try { const emojiCfg = JSON.parse(getMeta(mind.db, 'emoji.settings.v1', 'null') ?? 'null'); const ep = emojiPrompt(emojiCfg ?? { mode: 'off' }); if (ep) add('emoji', ep, 29) } catch { /* ignore */ }
    if (query && String(query).trim()) { const sp = getStyleProfile(mind); const sb = styleBrief(sp); if (sb) add('style', sb, 93) }
    if (query && String(query).trim()) { const fb = feedbackBrief(mind); if (fb) add('style_feedback', fb, 95) }
    if (query && String(query).trim()) {
      add('uncertainty', '【不确定】没想起来就说“我记不清了”，不要编；不确定的事先问一句。', 96)

        const memeText = memeBrief(query)
      if (memeText) { add('memewiki', memeText, 92); add('meme_tone', memeToneBrief(Number(getMeta(mind.db, 'meme.tone.v1', '0') ?? 0)), 91) }
      const digestText = memoryDigestBrief(mind.db, { kek: mind.kek })
      if (digestText) add('memory_digest', digestText, 54)
      const memoryText = recallBrief(mind.db, { limit: ctx.recentMemories, kek: mind.kek })
        if (memoryText) add('recall', memoryText, 50)
        const unspokenText = unspokenBrief(mind.db)
        if (unspokenText) add('unspoken', unspokenText, 51)
      }
      try { const b = socialBatteryState(mind.db, { nowMs: nowMs }); batteryValue = Number(b.value); if (batteryValue < 0.3) add('battery', '【社交电量】低，先短句、少主动；累了就直说。', 80) } catch { /* ignore */ }
      const rhythmText = rhythmBrief({ query, band, nowMs: nowMs })
      if (rhythmText) add('rhythm', rhythmText, 54)
      const repText = repairBrief(mind.db)
      if (repText) add('repair', repText, 98)
      const learnText = learnBrief(mind.db, { limit: 5 })
      if (learnText) add('learn', learnText, 56)
      const studyText = studyBrief(mind.db, { nowMs: nowMs })
      if (studyText) add('study', studyText, 57)
      const safeText = safetyBrief(mind.db, { nowMs: nowMs })
      if (safeText) add('safety', safeText, 100)
      if (mind.consentAskPending) add('consent_ask', `【同意询问】在这一轮回复里只问一句：“${mind.consentAskPending}”不要解释、不要催促，也不要夹带别的劝说。`, 99)
      const bdText = privacyAllowsBoundaries(privacy) ? boundaryBrief(mind.db) : ''
      if (bdText) add('boundary', bdText, 92)
      const actText = activityBrief(mind.db)
      if (actText) add('activity', actText, 58)
      const loopText = openLoopBrief(mind.db, { nowMs: nowMs })
      if (loopText) add('loop', loopText, 84)
      const goalText = goalBrief(mind.db, { nowMs: nowMs })
      if (goalText) add('goal', goalText, 86)
      const sense = timeSense(mind.db, { nowMs: nowMs })
      if (sense.gapMs !== null && sense.gapMs > 3600 * 1000) add('time', '【时间感】上次说话是' + sense.phrase, 56)
      if (query && String(query).trim().length > 0 && String(query).trim().length <= 6) add('short', '【这轮】对方只说了一点点，简短接住，别展开。', 96)
      const promiseText = promiseLine(mind.db, { nowMs: nowMs, tz: mind.tz ?? process.env.DSH_MIND_TZ ?? 'Asia/Hong_Kong' })
      if (promiseText) add('promise', '【答应过】' + String(promiseText).slice(0, 160), 95)
      const procText = procedureBrief(mind.db, { query })
      if (procText) add('procedure', procText, 60)
      const chapterText = chapterBrief(mind.db)
    if (chapterText) add('chapter', chapterText, 55)
    if (stage) add('stage', `【阶段】${stage}`, 80)
    if (band) add('mood', `【心情】${band === 'low' ? '低落' : band === 'high' ? '不错' : '平静'}`, 50)
    if (query) {
      const sc = resolveScene({ text: String(query), isPublic: audienceRole === 'stranger', isGroup: Boolean(isGroup), inConflict: Boolean(repairBrief(mind.db)) })
      const evo = styleEvolutionBrief(mind.db, sc.scene)
      if (evo) add('style_evo', evo, 94)
      if (sc.scene === 'comfort' || sc.scene === 'conflict') {
        add('scene', sceneBrief({ text: String(query), isPublic: audienceRole === 'stranger', inConflict: sc.scene === 'conflict' }), 97)
        add('turn', turnPlanBrief({ text: String(query), isPublic: audienceRole === 'stranger', inConflict: sc.scene === 'conflict' }), 96)
      }
    }
    if (query) {
      try {
        const msc = resolveScene({ text: String(query), isPublic: audienceRole === 'stranger', inConflict: Boolean(repairBrief(mind.db)) })
        const msel = selectMentalState({ db: mind.db, query: String(query), scene: msc.scene, personId: getMeta(mind.db, 'last.person', '') || null, audience: audienceRole === 'owner' ? 'owner' : 'friend', nowMs })
        const mb = mentalStateBrief(msel)
        const ev = checkMentalEvidence(mind, msel, { query: String(query) })
        const missing = planMissingSlots({ states: msel.states, scene: msc.scene, query: String(query) })
        const hints = []
        if (missing.text) hints.push(missing.text)
        try { const timing = planTopicTiming({ nowMs, lastAt: nowMs - Number(sense?.gapMs ?? 0), openLoops: listOpenLoops(mind.db), scene: msc.scene }); if (timing.reintroduce && timing.loop) hints.push('【可以重提】' + String(timing.loop.topic ?? timing.loop.text ?? '').slice(0, 60) + '；只在自然时提，不要硬转。') } catch { /* optional */ }
        if (mb && verifyMentalSelection(msel).ok && ev.ok) add('mental_state', mb + (hints.length ? '\n' + hints.join('\n') : ''), 91)
        try { const bdi = bdiBrief(mind.db, { personId: getMeta(mind.db, 'last.person', '') || null, nowMs }); if (bdi.text) add('bdi', '【猜测/未确认】' + bdi.text, 89); setMeta(mind.db, 'last.bdi', JSON.stringify(bdi)) } catch { /* bdi optional */ }
        try { setMeta(mind.db, 'last.mental', JSON.stringify({ at: new Date(nowMs).toISOString(), query: String(query).slice(0, 120), trace: msel.trace, evidence: ev.items, states: msel.states.map((x) => x.slotKey), episodes: msel.episodes.map((x) => x.ref) })) } catch { /* ignore */ }
      } catch { /* selector must not break injection */ }
    }

    if (band) {
      const eb = emotionBrief({ actual: band === 'low' ? '低落' : band === 'high' ? '不错' : '平静', context: audienceRole === 'stranger' ? 'public' : 'private' })
      if (eb) add('emotion_truth', eb, 51)
    }
    let injected = ''
    if (query) {
      try {
        const rec = mind.memory.recall({ query, k: kk, recordAccess: false, audienceRole })
        injected = rec.data?.injected ?? ''
      } catch {
        injected = ''
      }
      try { const cue = cueBrief(mind.db, { query, kek: mind.kek, limit: 2, emotion: band }); if (cue) injected = [injected, cue].filter(Boolean).join('\n') } catch { /* cue is optional */ }
    }
  // 按人注入：query 里点到了谁，就补一小段【关于他/她】
  let personText = ''
  if (query) {
    try {
      const persons = listPersons(mind.db).map((p) => ({ ...p, aliases: (() => { try { return JSON.parse(p.aliases_json || '[]') } catch { return [] } })() }))
      let hits = findEntityMentions(query, persons.filter((p) => p.role !== 'owner')).slice(0, ctx.personLimit).map((h) => persons.find((p) => p.id === h.id)).filter(Boolean)
      if (!hits.length) { const ref = resolveReference({ query, persons, lastPersonId: getMeta(mind.db, 'last.person', '') }); if (ref.ok) hits = [ref.person] }
      if (hits.length) { try { setMeta(mind.db, 'last.person', hits[0].id) } catch { /* ignore */ } }
      const blocks = []
      for (const p of hits) {
        const full = getPerson(mind.db, p.id, { kek: mind.kek })
        const facts = (full?.facts ?? []).filter((f) => canAccess((() => { try { return JSON.parse(full?.profile_json || '{}').role } catch { return 'friend' } })(), f.sensitivity)).slice(0, 6)
        const profile = (() => { try { return JSON.parse(full?.profile_json || '{}') } catch { return {} } })()
        const imp = impressionOf(mind.db, p.id)
        const parts = []
        if (profile.relation) parts.push('关系：' + String(profile.relation).slice(0, 160))
        if (profile.role || profile.stage) parts.push('角色/阶段：' + [profile.role, profile.stage].filter(Boolean).join('/'))
        if (facts.length) parts.push('事实：' + facts.map((f) => factLine(f)).join('；'))
        const impKeys = Object.keys(imp ?? {})
        if (impKeys.length) parts.push('印象：' + impKeys.map((d) => d + ' ' + Number(imp[d]).toFixed(2)).join('、'))
        const lessons = listLessons(mind.db, p.id, { limit: 2 })
        if (lessons.length) parts.push('她自己的话：' + lessons.map((x) => String(x.text).slice(0, 120)).join(' / '))
        const episodes = episodesFor(mind.db, p.id, { limit: 3 })
        if (episodes.length) parts.push('共同经历：' + episodes.map((e) => String(e.summary || '').slice(0, 80)).filter(Boolean).join('；'))
        if (parts.length) blocks.push('【关于' + p.name + '】' + parts.join('。').slice(0, 420))
      }
      personText = blocks.join('\n')
    } catch {
      personText = ''
    }
  }
  if (!personText && query && /她|他|对方|那个人/.test(String(query))) {
    injected = [injected, '【指代】对方用了“她/他/对方”但没有明确名字；如果不确定指谁，先问一句，不要猜。'].filter(Boolean).join('\n')
  }
  if (mind.card && query) {
    const ctxs = searchContext(mind.card, query, { limit: ctx.worldLimit })
    if (ctxs.length) injected = [injected, '【资料】' + ctxs.map((x) => x.text).join('；').slice(0, 600)].filter(Boolean).join('\n')
  }
  if (personText) injected = [injected, personText].filter(Boolean).join('\n')
  if (query) { const idx = memoryIndexBrief(mind, { maxChars: ctx.indexChars, personLimit: ctx.personLimit }); if (idx) injected = [injected, idx].filter(Boolean).join('\n') }
  const habitText = habitBrief(mind.db)
  if (habitText) injected = [injected, habitText].filter(Boolean).join('\n')
    const packed = packBlocks(bits, { maxChars: ctx.stateChars })
    const asm = assemble({
      constitution: undefined,
      identity,
      state: packed.text,
      memory: { text: injected },
      persist: false,
    })
    try { setMeta(mind.db, 'lastCitation', JSON.stringify({ at: new Date().toISOString(), query: String(query ?? '').slice(0, 120), used: (asm.used ?? []).slice(0, 3) })) } catch { /* ignore */ }
    return { prefix: asm.prefix, tail: asm.tail, used: asm.used, budget: asm.budget, hashes: asm.hashes, dropped: asm.dropped, stateDropped: packed.dropped }
  } catch (error) {
    return { prefix: '', tail: '', error: String(error.message ?? error) }
  }
}


/** v65：自然聊天先过门，再决定是否落候选。 */
export function captureAutoFacts(mind, text) {
  const gate = classifyUtterance(text)
  if (!gate.capture) return []
  const cmds = extractExplicitMemoryCommands(text)
  if (cmds.length) return cmds.map((f) => { const tm = parseTemporal(f.text || text); return { ...f, importance: Math.max(Number(f.importance) || 0, 0.9), type: tm.scope === 'scheduled' || tm.scope === 'temporary' ? 'episodic' : 'semantic', occurredAt: tm.occurredAt ?? undefined } })
  const out = extractExplicitFacts(text).map((f) => {
    const tm = parseTemporal(f.text || text)
    return {
      ...f,
      importance: Math.max(Number(f.importance) || 0, gate.importance || 0.5),
      type: tm.scope === 'temporary' || tm.scope === 'scheduled' ? 'episodic' : 'semantic',
      occurredAt: tm.occurredAt ?? undefined,
      validUntil: tm.validUntil ?? undefined,
    }
  })
  if (!out.length && (gate.durability === 'durable' || gate.durability === 'scheduled')) {
    out.push({
      text: String(text).slice(0, 300),
      gist: String(text).replace(/\s+/g, ' ').slice(0, 50),
      importance: 0.4,
      salience: 0.3,
      explicit: false,
      type: 'episodic',
      occurredAt: parseTemporal(text).occurredAt ?? undefined,
      sensitivity: 'personal',
    })
  }
  try {
    for (const f of out) {
      if (!f.factKey || !f.value) continue
      const same = mind.db.prepare("SELECT id FROM memories WHERE fact_key = ? AND value = ? AND lifecycle != 'deleted' AND epistemic_axis = 'current'").get(f.factKey, f.value)
      if (same) { f._skip = true; continue }
      if (!String(f.factKey).startsWith('preference.')) continue
      const opposite = f.factKey === 'preference.like' ? 'preference.dislike' : 'preference.like'
      const old = mind.db.prepare("SELECT id FROM memories WHERE fact_key = ? AND value = ? AND lifecycle != 'deleted' AND epistemic_axis = 'current'").get(opposite, f.value)
      if (old) mind.db.prepare("UPDATE memories SET epistemic_axis = 'superseded' WHERE id = ?").run(old.id)
    }
  } catch { /* 旧库缺列时不影响写入 */ }
  return out.filter((f) => !f._skip)
}

/**
 * 工具的**参数规格**（DSH `ParameterSchemaSpec`：每个字段自带 required/description）。
 * 返回纯数据，便于在任何环境下校验。
 * @param {{mind:object}} args
 */
export function toolSpecs(args) {
  const { mind } = args
  const envelope = (fn) => async (input, exec) => {
    try {
      const res = await fn(input ?? {})
      const text = typeof res === 'string' ? res : JSON.stringify(res.data ?? res)
      return { ok: true, text }
    } catch (error) {
      return { ok: false, text: `失败：${error.message}（${error.code ?? 'INTERNAL'}）` }
    }
  }
  const out = {
    // 输出 schema 必须符合宿主的 **value schema DSL**（`@deepseek-ai/dsh-tools/schema`）：
    // 对象节点只允许 `type` / `properties` / `additionalProperties`（+ description/title/default/examples）。
    // 实测（2026-11-18）：
    //   `properties: { ok: { required: true } }` → 「required is not supported on type "boolean"」
    //   顶层 `required: [...]`                → 「schema.required is not supported by the value schema DSL」
    // 因此这里**不声明 required**，两个字段都可选。
    schema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        ok: { type: 'boolean', description: '是否成功' },
        text: { type: 'string', description: '给模型看的文本' },
      },
    },
    render: (argsIn, value) => [{ type: 'text', text: String(value?.text ?? '') }],
  }

  const list = [
    {
      name: 'mind_recall',
      description:
        '检索她的长期记忆。返回命中的条目与她“想起来”的片段；被她撤回或已删除的内容不会出现。',
      parameters: {
        query: { type: 'string', required: true, description: '检索线索（自然语言）' },
        k: { type: 'integer', description: '想要几条，默认 5' },
        person: { type: 'string', description: '只召回与这个人有关的记忆（名字）' },
      },
      output: out,
      execute: envelope((input) => mind.memory.recall({ query: input.query, k: input.k ?? 5, person: input.person })),
      presentCall: (input) => ({ card: 'generic', title: `回忆：${input.query}`, kind: 'other', rawInput: input }),
    },
    {
      name: 'mind_fact',
      description: '按事实键精确取一条长期事实（例如 preference.like / profile.city）。比语义回忆更确定，查不到就返回空。',
      parameters: {
        fact_key: { type: 'string', required: true, description: '事实键，如 preference.like' },
        value: { type: 'string', description: '可选：进一步按值过滤' },
      },
      output: out,
      execute: envelope((input) => lookupFact(mind, { factKey: input.fact_key, value: input.value })),
      presentCall: (input) => ({ card: 'generic', title: '查事实：' + input.fact_key, kind: 'other', rawInput: input }),
    },
    {
      name: 'mind_remember',
      description:
        '记住一件事。重复内容会合并；敏感内容需要用户确认；原文里的一句话可用 quote 精确锚定。',
      parameters: {
        text: { type: 'string', required: true, description: '要记住的正文' },
        gist: { type: 'string', description: '一句话概括（可选）' },
        quote: { type: 'string', description: '原文中的一句话（必须是原文子串）' },
        sensitivity: {
          type: 'string',
          enum: ['normal', 'personal', 'sensitive', 'restricted'],
          description: '敏感级别，默认 personal',
        },
        fact_key: { type: 'string', description: '事实键，形如「对象.方面」' },
        value: { type: 'string', description: '事实值（配合 fact_key）' },
        person: { type: 'string', description: '这条记忆与谁有关（名字；不存在则建档）' },
        importance: { type: 'number', description: '重要性 0–1；>=0.7 会被保护' },
      },
      output: out,
      execute: envelope((input) =>
        mind.memory.rememberAsync({
          text: input.text,
          gist: input.gist,
          quote: input.quote,
          sensitivity: input.sensitivity ?? 'personal',
          factKey: input.fact_key,
          value: input.value,
          person: input.person,
          importance: input.importance,
          timeoutMs: 150,
        }),
      ),
      presentCall: (input) => ({ card: 'generic', title: '记住一件事', kind: 'other', rawInput: { text: input.text } }),
    },
    {
      name: 'mind_correct',
      description: '纠正一条旧记忆：旧条目标为「已被取代」，新建一条，两条都留痕。必须给证据引用。',
      parameters: {
        old_id: { type: 'string', required: true, description: '要纠正的记忆 id' },
        text: { type: 'string', required: true, description: '新的说法' },
        evidence: { type: 'array', required: true, description: '证据引用（记忆 id 数组）', items: { type: 'string' } },
      },
      output: out,
      execute: envelope((input) =>
        mind.memory.correct({ oldId: input.old_id, text: input.text, evidence: input.evidence }),
      ),
      presentCall: (input) => ({ card: 'generic', title: '纠正一条记忆', kind: 'other', rawInput: input }),
    },
    {
      name: 'mind_forget',
      description:
        '忘记一条记忆。默认归档（可恢复）；hard=true 为删除（终态，不可恢复）。删除是她的隐私权，不需要理由。',
      parameters: {
        id: { type: 'string', required: true, description: '记忆 id' },
        hard: { type: 'boolean', description: '是否物理删除（终态）' },
        reason: { type: 'string', description: '原因（仅记录，不参与判定）' },
      },
      output: out,
      execute: envelope((input) => mind.memory.forget({ id: input.id, hard: Boolean(input.hard), reason: input.reason })),
      presentCall: (input) => ({
        card: 'generic',
        title: input.hard ? '彻底删除一条记忆' : '归档一条记忆',
        kind: 'other',
        rawInput: { id: input.id },
      }),
    },
    {
      name: 'mind_learn',
      description:
        '学一段外部文本（网页/帖子/聊天记录）。内容会被过滤、抽取、隔离；同主题多次出现才会成为兴趣。凭据与隐私内容会被拒收。',
      parameters: {
        text: { type: 'string', required: true, description: '要学的文本' },
        url: { type: 'string', description: '来源地址（可选）' },
        source_kind: { type: 'string', description: '来源类型，如 tieba/zhihu/web（可选）' },
      },
      output: out,
      execute: envelope((input) => {
        const r = ingestLearning(mind.db, {
          text: input.text,
          source: { url: input.url, kind: input.source_kind },
          memory: mind.memory,
          nowMs: Date.now(),
        })
        if (!r.ok) throw new Error(`学习失败：${r.reason}`)
        return r.report
      }),
      presentCall: (input) => ({ card: 'generic', title: '学习一段内容', kind: 'other', rawInput: input }),
    },
    {
      name: 'mind_tokens',
      description: '查这个人物卡今天/累计花了多少 token、每日预算、是否被禁言。',
      parameters: {},
      output: out,
      execute: envelope(() => {
        const cardId = args.config?.cards?.cardId ?? null
        let budget = 0
        try {
          if (cardId && args.cards) budget = Number(args.cards.list().find((c) => c.id === cardId)?.tokenBudgetPerDay ?? 0) || 0
        } catch {
          budget = 0
        }
        const stats = tokenStats(args.mind.db, { days: 7, tz: args.config?.tz ?? 'Asia/Hong_Kong' })
        const muted = budget > 0 && stats.today.total >= budget
        return { today: stats.today, total: stats.total, budget, muted, daily: stats.daily }
      }),
      presentCall: () => ({ card: 'generic', title: '查 token 用量', kind: 'other', rawInput: {} }),
    },
    {
      name: 'mind_report',
      description: '关于她自己的简报：成长阶段、立场、规矩、疤、主动性同意状态、投影是否一致。只读。',
      parameters: {},
      output: out,
      execute: envelope(() => mind.self.report({})),
      presentCall: () => ({ card: 'generic', title: '她的自述', kind: 'other', rawInput: {} }),
    },
    {
      name: 'mind_persona',
      description: '读取人格视图（19 维、可注入项、立场、规矩、人格文档字数）。只读，不能改。',
      parameters: {},
      output: out,
      execute: envelope(() => mind.persona.get({})),
      presentCall: () => ({ card: 'generic', title: '人格视图', kind: 'other', rawInput: {} }),
    },
    {
      name: 'mind_selfcheck',
      description: '自检：事件流/账本/数据库/密钥/指针/容量是否可信。只读；发现问题会给下一步。',
      parameters: {
        tier: { type: 'string', enum: ['L0', 'L1', 'L2'], description: '新鲜度档位，默认 L1' },
      },
      output: out,
      execute: envelope((input) => mind.health.check({ tier: input.tier ?? 'L1', diagnose: true })),
      presentCall: () => ({ card: 'generic', title: '自检', kind: 'other', rawInput: {} }),
    },
    {
      name: 'mind_backup',
      description: '生成一份备份（不含密钥与明文载荷）。返回包路径与三个切点。',
      parameters: { label: { type: 'string', description: '可选标签，用于区分多次备份' } },
      output: out,
      execute: envelope(async (input) => {
        const tier = mind.l2Client ? 'L2' : (mind.anchorPath ? 'L1' : 'L0')
        const b = createBackup({
          dataDir: mind.dataDir,
          label: input.label,
          freshnessTier: tier,
          anchorPath: mind.anchorPath ?? undefined,
        })
        if (b.ok && tier === 'L2' && mind.l2Client) {
          try { await mind.l2Client.pushHeads({ ...mind.l2Bindings, backup: backupDigest(b.dir), heads: b.manifest.cut.ledger_heads }) } catch (error) { b.warnings = [...(b.warnings ?? []), `L2 链头同步失败：${error.message}`] }
        }
        return {
          ok: b.ok,
          text: b.ok
            ? `备份完成：${b.dir}（${b.manifest.files.length} 个文件，events=${b.manifest.cut.events_last_sequence}，sem=${b.manifest.cut.sem_commit_seq}）`
            : `备份失败：${b.error}`,
          warnings: b.warnings,
        }
      }),
      presentCall: () => ({ card: 'generic', title: '生成备份', kind: 'other', rawInput: {} }),
    },
  ]
  if (args.cards) {
    list.push(...cardTools(args.cards, out, envelope, args.onCardsChanged))
  }
  return list
}

/**
 * 人物卡工具（只在卡模式下存在）。
 *
 * 造卡是**多轮对话**：模型先把信息问清楚，再一次性提交；
 * 本函数只负责"把字段写成卡 + 落库 + 回预览"，不替模型发问。
 *
 * @param {object} lib 卡库实例（createCardLibrary）
 * @param {object} out 共用输出 schema
 * @param {Function} envelope 统一执行信封
 */
function cardTools(lib, out, envelope, onCardsChanged) {
  return [
    {
      name: 'mind_card_create',
      description:
        '新建一张人物卡。一张卡只能绑一个聊天窗口，所以先把信息问清楚再提交：名字、她怎么称呼你、一句话性格、六维（0-100）、行为规则、说话方式与禁用词、喜欢讨厌、和你的关系。提交后卡是"未绑定"，下一个新窗口会领走它。',
      parameters: {
        name: { type: 'string', required: true, description: '卡的名字（她叫什么）' },
        one_line: { type: 'string', description: '一句话性格（她最核心的那一点）' },
        form: { type: 'string', description: '她怎么称呼你（如"你"）' },
        age: { type: 'string', description: '年龄（如"17 岁"）' },
        school: { type: 'string', description: '学校/身份' },
        warmth: { type: 'number', description: '温度 0-100（对人多热）' },
        rationality: { type: 'number', description: '理性 0-100' },
        initiative: { type: 'number', description: '主动 0-100' },
        humor: { type: 'number', description: '幽默 0-100' },
        patience: { type: 'number', description: '耐心 0-100' },
        verbosity: { type: 'number', description: '话量 0-100' },
        rules: { type: 'array', items: { type: 'string' }, description: '行为规则（她怎么做事）' },
        self_voice: { type: 'string', description: '自称（如"我"）' },
        address: { type: 'string', description: '她称呼你（如"文俊"）' },
        sentence_length: { type: 'string', description: '句长习惯（如"很短，一句一个意思"）' },
        banned: { type: 'array', items: { type: 'string' }, description: '禁用词（她绝不说的话）' },
        examples: { type: 'string', description: '例句（语感基准）' },
        likes: { type: 'array', items: { type: 'string' }, description: '喜欢的东西' },
        dislikes: { type: 'array', items: { type: 'string' }, description: '讨厌的东西' },
        relation_you: { type: 'string', description: '你和她的关系（如"朋友，认识三年"）' },
      },
      output: out,
      execute: envelope(async (input) => {
        const traits = {}
        for (const k of ['warmth', 'rationality', 'initiative', 'humor', 'patience', 'verbosity']) {
          if (input[k] !== undefined) traits[k] = input[k]
        }
        const markdown = buildCardMarkdown({
          name: input.name,
          form: input.form,
          age: input.age,
          school: input.school,
          oneLine: input.one_line,
          traits,
          rules: input.rules ?? [],
          voice: {
            self: input.self_voice,
            address: input.address,
            length: input.sentence_length,
            banned: input.banned ?? [],
            examples: input.examples,
          },
          likes: input.likes ?? [],
          dislikes: input.dislikes ?? [],
          relationYou: input.relation_you,
        })
        const made = lib.create({ markdown })
        // 新卡 → 立刻出现在模式列表（HMR 热重载，不用重启）
        let preset = null
        try {
          preset = typeof onCardsChanged === 'function' ? onCardsChanged() : null
        } catch (error) {
          preset = { error: error.message }
        }
        const brief = lib.brief(made.id, { maxChars: 1400 })
        return {
          ok: true,
          data: {
            id: made.id,
            name: made.name,
            briefChars: brief.chars,
            preview: brief.text.slice(0, 320),
            preset,
            next: '新开一个聊天窗口即可领到这张卡；同一张卡不能再给第二个窗口',
          },
        }
      }),
      presentCall: (input) => ({ card: 'generic', title: '新建人物卡', kind: 'other', rawInput: { name: input.name } }),
    },
    {
      name: 'mind_card_list',
      description: '列出卡库里的人物卡：哪些已绑定（对应哪个会话）、哪些还空着。只读。',
      parameters: {},
      output: out,
      execute: envelope(() => {
        const cards = lib.list().map((c) => ({
          id: c.id,
          name: c.name,
          bound: Boolean(c.sessionId),
          session: c.sessionId ?? null,
          briefChars: lib.brief(c.id).chars,
        }))
        return { ok: true, data: { stats: lib.stats(), cards } }
      }),
      presentCall: () => ({ card: 'generic', title: '人物卡列表', kind: 'other', rawInput: {} }),
    },
  ]
}


/**
 * 稳定前缀：宪法 + 身份锚（逐字节稳定，不随时间变化）。
 * @param {object} mind
 * @param {object} identity
 */
export function personaPrefix(mind, identity) {
  try {
    const p = mind.persona.get({ identity })
    return p.data?.doc?.text ?? ''
  } catch {
    return ''
  }
}

/**
 * 动态尾部：状态卡 + 记忆包（每轮重算）。
 */
export function tailContext(mind, { identity, query, k } = {}) {
  try {
    const parts = []
    const st = mind.self.report({})
    if (st.data?.stage?.current) parts.push(`【阶段】${st.data.stage.current}`)
    if (query) {
      const rec = mind.memory.recall({ query, k: k ?? 8 })
      if (rec.data?.injected) parts.push(`【你记得的事】\n${rec.data.injected}`)
    }
    return parts.join('\n\n')
  } catch {
    return ''
  }
}

/**
 * 非 DSH 环境的最小 defineTool 替身。
 *
 * 它必须**产出与宿主 DSL 兼容的 schema**，否则在「宿主包解析不到、但 `ctx.tools.register`
 * 是真实实现」的组合下会直接抛错（2026-11-18 实测：author schema 里的按属性 `required`
 * 被 `assertSupportedJsonSchema` 拒绝，导致整批工具注册失败）。
 *
 * 转换规则（对齐 `@deepseek-ai/dsh-tools` 的 value schema DSL）：
 * - 对象节点只保留 `type` / `properties` / `additionalProperties`（+ description/title/default/examples）；
 * - 按属性的 `required: true` → 丢弃（DSL 不声明必填）；
 * - 缺 `additionalProperties` 时补 `false`。
 *
 * @param {object} node author schema
 * @returns {object} DSL 兼容 schema
 */
function toDslSchema(node) {
  if (!node || typeof node !== 'object') return { type: 'string' }
  const out = {}
  for (const key of ['description', 'title', 'default', 'examples']) {
    if (Object.hasOwn(node, key)) out[key] = node[key]
  }
  switch (node.type) {
    case 'object': {
      out.type = 'object'
      out.additionalProperties = typeof node.additionalProperties === 'boolean' ? node.additionalProperties : false
      if (node.properties && typeof node.properties === 'object') {
        out.properties = {}
        for (const [k, v] of Object.entries(node.properties)) out.properties[k] = toDslSchema(v)
      }
      break
    }
    case 'array': {
      out.type = 'array'
      out.items = toDslSchema(node.items ?? { type: 'string' })
      break
    }
    default: {
      out.type = node.type ?? 'string'
      if (node.type === 'integer' || node.type === 'number') {
        for (const key of ['minimum', 'maximum']) if (Object.hasOwn(node, key)) out[key] = node[key]
      }
      if (Array.isArray(node.enum)) out.enum = [...node.enum]
    }
  }
  return out
}

const SHIM = {
  defineTool(options) {
    const tool = { ...options }
    if (options?.output?.schema) {
      tool.output = { ...options.output, schema: toDslSchema(options.output.schema) }
    }
    if (options?.parameters) {
      // 参数是 ParameterSchemaSpec（每个字段自带 required），宿主的 defineTool 会转成 JSON Schema；
      // 替身没有这条路，至少要保证形状可用。
      const props = {}
      for (const [k, v] of Object.entries(options.parameters)) {
        const { required: _req, ...rest } = v ?? {}
        props[k] = toDslSchema(rest)
      }
      tool.parameters = { type: 'object', additionalProperties: false, properties: props }
    }
    return tool
  },
}

/**
 * 安全取服务。
 *
 * cordis 会**强制 inject**：在插件 fiber 里直接读 `ctx.systemPrompt` 会抛
 * 「cannot get property "systemPrompt" without inject」（实测 2026-11-18）。
 * 未声明 inject 的可选依赖必须走 `ctx.get(name)`，它返回 undefined 而不抛。
 * 自测用的普通对象上下文没有 `get`，此时退回属性访问。
 *
 * @param {object} ctx cordis 上下文或自测上下文
 * @param {string} name 服务名
 * @returns {any} 服务或 undefined
 */
export function service(ctx, name) {
  if (!ctx) return undefined
  if (typeof ctx.get === 'function') {
    try {
      return ctx.get(name)
    } catch {
      return undefined
    }
  }
  try {
    return ctx[name]
  } catch {
    return undefined
  }
}

/**
 * 插件挂载（宿主契约）。
 * @param {object} ctx Cordis 上下文
 * @param {object} config 部署配置
 */
function listExports(dataDir) {
  try {
    const dir = path.join(String(dataDir), 'export')
    if (!fs.existsSync(dir)) return []
    return fs
      .readdirSync(dir)
      .filter((n) => n.endsWith('.md') || n.endsWith('.json'))
      .sort()
      .reverse()
      .slice(0, 20)
      .map((n) => {
        const st = fs.statSync(path.join(dir, n))
        return { name: n, bytes: st.size, at: st.mtime.toISOString() }
      })
  } catch {
    return []
  }
}

/**
 * 自愈：卡绑定的会话在宿主里已经不存在（删了聊天）→ 释放这张卡。
 * @param {{lib:object, persistence:object|null, onChanged?:Function|null}} args
 * @returns {Promise<{checked:number, released:string[]}>}
 */
export async function healStaleBindings({ lib, persistence = null, onChanged = null } = {}) {
  const stale = []
  if (!lib || !persistence || typeof persistence.stat !== "function") return { checked: 0, stale, released: [] }
  for (const c of lib.list()) {
    if (!c.sessionId) continue
    try {
      const st = await persistence.stat(c.sessionId)
      // 保守：查不到只标记 stale，不自动解绑。
      // 关闭聊天后会话可能暂时查不到，但历史仍在；自动解绑会让用户"聊过的人消失"。
      if (st === undefined || st === null) stale.push({ id: c.id, name: c.name, sessionId: c.sessionId })
      } catch {
        /* 查不到就留到下次 */
      }
    }
    if (stale.length > 0 && typeof onChanged === "function") {
      try { onChanged() } catch { /* ignore */ }
    }
    return { checked: lib.list().filter((c) => c.sessionId).length, stale, released: [] }
  }

/** 读取一个 URL → 素材 → LLM 候选 → 升兴趣/表达；路由与调度共用。 */
export async function learnUrl({ lib, card, url, ctx, config = {}, source, browserFetch = fetchBrowserHtml } = {}) {
  const startedAt = Date.now()
  const rawUrl = String(url ?? '').trim()
  let u
  try { u = new URL(rawUrl) } catch { return { ok: false, error: 'bad_url' } }
  if (!isPublicHttpUrl(u.toString())) return { ok: false, error: 'bad_url' }
  const dataDir = lib.dataDirOf(card.id)
  if (withCardDbReadOnly(dataDir, (db) => { try { return isLearnPaused(db) } catch { return false } })) return { ok: false, error: 'learn_paused' }
  const budget = Number(card.tokenBudgetPerDay ?? 0) || 0
  if (budget > 0) {
    const stats = withCardDbReadOnly(dataDir, (db) => tokenStats(db, { tz: config.tz ?? 'Asia/Hong_Kong' }))
    if (stats && stats.today.total >= budget) return { ok: false, error: 'token_budget_exhausted' }
  }
  let html = ''
  let finalUrl = u.toString()
  const fr = await fetchPublicText(u.toString())
  if (fr.ok) { html = fr.text; finalUrl = fr.finalUrl ?? finalUrl }
  if ((sourceOf(finalUrl) === 'zhihu' || sourceOf(finalUrl) === 'nga') && /(请先登录|登录后查看|登录知乎|登录\s*NGA|sign\s*in)/i.test(String(html))) return { ok: false, error: 'login_required' }
  if (/(请求存在异常|40362|安全验证|访问被拒绝|当前请求存在异常)/i.test(String(html))) return { ok: false, error: 'source_blocked' }
  if (!html || html.length < 500) {
    try { html = await browserFetch(edgeProfileDir(dataDir), finalUrl, { waitForSelector: 'body' }) } catch { /* ignore */ }
  }
  if (!html) return { ok: false, error: 'fetch_failed' }
  if (/(请求存在异常|40362|安全验证|访问被拒绝|当前请求存在异常)/i.test(String(html))) return { ok: false, error: 'source_blocked' }
  if ((sourceOf(finalUrl) === 'zhihu' || sourceOf(finalUrl) === 'nga') && /(请先登录|登录后查看|登录知乎|登录\s*NGA|sign\s*in)/i.test(String(html))) return { ok: false, error: 'login_required' }
  const allow = withCardDbReadOnly(dataDir, (db) => { try { return learnSourceAllow(db) } catch { return [] } }) ?? []
  if (allow.length) { let host = ''; try { host = new URL(finalUrl).hostname.toLowerCase() } catch { host = '' }; const srcKey = sourceOf(finalUrl); if (!allow.some((x) => x === host || x === srcKey)) return { ok: false, error: 'source_not_allowed', host, source: srcKey } }
  const src = source && source !== 'web' ? source : sourceOf(finalUrl)
  const norm = normalizeArticle({ url: finalUrl, html, source: src, title: '' })
  if (norm.source === 'bilibili') {
    try { const c = await fetchBiliComments(finalUrl); if (c.ok && c.text) norm.text += '\n' + c.text } catch { /* ignore */ }
  }
  if (String(norm.text ?? '').trim().length < 40) return { ok: false, error: 'empty_content', url: finalUrl }
  if ((norm.source === 'zhihu' || norm.source === 'nga') && /(请先登录|登录后查看|登录知乎|登录\s*NGA|sign\s*in)/i.test(String(html))) return { ok: false, error: 'login_required' }
  const ing = withCardDb(dataDir, (db) => ingestArticle(db, { source: norm.source, url: norm.url, title: norm.title, author: norm.author, text: norm.text, nowMs: Date.now() }))
  if (!ing) return { ok: false, error: 'db_unavailable' }
  if (!ing.ok) return ing
  if (ing.duplicate) {
    const has = withCardDbReadOnly(dataDir, (db) => { try { return Number(db.prepare('SELECT COUNT(*) AS c FROM learn_candidates WHERE article_id = ?').get(ing.id)?.c ?? 0) } catch { return 0 } })
    if (has > 0) return { ok: true, duplicate: true, articleId: ing.id }
  }
  let usage = null
  const complete = createLlmComplete(ctx, { onUsage: (x) => { usage = x } })
  let core = null
  try { const p = lib.parse(card.id); core = { banned: p?.banned ?? [], identity: p?.identity ?? '', canon: p?.canon ?? '' } } catch { core = null }
  const ex = await extractCandidates({ title: norm.title, text: norm.text, source: norm.source, complete, core })
  if (ex.ok && isKnowledgeSite(finalUrl)) ex.styles = []
  if (ex.rejected?.length) {
    try { withCardDb(dataDir, (db) => recordPersonaAudit(db, { action: 'learn_core_conflict', before: {}, after: { rejected: ex.rejected.slice(0, 20) }, source: norm.url, nowMs: Date.now() })) } catch { /* ignore */ }
  }
  if (!ex.ok) {
    try { withCardDb(dataDir, (db) => { db.prepare('DELETE FROM learn_candidates WHERE article_id = ?').run(ing.id); db.prepare('DELETE FROM learn_articles WHERE id = ?').run(ing.id) }) } catch { /* ignore */ }
    return { ok: false, error: ex.reason, articleId: ing.id }
  }
  const stored = withCardDb(dataDir, (db) => {
    const s = storeCandidates(db, { articleId: ing.id, interests: ex.interests, styles: ex.styles, stances: ex.stances, nowMs: Date.now() })
    const topics = [...new Set((ex.interests ?? []).map((x) => x.topic).filter(Boolean))]
    const promoted = topics.map((x) => promoteInterest(db, { topic: x, nowMs: Date.now() })).filter((x) => x.ok)
    if (promoted.length) { try { nudgeTraitsForLearning(db, { nowMs: Date.now(), delta: 0.1, reason: '学习到新兴趣' }) } catch { /* ignore */ } }
    if (usage) { try { recordTokenUsage(db, usage, { tz: config.tz ?? 'Asia/Hong_Kong' }) } catch { /* ignore */ } }
    return { s, promoted: promoted.length }
  })
  try { withCardDb(dataDir, (db) => recordAudit(db, 'browse', { url: norm.url, ms: Date.now() - startedAt, stored: stored?.s?.stored ?? 0, promoted: stored?.promoted ?? 0, tokens: usage?.totalTokens ?? null })) } catch { /* ignore */ }
  return { ok: true, articleId: ing.id, stored: stored?.s?.stored ?? 0, promoted: stored?.promoted ?? 0, interests: ex.interests ?? [], styles: ex.styles ?? [], stances: ex.stances ?? [], ms: Date.now() - startedAt }
}

/** 处理每张卡队列里的下一条；定时器与手动按钮共用。 */
export async function runLearnQueueOnce({ lib, ctx, config = {}, limit = 1, runner = learnUrl, manual = false, discoverBili = discoverBilibili, discoverTiebaFn = discoverTieba } = {}) {
  let done = 0
  const results = []
  for (const card of lib.list()) {
    if (done >= limit) break
    const dataDir = lib.dataDirOf(card.id)
    withCardDb(dataDir, (db) => { try { markLearnScan(db, Date.now()) } catch { /* ignore */ } })
    if (!manual) {
      const state = withCardDbReadOnly(dataDir, (db) => { try { return { auto: isLearnAuto(db), last: learnLastAutoMs(db), interval: learnIntervalMs(db) } } catch { return null } })
      if (!state?.auto) continue
      const now = Date.now()
      if (state.last && now - state.last < state.interval) continue
      if (withCardDbReadOnly(dataDir, (db) => { try { return isBusy(db, { nowMs: Date.now() }) } catch { return false } })) continue
    }
    let q = withCardDb(dataDir, (db) => nextQueue(db))
    if (!q && !manual) {
      const terms = withCardDb(dataDir, (db) => { try { return listLearned(db).interests.map((x) => x.topic).filter(Boolean) } catch { return [] } })
      const forum = withCardDbReadOnly(dataDir, (db) => { try { return learnForum(db) } catch { return '' } }) ?? ''
      const injected = discoverBili !== discoverBilibili || discoverTiebaFn !== discoverTieba
      if (injected) {
        const d = await discoverBili({ terms, limit: 3 }).catch(() => ({ ok: false, items: [] }))
        if (d.ok) for (const x of d.items ?? []) withCardDb(dataDir, (db) => addQueue(db, { url: x.url, source: 'bilibili', nowMs: Date.now() }))
        q = withCardDb(dataDir, (db) => nextQueue(db))
        if (!q && forum) {
          const tr = await discoverTiebaFn({ forum, terms, limit: 3, fetchForum: async (kw) => await fetchForum(kw) }).catch(() => ({ ok: false, items: [] }))
          if (tr.ok) for (const x of tr.items ?? []) withCardDb(dataDir, (db) => addQueue(db, { url: x.url, source: 'tieba', nowMs: Date.now() }))
          q = withCardDb(dataDir, (db) => nextQueue(db))
        }
      } else {
        const sources = withCardDbReadOnly(dataDir, (db) => { try { return learnDiscoverySources(db) } catch { return [] } }) ?? []
        const d = await discoverFromSources({ sources, terms, limit: 3, forum, deps: { fetchImpl: globalThis.fetch, fetchForum: async (kw) => await fetchForum(kw) } }).catch(() => ({ ok: false, items: [] }))
        for (const x of d.items ?? []) withCardDb(dataDir, (db) => addQueue(db, { url: x.url, source: x.source ?? 'web', nowMs: Date.now() }))
        q = withCardDb(dataDir, (db) => nextQueue(db))
      }
    }
    if (!q) { if (!manual) withCardDb(dataDir, (db) => markLearnAutoRun(db, Date.now())); continue }
    let r
    try {
      withCardDb(dataDir, (db) => { try { beginActivity(db, { kind: 'learn', ref: q.url, note: '学习：' + String(q.url).slice(0, 80), force: true, nowMs: Date.now() }) } catch { /* ignore */ } })
      r = await runner({ lib, card, url: q.url, ctx, config, source: q.source })
    } catch (error) { r = { ok: false, error: String(error.message ?? error) } } finally { withCardDb(dataDir, (db) => { try { endActivity(db, { note: '学习结束', nowMs: Date.now() }) } catch { /* ignore */ } }) }
    const attempts = Number(q.attempts ?? 0)
    const failStatus = r?.error === 'learn_paused' ? 'pending' : (attempts < 1 ? 'pending' : 'failed')
    withCardDb(dataDir, (db) => markQueue(db, { id: q.id, status: r?.ok ? 'done' : failStatus, note: r?.error ?? '' }))
    results.push({ cardId: card.id, url: q.url, ...r })
    done += 1
    if (!manual) withCardDb(dataDir, (db) => markLearnAutoRun(db, Date.now()))
  }
  return { ok: true, done, results }
}

export async function apply(ctx, config = {}) {
  // presence 配置：模型与投递通道优先用宿主显式注入；未注入时走宿主的 llm 与 sessionController。
  function hostPresenceCompose(pctx = {}) {
    const complete = createLlmComplete(ctx, { maxTokens: 160, temperature: 0.9 })
    let prefix = ''
    try { prefix = buildInjection(mind, { identity: config.identity }).prefix || personaPrefix(mind, config.identity) } catch { prefix = personaPrefix(mind, config.identity) }
    const system = [prefix, '现在是你主动想找对方说一句话，不是回复对方。要求：一两句，口语、具体，不编造共同经历，不催促、不施压、不说“我一直在等你”，不提系统或提示词；只输出要发的话。'].filter(Boolean).join('\n\n')
    const parts = []
    const tz = config.tz ?? 'Asia/Hong_Kong'
    try { parts.push('现在：' + new Date(Number(pctx.nowMs) || Date.now()).toLocaleString('zh-CN', { timeZone: tz, hour12: false })) } catch { /* ignore */ }
    if (Array.isArray(pctx.notes) && pctx.notes.length) {
      const notes = pctx.notes.map((n) => (typeof n === 'string' ? n : n?.display)).filter(Boolean).slice(0, 4)
      if (notes.length) parts.push('你惦记的事：' + notes.join('；'))
    }
    if (Array.isArray(pctx.appointments) && pctx.appointments.length) {
      const aps = pctx.appointments.map((a) => a?.title ?? a?.text ?? '').filter(Boolean).slice(0, 2)
      if (aps.length) parts.push('到点的约定：' + aps.join('；'))
    }
    if (pctx.energy != null) parts.push('当前精力：' + Number(pctx.energy).toFixed(2))
    try {
      const rep = mind.self.report({}).data
      const mood = rep?.mood?.expression?.band
      if (mood) parts.push('此刻心情：' + (mood === 'low' ? '有点低落' : mood === 'high' ? '不错' : '平静'))
    } catch { /* ignore */ }
    return complete({ system, user: parts.join('\n') || '你想主动跟对方说句话。' })
  }

  async function hostPresenceDeliver({ text, intentId } = {}) {
    const sid = (() => { try { return getMeta(mind.db, 'session.last', '') || '' } catch { return '' } })() || String(config.presence?.sessionId ?? '')
    if (!sid) return { delivered: false, reason: 'target_session_missing', definitelyNotSent: true }
    const r = await deliverToSession({ controller: ctx.get('sessionController'), sessionId: sid, text, nowMs: Date.now() })
    if (r.ok) return { delivered: true, intentId }
    const certain = ['target_session_missing', 'host_unavailable', 'resolve_failed', 'followup_unavailable'].includes(r.error)
    return { delivered: false, reason: r.error ?? 'deliver_failed', definitelyNotSent: certain }
  }

  const presenceRequested = config.presence?.enabled === true
  const presenceConfig = config.presence
    ? {
        ...config.presence,
        model: config.presence.compose ? { compose: config.presence.compose } : presenceRequested ? { compose: hostPresenceCompose } : undefined,
        deliver: config.presence.deliver ?? (presenceRequested ? hostPresenceDeliver : undefined),
      }
    : undefined

  // 模式实例（profile 里每张卡一条 preset）：直接用它自己那张卡的目录，
  // 绝不去开全局库——否则多个模式实例会抢同一个 dataDir 的写锁（实测会 POLICY_DENIED）。
  const presetCardId = config.cards?.cardId ?? null
  const roomMode = config.roomMode === true || config.room?.mode === 'room'
  const cardRootEarly = config.cards?.root ?? resolveHome().dir
  const mindDataDir = presetCardId ? path.join(cardRootEarly, 'cards', presetCardId, 'data') : config.dataDir

  const mind = createMind({
    dataDir: mindDataDir,
    keystore: config.keystore,
    tz: config.tz,
    coreId: config.coreId,
    readOnly: Boolean(config.readOnly),
    systemEvents: config.systemEvents !== false,
    anchorPath: config.anchorPath,
    presence: presenceConfig,
  })

  mind.contextConfig = config.context ?? {}
  try { const w = wakeCheck(mind, { nowMs: Date.now() }); setMeta(mind.db, 'wake.last', JSON.stringify(w)); setMeta(mind.db, 'wake.pending', '1') } catch { /* 自检失败不阻断启动 */ }
  const mounted = { tools: 0, sections: 0, promptService: false, defineTool: 'shim', dispose: false, l2: null, presence: null, jobs: null }
  const disposers = []
  const scheduleMindJobs = (m) => {
    if (config.readOnly || !m?.jobs) return null
    const pollMs = Math.max(250, Number(config.jobPollMs ?? 5000) || 5000)
    const started = m.jobs.start({ intervalMs: pollMs, immediate: false })
    const nowMs = Date.now()
    if (config.growth?.enabled !== false) {
      const intervalMs = Math.max(60000, Number(config.growth?.intervalMs ?? 6 * 3600 * 1000) || 6 * 3600 * 1000)
      m.jobs.enqueue({ kind: 'growth.review', repeatMs: intervalMs, dedupeKey: 'recurring', runAt: nowMs + intervalMs, nowMs })
    }
    if (config.memoryRepair?.enabled !== false) {
      const intervalMs = Math.max(60000, Number(config.memoryRepair?.intervalMs ?? 3600 * 1000) || 3600 * 1000)
      m.jobs.enqueue({ kind: 'memory.repair', repeatMs: intervalMs, dedupeKey: 'recurring', runAt: nowMs + intervalMs, nowMs })
    }
    return { ...m.jobs.snapshot(), ...started }
  }
  if (!config.readOnly && mind.jobs) {
    try {
      mounted.jobs = scheduleMindJobs(mind)
    } catch (error) {
      mounted.jobs = { error: error.message }
    }
  }
  const backupTierFor = (requested) => {
    if (requested === 'L0' || requested === 'L1' || requested === 'L2') return requested
    if (mind.l2Client) return 'L2'
    if (mind.anchorPath) return 'L1'
    return 'L0'
  }

  let napcatIngress = null
  if (!config.readOnly) {
    try {
      const qqCfg = getChannelConfig(mind.db).channels?.qq ?? {}
      if (qqCfg.enabled === true || config.napcatIngress?.enabled === true) {
        napcatIngress = await startNapcatIngress({
          dataDir: mind.dataDir,
          db: mind.db,
          port: config.napcatIngress?.port ?? qqCfg.ingressPort ?? 3010,
          configProvider: () => getChannelConfig(mind.db).channels?.qq ?? {},
          onInbound: async (event, accepted) => {
            const cc = getChannelConfig(mind.db).channels?.qq ?? {}
            if (cc.autoReply !== true) return
            const item = getInbox(mind.db, accepted.id)
            if (!item) return
            const complete = createLlmComplete(ctx, { maxTokens: Math.max(80, Math.min(500, Number(cc.maxReplyChars ?? 200))) })
            const history = conversationHistory(mind.db, { channel: 'qq', conversationId: item.conversation_id, maxChars: cc.contextChars ?? 1200 })
            const prompt = (history.length ? '最近对话：\n' + history.map((x) => (x.role === 'me' ? '我：' : '对方：') + x.text).join('\n') + '\n' : '') + String(item.text ?? '').slice(0, 1200)
            const text = String(await complete({ system: channelReplySystem(item), user: prompt }) ?? '').trim().slice(0, Number(cc.maxReplyChars ?? 500))
            if (!text) return
            await replyToInbox({ db: mind.db, registry: channelRegistry, inboxId: item.id, text })
          },
        })
        mounted.napcatIngress = napcatIngress.ok ? { url: napcatIngress.url, port: napcatIngress.port } : { error: napcatIngress.reason }
      }
    } catch (error) { mounted.napcatIngress = { error: error.message } }
  }

    // 0e) 只读状态接口（§9.5 / §12.5）：默认关闭；只绑回环、要令牌、只 GET
    if (!presetCardId && config.expose?.enabled) {
      try {
        let cached = null
        let cachedAt = 0
        const stateProvider = () => {
          const now = Date.now()
          if (cached && now - cachedAt < 500) return cached
          let stage = null
          let promisesOpen = 0
          try {
            stage = mind.self.report({}).data?.stage?.current ?? null
          } catch {
            stage = null
          }
          try {
            promisesOpen = promiseSummary(mind.db).open
          } catch {
            promisesOpen = 0
          }
          let lastSilentReason = null
          let consecutiveSilent = 0
          let mood = null
          try {
            const events = readEvents(path.join(mind.dataDir, 'events.jsonl')).events
            for (let i = events.length - 1; i >= 0; i -= 1) {
              const note = String(events[i].note ?? '')
              if (note.startsWith('proactive-silent:')) {
                lastSilentReason = note.slice('proactive-silent:'.length)
                break
              }
            }
            const row = mind.db.prepare("SELECT v FROM meta WHERE k = 'presence.consecutive_silent'").get()
            consecutiveSilent = Number(row?.v ?? 0) || 0
            mood = expressionOf(deriveMood({ events, nowMs: now }))
          } catch {
            lastSilentReason = null
          }
          let queue = { pending: 0, failed: 0 }
          try {
            const qc = queueCounts(mind.db)
            queue = { pending: qc.pending, failed: qc.failed }
          } catch {
            queue = { pending: 0, failed: 0 }
          }
          cached = { stage, mood, promises: { open: promisesOpen }, lastSilentReason, consecutiveSilent, queue }
          cachedAt = now
          return cached
        }
        const started = await startStateServer({
          port: config.expose.port ?? 0,
          tokenTtlMs: config.expose.tokenTtlMs,
          stateProvider,
        })
        if (started.ok) {
          mounted.expose = { enabled: true, host: started.host, port: started.port, url: started.url, token: started.token, expiresAt: started.expiresAt }
          disposers.push(() => started.stop())
        } else {
          mounted.expose = { enabled: false, error: started.reason }
        }
      } catch (error) {
        mounted.expose = { enabled: false, error: error.message }
      }
    }

  // 0a) 在场循环（宿主显式注入或默认走宿主的 llm / sessionController；缺一个就不启动并说明原因）
  if (config.presence?.enabled) {
    if (config.readOnly) {
      mounted.presence = { running: false, error: 'read_only' }
    } else {
      const hasCompose = typeof presenceConfig?.model?.compose === 'function'
      const hasDeliver = typeof presenceConfig?.deliver === 'function'
      if (!hasCompose || !hasDeliver) {
        mounted.presence = { running: false, error: !hasCompose ? 'missing_compose' : 'missing_deliver' }
      } else {
        try {
          const started = mind.presence.loopStart()
          mounted.presence = { running: started.data?.ok === true, intervalMs: mind.presence.runnerState().data.intervalMs }
          disposers.push(() => mind.presence.loopStop())
        } catch (error) {
          mounted.presence = { running: false, error: error.message }
        }
      }
    }
  }

  // 0) L2 协调服务（按配置在进程内启动；状态与私钥在 keystore 目录）
  if (config.l2?.enabled) {
    try {
      const { createEmbeddedL2 } = await import('./freshness/l2/index.js')
      const svc = await createEmbeddedL2({
        ksDir: config.l2.ksDir ?? config.keystore ?? path.join(process.env.USERPROFILE ?? process.cwd(), '.dsh-mind-keystore'),
        dataDir: mind.dataDir,
        port: config.l2.port ?? 0,
        serviceVersion: config.l2.version,
      })
      const client = createL2Client({ baseUrl: svc.url, pinnedPublicKeyB64: svc.publicKeyB64 })
      const bindings = {
        core: config.l2.core ?? config.coreId ?? 'core_local',
        boot: config.l2.boot ?? 'boot_local',
        version: config.l2.version ?? INTERFACE_VERSION,
      }
      try { mind.attachL2?.({ client, ...bindings }) } catch { /* attach failure surfaces through backup/restore */ }
      mind.l2Service = svc
      mind.l2Client = client
      mind.l2Bindings = bindings
      mounted.l2 = { url: svc.url, port: svc.port, keyId: svc.keyId, kind: svc.kind }
      disposers.push(() => svc.close())
      // 启动时把本机账本链头同步给协调服务（同键幂等，不会重复推进 revision）
      try {
        const heads = ledgerHeads(readLedger(layout(mind.dataDir).ledger).entries)
        if (heads.length) {
          const key = 'attach:' + heads.map((h) => `${h.chain_id}:${h.count}:${h.head_hash}`).sort().join('|')
          await client.settle({ key, heads })
        }
      } catch (error) {
        mounted.l2.syncError = error.message
      }
      if (mind.jobs) {
        const syncNow = Date.now()
        const q = mind.jobs.enqueue({ kind: 'sync.drain', repeatMs: 5000, dedupeKey: 'recurring', runAt: syncNow + 5000, nowMs: syncNow })
        disposers.push(() => mind.jobs.cancel(q.id))
      }
    } catch (error) {
      mounted.l2 = { error: error.message }
    }
  }

  // 1) 工具
  let defineTool = SHIM.defineTool
  // 解析顺序：显式模块路径（验收/自测用）→ 裸包名（DSH 内）→ 替身（其他环境）
  const candidates = [process.env.DSH_MIND_TOOLS_MODULE, '@deepseek-ai/dsh-tools'].filter(Boolean)
  for (const spec of candidates) {
    try {
      const target = spec.startsWith('@') ? spec : pathToFileURL(spec).href
      const mod = await import(target)
      if (typeof mod.defineTool === 'function') {
        defineTool = mod.defineTool
        mounted.defineTool = 'host'
        break
      }
    } catch {
      // 继续下一个候选
    }
  }
  const specs = toolSpecs({ mind, config })
  const toolsSvc = service(ctx, 'tools')

  /**
   * 卡模式（默认开启）：一张人物卡 = 一个会话 = 她。
   *
   * 依据用户 2026-11-18 的决定：
   * - 一个聊天窗口长期养一个她；卡绑过会话就**拒绝复用**；
   * - **卡用完了就什么都不注册**（B 方案），不自动造空白人；
   * - 每张卡有自己的记忆目录，互不污染。
   *
   * 注册全部发生在 `agent.ctx` 上（宿主文档指定的 per-agent 做法），
   * 随 agent 销毁而移除；插件卸载时由下面的 disposer 兜底。
   */
  const cardsEnabled = config.cards?.enabled !== false
  let cardLib = null
  if (cardsEnabled) {
    try {
      const libRoot = config.cards?.root ?? (presetCardId ? cardRootEarly : mind.dataDir)
      const lib = createCardLibrary({ root: libRoot })
  const channelRegistry = new ChannelRegistry()
  channelRegistry.register(createBiliAdapter())
  channelRegistry.register(createQqAdapter({ baseUrl: process.env.DSH_MIND_NAPCAT_URL ?? '', token: process.env.DSH_MIND_NAPCAT_API_TOKEN ?? '', configProvider: () => getChannelConfig(mind.db).channels?.qq ?? {} }))
  channelRegistry.register(createTiebaAdapter())
  channelRegistry.register(createNgaAdapter())
  channelRegistry.register(createWechatAdapter({ webhookUrl: process.env.DSH_MIND_WECHAT_WEBHOOK ?? '' }))
  channelRegistry.register(createDouyinAdapter())
  if (!config.readOnly) {
    const drainTimer = startChannelDrainTimer({ db: mind.db, registry: channelRegistry, intervalMs: config.channelDrainMs ?? 60000, limit: 10, jobs: mind.jobs })
    try { ctx.on('dispose', () => drainTimer.stop()) } catch { /* ignore */ }
  }
      cardLib = lib
      const pluginDir = path.dirname(fileURLToPath(import.meta.url))
      const seedDir = config.cards?.seedDir ?? path.join(pluginDir, '..', 'cards')
      const seeded = lib.stats().total === 0 ? lib.seedFrom({ dir: seedDir }) : { added: 0, skipped: 0, ids: [] }

      const cardMinds = new Map() // cardId → mind
        const outingCookies = new Map() // cardId → cookie（只存内存，不落盘）
      const bound = new Map() // sessionId → { card, disposers }

      /**
       * 把"未绑定的卡"同步成 profile 里的模式声明。
       *
       * 依据：dsh-hmr 监听 profile 的 cordis.patch.yml 并 recomposeProfile，
       * 所以写这个文件**不用重启**就生效；卡被领走后把它从块里撤掉，
       * 选择器里就再也看不到这个模式了。
       */
      const presetSync = () => {
        if (config.cards?.syncPresets === false) return { skipped: 'disabled_by_config' }
        try {
          const patchPath =
            config.cards?.profilePatch ??
            process.env.DSH_MIND_PROFILE_PATCH ??
            profilePatchPath(config.cards?.profile ?? 'desktop')
          if (!fs.existsSync(path.dirname(patchPath))) return { skipped: 'no_profile_dir', patchPath }
          const free = lib.freeCards().map((c) => {
            let oneLine = ''
            try {
              oneLine = lib.parse(c.id).oneLine ?? ''
            } catch {
              oneLine = ''
            }
            return { id: c.id, name: c.name, oneLine }
          })
          const r = syncPresetBlock({ patchPath, cards: free })
          return { ok: true, changed: r.changed, free: free.length, patchPath }
        } catch (error) {
          return { error: error.message }
        }
      }

      // ── 供客户端面板取数的 HTTP 路由（与 dsh-context 同一机制）──
      // 宿主 `connection.fetch.register({path, methods, requestBody, fetch})`；
      // 客户端同源 `fetch('api/dsh-mind/cards')`。比 Typert Remote 简单，且不需要构建步骤。
      //
      // 只在「非卡模式实例」注册：profile 顶层会加载一份全局实例负责路由；
      // 卡模式会话会再加载一份 agent 作用域实例，重复注册同一路径没有意义（还可能互相覆盖）。
      //
      // 关键：`connection` 是**别的插件提供的服务**，apply 时未必已就绪。
      // 同步 `ctx.get('connection')` 拿不到就会静默跳过 → 客户端拿到 404 的纯文本 "not found"。
      // 必须用 `ctx.inject([...], cb)`（dsh-context 也是这么写的）。
      let routedCount = 0
      const registerRoutes = (c) => {
        if (routedCount > 0) return // 幂等：同步与 inject 两条路径只生效一次
        const conn = c && typeof c.get === 'function' ? c.get('connection') : service(c, 'connection')
        if (!conn || !conn.fetch || typeof conn.fetch.register !== 'function') return
        const json = (obj) => new Response(JSON.stringify(obj), {
          headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
        })
        const cardRoutes = [
          {
            path: '/api/dsh-mind/cards',
            fetch: async (req) => {
              const body = await req.json().catch(() => ({}))
              const op = String(body?.op ?? 'list')
              if (op === 'personaCausality') return json(personaCausality(mind.db, { limit: body?.limit }))
              if (op === 'traitCandidates') return json({ ok: true, items: listTraitCandidates(mind.db, { status: body?.status, limit: body?.limit }) })
              if (op === 'traitCommit') return json(commitTraitCandidate(mind.db, { id: body?.id, nowMs: Date.now() }))
              if (op === 'list') {
                const tokenStatsMap = cardTokenSummary(lib.list().map((c) => ({ ...c, dataDir: lib.dataDirOf(c.id) })), { tz: config.tz })
                return json({
                  ok: true,
                  cards: lib.list().map((c) => ({
                    id: c.id,
                    name: c.name,
                    bound: Boolean(c.sessionId),
                    session: c.sessionId ?? null,
                    boundAt: c.boundAt ?? null,
                    detachedSession: c.detachedSession ?? null,
                    chars: lib.brief(c.id).chars,
                  })),
                  stats: lib.stats(),
                  cardStats: lib.cardStats(),
                  tokenStats: tokenStatsMap,
                  pending: lib.pendingDeletes(),
                })
              }
              if (op === 'purge') {
                const res = lib.purgePendingDeletes()
                return json({ ok: true, removed: res.removed, kept: res.kept, failed: res.failed, sync: presetSync() })
              }
              if (op === 'cancel') {
                const res = lib.cancelPendingDelete(String(body?.id ?? ''))
                return json(res.ok ? { ok: true } : { ok: false, error: res.reason })
              }
              if (op === 'create') {
                try {
                  const markdown = buildCardMarkdown(body?.spec ?? {})
                  const made = lib.create({ markdown })
                  // 造卡时填的关系：解析对象后写 sidecar
                  if (Array.isArray(body?.spec?.relations) && body.spec.relations.length > 0) {
                    const list = body.spec.relations.map((r) => {
                      const resolved = resolveSubject(mind.db, { subject_kind: r.subject_kind, subject_ref: r.subject_ref })
                      return makeRelation(r, resolved.ok ? resolved : {})
                    })
                    writeRelations(lib.cardsDir, made.id, list)
                  }
                  const sync = presetSync()
                  return json({ ok: true, id: made.id, name: made.name, chars: lib.brief(made.id).chars, sync })
                } catch (error) {
                  return json({ ok: false, error: error.message })
                }
              }
              if (op === 'aiReview') {
                try {
                  const llm = ctx.get('llm')
                  if (!llm || typeof llm.stream !== 'function') return json({ ok: false, error: 'llm_unavailable' })
                  const spec = body?.spec ?? null
                  if (!spec) return json({ ok: false, error: 'spec_required' })
                  const issues = (body?.issues ?? lintCard(spec).issues ?? []).slice(0, 12)
                  const providers = await llm.listProviders()
                  const provider = config.cards?.reviewProvider ?? providers[0]
                  if (!provider) return json({ ok: false, error: 'no_provider' })
                  const models = await llm.listModels(provider)
                  const model = config.cards?.reviewModel ?? models[0]?.id
                  if (!model) return json({ ok: false, error: 'no_model' })
                  const prompt = [
                    '你是人物卡编辑顾问。只输出 JSON，不要解释。',
                    '任务：根据「规则问题」给「当前卡」提字段级修改建议；最多 6 条。',
                    '硬规则：不改 name/age/school 等身份事实；不把规则改成禁词清单；不确定就返回空数组。',
                    '输出格式：[{"field":"oneLine|rules|voice.examples|world|reactions|dialogues","before":"...","after":"...","reason":"..."}]',
                    '当前卡：' + JSON.stringify(spec).slice(0, 4000),
                    '规则问题：' + JSON.stringify(issues.map((x) => ({ id: x.id, message: x.message, fix: x.fix }))).slice(0, 3000),
                  ].join('\n')
                  let text = ''
                  for await (const chunk of llm.stream({ provider, model, messages: [{ role: 'user', content: [{ type: 'text', text: prompt }] }] })) {
                    if (chunk?.type === 'text-delta' && typeof chunk.text === 'string') text += chunk.text
                  }
                  const cleaned = String(text).replace(/^```(?:json)?/i, '').replace(/```$/, '').trim()
                  let arr = []
                  try { arr = JSON.parse(cleaned) } catch { arr = [] }
                  if (!Array.isArray(arr)) arr = []
                  const allowed = new Set(['oneLine', 'rules', 'voice.examples', 'world', 'reactions', 'dialogues'])
                  const suggestions = arr.filter((x) => x && allowed.has(String(x.field)) && typeof x.after === 'string').slice(0, 6).map((x) => ({ field: String(x.field), before: String(x.before ?? '').slice(0, 500), after: x.after.slice(0, 2000), reason: String(x.reason ?? '').slice(0, 300) }))
                  return json({ ok: true, provider, model, suggestions })
                } catch (error) {
                  return json({ ok: false, error: error.message })
                }
              }
              if (op === 'templates') return json({ ok: true, templates: CARD_TEMPLATES.map((x) => ({ id: x.id, name: x.name, desc: x.desc })) })
if (op === 'template') {
  const spec = templateSpec(String(body?.id ?? ''))
  return json(spec ? { ok: true, spec } : { ok: false, error: 'template_not_found' })
}
if (op === 'behaviorAxes') return json({ ok: true, axes: behaviorAxes() })
if (op === 'inferScene') return json({ ok: true, ...inferFromScenes({ scenes: body?.scenes ?? {}, axes: body?.axes ?? {} }) })
                if (op === 'feedGen') {
  const card = lib.list().find((c) => c.id === String(body?.id ?? ''))
  if (!card) return json({ ok: false, error: 'card_not_found' })
  return json(withCardDb(lib.dataDirOf(card.id), (db) => generateFeed(db, { nowMs: Date.now(), name: card.name })) ?? { ok: false, error: 'card_db_missing' })
}
if (op === 'feedList') {
  const card = lib.list().find((c) => c.id === String(body?.id ?? ''))
  if (!card) return json({ ok: false, error: 'card_not_found' })
  return json({ ok: true, items: withCardDbReadOnly(lib.dataDirOf(card.id), (db) => listFeed(db)) ?? [] })
}
if (op === 'timelineFor') {
  const card = lib.list().find((c) => c.id === String(body?.id ?? ''))
  if (!card) return json({ ok: false, error: 'card_not_found' })
  return json({ ok: true, items: withCardDbReadOnly(lib.dataDirOf(card.id), (db) => timelineFor(db, { limit: body?.limit })) ?? [] })
}
if (op === 'onThisDay') {
  const card = lib.list().find((c) => c.id === String(body?.id ?? ''))
  if (!card) return json({ ok: false, error: 'card_not_found' })
  return json({ ok: true, items: withCardDbReadOnly(lib.dataDirOf(card.id), (db) => onThisDay(db, { nowMs: Date.now(), tz: config.tz ?? 'Asia/Hong_Kong' })) ?? [] })
}
if (op === 'journalGen') {
  const card = lib.list().find((c) => c.id === String(body?.id ?? ''))
  if (!card) return json({ ok: false, error: 'card_not_found' })
  return json(withCardDb(lib.dataDirOf(card.id), (db) => generateJournal(db, { nowMs: Date.now(), kek: mind.kek })) ?? { ok: false, error: 'card_db_missing' })
}
if (op === 'memoryBook') {
  const card = lib.list().find((c) => c.id === String(body?.id ?? ''))
  if (!card) return json({ ok: false, error: 'card_not_found' })
  return json(withCardDbReadOnly(lib.dataDirOf(card.id), (db) => buildMemoryBook(db, { name: card.name, title: body?.title, limit: body?.limit, nowMs: Date.now() })) ?? { ok: false, error: 'card_db_missing' })
}
if (op === 'relationHealth') {
  const card = lib.list().find((c) => c.id === String(body?.id ?? ''))
  if (!card) return json({ ok: false, error: 'card_not_found' })
  try {
    const rels = readRelations(lib.cardsDir, card.id).relations ?? []
    const episodes = withCardDbReadOnly(lib.dataDirOf(card.id), (db) => db.prepare('SELECT person_id, COUNT(*) AS c FROM person_episodes GROUP BY person_id').all()) ?? []
    const lessons = withCardDbReadOnly(lib.dataDirOf(card.id), (db) => db.prepare("SELECT person_id, COUNT(*) AS c FROM person_lessons WHERE status = 'active' GROUP BY person_id").all()) ?? []
    const mems = withCardDbReadOnly(lib.dataDirOf(card.id), (db) => db.prepare('SELECT person_id, COUNT(*) AS c FROM person_memories GROUP BY person_id').all()) ?? []
    const em = Object.fromEntries(episodes.map((x) => [x.person_id, x.c]))
    const lm = Object.fromEntries(lessons.map((x) => [x.person_id, x.c]))
    const mm = Object.fromEntries(mems.map((x) => [x.person_id, x.c]))
    return json({ ok: true, items: relationHealth({ relations: rels, episodesByPerson: em, lessonsByPerson: lm, memoriesByPerson: mm }) })
  } catch (error) { return json({ ok: false, error: error.message }) }
}
if (op === 'relationshipStages') {
  const card = lib.list().find((c) => c.id === String(body?.id ?? ''))
  if (!card) return json({ ok: false, error: 'card_not_found' })
  const rels = readRelations(lib.cardsDir, card.id).relations ?? []
  return json(stageBrief(rels))
}
if (op === 'affectBody') {
  const card = lib.list().find((c) => c.id === String(body?.id ?? ''))
  if (!card) return json({ ok: false, error: 'card_not_found' })
  const emo = advance(loadEmotion(mindFor(card).db), Date.now())
  const labels = affectLabels({ pleasure: emo?.layers?.primary?.pleasure ?? 0, arousal: emo?.layers?.primary?.arousal ?? 0, connection: emo?.layers?.primary?.connection ?? 0, dominance: emo?.layers?.primary?.dominance ?? 0 })
  const rels = readRelations(lib.cardsDir, card.id).relations ?? []
  const trust = deriveTrust({ relations: rels, emotion: emo })
  const accounts = accountSummary(mindFor(card).db)
  const combos = comboHits(labelsOf(emo), { trust: trust.score })
  const inner = deriveInnerDrive(emo, { nowMs: Date.now() })
  const conflict = conflictState(mindFor(card).db, { nowMs: Date.now(), relations: rels })
  return json({ ok: true, labels, ten: labelsOf(emo), top: topLabels(emo, { n: 3, min: 35 }), trust, trustText: trustBrief(trust), accounts, accountsText: accountsBrief(accounts), combos, comboText: comboBrief(combos), inner, innerText: innerDriveBrief(inner), conflict, conflictText: conflictBrief(conflict), body: deriveBody([], { nowMs: Date.now() }), layers: describeLayers(emo) })
}
if (op === 'repairTips') {
  const card = lib.list().find((c) => c.id === String(body?.id ?? ''))
  if (!card) return json({ ok: false, error: 'card_not_found' })
  try { const rels = readRelations(lib.cardsDir, card.id).relations ?? []; return json({ ok: true, items: repairTips(rels) }) } catch (error) { return json({ ok: false, error: error.message }) }
}
if (op === 'relationGraph') {
  const card = lib.list().find((c) => c.id === String(body?.id ?? ''))
  if (!card) return json({ ok: false, error: 'card_not_found' })
  try {
    const rels = readRelations(lib.cardsDir, card.id).relations ?? []
    const persons = withCardDbReadOnly(lib.dataDirOf(card.id), (db) => db.prepare('SELECT id, name FROM persons').all()) ?? []
    return json({ ok: true, ...relationGraph({ relations: rels, persons }) })
  } catch (error) { return json({ ok: false, error: error.message }) }
}
if (op === 'memoryPin') {
  const card = lib.list().find((c) => c.id === String(body?.id ?? ''))
  if (!card) return json({ ok: false, error: 'card_not_found' })
  const mid = String(body?.memoryId ?? '')
  if (!mid) return json({ ok: false, error: 'missing_memory' })
  const pin = body?.pinned !== false
  const r = withCardDb(lib.dataDirOf(card.id), (db) => { try { db.prepare('UPDATE memories SET pinned = ? WHERE id = ?').run(pin ? 1 : 0, mid); return { ok: true, pinned: pin } } catch (error) { return { ok: false, error: String(error.message ?? error) } } })
  return json(r ?? { ok: false })
}
if (op === 'settlePromise') {
  const card = lib.list().find((c) => c.id === String(body?.id ?? ''))
  if (!card) return json({ ok: false, error: 'card_not_found' })
  return json(withCardDb(lib.dataDirOf(card.id), (db) => settlePromise({ db, id: body?.promiseId, state: body?.state, nowMs: Date.now() })) ?? { ok: false, error: 'card_db_missing' })
}
if (op === 'memoryNeighbors') { const card = lib.list().find((c) => c.id === String(body?.id ?? '')); if (!card) return json({ ok: false, error: 'card_not_found' }); return json({ ok: true, items: withCardDbReadOnly(lib.dataDirOf(card.id), (db) => memoryNeighbors(db, String(body?.memoryId ?? ''), { limit: body?.limit })) ?? [] }) }
if (op === 'memoryGraph') {
  const card = lib.list().find((c) => c.id === String(body?.id ?? ''))
  if (!card) return json({ ok: false, error: 'card_not_found' })
  return json(withCardDbReadOnly(lib.dataDirOf(card.id), (db) => buildMemoryGraph(db, { limit: body?.limit })) ?? { ok: false, error: 'card_db_missing' })
}
if (op === 'promiseCards') {
  const card = lib.list().find((c) => c.id === String(body?.id ?? ''))
  if (!card) return json({ ok: false, error: 'card_not_found' })
  return json(withCardDbReadOnly(lib.dataDirOf(card.id), (db) => promiseCards(db, { limit: body?.limit })) ?? { ok: false, error: 'card_db_missing' })
}
if (op === 'deepSearch') {
  const card = lib.list().find((c) => c.id === String(body?.id ?? ''))
  if (!card) return json({ ok: false, error: 'card_not_found' })
  const q = String(body?.query ?? '').trim()
  if (!q) return json({ ok: false, error: 'missing_query' })
  const mind = mindFor(card)
  const recall = mind.memory.recall({ query: q, k: Math.max(10, Math.min(50, Number(body?.k) || 20)), weakEnabled: true, expandNeighbors: true, hybrid: true, entityExpansion: true })
  const keys = withCardDbReadOnly(lib.dataDirOf(card.id), (db) => searchKeySentences(db, q, { limit: 10 })) ?? []
  return json({ ok: true, query: q, hits: recall.data?.hits ?? [], injected: recall.data?.injected ?? '', keySentences: keys, trace: recall.data?.trace ?? null })
}
if (op === 'importDialogue') {
  const card = lib.list().find((c) => c.id === String(body?.id ?? ''))
  if (!card) return json({ ok: false, error: 'card_not_found' })
  const text = String(body?.text ?? '')
  if (!text) return json({ ok: false, error: 'missing_text' })
  return json(mindFor(card).memory.importDialogue({ text, sourceRef: String(body?.sourceRef ?? 'manual-import'), startIndex: Number(body?.startIndex ?? 0) }))
}
if (op === 'replyTrace') {
  const card = lib.list().find((c) => c.id === String(body?.id ?? ''))
  if (!card) return json({ ok: false, error: 'card_not_found' })
  return json(withCardDbReadOnly(lib.dataDirOf(card.id), (db) => ({ ok: true, items: listReplyTraces(db, { limit: body?.limit }) })) ?? { ok: false, error: 'card_db_missing' })
}
if (op === 'memoryProtect') {
  const card = lib.list().find((c) => c.id === String(body?.id ?? ''))
  if (!card) return json({ ok: false, error: 'card_not_found' })
  const mid = String(body?.memoryId ?? '')
  if (!mid) return json({ ok: false, error: 'missing_memory' })
  const r = withCardDb(lib.dataDirOf(card.id), (db) => setMemoryProtected(db, { id: mid, protect: body?.protect !== false, override: body?.override === true, nowMs: Date.now() }))
  return json(r ?? { ok: false, error: 'card_db_missing' })
}
if (op === 'memoryMute') {
  const card = lib.list().find((c) => c.id === String(body?.id ?? ''))
  if (!card) return json({ ok: false, error: 'card_not_found' })
  const mid = String(body?.memoryId ?? '')
  if (!mid) return json({ ok: false, error: 'missing_memory' })
  const r = withCardDb(lib.dataDirOf(card.id), (db) => body?.muted === false ? unmuteMemory(db, mid) : muteMemory(db, mid))
  return json(r ?? { ok: false, error: 'card_db_missing', dataDir: lib.dataDirOf(card.id), exists: false })
}
if (op === 'quiz') {
  const card = lib.list().find((c) => c.id === String(body?.id ?? ''))
  if (!card) return json({ ok: false, error: 'card_not_found' })
  return json({ ok: true, items: withCardDbReadOnly(lib.dataDirOf(card.id), (db) => quizQuestions(db, { limit: body?.limit })) ?? [] })
}
if (op === 'collections') {
  const card = lib.list().find((c) => c.id === String(body?.id ?? ''))
  if (!card) return json({ ok: false, error: 'card_not_found' })
  return json({ ok: true, items: withCardDbReadOnly(lib.dataDirOf(card.id), (db) => memoryCollections(db, { limit: body?.limit })) ?? [] })
}
if (op === 'learnDiscover') {
  if (getFeatures(mind.db).learn === false) return json({ error: 'learn_disabled' })
  const card = lib.list().find((c) => c.id === String(body?.id ?? ''))
  if (!card) return json({ ok: false, error: 'card_not_found' })
  const source = String(body?.source ?? 'tieba')
  const forum = String(body?.forum ?? config.learn?.forum ?? '').trim()
  if (source === 'tieba' && !forum) return json({ ok: false, error: 'forum_required' })
  if (forum) withCardDb(lib.dataDirOf(card.id), (db) => setLearnForum(db, forum))
  const dataDir = lib.dataDirOf(card.id)
  const terms = withCardDb(dataDir, (db) => {
    ensureLearnTables(db)
    return [...new Set(listLearned(db).interests.map((x) => x.topic).filter(Boolean))]
  }) ?? []
  if (source === 'bilibili') {
    const found = await discoverBilibili({ terms, limit: Number(body?.limit) || 5 })
    if (!found.ok) return json({ ok: false, error: found.reason })
    const added = found.items.map((x) => withCardDb(dataDir, (db) => addQueue(db, { url: x.url, source: 'bilibili', nowMs: Date.now() })))
    return json({ ok: true, source: 'bilibili', picked: found.items, added: added.filter((x) => x?.ok).length })
  }
  let r = await fetchForum(forum)
  let items = r.ok ? r.items ?? [] : []
  if (items.length < 10) {
    try {
      const r2 = await fetchForum(forum, { page: 2 })
      if (r2.ok) items = items.concat(r2.items ?? [])
    } catch { /* ignore */ }
  }
  if (items.length < 10) {
    try {
      for (const pn of [1, 2]) {
        const html = await fetchBrowserHtml(edgeProfileDir(dataDir), 'https://tieba.baidu.com/f?kw=' + encodeURIComponent(forum) + '&pn=' + pn, { waitForSelector: 'a[href*="/p/"]', settleMs: 3000, scroll: true })
        items = items.concat(parseForum(html))
      }
    } catch { /* ignore */ }
  }
  let found = await discoverTieba({ forum, terms, limit: Number(body?.limit) || 5, fetchForum: async () => ({ ok: true, items }) })
  let fallback = false
  if (found.ok && !found.items.length && terms.length) {
    found = await discoverTieba({ forum, terms: [], limit: Number(body?.limit) || 5, fetchForum: async () => ({ ok: true, items }) })
    fallback = true
  }
  if (!found.ok) return json({ ok: false, error: found.reason })
  if (!found.items.length) {
    const forumUrl = 'https://tieba.baidu.com/f?kw=' + encodeURIComponent(forum)
    const one = withCardDb(dataDir, (db) => addQueue(db, { url: forumUrl, source: 'tieba', nowMs: Date.now() }))
    return json({ ok: true, forum, picked: [{ url: forumUrl, title: forum + ' 吧首页' }], fallback: true, added: one?.ok ? 1 : 0 })
  }
  const added = found.items.map((x) => withCardDb(dataDir, (db) => addQueue(db, { url: x.url, source: 'tieba', nowMs: Date.now() })))
  return json({ ok: true, forum, picked: found.items, fallback, added: added.filter((x) => x?.ok).length })
}
if (op === 'learnQueueAdd') {
  const card = lib.list().find((c) => c.id === String(body?.id ?? ''))
  if (!card) return json({ ok: false, error: 'card_not_found' })
  const r = withCardDb(lib.dataDirOf(card.id), (db) => addQueue(db, { url: String(body?.url ?? ''), source: body?.source ?? sourceOf(String(body?.url ?? '')), nowMs: Date.now() }))
  return json(r ?? { ok: false })
}
if (op === 'learnQueueList') {
  const card = lib.list().find((c) => c.id === String(body?.id ?? ''))
  if (!card) return json({ ok: false, error: 'card_not_found' })
  return json({ ok: true, queue: withCardDb(lib.dataDirOf(card.id), (db) => { ensureLearnTables(db); return listQueue(db, { limit: 50 }) }) ?? [] })
}
if (op === 'learnAutoRun') {
  return json(await runLearnQueueOnce({ lib, ctx, config, limit: 1, manual: false }))
}
if (op === 'learnQueueRun') {
  return json(await runLearnQueueOnce({ lib, ctx, config, limit: Math.max(1, Math.min(5, Number(body?.limit) || 1)), manual: true }))
}
if (op === 'learnAuto') {
  const card = lib.list().find((c) => c.id === String(body?.id ?? ''))
  if (!card) return json({ ok: false, error: 'card_not_found' })
  const r = withCardDb(lib.dataDirOf(card.id), (db) => setLearnAuto(db, body?.auto === true, { intervalMinutes: body?.intervalMinutes }))
  return json(r ?? { ok: false })
}
if (op === 'learnPause') {
  const card = lib.list().find((c) => c.id === String(body?.id ?? ''))
  if (!card) return json({ ok: false, error: 'card_not_found' })
  const r = withCardDb(lib.dataDirOf(card.id), (db) => setLearnPaused(db, body?.paused === true))
  return json(r ?? { ok: false })
}
if (op === 'learnModels') {
  try {
    let llm = null
    try { llm = ctx?.get?.('llm') ?? null } catch { llm = null }
    const providers = typeof llm?.listProviders === 'function' ? llm.listProviders() : []
    const pid = config.learn?.provider ?? providers[0]?.id
    const models = pid && typeof llm?.listModels === 'function' ? await llm.listModels(pid) : []
    return json({ ok: true, providers: providers.map((x) => x.id ?? x), provider: pid, models: models.slice(0, 8).map((x) => ({ provider: x.provider, id: x.id })), modelCount: models.length })
  } catch (error) { return json({ ok: false, error: String(error?.message ?? error) }) }
}
if (op === 'learnRedteam') {
  if (body?.confirm !== 'YES') return json({ ok: false, error: 'confirm_required' })
  if (getFeatures(mind.db).learn === false) return json({ ok: false, error: 'learn_disabled' })
  const card = lib.list().find((c) => c.id === String(body?.id ?? ''))
  if (!card) return json({ ok: false, error: 'card_not_found' })
  const cardMind = mindFor(card)
  const base = personaPrefix(cardMind, { name: card.name, form: config.cards?.form ?? '你' })
  const complete = createLlmComplete(ctx, { maxTokens: 400 })
  return json(await runRedteam({ complete, system: base, maxCases: Number(body?.maxCases) || 4 }))
}
if (op === 'learnChatEval') {
  if (getFeatures(mind.db).learn === false) return json({ error: 'learn_disabled' })
  const card = lib.list().find((c) => c.id === String(body?.id ?? ''))
  if (!card) return json({ ok: false, error: 'card_not_found' })
  const cardMind = mindFor(card)
  const identity = { name: card.name, form: config.cards?.form ?? '你', voice: card.voice }
  const base = personaPrefix(cardMind, identity)
  const learned = body?.learned === true ? learnBrief(cardMind.db) : ''
  const system = [base, learned].filter(Boolean).join('\n\n')
  const complete = createLlmComplete(ctx, { maxTokens: 500 })
  const r = await runChatEval({ complete, system, rounds: Math.max(1, Math.min(30, Number(body?.rounds) || 10)) })
  if (r.ok) {
    try {
      const dir = path.join(lib.dataDirOf(card.id), 'eval')
      fs.mkdirSync(dir, { recursive: true })
      fs.writeFileSync(path.join(dir, 'chat-' + Date.now() + '.json'), JSON.stringify({ learned: body?.learned === true, rounds: r.rounds, transcript: r.transcript }, null, 2))
    } catch { /* ignore */ }
  }
  return json({ ok: r.ok, error: r.reason, rounds: r.rounds, transcript: r.transcript })
}
if (op === 'learnBrowse') {
  if (getFeatures(mind.db).learn === false) return json({ error: 'learn_disabled' })
  const card = lib.list().find((c) => c.id === String(body?.id ?? ''))
  if (!card) return json({ ok: false, error: 'card_not_found' })
  try {
    const r = await learnUrl({ lib, card, url: String(body?.url ?? ''), ctx, config, source: body?.source })
    if (!r.ok) { try { withCardDb(lib.dataDirOf(card.id), (db) => recordAudit(db, 'browse_failed', { url: String(body?.url ?? '').slice(0, 500), error: String(r.error ?? 'unknown').slice(0, 200) })) } catch { /* ignore */ } }
    return json(r)
  } catch (error) { return json({ ok: false, error: 'learn_failed: ' + String(error?.message ?? error).slice(0, 300) }) }
}
if (op === 'learnDecay') {
  const card = lib.list().find((c) => c.id === String(body?.id ?? ''))
  if (!card) return json({ ok: false, error: 'card_not_found' })
  const r = withCardDb(lib.dataDirOf(card.id), (db) => decayLearned(db, { nowMs: Date.now(), days: Number(body?.days) || 30 }))
  return json(r ?? { ok: false })
}
if (op === 'learnSourceAllow') {
  const card = lib.list().find((c) => c.id === String(body?.id ?? ''))
  if (!card) return json({ ok: false, error: 'card_not_found' })
  return json(withCardDb(lib.dataDirOf(card.id), (db) => setLearnSourceAllow(db, body?.allow ?? [])) ?? { ok: false })
}
if (op === 'learnExport') {
  const card = lib.list().find((c) => c.id === String(body?.id ?? ''))
  if (!card) return json({ ok: false, error: 'card_not_found' })
  return json(withCardDbReadOnly(lib.dataDirOf(card.id), (db) => exportLearned(db)) ?? { ok: false })
}
if (op === 'learnImport') {
  const card = lib.list().find((c) => c.id === String(body?.id ?? ''))
  if (!card) return json({ ok: false, error: 'card_not_found' })
  return json(withCardDb(lib.dataDirOf(card.id), (db) => importLearned(db, body?.data, { merge: body?.merge !== false, nowMs: Date.now() })) ?? { ok: false })
}
if (op === 'learnApproveAll') {
  const card = lib.list().find((c) => c.id === String(body?.id ?? ''))
  if (!card) return json({ ok: false, error: 'card_not_found' })
  const r = withCardDb(lib.dataDirOf(card.id), (db) => {
    const items = listLearnCandidates(db, { limit: 200 }).filter((x) => x.status === 'pending')
    let ok = 0
    for (const x of items) {
      const key = x.topic ?? x.pattern ?? ''
      const p = x.kind === 'style' ? promoteStyle(db, { pattern: key, force: true, nowMs: Date.now() }) : x.kind === 'stance' ? promoteStance(db, { topic: key, view: x.example ?? key, force: true, nowMs: Date.now() }) : promoteInterest(db, { topic: key, force: true, nowMs: Date.now() })
      if (p?.ok) ok += 1
    }
    return { ok: true, total: items.length, approved: ok }
  })
  return json(r ?? { ok: false })
}
if (op === 'learnApprove') {
  const card = lib.list().find((c) => c.id === String(body?.id ?? ''))
  if (!card) return json({ ok: false, error: 'card_not_found' })
  const kind = String(body?.kind ?? '')
  const key = String(body?.key ?? '')
  const r = withCardDb(lib.dataDirOf(card.id), (db) => kind === 'style' ? promoteStyle(db, { pattern: key, force: true, nowMs: Date.now() }) : promoteInterest(db, { topic: key, force: true, nowMs: Date.now() }))
  return json(r ?? { ok: false })
}
if (op === 'learnRollbackAudit') {
  const card = lib.list().find((c) => c.id === String(body?.id ?? ''))
  if (!card) return json({ ok: false, error: 'card_not_found' })
  return json(withCardDb(lib.dataDirOf(card.id), (db) => rollbackToAudit(db, body?.auditId, Date.now())) ?? { ok: false })
}
if (op === 'learnClear') {
  const card = lib.list().find((c) => c.id === String(body?.id ?? ''))
  if (!card) return json({ ok: false, error: 'card_not_found' })
  return json(withCardDb(lib.dataDirOf(card.id), (db) => clearLearned(db)) ?? { ok: false })
}
if (op === 'learnRollback') {
  const card = lib.list().find((c) => c.id === String(body?.id ?? ''))
  if (!card) return json({ ok: false, error: 'card_not_found' })
  const r = withCardDb(lib.dataDirOf(card.id), (db) => rollbackLearned(db, { kind: String(body?.kind ?? ''), key: String(body?.key ?? ''), nowMs: Date.now() }))
  return json(r ?? { ok: false })
}
if (op === 'learnCalibration') {
  const card = lib.list().find((c) => c.id === String(body?.id ?? ''))
  if (!card) return json({ ok: false, error: 'card_not_found' })
  return json(withCardDbReadOnly(lib.dataDirOf(card.id), (db) => {
    const snap = snapshotLearned(db)
    const interests = (snap.interests ?? []).map((x) => { let sources = []; try { sources = JSON.parse(x.sources_json ?? '[]') } catch { sources = [] } return { topic: x.topic, weight: x.weight, sources } })
    const stances = (snap.stances ?? []).map((x) => ({ topic: x.topic, view: x.view, weight: x.weight }))
    return suggestCalibration({ learned: { interests, stances }, traits: getTraits(db) })
  }) ?? { ok: false, error: 'card_db_missing' })
}
if (op === 'learnStances') {
  const card = lib.list().find((c) => c.id === String(body?.id ?? ''))
  if (!card) return json({ ok: false, error: 'card_not_found' })
  return json(withCardDbReadOnly(lib.dataDirOf(card.id), (db) => ({ ok: true, page: learnedStancesPage(db, { limit: body?.limit, offset: body?.offset, topic: body?.topic, includeArchived: body?.includeArchived === true }), summary: summarizeLearnedStances(db) })) ?? { ok: false, error: 'card_db_missing' })
}
if (op === 'learnChart') {
  const card = lib.list().find((c) => c.id === String(body?.id ?? ''))
  if (!card) return json({ ok: false, error: 'card_not_found' })
  return json(withCardDbReadOnly(lib.dataDirOf(card.id), (db) => ({ ok: true, ...learnHistoryChart(db, { bucket: body?.bucket, from: body?.from, to: body?.to, limit: body?.limit, tz: config.tz }) })) ?? { ok: false, error: 'card_db_missing' })
}
if (op === 'learnSummary') {
  const card = lib.list().find((c) => c.id === String(body?.id ?? ''))
  if (!card) return json({ ok: false, error: 'card_not_found' })
  return json(withCardDbReadOnly(lib.dataDirOf(card.id), (db) => ({ ok: true, summary: learnedSummary(db), sources: { weights: learnSourceWeights(db), discovery: learnDiscoverySources(db), catalog: discoverySourceCatalog(db) } })) ?? { ok: false, error: 'card_db_missing' })
}
if (op === 'learnReview') {
  const card = lib.list().find((c) => c.id === String(body?.id ?? ''))
  if (!card) return json({ ok: false, error: 'card_not_found' })
  return json(withCardDb(lib.dataDirOf(card.id), (db) => reviewCandidates(db, { ids: body?.ids, action: body?.action ?? 'approve', note: body?.note, actor: 'ui', nowMs: Date.now(), limit: body?.limit })) ?? { ok: false, error: 'card_db_missing' })
}
if (op === 'learnSourceConfig') {
  const card = lib.list().find((c) => c.id === String(body?.id ?? ''))
  if (!card) return json({ ok: false, error: 'card_not_found' })
  return json(withCardDb(lib.dataDirOf(card.id), (db) => {
    if (body?.weights && typeof body.weights === 'object') setLearnSourceWeights(db, body.weights)
    if (Array.isArray(body?.discovery)) setLearnDiscoverySources(db, body.discovery)
    return { ok: true, weights: learnSourceWeights(db), discovery: learnDiscoverySources(db), catalog: discoverySourceCatalog(db) }
  }) ?? { ok: false, error: 'card_db_missing' })
}
if (op === 'learnState') {
  const card = lib.list().find((c) => c.id === String(body?.id ?? ''))
  if (!card) return json({ ok: false, error: 'card_not_found' })
  const data = withCardDb(lib.dataDirOf(card.id), (db) => { ensureLearnTables(db); const st = tokenStats(db, { tz: config.tz ?? 'Asia/Hong_Kong' })
    const b = db.prepare("SELECT payload_json FROM learn_audit WHERE action = 'browse' ORDER BY at DESC LIMIT 1").get()
    let lastBrowse = null
    try { lastBrowse = b ? JSON.parse(b.payload_json) : null } catch { /* ignore */ }
    const fb = db.prepare("SELECT payload_json, at FROM learn_audit WHERE action = 'browse_failed' ORDER BY at DESC LIMIT 1").get()
    let lastFailure = null
    try { lastFailure = fb ? { ...JSON.parse(fb.payload_json), at: fb.at } : null } catch { /* ignore */ }
    const articles = db.prepare('SELECT COUNT(*) AS c FROM learn_articles').get()?.c ?? 0
    const pendingQueue = db.prepare("SELECT COUNT(*) AS c FROM learn_queue WHERE status = 'pending'").get()?.c ?? 0
    return { learned: listLearned(db), candidates: listLearnCandidates(db, { limit: 50, offset: Number(body?.offset) || 0, kind: body?.kind || null }), audit: listAudit(db, { limit: 20 }), personaAudit: listPersonaAudit(db, { limit: 20 }), paused: isLearnPaused(db), auto: isLearnAuto(db), intervalMinutes: learnIntervalMs(db) / 60000, lastScanMs: learnLastScanMs(db), articles, pendingQueue, tokens: st?.today?.total ?? 0, lastBrowse, lastFailure, sourceWeights: SOURCE_WEIGHT, sourceAllow: learnSourceAllow(db), history: listLearnHistory(db, 30) } })
  return json({ ok: true, ...(data ?? { learned: { interests: [], styles: [] }, candidates: [] }) })
}
if (op === 'digest') {
  const card = lib.list().find((c) => c.id === String(body?.id ?? ''))
  if (!card) return json({ ok: false, error: 'card_not_found' })
  return json(withCardDbReadOnly(lib.dataDirOf(card.id), (db) => weeklyDigest(db, { nowMs: Date.now(), name: card.name })) ?? { ok: false, error: 'card_db_missing' })
}
if (op === 'conflicts') {
  const card = lib.list().find((c) => c.id === String(body?.id ?? ''))
  if (!card) return json({ ok: false, error: 'card_not_found' })
  return json({ ok: true, items: withCardDbReadOnly(lib.dataDirOf(card.id), (db) => findConflicts(db)) ?? [] })
}
if (op === 'journals') {
  const card = lib.list().find((c) => c.id === String(body?.id ?? ''))
  if (!card) return json({ ok: false, error: 'card_not_found' })
  return json({ ok: true, items: withCardDbReadOnly(lib.dataDirOf(card.id), (db) => listJournals(db)) ?? [] })
}
if (op === 'memoryTemperature') {
                  const card = lib.list().find((c) => c.id === String(body?.id ?? ''))
                  if (!card) return json({ ok: false, error: 'card_not_found' })
                  return json({ ok: true, ...(withCardDbReadOnly(lib.dataDirOf(card.id), (db) => temperatureReport(db, { nowMs: Date.now() })) ?? { hot: 0, warm: 0, cold: 0, coldest: [] }) })
                }
                if (op === 'memoryHealth') {
                  const card = lib.list().find((c) => c.id === String(body?.id ?? ''))
                  if (!card) return json({ ok: false, error: 'card_not_found' })
                  const data = withCardDbReadOnly(lib.dataDirOf(card.id), (db) => {
                    const temp = temperatureReport(db, { nowMs: Date.now() })
                    const q = listQuarantine(db, { status: 'pending' })
                    let active = 0, dormant = 0
                    try { active = Number(db.prepare("SELECT COUNT(*) AS c FROM memories WHERE lifecycle = 'active'").get()?.c ?? 0) } catch { active = 0 }
                    try { dormant = Number(db.prepare("SELECT COUNT(*) AS c FROM memories WHERE lifecycle = 'dormant'").get()?.c ?? 0) } catch { dormant = 0 }
                    return { ...temp, active, dormant, quarantine: q.length }
                  })
                  return json({ ok: true, ...(data ?? {}) })
                }
                if (op === 'memoryArchive' || op === 'memoryWarm') {
                  const card = lib.list().find((c) => c.id === String(body?.id ?? ''))
                  if (!card) return json({ ok: false, error: 'card_not_found' })
                  return json(withCardDb(lib.dataDirOf(card.id), (db) => (op === 'memoryArchive' ? archiveCold(db, body?.memoryId) : warmMemory(db, body?.memoryId, { nowMs: Date.now() }))) ?? { ok: false, error: 'card_db_missing' })
                }
                if (op === 'scheduleTaskAdd' || op === 'scheduleTaskList' || op === 'scheduleTaskDue' || op === 'scheduleTaskDone') {
  const card = lib.list().find((c) => c.id === String(body?.id ?? ''))
  if (!card) return json({ ok: false, error: 'card_not_found' })
  return json(withCardDb(lib.dataDirOf(card.id), (db) => {
    if (op === 'scheduleTaskAdd') return addScheduledTask(db, { title: body?.title, dueAt: body?.dueAt, payload: body?.payload, nowMs: Date.now() })
    if (op === 'scheduleTaskList') return { ok: true, items: listScheduledTasks(db, { status: body?.status, limit: body?.limit }) }
    if (op === 'scheduleTaskDue') return { ok: true, items: dueScheduledTasks(db, { nowMs: Date.now(), limit: body?.limit }) }
    return completeScheduledTask(db, { id: body?.taskId, nowMs: Date.now() })
  }) ?? { ok: false, error: 'card_db_missing' })
}
if (op === 'lastCitation') {
  const card = lib.list().find((c) => c.id === String(body?.id ?? ''))
  if (!card) return json({ ok: false, error: 'card_not_found' })
  return json(withCardDbReadOnly(lib.dataDirOf(card.id), (db) => ({ ok: true, citation: JSON.parse(getMeta(db, 'lastCitation', 'null') ?? 'null') })) ?? { ok: false })
}
if (op === 'memoryDetail') {
  const card = lib.list().find((c) => c.id === String(body?.id ?? ''))
  if (!card) return json({ ok: false, error: 'card_not_found' })
  return json(withCardDbReadOnly(lib.dataDirOf(card.id), (db) => memoryDetail(db, String(body?.memoryId ?? ''), { limit: body?.limit })) ?? { ok: false, error: 'card_db_missing' })
}
if (op === 'memoryTimeline') {
  const card = lib.list().find((c) => c.id === String(body?.id ?? ''))
  if (!card) return json({ ok: false, error: 'card_not_found' })
  return json(withCardDbReadOnly(lib.dataDirOf(card.id), (db) => {
    const rows = db.prepare("SELECT id, gist, title, memory_type, importance, pinned, protected, fact_key, value, epistemic_axis, review, created_at, occurred_at FROM memories WHERE lifecycle = 'active' ORDER BY COALESCE(occurred_at, created_at) DESC LIMIT ?").all(Math.max(1, Math.min(2000, Number(body?.limit) || 500))).map((r) => ({ ...r, gist: decryptField(r.gist, mind.kek) ?? r.gist, title: decryptField(r.title, mind.kek) ?? r.title }))
    const groups = new Map()
    for (const r of rows) {
      const day = String(r.occurred_at ?? r.created_at ?? '').slice(0, 10) || 'unknown'
      if (!groups.has(day)) groups.set(day, [])
      groups.get(day).push(r)
    }
    return { ok: true, total: rows.length, days: [...groups.entries()].map(([day, items]) => ({ day, items })) }
  }) ?? { ok: false, error: 'card_db_missing' })
}
if (op === 'memoryEdit') {
                  const card = lib.list().find((c) => c.id === String(body?.id ?? ''))
                  if (!card) return json({ ok: false, error: 'card_not_found' })
                  return json(withCardDb(lib.dataDirOf(card.id), (db) => editMemory(db, { id: body?.memoryId, gist: body?.gist, title: body?.title, importance: body?.importance, detail: body?.detail })) ?? { ok: false, error: 'card_db_missing' })
                }
                if (op === 'memoryMerge') {
                  const card = lib.list().find((c) => c.id === String(body?.id ?? ''))
                  if (!card) return json({ ok: false, error: 'card_not_found' })
                  return json(withCardDb(lib.dataDirOf(card.id), (db) => mergeMemories(db, { ids: body?.memoryIds, title: body?.title, nowMs: Date.now() })) ?? { ok: false, error: 'card_db_missing' })
                }
                if (op === 'memoryForget') {
                  const card = lib.list().find((c) => c.id === String(body?.id ?? ''))
                  if (!card) return json({ ok: false, error: 'card_not_found' })
                  return json(withCardDb(lib.dataDirOf(card.id), (db) => {
                    const r = db.prepare("UPDATE memories SET lifecycle = 'deleted' WHERE id = ? AND lifecycle != 'deleted'").run(String(body?.memoryId ?? ''))
                    return { ok: true, changed: Number(r.changes ?? 0) }
                  }) ?? { ok: false, error: 'card_db_missing' })
                }
                if (op === 'cardQuarantineList') {
                  const card = lib.list().find((c) => c.id === String(body?.id ?? ''))
                  if (!card) return json({ ok: false, error: 'card_not_found' })
                  return json({ ok: true, items: withCardDbReadOnly(lib.dataDirOf(card.id), (db) => listQuarantine(db, { status: body?.status })) ?? [] })
                }
                if (op === 'cardQuarantineBatch') {
                  const card = lib.list().find((c) => c.id === String(body?.id ?? ''))
                  if (!card) return json({ ok: false, error: 'card_not_found' })
                  return json(withCardDb(lib.dataDirOf(card.id), (db) => decideAllQuarantine(db, { action: body?.action, nowMs: Date.now() })) ?? { ok: false, error: 'card_db_missing' })
                }
                if (op === 'cardQuarantineDecide') {
                  const card = lib.list().find((c) => c.id === String(body?.id ?? ''))
                  if (!card) return json({ ok: false, error: 'card_not_found' })
                  const act = String(body?.action ?? 'approve')
                  return json(withCardDb(lib.dataDirOf(card.id), (db) => (act === 'reject' ? rejectQuarantine(db, body?.qid) : approveQuarantine(db, body?.qid, { nowMs: Date.now() }))) ?? { ok: false, error: 'card_db_missing' })
                }
if (op === 'probeHistory') {
  const card = lib.list().find((c) => c.id === String(body?.id ?? ''))
  if (!card) return json({ ok: false, error: 'card_not_found' })
  let hist = []
  try { hist = JSON.parse(getMeta(mind.db, 'probe.history.' + card.id, '[]') ?? '[]') } catch { hist = [] }
  return json({ ok: true, history: hist })
}
if (op === 'probe') {
  const card = lib.list().find((c) => c.id === String(body?.id ?? ''))
  if (!card) return json({ ok: false, error: 'card_not_found' })
  const cm = mindFor(card)
  const r = runProbes(cm.db, { recall: (q) => cm.memory.recall({ query: q, k: 5, recordAccess: false }) })
  try {
    const key = 'probe.history.' + card.id
    const hist = JSON.parse(getMeta(mind.db, key, '[]') ?? '[]')
    hist.unshift({ at: new Date().toISOString(), score: r?.score ?? 0, hit: r?.hit ?? 0, total: r?.total ?? 0, confused: r?.sourceConfusion ?? 0 })
    setMeta(mind.db, key, JSON.stringify(hist.slice(0, 20)))
  } catch { /* ignore */ }
  return json({ ok: true, ...(r ?? { total: 0, hit: 0, score: 0, results: [] }) })
}
if (op === 'outingSettings') {
  const id = String(body?.id ?? '')
  const st = withCardDbReadOnly(lib.dataDirOf(id), (db) => readOutingSettings(db))
  return json({ ok: true, ...(st ?? { enabled: false, posting: false, review: true, forum: '大肥鱼吧', cookie: '' }), cookie: '', hasCookie: outingCookies.has(id) })
}
if (op === 'setOutingSettings') {
  const id = String(body?.id ?? '')
                  const rawCookie = typeof body?.cookie === 'string' ? body.cookie : ''
                  if (rawCookie) outingCookies.set(id, rawCookie)
                  return json(withCardDb(lib.dataDirOf(id), (db) => writeOutingSettings(db, { ...(body ?? {}), cookie: '' })))
}
if (op === 'outingLoginCheck') {
  const card = lib.list().find((c) => c.id === String(body?.id ?? ''))
  if (!card) return json({ ok: false, error: 'card_not_found' })
  const settings = withCardDbReadOnly(lib.dataDirOf(card.id), (db) => readOutingSettings(db))
  const cookie = outingCookies.get(card.id) ?? settings?.cookie ?? ''
  const st = await fetchLoginStatus({ cookie })
  return json({ ...st, hasCookie: Boolean(cookie), cookieLength: cookie.length })
}
if (op === 'outingMyThreads') {
  const card = lib.list().find((c) => c.id === String(body?.id ?? ''))
  if (!card) return json({ ok: false, error: 'card_not_found' })
  const settings = withCardDbReadOnly(lib.dataDirOf(card.id), (db) => readOutingSettings(db))
  if (!settings || !settings.enabled) return json({ ok: false, error: 'outing_disabled' })
  const cookie = outingCookies.get(card.id) ?? settings.cookie
  return json(await fetchMyThreads({ cookie }))
}
if (op === 'outingPost') {
  const card = lib.list().find((c) => c.id === String(body?.id ?? ''))
  if (!card) return json({ ok: false, error: 'card_not_found' })
  const settings = withCardDbReadOnly(lib.dataDirOf(card.id), (db) => readOutingSettings(db))
  if (!settings || !settings.enabled) return json({ ok: false, error: 'outing_disabled' })
  if (!settings.posting) return json({ ok: false, error: 'posting_disabled' })
  if (settings.review !== false) return json({ ok: false, error: 'review_on' })
  const cookie = outingCookies.get(card.id) ?? settings.cookie
  if (!cookie) return json({ ok: false, error: 'no_cookie' })
  const lim = checkTiebaReply(mind.db, { text: body?.content, nowMs: Date.now() })
  if (!lim.ok) return json({ ok: false, error: 'tieba_limit', reason: lim.reason, limits: lim.limits, counts: lim.counts })
  const tone = checkPostTone(body?.content)
  if (tone.issues.includes('personal_info') || tone.issues.includes('link')) return json({ ok: false, error: 'tone_check', issues: tone.issues })
  const throttle = canPost(withCardDbReadOnly(lib.dataDirOf(card.id), (db) => canPost(db, { nowMs: Date.now() })) ?? { ok: true })
  if (!throttle.ok) return json({ ok: false, error: throttle.reason, waitMs: throttle.waitMs })
  const login = await fetchLoginStatus({ cookie })
  if (!login.ok || !login.loggedIn) return json({ ok: false, error: login.reason || 'not_logged_in' })
  const r = await postReply({ forum: body?.forum ?? settings.forum, tid: body?.tid, content: body?.content, cookie, tbs: login.tbs, replyTo: body?.replyTo })
  try { withCardDb(lib.dataDirOf(card.id), (db) => notePost(db, { ok: Boolean(r.ok), nowMs: Date.now() })) } catch { /* ignore */ }
  return json(r)
}
if (op === 'outingLogin') {
  const card = lib.list().find((c) => c.id === String(body?.id ?? ''))
  if (!card) return json({ ok: false, error: 'card_not_found' })
  try {
    const r = await openLogin(edgeProfileDir(lib.dataDirOf(card.id)))
    return json(r)
  } catch (error) {
    return json({ ok: false, error: error.code === 'PLAYWRIGHT_MISSING' ? 'playwright_missing' : String(error.message ?? error) })
  }
}
if (op === 'outingLoginCapture') {
  const card = lib.list().find((c) => c.id === String(body?.id ?? ''))
  if (!card) return json({ ok: false, error: 'card_not_found' })
  const r = await readCookies(edgeProfileDir(lib.dataDirOf(card.id)))
  if (!r.ok) return json(r)
  if (!r.hasLogin) return json({ ok: false, error: 'no_login_cookie' })
  outingCookies.set(card.id, r.cookie)
  return json({ ok: true, hasCookie: true, count: r.count })
}
if (op === 'outingBrowserStatus') {
  const card = lib.list().find((c) => c.id === String(body?.id ?? ''))
  if (!card) return json({ ok: false, error: 'card_not_found' })
  return json({ ok: true, ...browserStatus(edgeProfileDir(lib.dataDirOf(card.id))) })
}
if (op === 'outingBrowserClose') {
  const card = lib.list().find((c) => c.id === String(body?.id ?? ''))
  if (!card) return json({ ok: false, error: 'card_not_found' })
  return json(await closeBrowser(edgeProfileDir(lib.dataDirOf(card.id))))
}
if (op === 'outingRefresh') {
  const card = lib.list().find((c) => c.id === String(body?.id ?? ''))
  if (!card) return json({ ok: false, error: 'card_not_found' })
  const budget = Number(card.tokenBudgetPerDay ?? 0) || 0
  if (budget > 0) {
    const stats = withCardDbReadOnly(lib.dataDirOf(card.id), (db) => tokenStats(db, { tz: config.tz ?? 'Asia/Hong_Kong' }))
    if (stats && stats.today.total >= budget) return json({ ok: false, error: 'token_budget_exhausted' })
  }
  const dataDir = lib.dataDirOf(card.id)
  const settings = withCardDbReadOnly(dataDir, (db) => readOutingSettings(db))
  if (!settings.enabled) return json({ ok: false, error: 'outing_disabled' })
  let forum = String(body?.forum ?? settings.forum ?? '').trim()
  if (!body?.forum && (settings.forums ?? []).length) forum = withCardDb(lib.dataDirOf(card.id), (db) => nextForum(db, settings)) ?? forum
  if (!forum) return json({ ok: false, error: 'forum_required' })
  let r = await fetchForum(forum, { page: body?.page ?? 1, cookie: settings.cookie })
  let usedBrowser = false
  if (!r.ok || !r.items.length) {
    try {
      const html = await fetchBrowserHtml(edgeProfileDir(dataDir), r.url ?? ('https://tieba.baidu.com/f?kw=' + encodeURIComponent(forum) + '&pn=1'), { waitForSelector: 'a[href*="/p/"]' })
      const items = parseForum(html)
      if (items.length) { r = { ok: true, items, url: r.url, reason: null }; usedBrowser = true }
    } catch (error) {
      if (!r.ok) return json({ ok: false, error: error.code === 'PLAYWRIGHT_MISSING' ? 'playwright_missing' : (r.reason ?? String(error.message ?? error)) })
    }
  }
  if (!r.ok) return json({ ok: false, error: r.reason })
  const ids = withCardDb(dataDir, (db) => r.items.map((item) => recordItem(db, { forum, item })))
  return json({ ok: true, forum, url: r.url, items: r.items, saved: ids.length, browser: usedBrowser })
}
if (op === 'outingReplies') {
  const card = lib.list().find((c) => c.id === String(body?.id ?? ''))
  if (!card) return json({ ok: false, error: 'card_not_found' })
  const settings = withCardDbReadOnly(lib.dataDirOf(card.id), (db) => readOutingSettings(db))
  if (!settings || !settings.enabled) return json({ ok: false, error: 'outing_disabled' })
  const r = await fetchThreadReplies(String(body?.tid ?? ''), { page: body?.page ?? 1, cookie: outingCookies.get(card.id) ?? settings.cookie })
  return json(r.ok ? { ok: true, ...r } : { ok: false, error: r.reason })
}
if (op === 'outingRead') {
  const card = lib.list().find((c) => c.id === String(body?.id ?? ''))
  if (!card) return json({ ok: false, error: 'card_not_found' })
  const settings = withCardDbReadOnly(lib.dataDirOf(card.id), (db) => readOutingSettings(db))
  if (!settings || !settings.enabled) return json({ ok: false, error: 'outing_disabled' })
  const r = await fetchThread(String(body?.tid ?? ''), { cookie: outingCookies.get(card.id) ?? settings.cookie })
  return json(r.ok ? { ok: true, ...r } : { ok: false, error: r.reason })
}
if (op === 'outingItems') {
  return json({ ok: true, items: withCardDbReadOnly(lib.dataDirOf(String(body?.id ?? '')), (db) => listItems(db, { limit: body?.limit ?? 30 })) })
}
if (op === 'outingDraft') {
  const card = lib.list().find((c) => c.id === String(body?.id ?? ''))
  if (!card) return json({ ok: false, error: 'card_not_found' })
  const spec = parseCard(lib.read(card.id) ?? '')
  const excerpt = String(body?.excerpt ?? '').slice(0, 800)
  const title = String(body?.title ?? '').slice(0, 200)
  let reply = ''
  const llm = ctx.get('llm')
  if (llm && typeof llm.stream === 'function') {
    try {
      const providers = await llm.listProviders()
      const provider = config.cards?.reviewProvider ?? providers[0]
      const models = provider ? await llm.listModels(provider) : []
      const model = config.cards?.reviewModel ?? models[0]?.id
      if (provider && model) {
        const prompt = ['你是贴吧用户，用她的口吻回帖。只输出回复正文，不要解释。', '她的一句话：' + String(spec.oneLine ?? ''), '她的规则：' + (spec.rules ?? []).slice(0, 5).join('；'), '帖子标题：' + title, '帖子内容：' + excerpt, '要求：1-2 句，具体，不写客套话，不写AI腔。'].join('\n')
        for await (const chunk of llm.stream({ provider, model, messages: [{ role: 'user', content: [{ type: 'text', text: prompt }] }] })) {
          if (chunk?.type === 'text-delta' && typeof chunk.text === 'string') reply += chunk.text
        }
      }
    } catch { reply = '' }
  }
  if (!reply.trim()) reply = '看到「' + (title || '这个帖子') + '」，' + (String(spec.oneLine ?? '').slice(0, 40) || '有点想法') + '。'
  const d = withCardDb(lib.dataDirOf(card.id), (db) => createDraft(db, { item: { id: body?.itemId, forum: body?.forum, title, url: body?.url, excerpt }, reply: reply.trim() }))
  return json(d)
}
if (op === 'outingDrafts') {
  return json({ ok: true, drafts: withCardDbReadOnly(lib.dataDirOf(String(body?.id ?? '')), (db) => listDrafts(db, { status: body?.status ?? 'pending', limit: body?.limit ?? 30 })) })
}
if (op === 'outingDecide') {
  return json(withCardDb(lib.dataDirOf(String(body?.id ?? '')), (db) => decideDraft(db, { id: body?.draftId, status: body?.status, note: body?.note })))
}
if (op === 'outingSendDraft') {
  const card = lib.list().find((c) => c.id === String(body?.id ?? ''))
  if (!card) return json({ ok: false, error: 'card_not_found' })
  const draft = withCardDbReadOnly(lib.dataDirOf(card.id), (db) => listDrafts(db, { status: 'approved', limit: 100 }).find((x) => x.id === String(body?.draftId ?? ''))) ?? null
  if (!draft) return json({ ok: false, error: 'draft_not_approved' })
  const settings = withCardDbReadOnly(lib.dataDirOf(card.id), (db) => readOutingSettings(db))
  if (!settings?.enabled) return json({ ok: false, error: 'outing_disabled' })
  if (!settings.posting) return json({ ok: false, error: 'posting_disabled' })
  const cookie = outingCookies.get(card.id) ?? settings.cookie
  if (!cookie) return json({ ok: false, error: 'no_cookie' })
  const lim = checkTiebaReply(mind.db, { text: draft.reply, nowMs: Date.now() })
  if (!lim.ok) return json({ ok: false, error: 'tieba_limit', reason: lim.reason, limits: lim.limits, counts: lim.counts })
  const text = withAiLabel(draft.reply)
  const tone = checkPostTone(text)
  if (tone.issues.includes('personal_info') || tone.issues.includes('link')) return json({ ok: false, error: 'tone_check', issues: tone.issues })
  const login = await fetchLoginStatus({ cookie })
  if (!login.ok || !login.loggedIn) return json({ ok: false, error: login.reason || 'not_logged_in' })
  const tid = String(body?.tid ?? (String(draft.source_url ?? '').match(/\/p\/(\d+)/)?.[1] ?? ''))
  const r = await postReply({ forum: draft.forum || settings.forum, tid, content: text, cookie, tbs: login.tbs })
  if (r.ok) withCardDb(lib.dataDirOf(card.id), (db) => markDraftSent(db, { id: draft.id, note: 'ai' }))
  return json({ ...r, id: draft.id, text })
}
if (op === 'teachSettings') {
  const id = String(body?.id ?? '')
  const dir = lib.dataDirOf(id)
  return json({ ok: true, ...readSettings(dir) })
}
if (op === 'setTeachSettings') {
  const id = String(body?.id ?? '')
  const r = writeSettings(lib.dataDirOf(id), { allowTeach: body?.allowTeach, acceptTeach: body?.acceptTeach })
  return json(r)
}
if (op === 'taught') {
  return json({ ok: true, items: listTaught(lib.dataDirOf(String(body?.id ?? ''))) })
}
if (op === 'teach') {
  const fromId = String(body?.fromId ?? '')
  const toId = String(body?.toId ?? '')
  if (!fromId || !toId || fromId === toId) return json({ ok: false, error: 'invalid_ids' })
  const fromDir = lib.dataDirOf(fromId)
  const toDir = lib.dataDirOf(toId)
  const s = readSettings(fromDir)
  const tset = readSettings(toDir)
  const fromCard = lib.list().find((c) => c.id === fromId)
  const r = withCardDbReadOnly(fromDir, (db) => teachExperiences({ sourceDb: db, toDataDir: toDir, fromName: fromCard?.name ?? fromId, ids: body?.ids ?? [], allow: s.allowTeach, accept: tset.acceptTeach }))
  return json(r ?? { ok: false, error: 'source_unavailable' })
}
if (op === 'trial') {
  try {
    const spec = body?.spec ?? (body?.id ? parseCard(lib.read(String(body.id)) ?? '') : null)
    if (!spec) return json({ ok: false, error: 'spec_required' })
    return json({ ok: true, ...trialChat(spec) })
  } catch (error) { return json({ ok: false, error: error.message }) }
}
if (op === 'diagnose') {
  const spec = body?.spec ?? (body?.id ? parseCard(lib.read(String(body.id)) ?? '') : {})
  const samples = Array.isArray(body?.samples) && body.samples.length ? body.samples : (body?.id ? withCardDbReadOnly(lib.dataDirOf(String(body.id)), (db) => listSamples(db, { limit: body?.limit ?? 50 })) : [])
  return json({ ok: true, ...diagnose({ samples, card: spec ?? {} }) })
}
if (op === 'lint') {
                try {
                  const spec = body?.spec ?? null
                  const card = spec ? spec : parseCard(lib.read(String(body?.id ?? '')) ?? '')
                  const payload = spec ? { ...spec, traits: spec.traits ?? {}, voice: spec.voice ?? {}, reactions: spec.reactions ?? [], dialogues: spec.dialogues ?? [] } : card
                  return json({ ok: true, ...lintCard(payload) })
                } catch (error) {
                  return json({ ok: false, error: error.message })
                }
              }
              if (op === 'cardContextSearch') {
                try {
                  const card = lib.list().find((c) => c.id === String(body?.id ?? ''))
                  if (!card) return json({ ok: false, error: 'card_not_found' })
                  const parsed = lib.parse(card.id)
                  const q = String(body?.query ?? '').trim()
                  if (!q) return json({ ok: false, error: 'missing_query' })
                  const emb = await getCardEmbedder()
                  if (emb?.available) {
                    const chunks = contextChunks(parsed)
                    const qv = await emb.embedOne(q, { kind: 'query' })
                    const vs = await emb.embed(chunks.map((c) => c.text), { kind: 'doc' })
                    if (qv && vs.length === chunks.length) {
                      const items = chunks.map((c, i) => ({ ...c, score: Number(cosine(qv, vs[i]).toFixed(4)) })).sort((a, b) => b.score - a.score).slice(0, 10)
                      return json({ ok: true, query: q, mode: 'vector', provider: emb.provider ?? 'local', items })
                    }
                  }
                  return json({ ok: true, query: q, mode: 'lexical', items: searchContext(parsed, q, { limit: 10 }) })
                } catch (error) { return json({ ok: false, error: error.message }) }
              }
              if (op === 'cardExplain') {
                try {
                  const card = lib.list().find((c) => c.id === String(body?.id ?? ''))
                  if (!card) return json({ ok: false, error: 'card_not_found' })
                  const mind = mindFor(card)
                  const inj = buildInjection(mind, { identity: { name: card.name, form: config.cards?.form ?? '你' }, query: String(body?.query ?? ''), audienceRole: String(body?.audienceRole ?? 'owner') })
                  return json({ ok: true, query: String(body?.query ?? ''), tail: String(inj.tail ?? ''), used: inj.used ?? [] })
                } catch (error) { return json({ ok: false, error: error.message }) }
              }
              if (op === 'styleProfile') {
                const card = lib.list().find((c) => c.id === String(body?.id ?? ''))
                const m = card ? mindFor(card) : mind
                return json({ ok: true, profile: getStyleProfile(m), brief: styleBrief(getStyleProfile(m) ?? {}) })
              }
              if (op === 'styleEvolutionState') {
                const card = lib.list().find((c) => c.id === String(body?.id ?? ''))
                return json({ ok: true, ...evolutionState(card ? mindFor(card) : mind) })
              }
              if (op === 'styleEvolve') {
                const card = lib.list().find((c) => c.id === String(body?.id ?? ''))
                const rr = evolveStyle(card ? mindFor(card) : mind, { knob: body?.knob, step: body?.step, samples: body?.samples, reason: body?.reason, nowMs: Date.now() }); if (rr.ok) recordAction(mind.db, { kind: 'style', target: 'card:' + String(body?.id ?? ''), note: '演化 ' + String(body?.knob ?? '') + ' ' + String(body?.step ?? ''), rollback: 'styleRollback', nowMs: Date.now() }); return json(rr)
              }
              if (op === 'styleEvolutionPause') {
                const card = lib.list().find((c) => c.id === String(body?.id ?? ''))
                return json(pauseStyleEvolution(card ? mindFor(card) : mind, body?.reason))
              }
              if (op === 'styleEvolutionResume') {
                const card = lib.list().find((c) => c.id === String(body?.id ?? ''))
                return json(resumeStyleEvolution(card ? mindFor(card) : mind))
              }
              if (op === 'styleDrift') {
                const card = lib.list().find((c) => c.id === String(body?.id ?? ''))
                return json(driftReport(card ? mindFor(card) : mind))
              }
              if (op === 'emojiPacks') return json({ ok: true, items: listPacks() })
              if (op === 'emojiPackSave') return json(savePack({ id: body?.id, name: body?.name, images: body?.images }))
              if (op === 'emojiPackLoad') return json(loadPack({ id: body?.id }))
              if (op === 'emojiSettings') return json({ ok: true, settings: normalizeEmojiSettings(JSON.parse(getMeta(mind.db, 'emoji.settings.v1', 'null') ?? 'null') ?? { mode: 'off' }), catalog: emojiCatalog() })
              if (op === 'emojiSettingsSet') { const next = normalizeEmojiSettings(body?.settings ?? {}); setMeta(mind.db, 'emoji.settings.v1', JSON.stringify(next)); return json({ ok: true, settings: next }) }
              if (op === 'memeSettings') return json({ ok: true, tone: Number(getMeta(mind.db, 'meme.tone.v1', '0') ?? 0) })
              if (op === 'memeSettingsSet') { const tone = Math.max(0, Math.min(100, Math.round(Number(body?.tone) || 0))); setMeta(mind.db, 'meme.tone.v1', String(tone)); return json({ ok: true, tone }) }
              if (op === 'memoryDigest') return json(buildMemoryDigest(mind.db, { kek: mind.kek, rebuild: body?.rebuild === true, maxChars: body?.maxChars, topK: body?.topK, nowMs: Date.now() }))
              if (op === 'archiveDeleted') return json({ ok: true, items: archiveTombstones(mind) })
              if (op === 'archiveRebuildFts') return json(rebuildArchiveFts(mind, { period: body?.period }))
              if (op === 'archiveExport') return json(exportNdjson(mind, { from: body?.from, to: body?.to, sessionId: body?.sessionId, personId: body?.personId, consent: body?.consent, outFile: body?.outFile, redact: body?.redact, dedupe: body?.dedupe, limit: body?.limit }))
              if (op === 'archivePrivacy') return json({ ok: true, privacy: archivePrivacyReport(mind) })
              if (op === 'archiveHarden') return json({ ok: true, result: hardenArchivePaths(mind) })
              if (op === 'archiveSystemEvent') return json(appendSystemEvent(mind, { kind: body?.kind, detail: body?.detail, ref: body?.ref, nowMs: Date.now() }))
              if (op === 'archiveHealth') return json({ ok: true, health: archiveHealth(mind) })
              if (op === 'extractionCompare') return json(compareExtractions(mind, body?.a, body?.b))
              if (op === 'extractionsList') return json({ ok: true, items: listExtractions(mind, { stage: body?.stage, limit: body?.limit }) })
              if (op === 'memorySegments') return json({ ok: true, items: segmentsForEvent(mind, { eventId: body?.sourceRef ?? body?.id, sessionId: body?.sessionId }) })
              if (op === 'archiveEdit') return json(editArchiveEvent(mind, { targetRef: body?.targetRef, text: body?.text, sessionId: body?.sessionId, nowMs: Date.now() }))
              if (op === 'archiveDelete') return json(deleteArchiveEvent(mind, { targetRef: body?.targetRef, reason: body?.reason, nowMs: Date.now() }))
              if (op === 'archiveTombstones') return json({ ok: true, items: listEventTombstones(mind) })
              if (op === 'segmentsList') return json({ ok: true, items: listSegmentsFor(mind, { sessionId: body?.sessionId, day: body?.day, kind: body?.kind, limit: body?.limit }) })
              if (op === 'segmentBuild') return json(buildSegments(mind, { sessionId: body?.sessionId, day: body?.day, nowMs: Date.now() }))
              if (op === 'segmentGet') return json({ ok: true, item: getSegmentFor(mind, body?.id) })
              if (op === 'archiveSessions') return json({ ok: true, items: listArchiveSessions(mind, { days: body?.days }) })
              if (op === 'archiveSession') return json({ ok: true, id: String(body?.sessionId ?? ''), items: readArchiveSession(mind, body?.sessionId, { days: body?.days }) })
              if (op === 'archiveRetention') return json({ ok: true, keepDays: getArchiveRetention(mind) })
              if (op === 'archiveRetentionSet') return json(setArchiveRetention(mind, body?.keepDays))
              if (op === 'archivePlan') return json({ ok: true, items: archivePlan(mind, { keepDays: body?.keepDays, nowMs: Date.now() }) })
              if (op === 'archiveDelete') return json(deleteArchiveDay(mind, body?.day, { confirm: body?.confirm, nowMs: Date.now() }))
              if (op === 'archiveTrim') return json(trimArchive(mind, { keepDays: body?.keepDays, confirm: body?.confirm, nowMs: Date.now() }))
              if (op === 'archiveFind') return json({ ok: true, items: findArchive(mind, { sourceRef: body?.sourceRef, quote: body?.quote, days: body?.days, personId: body?.personId }) })
              if (op === 'archiveView') return json({ ok: true, ...buildDayView(mind, body?.day) })
              if (op === 'archiveGenerate') return json({ ok: true, ...writeDayView(mind, body?.day) })
              if (op === 'archiveStats') return json({ ok: true, items: archiveStats(mind, { days: body?.days }) })
              if (op === 'archiveDay') return json({ ok: true, day: String(body?.day ?? ''), items: readArchiveDay(mind, body?.day) })
              if (op === 'favorites') return json({ ok: true, items: listFavorites(mind.db, { limit: body?.limit }) })
              if (op === 'favoriteAdd') return json(addFavorite(mind.db, { kind: body?.kind, title: body?.title, url: body?.url, note: body?.note, nowMs: Date.now() }))
              if (op === 'favoriteRemove') return json(removeFavorite(mind.db, body?.id))
              if (op === 'actionLog') return json({ ok: true, items: recentActions(mind.db, { limit: body?.limit }) })
              if (op === 'actionLogAdd') return json(recordAction(mind.db, { kind: body?.kind, target: body?.target, note: body?.note, rollback: body?.rollback, nowMs: Date.now() }))
              if (op === 'wakeCheck') return json(wakeCheck(mind, { nowMs: Date.now() }))
              if (op === 'memeSearch') return json(searchMeme(body?.query))
              if (op === 'styleLibraryList') {
                const card = lib.list().find((c) => c.id === String(body?.id ?? ''))
                return json({ ok: true, items: listStyleSources(card ? mindFor(card) : mind) })
              }
              if (op === 'styleRefs') {
                const card = lib.list().find((c) => c.id === String(body?.id ?? ''))
                return json(retrieveStyleSamples(card ? mindFor(card) : mind, { source: body?.source, query: body?.query, n: body?.n }))
              }
              if (op === 'styleKnobsSet') {
                const card = lib.list().find((c) => c.id === String(body?.id ?? ''))
                const m = card ? mindFor(card) : mind
                const kr = setStyleKnobs(m, body?.knobs ?? {}); if (kr.ok) recordAction(mind.db, { kind: 'style', target: 'card:' + String(body?.id ?? ''), note: '旋钮保存', rollback: 'styleRollback', nowMs: Date.now() }); return json(kr)
              }
              if (op === 'styleLearn') {
                const card = lib.list().find((c) => c.id === String(body?.id ?? ''))
                const m = card ? mindFor(card) : mind
                const own = (!Array.isArray(body?.texts) || body.texts.length === 0) ? (() => { try { return listSamples(m.db, { limit: body?.limit ?? 50 }).map((x) => String(x.assistant ?? '')).filter(Boolean) } catch { return [] } })() : []
                const r = learnStyle(m, { texts: Array.isArray(body?.texts) && body.texts.length ? body.texts : own, source: body?.source ?? (own.length ? 'self-replies' : 'import'), alpha: body?.alpha, nowMs: Date.now() })
                return json(r)
              }
              if (op === 'styleFeedback') {
                const card = lib.list().find((c) => c.id === String(body?.id ?? ''))
                const m = card ? mindFor(card) : mind
                return json(addStyleFeedback(m, { label: body?.label, text: body?.text, source: body?.source ?? 'user', nowMs: Date.now() }))
              }
              if (op === 'styleFeedbackList') {
                const card = lib.list().find((c) => c.id === String(body?.id ?? ''))
                const m = card ? mindFor(card) : mind
                return json({ ok: true, items: listStyleFeedback(m, { limit: body?.limit }) })
              }
              if (op === 'styleLearnFrom') {
                const card = lib.list().find((c) => c.id === String(body?.id ?? ''))
                const m = card ? mindFor(card) : mind
                const source = String(body?.source ?? '')
                if (source === 'bili') return json(await learnStyleFromBili(m, { bvid: body?.bvid, url: body?.url, limit: body?.limit, alpha: body?.alpha }))
                if (source === 'tieba') return json(await learnStyleFromTieba(m, { url: body?.url, limit: body?.limit, alpha: body?.alpha }))
                return json({ ok: false, reason: 'unsupported_source' })
              }
              if (op === 'styleRollback') {
                const card = lib.list().find((c) => c.id === String(body?.id ?? ''))
                const m = card ? mindFor(card) : mind
                return json(rollbackStyle(m, body?.version))
              }
              if (op === 'cardContext') {
                try {
                  const card = lib.parse(String(body?.id ?? ''))
                  return json(cardContext(card, { section: body?.section || 'all', query: String(body?.query ?? '') }))
                } catch (error) { return json({ ok: false, error: error.message }) }
              }
              if (op === 'get') {
                try {
                  const card = lib.parse(String(body?.id ?? ''))
                  return json({
                    ok: true,
                    card: {
                      id: body.id,
                      name: card.name ?? '',
                      cover: card.cover ?? '',
                      avatar: card.avatar ?? '',
                      oneLine: card.oneLine ?? '',
                      traits: card.traits ?? {},
                      rules: card.rules ?? [],
                      voice: {
                        self: card.voice?.['自称'] ?? '',
                        address: card.voice?.['称呼你'] ?? '',
                        length: card.voice?.['句长'] ?? '',
                        banned: card.banned ?? [],
                        examples: card.voice?.['例句'] ?? '',
                      },
                      likes: card.likes ?? [],
                      dislikes: card.dislikes ?? [],
                      reactions: card.reactions ?? [],
                      dialogues: card.dialogues ?? [],
                      world: card.world ?? '',
                      routine: card.routine ?? [],
                      judgment: card.judgment ?? '',
          canon: card.canon ?? '',
                      relationClose: card.relationClose ?? '',
                      relationStranger: card.relationStranger ?? '',
                      antiDialogues: card.antiDialogues ?? [],
                      contradictions: card.contradictions ?? [],
                      goals: card.goals ?? [],
                      fears: card.fears ?? [],
                      boundaries: card.boundaries ?? [],
                      secrets: card.secrets ?? [],
                      triggers: card.triggers ?? [],
                      knowledge: card.knowledge ?? [],
                      conflictRepair: card.conflictRepair ?? '',
                      firstMessage: card.firstMessage ?? '',
                      alternateGreetings: card.alternateGreetings ?? [],
                    },
                  })
                } catch (error) {
                  return json({ ok: false, error: error.message })
                }
              }
                if (op === 'backupCard') {
  const card = lib.list().find((c) => c.id === String(body?.id ?? ''))
  if (!card) return json({ ok: false, error: 'card_not_found' })
  let md = ''
  try { md = lib.read(card.id) } catch { md = '' }
  const r = backupCard({ cardId: card.id, dataDir: lib.dataDirOf(card.id), cardMarkdown: md, destRoot: cardBackupRoot(mind.dataDir), nowMs: Date.now() })
  return json(r)
}
if (op === 'cardBackups') {
  return json({ ok: true, items: listCardBackups(cardBackupRoot(mind.dataDir)) })
}
if (op === 'scopeGet') {
  const card = lib.list().find((c) => c.id === String(body?.id ?? ''))
  if (!card) return json({ ok: false, error: 'card_not_found' })
  return json({ ok: true, ...(withCardDbReadOnly(lib.dataDirOf(card.id), (db) => getScope(db)) ?? { hostRead: true, teach: true, shareToOuting: false }) })
}
if (op === 'scopeSet') {
  const card = lib.list().find((c) => c.id === String(body?.id ?? ''))
  if (!card) return json({ ok: false, error: 'card_not_found' })
  return json(withCardDb(lib.dataDirOf(card.id), (db) => setScope(db, body ?? {})) ?? { ok: false, error: 'card_db_missing' })
}
if (op === 'rulesHistory') {
                  const card = lib.list().find((c) => c.id === String(body?.id ?? ''))
                  if (!card) return json({ ok: false, error: 'card_not_found' })
                  let hist = []
                  try { hist = JSON.parse(getMeta(mind.db, 'rules.history.' + card.id, '[]') ?? '[]') } catch { hist = [] }
                  return json({ ok: true, history: hist })
                }
                if (op === 'rulesRollback') {
                  const card = lib.list().find((c) => c.id === String(body?.id ?? ''))
                  if (!card) return json({ ok: false, error: 'card_not_found' })
                  let hist = []
                  try { hist = JSON.parse(getMeta(mind.db, 'rules.history.' + card.id, '[]') ?? '[]') } catch { hist = [] }
                  const item = hist[Number(body?.index ?? 0)]
                  if (!item) return json({ ok: false, error: 'no_history' })
                  try {
                    const raw = lib.read(card.id)
                    const markdown = patchCardMarkdown(raw, { rules: item.rules ?? [] })
                    const res = lib.update(card.id, markdown)
                    if (!res.ok) return json({ ok: false, error: res.reason })
                    return json({ ok: true, id: res.id, rules: item.rules ?? [] })
                  } catch (error) {
                    return json({ ok: false, error: error.message })
                  }
                }
              if (op === 'update') {
                  const spec = body?.spec ?? {}
                try {
                  // 定向补丁：只改 spec 里给出的项，其它行逐字保留。
                  // （旧实现用 buildCardMarkdown 整体重建，会把表单表达不了的内容全冲掉）
                    try {
                      const cur = parseCard(lib.read(String(body?.id ?? '')) ?? '')
                                          if (cur && Array.isArray(spec.rules) && JSON.stringify(cur.rules ?? []) !== JSON.stringify(spec.rules)) {
                        const key = 'rules.history.' + String(body?.id ?? cur.id ?? '')
                        const hist = JSON.parse(getMeta(mind.db, key, '[]') ?? '[]')
                        hist.unshift({ at: new Date().toISOString(), rules: cur.rules ?? [] })
                        setMeta(mind.db, key, JSON.stringify(hist.slice(0, 10)))
                      }
                    } catch { /* 快照失败不挡保存 */ }
                  const patch = {
                    name: spec.name,
                    form: spec.form ?? spec.voice?.address,
                    oneLine: spec.oneLine ?? spec.one_line,
                    age: spec.age,
                    school: spec.school,
                    traits: spec.traits,
                    rules: spec.rules,
                    reactions: spec.reactions,
                    dialogues: spec.dialogues,
                    world: spec.world,
                    routine: spec.routine,
                    judgment: spec.judgment,
                    relationClose: spec.relationClose,
                    relationStranger: spec.relationStranger,
                    antiDialogues: spec.antiDialogues,
                    contradictions: spec.contradictions,
                    banned: spec.voice?.banned ?? spec.banned,
                  }
                  for (const k of Object.keys(patch)) if (patch[k] === undefined) delete patch[k]
                  const raw = lib.read(String(body?.id ?? ''))
                  const markdown = patchCardMarkdown(raw, patch)
                  // 护栏：补丁不该让卡大幅缩水。缩水说明选到了错误的写入路径（会把表单表达不了的内容冲掉）。
                  const beforeBytes = Buffer.byteLength(raw, 'utf8')
                  const afterBytes = Buffer.byteLength(markdown, 'utf8')
                  if (beforeBytes > 200 && afterBytes < beforeBytes * 0.6) {
                    return json({
                      ok: false,
                      error: `保存被拒绝：结果只有原卡的 ${Math.round((afterBytes / beforeBytes) * 100)}%（${beforeBytes} → ${afterBytes} 字节），疑似被整体重建`,
                    })
                  }
                  const res = lib.update(String(body?.id ?? ''), markdown)
                  if (!res.ok) return json({ ok: false, error: res.reason })
                  const sync = presetSync()
                  return json({ ok: true, id: res.id, name: res.name, chars: lib.brief(res.id).chars, sync })
                } catch (error) {
                  return json({ ok: false, error: error.message })
                }
              }
              if (op === 'tokenStats') {
                const card = lib.list().find((c) => c.id === String(body?.id ?? ''))
                if (!card) return json({ ok: false, error: 'card_not_found' })
                const stats = withCardDbReadOnly(lib.dataDirOf(card.id), (db) => tokenStats(db, { days: body?.days ?? 30, tz: config.tz })) ?? tokenStats(null, {})
                const budget = Number(card.tokenBudgetPerDay ?? 0) || 0
                return json({ ok: true, stats, budget, muted: budget > 0 && stats.today.total >= budget, warn: budget > 0 && stats.today.total >= budget * 0.8 })
              }
              if (op === 'setTokenBudget') {
                const r = lib.setBudget(String(body?.id ?? ''), body?.budget ?? 0)
                return json(r.ok ? { ok: true, budget: r.budget } : { ok: false, error: r.reason })
              }
              if (op === 'learn') {
                const card = lib.list().find((c) => c.id === String(body?.id ?? ''))
                if (!card) return json({ ok: false, error: 'card_not_found' })
                const data = withCardDbReadOnly(lib.dataDirOf(card.id), (db) => ({ interests: listInterests(db), candidates: listCandidates(db), sources: learningStats(db).sources, candidateStats: learningStats(db).candidateStats }))
                return json({ ok: true, ...(data ?? { interests: [], candidates: [], sources: [], candidateStats: [] }) })
              }
              if (op === 'expression') {
  const card = lib.list().find((c) => c.id === String(body?.id ?? ''))
  if (!card) return json({ ok: false, error: 'card_not_found' })
  const stats = withCardDbReadOnly(lib.dataDirOf(card.id), (db) => {
    let quotes = []
    try { quotes = db.prepare("SELECT quote FROM memories WHERE lifecycle = 'active' AND quote IS NOT NULL AND quote != '' ORDER BY created_at DESC LIMIT 200").all().map((x) => String(x.quote)) } catch { quotes = [] }
    const buckets = { '≤10': 0, '11–20': 0, '21–40': 0, '>40': 0 }
    const punct = { '，': 0, '。': 0, '！': 0, '？': 0, '…': 0, '~': 0 }
    let emoji = 0
    for (const q of quotes) {
      const n = q.length
      if (n <= 10) buckets['≤10'] += 1; else if (n <= 20) buckets['11–20'] += 1; else if (n <= 40) buckets['21–40'] += 1; else buckets['>40'] += 1
      for (const k of Object.keys(punct)) if (q.includes(k)) punct[k] += 1
      if (/[🌀-🫿]/u.test(q)) emoji += 1
    }
    return { total: quotes.length, buckets, punct, emoji }
  }) ?? { total: 0 }
  return json({ ok: true, voice: card.voice ?? {}, examples: card.voice?.examples ?? '', dialogues: card.dialogues ?? [], stats })
}
if (op === 'schedule') {
  const card = lib.list().find((c) => c.id === String(body?.id ?? ''))
  if (!card) return json({ ok: false, error: 'card_not_found' })
  const data = withCardDbReadOnly(lib.dataDirOf(card.id), (db) => {
    const focus = getFocus(db)
    let days = []
    try { days = db.prepare("SELECT substr(at, 1, 10) AS date, COUNT(*) AS value FROM activity_checkpoints WHERE at >= ? GROUP BY substr(at, 1, 10) ORDER BY date").all(new Date(Date.now() - 60 * 86400000).toISOString()) } catch { days = [] }
    return { focus, days, socialBattery: socialBatteryState(db, { nowMs: Date.now() }) }
  }) ?? { focus: null, days: [], socialBattery: null }
  let energy = null
  try { energy = mind.presence.status({}).data?.energy ?? null } catch { energy = null }
  let nextProactive = null
  try { nextProactive = shouldReachOut(mind.db, { nowMs: Date.now() }) } catch { nextProactive = null }
  return json({ ok: true, routine: card.routine ?? [], ...data, energy, nextProactive })
}
if (op === 'retentionPlan') {
  const card = lib.list().find((c) => c.id === String(body?.id ?? ''))
  if (!card) return json({ ok: false, error: 'card_not_found' })
  return json(withCardDbReadOnly(lib.dataDirOf(card.id), (db) => planRetention(db, { nowMs: Date.now() })) ?? { ok: false })
}
if (op === 'retentionSet') {
  const card = lib.list().find((c) => c.id === String(body?.id ?? ''))
  if (!card) return json({ ok: false, error: 'card_not_found' })
  return json(withCardDb(lib.dataDirOf(card.id), (db) => setRetentionPolicy(db, body?.policy ?? {})) ?? { ok: false })
}
if (op === 'memoryLayers') {
  const card = lib.list().find((c) => c.id === String(body?.id ?? ''))
  if (!card) return json({ ok: false, error: 'card_not_found' })
  return json(withCardDbReadOnly(lib.dataDirOf(card.id), (db) => {
    const out = memoryLayers(db, { limit: body?.limit, nowMs: Date.now() })
    const dec = (x) => ({ ...x, gist: x.gist ? (decField(x.gist, mind.kek) ?? '') : x.gist, title: x.title ? (decField(x.title, mind.kek) ?? '') : x.title })
    return { ...out, current: (out.current ?? []).map(dec), important: (out.important ?? []).map(dec), unspoken: (out.unspoken ?? []).map(dec) }
  }) ?? { ok: false })
}
if (op === 'memoryUnspoken') {
  const card = lib.list().find((c) => c.id === String(body?.id ?? ''))
  if (!card) return json({ ok: false, error: 'card_not_found' })
  return json(withCardDb(lib.dataDirOf(card.id), (db) => body?.remove === true ? unmarkUnspoken(db, { memoryId: body?.memoryId }) : markUnspoken(db, { memoryId: body?.memoryId, note: body?.note, nowMs: Date.now() })) ?? { ok: false })
}
if (op === 'graph') {
  const card = lib.list().find((c) => c.id === String(body?.id ?? ''))
  if (!card) return json({ ok: false, error: 'card_not_found' })
  const rel = readRelations(lib.cardsDir, card.id)
  const g = withCardDbReadOnly(lib.dataDirOf(card.id), (db) => buildGraph(db, { cardId: card.id, relations: rel.relations, since: body?.since ? Date.parse(body.since) : 0, types: body?.types }))
  if (!g) return json({ ok: false, error: 'graph_failed' })
  return json(body?.ego === true ? { ...egoGraph(g, { depth: body?.depth }), ok: true } : g)
}
if (op === 'consistencyCheck') {
  const card = lib.list().find((c) => c.id === String(body?.id ?? ''))
  if (!card) return json({ ok: false, error: 'card_not_found' })
  return json(withCardDbReadOnly(lib.dataDirOf(card.id), (db) => checkConsistency(db, { nowMs: Date.now() })) ?? { ok: false })
}
if (op === 'activityAutoCheckpoint') {
  const card = lib.list().find((c) => c.id === String(body?.id ?? ''))
  if (!card) return json({ ok: false, error: 'card_not_found' })
  const cardMind = mindFor(card)
  const f = getFocus(cardMind.db)
  const kind = String(body?.kind ?? f.current?.kind ?? '活动')
  const ref = String(body?.ref ?? f.current?.ref ?? '')
  let summary = ''
  let source = 'fallback'
  try {
    const complete = createLlmComplete(ctx, { maxTokens: 220 })
    const prompt = buildCheckpointPrompt({ kind, ref, note: body?.note, recent: listCheckpoints(cardMind.db, { limit: 3 }), name: card.name })
    summary = String(await complete({ system: '你只输出一段第一人称检查点，不解释。', user: prompt })).trim()
    if (summary) source = 'model'
  } catch { summary = '' }
  if (!summary) summary = fallbackCheckpoint({ kind, ref, note: body?.note })
  const cp = checkpoint(cardMind.db, { kind, ref, note: summary, nowMs: Date.now() })
  try { cardMind.memory.remember({ text: summary, gist: '活动检查点：' + kind, sensitivity: 'personal' }) } catch { /* ignore */ }
  return json({ ok: true, summary, source, checkpoint: cp })
}
if (op === 'activityFocus') {
  const card = lib.list().find((c) => c.id === String(body?.id ?? ''))
  if (!card) return json({ ok: false, error: 'card_not_found' })
  return json(withCardDbReadOnly(lib.dataDirOf(card.id), (db) => ({ ok: true, ...getFocus(db), busy: isBusy(db, { nowMs: Date.now() }), checkpoints: listCheckpoints(db, { limit: 10 }) })) ?? { ok: false })
}
if (op === 'activityBegin' || op === 'activityEnd' || op === 'activityEnqueue' || op === 'activityNext' || op === 'activityCheckpoint') {
  const card = lib.list().find((c) => c.id === String(body?.id ?? ''))
  if (!card) return json({ ok: false, error: 'card_not_found' })
  const r = withCardDb(lib.dataDirOf(card.id), (db) => {
    if (op === 'activityBegin') return beginActivity(db, { kind: body?.kind, ref: body?.ref, note: body?.note, force: body?.force === true, nowMs: Date.now() })
    if (op === 'activityEnd') return endActivity(db, { note: body?.note, nowMs: Date.now() })
    if (op === 'activityEnqueue') return enqueueActivity(db, { kind: body?.kind, ref: body?.ref, note: body?.note, nowMs: Date.now() })
    if (op === 'activityNext') return takeNextActivity(db, { nowMs: Date.now() })
    return checkpoint(db, { kind: body?.kind, ref: body?.ref, note: body?.note, commitments: body?.commitments, unfinished: body?.unfinished, privacy: body?.privacy, nowMs: Date.now() })
  })
  if (r?.ok && (op === 'activityCheckpoint' || op === 'activityBegin') && body?.note) { try { mindFor(card).memory.remember({ text: String(body.note), gist: '活动检查点', sensitivity: 'personal' }) } catch { /* ignore */ } }
  return json(r ?? { ok: false })
}
if (op === 'exportMemoryMd') {
  const card = lib.list().find((c) => c.id === String(body?.id ?? ''))
  if (!card) return json({ ok: false, error: 'card_not_found' })
  let kek = null
  try { kek = getKek({ ksDir: config.keystore, dataDir: lib.dataDirOf(card.id) }) } catch { kek = null }
  const dd = lib.dataDirOf(card.id)
  const r = withCardDb(dd, (db) => exportMemoryMarkdown(db, { limit: body?.limit, kek }))
  return json(r ?? { ok: false, error: 'card_db_missing', dataDir: dd, exists: fs.existsSync(dd + '/mind.db') })
}
if (op === 'memories') {
                const card = lib.list().find((c) => c.id === String(body?.id ?? ''))
                if (!card) return json({ ok: false, error: 'card_not_found' })
                const q = String(body?.q ?? '').trim()
                const page = Math.max(1, Number(body?.page) || 1)
                const size = Math.max(1, Math.min(50, Number(body?.size) || 10))
                const out = withCardDbReadOnly(lib.dataDirOf(card.id), (db) => {
                  const { where, args } = buildMemoryFilter({ q, person: body?.person, from: body?.from, to: body?.to })
                  const total = Number(db.prepare('SELECT COUNT(*) AS c FROM memories WHERE ' + where).get(...args)?.c ?? 0)
                  const items = db.prepare('SELECT id, gist, title, origin, sensitivity, importance, confidence, epistemic_status, pinned, protected, quote, source_ref, created_at FROM memories WHERE ' + where + ' ORDER BY created_at DESC LIMIT ? OFFSET ?').all(...args, size, (page - 1) * size)
                  const privacyView = getPrivacySettings(mind.db)
                  const safeItems = items.map((m) => {
                    const dec = { ...m }
                    for (const k of ['quote', 'gist', 'title', 'detail']) { if (typeof dec[k] === 'string' && dec[k].startsWith('enc:v1:')) { try { dec[k] = decField(dec[k], mind.kek) } catch { dec[k] = '' } } }
                    if (typeof dec.source_ref === 'string' && dec.source_ref.startsWith('arc:') && !getEvent(mind, dec.source_ref)) dec.evidence_missing = true
                    return redactMemoryItem(dec, privacyView)
                  })
                  return { total, page, size, items: safeItems }
                })
                if (!out) return json({ ok: true, total: 0, page, size, items: [] })
                return json({ ok: true, ...out })
              }
              if (op === 'versions') { const card = lib.list().find((c) => c.id === String(body?.id ?? '')); if (!card) return json({ ok: false, error: 'card_not_found' }); return json({ ok: true, items: lib.listVersions(card.id) }) }
              if (op === 'rollback') { const card = lib.list().find((c) => c.id === String(body?.id ?? '')); if (!card) return json({ ok: false, error: 'card_not_found' }); const r = lib.rollbackVersion(card.id, body?.file); return json(r) }
              if (op === 'traitAdmissions') {
  const card = lib.list().find((c) => c.id === String(body?.id ?? ''))
  if (!card) return json({ ok: false, error: 'card_not_found' })
  return json(withCardDbReadOnly(lib.dataDirOf(card.id), (db) => {
    const traits = getTraits(db)
    return { ok: true, traits: Object.fromEntries(Object.entries(traits).map(([dim, t]) => [dim, { value: t.value, injectionEnabled: t.injectionEnabled, admission: t.admission ?? null, verdict: canInject(traits, dim) }])) }
  }) ?? { ok: false })
}
if (op === 'traitAdmission') {
  const card = lib.list().find((c) => c.id === String(body?.id ?? ''))
  if (!card) return json({ ok: false, error: 'card_not_found' })
  return json(withCardDb(lib.dataDirOf(card.id), (db) => { initTraits(db); return setTraitAdmission(db, String(body?.dim ?? ''), body?.admission) }) ?? { ok: false })
}
if (op === 'mood') {
  const card = lib.list().find((c) => c.id === String(body?.id ?? ''))
  if (!card) return json({ ok: false, error: 'card_not_found' })
  return json(readMood(lib.dataDirOf(card.id)))
}
if (op === 'moodSet') {
  const card = lib.list().find((c) => c.id === String(body?.id ?? ''))
  if (!card) return json({ ok: false, error: 'card_not_found' })
  return json(writeMood(lib.dataDirOf(card.id), { values: body?.values ?? {}, trivia: body?.trivia ?? [] }))
}
if (op === 'detail') {
                const card = lib.list().find((c) => c.id === String(body?.id ?? ''))
                if (!card) return json({ ok: false, error: 'card_not_found' })
                try {
                const parsed = lib.parse(card.id)
                const dataDir = lib.dataDirOf(card.id)
                const dbInfo = withCardDbReadOnly(dataDir, (db) => {
                  let memories = 0
                  let lastAt = null
                  let recent = []
                  let traits = []
                  let history = []
                  try {
                    memories = Number(db.prepare("SELECT COUNT(*) AS c FROM memories WHERE lifecycle != 'deleted'").get()?.c ?? 0)
                    lastAt = db.prepare('SELECT MAX(created_at) AS at FROM memories').get()?.at ?? null
                    recent = db.prepare("SELECT id, gist, title, origin, created_at FROM memories WHERE lifecycle != 'deleted' ORDER BY created_at DESC LIMIT 10").all()
                  } catch { /* 空库 */ }
                  try { traits = db.prepare('SELECT dim, value, core FROM traits ORDER BY dim').all() } catch { /* ignore */ }
                  let habits = []
                  try { history = db.prepare('SELECT dim, from_value, to_value, at FROM trait_history ORDER BY at DESC LIMIT 10').all() } catch { /* ignore */ }
                  try { habits = db.prepare('SELECT kind, key, count FROM habits ORDER BY count DESC LIMIT 10').all() } catch { /* ignore */ }
                  return { memories, lastAt, recent, traits, history, habits }
                }) ?? { memories: 0, lastAt: null, recent: [], traits: [], history: [], habits: [] }
                const token = withCardDbReadOnly(dataDir, (db) => tokenStats(db, { days: body?.days ?? 30, tz: config.tz })) ?? tokenStats(null, {})
                const budget = Number(card.tokenBudgetPerDay ?? 0) || 0
                let relations = []
                let relationHistory = []
                let relationMeta = []
                try { const rr = readRelations(lib.cardsDir, card.id); relations = rr.relations; relationHistory = rr.history ?? [] } catch { relations = []; relationHistory = [] }
                try { const imps = withCardDbReadOnly(dataDir, (db) => { try { return db.prepare('SELECT person_id, dim, value FROM person_impressions').all() } catch { return [] } }) ?? []; const map = new Map(); for (const x of imps) { if (!map.has(x.person_id)) map.set(x.person_id, {}); map.get(x.person_id)[x.dim] = Number(x.value) } relationMeta = relations.map((r) => ({ subject_ref: r.subject_ref, impressions: map.get(String(r.subject_ref)) ?? {} })) } catch { relationMeta = [] }
                return json({
                  ok: true,
                  card: {
                    id: card.id,
                    name: card.name,
                    bound: Boolean(card.sessionId),
                    session: card.sessionId ?? null,
                    chars: lib.brief(card.id).chars,
                    oneLine: parsed.oneLine ?? '',
                    traits: parsed.traits ?? {},
                    timeAnchor: parsed.timeAnchor ?? {},
                    rules: parsed.rules ?? [],
                    voice: parsed.voice ?? {},
                    banned: parsed.banned ?? [],
                    likes: parsed.likes ?? [],
                    dislikes: parsed.dislikes ?? [],
                  },
                  db: dbInfo,
                  token: { stats: token, budget, muted: budget > 0 && token.today.total >= budget },
                  relations,
                  relationHistory,
                  relationMeta,
                })
                } catch (error) {
                  return json({ ok: false, error: 'detail_failed: ' + String(error.message ?? error) })
                }
              }
              if (op === 'relations') {
                const rel = readRelations(lib.cardsDir, String(body?.id ?? ''))
                return json({ ok: true, relations: rel.relations, brief: relationBrief(rel.relations) })
              }
              if (op === 'setRelations') {
                const id = String(body?.id ?? '')
                const list = (Array.isArray(body?.relations) ? body.relations : []).map((r) => {
                  const resolved = resolveSubject(mind.db, { subject_kind: r.subject_kind, subject_ref: r.subject_ref })
                  return makeRelation(r, resolved.ok ? resolved : {})
                })
                writeRelations(lib.cardsDir, id, list)
                return json({ ok: true, relations: list, brief: relationBrief(list) })
              }
              if (op === 'relationAuto') {
  const id = String(body?.id ?? '')
  const autoKey = 'relation.auto.' + id
  const lastKey = 'relation.auto.last.' + id
  if (body?.auto !== undefined) setMeta(mind.db, autoKey, body.auto ? '1' : '0')
  const rel = readRelations(lib.cardsDir, id)
  const counts = withCardDbReadOnly(lib.dataDirOf(id), (db) => { try { return db.prepare('SELECT person_id, COUNT(*) AS c FROM person_memories GROUP BY person_id').all() } catch { return [] } }) ?? []
  const { next, proposals } = planRelationAuto({ relations: rel.relations, counts, history: rel.history ?? [], nowMs: Date.now() })
  const apply = body?.apply === true
  if (apply && proposals.length) {
    const out = applyRelationAuto({ relations: next, history: rel.history ?? [], proposals, nowMs: Date.now() })
    writeRelations(lib.cardsDir, id, out.relations, out.history)
    setMeta(mind.db, lastKey, String(Date.now()))
  }
  return json({ ok: true, applied: apply, auto: getMeta(mind.db, autoKey, '0') === '1', last: Number(getMeta(mind.db, lastKey, '0')) || 0, proposals })
}
if (op === 'relationRollback') {
  const id = String(body?.id ?? '')
  const rel = readRelations(lib.cardsDir, id)
  const r = rollbackRelationAuto({ relations: rel.relations, history: rel.history ?? [], subjectRef: body?.subject_ref, nowMs: Date.now() })
  if (!r.ok) return json({ ok: false, error: r.reason })
  writeRelations(lib.cardsDir, id, r.relations, r.history)
  return json({ ok: true, reverted: r.reverted })
}
if (op === 'relationEvent') {
                const id = String(body?.id ?? '')
                const rel = readRelations(lib.cardsDir, id)
                const ref = String(body?.subject_ref ?? '')
                const idx = rel.relations.findIndex((r) => r.subject_ref === ref || r.label === ref)
                if (idx < 0) return json({ ok: false, error: 'relation_not_found' })
                let cur = rel.relations[idx]
                if (body?.delta != null) {
                  const ev = applyRelationEvent(cur, { delta: Number(body.delta), evidence: body?.evidence, nowMs: Date.now() })
                  if (!ev.ok) return json({ ok: false, error: ev.reason })
                  cur = ev.relation
                }
                if (body?.toKind) {
                  const threshold = Number(getParams({ root: libRoot }).relation?.kindFlipThreshold ?? 100)
                  const flip = maybeFlipKind(cur, { toKind: String(body.toKind), threshold, nowMs: Date.now() })
                  if (!flip.ok) return json({ ok: false, error: flip.reason, evidenceCount: flip.evidenceCount ?? null, threshold })
                  cur = flip.relation
                }
                rel.relations[idx] = cur
                writeRelations(lib.cardsDir, id, rel.relations)
                return json({ ok: true, relation: cur, brief: relationBrief(rel.relations) })
              }
              if (op === 'delete') {
                const res = lib.remove(String(body?.id ?? ''))
                if (!res.ok) {
                  return json({
                    ok: false,
                    error: res.reason === 'bound' ? '这张卡已绑定到某个会话，先解绑再删' : res.reason,
                  })
                }
                // 删完立刻再清一次：句柄已释放时就不留待删账
                const purged = res.pendingDelete ? lib.purgePendingDeletes() : null
                const sync = presetSync()
                return json({ ok: true, sync, purged })
              }
              if (op === 'attach') {
                const res = lib.attach(String(body?.id ?? ''))
                if (!res.ok) return json({ ok: false, error: res.reason })
                const sync = presetSync()
                return json({ ok: true, sync })
              }
              if (op === 'release') {
                const res = lib.release(String(body?.id ?? ''))
                if (!res.ok) return json({ ok: false, error: res.reason })
                const sync = presetSync()
                return json({ ok: true, already: Boolean(res.already), sync })
              }
              return json({ ok: false, error: `unknown op: ${op}` })
            },
          },
          {
            path: '/api/dsh-mind/onboard',
            fetch: async (req) => {
              const body = await req.json().catch(() => ({}))
              try {
                const r = mind.memory.onboard({ name: body?.name, address: body?.address })
                return json({ ok: Boolean(r.ok), data: r.data ?? null, error: r.error ?? null })
              } catch (error) {
                return json({ ok: false, error: { reason_code: 'onboard_failed', message: error.message } })
              }
            },
          },
          {
            path: '/api/dsh-mind/import',
            fetch: async (req) => {
              const body = await req.json().catch(() => ({}))
              try {
                const cardId = body?.cardId ? String(body.cardId) : null
                let target = mind
                if (cardId) {
                  const card = lib.list().find((c) => c.id === cardId)
                  if (!card) return json({ ok: false, error: { reason_code: 'card_not_found', message: '没有这张卡' } })
                  target = mindFor(card)
                }
                const r = await target.memory.import({
                  mode: body?.mode,
                  text: body?.text,
                  preview: body?.preview === true,
                  localFallback: body?.localFallback === true,
                  acknowledgeExternal: body?.acknowledgeExternal === true,
                })
                return json({ ok: Boolean(r.ok), data: r.data ?? null, error: r.error ?? null })
              } catch (error) {
                return json({ ok: false, error: { reason_code: 'import_failed', message: error.message } })
              }
            },
          },
          {
            path: '/api/dsh-mind/remember',
            fetch: async (req) => {
              const body = await req.json().catch(() => ({}))
              try {
                const text = String(body?.text ?? '').trim()
                if (!text) return json({ ok: false, error: { reason_code: 'missing_text', message: '请说一句要她记住的话' } })
                if (body?.sync !== true && !body?.person) {
                  const r = await mind.memory.rememberAsync({ text, sensitivity: ['normal', 'personal', 'sensitive', 'restricted'].includes(body?.sensitivity) ? body.sensitivity : 'normal' }, { timeoutMs: Number(body?.timeoutMs) || 1500 })
                  return json({ ...r, ...(r.data ?? {}) })
                }
                const r = mind.memory.remember({
                  text,
                  gist: body?.gist ? String(body.gist) : undefined,
                  quote: body?.quote ? String(body.quote) : undefined,
                  sourceRef: body?.sourceRef ? String(body.sourceRef) : undefined,
                  factKey: body?.factKey ? String(body.factKey) : undefined,
                  value: body?.value === undefined ? undefined : String(body.value),
                  person: body?.person ? String(body.person) : undefined,
                  salience: Number.isFinite(body?.salience) ? Number(body.salience) : 0.8,
                  sensitivity: ['normal', 'personal', 'sensitive', 'restricted'].includes(body?.sensitivity) ? body.sensitivity : 'normal',
                  })
                  if (!r.ok) {
                  return json({ ok: false, error: r.error ?? { reason_code: 'remember_failed', message: '没记住' } })
                }
                return json({ ok: true, receipt: r.data?.receipt ?? null, id: r.data?.id ?? null })
              } catch (error) {
                return json({ ok: false, error: { reason_code: 'remember_failed', message: error.message } })
              }
            },
          },
          {
            path: '/api/dsh-mind/recall',
            fetch: async (req) => {
              const body = await req.json().catch(() => ({}))
              try {
                const query = String(body?.query ?? '').trim()
                if (!query) {
                  return json({ ok: false, error: { reason_code: 'missing_query', message: '请输入查询内容' } })
                }
                // 可选按卡过滤：查哪张卡，就打开那张卡的记忆库
                let target = mind
                let cardInfo = null
                if (body?.cardId) {
                  const card = lib.list().find((c) => c.id === String(body.cardId))
                  if (!card) return json({ ok: false, error: { reason_code: 'card_not_found', message: '没有这张卡' } })
                  target = mindFor(card)
                  cardInfo = { id: card.id, name: card.name }
                }
                // 面板查看 ≠ 她想起：不记 access_log
                const r = target.memory.recall({ query, k: Number(body?.k ?? 6), recordAccess: false })
                if (!r.ok) return json({ ok: false, error: r.error ?? { reason_code: 'recall_failed', message: '召回失败' } })
                const d = r.data ?? {}
                const rejects = (d.trace?.rejects ?? []).map((x) => ({
                  id: x.id,
                  reason: x.reason,
                  human: humanizeReason(x.reason),
                }))
                // 落选条目的正文摘要：面板要能看懂「落选的是哪条」
                try {
                  const ids = rejects.map((x) => x.id).filter(Boolean)
                  if (ids.length > 0) {
                    const ph = ids.map(() => '?').join(',')
                    const rows = mind.db.prepare(`SELECT id, gist FROM memories WHERE id IN (${ph})`).all(...ids)
                    const gistOf = new Map(rows.map((row) => [row.id, row.gist]))
                    for (const x of rejects) x.gist = gistOf.get(x.id) ?? null
                  }
                } catch {
                  /* 取摘要失败不影响原因展示 */
                }
                return json({
                  ok: true,
                  card: cardInfo,
                  hits: (d.hits ?? []).map((h) => ({
                    id: h.id,
                    gist: h.gist,
                    detail: h.detail ?? null,
                    fade: h.fade ?? null,
                    P: h.P,
                    C: h.C,
                    A: h.A,
                    I: h.I,
                    weak: Boolean(h.weak),
                    reasons: Array.isArray(h.reasons) ? h.reasons : [],
                  })),
                  weak: d.weak ?? [],
                  rejects,
                  summary: {
                    threshold: d.trace?.threshold ?? null,
                    candidates: d.trace?.candidates ?? 0,
                    eligible: d.trace?.eligible ?? 0,
                    quota: d.trace?.quota ?? 0,
                    maxC: d.trace?.maxC ?? 0,
                    gated: d.trace?.gate ?? null,
                  },
                })
              } catch (error) {
                return json({ ok: false, error: { reason_code: 'recall_failed', message: error.message } })
              }
            },
          },
          {
            path: '/api/dsh-mind/identity',
            fetch: async (req) => {
              const body = await req.json().catch(() => ({}))
              try {
                const op = String(body?.op ?? 'list')
                if (op === 'list') return json({ ok: true, imports: listIdentityImports(mind.db, { status: body?.status ?? null, limit: body?.limit ?? 20 }) })
                  if (op === 'get') {
                  const rec = getIdentityImport(mind.db, String(body?.id ?? ''))
                  return json(rec ? { ok: true, import: rec } : { ok: false, error: 'import_not_found' })
                }
                if (op === 'import') {
                  const r = importIdentity({ db: mind.db, bundle: body?.bundle, nowMs: Date.now() })
                  return json(r.ok ? { ok: true, importId: r.importId, candidates: r.candidates, conflicts: r.conflicts, can_assemble: r.can_assemble } : { ok: false, error: r.error })
                }
                if (op === 'approve') {
                  const r = approveIdentityImport({ db: mind.db, dataDir: mind.dataDir, id: body?.id, accept: body?.accept, approvedBy: 'user' })
                  return json(r.ok ? { ok: true, approved: r.approved, importMap: r.importMap } : { ok: false, error: r.error })
                }
                if (op === 'reject') {
                  const r = rejectIdentityImport({ db: mind.db, id: body?.id, approvedBy: 'user' })
                  return json(r.ok ? { ok: true, status: r.status } : { ok: false, error: r.error })
                }
                return json({ ok: false, error: `unknown op: ${op}` })
              } catch (error) {
                return json({ ok: false, error: error.message })
              }
            },
          },
          {
            path: '/api/dsh-mind/learn',
            fetch: async (req) => {
              const body = await req.json().catch(() => ({}))
              try {
                const op = String(body?.op ?? 'list')
                if (op === 'list') return json({ ok: true, interests: listInterests(mind.db), candidates: listCandidates(mind.db), sources: learningStats(mind.db).sources, candidateStats: learningStats(mind.db).candidateStats })
                if (op === 'ingest') {
                  const r = ingestLearning(mind.db, {
                    text: body?.text,
                    source: { url: body?.url, kind: body?.sourceKind },
                    memory: mind.memory,
                    nowMs: Date.now(),
                  })
                  return json(r.ok ? { ok: true, report: r.report } : { ok: false, error: r.reason })
                }
                if (op === 'confirm') {
                  const r = confirmInterest(mind.db, String(body?.topic ?? ''), { status: body?.status === 'retired' ? 'retired' : 'active' })
                  return json(r.ok ? { ok: true } : { ok: false, error: 'interest_not_found' })
                }
                if (op === 'promote') {
                  const r = promoteCandidate(mind.db, { id: body?.id, memory: mind.memory, nowMs: Date.now() })
                  return json(r.ok ? { ok: true, memoryId: r.memoryId } : { ok: false, error: r.reason })
                }
                return json({ ok: false, error: `unknown op: ${op}` })
              } catch (error) {
                return json({ ok: false, error: error.message })
              }
            },
          },
          {
            path: '/api/dsh-mind/diagnostics',
            fetch: async (req) => {
              const body = await req.json().catch(() => ({}))
              try {
                const op = String(body?.op ?? 'selfcheck')
                if (op === 'observation') {
                  const st = advance(loadEmotion(mind.db), Date.now())
                  return json({ ok: true, emotion: { text: describeLayers(st), layers: st.layers, scar: st.scar, at: st.at }, beliefs: beliefsBrief(mind.db), habits: listHabits(mind.db, { limit: 10 }) })
                }
                if (op === 'emotionState') {
                  const st = advance(loadEmotion(mind.db), Date.now())
                  return json({ ok: true, state: st, text: describeLayers(st) })
                }
                if (op === 'emotionEvent') {
                  const cur = advance(loadEmotion(mind.db), Date.now())
                  const r = applyEvent(cur, { deltas: body?.deltas ?? {}, impact: body?.impact === true, nowMs: Date.now(), aftershockMs: body?.aftershockMs })
                  saveEmotion(mind.db, r.state)
                  return json({ ok: true, aftershock: r.aftershock, text: describeLayers(r.state) })
                }
                if (op === 'consolidateNightly') return json(consolidateNightly(mind.db, { nowMs: body?.nowMs ?? Date.now() }))
if (op === 'consolidateWeekly') return json(consolidateWeekly(mind.db, { nowMs: body?.nowMs ?? Date.now() }))
if (op === 'procedureRecord') return json(recordProcedure(mind.db, { name: body?.name, steps: body?.steps, success: body?.success, nowMs: Date.now() }))
if (op === 'procedures') return json({ ok: true, procedures: listProcedures(mind.db) })
if (op === 'procedureRevise') return json(reviseProcedure(mind.db, { name: body?.name, steps: body?.steps, nowMs: Date.now() }))
if (op === 'procedureFix') return json({ ok: true, hint: procedureFixHint(mind.db, { name: body?.name }) })
if (op === 'quarantineList') return json({ ok: true, items: listQuarantine(mind.db, { status: body?.status, limit: body?.limit }) })
if (op === 'quarantineDecide') {
  const act = String(body?.action ?? 'approve')
  return json(act === 'reject' ? rejectQuarantine(mind.db, body?.id) : approveQuarantine(mind.db, body?.id, { nowMs: Date.now() }))
}
if (op === 'deliveryPlan') return json({ ok: true, ...deliveryPlan(body?.text, { mood: body?.mood, nowMs: Date.now() }) })
if (op === 'proactiveCheck') return json(proactiveDecision(mind.db, { nowMs: Date.now(), lastContactAt: body?.lastContactAt ?? 0 }))
if (op === 'statusHistory') return json({ ok: true, items: statusHistory(mind.db, { limit: body?.limit }) })
if (op === 'healthCheck') { const r = mind.health.check({ tier: body?.tier ?? 'L1', diagnose: body?.diagnose === true }); return json({ ok: true, report: r.data ?? r }) }
if (op === 'statusGet') return json({ ok: true, ...getStatus(mind.db), canInterrupt: canBeInterrupted(mind.db, { nowMs: Date.now() }) })
if (op === 'statusSet') return json(setStatus(mind.db, { state: body?.state, note: body?.note, until: body?.until, nowMs: Date.now() }))
if (op === 'commands') return json({ ok: true, items: listCommands() })
if (op === 'commandMatch') return json({ ok: true, command: matchCommand(body?.text) })
if (op === 'privacyReport') return json(privacyReport(mind.db))
    if (op === 'taskRun') return json(recordTaskRun(mind.db, { runId: body?.runId, title: body?.title, status: body?.status }))
if (op === 'taskDecision') return json(recordDecision(mind.db, { runId: body?.runId, decisionId: body?.decisionId, revision: body?.revision, value: body?.value, status: body?.status }))
if (op === 'taskReceipt') return json(recordReceipt(mind.db, { runId: body?.runId, resource: body?.resource, field: body?.field, receiptId: body?.receiptId, revision: body?.revision, status: body?.status, value: body?.value }))
if (op === 'taskContext') return json(resolveTaskContext(mind.db, { runId: body?.runId }))
if (op === 'taskRuns') return json({ ok: true, items: listTaskRuns(mind.db, { limit: body?.limit }) })
if (op === 'personaStateGet') return json({ ok: true, summary: summarizePersonaState(mind.db), anchor: personaAnchorText(mind.db), prior: body?.dim ? personaPrior(mind.db, { dim: body.dim, qid: body.qid }) : null })
if (op === 'personaStateRecord') return json(recordPersonaAnswer(mind.db, body ?? {}))
if (op === 'personaDiagnose') {
  const dims = body?.dimensions ?? {}
  const out = {}
  for (const [k, v] of Object.entries(dims)) out[k] = diagnoseDimension(v)
  return json({ ok: true, dimensions: out })
}
if (op === 'timers') {
  const drain = lastDrainSnapshot()
  const diagCardTimers = body?.cardId ? (() => { try { const c = lib.list().find((x) => x.id === String(body.cardId)); return c ? mindFor(c) : null } catch { return null } })() : null
  const dm = diagCardTimers ?? mind
  const jobsSnap = dm.jobs?.snapshot?.() ?? null
  return json({ ok: true, items: [drain?.timer].filter(Boolean), jobs: jobsSnap })
}
if (op === 'metrics' || op === 'jobs' || op === 'jobEnqueue' || op === 'jobRun' || op === 'jobCancel' || op === 'memoryFeedback' || op === 'memoryFeedbackList' || op === 'memoryQuality' || op === 'growthCandidates' || op === 'growthExplain' || op === 'growthHistory' || op === 'growthPropose' || op === 'growthRollback' || op === 'growthPolicy' || op === 'growthPolicySet' || op === 'growthReview' || op === 'memoryRepairPolicy' || op === 'memoryRepairPolicySet' || op === 'memoryRepairGenerate' || op === 'memoryRepairList' || op === 'memoryRepairApply' || op === 'memoryRepairRun') {
  const diagCard = body?.cardId ? (() => { try { return lib.list().find((c) => c.id === String(body.cardId)) ?? null } catch { return null } })() : null
  const dm = diagCard ? mindFor(diagCard) : mind
  if (op === 'metrics') return json({ ok: true, metrics: dm.metrics?.snapshot?.() ?? null, jobs: dm.jobs?.snapshot?.() ?? null })
  if (op === 'jobs') {
    if (!dm.jobs) return json({ ok: false, error: 'jobs_unavailable' })
    return json({ ok: true, snapshot: dm.jobs.snapshot(), items: dm.jobs.list({ status: body?.status ?? null, kind: body?.kind ?? null, limit: body?.limit ?? 50 }) })
  }
  if (op === 'jobEnqueue') {
    if (!dm.jobs) return json({ ok: false, error: 'jobs_unavailable' })
    return json(dm.jobs.enqueue({ kind: body?.kind, payload: body?.payload ?? {}, repeatMs: body?.repeatMs, dedupeKey: body?.dedupeKey, maxAttempts: body?.maxAttempts, priority: body?.priority, runAt: body?.runAt, nowMs: Date.now() }))
  }
  if (op === 'jobRun') {
    if (!dm.jobs) return json({ ok: false, error: 'jobs_unavailable' })
    return json(await dm.jobs.runDue({ limit: body?.limit ?? 5, nowMs: Date.now() }))
  }
  if (op === 'jobCancel') {
    if (!dm.jobs) return json({ ok: false, error: 'jobs_unavailable' })
    return json(dm.jobs.cancel(body?.id))
  }
  if (op === 'memoryFeedback') {
    return json(recordMemoryFeedback(dm.db, { memoryId: body?.memoryId ?? body?.id, signal: body?.signal, note: body?.note, source: body?.source ?? 'user', actor: body?.actor ?? 'user', nowMs: Date.now() }))
  }
  if (op === 'memoryFeedbackList') {
    return json({ ok: true, items: listMemoryFeedback(dm.db, { memoryId: body?.memoryId ?? null, signal: body?.signal ?? null, limit: body?.limit ?? 50 }) })
  }
  if (op === 'memoryQuality') {
    return json(memoryQualityReport(dm.db, { nowMs: body?.nowMs ?? Date.now(), staleDays: body?.staleDays ?? 90, sampleLimit: body?.sampleLimit ?? 5 }))
  }
  if (op === 'growthCandidates') {
    return json({ ok: true, items: listGrowthCandidates(dm.db, { status: body?.status ?? 'pending', limit: body?.limit ?? 50 }) })
  }
  if (op === 'growthExplain') return json(explainGrowth(dm.db, body?.id))
  if (op === 'growthHistory') return json(growthHistory(dm.db, { limit: body?.limit ?? 50 }))
  if (op === 'growthPropose') {
    return json(proposeGrowth(dm.db, { change: body?.change ?? {}, evidence: body?.evidence, risk: body?.risk, reason: body?.reason, idempotencyKey: body?.idempotencyKey, actor: body?.actor ?? 'user', nowMs: Date.now() }))
  }
  if (op === 'growthRollback') {
    return json(rollbackGrowth(dm.db, { version: body?.version ?? null, proposalId: body?.proposalId ?? null, actor: body?.actor ?? 'user', reason: body?.reason ?? '', nowMs: Date.now() }))
  }
  if (op === 'growthPolicy') return json({ ok: true, policy: getGrowthPolicy(dm.db), lastReview: lastGrowthReview(dm.db) })
  if (op === 'growthPolicySet') {
    return json(setGrowthPolicy(dm.db, { ...(body?.policy ?? body ?? {}), actor: body?.actor ?? 'user' }))
  }
  if (op === 'growthReview') {
    return json(reviewGrowth(dm.db, { actor: body?.actor ?? 'user', nowMs: Date.now(), policy: body?.policy ?? null, limit: body?.limit ?? 20 }))
  }
  if (op === 'memoryRepairPolicy') return json({ ok: true, policy: getMemoryRepairPolicy(dm.db) })
  if (op === 'memoryRepairPolicySet') return json(setMemoryRepairPolicy(dm.db, { ...(body?.policy ?? body ?? {}), actor: body?.actor ?? 'user' }))
  if (op === 'memoryRepairGenerate') return json(generateMemoryRepairs(dm.db, { nowMs: Date.now(), limit: body?.limit ?? 50 }))
  if (op === 'memoryRepairList') return json({ ok: true, items: listMemoryRepairs(dm.db, { status: body?.status ?? null, memoryId: body?.memoryId ?? null, limit: body?.limit ?? 50 }) })
  if (op === 'memoryRepairApply') return json(applyMemoryRepair(dm.db, { id: body?.id, action: body?.action ?? null, dataDir: dm.dataDir, actor: body?.actor ?? 'user', nowMs: Date.now(), confirmDelete: body?.confirmDelete === true }))
  if (op === 'memoryRepairRun') return json(runMemoryRepairCycle(dm.db, { dataDir: dm.dataDir, nowMs: Date.now(), actor: body?.actor ?? 'user', policy: body?.policy ?? null, limit: body?.limit ?? null }))
}
if (op === 'evalReport') {
  const report = buildEvalReport({ title: body?.title, sources: body?.sources ?? [], baseline: body?.baseline ?? null, routed: body?.routed ?? null, meta: body?.meta ?? {}, notes: body?.notes ?? [] })
  return json({ ok: true, report: toReportPagePayload(report) })
}
if (op === 'profiles') return json(profileSummary())
if (op === 'complete') {
  try {
    const complete = createLlmComplete(ctx, { maxTokens: Math.max(100, Math.min(12000, Number(body?.maxTokens) || 1000)) })
    const text = await complete({ system: String(body?.system ?? ''), user: String(body?.user ?? '') })
    return json({ ok: true, text })
  } catch (error) { return json({ ok: false, error: error.message }) }
}
                const mm = (() => { try { const c = body?.cardId ? lib.list().find((x) => x.id === String(body.cardId)) : null; return c ? mindFor(c) : mind } catch { return mind } })()
                if (op === 'mentalStates') return json({ ok: true, items: listMentalStates(mm.db, { nowMs: Date.now() }) })
                if (op === 'mentalStateSelect') return json(selectMentalState({ db: mm.db, query: body?.query, scene: body?.scene, personId: body?.personId, roomId: body?.roomId, audience: body?.audience, nowMs: Date.now() }))
                if (op === 'mentalBdi') return json(bdiBrief(mm.db, { personId: body?.personId, nowMs: Date.now() }))
                if (op === 'mentalStateCheck') return json(verifyMentalSelection(selectMentalState({ db: mm.db, query: body?.query, scene: body?.scene, personId: body?.personId, roomId: body?.roomId, audience: body?.audience, nowMs: Date.now() })))
                if (op === 'mentalGroupRebuild') { const room = getRoom(mind.dataDir, String(body?.roomId ?? body?.id ?? '')); if (!room) return json({ ok: false, error: 'room_not_found' }); return json(rebuildGroupStates(mind.db, { room, roomId: room.id, nowMs: Date.now() })) }
                if (op === 'mentalStateRebuild') { const card = body?.cardId ? lib.list().find((c) => c.id === String(body.cardId)) : null; const character = body?.character ?? (card ? { id: card.id, name: card.name } : null); return json(rebuildMentalStates(mm.db, { character, personId: body?.personId, nowMs: Date.now() })) }
                if (op === 'smrEval') {
                  if (body?.confirm !== 'YES') return json({ ok: false, error: 'confirm_required' })
                  const provider = String(body?.provider ?? 'deepseek-official')
                  const model = String(body?.model ?? 'deepseek-flash')
                  const limit = Math.max(1, Math.min(20, Number(body?.limit) || 20))
                  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'smr-live-'))
                  let mm
                  try {
                    mm = createMind({ dataDir: path.join(temp, 'd'), keystore: path.join(temp, 'k'), tz: config.tz ?? 'Asia/Hong_Kong' })
                    SMR_CASES.forEach((c, i) => { upsertMentalState(mm.db, { slotKey: c.slotKey, subjectId: 'p' + i, summary: c.summary, sourceRefs: ['arc:' + c.id], confidence: 0.8, nowMs: Date.now() + i }) })
                    const complete = createLlmComplete(ctx, { provider, model, maxTokens: 1200, temperature: 0.4 })
                    const judgeComplete = createLlmComplete(ctx, { provider, model, maxTokens: 1200, temperature: 0 })
                    const result = await runSMRModel({
                      limit,
                      select: (c) => selectMentalState({ db: mm.db, query: c.query, scene: c.scene, personId: 'p' + SMR_CASES.findIndex((x) => x.id === c.id), nowMs: Date.now() }),
                      generate: async ({ states, episodes, query, scene }) => complete({ system: '', user: buildSMRPrompt({ query, scene, states, episodes }) }),
                      judge: async ({ row }) => judgeComplete({ system: '', user: buildSMRJudgePrompt({ row }) }),
                    })
                    return json({ ...result, provider, model })
                  } catch (error) { return json({ ok: false, error: String(error?.message ?? error), provider, model }) } finally { try { mm?.close?.() } catch { /* ignore */ } try { fs.rmSync(temp, { recursive: true, force: true }) } catch { /* ignore */ } }
                }
                if (op === 'smrMultiEval') {
                  if (body?.confirm !== 'YES') return json({ ok: false, error: 'confirm_required' })
                  const provider = String(body?.provider ?? 'deepseek-official')
                  const model = String(body?.model ?? 'deepseek-flash')
                  const judgeProvider = String(body?.judgeProvider ?? 'deepseek-official')
                  const judgeModel = String(body?.judgeModel ?? 'deepseek-v4-pro')
                  const limit = Math.max(1, Math.min(10, Number(body?.limit) || MULTI_CASES.length))
                  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'smr-multi-'))
                  let mm
                  try {
                    mm = createMind({ dataDir: path.join(temp, 'd'), keystore: path.join(temp, 'k'), tz: config.tz ?? 'Asia/Hong_Kong' })
                    MULTI_CASES.forEach((c, i) => { upsertMentalState(mm.db, { slotKey: c.slotKey, subjectId: 'm' + i, summary: c.summary, sourceRefs: ['arc:' + c.id], confidence: 0.8, nowMs: Date.now() + i }) })
                    const complete = createLlmComplete(ctx, { provider, model, maxTokens: 1200, temperature: 0.4 })
                    const judgeComplete = createLlmComplete(ctx, { provider: judgeProvider, model: judgeModel, maxTokens: 4000, temperature: 0 })
                    const result = await runSMRMulti({
                      limit,
                      select: ({ case: c, turn }) => selectMentalState({ db: mm.db, query: turn.query, scene: turn.scene, personId: 'm' + MULTI_CASES.findIndex((x) => x.id === c.id), nowMs: Date.now() }),
                      generate: async ({ states, episodes, query, scene, history }) => complete({ system: '', user: buildSMRPrompt({ query, scene, states, episodes, history }) }),
                      judge: async ({ row }) => judgeComplete({ system: '', user: buildSMRJudgePrompt({ row }) }),
                    })
                    return json({ ...result, provider, model, judgeProvider, judgeModel })
                  } catch (error) { return json({ ok: false, error: String(error?.message ?? error), provider, model, judgeProvider, judgeModel }) } finally { try { mm?.close?.() } catch { /* ignore */ } try { fs.rmSync(temp, { recursive: true, force: true }) } catch { /* ignore */ } }
                }
                if (op === 'capabilities') return json(await buildCapabilities({ mind, config }))
if (op === 'cues') return json({ ok: true, items: cueRecall(mind.db, { query: body?.query, person: body?.person, place: body?.place, emotion: body?.emotion, limit: body?.limit, kek: mind.kek }) })
                if (op === 'embeddingConfig') return json(embeddingConfigView())
if (op === 'embeddingConfigSet') return json(saveOnlineConfig({ key: body?.key, url: body?.url, model: body?.model, dim: body?.dim, prefer: body?.prefer }))
if (op === 'llmInfo') {
  try {
    const llm = typeof ctx?.get === 'function' ? ctx.get('llm') : null
    const providers = typeof llm?.listProviders === 'function' ? llm.listProviders() : []
    const models = []
    for (const p of providers) { try { models.push({ provider: p.id, models: await llm.listModels(p.id) }) } catch { models.push({ provider: p.id, models: [] }) } }
    return json({ ok: true, providers, models })
  } catch (error) { return json({ ok: false, error: String(error?.message ?? error) }) }
}
if (op === 'evalRound') {
  const complete = createLlmComplete(ctx, { maxTokens: 500, temperature: body?.temperature, provider: body?.provider, model: body?.model })
  const r = await runRound({ heartItems: body?.heartItems ?? [], hiveItems: body?.hiveItems ?? [], complete, persona: String(body?.persona ?? ''), heartLimit: body?.heartLimit, hiveLimit: body?.hiveLimit, stylePolicy: String(body?.stylePolicy ?? ''), router: body?.router === true, personaSystem: String(body?.personaSystem ?? ''), personaRating: body?.personaRating === true })
  return json(r)
}
if (op === 'evalPersona') {
  const qs = Array.isArray(body?.questions) ? body.questions : []
  if (!qs.length) return json({ ok: false, error: 'no_questions' })
  const complete = createLlmComplete(ctx, { maxTokens: 800 })
  const r = await runEval({ questions: qs, complete, system: String(body?.system ?? '你只回答选项字母。'), nowMs: Date.now(), shuffle: body?.shuffle === true })
  return json(r)
}
if (op === 'needs') return json(needsState(mind.db, { nowMs: Date.now() }))
    if (op === 'attachment') return json(attachmentState(mind.db, { nowMs: Date.now(), lastContactAt: body?.lastContactAt }))
    if (op === 'attachmentSet') return json(setAttachmentStyle(mind.db, { style: body?.style, lastContactAt: body?.lastContactAt, nowMs: Date.now() }))
    if (op === 'attachmentRepair') return json(repairAttachment(mind.db, { nowMs: Date.now() }))
    if (op === 'monologue') return json({ ok: true, items: listMonologue(mind.db, { limit: body?.limit }) })
    if (op === 'monologueAdd') return json(addMonologue(mind.db, { text: body?.text, personId: body?.personId, spoken: body?.spoken, nowMs: Date.now() }))
    if (op === 'needTouch') return json(touchNeed(mind.db, { need: body?.need, delta: body?.delta, nowMs: Date.now() }))
    if (op === 'privacySettings') return json({ ok: true, settings: getPrivacySettings(mind.db) })
    if (op === 'privacySet') return json(setPrivacySettings(mind.db, body?.settings ?? {}))
if (op === 'capsules') return json({ ok: true, items: listCapsules(mind.db), due: dueCapsules(mind.db, { nowMs: Date.now() }) })
if (op === 'capsuleAdd') return json(addCapsule(mind.db, { text: body?.text, openAt: body?.openAt, nowMs: Date.now() }))
if (op === 'capsuleOpen') return json(openCapsule(mind.db, { id: body?.id, nowMs: Date.now() }))
if (op === 'calendarList') return json({ ok: true, items: listEvents(mind.db), upcoming: upcomingEvents(mind.db, { nowMs: Date.now() }) })
if (op === 'calendarAdd') return json(addEvent(mind.db, { title: body?.title, date: body?.date, time: body?.time, nowMs: Date.now() }))
if (op === 'calendarDone') return json(completeEvent(mind.db, { id: body?.id }))
if (op === 'outbox') return json({ ok: true, items: listOutbox(mind.db) })
if (op === 'outboxAdd') return json(addOutbox(mind.db, { text: body?.text, mood: body?.mood, hour: body?.hour, nowMs: Date.now() }))
if (op === 'outboxStatus') return json(setOutboxStatus(mind.db, { id: body?.id, status: body?.status, nowMs: Date.now() }))
if (op === 'drafts') return json({ ok: true, items: listDrafts(mind.db) })
if (op === 'draftAdd') return json(addDraft(mind.db, { text: body?.text, reason: body?.reason, nowMs: Date.now() }))
if (op === 'draftDecide') return json(decideDraft(mind.db, { id: body?.id, action: body?.action, nowMs: Date.now() }))
if (op === 'explain') { const q = String(body?.q ?? '').trim(); const inj = buildInjection(mind, { identity: { name: String(body?.name ?? '她') }, query: q }); return json({ ok: true, q, used: inj.used ?? [], tail: String(inj.tail ?? '').slice(0, 4000) }) }
if (op === 'features') return json({ ok: true, features: getFeatures(mind.db) })
if (op === 'featureSet') return json(setFeature(mind.db, { key: body?.key, enabled: body?.enabled }))
if (op === 'deliver') return json(deliverHost({ text: body?.text, chunks: body?.chunks }))
if (op === 'wake') return json(wakeHost({ reason: body?.reason, text: body?.text }))
if (op === 'errorBudget') {
  const items = readFailures(mind.dataDir, 100) ?? []
  const max = Number(config.errorBudget?.maxFailures ?? 20) || 20
  return json({ ok: true, count: items.length, max, status: items.length >= max ? 'exceeded' : 'ok', recent: items.slice(0, 5) })
}
if (op === 'hostCaps') return json(hostCapabilities())
if (op === 'notices') return json(listVisibleNotices(mind.db, { nowMs: Date.now() }))
if (op === 'noticePrefs') return json({ ok: true, ...getQuietPrefs(mind.db) })
if (op === 'noticePrefsSet') return json(setQuietPrefs(mind.db, { enabled: body?.enabled, start: body?.start, end: body?.end }))
if (op === 'noticeSnooze') return json(snoozeNotice(mind.db, { key: body?.key, hours: body?.hours, nowMs: Date.now() }))
if (op === 'noticeDismiss') return json(dismissNotice(mind.db, { key: body?.key, nowMs: Date.now() }))
if (op === 'reminders') return json({ ok: true, items: listReminders(mind.db, { nowMs: Date.now() }), due: dueReminders(mind.db, { nowMs: Date.now() }) })
if (op === 'proactiveTick') { const d = proactiveDecision(mind.db, { nowMs: Date.now(), lastContactAt: body?.lastContactAt ?? 0 }); if (d.ok && d.reason === 'has_reason' && body?.commit === true) noteReachOut(mind.db, { nowMs: Date.now() }); return json(d) }
if (op === 'typingPlan') return json({ ok: true, ...typingPlan(body?.text, { mood: body?.mood, nowMs: Date.now() }) })
if (op === 'rhythmPlan') return json({ ok: true, ...planReply(body?.text, { mood: body?.mood, nowMs: Date.now() }) })
if (op === 'repairState') return json({ ok: true, state: repairState(mind.db) })
if (op === 'conflictStart') return json(startConflict(mind.db, { note: body?.note, behavior: body?.behavior, next: body?.next, emotion: body?.emotion, withPerson: body?.withPerson, nowMs: Date.now() }))
if (op === 'repairAdvance') return json(advanceRepair(mind.db, { stage: body?.stage, rule: body?.rule, behavior: body?.behavior, next: body?.next, nowMs: Date.now() }))
if (op === 'openLoops') return json({ ok: true, loops: listOpenLoops(mind.db) })
if (op === 'openLoopAdd') return json(addOpenLoop(mind.db, { topic: body?.topic, trigger: body?.trigger, nowMs: Date.now() }))
if (op === 'openLoopClose') return json(closeOpenLoop(mind.db, { id: body?.id, nowMs: Date.now() }))
if (op === 'mediaAttach') return json(attachMedia(mind.db, { memoryId: body?.memoryId, kind: body?.kind, ref: body?.ref, desc: body?.desc, nowMs: Date.now() }))
if (op === 'mediaList') return json({ ok: true, items: listMedia(mind.db) })
if (op === 'mediaFor') return json({ ok: true, items: mediaFor(mind.db, body?.memoryId) })
if (op === 'inner') {
  const values = listValues(mind.db, { limit: 10 })
  const goals = listGoals(mind.db).slice(0, 10)
  let chapters = []
  try { chapters = listChapters(mind.db, { limit: 5 }) } catch { chapters = [] }
  let conflicts = []
  try { conflicts = mind.db.prepare("SELECT c.id, c.person_id, c.note, c.status, c.created_at, p.name AS person_name FROM person_conflicts c LEFT JOIN persons p ON p.id = c.person_id ORDER BY c.created_at DESC LIMIT 20").all() } catch { conflicts = [] }
  let uncertainties = []
  try { uncertainties = mind.db.prepare('SELECT id, person_id, topic, belief, confidence FROM person_beliefs WHERE confidence < 0.5 ORDER BY updated_at DESC LIMIT 10').all() } catch { uncertainties = [] }
  return json({ ok: true, values, goals, chapters, conflicts, uncertainties, needs: needsState(mind.db, { nowMs: Date.now() }), attachment: attachmentState(mind.db, { nowMs: Date.now() }), monologue: listMonologue(mind.db, { limit: 10 }) })
}
if (op === 'values') return json({ ok: true, values: listValues(mind.db) })
if (op === 'valueAdd') return json(addValue(mind.db, { value: body?.value, weight: body?.weight, evidenceRefs: body?.evidenceRefs, nowMs: Date.now() }))
if (op === 'secrets') return json({ ok: true, secrets: listSecrets(mind.db, { kek: mind.kek }) })
if (op === 'secretAdd') return json(addSecret(mind.db, { text: body?.text, withName: body?.withName, nowMs: Date.now(), kek: mind.kek }))
if (op === 'rituals') return json({ ok: true, rituals: listRituals(mind.db) })
if (op === 'ritualAdd') return json(addRitual(mind.db, { text: body?.text, kind: body?.kind, date: body?.date, nowMs: Date.now() }))
if (op === 'studyNotes') return json({ ok: true, notes: listStudy(mind.db) })
if (op === 'studyAdd') return json(addStudyNote(mind.db, { topic: body?.topic, note: body?.note, source: body?.source, trust: body?.trust, nowMs: Date.now() }))
if (op === 'studyPlan') return json(studyPlan(mind.db, { nowMs: Date.now() }))
if (op === 'studyFlow') return json(studyFlow(mind.db, { nowMs: Date.now() }))
if (op === 'studyTopic') return json({ ok: true, topic: pickTopic(mind.db) })
if (op === 'safetyCheck') return json({ ok: true, ...assessSafety(body?.text ?? '') })
if (op === 'safetyNote') return json(noteSafety(mind.db, body?.text ?? '', { nowMs: Date.now() }))
if (op === 'activities') return json({ ok: true, activities: listActivities(mind.db) })
if (op === 'activityAdd') return json(addActivity(mind.db, { title: body?.title, kind: body?.kind, note: body?.note, nowMs: Date.now() }))
if (op === 'activityUpdate') return json(updateActivity(mind.db, { id: body?.id, status: body?.status, progress: body?.progress, note: body?.note, nowMs: Date.now() }))
if (op === 'boundaries') return json({ ok: true, boundaries: listBoundaries(mind.db) })
if (op === 'boundaryAdd') return json(addBoundary(mind.db, { text: body?.text, kind: body?.kind, nowMs: Date.now() }))
if (op === 'boundaryRemove') return json(removeBoundary(mind.db, { id: body?.id }))
if (op === 'bonds') return json({ ok: true, bonds: listBonds(mind.db) })
if (op === 'bondSet') return json(setBond(mind.db, { a: body?.a, b: body?.b, kind: body?.kind, strength: body?.strength, nowMs: Date.now() }))
if (op === 'importBundle') return json(importBundle(mind.db, { bundle: body?.bundle }))
if (op === 'exportBundle') { const g = take('export', { limit: 30, windowMs: 3600000 }); if (!g.ok) return json({ ok: false, error: 'rate_limited', retryAfterMs: g.retryAfterMs }); return json({ ok: true, bundle: exportBundle(mind.db, { cards: lib.list() }) }) }
if (op === 'forgetPerson') return json(forgetPerson(mind.db, { personId: body?.personId }))
if (op === 'forgetMemory') return json(forgetMemory(mind.db, { id: body?.memoryId, hard: body?.hard === true, override: body?.override === true }))
if (op === 'dailyQuestion') return json(dailyQuestion({ nowMs: Date.now() }))
if (op === 'evaluate') return json(evaluateReplies(body?.samples ?? []))
if (op === 'backupVerify') {
  const dir = path.resolve(String(body?.dir ?? ''))
  const fullRoot = path.resolve(path.join(mind.dataDir, 'backups'))
  const cardRoot = path.resolve(cardBackupRoot(mind.dataDir))
  if (dir.startsWith(cardRoot + path.sep)) return json(verifyCardBackup(dir))
  if (!dir.startsWith(fullRoot + path.sep)) return json({ ok: false, error: 'bad_backup_dir' })
  return json(verifyBackup(dir))
}
if (op === 'restoreFull') {
  const dir = path.resolve(String(body?.dir ?? ''))
  const root = path.resolve(path.join(mind.dataDir, 'backups'))
  if (!dir.startsWith(root + path.sep)) return json({ ok: false, error: 'bad_backup_dir' })
  const dest = path.resolve(String(body?.dest ?? mind.dataDir))
  if (body?.confirm !== true) return json({ ok: false, error: 'confirm_required' })
  if (!dest.startsWith(path.resolve(mind.dataDir) + path.sep) && dest !== path.resolve(mind.dataDir)) return json({ ok: false, error: 'bad_dest' })
  const gate = take('restoreFull', { limit: 3, windowMs: 3600_000 })
  if (!gate.ok) return json({ ok: false, error: 'rate_limited', retryAfterMs: gate.retryAfterMs })
  try {
    const localLedgerPath = body?.localLedgerPath ?? layout(mind.dataDir).ledger
    let manifestTier = body?.tier ?? null
    if (!manifestTier) { try { manifestTier = verifyBackup(dir).manifest?.freshness?.tier ?? null } catch { manifestTier = null } }
    const useL2 = manifestTier === 'L2' && Boolean(mind.l2Client)
    const r = useL2
      ? await restoreWithL2({
          client: mind.l2Client,
          ...mind.l2Bindings,
          backupDir: dir,
          targetDir: dest,
          keystore: config.keystore,
          nowMs: Date.now(),
          allowDegrade: body?.allowDegrade === true,
          confirmDegrade: body?.confirmDegrade === true,
          mergeLedger: body?.mergeLedger !== false,
          dryRun: body?.dryRun === true,
          localLedgerPath,
        })
      : restore({
          backupDir: dir,
          targetDir: dest,
          keystore: config.keystore,
          nowMs: Date.now(),
          tier: body?.tier,
          anchorPath: mind.anchorPath ?? undefined,
          allowDegrade: body?.allowDegrade === true,
          confirmDegrade: body?.confirmDegrade === true,
          mergeLedger: body?.mergeLedger !== false,
          dryRun: body?.dryRun === true,
          localLedgerPath,
        })
    return json(r)
  } catch (error) { return json({ ok: false, error: String(error.message ?? error) }) }
}
if (op === 'restoreBackup') {
  const dir = path.resolve(String(body?.dir ?? ''))
  const root = path.resolve(path.join(mind.dataDir, 'backups'))
  if (!dir.startsWith(root + path.sep)) return json({ ok: false, error: 'bad_backup_dir' })
  const dest = String(body?.dest ?? '')
  if (!dest) return json({ ok: false, error: 'bad_dest' })
  const gate = take('restore', { limit: 5, windowMs: 3600_000 })
  if (!gate.ok) return json({ ok: false, error: 'rate_limited', retryAfterMs: gate.retryAfterMs })
  return json(restoreBackup({ dir, destDir: dest, nowMs: Date.now() }))
}
if (op === 'search') {
  const q = String(body?.q ?? '').trim()
  const r = searchAll({ db: mind.db, cards: lib.list().map((c) => ({ ...c, oneLine: lib.brief(c.id).oneLine })), q, limit: body?.limit })
  if (q && r.ok) {
    const extra = []
    for (const c of lib.list()) {
      const rows = withCardDbReadOnly(lib.dataDirOf(c.id), (db) => { try { return db.prepare("SELECT id, gist, created_at FROM memories WHERE lifecycle != 'deleted' AND gist LIKE ? ORDER BY created_at DESC LIMIT 5").all('%' + q + '%') } catch { return [] } }) ?? []
      for (const m of rows) extra.push({ id: m.id, gist: String(m.gist ?? '').slice(0, 120), at: m.created_at, cardId: c.id, cardName: c.name })
    }
    r.memories = [...(r.memories ?? []), ...extra]
  }
  return json(r)
}
if (op === 'diagPack') {
  const pack = buildDiagnosticsPack({ dataDir: mind.dataDir, cards: lib.list().map((c) => ({ ...c, dataDir: lib.dataDirOf(c.id) })), nowMs: Date.now() })
  try { const dir = path.join(mind.dataDir, 'diagnostics'); fs.mkdirSync(dir, { recursive: true }); const file = path.join(dir, 'diag-' + new Date().toISOString().replace(/[:.]/g, '-') + '.json'); fs.writeFileSync(file, JSON.stringify(pack, null, 2)); return json({ ...pack, file }) } catch { return json(pack) }
}
if (op === 'dataCheck') return json(dataCheck({ dataDir: mind.dataDir, cards: lib.list().map((c) => ({ ...c, dataDir: lib.dataDirOf(c.id) })), expectedVersion: VERSIONS.DB_SCHEMA_VERSION }))
if (op === 'budgetSample') { const inj = buildInjection(mind, { identity: config.identity, query: body?.query ?? '在吗' }); return json({ ok: true, dropped: inj.stateDropped ?? [], used: inj.used ?? null, budget: inj.budget ?? null }) }
if (op === 'encryptionAudit') return json(auditEncryption(mind.db))
if (op === 'goals') return json({ ok: true, goals: listGoals(mind.db) })
if (op === 'goalsDue') return json({ ok: true, goals: dueGoals(mind.db, { nowMs: Date.now() }) })
if (op === 'goalAdd') return json(addGoal(mind.db, { text: body?.text, dueAt: body?.dueAt, nowMs: Date.now() }))
if (op === 'goalDone') return json(completeGoal(mind.db, { id: body?.id }))
if (op === 'temperature') return json({ ok: true, ...temperatureReport(mind.db, { nowMs: Date.now() }) })
if (op === 'memoryArchive') return json(archiveCold(mind.db, body?.id))
if (op === 'memoryWarm') return json(warmMemory(mind.db, body?.id, { nowMs: Date.now() }))
if (op === 'reachOutCheck') return json(shouldReachOut(mind.db, { nowMs: Date.now(), lastContactAt: body?.lastContactAt ?? 0 }))
if (op === 'reachOutNote') return json(noteReachOut(mind.db, { nowMs: Date.now() }))
if (op === 'selfChapterAdd') return json(addChapter(mind.db, { title: body?.title, summary: body?.summary, periodStart: body?.periodStart, periodEnd: body?.periodEnd, nowMs: Date.now() }))
if (op === 'selfChapters') return json({ ok: true, chapters: listChapters(mind.db, { limit: body?.limit ?? 10 }) })
if (op === 'introspectRun') {
                  const r = introspectAt(mind.db, { nowMs: body?.nowMs ?? Date.now() })
                  return json(r)
                }
                if (op === 'introspectGet') return json({ ok: true, text: introspectBrief(mind.db) })
                if (op === 'experienceList') return json({ ok: true, experiences: listExperiences(mind.db), dispositions: listDispositions(mind.db) })
                if (op === 'experienceAdd') {
                  const r = addExperience(mind.db, { trigger: body?.trigger, action: body?.action, outcome: body?.outcome, outcomeScore: body?.outcomeScore, evidence: body?.evidence, counter: body?.counter, nowMs: Date.now() })
                  return json(r.ok ? { ok: true, id: r.id } : { ok: false, error: r.reason })
                }
                if (op === 'dispositionAdd') {
                  const r = addDisposition(mind.db, { text: body?.text, because: body?.because, limit: body?.limit, evidence: body?.evidence, nowMs: Date.now() })
                  return json(r.ok ? { ok: true, id: r.id } : { ok: false, error: r.reason })
                }
                if (op === 'experienceUpdate') {
  const r = updateExperience(mind.db, { id: body?.id, trigger: body?.trigger, action: body?.action, outcome: body?.outcome, outcomeScore: body?.outcomeScore, evidence: body?.evidence, counter: body?.counter, nowMs: Date.now() })
  return json(r.ok ? { ok: true } : { ok: false, error: r.reason })
}
if (op === 'dispositionUpdate') {
  const r = updateDisposition(mind.db, { id: body?.id, text: body?.text, because: body?.because, limit: body?.limit, evidence: body?.evidence, nowMs: Date.now() })
  return json(r.ok ? { ok: true } : { ok: false, error: r.reason })
}
if (op === 'experienceDelete') {
                  const r = deleteExperience(mind.db, { id: body?.id, kind: body?.kind })
                  return json(r.ok ? { ok: true } : { ok: false, error: r.reason })
                }
                if (op === 'beliefsList') return json({ ok: true, beliefs: listBeliefs(mind.db) })
                if (op === 'beliefAdd') {
                  const r = addBelief(mind.db, { text: body?.text, confidence: body?.confidence, evidence: body?.evidence, nowMs: Date.now() })
                  return json(r.ok ? { ok: true, id: r.id } : { ok: false, error: r.reason })
                }
                if (op === 'beliefUpdate') {
                  const r = updateBelief(mind.db, { id: body?.id, text: body?.text, confidence: body?.confidence, evidence: body?.evidence, nowMs: Date.now() })
                  return json(r.ok ? { ok: true } : { ok: false, error: r.reason })
                }
                if (op === 'beliefDelete') {
                  const r = deleteBelief(mind.db, { id: body?.id })
                  return json(r.ok ? { ok: true } : { ok: false, error: r.reason })
                }
                if (op === 'emotionScar') {
                  const cur = advance(loadEmotion(mind.db), Date.now())
                  const r = addScar(cur, { dim: body?.dim, delta: body?.delta, nowMs: Date.now() })
                  if (!r.ok) return json({ ok: false, error: r.reason })
                  saveEmotion(mind.db, r.state)
                  return json({ ok: true, text: describeLayers(r.state) })
                }
                if (op === 'wakeSelfTest') {
                  const cardId = String(body?.cardId ?? '')
                  const card = lib.list().find((c) => c.id === cardId)
                  const sessionId = card?.sessionId ?? null
                  const controller = ctx.get('sessionController')
                  const agents = ctx.get('agents')
                  const agent = sessionId && agents && typeof agents.get === 'function' ? agents.get(sessionId) : undefined
                  const probe = { at: new Date().toISOString(), cardId, sessionId, hasController: Boolean(controller && typeof controller.resolveAgent === 'function'), liveAgent: Boolean(agent), ready: Boolean(controller && typeof controller.resolveAgent === 'function' && sessionId && agent) }
                  try { fs.appendFileSync(path.join(mind.dataDir, 'wake-probe.jsonl'), JSON.stringify(probe) + '\n') } catch { /* ignore */ }
                  return json({ ok: true, hasController: Boolean(controller && typeof controller.resolveAgent === 'function'), sessionId, liveAgent: Boolean(agent), ready: Boolean(controller && typeof controller.resolveAgent === 'function' && sessionId && agent) })
                }
                if (op === 'selfcheck') {
                  const r = mind.health.check({ tier: body?.tier ?? 'L1', diagnose: body?.diagnose === true })
                  return json({ ok: true, report: r.data ?? r })
                }
                if (op === 'persona') {
                  const r = mind.persona.get({})
                  return json({ ok: true, persona: r.data ?? r })
                }
                if (op === 'presence') {
                  const r = mind.presence.status({})
                  let loop = null
                  try { loop = mind.presence.runnerState().data } catch { loop = null }
                  return json({ ok: true, presence: { ...(r.data ?? r), loop, consentAskPending: Boolean(mind.consentAskPending) } })
                }
                if (op === 'presenceConsent') {
                  const args = {}
                  if (body?.decision === 'granted' || body?.decision === 'declined') args.consentDecision = body.decision
                  if (body?.stop === true) args.stop = true
                  if (!args.consentDecision && !args.stop) return json({ ok: false, error: 'invalid_args' })
                  const r = mind.presence.set(args)
                  return json({ ok: true, ...(r.data ?? {}) })
                }
                if (op === 'presenceTick') {
                  const r = await mind.presence.tick({ nowMs: body?.nowMs })
                  return json({ ok: true, ...(r.data ?? {}) })
                }
                if (op === 'presenceLoop') {
                  if (body?.stop === true) mind.presence.loopStop()
                  else mind.presence.loopStart()
                  const st = mind.presence.runnerState().data ?? {}
                  return json({ ok: true, running: st.running, intervalMs: st.intervalMs })
                }
                if (op === 'backups') {
                  return json({ ok: true, items: listBackups(layout(mind.dataDir).backups) })
                }
                if (op === 'backup') {
                  const g = take('backup', { limit: 20, windowMs: 3600000 })
                    if (!g.ok) return json({ ok: false, error: 'rate_limited', retryAfterMs: g.retryAfterMs })
                    const tier = backupTierFor(body?.tier)
                    const r = createBackup({ dataDir: mind.dataDir, freshnessTier: tier, anchorPath: mind.anchorPath ?? undefined, nowMs: Date.now() })
                    const warnings = [...(r.warnings ?? [])]
                    if (r.ok && tier === 'L2' && mind.l2Client) {
                      try { await mind.l2Client.pushHeads({ ...mind.l2Bindings, backup: backupDigest(r.dir), heads: r.manifest.cut.ledger_heads }) } catch (error) { warnings.push(`L2 链头同步失败：${error.message}`) }
                    }
                  return json({ ok: r.ok, tier, dir: r.dir ?? null, warnings, counts: r.manifest?.counts ?? null, error: r.error ?? null })
                }
                if (op === 'relationKind') return json({ ok: true, kind: resolveRelationKind({ card: body?.card, sender: body?.sender, participants: body?.participants, scene: body?.scene }) })
                if (op === 'relationRegister') return json(resolveRegister({ kind: body?.kind, card: body?.card }))
                if (op === 'selfChangeList') return json({ ok: true, items: listChanges(mind.db, { status: body?.status ?? null, limit: body?.limit }) })
                if (op === 'selfChangeGet') return json({ ok: true, item: getChange(mind.db, body?.id) })
                if (op === 'selfChangePropose') return json(proposeChange(mind.db, { change: body?.change ?? {}, evidence: body?.evidence, risk: body?.risk, reason: body?.reason, idempotencyKey: body?.idempotencyKey, actor: body?.actor ?? 'user', nowMs: Date.now() }))
                if (op === 'selfChangeApprove') return json(approveChange(mind.db, { id: body?.id, approver: body?.approver ?? 'user', note: body?.note, nowMs: Date.now() }))
                if (op === 'selfChangeReject') return json(rejectChange(mind.db, { id: body?.id, approver: body?.approver ?? 'user', reason: body?.reason, nowMs: Date.now() }))
                if (op === 'selfChangeCommit') return json(commitChange(mind.db, { id: body?.id, nowMs: Date.now() }))
                if (op === 'traitPropose') return json(proposeTraitChange(mind.db, { dim: body?.dim, delta: body?.delta, reason: body?.reason, evidence: body?.evidence, nowMs: Date.now() }))
                if (op === 'traitCandidates') return json({ ok: true, items: listTraitCandidates(mind.db, { status: body?.status, limit: body?.limit }) })
                if (op === 'traitCommit') return json(commitTraitCandidate(mind.db, { id: body?.id, nowMs: Date.now() }))
                if (op === 'turnPlan') return json(planTurn({ text: body?.text, scene: body?.scene, isGroup: body?.isGroup, isPublic: body?.isPublic, inConflict: body?.inConflict, energy: body?.energy, lastAt: body?.lastAt, nowMs: Date.now(), addressed: body?.addressed }))
                if (op === 'retrievalBench') return json(runRetrievalBench(mind, { cases: body?.cases, k: body?.k }))
                if (op === 'sceneRegister') return json(resolveScene({ scene: body?.scene, text: body?.text, isGroup: body?.isGroup, isPublic: body?.isPublic, inConflict: body?.inConflict }))
                if (op === 'memoryCallback') return json(selectCallback(mind.db, { nowMs: Date.now(), personId: body?.personId }))
                if (op === 'memoryCallbackBrief') return json({ ok: true, text: callbackBrief(mind.db, { nowMs: Date.now(), personId: body?.personId }) })
                if (op === 'emotionAuthenticity') return json(emotionAuthenticity({ actual: body?.actual, context: body?.context }))
                if (op === 'lifeMomentAdd') return json(addLifeMoment(mind.db, { text: body?.text, evidence: body?.evidence, nowMs: Date.now() }))
                if (op === 'lifeMoments') return json({ ok: true, items: listLifeMoments(mind.db, { limit: body?.limit }) })
                if (op === 'personaConflict') return json(findPersonaConflicts(mind.db, { text: body?.text, limit: body?.limit }))
                if (op === 'personaCausality') return json(personaCausality(mind.db, { limit: body?.limit }))
                if (op === 'handoverBrief') return json(handoverBrief({ quotes: body?.quotes, openLoops: body?.openLoops, keyLine: body?.keyLine }))
                if (op === 'handover') {
                  const memories = Number(mind.db.prepare('SELECT COUNT(*) AS c FROM memories').get()?.c ?? 0)
                  const r = handoverPage({ db: mind.db, identity: config.identity, counts: { memories } })
                  return json({ ok: r.ok, text: r.text })
                }
                if (op === 'writeHandover') {
                  const memories = Number(mind.db.prepare('SELECT COUNT(*) AS c FROM memories').get()?.c ?? 0)
                  const r = handoverPage({ db: mind.db, identity: config.identity, counts: { memories } })
                  if (!r.ok) return json({ ok: false, error: '生成失败' })
                  const dir = path.join(mind.dataDir, 'export')
                  fs.mkdirSync(dir, { recursive: true })
                  const file = path.join(dir, 'handover-' + new Date().toISOString().replace(/[-:]/g, '').slice(0, 15) + '.md')
                  fs.writeFileSync(file, r.text, { mode: 0o600 })
                  return json({ ok: true, file, bytes: Buffer.byteLength(r.text), exports: listExports(mind.dataDir) })
                }
                if (op === 'writeIdentity') {
                  const r = exportIdentity({ db: mind.db, identity: config.identity })
                  if (!r.ok) return json({ ok: false, error: '导出失败' })
                  const dir = path.join(mind.dataDir, 'export')
                  fs.mkdirSync(dir, { recursive: true })
                  const file = path.join(dir, 'identity-' + new Date().toISOString().replace(/[-:]/g, '').slice(0, 15) + '.json')
                  fs.writeFileSync(file, r.json, { mode: 0o600 })
                  return json({ ok: true, file, bytes: Buffer.byteLength(r.json), digest: r.bundle?.digest ?? null, exports: listExports(mind.dataDir) })
                }
                if (op === 'listExports') {
                  return json({ ok: true, items: listExports(mind.dataDir) })
                }
                if (op === 'plugin') {
                  return json({
                    ok: true,
                    info: {
                      interfaceVersion: INTERFACE_VERSION,
                      schemaVersion: VERSIONS.DB_SCHEMA_VERSION,
                      routes: 14,
                      tools: toolSpecs({ mind, config, cards: lib, onCardsChanged: presetSync() }).length,
                      cards: lib.list().length,
                      cardsEnabled: config.cards?.enabled === true,
                      dataDir: mind.dataDir,
                    },
                  })
                }
                if (op === 'exportIdentity') {
                  const r = exportIdentity({ db: mind.db, identity: config.identity })
                  return json({ ok: r.ok, json: r.json, digest: r.bundle?.digest ?? null })
                }
                return json({ ok: false, error: `unknown op: ${op}` })
              } catch (error) {
                return json({ ok: false, error: error.message })
              }
            },
          },
          {
            path: '/api/dsh-mind/mcp',
            fetch: async (req) => {
              const body = await req.json().catch(() => ({}))
              try {
                const out = await handleMcp(body, { mind, resolveTaskContext })
                return json(out)
              } catch (error) { return json({ jsonrpc: '2.0', id: body?.id ?? null, error: { code: -32000, message: error.message } }) }
            },
          },
          {
            path: '/api/dsh-mind/openai/v1/chat/completions',
            fetch: async (req) => {
              const body = await req.json().catch(() => ({}))
              try {
                const complete = createLlmComplete(ctx, { maxTokens: 800 })
                return json(await openAiChat(body, { complete }))
              } catch (error) { return json({ error: { message: error.message, type: 'dsh_mind_error' } }) }
            },
          },
          {
            path: '/api/dsh-mind/channels',
    handler: async ({ body }) => {
      const op = String(body?.op ?? 'list')
      if (op === 'list') return json({ ok: true, config: redactChannelConfig(getChannelConfig(mind.db)), adapters: channelRegistry.list() })
      if (op === 'health') return json({ ok: true, adapters: channelRegistry.list().map((a) => ({ id: a.id, health: a.health })) })
      if (op === 'config') return json({ ok: true, config: redactChannelConfig(getChannelConfig(mind.db)) })
      if (op === 'setConfig') { const r = setChannelConfig(mind.db, body?.config ?? {}); return json(r.ok ? { ...r, config: redactChannelConfig(r.config) } : r) }
      if (op === 'identityBind') return json(bindChannelIdentity(mind.db, { channel: body?.channel, senderId: body?.senderId, senderName: body?.senderName, personId: body?.personId, actor: body?.actor }))
      if (op === 'identityList') return json(listChannelIdentities(mind.db, { personId: body?.personId, channel: body?.channel, limit: body?.limit }))
      if (op === 'identityUnlink') return json(unlinkChannelIdentity(mind.db, { channel: body?.channel, senderId: body?.senderId }))
      if (op === 'identityResolve') return json(resolveChannelIdentity(mind.db, { channel: body?.channel, senderId: body?.senderId }))
      if (op === 'identityConflicts') return json(listIdentityConflicts(mind.db, { status: body?.status, limit: body?.limit }))
      if (op === 'identityConflictResolve') return json(resolveIdentityConflict(mind.db, { id: body?.id, action: body?.action }))
      if (op === 'rotateToken') {
        try { const r = rotateChannelToken(mind.db, { channel: String(body?.channel ?? 'qq'), graceMs: body?.graceMs, nowMs: Date.now(), note: body?.note }); return json(r) } catch (error) { return json({ ok: false, error: String(error.message ?? error) }) }
      }
      if (op === 'tokens') return json({ ok: true, items: listChannelTokens(mind.db, { channel: String(body?.channel ?? 'qq'), includeHashes: false }), status: getChannelTokenStatus(mind.db, { channel: String(body?.channel ?? 'qq') }) })
      if (op === 'revokeToken') return json(revokeChannelToken(mind.db, { channel: String(body?.channel ?? 'qq'), version: body?.version ?? null, nowMs: Date.now() }))
      if (op === 'exportConfig') return json(exportChannelConfig(mind.db, { redact: true }))
      if (op === 'importConfig') {
        const r = importChannelConfig(mind.db, { input: body?.document, conflict: body?.conflict ?? 'merge', unknownChannels: body?.unknownChannels ?? 'reject', allowLive: body?.allowLive === true, allowSecrets: body?.allowSecrets === true })
        return json(r)
      }
      if (op === 'douyinDraft') {
        const text = String(body?.text ?? '').trim()
        if (!text) return json({ ok: false, error: 'missing_text' })
        const r = enqueueReview(mind.db, { channel: 'douyin', conversationId: String(body?.videoId ?? body?.url ?? ''), text, source: 'douyin', meta: { videoId: String(body?.videoId ?? ''), url: String(body?.url ?? '') }, nowMs: Date.now() })
        return json({ ok: true, ...r })
      }
      if (op === 'tiebaThread') {
        const tid = parseTiebaTid(body?.url ?? body?.tid)
        if (!tid) return json({ ok: false, error: 'bad_tid' })
        try { return json({ ok: true, tid, ...(await readTiebaThread(tid, { page: body?.page, sort: body?.sort, limit: body?.limit })) }) } catch (e) { return json({ ok: false, error: e.code ?? 'fetch_failed', message: e.message }) }
      }
      if (op === 'tiebaSubReplies') {
        const tid = parseTiebaTid(body?.tid ?? body?.url)
        if (!tid || !body?.pid) return json({ ok: false, error: 'bad_tid_or_pid' })
        try { return json({ ok: true, tid, ...(await readTiebaSubReplies(tid, body.pid, { page: body?.page })) }) } catch (e) { return json({ ok: false, error: e.code ?? 'fetch_failed', message: e.message }) }
      }
      if (op === 'tiebaReport') return json(await readForumReport({ listForum: listTiebaForum, forum: body?.forum, limit: body?.limit, dir: body?.dir, nowMs: Date.now() }))
      if (op === 'tiebaLogin') return json(await checkTiebaLogin())
      if (op === 'biliLoginStatus') {
        const cc = getChannelConfig(mind.db).channels?.bili ?? {}
        const cookie = String(body?.cookie ?? cc.cookie ?? process.env.DSH_MIND_BILI_COOKIE ?? '')
        return json(await biliLoginStatus({ cookie }))
      }
      if (op === 'biliReply') {
        const r = enqueueReview(mind.db, { channel: 'bili', conversationId: String(body?.bvid ?? ''), text: body?.text, source: 'bili', meta: { bvid: String(body?.bvid ?? ''), root: String(body?.root ?? body?.commentId ?? ''), parent: String(body?.parent ?? body?.commentId ?? '') }, nowMs: Date.now() })
        return json(r)
      }
      if (op === 'biliSendApproved') {
        const rev = getReview(mind.db, String(body?.id ?? ''))
        if (!rev || rev.channel !== 'bili') return json({ ok: false, error: 'review_not_found' })
        if (rev.status !== 'approved') return json({ ok: false, error: 'review_not_approved' })
        const meta = (() => { try { return JSON.parse(rev.meta_json || '{}') } catch { return {} } })()
        const cc = getChannelConfig(mind.db).channels?.bili ?? {}
        const cookie = String(body?.cookie ?? cc.cookie ?? process.env.DSH_MIND_BILI_COOKIE ?? '')
        if (!cookie) return json({ ok: false, error: 'no_cookie' })
        const text = withAiLabel(rev.text)
        const og = checkOutboundText(text)
        if (!og.ok) return json({ ok: false, error: 'outbound_blocked', hits: og.hits })
        const sent = await postBiliReply({ bvid: meta.bvid || rev.conversation_id, message: text, cookie, root: meta.root, parent: meta.parent })
        markReviewSent(mind.db, { id: rev.id, ok: sent.ok, note: sent.reason ?? sent.code ?? '' })
        return json({ ...sent, id: rev.id })
      }
      if (op === 'channelAudit') return json({ ok: true, items: listChannelAudit(mind.db, { limit: body?.limit }) })
      if (op === 'reviewList') return json({ ok: true, items: listReviews(mind.db, { status: body?.status ?? 'pending', channel: body?.channel, limit: body?.limit }) })
      if (op === 'reviewEnqueue') return json(enqueueReview(mind.db, { channel: body?.channel, conversationId: body?.conversationId, text: body?.text, source: body?.source, meta: body?.meta, nowMs: Date.now() }))
      if (op === 'reviewDecide') return json(decideReview(mind.db, { id: body?.id, status: body?.status, note: body?.note, nowMs: Date.now() }))
      if (op === 'reviewSend') {
        const r = getReview(mind.db, String(body?.id ?? ''))
        if (!r) return json({ ok: false, error: 'review_not_found' })
        if (r.status !== 'approved') return json({ ok: false, error: 'review_not_approved' })
        const text = withAiLabel(r.text)
        const og = checkOutboundText(text)
        if (!og.ok) return json({ ok: false, error: 'outbound_blocked', hits: og.hits })
        const gate = checkOutbound({ db: mind.db, channel: r.channel, conversationId: r.conversation_id, text, nowMs: Date.now(), sentToday: sentToday(mind.db, { channel: r.channel, nowMs: Date.now() }), recentTexts: recentSentTexts(mind.db, { channel: r.channel }) })
        if (!gate.ok) return json({ ok: false, error: gate.reason })
        if (gate.dryRun) { markReviewSent(mind.db, { id: r.id, ok: true, note: 'dry_run' }); return json({ ok: true, dryRun: true, id: r.id }) }
        let sent
        if (r.channel === 'bili') {
          const meta = (() => { try { return JSON.parse(r.meta_json || '{}') } catch { return {} } })()
          const cc = getChannelConfig(mind.db).channels?.bili ?? {}
          sent = await postBiliReply({ bvid: meta.bvid || r.conversation_id, message: text, cookie: String(cc.cookie ?? process.env.DSH_MIND_BILI_COOKIE ?? ''), root: meta.root, parent: meta.parent })
        } else {
          sent = await channelRegistry.send(r.channel, { conversationId: r.conversation_id, text })
        }
        markReviewSent(mind.db, { id: r.id, ok: sent.ok, note: sent.error ?? sent.reason ?? '' })
        try { const meta = JSON.parse(r.meta_json || '{}'); if (meta.inboxId) markInbox(mind.db, { id: meta.inboxId, status: sent.ok ? 'replied' : 'reply_failed' }) } catch { /* ignore */ }
        return json({ ...sent, id: r.id, text })
      }
      if (op === 'outbox') return json({ ok: true, items: listOutbox(mind.db, { channel: body?.channel, limit: body?.limit }) })
      if (op === 'retry') {
        const item = listOutbox(mind.db, { limit: 100 }).find((x) => x.id === String(body?.id ?? ''))
        if (!item) return json({ ok: false, error: 'outbox_not_found' })
        const gate = checkOutbound({ db: mind.db, channel: item.channel, conversationId: item.conversation_id, text: item.text, nowMs: Date.now(), sentToday: sentToday(mind.db, { channel: item.channel, nowMs: Date.now() }), recentTexts: recentSentTexts(mind.db, { channel: item.channel }) })
        if (!gate.ok) return json({ ok: false, error: gate.reason })
        if (gate.dryRun) { markOutbox(mind.db, { id: item.id, status: 'dry_run' }); return json({ ok: true, dryRun: true, id: item.id }) }
        const sent = await channelRegistry.send(item.channel, { conversationId: item.conversation_id, text: item.text })
        markOutbox(mind.db, { id: item.id, status: sent.ok ? 'sent' : 'failed', error: sent.error, detail: sent })
        return json({ ...sent, id: item.id })
      }
      if (op === 'autoReply') {
        const cfg = getChannelConfig(mind.db)
        const cc = cfg.channels?.qq
        if (!cc || cc.autoReply !== true) return json({ ok: false, error: 'auto_reply_disabled' })
        if (typeof createLlmComplete !== 'function') return json({ ok: false, error: 'llm_unavailable' })
        const complete = createLlmComplete(ctx, { maxTokens: 200 })
        const maxChars = Math.max(20, Math.min(2000, Number(cc.maxReplyChars ?? 500) || 500))
        const r = await autoReplyInbox({ db: mind.db, registry: channelRegistry, limit: body?.limit, quietMs: body?.quietMs, maxContextChars: cc.contextChars, generate: async (item, genCtx = {}) => {
          const history = (genCtx.history ?? []).map((x) => (x.role === 'me' ? '我：' : '对方：') + x.text).join('\n')
          const text = await complete({ system: channelReplySystem(item), user: (history ? '最近对话：\n' + history + '\n' : '') + String(item.text ?? '').slice(0, 1200) })
          return String(text ?? '').trim().slice(0, maxChars)
        } })
        return json(r)
      }
      if (op === 'retryDue') return json(await drainDue({ db: mind.db, registry: channelRegistry, nowMs: Date.now(), limit: body?.limit }))
      if (op === 'inboxReply') {
        const inbox = getInbox(mind.db, body?.id)
        if (!inbox) return json({ ok: false, error: 'inbox_not_found' })
        if (inbox.status === 'replied') return json({ ok: true, duplicate: true, id: inbox.id })
        const text = sanitizeReply(body?.text ?? '')
        if (!text) return json({ ok: false, error: 'missing_text' })
        const gate = checkOutbound({ db: mind.db, channel: inbox.channel, conversationId: inbox.conversation_id, text, nowMs: Date.now(), sentToday: sentToday(mind.db, { channel: inbox.channel, nowMs: Date.now() }), recentTexts: recentSentTexts(mind.db, { channel: inbox.channel }) })
        if (!gate.ok) return json({ ok: false, error: gate.reason })
        const q = enqueueOutbox(mind.db, { channel: inbox.channel, conversationId: inbox.conversation_id, text, idempotencyKey: 'reply:' + inbox.id, nowMs: Date.now() })
        if (!q.ok) return json({ ok: false, error: q.reason })
        if (gate.dryRun) { markOutbox(mind.db, { id: q.id, status: 'dry_run' }); markInbox(mind.db, { id: inbox.id, status: 'dry_run' }); return json({ ok: true, dryRun: true, id: q.id }) }
        const sent = await channelRegistry.send(inbox.channel, { conversationId: inbox.conversation_id, text })
        const mark = markOutbox(mind.db, { id: q.id, status: sent.ok ? 'sent' : 'failed', error: sent.error, detail: sent })
        markInbox(mind.db, { id: inbox.id, status: sent.ok ? 'replied' : 'reply_failed' })
        return json({ ...sent, id: q.id, attempts: mark.attempts })
      }
      if (op === 'inbound') {
        const raw = body?.event ?? body ?? {}
        const event = raw?.message_type ? normalizeOneBot(raw) : normalizeInbound(raw)
        const cfg = getChannelConfig(mind.db)
        const cc = cfg.channels?.[event.channel]
        if (!cc || cc.enabled !== true) return json({ ok: false, error: 'channel_disabled' })
        if (Array.isArray(cc.allowlist) && cc.allowlist.length && !cc.allowlist.includes(event.conversationId)) return json({ ok: false, error: 'not_allowlisted' })
        const accepted = acceptInbound(mind.db, event, { nowMs: Date.now() })
        if (accepted.ok && accepted.duplicate !== true) { try { archiveInboundEvent(mind, event, { nowMs: Date.now() }) } catch { /* archive failure must not drop inbox */ } }
        return json(accepted)
      }
      if (op === 'inbox') return json({ ok: true, items: listInbox(mind.db, { channel: body?.channel, status: body?.status, limit: body?.limit }) })
      if (op === 'inboxMark') return json(markInbox(mind.db, { id: body?.id, status: body?.status, nowMs: Date.now() }))
      if (op === 'biliSearch') { const r = await discoverBilibili({ terms: [String(body?.query ?? '').trim()], limit: Math.max(1, Math.min(10, Number(body?.limit) || 5)) }); return json(r) }
      if (op === 'read') {
        const r = await channelRegistry.read(String(body?.channel ?? ''), body?.request ?? body ?? {})
        return json(r)
      }
      if (op === 'send') {
        const channel = String(body?.channel ?? '')
        const text = String(body?.text ?? '')
        const conversationId = String(body?.conversationId ?? '')
        const gate = checkOutbound({ db: mind.db, channel, conversationId, text, nowMs: Date.now(), sentToday: sentToday(mind.db, { channel, nowMs: Date.now() }), recentTexts: recentSentTexts(mind.db, { channel }) })
        if (!gate.ok) return json({ ok: false, error: gate.reason })
        const q = enqueueOutbox(mind.db, { channel, conversationId, text, idempotencyKey: body?.idempotencyKey, nowMs: Date.now() })
        if (!q.ok) return json({ ok: false, error: q.reason })
        if (gate.dryRun) { markOutbox(mind.db, { id: q.id, status: 'dry_run' }); return json({ ok: true, dryRun: true, id: q.id }) }
        const sent = await channelRegistry.send(channel, { conversationId, text })
        markOutbox(mind.db, { id: q.id, status: sent.ok ? 'sent' : 'failed', error: sent.error, detail: sent })
        return json({ ...sent, id: q.id })
      }
      return json({ ok: false, error: 'unknown_op' })
    },
  },
  {
path: '/api/dsh-mind/napcat',
            fetch: async (req) => {
              const raw = await req.json().catch(() => ({}))
              const headers = Object.fromEntries(req.headers.entries())
              const auth = verifyWebhookToken({ db: mind.db, channel: 'qq', headers })
              if (!auth.ok) return json({ ok: false, error: auth.reason })
              const event = normalizeOneBot(raw)
              const cfg = getChannelConfig(mind.db)
              const cc = cfg.channels?.qq
              if (!cc || cc.enabled !== true) return json({ ok: false, error: 'channel_disabled' })
              if (Array.isArray(cc.allowlist) && cc.allowlist.length && !cc.allowlist.includes(event.conversationId)) return json({ ok: false, error: 'not_allowlisted' })
              const accepted = acceptInbound(mind.db, event, { nowMs: Date.now() })
              if (accepted.ok && accepted.duplicate !== true) { try { archiveInboundEvent(mind, event, { nowMs: Date.now() }) } catch { /* ignore */ } }
              if (cc.autoReply === true && accepted.ok && accepted.duplicate !== true) {
                try {
                  const complete = createLlmComplete(ctx, { maxTokens: 200 })
                  const maxChars = Math.max(20, Math.min(2000, Number(cc.maxReplyChars ?? 500) || 500))
                  autoReplyInbox({ db: mind.db, registry: channelRegistry, limit: 1, generate: async (item) => String(await complete({ system: channelReplySystem(item), user: String(item.text ?? '').slice(0, 1200) }) ?? '').trim().slice(0, 500) }).catch(() => {})
                } catch { /* 自动回复失败不影响入站落盘 */ }
              }
              return json(accepted)
            },
          },
  {
path: '/api/dsh-mind/rooms',
            fetch: async (req) => {
              const body = await req.json().catch(() => ({}))
              try {
                const op = String(body?.op ?? 'list')
                const dir = mind.dataDir
                if (op === 'list') return json({ ok: true, rooms: listRooms(dir) })
                if (op === 'create') {
                  const wanted = body?.participants ?? []
                  const allowed = boundOnly(wanted, lib.list())
                  const r = createRoom(dir, { name: body?.name, participants: allowed, cap: body?.cap ?? 0, stopWords: body?.stopWords ?? [] })
                  if (Array.isArray(wanted) && wanted.length > 0 && allowed.length === 0) return json({ ok: false, error: 'no_bound_cards' })
                  return json({ ok: r.ok, room: r.room })
                }
                if (op === 'groupContext') {
                  const room = getRoom(dir, String(body?.id ?? ''))
                  if (!room) return json({ ok: false, error: 'room_not_found' })
                  const cardId = String(body?.cardId ?? '')
                  const rel = cardId ? readRelations(lib.cardsDir, cardId) : { relations: [] }
                  return json(groupContext({ room, card: { id: cardId }, relations: rel.relations }))
                }
                if (op === 'get') {
                  const room = getRoom(dir, String(body?.id ?? ''))
                  return json({ ok: true, room: room ? viewForUser(room) : null })
                }
                if (op === 'bySession') {
                  const room = roomOfSession(dir, String(body?.sessionId ?? ''))
                  return json({ ok: true, room: room ? viewForUser(room) : null })
                }
                if (op === 'attachRoom') {
                  const sid = String(body?.sessionId ?? '')
                  if (!sid) return json({ ok: false, error: 'session_required' })
                  const cardId = String(body?.cardId ?? '')
                  const allowed = boundOnly(body?.participants ?? [], lib.list())
                  if (cardId && !allowed.includes(cardId)) allowed.unshift(cardId)
                  const r = attachRoom(dir, { sessionId: sid, cardId, name: body?.name, participants: allowed })
                  return json(r.ok ? { ok: true, room: viewForUser(r.room) } : { ok: false, error: r.reason })
                }
                if (op === 'setOptions') {
                  const r = setRoomOptions(dir, String(body?.id ?? ''), {
                    auto: body?.auto,
                    cap: body?.cap,
                    stopWords: body?.stopWords,
                    aliases: body?.aliases,
                    cooldownMs: body?.cooldownMs,
                  })
                  return json(r.ok ? { ok: true, room: r.room } : { ok: false, error: r.reason })
                }
              if (op === 'roomUnread') { const rooms = listRooms(dir).map((x) => getRoom(dir, x.id)).filter(Boolean); return json({ ok: true, items: unreadByRoom(rooms, readMap(mind.db)) }) }
              if (op === 'roomMarkRead') return json(markRead(mind.db, { roomId: body?.id, nowMs: Date.now() }))
              if (op === 'clearMessages') {
                  const r = clearMessages(dir, String(body?.id ?? ''))
                  return json(r.ok ? { ok: true, removed: r.removed } : { ok: false, error: r.reason })
                }
                if (op === 'delete') {
                  const r = deleteRoom(dir, String(body?.id ?? ''))
                  return json(r.ok ? { ok: true, removedMessages: r.removedMessages } : { ok: false, error: r.reason })
                }
                if (op === 'setParticipants') {
                  const allowed = boundOnly(body?.participants ?? [], lib.list())
                  const r = setParticipants(dir, String(body?.id ?? ''), allowed)
                  return json(r.ok ? { ok: true, room: r.room } : { ok: false, error: r.reason })
                }
                if (op === 'close') {
                  const r = closeRoom(dir, String(body?.id ?? ''))
                  return json(r.ok ? { ok: true } : { ok: false, error: r.reason })
                }
                if (op === 'post') {
                  const r = postMessage(dir, {
                    roomId: String(body?.id ?? ''),
                    sender: { kind: body?.senderKind === 'card' ? 'card' : 'user', id: body?.senderId ?? 'user' },
                    text: body?.text,
                    visibility: body?.visibility,
                    to: body?.to ?? [],
                  })
                  if (r.ok) archiveRoomMessage(mind, String(body?.id ?? ''), r.message)
                  if (r.ok && body?.senderKind === 'card') {
                    try {
                      const room = getRoom(dir, String(body?.id ?? ''))
                      const fromCard = lib.list().find((c) => c.id === String(body?.senderId ?? ''))
                      for (const pid of room?.participants ?? []) {
                        if (String(pid) === String(body?.senderId ?? '')) continue
                        const c = lib.list().find((x) => x.id === String(pid))
                        if (c) recordCardSaid(mindFor(c).db, { from: fromCard?.name ?? '另一张卡', text: body?.text, room: room.id, nowMs: Date.now() })
                      }
                    } catch { /* ignore */ }
                  }
                  return json(r.ok ? { ok: true, message: r.message } : { ok: false, error: r.reason })
                }
                if (op === 'relay') {
                  const room = getRoom(dir, String(body?.id ?? ''))
                  if (!room) return json({ ok: false, error: 'room_not_found' })
                  const msg = room.messages.find((m) => m.id === body?.messageId)
                  if (!msg) return json({ ok: false, error: 'message_not_found' })
                  const rawAgents = ctx.get('agents') ?? null
                  const cardList = lib.list()
                  const mapped = {
                    get: (id) => resolveAgentTarget(id, { cards: cardList, agents: rawAgents }).agent,
                  }
                  const r = relayMessage(dir, room.id, msg, { agents: body?.useAgents === false ? null : mapped, contextFor: (cid) => roomContextFor(lib.cardsDir, room, cid) })
                  return json(r)
                }
                if (op === 'autoRelay') {
                  const room = getRoom(dir, String(body?.id ?? ''))
                  if (!room) return json({ ok: false, error: 'room_not_found' })
                  const msg = room.messages.find((m) => m.id === body?.messageId)
                  if (!msg) return json({ ok: false, error: 'message_not_found' })
                  const rawAgents = ctx.get('agents') ?? null
                  const cardList = lib.list()
                  const mapped = {
                    get: (id) => resolveAgentTarget(id, { cards: cardList, agents: rawAgents }).agent,
                  }
                  const r = autoRelay(dir, room.id, msg, { agents: mapped, stopWords: body?.stopWords ?? null })
                  return json(r)
                }
                if (op === 'summarize') {
                  const s = summarizeForNewcomer(dir, String(body?.id ?? ''), { max: body?.max ?? 6 })
                  if (!s.ok) return json({ ok: false, error: s.reason })
                  if (!s.text) return json({ ok: true, created: false, count: 0 })
                  const mem = mind.memory.remember({ text: s.text, gist: '入房摘要', origin: 'imported', review: 'quarantined', sensitivity: 'normal' })
                  return json(mem.ok ? { ok: true, created: true, memoryId: mem.data.id, count: s.count } : { ok: false, error: mem.reason })
                }
                if (op === 'wake') {
                  const controller = ctx.get('sessionController')
                  const resolveAgent =
                    controller && typeof controller.resolveAgent === 'function' ? (sid) => controller.resolveAgent(sid) : null
                  const followup = (agent, text) => {
                    // 宿主统一用 createUserMessage 构造；这里给同形对象，形状待活体验证（D-074）
                    agent.followup({
                      id: 'msg_room_' + Date.now() + '_' + Math.random().toString(36).slice(2, 8),
                      role: 'user',
                      content: [{ type: 'text', text }],
                      source: { kind: 'room' },
                    })
                  }
                  const targetCardId = String(body?.cardId ?? '')
                  const boundCard = lib.list().find((c) => c.id === targetCardId)
                  const targetSessionId = body?.sessionId ?? boundCard?.sessionId ?? null
                  if (!targetSessionId) return json({ ok: false, reason: 'card_not_bound' })
                  const r = await wakeCard(dir, String(body?.id ?? ''), {
                    cardId: targetCardId,
                    sessionId: targetSessionId,
                    resolveAgent,
                    followup,
                  })
                  try { fs.appendFileSync(path.join(mind.dataDir, 'wake-probe.jsonl'), JSON.stringify({ op: 'wake', at: new Date().toISOString(), roomId: String(body?.id ?? ''), cardId: String(body?.cardId ?? ''), result: r }) + '\n') } catch { /* ignore */ }
                  return json(r)
                }
                if (op === 'pending') {
                  const r = takePending(dir, String(body?.id ?? ''), String(body?.cardId ?? ''))
                  return json(r)
                }
                if (op === 'reply') {
                  const r = appendReply(dir, String(body?.id ?? ''), {
                    cardId: body?.cardId,
                    text: body?.text,
                    visibility: body?.visibility,
                    to: body?.to ?? [],
                  })
                  if (r.ok) archiveRoomMessage(mind, String(body?.id ?? ''), r.message)
                  return json(r.ok ? { ok: true, message: r.message } : { ok: false, error: r.reason })
                }
                return json({ ok: false, error: `unknown op: ${op}` })
              } catch (error) {
                return json({ ok: false, error: error.message })
              }
            },
          },
          {
            path: '/api/dsh-mind/growth',
            fetch: async (req) => {
              const body = await req.json().catch(() => ({}))
              try {
                const op = String(body?.op ?? 'list')
                if (op === 'list') {
                  return json({ ok: true, traits: getTraits(mind.db), history: traitHistory(mind.db, { limit: body?.limit ?? 10 }), habits: listHabits(mind.db) })
                }
                if (op === 'coreSet') {
                  const r = setCore(mind.db, String(body?.dim ?? ''), body?.core === true)
                  return json(r.ok ? { ok: true, core: r.core } : { ok: false, error: r.reason })
                }
                if (op === 'history') return json({ ok: true, history: traitHistory(mind.db, { dim: body?.dim ?? null, limit: body?.limit ?? 20 }) })
                if (op === 'drift') {
                  const r = applyDrift(mind.db, {
                    eventsFile: layout(mind.dataDir).events,
                    dim: String(body?.dim ?? ''),
                    delta: Number(body?.delta ?? 0),
                    evidence: body?.evidence ?? null,
                    reason: body?.reason ?? null,
                    nowMs: Date.now(),
                  })
                  return json(r.ok ? { ok: true, from: r.from, to: r.to, eventOk: r.eventOk } : { ok: false, error: r.reason, code: r.code })
                }
                if (op === 'revert') {
                  const r = revertTo(mind.db, { at: body?.at ?? null, nowMs: Date.now() })
                  return json(r.ok ? { ok: true, reverted: r.reverted } : { ok: false, error: r.reason })
                }
                if (op === 'habits') return json({ ok: true, habits: listHabits(mind.db, { limit: body?.limit ?? 20 }) })
                if (op === 'recordHabit') {
                  const r = recordHabit(mind.db, { kind: body?.kind, key: body?.key, nowMs: Date.now() })
                  return json(r.ok ? { ok: true, count: r.count } : { ok: false, error: r.reason })
                }
                return json({ ok: false, error: `unknown op: ${op}` })
              } catch (error) {
                return json({ ok: false, error: error.message })
              }
            },
          },
          {
            path: '/api/dsh-mind/persons',
            fetch: async (req) => {
              const body = await req.json().catch(() => ({}))
              try {
                const op = String(body?.op ?? 'list')
                if (op === 'list') return json({ ok: true, persons: listPersons(mind.db) })
                if (op === 'get') {
                  const person = getPerson(mind.db, String(body?.id ?? body?.name ?? ''), { kek: mind.kek })
                  if (!person) return json({ ok: false, error: 'person_not_found' })
                  return json({
                    ok: true,
                    person: { ...person, lessons: listLessons(mind.db, person.id), preferences: listPreferences(mind.db, person.id), secrets: listSecrets(mind.db, { kek: mind.kek }).filter((x) => !x.withName || x.withName === person.name), places: listPlaces(mind.db, person.id), promises: listPromises(mind.db, { personId: person.id, limit: 20 }), beliefs: listPersonBeliefs(mind.db, person.id), proactive: personProactiveStatus(mind.db, person.id, { nowMs: Date.now() }), traits: listPersonTraits(mind.db, person.id), conflicts: listConflicts(mind.db, person.id), impressions: impressionOf(mind.db, person.id), impressionLog: (() => { try { return mind.db.prepare('SELECT dim, delta, evidence_ref, at FROM person_impression_log WHERE person_id = ? ORDER BY at DESC LIMIT 20').all(person.id) } catch { return [] } })(), episodes: episodesFor(mind.db, person.id) },
                  })
                }
                if (op === 'merge') {
  const r = mergePersons(mind.db, String(body?.from ?? ''), String(body?.to ?? ''))
  return json(r.ok ? { ok: true, from: r.from, to: r.to, aliases: r.aliases } : { ok: false, error: r.reason })
}
if (op === 'placeAdd') {
  const r = resolvePerson(mind.db, String(body?.person ?? body?.id ?? body?.name ?? ''), { create: false })
  if (!r.ok) return json({ ok: false, error: r.reason })
  return json(addPlace(mind.db, { personId: r.id, name: body?.name, kind: body?.kind, polarity: body?.polarity, intensity: body?.intensity, evidenceRefs: body?.evidenceRefs }))
}
if (op === 'placeList') {
  const r = resolvePerson(mind.db, String(body?.person ?? body?.id ?? body?.name ?? ''), { create: false })
  if (!r.ok) return json({ ok: false, error: r.reason })
  return json({ ok: true, items: listPlaces(mind.db, r.id) })
}
if (op === 'promiseAdd') {
  const r = resolvePerson(mind.db, String(body?.person ?? body?.id ?? body?.name ?? ''), { create: false })
  if (!r.ok) return json({ ok: false, error: r.reason })
  return json(makePromise({ db: mind.db, dataDir: lib.dataDirOf(lib.list()[0]?.id ?? ''), text: body?.text, dueAt: body?.dueAt, personId: r.id, nowMs: Date.now() }))
}
if (op === 'promiseList') {
  const r = resolvePerson(mind.db, String(body?.person ?? body?.id ?? body?.name ?? ''), { create: false })
  if (!r.ok) return json({ ok: false, error: r.reason })
  return json({ ok: true, items: listPromises(mind.db, { personId: r.id, state: body?.state, limit: body?.limit }) })
}
if (op === 'promiseSettle') return json(settlePromise({ db: mind.db, dataDir: lib.dataDirOf(lib.list()[0]?.id ?? ''), id: body?.promiseId, state: body?.state, nowMs: Date.now() }))
if (op === 'proactiveSet') {
  const r = resolvePerson(mind.db, String(body?.person ?? body?.id ?? body?.name ?? ''), { create: false })
  if (!r.ok) return json({ ok: false, error: r.reason })
  return json(setPersonProactive(mind.db, r.id, { enabled: body?.enabled === true, minGapMs: body?.minGapMs, maxPerDay: body?.maxPerDay, targetKind: body?.targetKind, targetRef: body?.targetRef }))
}
if (op === 'channelTargetSet') return json(setChannelTarget(mind.db, body?.target ?? {}))
if (op === 'channelTargetList') return json({ ok: true, items: listChannelTargets(mind.db) })
if (op === 'proactiveSend') {
  const r = resolvePerson(mind.db, String(body?.person ?? body?.id ?? body?.name ?? ''), { create: false })
  if (!r.ok) return json({ ok: false, error: r.reason })
  const st = personProactiveStatus(mind.db, r.id, { nowMs: Date.now(), lastContactAt: body?.lastContactAt })
  if (!st.should) return json({ ok: false, error: st.reason ?? 'not_due' })
  try { const sb = socialBatteryState(mind.db, { nowMs: Date.now() }); if (Number(sb.value) < 0.2) return json({ ok: false, error: 'social_battery_low' }) } catch { /* ignore */ }
  const target = st.target ?? { kind: 'none' }
  let sessionId = body?.sessionId ? String(body.sessionId) : (getMeta(mind.db, 'session.last', '') || null)
  if (target.kind === 'card') { const c = lib.list().find((x) => x.id === String(target.ref)); sessionId = c?.sessionId ?? null; if (c && withCardDbReadOnly(lib.dataDirOf(c.id), (db) => { try { return isBusy(db, { nowMs: Date.now() }) } catch { return false } })) return json({ ok: false, error: 'busy' }) }
  if (!sessionId) return json({ ok: false, error: 'target_session_missing' })
  const text = String(body?.text ?? '在吗？').slice(0, 500)
  const sent = await deliverToSession({ controller: ctx.get('sessionController'), sessionId, text, nowMs: Date.now() })
  if (!sent.ok) return json({ ok: false, error: sent.error, detail: sent, detail: sent.detail })
  notePersonContact(mind.db, r.id, { nowMs: Date.now() })
  return json({ ok: true, delivered: 1, target, sessionId })
}
if (op === 'proactivePerson') {
  const r = resolvePerson(mind.db, String(body?.person ?? body?.id ?? body?.name ?? ''), { create: false })
  if (!r.ok) return json({ ok: false, error: r.reason })
  return json(personProactiveStatus(mind.db, r.id, { nowMs: Date.now(), lastContactAt: body?.lastContactAt }))
}
if (op === 'contactNote') {
  const r = resolvePerson(mind.db, String(body?.person ?? body?.id ?? body?.name ?? ''), { create: false })
  if (!r.ok) return json({ ok: false, error: r.reason })
  return json(notePersonContact(mind.db, r.id, { nowMs: Date.now() }))
}
if (op === 'beliefSet') {
  const r = resolvePerson(mind.db, String(body?.person ?? body?.id ?? body?.name ?? ''), { create: false })
  if (!r.ok) return json({ ok: false, error: r.reason })
  return json(setPersonBelief(mind.db, { personId: r.id, topic: body?.topic, belief: body?.belief, confidence: body?.confidence, evidenceRefs: body?.evidenceRefs }))
}
if (op === 'beliefList') {
  const r = resolvePerson(mind.db, String(body?.person ?? body?.id ?? body?.name ?? ''), { create: false })
  if (!r.ok) return json({ ok: false, error: r.reason })
  return json({ ok: true, items: listPersonBeliefs(mind.db, r.id) })
}
if (op === 'traitSet') {
  const r = resolvePerson(mind.db, String(body?.person ?? body?.id ?? body?.name ?? ''), { create: false })
  if (!r.ok) return json({ ok: false, error: r.reason })
  return json(setPersonTrait(mind.db, { personId: r.id, kind: body?.kind, key: body?.key, value: body?.value, confidence: body?.confidence, evidenceRefs: body?.evidenceRefs }))
}
if (op === 'traitList') {
  const r = resolvePerson(mind.db, String(body?.person ?? body?.id ?? body?.name ?? ''), { create: false })
  if (!r.ok) return json({ ok: false, error: r.reason })
  return json({ ok: true, items: listPersonTraits(mind.db, r.id, { kind: body?.kind }) })
}
if (op === 'conflictAdd') {
  const r = resolvePerson(mind.db, String(body?.person ?? body?.id ?? body?.name ?? ''), { create: false })
  if (!r.ok) return json({ ok: false, error: r.reason })
  return json(addConflict(mind.db, { personId: r.id, note: body?.note }))
}
if (op === 'conflictRepair') return json(repairConflict(mind.db, { id: body?.id }))
if (op === 'preferenceAdd') {
  const r = resolvePerson(mind.db, String(body?.person ?? body?.id ?? body?.name ?? ''), { create: false })
  if (!r.ok) return json({ ok: false, error: r.reason })
  return json(addPreference(mind.db, { personId: r.id, item: body?.item, polarity: body?.polarity, intensity: body?.intensity, confidence: body?.confidence, evidenceRefs: body?.evidenceRefs }))
}
if (op === 'preferenceList') {
  const r = resolvePerson(mind.db, String(body?.person ?? body?.id ?? body?.name ?? ''), { create: false })
  if (!r.ok) return json({ ok: false, error: r.reason })
  return json({ ok: true, items: listPreferences(mind.db, r.id, { limit: body?.limit }) })
}
if (op === 'profileGet') {
  const p = getPerson(mind.db, String(body?.person ?? body?.id ?? body?.name ?? ''), { kek: mind.kek })
  if (!p) return json({ ok: false, error: 'person_not_found' })
  let profile = {}
  try { profile = JSON.parse(p.profile_json || '{}') } catch { profile = {} }
  return json({ ok: true, profile })
}
if (op === 'profileSet') {
  const r = setPersonProfile(mind.db, String(body?.person ?? body?.id ?? body?.name ?? ''), body?.profile ?? {}, { merge: body?.merge !== false })
  return json(r.ok ? { ok: true, id: r.id, profile: r.profile } : { ok: false, error: r.reason })
}
if (op === 'aliasSet') {
  const r = setPersonAliases(mind.db, String(body?.person ?? body?.id ?? body?.name ?? ''), body?.aliases ?? [])
  return json(r.ok ? { ok: true, id: r.id, aliases: r.aliases } : { ok: false, error: r.reason })
}
if (op === 'impression') {
                  if (!(Number(getParams({ root: libRoot }).archive?.allowEdit ?? 0) >= 0.5)) return json({ ok: false, error: 'edit_disabled' })
                  const r = resolvePerson(mind.db, String(body?.person ?? body?.id ?? body?.name ?? ''), { create: false })
                  if (!r.ok) return json({ ok: false, error: r.reason })
                  const up = applyImpression(mind.db, {
                    personId: r.id,
                    dim: String(body?.dim ?? ''),
                    delta: Number(body?.delta ?? 0),
                    evidenceRef: body?.evidenceRef ?? null,
                  })
                  return json(up.ok ? { ok: true, value: up.value, impressions: impressionOf(mind.db, r.id) } : { ok: false, error: up.reason })
                }
                if (op === 'factDelete') {
                  if (!(Number(getParams({ root: libRoot }).archive?.allowEdit ?? 0) >= 0.5)) return json({ ok: false, error: 'edit_disabled' })
                  const r = resolvePerson(mind.db, String(body?.person ?? body?.id ?? ''), { create: false })
                  if (!r.ok) return json({ ok: false, error: r.reason })
                  const out = deleteFact(mind.db, { personId: r.id, factKey: body?.factKey })
                  return json(out.ok ? { ok: true } : { ok: false, error: out.reason })
                }
                if (op === 'impressionSet') {
                  if (!(Number(getParams({ root: libRoot }).archive?.allowEdit ?? 0) >= 0.5)) return json({ ok: false, error: 'edit_disabled' })
                  const r = resolvePerson(mind.db, String(body?.person ?? body?.id ?? ''), { create: false })
                  if (!r.ok) return json({ ok: false, error: r.reason })
                  const up = setImpression(mind.db, { personId: r.id, dim: String(body?.dim ?? ''), value: Number(body?.value), evidenceRef: body?.evidenceRef ?? null })
                  return json(up.ok ? { ok: true, value: up.value, impressions: impressionOf(mind.db, r.id) } : { ok: false, error: up.reason })
                }
                if (op === 'episodeUpdate') {
                  if (!(Number(getParams({ root: libRoot }).archive?.allowEdit ?? 0) >= 0.5)) return json({ ok: false, error: 'edit_disabled' })
                  const r = resolvePerson(mind.db, String(body?.person ?? body?.id ?? ''), { create: false })
                  if (!r.ok) return json({ ok: false, error: r.reason })
                  const up = updateEpisode(mind.db, { personId: r.id, id: body?.episodeId, summary: body?.summary })
                  return json(up.ok ? { ok: true } : { ok: false, error: up.reason })
                }
                if (op === 'episodeDelete') {
                  if (!(Number(getParams({ root: libRoot }).archive?.allowEdit ?? 0) >= 0.5)) return json({ ok: false, error: 'edit_disabled' })
                  const r = resolvePerson(mind.db, String(body?.person ?? body?.id ?? ''), { create: false })
                  if (!r.ok) return json({ ok: false, error: r.reason })
                  const del = deleteEpisode(mind.db, { personId: r.id, id: body?.episodeId })
                  return json(del.ok ? { ok: true } : { ok: false, error: del.reason })
                }
                if (op === 'lessonAdd' || op === 'lessonUpdate' || op === 'lessonDelete') {
                  if (!(Number(getParams({ root: libRoot }).archive?.allowEdit ?? 0) >= 0.5)) return json({ ok: false, error: 'edit_disabled' })
                  const r = resolvePerson(mind.db, String(body?.person ?? body?.id ?? ''), { create: false })
                  if (!r.ok) return json({ ok: false, error: r.reason })
                  const fn = op === 'lessonAdd' ? addLesson : op === 'lessonUpdate' ? updateLesson : deleteLesson
                  const out = fn(mind.db, { personId: r.id, id: body?.lessonId, text: body?.text, source: body?.source })
                  return json(out.ok ? { ok: true, id: out.id } : { ok: false, error: out.reason })
                }
                if (op === 'lessons') {
                  const r = resolvePerson(mind.db, String(body?.person ?? body?.id ?? ''), { create: false })
                  if (!r.ok) return json({ ok: false, error: r.reason })
                  return json({ ok: true, lessons: listLessons(mind.db, r.id, { limit: body?.limit ?? 20 }) })
                }
                if (op === 'episode') {
                  if (!(Number(getParams({ root: libRoot }).archive?.allowEdit ?? 0) >= 0.5)) return json({ ok: false, error: 'edit_disabled' })
                  const r = resolvePerson(mind.db, String(body?.person ?? body?.id ?? body?.name ?? ''), { create: false })
                  if (!r.ok) return json({ ok: false, error: r.reason })
                  const add = addEpisode(mind.db, { personId: r.id, summary: body?.summary, at: body?.at, refs: body?.refs ?? [] })
                  return json(add.ok ? { ok: true, id: add.id, episodes: episodesFor(mind.db, r.id) } : { ok: false, error: add.reason })
                }
                if (op === 'memories') {
                  const r = resolvePerson(mind.db, String(body?.id ?? body?.name ?? ''), { create: false })
                  if (!r.ok) return json({ ok: false, error: r.reason })
                  return json({ ok: true, memories: memoriesOf(mind.db, r.id, { limit: body?.limit ?? 20, kek: mind.kek }) })
                }
                if (op === 'delete') {
                  const r = resolvePerson(mind.db, String(body?.person ?? body?.id ?? body?.name ?? ''), { create: false })
                  if (!r.ok) return json({ ok: false, error: r.reason })
                  const del = deletePerson(mind.db, { personId: r.id })
                  return json(del.ok ? { ok: true, removed: del.removed } : { ok: false, error: del.reason })
                }
                if (op === 'fact') {
                  if (!(Number(getParams({ root: libRoot }).archive?.allowEdit ?? 0) >= 0.5)) return json({ ok: false, error: 'edit_disabled' })
                  const r = resolvePerson(mind.db, String(body?.person ?? ''), { create: true })
                  if (!r.ok) return json({ ok: false, error: r.reason })
                  const f = addFact(mind.db, { personId: r.id, factKey: body?.factKey, value: body?.value, quote: body?.quote ?? null, sensitivity: body?.sensitivity ?? 'normal', kek: mind.kek })
                  return json(f.ok ? { ok: true, id: f.id, personId: r.id, superseded: f.superseded ?? null } : { ok: false, error: f.reason })
                }
                return json({ ok: false, error: `unknown op: ${op}` })
              } catch (error) {
                return json({ ok: false, error: error.message })
              }
            },
          },
          {
            path: '/api/dsh-mind/traces',
            fetch: async (req) => {
              const body = await req.json().catch(() => ({}))
              try {
                const op = String(body?.op ?? 'list')
                if (op === 'list') return json({ ok: true, items: recentTraces(mind.db, { limit: body?.limit ?? 20 }), stats: traceStats(mind.db) })
                if (op === 'get') {
                  const t = readTrace(mind.db, String(body?.id ?? ''))
                  return json(t ? { ok: true, trace: t } : { ok: false, error: 'not_found' })
                }
                if (op === 'purge') {
                  const r = purgeTraces(mind.db, { beforeMs: body?.beforeMs ?? Date.now() })
                  return json({ ok: r.ok, removed: r.removed })
                }
                if (op === 'export') return json({ ok: true, items: exportTraces(mind.db, { limit: body?.limit ?? 200 }) })
                return json({ ok: false, error: `unknown op: ${op}` })
              } catch (error) {
                return json({ ok: false, error: error.message })
              }
            },
          },
          {
            path: '/api/dsh-mind/status',
            fetch: async (req) => {
              const body = await req.json().catch(() => ({}))
              try {
                const rep = mind.self.report()
                const d = rep.data ?? rep
                // 账本：条数 + 最后一条（只读，不改任何东西）
                let ledger = { entries: 0, lastAt: null, lastAction: null }
                try {
                  const f = layout(mind.dataDir ?? libRoot).ledger
                  if (fs.existsSync(f)) {
                    const lines = fs.readFileSync(f, 'utf8').split('\n').filter((l) => l.trim())
                    ledger.entries = lines.length
                    const last = JSON.parse(lines[lines.length - 1])
                    ledger.lastAt = last.at ?? last.ts ?? null
                    ledger.lastAction = last.action ?? null
                  }
                } catch {
                  ledger.note = '账本读取失败'
                }
                const cards = lib.stats()
                const out = {
                  ok: true,
                  growth: {
                    stage: d.stage?.current ?? null,
                    completed: d.stage?.completed ?? null,
                    dirty: Boolean(d.stage?.dirty),
                    evidence: d.evidence ?? {},
                  },
                  projection: d.projection ?? null,
                  consent: d.consent ?? null,
                  counts: d.counts ?? null,
                  ledger,
                  cards,
                  pendingDeletes: Object.keys(lib.pendingDeletes()),
                  recentFailures: readFailures(mind.dataDir ?? libRoot, 5),
                  pendingMetrics: [
                    { id: 'B-1', name: 'evidence-recall@5', how: '需 714 题集基线；当前只有代理指标（npm run metrics:proxy）' },
                    { id: 'B-2', name: 'lifecycle-filter-loss@5', how: '需独立对照实验' },
                    { id: 'B-3', name: 'fabrication_rate', how: '需标注样本判断' },
                    { id: 'B-4', name: 'cross_session_consistency', how: '需换会话/换模型一致性基线' },
                    { id: 'B-5', name: 'decay_robustness', how: '需三项对照（三档年龄）' },
                    { id: 'B-6', name: 'compaction_recall', how: '需压缩三次对照' },
                    { id: 'B-7', name: 'self_flip_rate', how: '需人工标注改口是否合理' },
                  ],
                  promises: promiseSummary(mind.db),
                  traces: traceStats(mind.db),
                  capacity: (() => {
                    try {
                      const count = Number(mind.db.prepare('SELECT COUNT(*) AS c FROM events_index').get()?.c ?? 0)
                      return eventCapacity(layout(mind.dataDir).events, { count })
                    } catch {
                      return null
                    }
                  })(),
                  integrity: mind.startupIntegrity
                    ? {
                        ok: Boolean(mind.startupIntegrity.ok),
                        count: mind.startupIntegrity.count ?? 0,
                        gaps: (mind.startupIntegrity.gaps ?? []).length,
                        outOfOrder: (mind.startupIntegrity.outOfOrder ?? []).length,
                        duplicateIds: (mind.startupIntegrity.duplicateIds ?? []).length,
                        badLines: (mind.startupIntegrity.badLines ?? []).length,
                        truncated: Boolean(mind.startupIntegrity.truncatedTail),
                      }
                    : null,
                  queue: queueCounts(mind.db),
                  policy: latestPolicyVersion(mind.db, 'params')
                    ? {
                        id: latestPolicyVersion(mind.db, 'params').id,
                        contentHash: latestPolicyVersion(mind.db, 'params').content_hash,
                        approvedBy: latestPolicyVersion(mind.db, 'params').approved_by,
                        at: latestPolicyVersion(mind.db, 'params').created_at,
                      }
                    : null,
                  mood: d.mood
                    ? {
                        valence: d.mood.valence,
                        arousal: d.mood.arousal,
                        band: d.mood.expression?.band ?? null,
                        initiative: d.mood.expression?.initiative ?? null,
                      }
                    : null,
                  schemaVersion: mind.db ? schemaVersion(mind.db) : null,
                  params: getParams({ root: libRoot }).versions,
                }
                if (body.selfcheck === true) {
                  try {
                    const { runSelfCheck } = await import('./port/selfcheck.js')
                    out.selfcheck = runSelfCheck({ dataDir: mind.dataDir ?? libRoot, level: 'L1' })
                  } catch (error) {
                    out.selfcheck = { ok: false, error: error.message }
                  }
                }
                return json(out)
              } catch (error) {
                return json({ ok: false, error: error.message })
              }
            },
          },
          {
            path: '/api/dsh-mind/params',
            fetch: async (req) => {
              let body = {}
              try {
                body = await req.json()
              } catch {
                body = {}
              }
              if (String(body?.op ?? '') === 'exportSettings') {
                try {
                  const filePath = path.join(libRoot, 'params.json')
                  let params = {}
                  try { params = JSON.parse(fs.readFileSync(filePath, 'utf8')) ?? {} } catch { params = {} }
                  return json({ ok: true, format: 'dsh-mind-settings', version: 1, params })
                } catch (error) { return json({ ok: false, error: error.message }) }
              }
              if (String(body?.op ?? '') === 'importSettings') {
                try {
                  const data = body?.data ?? {}
                  if (data.format !== 'dsh-mind-settings' || typeof data.params !== 'object' || !data.params) return json({ ok: false, error: 'bad_format' })
                  const specs = describeParams(getParams({ root: libRoot }))
                  const known = new Map(specs.map((d) => [d.key, d]))
                  const next = {}
                  for (const [k, v] of Object.entries(data.params)) {
                    const spec = known.get(k)
                    const num = Number(v)
                    if (!spec || !Number.isFinite(num) || num < spec.min || num > spec.max) continue
                    next[k] = num
                  }
                  fs.writeFileSync(path.join(libRoot, 'params.json'), JSON.stringify(next, null, 2))
                  resetParams()
                  return json({ ok: true, imported: Object.keys(next).length })
                } catch (error) { return json({ ok: false, error: error.message }) }
              }
              if (String(body?.op ?? '') === 'set') {
                try {
                  const key = String(body?.key ?? '')
                  const spec = describeParams(getParams({ root: libRoot })).find((d) => d.key === key)
                  if (!spec) return json({ ok: false, error: 'unknown_param' })
                  const num = Number(body?.value)
                  if (!Number.isFinite(num)) return json({ ok: false, error: 'not_a_number' })
                  if (num < spec.min || num > spec.max) return json({ ok: false, error: 'out_of_range', min: spec.min, max: spec.max })
                  const filePath = path.join(libRoot, 'params.json')
                  let cur = {}
                  try {
                    cur = JSON.parse(fs.readFileSync(filePath, 'utf8')) ?? {}
                  } catch {
                    cur = {}
                  }
                  cur[key] = num
                  fs.writeFileSync(filePath, JSON.stringify(cur, null, 2))
      resetParams()
                  const after = getParams({ root: libRoot })
                  const eff = describeParams(after).find((d) => d.key === key)?.value
                  return json({ ok: true, key, value: eff, envLocked: Number(eff) !== num, warnings: after.warnings ?? [] })
                } catch (error) {
                  return json({ ok: false, error: error.message })
                }
              }
              try {
                const p = getParams({ root: libRoot })
                return json({
                  ok: true,
                  versions: p.versions,
                  warnings: p.warnings,
                  sources: p.sources,
                  descriptors: describeParams(p),
                  scoring: {
                    threshold: p.scoring.threshold,
                    weights: p.scoring.weights,
                    components: p.scoring.components,
                  },
                  presence: {
                    wakeWindow: p.presence.wakeWindow,
                    minGapMs: p.presence.minGapMs,
                    hotWindowMs: p.presence.hotWindowMs,
                    dailyDefault: p.presence.dailyDefault,
                    weeklyDefault: p.presence.weeklyDefault,
                    energy: p.presence.energy,
                  },
                })
              } catch (error) {
                return json({ ok: false, error: error.message })
              }
            },
          },
        ]
        let routed = 0
        for (const route of cardRoutes) {
          try {
            // 统一包一层：任何返回 ok:false 的路由响应都记进「最近失败」台账（面板可见）
            const fetchWithLog = async (req) => {
              const res = typeof route.fetch === 'function'
                ? await route.fetch(req)
                : await route.handler({ body: await req.json().catch(() => ({})) })
              try {
                const body = await res.clone().json()
                if (body && body.ok === false) {
                  const code = body.error?.reason_code ?? body.error?.code ?? (typeof body.error === 'string' ? 'error' : 'unknown')
                  const message = body.error?.message ?? (typeof body.error === 'string' ? body.error : '')
                  recordFailure(mind.dataDir ?? libRoot, { where: route.path, code, message })
                }
              } catch {
                /* 非 JSON 响应不记 */
              }
              return res
            }
            const dispose = conn.fetch.register({
              path: route.path,
              methods: ['POST'],
              requestBody: 'buffered',
              fetch: fetchWithLog,
            })
            if (typeof dispose === 'function') disposers.push(dispose)
            routed += 1
          } catch {
            /* 路由注册失败不影响插件其它能力 */
          }
        }
        routedCount = routed
      }
      // connection 就绪可能晚于 apply：先同步试一次，再用 ctx.inject 兜底（幂等，只生效一次）
      if (!presetCardId) {
        registerRoutes(ctx)
        if (routedCount === 0 && typeof ctx.inject === 'function') {
          const disposeRoutes = ctx.inject(['connection'], (c) => registerRoutes(c))
          if (typeof disposeRoutes === 'function') disposers.push(disposeRoutes)
        }
      }

      // 启动时先对账一次：让模式列表与卡库现状一致
      const initialSync = presetSync()

      // 自愈：绑定到"已删除会话"的卡要释放，否则它会一直占着预设名额
      const runHeal = (persistence) => {
        healStaleBindings({ lib, persistence, onChanged: presetSync }).catch(() => {})
      }
      try {
        const direct = typeof ctx.get === 'function' ? ctx.get('sessionPersistence') : null
        if (direct) runHeal(direct)
        else if (typeof ctx.inject === 'function') {
          ctx.inject(['sessionPersistence'], (c) => runHeal(c.sessionPersistence))
        }
      } catch {
        /* 宿主没提供持久化服务时跳过 */
      }
      // §13.6 双记录：参数生效即记一版（内容不变则只留一条确认流水）
      let policyRecord = null
      if (!presetCardId && mind && mind.db) {
        try {
          const eff = getParams({ root: libRoot })
          const rec = recordPolicyVersion(mind.db, {
            key: 'params',
            value: { scoring: eff.scoring, presence: eff.presence },
            scope: 'global',
            reason: `sources: ${(eff.sources ?? []).join(' → ')}`,
            approvedBy: 'user',
            actor: 'user',
          })
          const latest = latestPolicyVersion(mind.db, 'params') ?? null
          policyRecord = rec.ok ? { id: rec.id, contentHash: rec.contentHash, existing: Boolean(rec.existing), at: latest?.created_at ?? null, scope: latest?.scope ?? 'global' } : { error: rec.reason }
        } catch (error) {
          policyRecord = { error: error.message }
        }
      }
      // 清理上次标记、但当时被占用的卡记忆目录（DSH 占着 SQLite 时会 EBUSY）
      let swept = null
      if (!presetCardId) {
        try {
          swept = lib.sweepPendingDeletes()
        } catch (error) {
          swept = { removed: 0, kept: [], failed: [{ id: '*', error: error.message }] }
        }
      }

      // ── 人用入口：/card 命令（Host 侧命令，不依赖任何 Client 数据通道）──
      let commandState = false
      // 同上：命令是全局入口，卡模式实例不重复注册
      const registerCommand = (c) => {
        if (commandState === true) return // 幂等
        const cmdSvc = c && typeof c.get === 'function' ? c.get('commands') : service(c, 'commands')
        if (cmdSvc && typeof cmdSvc.register === 'function') {
        const renderList = () => {
          const st = lib.stats()
          const rows = lib.list().map((c) => {
            const brief = (() => {
              try {
                return lib.brief(c.id).chars
              } catch {
                return 0
              }
            })()
            return `${c.sessionId ? '●' : '○'} ${c.name}（${brief} 字）${c.sessionId ? ' · 已绑定' : ' · 可选' }`
          })
          return `人物卡 ${st.total} 张：可用 ${st.free} / 已绑定 ${st.bound}\n${rows.join('\n')}\n\n新建：/card new {"name":"...","one_line":"..."}`
        }
        try {
          const disposeCmd = cmdSvc.register({
            name: 'card',
            description: '查看人物卡列表，或从 JSON 新建一张（一张卡只能绑一个聊天窗口）',
            input: { hint: '[list | new <json>]' },
            handler: (invocation) => {
              try {
                const raw = String(
                  invocation?.args ?? invocation?.input ?? invocation?.text ?? invocation?.raw ?? '',
                ).trim()
                if (raw === '' || raw === 'list') return { kind: 'success', text: renderList() }
                if (raw.startsWith('new')) {
                  const json = raw.slice(3).trim()
                  if (!json) return { kind: 'error', text: '用法：/card new {"name":"阿岚","one_line":"话不多"}' }
                  let spec
                  try {
                    spec = JSON.parse(json)
                  } catch (error) {
                    return { kind: 'error', text: `JSON 解析失败：${error.message}` }
                  }
                  const markdown = buildCardMarkdown(spec)
                  const made = lib.create({ markdown })
                  presetSync()
                  const brief = lib.brief(made.id, { maxChars: 1400 })
                  return {
                    kind: 'success',
                    text: `已新建「${made.name}」（${brief.chars} 字）。它现在出现在模式列表里，新开一个窗口即可领走。`,
                  }
                }
                return { kind: 'error', text: '用法：/card 或 /card list 或 /card new {json}' }
              } catch (error) {
                return { kind: 'error', text: `人物卡操作失败：${error.message}` }
              }
            },
          })
          if (typeof disposeCmd === 'function') disposers.push(disposeCmd)
          commandState = true
        } catch (error) {
          commandState = `error:${error.message}`
        }
      }
      }
      // 同 connection：先同步试，再 inject 兜底（幂等）
      if (!presetCardId) {
        registerCommand(ctx)
        if (commandState !== true && typeof ctx.inject === 'function') {
          const disposeCommand = ctx.inject(['commands'], (c) => registerCommand(c))
          if (typeof disposeCommand === 'function') disposers.push(disposeCommand)
        }
      }

      const mindFor = (card) => {
        const cached = cardMinds.get(card.id)
        if (cached) return cached
        const m = createMind({
          dataDir: lib.dataDirOf(card.id),
          keystore: config.keystore,
          tz: config.tz,
          coreId: config.coreId,
        })
        m.contextConfig = config.context ?? {}
        cardMinds.set(card.id, m)
        try { scheduleMindJobs(m) } catch { /* 卡片后台任务启动失败不阻断 */ }
        try { const md = lib.read(card.id); if (md) { const parsed = parseCard(md); m.card = parsed; syncCardPersons(m.db, { card: parsed, cardId: card.id }) } } catch { /* 关系同步失败不影响启动 */ }
        return m
      }

      const handleAgent = (payload) => {
        try {
          const agent = payload?.agent ?? payload
          const sessionId = agent?.id ?? agent?.session?.id ?? null
          if (!sessionId) return
          // 预设插件实例是共享激活的：只处理「当前会话确实选了本预设」的 agent
          // 同一会话重复触发时不要重复注册（否则工具会重名）
          if (bound.has(sessionId)) return
          // 领卡规则（2026-11-18 用户定）：**只有选中的模式才领卡**。
          // - 预设实例（config.cards.cardId 有值）→ 认这张卡；
          // - host 级实例没有 cardId，默认**不领**（否则模式会被自动占用，选不出人）；
          // - 需要旧的自动分配时显式开 cards.autoClaim。
          if (roomMode) {
            // 房间模式：这个会话本身就是一个房间；不领卡
            const agentCtx0 = agent?.ctx ?? ctx
            let room = listRooms(mind.dataDir).find((r) => r.sessionId === sessionId)
            if (!room) {
              const made = createRoom(mind.dataDir, { name: '聊天广场', participants: [] })
              if (made.ok) {
                try {
                  const rf = path.join(mind.dataDir, 'rooms.json')
                  const raw = JSON.parse(fs.readFileSync(rf, 'utf8'))
                  raw.rooms[made.room.id].sessionId = sessionId
                  fs.writeFileSync(rf, JSON.stringify(raw, null, 2))
                } catch {
                  /* 绑定失败不影响会话 */
                }
                room = { ...made.room, sessionId }
              }
            }
            if (room) {
              if (!mind.roomOfSession) mind.roomOfSession = new Map()
              mind.roomOfSession.set(String(sessionId), { roomId: room.id, cardId: '' })
              // 房间模式：会话标题默认用房间名（聊天广场），已有标题不改
              try {
                const titles = ctx.get('sessionTitle')
                const sessionObj = agent?.session ?? null
                if (titles && sessionObj && typeof titles.rename === 'function') {
                  const current = typeof titles.get === 'function' ? titles.get(sessionObj) : undefined
                  const auto = current === undefined || /^Session\s+\d+/i.test(String(current)) || String(current) === '新聊天' || String(current) === '新会话'
                  if (auto) titles.rename(sessionObj, String(room.name))
                }
              } catch {
                /* 命名失败不影响房间 */
              }
              if (typeof agentCtx0.on === 'function') {
                agentCtx0.on('agent/inbox/claimed', (payload) => {
                  try {
                    const text = textOfUserMessage(payload?.message)
                    if (!text) return
                    const hits = pickAddressed(text, room.participants ?? [], (id) => [lib.list().find((c) => c.id === id)?.name, ...(room.aliases?.[id] ?? [])])
                    const msg = postMessage(mind.dataDir, { roomId: room.id, sender: { kind: 'user', id: 'user' }, text, to: hits })
                    if (!msg.ok) return
                    archiveRoomMessage(mind, room.id, msg.message)
                    const rawAgents = ctx.get('agents') ?? null
                    const cardList = lib.list()
                    const mapped = { get: (id) => resolveAgentTarget(id, { cards: cardList, agents: rawAgents }).agent }
                    relayMessage(mind.dataDir, room.id, msg.message, { agents: mapped, contextFor: (cid) => roomContextFor(cardLib.cardsDir, room, cid) })
                  } catch {
                    /* 投递失败不影响会话 */
                  }
                })
              }
            }
            // 这个会话现在是房间（可能从卡模式切过来）：释放遗留的卡绑定
            try {
              const stale = lib.list().find((c) => c.sessionId === sessionId)
              if (stale) {
                lib.release(stale.id)
                presetSync()
              }
            } catch {
              /* 清理失败不影响房间 */
            }
            mounted.cards.bound += 1
            return
          }
          // 标准/普通会话：如果它还挂着人物卡绑定（切换模式遗留），释放掉
          if (!presetCardId && !roomMode) {
            try {
              const stale = lib.list().find((c) => c.sessionId === sessionId)
              if (stale) {
                lib.release(stale.id)
                presetSync()
                mounted.cards.bound = Math.max(0, mounted.cards.bound - 1)
              }
            } catch {
              /* 清理失败不影响会话 */
            }
          }
          if (!presetCardId && config.cards?.autoClaim !== true) return
          // 已经挂了房间的会话（房间模式/同聊）：房间优先，不允许卡预设再把它变成「<卡名>的家」
          if (roomOfSession(mind.dataDir, sessionId)) return
          const card = lib.claim(sessionId, { cardId: presetCardId })
          if (!card) {
            mounted.cards.skipped += 1
            return // B 方案：没有卡 → 这个会话没有记忆/人格
          }
          // 卡被会话认领后，若它参与了房间，把 sessionId→房间 映射记下来（回复收回房间用）
          try {
            for (const room of listRooms(mind.dataDir)) {
              if ((room.participants ?? []).includes(card.id)) {
                if (!mind.roomOfSession) mind.roomOfSession = new Map()
                mind.roomOfSession.set(sessionId, { roomId: room.id, cardId: card.id })
              }
            }
          } catch {
            /* 房间映射失败不影响会话 */
          }
          // 卡被领走 → 从模式列表撤掉（HMR 会重载，不用重启）
          const claimSync = presetSync()
          // 卡聊天默认名：<人物卡名>的家
          try {
            const titles = ctx.get('sessionTitle')
            const sessionObj = agent?.session ?? null
            if (titles && sessionObj && typeof titles.rename === 'function') {
              const current = typeof titles.get === 'function' ? titles.get(sessionObj) : undefined
              if (current === undefined) titles.rename(sessionObj, String(card.name) + '的家')
            }
          } catch {
            /* 命名失败不影响会话 */
          }
          const agentCtx = agent?.ctx ?? ctx
          const cardMind = mindFor(card)
          const local = []
          // token 记账与每日预算（禁言）：记在卡自己的库
          try {
            ensureTokenTable(cardMind.db)
            const tokTz = config.tz ?? 'Asia/Hong_Kong'
            let cardModel = null
            let lastUserText = ''
              const recUsage = agentCtx.on('session/event', (session, event) => {
              if (event?.type === 'request/header') {
                const m = event.data?.header?.config?.model
                if (typeof m === 'string' && m) cardModel = m
              }
              if (event?.type === 'assistant/message') {
                  const text = (event.data?.message?.content ?? []).filter((x) => x?.type === 'text').map((x) => x.text).join('').trim()
                  const blockContent = event.data?.message?.content ?? []
                  for (const tool of extractToolEvents(blockContent)) { try { appendArchive(cardMind, { role: 'assistant', kind: 'tool', text: tool.text, meta: tool.meta, sessionId: session?.id ?? session?.sessionId ?? '', nowMs: Date.now() }) } catch { /* ignore */ } }
                  for (const att of extractAttachmentEvents(blockContent)) { try { appendArchive(cardMind, { role: 'assistant', kind: 'attachment', text: att.text, meta: att.meta, sessionId: session?.id ?? session?.sessionId ?? '', nowMs: Date.now() }) } catch { /* ignore */ } }
                  if (text) { appendArchive(cardMind, { role: 'assistant', text, sessionId: session?.id ?? session?.sessionId ?? '', nowMs: Date.now() }); recordSample(cardMind.db, { userText: lastUserText, assistantText: text, nowMs: Date.now() }); recordReplyTrace(cardMind.db, { userText: lastUserText, assistantText: text, injection: cardMind.lastRecall ?? null, nowMs: Date.now() }) }
                }
                if (event?.type === 'assistant/message' && event.data?.usage) {
                recordTokenUsage(cardMind.db, event.data.usage, { nowMs: Date.now(), tz: tokTz, model: cardModel })
              }
            })
            if (typeof recUsage === 'function') local.push(recUsage)
            const autoDrift = agentCtx.on('agent/inbox/claimed', (payload) => {
              try {
                const t = textOfUserMessage(payload?.message)
                let arcRef = ''
                if (t) { lastUserText = t; const ar = appendArchive(cardMind, { role: 'user', text: t, sessionId: payload?.session?.id ?? payload?.sessionId ?? '', nowMs: Date.now() }); if (ar?.ok) arcRef = ar.ref }
                if (t) for (const att of extractAttachmentEvents(payload?.message?.content ?? [])) { try { appendArchive(cardMind, { role: 'user', kind: 'attachment', text: att.text, meta: att.meta, sessionId: payload?.session?.id ?? payload?.sessionId ?? '', nowMs: Date.now() }) } catch { /* ignore */ } }
    if (t) autoDriftOnInput(cardMind.db, { text: t, nowMs: Date.now(), sessionId: payload?.session?.id ?? payload?.sessionId })
                if (t) for (const name of extractSelfIntroductions(t)) { try { resolvePerson(cardMind.db, name, { create: true, nowMs: Date.now() }) } catch { /* ignore */ } }
                if (t) { const facts = captureAutoFacts(cardMind, t); for (const f of facts) { try { const sid = payload?.session?.id ?? payload?.sessionId ?? ''; cardMind.memory.remember({ ...f, sourceRef: f.sourceRef ?? arcRef ?? (sid ? 'session:' + sid : 'chat') }) } catch { /* ignore */ } } try { const c = consolidateAutoFacts(cardMind, { facts, personId: getMeta(cardMind.db, 'last.person', '') || '', arcRef, nowMs: Date.now() }); if (c.facts || c.preferences || c.episodes) ensureMentalStates(cardMind.db, { character: parsedCard, personId: c.personId, nowMs: Date.now() }) } catch { /* ignore */ } }
                if (t) { const prevFocus = (() => { try { return getFocus(cardMind.db).current } catch { return null } })(); try { const sid = payload?.session?.id ?? payload?.sessionId ?? ''; if (sid) setMeta(mind.db, 'session.last', String(sid)); beginActivity(cardMind.db, { kind: 'chat', ref: sid, note: '用户来找我', force: true, nowMs: Date.now() }); touchSocialBattery(cardMind.db, { delta: -0.02, nowMs: Date.now() }); if (prevFocus && prevFocus.kind !== 'chat') summarizeSwitch(ctx, card, cardMind, prevFocus).catch(() => {}) } catch { /* ignore */ } }
                if (t) noteHabits(cardMind.db, t, Date.now())
    try { consolidateNightly(cardMind.db, { nowMs: Date.now() }); consolidateWeekly(cardMind.db, { nowMs: Date.now() }) } catch { /* ignore */ }
              } catch {
                /* ignore */
              }
            })
            if (typeof autoDrift === 'function') local.push(autoDrift)
            // 只有设了每日预算的卡才拦：没设预算的会话不要往 pre-step 里注册任何东西
            const budgetNow = Number(lib.list().find((c) => c.id === card.id)?.tokenBudgetPerDay ?? 0) || 0
            if (budgetNow > 0) {
              const gateTokens = agentCtx.on('agent/pre-step', (payload, next) => {
                try {
                  const m = checkMuted(cardMind.db, { budgetPerDay: budgetNow, nowMs: Date.now(), tz: tokTz })
                  if (m.muted) return { kind: 'reject' }
                } catch {
                  /* 查询失败就不拦 */
                }
                return next()
              })
              if (typeof gateTokens === 'function') local.push(gateTokens)
            }
          } catch {
            /* 记账失败不影响会话 */
          }

          const tSvc = service(agentCtx, 'tools')
          if (tSvc && typeof tSvc.register === 'function') {
            // 卡模式下额外带 2 个卡工具（create / list）
            const agentSpecs = toolSpecs({ mind, config, cards: lib, onCardsChanged: presetSync })
            for (const spec of agentSpecs) local.push(tSvc.register(defineTool(spec)))
          }

          const sSvc = service(agentCtx, 'systemPrompt')
          if (sSvc && typeof sSvc.section === 'function') {
            const orderOf = (n, fallback) => {
              const v = typeof sSvc.getSectionOrder === 'function' ? sSvc.getSectionOrder(n) : undefined
              return Number.isFinite(v) ? v : fallback
            }
            const brief = lib.brief(card.id, { maxChars: config.cards?.briefMaxChars ?? 1400 })
            let relText = ''
            try { relText = relationBrief(readRelations(lib.cardsDir, card.id).relations) } catch { relText = '' }
            const prefixText = [brief.text, relText ? '【关系】' + relText : ''].filter(Boolean).join('\n')
            const baseText = config.cards?.basePrompt === false ? '' : basePersonaText()
            const parsedCard = parseCard(lib.read(card.id) ?? '')
            const extraParts = []
            if ((parsedCard.reactions ?? []).length) extraParts.push('【反应参考】' + parsedCard.reactions.slice(0, 8).map((r) => r.scene + '→' + r.reaction).join('；'))
            if ((parsedCard.dialogues ?? []).length) extraParts.push('【对话参考】（只示范语气，不照抄）\n' + parsedCard.dialogues.slice(0, 3).map((d) => '用户：' + d.user + '\n她：' + d.reply).join('\n'))
            if (parsedCard.world) extraParts.push('【世界与场景】' + String(parsedCard.world).slice(0, 300))
            const routineText = routineNow(parsedCard.routine, Date.now())
            if (routineText) extraParts.push('【作息】这个点她一般在：' + routineText)
            const taughtText = taughtBrief(mind.dataDir)
            if (taughtText) extraParts.push(taughtText)
            const recentReplies = (() => { try { return listSamples(cardMind.db, { limit: 5 }).map((x) => String(x.assistant ?? '').slice(0, 6)).filter(Boolean) } catch { return [] } })()
            try {
              const lifeText = lifeSentence({ name: parsedCard.name ?? '', nowMs: Date.now(), tz: mind.tz ?? process.env.DSH_MIND_TZ ?? 'Asia/Hong_Kong' })
              if (lifeText) extraParts.push('【今天】' + lifeText + '。')
            } catch { /* 生活注入失败不挡前缀 */ }
            if (recentReplies.length) extraParts.push('【避免重复】最近用过的开头：' + recentReplies.join('、') + '；不要再用同样的开头。')
            const bondText = bondBrief(mind.db, parsedCard.name ?? card.name ?? '')
            if (bondText) extraParts.push(bondText)
            const cardSaid = cardSaidBrief(mindFor(card).db)
            if (cardSaid) extraParts.push(cardSaid)
            if (parsedCard.canon) extraParts.push('【原作锚点】' + String(parsedCard.canon).slice(0, 400))
            if (parsedCard.judgment) extraParts.push('【她怎么看事】' + String(parsedCard.judgment).slice(0, 240))
            extraParts.push(registerBrief({ kind: 'owner', card: parsedCard }))
            if (parsedCard.relationClose) extraParts.push('【对熟人】' + String(parsedCard.relationClose).slice(0, 200))
            if (parsedCard.relationStranger) extraParts.push('【对陌生人】' + String(parsedCard.relationStranger).slice(0, 200))
            if ((parsedCard.antiDialogues ?? []).length) extraParts.push('【别这样】' + parsedCard.antiDialogues.slice(0, 3).map((x) => x.user + ' → 不要回：' + x.bad).join('；'))
            if ((parsedCard.contradictions ?? []).length) extraParts.push('【她的矛盾】' + parsedCard.contradictions.slice(0, 4).join('；'))
            const extraText = extraParts.join('\n\n')
            const extraBudget = Number(config.cards?.sectionBudget ?? 900) || 900
            const cappedExtra = extraText.length > extraBudget ? extraText.slice(0, extraBudget) : extraText
            const fullPrefixText = [baseText, prefixText, cappedExtra].filter(Boolean).join('\n\n')
            const identity = { name: card.name, form: config.cards?.form ?? '你' }
            try { const emoNow = describeLayers(advance(loadEmotion(cardMind.db), Date.now())); ensureMentalStates(cardMind.db, { character: { ...parsedCard, state: emoNow ? { summary: emoNow, at: Date.now() } : null }, personId: getMeta(cardMind.db, 'last.person', '') || null, nowMs: Date.now() }) } catch { /* projection must not break prompt */ }
            const cardInj0 = buildInjection(cardMind, { identity })
            local.push(
              sSvc.section({
                name: SECTIONS.prefix,
                order: orderOf('DEPLOYMENT_PERSONA_PREFIX', 0),
                text: composeCardPrefix(cardInj0.prefix || personaPrefix(cardMind, identity), fullPrefixText),
              }),
            )
            // 尾部：状态 + 记忆包（函数提供者，每次装配重算）
            local.push(
              sSvc.section({
                name: SECTIONS.tail,
                order: orderOf('DEPLOYMENT_PERSONA_SUFFIX', 10200),
                text: () => buildInjection(cardMind, { identity, query: cardMind.lastUserQuery }).tail,
              }),
            )
            // 记下这个 agent 的用户消息，供尾部召回
            try {
              if (typeof agentCtx.on === 'function') {
                agentCtx.on('agent/inbox/claimed', (payload) => {
                  const text2 = textOfUserMessage(payload?.message)
                  if (text2) cardMind.observeUserQuery(text2)
                })
              }
            } catch {
              /* 事件不可用不影响挂载 */
            }
          }

          bound.set(sessionId, { card, disposers: local })
          mounted.cards.bound += 1
        } catch (error) {
          mounted.cards.error = error.message
        }
      }

      const expectedPreset = config.presetId ?? (presetCardId ? 'card-' + String(presetCardId).replace(/^card_/, '') : null)
      const onCreated = (payload) => {
        const agent = payload?.agent ?? payload
        const run = () => {
          try {
            const ap = ctx.get('agentPresets')
            const active = ap && typeof ap.composedPreset === 'function' ? ap.composedPreset(agent?.ctx ?? ctx) : undefined
            try {
              fs.appendFileSync(path.join(libRoot, '_preset-log.jsonl'), JSON.stringify({ at: new Date().toISOString(), sessionId: agent?.id ?? null, expectedPreset, active }) + '\n')
            } catch {
              /* 日志失败不影响 */
            }
            if (typeof active === 'string' && (expectedPreset ? active !== expectedPreset : active !== 'standard')) return
            handleAgent(payload)
          } catch {
            handleAgent(payload)
          }
        }
        const ap = (() => { try { return ctx.get('agentPresets') } catch { return undefined } })()
        if (ap && typeof ap.composedPreset === 'function') setTimeout(run, 0)
        else run()
      }
      // 预设插件激活时，已经在跑的会话也要补处理（选模式晚于建会话的情况）
      try {
        const ap0 = ctx.get('agentPresets')
        if (ap0 && typeof ap0.composedPreset === 'function') {
          const live = ctx.get('agents')
          if (live && typeof live.list === 'function') for (const a of live.list()) setTimeout(() => onCreated({ agent: a }), 0)
        }
      } catch {
        /* ignore */
      }
      try {
        if (typeof ctx?.on === 'function') ctx.on('agent-preset/selected', (sid) => {
          try {
            const a = ctx.get('agents')?.get?.(sid)
            if (a) onCreated({ agent: a })
          } catch {
            /* ignore */
          }
        })
      } catch {
        /* ignore */
      }
      if (typeof ctx?.on === 'function') ctx.on('agent/created', onCreated, { global: true })

      // 会话/agent 结束 → 释放这张卡并同步预设（否则删掉聊天后卡一直显示"已绑定"）
      const onDisposed = (payload) => {
        try {
          const agent = payload?.agent ?? payload
          const session = payload?.session ?? payload
          const sessionId = agent?.id ?? agent?.session?.id ?? session?.id ?? session?.sessionId ?? payload?.sessionId ?? null
          if (!sessionId) return
          const card = lib.list().find((c) => c.sessionId === sessionId)
          if (!card) return
          const r = lib.release(card.id)
          if (r?.ok) presetSync()
          if (mind.roomOfSession) mind.roomOfSession.delete(String(sessionId))
          const entry = bound.get(sessionId)
          if (entry) {
            for (const d of entry.disposers) {
              try {
                if (typeof d === 'function') {
                  const maybe = d()
                  if (maybe && typeof maybe.catch === 'function') maybe.catch(() => {})
                }
              } catch {
                /* ignore */
              }
            }
            bound.delete(sessionId)
            mounted.cards.bound = Math.max(0, mounted.cards.bound - 1)
          }
        } catch {
          /* 释放失败不影响宿主 */
        }
      }
      if (typeof ctx?.on === 'function') {
        const d1 = ctx.on('agent/disposed', onDisposed, { global: true })
        const d2 = ctx.on('session/disposed', onDisposed, { global: true })
        if (typeof d1 === 'function') disposers.push(d1)
        if (typeof d2 === 'function') disposers.push(d2)
      }

      disposers.push(() => {
        for (const entry of bound.values()) {
          for (const d of entry.disposers) {
            try {
              if (typeof d === 'function') {
                // 宿主的 connection.fetch.register 返回的是 `() => Promise<void>`；
                // 直接调用不 catch 会产生未处理拒绝（卸载时崩日志）
                const maybe = d()
                if (maybe && typeof maybe.catch === 'function') maybe.catch(() => {})
              }
            } catch {
              /* ignore */
            }
          }
        }
        bound.clear()
        for (const m of cardMinds.values()) {
          try {
            m.close()
          } catch {
            /* ignore */
          }
        }
        cardMinds.clear()
      })

      mounted.cards = { enabled: true, root: libRoot, seeded: seeded.added, ...lib.stats(), bound: 0, skipped: 0, presetCardId: config.cards?.cardId ?? null, presetSync: initialSync, command: commandState, routes: routedCount, swept, policy: policyRecord }
    } catch (error) {
      mounted.cards = { enabled: false, error: error.message }
    }
  }

  // 单一记忆模式（旧行为）：只有显式关掉卡模式时才注册到 Host 级
  if (!cardsEnabled) {
    if (toolsSvc && typeof toolsSvc.register === 'function') {
      for (const spec of specs) {
        toolsSvc.register(defineTool(spec))
        mounted.tools += 1
      }
    }
  }

  // 2) 提示词段落：稳定前缀 + 动态尾部（仅单一记忆模式；卡模式在 agent 作用域里注册）
  const sp = service(ctx, 'systemPrompt')
  if (!cardsEnabled && sp && typeof sp.section === 'function' && typeof sp.getSectionOrder === 'function') {
    mounted.promptService = true
    const orderOf = (n, fallback) => {
      const v = sp.getSectionOrder(n)
      return Number.isFinite(v) ? v : fallback
    }
    // 前缀 = §6.5 装配的前缀层（宪法 + 身份锚）；稳定，不随每轮变化
    const inj0 = buildInjection(mind, { identity: config.identity })
    const disposePrefix = sp.section({
      name: SECTIONS.prefix,
      order: orderOf('DEPLOYMENT_PERSONA_PREFIX', 0),
      text: inj0.prefix || personaPrefix(mind, config.identity),
    })
    if (typeof disposePrefix === 'function') disposers.push(disposePrefix)
    mounted.sections += 1

    // 尾部 = 装配的尾部层（状态卡 + 记忆包）；**函数提供者**，每次装配都会重算
    // DSH 的 PromptSection.text 支持 (context) => string，所以不需要调用方手动 refresh
    const tailProvider = () => buildInjection(mind, { identity: config.identity, query: mind.lastUserQuery }).tail
    let tailDispose = sp.section({
      name: SECTIONS.tail,
      order: orderOf('DEPLOYMENT_PERSONA_SUFFIX', 10200),
      text: tailProvider,
    })
    if (typeof tailDispose === 'function') disposers.push(() => tailDispose?.())
    mounted.sections += 1


    mind.refreshTail = (input = {}) => {
      const q = input?.query ?? input?.text
      if (q) mind.observeUserQuery(q)
      return buildInjection(mind, { identity: config.identity, query: mind.lastUserQuery }).tail
    }
  }

  /** 兼容旧接口：显式刷新（顺手把 query 记下来，供函数提供者使用） */
  // 记下用户消息（global 模式；卡模式在 agent 作用域里另有监听）
  try {
    if (typeof ctx.on === 'function') {
      ctx.on('agent/inbox/claimed', (payload) => {
        const text2 = textOfUserMessage(payload?.message)
        if (text2) mind.observeUserQuery(text2)
        if (text2) noteHabits(mind.db, text2, Date.now())
        try { introspectAt(mind.db, { nowMs: Date.now() }) } catch { /* ignore */ }
                try { consolidateNightly(mind.db, { nowMs: Date.now() }); consolidateWeekly(mind.db, { nowMs: Date.now() }) } catch { /* ignore */ }
        if (text2) {
          try {
            const cur = advance(loadEmotion(mind.db), Date.now())
            const deltas = {}
            if (/谢谢|喜欢|厉害|可爱|温柔/.test(text2)) { deltas.pleasure = 5; deltas.connection = 2 }
            if (/对不起|抱歉|生气/.test(text2)) deltas.pleasure = -4
            if (Object.keys(deltas).length) saveEmotion(mind.db, applyEvent(cur, { deltas, nowMs: Date.now() }).state)
          } catch {
            /* ignore */
          }
        }
        if (text2) {
          try {
            autoDriftOnInput(mind.db, { text: text2, nowMs: Date.now(), sessionId: payload?.session?.id ?? payload?.sessionId })
    for (const name of extractSelfIntroductions(text2)) { try { resolvePerson(mind.db, name, { create: true, nowMs: Date.now() }) } catch { /* ignore */ } }
    const facts2 = captureAutoFacts(mind, text2); for (const f of facts2) { try { const sid = payload?.session?.id ?? payload?.sessionId ?? ''; mind.memory.remember({ ...f, sourceRef: f.sourceRef ?? (sid ? 'session:' + sid : 'chat') }) } catch { /* ignore */ } } try { const sid = payload?.session?.id ?? payload?.sessionId ?? ''; const c = consolidateAutoFacts(mind, { facts: facts2, personId: getMeta(mind.db, 'last.person', '') || '', arcRef: sid ? 'session:' + sid : 'chat', nowMs: Date.now() }); if (c.facts || c.preferences || c.episodes) ensureMentalStates(mind.db, { character: config.identity, personId: c.personId, nowMs: Date.now() }) } catch { /* ignore */ }
    const prevFocus = (() => { try { return getFocus(mind.db).current } catch { return null } })(); try { const sid = payload?.session?.id ?? payload?.sessionId ?? ''; if (sid) setMeta(mind.db, 'session.last', String(sid)); beginActivity(mind.db, { kind: 'chat', ref: sid, note: '用户来找我', force: true, nowMs: Date.now() }); touchSocialBattery(mind.db, { delta: -0.02, nowMs: Date.now() }); if (prevFocus && prevFocus.kind !== 'chat') summarizeSwitch(ctx, { name: '她' }, mind, prevFocus).catch(() => {}) } catch { /* ignore */ }
          } catch {
            /* 自动漂移失败不影响会话 */
          }
        }
        if (text2) {
          try {
            const sid = payload?.session?.id ?? payload?.sessionId ?? null
            const room = roomOfSession(mind.dataDir, sid)
            if (room?.sessionCardId) {
              const recipients = room.participants.filter((id) => id !== room.sessionCardId)
              if (recipients.length) {
                const hits = pickAddressed(text2, recipients, (id) => [cardLib.list().find((c) => c.id === id)?.name, ...(room.aliases?.[id] ?? [])])
      const msg = postMessage(mind.dataDir, { roomId: room.id, sender: { kind: 'user', id: 'user' }, text: text2, to: hits.length ? hits : recipients })
                if (msg.ok) {
                  archiveRoomMessage(mind, room.id, msg.message)
                  const rawAgents = ctx.get('agents') ?? null
                  const cardList = cardLib.list()
                  const mapped = { get: (id) => resolveAgentTarget(id, { cards: cardList, agents: rawAgents }).agent }
                  relayMessage(mind.dataDir, room.id, msg.message, { agents: mapped, contextFor: (cid) => roomContextFor(cardLib.cardsDir, room, cid) })
                }
              }
            }
          } catch {
            /* 投递失败不影响会话 */
          }
        }
      }, { global: true })
      // P5：卡在房间里说完话 → 收回消息。宿主事件是 session/event（type=assistant/message）
      ctx.on('session/event', (session, event) => {
        try {
          const sid = session?.id ?? session?.sessionId ?? null
          if (!sid) return
              if (!mind.roomOfSession) mind.roomOfSession = new Map()
          let binding = mind.roomOfSession.get(String(sid))
          if (!binding) {
            const room = roomOfSession(mind.dataDir, sid)
            if (room) {
              const boundCard = room.sessionCardId ?? null
              binding = { roomId: room.id, cardId: boundCard ?? '' }
            }
          }
          if (!binding) return
          const text = assistantTextOf(event)
          if (!text) return
          const roomReply = appendReply(mind.dataDir, binding.roomId, { cardId: binding.cardId || String(sid), text })
          if (roomReply.ok) archiveRoomMessage(mind, binding.roomId, roomReply.message)
          // 房间模式：把卡的回话尽量同步进房间会话（开发者消息；失败就只留在房间页）
          try {
            const roomForView = getRoom(mind.dataDir, binding.roomId)
            if (roomForView?.sessionId) {
              const ra = ctx.get('agents')?.get?.(roomForView.sessionId)
              const cardName = (() => { try { return cardLib.list().find((c) => c.id === binding.cardId)?.name ?? binding.cardId } catch { return binding.cardId } })()
              ra?.session?.append?.('developer/message', {
                message: {
                  id: 'room_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
                  role: 'developer',
                  source: { kind: 'room-card', cardId: binding.cardId },
                  content: [{ type: 'text', text: '【' + cardName + '】' + text }],
                },
              })
            }
          } catch {
            /* 显示同步失败不影响房间 */
          }
          // 房间开了"自动接力"：把这条回复继续投给其他卡（有轮次上限与停止词兜底）
          const room = getRoom(mind.dataDir, binding.roomId)
          if (room?.auto) {
            const last = room.messages[room.messages.length - 1]
            const rawAgents = ctx.get('agents') ?? null
            const cardList = cardLib.list()
            const mapped = { get: (id) => resolveAgentTarget(id, { cards: cardList, agents: rawAgents }).agent }
            if (last && last.sender?.kind === 'card') autoRelay(mind.dataDir, binding.roomId, last, { agents: mapped })
          }
        } catch {
          /* 回收失败不影响会话 */
        }
      }, { global: true })
    }
  } catch {
    /* 事件不可用不影响挂载 */
  }

  // 3) 生命周期
  // 实测（2026-11-18）两条 cordis 约束：
  //   a) ctx.effect 只接受生成器/执行器形式，`ctx.effect(() => () => f)` 会抛 Invalid effect；
  //   b) **apply 的返回值会被当作 effect 校验**（safeCollect）：普通对象既非函数也非迭代器 → Invalid effect。
  // 因此：close 做成幂等；注册到 ctx.on('dispose')；并**返回一个函数**（合法 disposer），
  // 需要观测的字段挂在函数上，自测仍可读 applied.mind / applied.mounted。
  let closed = false
  let learnTimer = null
  const learnEveryMs = Number(config.learn?.autoIntervalMs ?? 60 * 1000) || 0
  if (!presetCardId && learnEveryMs > 0) {
    learnTimer = setInterval(() => { if (cardLib) runLearnQueueOnce({ lib: cardLib, ctx, config, limit: 1 }).catch(() => {}) }, Math.max(30000, learnEveryMs))
    learnTimer.unref?.()
    mounted.learnTimer = learnEveryMs
  }
  let relationTimer = null
  if (!presetCardId && cardLib) {
    relationTimer = setInterval(() => {
      try {
        for (const card of cardLib.list()) {
          if (getMeta(mind.db, 'relation.auto.' + card.id, '0') !== '1') continue
          if (withCardDbReadOnly(cardLib.dataDirOf(card.id), (db) => { try { return isBusy(db, { nowMs: Date.now() }) } catch { return false } })) continue
          const last = Number(getMeta(mind.db, 'relation.auto.last.' + card.id, '0')) || 0
          const now = Date.now()
          if (last && now - last < 24 * 3600 * 1000) continue
          const rel = readRelations(cardLib.cardsDir, card.id)
          const counts = withCardDbReadOnly(cardLib.dataDirOf(card.id), (db) => { try { return db.prepare('SELECT person_id, COUNT(*) AS c FROM person_memories GROUP BY person_id').all() } catch { return [] } }) ?? []
          const { next, proposals } = planRelationAuto({ relations: rel.relations, counts, history: rel.history ?? [], nowMs: now })
          if (!proposals.length) continue
          const out = applyRelationAuto({ relations: next, history: rel.history ?? [], proposals, nowMs: now })
          writeRelations(cardLib.cardsDir, card.id, out.relations, out.history)
          setMeta(mind.db, 'relation.auto.last.' + card.id, String(now))
        }
      } catch { /* ignore */ }
    }, 6 * 3600 * 1000)
    relationTimer.unref?.()
  }
  const dispose = () => {
    if (napcatIngress?.ok) { try { napcatIngress.stop() } catch { /* best effort */ } }
    if (learnTimer) { clearInterval(learnTimer); learnTimer = null }
    if (relationTimer) { clearInterval(relationTimer); relationTimer = null }
    const pending = disposers.splice(0).reverse()
    for (const d of pending) {
      try {
        const r = d()
        if (r && typeof r.then === 'function') r.catch(() => { /* 释放失败不阻断关闭 */ })
      } catch {
        /* 释放失败不阻断关闭 */
      }
    }
    if (closed) return
    closed = true
    try {
      mind.close()
    } catch {
      /* 幂等：重复关闭不抛 */
    }
  }
  try {
    if (typeof ctx?.on === 'function') {
      ctx.on('dispose', dispose)
      mounted.dispose = true
    } else if (typeof ctx?.effect === 'function') {
      ctx.effect(function* disposeMind() {
        yield dispose
      })
      mounted.dispose = true
    }
  } catch {
    mounted.dispose = false
  }

  try {
    if (typeof ctx?.set === 'function') ctx.set('mind', mind)
  } catch {
    /* 只读 ctx 上不挂 */
  }

  // 挂载摘要写日志（便于运维确认插件真的起来了；无 logger 时静默）
  try {
    service(ctx, 'logger')?.info?.(
      'mind: mounted tools=%d sections=%d l2=%s presence=%s',
      mounted.tools,
      mounted.sections,
      mounted.l2 ? (mounted.l2.error ? 'error' : 'on') : 'off',
      mounted.presence ? (mounted.presence.running ? 'running' : mounted.presence.error ?? 'off') : 'off',
    )
  } catch {
    /* 无 logger 不影响挂载 */
  }

  // 挂载戳：给运维一个可验证的「她什么时候被挂上来」的证据（best-effort，失败不阻断挂载）
  try {
    const stamp = {
      at: new Date().toISOString(),
      pid: process.pid,
      tools: mounted.tools,
      sections: mounted.sections,
      defineTool: mounted.defineTool,
      l2: mounted.l2 ? (mounted.l2.error ? 'error' : 'on') : 'off',
      presence: mounted.presence ? (mounted.presence.running ? 'running' : mounted.presence.error ?? 'off') : 'off',
    }
    fs.writeFileSync(path.join(mind.dataDir, 'mount.json'), JSON.stringify(stamp, null, 2) + '\n')
  } catch {
    /* 只读文件系统等情况下忽略 */
  }

  // 返回值必须是**函数**（合法 disposer）；观测字段挂在函数上（cordis 只校验返回值形态）。
  // 注意：函数的 `name` 是只读属性，不能 Object.assign，故用 `pluginName`。
  return Object.assign(dispose, { pluginName: name, mind, mounted, methods: METHODS, budget: BUDGET })
}

export default { name, inject, apply, toolSpecs, personaPrefix, tailContext, SECTIONS }

export { createMind }
