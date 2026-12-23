/**
 * 插件 Config schema（宿主的设置页由它**自动生成**）。
 *
 * 设计依据：v4.0 E7（不给运行时数值旋钮，只能用部署配置覆盖）、§9.5（表现层只读）、
 * 宿主实测（2026-11-18）：`@deepseek-ai/dsh-settings` 的 `settings` 服务把每个插件的
 * Config schema 投影成表单（`describe()` → `projectForm`），**没有**自定义面板 API。
 *
 * 因此「只读表现层」在本项目里的正确形态是：
 * - 只暴露**部署字段**（路径/时区/开关），不出现在运行期会被模型或界面随手改的行为参数；
 * - 行为参数（阈值/权重/半衰期）留在 `lib/constants.js` 与 `params` 覆盖层，不进表单。
 *
 * 约束：本文件不静态依赖 schemastery；由调用方把 `z` 传进来（无宿主时拿不到就返回 undefined）。
 */

/**
 * @param {object} z schemastery 的默认导出
 * @returns {object|undefined} 供宿主投影成表单的 schema
 */
export function buildConfig(z) {
  if (!z || typeof z.object !== 'function') return undefined
  try {
    return z.object({
      dataDir: z.string().description('数据目录（留空用默认位置）'),
      keystore: z.string().description('密钥库目录（必须在数据目录之外，且不进备份）'),
      tz: z.string().default('Asia/Hong_Kong').description('时区（决定「哪一天」与唤醒时段）'),
      l2: z
        .object({
          enabled: z.boolean().default(false).description('启用 L2 协调服务（进程内，仅监听回环）'),
          port: z.number().default(0).description('L2 端口（0 = 随机）'),
        })
        .description('L2 新鲜度来源'),
      context: z
        .object({
          memoryK: z.number().default(8).description('每轮召回记忆条数'),
          recentMemories: z.number().default(3).description('最近想起条数'),
          personLimit: z.number().default(2).description('每轮最多人物简报数'),
          worldLimit: z.number().default(3).description('世界/作息检索条数'),
          indexChars: z.number().default(300).description('记忆索引字数上限'),
          stateChars: z.number().default(600).description('状态尾巴字数上限'),
          humanize: z.boolean().default(true).description('真人聊天提示'),
        })
        .description('上下文预算'),
      presence: z
        .object({
          enabled: z.boolean().default(false).description('启用在场循环（默认使用宿主的模型与会话投递；同意前不会主动发消息）'),
          intervalMs: z.number().default(60000).description('循环间隔（毫秒）'),
        })
        .description('在场与主动性'),
      growth: z
        .object({
          enabled: z.boolean().default(true).description('启用周期成长复盘（默认只生成候选，不自动通过；自动策略需在诊断接口显式开启）'),
          intervalMs: z.number().default(21600000).description('成长复盘间隔（毫秒）'),
        })
        .description('人格成长复盘'),
      memoryRepair: z
        .object({
          enabled: z.boolean().default(true).description('启用周期记忆修复扫描（默认只生成待审修复，不自动归档）'),
          intervalMs: z.number().default(3600000).description('记忆修复扫描间隔（毫秒）'),
        })
        .description('记忆质量修复'),
    })
  } catch {
    return undefined
  }
}

/** 表里**不应**出现的字段（行为参数），用于验收断言 */
export const FORBIDDEN_KNOBS = Object.freeze(['threshold', 'weights', 'alpha', 'beta', 'gamma', 'halfLife', 'dailyDefault', 'materialWeights'])
