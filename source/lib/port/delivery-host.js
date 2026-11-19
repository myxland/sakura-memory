/**
 * 投递/唤醒适配器（E3/E4）：插件只排队，不假装发送。
 * 宿主接入后替换 deliver/wake；当前明确 unsupported。
 */
export function deliver({ chunks = [], text = '' } = {}) {
  return {
    ok: false,
    reason: 'host_deliver_unsupported',
    accepted: false,
    chunks: (chunks ?? []).map((c) => String(c?.text ?? c).slice(0, 200)),
    text: String(text ?? '').slice(0, 500),
    note: '已生成投递计划，但当前宿主没有发送能力。',
  }
}

export function wake({ reason = '', text = '' } = {}) {
  return {
    ok: false,
    reason: 'host_wake_unsupported',
    accepted: false,
    why: String(reason ?? '').slice(0, 80),
    text: String(text ?? '').slice(0, 200),
    note: '主动唤醒需要宿主调度器；插件内只能生成草稿/通知。',
  }
}
