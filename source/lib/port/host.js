/**
 * 宿主能力适配层（E5）。
 * 插件只声明能力；没有宿主时明确降级，不假装已发送。
 */
export const HOST_CAPABILITIES = Object.freeze({
  notify: 'unsupported', // unsupported | browser | native
  deliver: 'unsupported', // 投递/发送
  background: 'unsupported', // 关窗后运行
  tray: 'unsupported',
})

export function hostCapabilities(extra = {}) {
  const caps = { ...HOST_CAPABILITIES, ...extra }
  return {
    ok: true,
    caps,
    supported: Object.entries(caps).filter(([, v]) => v !== 'unsupported').map(([k]) => k),
    note: '插件只做站内；系统通知/后台/投递需要宿主或独立应用实现。',
  }
}

/** 统一接口；没宿主时返回明确原因。 */
export function notifyHost({ title = '', body = '' } = {}) {
  return { ok: false, reason: 'host_notify_unsupported', title: String(title).slice(0, 80), body: String(body).slice(0, 200) }
}
