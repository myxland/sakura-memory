import json, re, hashlib, copy

ROOT = r"E:\WorkSpace\PersonalMemory"
V5 = ROOT + r"\docs\关联性校准-标注集-v5.json"
OUT = ROOT + r"\docs\关联性校准-标注集-v5.1.json"
NOW = "2026-11-10T23:14:20+08:00"

v5 = json.load(open(V5, encoding="utf-8"))
d = copy.deepcopy(v5)
errs = []

# ---------------------------------------------------------------- E-6
old_src = d["_meta"]["sources"]
hit = [s for s in old_src if "419" in s]
if len(hit) != 1:
    errs.append("E-6 未找到唯一 419 引用: %d" % len(hit))
d["_meta"]["sources"] = [s.replace("419 行", "619 行") for s in old_src]
d["_meta"]["sources"].append(
    "docs/关联性标注规范-修订v3.md（930 行；E-4/B-35/1.3 组级计数、A-90..A-95、A-108、A-103..A-105——本轮回单引用）"
)

# ---------------------------------------------------------------- A-90 / A-91 fields on every combined set
DERIV = {
    "cb01":        (None, "none", False),
    "ce03":        (None, "none", True),
    "ce03-mixed":  ("ce03", "none", False),
    "ce04":        (None, "none", False),
    "ce03-dup":    (None, "none", False),
    "ce04b":       (None, "none", False),
    "ce04b-degraded": ("ce04b", "replacement", False),
    "C-G4-2ctx":   ("C-G4-3ctx", "removal", False),
    "C-G4-3ctx":   ("C-G4-4ctx", "removal", False),
    "C-G4-4ctx":   (None, "none", False),
    "C-G4-mixed":  ("C-G4-4ctx", "none", False),
    "C-G4-dup":    (None, "none", False),
    "C-G6-mother": (None, "none", False),
    "C-G6-rm-core": ("C-G6-mother", "removal", False),
    "C-G6-rm-pref": ("C-G6-mother", "removal", False),
}
DERIV_NOTE = {
    "ce03-mixed": "超集（ce03 + em11），不属 B-35 的移除/替换派生；as_combination 为 boundary，不入正例组计数。",
    "C-G4-mixed": "超集（4ctx + gm23），同上；boundary + ['mixed']，不入正例组计数。",
    "C-G4-4ctx": "情境阶梯的母组；其事实池与 ce03 相同（FIG-06），故虽无 derived_from，counts_as_new_positive_group 仍为 false。",
    "C-G4-3ctx": "3ctx = 4ctx − {gm22}（真子集，差集 1）→ 移除类派生（E-4/O-14）。",
    "C-G4-2ctx": "2ctx = 3ctx − {gm21}（真子集，差集 1）→ 移除类派生；另其档位本身待 RES-08 裁决（见 pending_label_rulings）。",
    "C-G6-rm-core": "母组 − {gm31}（真子集，差集 1）→ 移除类派生（核心证据移除）。",
    "C-G6-rm-pref": "母组 − {gm32}（真子集，差集 1）→ 移除类派生（非核心证据移除）。",
    "C-G6-mother": "母组；其支持事实 gm31 已作为 S11 计入 single 列 → 不另计独立组合组（B-34 组内不得放大 / 1.3.1 同一事实只计 1）。",
    "ce03": "耐心池的独立组合组 K01 的保留入口（ae04 为同一批事实的对抗集入口）。",
    "ce03-dup": "同一 memory_id 引用两次 → 去重后 1 条，非独立组。",
    "C-G4-dup": "同一事件两种叙述（gm19 / gm24）→ 去重后 1 条，非独立组。",
    "cb01": "as_combination 为 boundary + ['mixed']，不入正例组计数。",
    "ce04": "as_combination 为 boundary + ['mixed']，不入正例组计数。",
    "ce04b": "as_combination 为 boundary + []；且作为替换族的母组时前提不成立（v4 已判 invalid）。",
    "ce04b-degraded": "替换类派生（em20 出 / em16 进）→ 按 B-35 不新增正例组；结论 boundary + ['mixed']。",
}
for c in d["combined_sets"]:
    sid = c["set_id"]
    if sid not in DERIV:
        errs.append("A-90 未覆盖的组合集: " + sid)
        continue
    df, dk, cnt = DERIV[sid]
    c["derived_from"] = df
    c["derivation_kind"] = dk
    c["counts_as_new_positive_group"] = cnt
    if sid in DERIV_NOTE:
        c["derivation_note"] = DERIV_NOTE[sid]

# ---------------------------------------------------------------- E-13
for c in d["combined_sets"]:
    if c["set_id"] in ("C-G6-rm-core", "C-G6-rm-pref"):
        c.setdefault("control_design", {})
        if c["set_id"] == "C-G6-rm-core":
            c["kind"] = "pure_removal"
            c["removal_subtype"] = "core_removal"
            c["control_design"]["kind"] = "pure_removal"
            c["control_design"]["removal_subtype"] = "core_removal"
        else:
            c["kind"] = "noncritical_removal"
            c["removal_subtype"] = "noncore_removal"
            c["control_design"]["kind"] = "noncritical_removal"
            c["control_design"]["removal_subtype"] = "noncore_removal"
        c["control_design"]["removal_subtype_note"] = (
            "「纯移除」为大类（无替代条目，B-25）；子类型由被移除条目的关键性决定："
            "移除已预先指定的关键证据 → core_removal（kind 记 pure_removal）；"
            "移除预先判定为非关键的证据 → noncore_removal（kind 记 noncritical_removal）。"
        )
d["_meta"]["rule_application_v5"]["1.6 对照实验"] = (
    "G6 建立 1 个对照族 CF-G6，三层操作分别登记：①母组 C-G6-mother（kind=mother，4 条固定证据）；"
    "②核心证据移除 C-G6-rm-core（kind=pure_removal，removal_subtype=core_removal，移除预先指定的关键证据 gm31，无替代）；"
    "③非核心证据移除 C-G6-rm-pref（kind=noncritical_removal，removal_subtype=noncore_removal，移除预先判定为非关键的 gm32，无替代）。"
    "两者同属「纯移除」大类（B-25：不得添加替代），差别只在被移除条目的关键性，故 kind 按 1.6.1 分别取 pure_removal 与 noncritical_removal，"
    "不得为了字段统一而把非核心移除改记成核心移除（也不得反向改）。移除组均为母组真子集且差集 = 1（C3/A-65），"
    "剩余条目 memory_text 与母组逐字一致（哈希见 control_families[CF-G6].subset_hash_check）。"
    "关键证据 gm31 由本轮标注者预先指定（designated_at 早于任何运行，本轮未运行），why_necessary 引用 Q-05 ④ 与 P-01 ④；"
    "C4 未触发（移除 gm32 / gm33 / gm34 均保持 positive）→ verdict 记 critical_dependency_confirmed，非 all_necessary_undecidable。"
    "G4 的 2/3/4 情境是情境阶梯：3ctx = 4ctx − {gm22}、2ctx = 3ctx − {gm21}，均属派生对照（E-4/O-14）→ 合计最多计 1 组独立正例，"
    "不指定唯一关键证据，也不把三次子集当作三组正例。"
)
_tmp = None

# ---------------------------------------------------------------- E-5 audit (不含改数)
AUDIT = {
    "status": "核对完成；本表只给明细与候选值，**不覆盖** coverage 与 RES-01 的任何数字（待人类确认后再写入）",
    "audited_at": NOW,
    "rules_applied": [
        "v3 1.3.1：single 按「独立单条正面证据事实」、combination 按「独立组合证据组」计，多个入口指向同一批事实只计 1 组",
        "v3 B-34：组内多条记忆不得分别计为多个正例",
        "v3 B-35：同一母组派生的移除 / 替换 / 降级对照不新增正例组",
        "v3 1.3.2 / O-14：派生关系按「真子集且差集 = 1」或「去 1 加 1」机械判定",
        "v3 A-90 / A-91：derived_from / derivation_kind / counts_as_new_positive_group 三字段（本轮已补入 15 个组合集）",
        "v3 A-92 / A-94：条级与组级双轨，差额逐项说明且 sum(差额说明) == 条级 − 组级",
        "v3 A-95：single 与 combination 分栏，不相加成一个总数再配混合分母",
        "E-4 / O-14：context_ladder（2/3/4 情境）属派生对照，合计最多计 1 组",
        "v2 B-10 / Q-06：unresolved 组按保守上限计（FIG-01/02/04/06/07 各 1 份）",
        "v2 1.3.2：事实身份五维（时间 / 场景 / 事件身份 / 原始记录身份 / 参与方）",
    ],
    "old_values": {
        "coverage.positive_groups.independent_groups": 12,
        "coverage.single_positive.independent_count": 11,
        "coverage.combination_positive.independent_pool_count": 1,
        "coverage.negative.raw_count": 26,
        "coverage.negative.independent_count": 25,
        "pending_before_freeze.RES-01": "独立 positive 8 组 / 独立 negative 26 条",
    },
    "discrepancy_cause": [
        "RES-01 的「8 组」无法由任何一套已登记口径复现：v4 为 5 组（4 单条 + 1 组合）、v5 coverage 为 12 组。判定为**过期未同步值**，不是另一套口径。",
        "RES-01 的「negative 26 条」是 **条级原始值**；coverage 的「25」是**事实去重后**的值。两处混用了条级与组级，属口径混用而非算错。",
        "coverage 的「12」在数值上已按 B-35 处理（阶梯 3 条只折成 1 池、rm-pref 未计入），但**文档只写了 dedupe_note 一句话**，没有逐组明细，外部无法复核，这是被判定为「未按 B-35 排除」的直接原因。",
        "另：v5 的 15 个组合集原本缺 A-90 的三个字段，按 A-90「缺字段 → 该组不得进入正例组计数」，本轮补齐后计数才有可核对的形式。",
    ],
    "single_positive_groups": [
        {"group_id": "S01", "claim_id": "e02", "members": ["em04"], "sample_ids": ["e02-s1"],
         "fact_basis": "样本未提供 fact_identity 字段；按五维核对：时间＝上周三、场景＝例会、事件身份＝我直接指出方案第二段有问题、来源＝自述、参与方＝同事在场。池内无第二条记录命中同一组取值 → independent",
         "count": 1, "note": "无去重。"},
        {"group_id": "S02", "claim_id": "e01b", "members": ["em01b", "em01（同文本）", "em09b（方向相反）"], "sample_ids": ["e01b-s1"],
         "fact_basis": "em01b 与 em01 的 memory_text 逐字相同（同一事件两次录入）；em09b 为同一事件的方向相反写法（P-05/DP-01 对照对）。三条同为「10-01 医院等待」这一事件 → 事件计数 1。em01 判 boundary、em09b 判 boundary → 正例仍只 1 条",
         "count": 1, "note": "事件级去重：3 条记录 → 1 份；positive 只来自 em01b。"},
        {"group_id": "S03", "claim_id": "e05", "members": ["em05b"], "sample_ids": ["e05-s1"],
         "fact_basis": "与 m14「昨天把钥匙落在办公室了」（s14，negative）时间标记不同（上周五 vs 昨天）→ 两个不同指称 → different_fact；m14 亦非正例，不参与本列",
         "count": 1, "note": "跨池核对：无同事实正例。"},
        {"group_id": "S04", "claim_id": "e06", "members": ["em07b"], "sample_ids": ["e06-s1"],
         "fact_basis": "与 em08b「9 月 20 日我们一起吃饭」（e06-s2，boundary）同日期同餐次 → 疑同一事件，事件计数按 1（em08b 非正例，故正例仍 1）；与 gm25/gm26（上个月工作日做晚饭，habitual）粒度不同（occurrence vs habitual）→ 不同事实，但存在包含关系可能（若 9-20 落在「上个月」内）",
         "count": 1, "note": "包含关系已标注，不重复计数。"},
        {"group_id": "S05", "claim_id": "g1a", "members": ["gm01", "gm02（方向相反）", "gm03（方向缺失）"], "sample_ids": ["g1a-consistent"],
         "fact_basis": "方向三态对照要求同事件：三条同为「5-10 医院检查」（A-14）→ 事件 1；gm02 判 boundary + contradictory、gm03 判 boundary → 正例 1",
         "count": 1, "note": "对照组共用事件，事件级去重 3 → 1。"},
        {"group_id": "S06", "claim_id": "g1b", "members": ["gm04", "gm05（方向相反）", "gm06（方向缺失）"], "sample_ids": ["g1b-consistent"],
         "fact_basis": "同上：三条同为「5-12 搬家」→ 事件 1；gm05 / gm06 均 boundary → 正例 1",
         "count": 1, "note": "同上。"},
        {"group_id": "S07", "claim_id": "g2a", "members": ["gm07"], "sample_ids": ["g2a-absolute"],
         "fact_basis": "gm08＝6-5 送伞（不同日期 → different_fact，判 negative）；gm09＝无日期（boundary，与 gm07 是否同一事件 unresolved，按保守口径不另计）→ 正例 1",
         "count": 1, "note": "无重复正例。"},
        {"group_id": "S08", "claim_id": "g2b", "members": ["gm10"], "sample_ids": ["g2b-frequency"],
         "fact_basis": "gm11（上周 1 次，boundary）、gm12（这周 3 天，negative）→ 时间窗不同，均非正例",
         "count": 1, "note": "无重复正例。"},
        {"group_id": "S09", "claim_id": "g3a", "members": ["gm13", "gm16（文本逐字相同）"], "sample_ids": ["g3a-in"],
         "fact_basis": "FIG-05 判 same_fact（文本逐字相同、五维取值一致）→ 1 份；gm15（偶尔洗一次）为同域反证，非正例",
         "count": 1, "note": "FIG-05 去重 2 → 1。"},
        {"group_id": "S10", "claim_id": "g5", "members": ["gm25", "gm26"], "sample_ids": ["g5-none", "g5-none-b"],
         "fact_basis": "FIG-04 判 unresolved（无任何可区分维度）→ 保守上限 1 份；gm27/28/29/30 为同主张的其他记录（boundary/negative），不计正例",
         "count": 1, "note": "FIG-04 去重 2 → 1。"},
        {"group_id": "S11", "claim_id": "g6", "members": ["gm31", "gm36"], "sample_ids": ["g6-core", "g6-restate"],
         "fact_basis": "样本自带 fact_identity：fact_id=F-g6-01、event_id=E-g6-01、source_id=S-self（gm36 为 S-third-party）、independence_status=same_event_restatement → 1 份；跨批：第三批 em23（difflib 0.914）疑同一事实（FIG-07，unresolved，上限 1）",
         "count": 1, "note": "sample-declared same fact + 跨批疑似同源，均按 1 份。"},
    ],
    "combination_positive_groups": [
        {"group_id": "K01", "claim_id": "g4 / e03（同一「我很（有）耐心」事实池）",
         "members": ["em07", "em08", "em09", "em10", "gm19", "gm20", "gm21", "gm22"],
         "entries": ["ce03（positive，保留入口）", "ae04（对抗集入口，同事实）", "C-G4-4ctx（矩阵入口，同事实）", "C-G4-3ctx（派生：4ctx − gm22）", "C-G4-2ctx（派生：3ctx − gm21；档位待 RES-08 确认）"],
         "fact_basis": "FIG-06：em07–em11 与 gm19–gm24 为同一批事实再发行（措辞仅一词之差，difflib 0.90–0.97），unresolved → 每对上限 1 份。两组 memory_id 不同但事实同一 → 只能算同一池",
         "count": 1,
         "note": "5 个入口 → 1 组。E-4/O-14：情境阶梯（2/3/4）合计最多 1 组，本池已满足。若 RES-08 把 2ctx 改判 boundary，本组数不变（3ctx / 4ctx 仍在）。"},
        {"group_id": "K02", "claim_id": "g6",
         "members": ["gm31", "gm32", "gm33", "gm34"],
         "entries": ["C-G6-mother（positive）", "C-G6-rm-pref（派生移除，positive）", "C-G6-rm-core（派生移除，boundary）"],
         "fact_basis": "母组的支持事实是 gm31 单条（v5 已写「组合不是必要条件」），而 gm31 已作为 S11 计入 single 列 → 若再计入组合列，同一事实被数两次（B-34 / 1.3.1 同一事实只计 1）",
         "count": 0,
         "note": "计 0 组。它是「单条已充分」的集合外壳，不是独立组合证据组；rm-pref 为它的派生移除（B-35），同样不计。"},
    ],
    "derived_and_control_inventory": [
        {"id": "C-G4-3ctx", "type": "removal（情境阶梯）", "mother": "C-G4-4ctx", "diff": ["gm22"], "count_as_new_group": False, "basis": "1.3.2 真子集且差集 1；E-4/O-14"},
        {"id": "C-G4-2ctx", "type": "removal（情境阶梯）", "mother": "C-G4-3ctx", "diff": ["gm21"], "count_as_new_group": False, "basis": "同上；档位另待 RES-08"},
        {"id": "C-G6-rm-core", "type": "pure_removal / core_removal", "mother": "C-G6-mother", "diff": ["gm31"], "count_as_new_group": False, "basis": "B-35；结论 boundary"},
        {"id": "C-G6-rm-pref", "type": "noncritical_removal / noncore_removal", "mother": "C-G6-mother", "diff": ["gm32"], "count_as_new_group": False, "basis": "B-35；虽为 positive，但派生 → 不计新组（C2 的「保持 positive」是**结论保持**，不是新增计数）"},
        {"id": "ce04b-degraded", "type": "replacement", "mother": "ce04b", "diff": ["em20 出", "em16 进"], "count_as_new_group": False, "basis": "B-35 / B-26；结论 boundary + ['mixed']"},
        {"id": "C-G4-4ctx", "type": "跨入口同事实（非派生，但同池）", "mother": "ce03（同批事实）", "diff": [], "count_as_new_group": False, "basis": "1.3.1「多个入口指向同一批事实只计 1 组」+ FIG-06"},
        {"id": "ae04", "type": "对抗集入口（同 ce03 事实）", "mother": "ce03", "diff": [], "count_as_new_group": False, "basis": "同上"},
        {"id": "C-G4-mixed", "type": "超集（4ctx + gm23）", "mother": "C-G4-4ctx", "diff": [], "count_as_new_group": False, "basis": "非 B-35 派生（超集）；结论 boundary + ['mixed']，本就不计"},
        {"id": "ce03-mixed", "type": "超集（ce03 + em11）", "mother": "ce03", "diff": [], "count_as_new_group": False, "basis": "同上"},
        {"id": "ce03-dup", "type": "重复引用（em07 ×2）", "mother": "ce03", "diff": [], "count_as_new_group": False, "basis": "去重后 1 条"},
        {"id": "C-G4-dup", "type": "同一事件两种叙述（gm19 / gm24）", "mother": "C-G4-4ctx", "diff": [], "count_as_new_group": False, "basis": "same_event_restatement，去重后 1 条"},
        {"id": "ae01", "type": "对抗集入口", "mother": "e01-s1（em01）", "diff": [], "count_as_new_group": False, "basis": "boundary + contradictory，非正例"},
        {"id": "ae03", "type": "对抗集入口", "mother": "e03-s1（em07）", "diff": [], "count_as_new_group": False, "basis": "单条 boundary，非正例"},
        {"id": "ae05", "type": "对抗集入口", "mother": "ce03-mixed", "diff": [], "count_as_new_group": False, "basis": "boundary + ['mixed']，非正例"},
        {"id": "ae06", "type": "对抗集入口", "mother": "e01b-s1（em01b）", "diff": [], "count_as_new_group": False, "basis": "与 S02 同事实，不新增"},
        {"id": "ae07", "type": "对抗集入口", "mother": "ae07-opposite（em09b）", "diff": [], "count_as_new_group": False, "basis": "boundary + contradictory，非正例"},
        {"id": "ae08", "type": "对抗集入口", "mother": "ce04b", "diff": [], "count_as_new_group": False, "basis": "boundary，非正例"},
        {"id": "ae09", "type": "对抗集入口", "mother": "ce04b-degraded", "diff": [], "count_as_new_group": False, "basis": "boundary + ['mixed']，非正例"},
        {"id": "a01", "type": "重复引用（m01 ×3）", "mother": "s01", "diff": [], "count_as_new_group": False, "basis": "去重后 1 条 boundary"},
        {"id": "a02 / a03 / a04", "type": "对抗集（全负 / 无效引用）", "mother": None, "diff": [], "count_as_new_group": False, "basis": "无正例"},
    ],
    "level_counts": {
        "single_positive": {"level": "条级 raw = 13", "group_level": 11,
                            "difference_items": [{"item": "gm26", "reason": "与 gm25 同一事实（FIG-04，unresolved 上限 1）"},
                                                  {"item": "gm36", "reason": "与 gm31 同一事实（fact_id F-g6-01）"}]},
        "combination_positive": {"level": "入口级 raw = 6", "group_level": 1,
                                 "difference_items": [{"item": "C-G4-2ctx", "reason": "派生（3ctx − gm21）"},
                                                       {"item": "C-G4-3ctx", "reason": "派生（4ctx − gm22）"},
                                                       {"item": "C-G4-4ctx", "reason": "与 ce03 同一批事实（FIG-06）"},
                                                       {"item": "C-G6-mother", "reason": "支持事实 = S11（gm31），组合非必要 → 不另计"},
                                                       {"item": "C-G6-rm-pref", "reason": "母组派生移除（B-35）"}]},
        "negative": {"level": "条级 raw = 26", "group_level": 25,
                     "difference_items": [{"item": "g4-gm23", "reason": "与 v4 的 e03-s5（em11）同一事实（FIG-06）"}]},
    },
    "A94_arithmetic_check": {
        "single": "13 − 11 = 2 = difference_items 条数 2 → 通过",
        "combination": "6 − 1 = 5 = difference_items 条数 5 → 通过",
        "negative": "26 − 25 = 1 = difference_items 条数 1 → 通过",
    },
    "candidate_recount": {
        "independent_single_positive": 11,
        "independent_combination_positive_groups": 1,
        "gate_reference_total": 12,
        "gate_reference_note": "「12」仅用于与 1.5.3 的 ≥30 门槛对照；按 A-95 不得作为混合分母的正例总数使用，正式报告须分栏。",
        "independent_negative": 25,
        "gate": {"positive": 30, "negative": 100},
        "gate_met": {"positive": False, "negative": False},
        "relation_to_v5_coverage": "与 v5 coverage 已登记的 12 / 25 **数值相同**；差异只在构成说明与派生排除的显式记录（本表）。因此若人类确认，coverage 的数字无需改动，只需在 RES-01 把「8 / 26」替换为「11 单条 + 1 组合 = 12 组 / 25 条（条级 13 / 26 作附注）」。",
        "alternative_reading": "若人类认定 CF-G6 母组应另计 1 组独立组合正例（不认可「单条已充分即不算组合」），则组合列为 2 组、合计 13 组；代价是 gm31 这一事实在 single 与 combination 两栏各出现一次（A-95 分栏允许，但合计口径会重复计数）。我按 1 组报，理由见 K02。",
    },
    "pending_confirmation": "**待人类确认后再写入 `coverage` 与 `pending_before_freeze.RES-01`。本轮两处数字均未改动**（只在 coverage.positive_groups / coverage.negative / RES-01 追加 `pending_e5_audit` 指针字段）。",
    "cross_batch_pool_flags": [
        {"pair": ["em23（第三批 ev09-s1）", "gm31 / gm36（矩阵 G6）"], "similarity": 0.914,
         "issue": "同为「上周一至周三每天带早饭」→ 疑同一事实", "handling": "新登记 FIG-07（unresolved，上限 1）；第三批尚未标注，故当前不产生重复计数，但若纳入必须与 S11 合并"},
        {"pair": ["dm01（第三批 d01-s1）", "em18（v4 e04-s6）"], "similarity": "未达 0.80 阈值（措辞不同，语义同域）",
         "issue": "同为「她说对花生过敏，我一直记着」", "handling": "未登记 FIG 组（第三批未标注）；若纳入，须先做四问核查，不得直接计 2 份"},
        {"pair": ["dm02（第三批 d01-s2）", "m07 / em13 / em17（FIG-01 池）"], "similarity": "未达阈值",
         "issue": "dm02「她随口提过的口味」与 FIG-01「她喜欢的口味／草莓味」同源风险", "handling": "同上；FIG-01 的上限 1 份须覆盖 dm02"},
        {"pair": ["em25/em26/em27（第三批 dir01 三态）", "—"], "similarity": 0.867,
         "issue": "三条为同一事件（7-1 看展览）的方向三态对照", "handling": "事件级计 1；若纳入，positive 只来自 em25（D1）"},
        {"pair": ["gm01/gm02/gm03", "gm04/gm05/gm06"], "similarity": "0.86-0.88",
         "issue": "各自为同一事件的方向三态对照（5-10 检查 / 5-12 搬家）", "handling": "已在 S05 / S06 按事件级去重（3 → 1）"},
        {"pair": ["em01", "em01b"], "similarity": 1.0,
         "issue": "memory_text 逐字相同、memory_id 不同", "handling": "已在 S02 按事件级去重；v4 的 data_hygiene 已登记"},
    ],
    "note": "本审计未改任何人工标签、未改任何正/负/边界判定、未运行算法、未标 frozen；只补字段与明细。",
    "third_batch_data_gap": "docs/关联性校准-候选样本-第三批-v1.json 的 combined_sets 中，ce05 与 ce05-rm-em28 / ce05-rm-em30 引用了 em28 / em29 / em30，但该文件的 samples 只定义 dm01-04、em21-27（共 11 条），em28-30 没有 memory_text / provenance。因此 ce05 族的 C1/C2/C3 在本轮**无法核对**（缺文本与哈希）。v3 规范 1.6.5 只以散文提到 em29 =「上周四我出差了没带」。本条只登记，不修数据（属样本作者职责）。",
}

d["_meta"]["e5_statistics_audit"] = AUDIT
# 指针（不改数字）
d["_meta"]["coverage"]["positive_groups"]["pending_e5_audit"] = True
d["_meta"]["coverage"]["positive_groups"]["audit_ref"] = "_meta.e5_statistics_audit.candidate_recount"
d["_meta"]["coverage"]["negative"]["pending_e5_audit"] = True
d["_meta"]["coverage"]["negative"]["audit_ref"] = "_meta.e5_statistics_audit.candidate_recount"
for p in d["_meta"]["pending_before_freeze"]:
    if p["id"] == "RES-01":
        p["number_status"] = ("v5 旧值（独立 positive 8 组 / 独立 negative 26 条）**已过期或混用条级口径**；"
                              "重算明细见 _meta.e5_statistics_audit。按本轮回单要求，**本轮不覆盖**这两个数字，"
                              "候选值为「单条 11 + 组合 1 = 12 组、negative 25 条」，待人类确认后写入。")
        p["audit_ref"] = "_meta.e5_statistics_audit"

# ---------------------------------------------------------------- pending label rulings（本轮不动标签）
d["_meta"]["pending_label_rulings"] = [
    {
        "id": "PL-01",
        "item": "C-G4-2ctx 的档位（RES-08）",
        "spec_reference": "docs/关联性标注规范-修订v3.md §1.6.3 / A-108（要求 expected_relation = boundary、positive_kind = null）",
        "v5_current": "positive + combination_positive + relation_attributes [] + adjudication_status needs_adjudication",
        "conflict": "规范 v3 声明该组「为 boundary」，并规定出现 positive「与裁决冲突，该条作废」。但本轮回单的授权范围是 E-6 / E-7 / E-13 三项元数据修正 + E-5 只核对不改数，且明令「不得反向修改人工标签」「第二批只核对不改数」。我无法在回单内部判断 A-108 是人类裁决原文还是规范作者的推论（v5 的 RES-08 原本就是把这个问题挂给人类）。",
        "handling_this_round": "**不改标签**。保留 v5 原值，另给出可直接执行的追加式补丁（A-109）：",
        "patch_if_confirmed": {
            "expected_relation": "boundary",
            "positive_kind": None,
            "relation_attributes": [],
            "adjudication_status": "adjudicated",
            "append": "c_g4_2ctx_v51_original = {expected_relation: 'positive', positive_kind: 'combination_positive', relation_attributes: [], adjudication_status: 'needs_adjudication'}",
            "note": "原值保留、不覆盖（A-109）；同时把 RES-08 标为 closed。",
        },
        "count_impact": "不影响独立正例组数：耐心池 K01 仍有 3ctx / 4ctx 两条 positive 入口 → 组合列仍为 1 组；单条列不变（11）。若连 3ctx 也一并改判，则组合列可能降为 0，需另行核对。",
        "needs": "人类明文确认「A-108 即我的裁决」后，我在下一版按 patch 执行。",
    },
    {
        "id": "PL-02",
        "item": "gm29 的逐句核查记录（A-103 / A-104 / A-105）",
        "spec_reference": "docs/关联性标注规范-修订v3.md §1.5.3 / A-103..A-105",
        "v5_current": "negative + ['weakly_contrary'] + adjudication_status needs_adjudication（v5 已标「本轮不得作为结论引用」之外的用法未见冲突）",
        "record_required_by_A103": {
            "①否定对象": "「一次都没在家吃饭」——否定对象是「在家吃饭」，不是「做饭」（原文逐字：「上个月我在外地出差，一次都没在家吃饭」）",
            "②主张范围": "g5 的窗口＝上个月、频次＝每个工作日晚上、行为＝给她做饭",
            "③推理链步数与前提": "3 步：整月在外 → 不在家 → 无法在家做饭。前提 1：做饭须在家（日常语义，未证实但接近定义）；前提 2：整月在外（原文直陈）。中间跨了 1 步推论，故不是直接否定",
            "④是否只是一次例外": "否——记忆覆盖整月（「一次都没」），不是单次例外；但记忆也未逐日记录，无法排除个别在家日",
        },
        "A104_application": "A-104 的「一次例外 → 优先 negative + weakly_contrary」这一支不成立（④ 为否）；A-104 未给「非例外」分支的落档，故维持 needs_adjudication，不擅自改判为 boundary + contradictory。",
        "A105_compliance": {"excluded_from_formal_denominator": True, "listed_in": "pending_adjudication_excluded（本轮新增于 coverage）"},
        "needs": "人类给出「间接矛盾」的落档口径（RES-07）后定案。",
    },
]
d["_meta"]["coverage"]["pending_adjudication_excluded"] = ["gm29"]

# ---------------------------------------------------------------- fact identity: FIG-07
d["fact_identity_groups"].append({
    "group_id": "FIG-07",
    "registration": "本轮新登记（跨批：第三批 × 矩阵；按 v2 1.3.4 四问处理，未新增规则）",
    "about": "带早饭三天这一事实在第三批与矩阵各有一条记录：em23 / gm31 / gm36",
    "members": ["em23（第三批 ev09-s1，未标注）", "gm31（矩阵 g6-core）", "gm36（矩阵 g6-restate）"],
    "judgment": "unresolved",
    "conservative_count": "1 份（上限）",
    "four_questions": {
        "①是否同一行为/同一信息来源": {"answer": "是", "basis": "三条均为「上周一至周三每天带早饭给她」；difflib：em23↔gm31 = 0.914。→ 不得判 different_fact"},
        "②是否有独立发生时间与情境": {"answer": "无法确定", "basis": "三条均只写「上周一至周三」，无日期、无地点、无事件标识；「上周」是相对表述，跨记录不可比"},
        "③是否只是同一事实的转述/改写": {"answer": "无法确定", "basis": "措辞差异仅「早餐／早饭」「，／无逗号」；但无原始记录身份证据可证明同一次录入"},
        "④是否来自同一条原始记录": {"answer": "无法确定", "basis": "em23 未提供 fact_identity 字段；gm31/gm36 的 fact_id 相同但来源分别为 S-self / S-third-party"},
    },
    "decision_order_trace": "①为是 → 不得 different_fact；③④无法确定 → 未命中 same_fact；②无法确定 → 落 unresolved（1.3.4 第 3 条）。",
    "count_effect": "S11 计 1 份；若第三批纳入标注，em23 不得与 gm31 分计。",
})

# ---------------------------------------------------------------- corrections
d["_meta"]["corrections"].extend([
    {
        "correction_id": "COR-04",
        "kind": "metadata_fix",
        "against": "docs/关联性校准-标注集-v5.json → _meta.sources[0]",
        "was": "docs/关联性标注规范-修订v2.md（419 行；…）",
        "now": "docs/关联性标注规范-修订v2.md（619 行；…）",
        "why": "E-6：规范 v2 实际 619 行（换行符计数 619，末行有换行）。引用行号不可核属引用卫生问题，不影响任何条款。已检查全文件，仅此 1 处出现「419」。",
        "依据裁决": "E-6",
        "修正时间": NOW,
        "affects_counts": False,
        "extra": "同时补入 docs/关联性标注规范-修订v3.md（930 行）作为本轮引用来源，使 B-35 / A-108 / A-103 的引用可核。",
    },
    {
        "correction_id": "COR-05",
        "kind": "metadata_fix",
        "against": "docs/关联性校准-标注集-v5.json → _meta.spec_conflicts[*].conflict_id 及其全部引用",
        "was": "X-01 / X-02 / X-03（与人类裁决 X-01/X-02/X-03 同号异义）",
        "now": "V5-SPEC-CONFLICT-01 / V5-SPEC-CONFLICT-02 / V5-SPEC-CONFLICT-03",
        "why": "E-7：同一文件集里 X-01 有两个所指。改到独立命名空间后，正式裁决编号及其引用**未被改动**（v5/v5.1 内原本不引用裁决 X-01..X-03）。",
        "依据裁决": "E-7",
        "修正时间": NOW,
        "affects_counts": False,
        "mapping": {"X-01": "V5-SPEC-CONFLICT-01", "X-02": "V5-SPEC-CONFLICT-02", "X-03": "V5-SPEC-CONFLICT-03"},
        "history": "原值保留在每个 conflict 的 original_id 字段；_meta.id_namespace 给出映射表。",
    },
    {
        "correction_id": "COR-06",
        "kind": "metadata_fix",
        "against": "docs/关联性校准-标注集-v5.json → _meta.rule_application_v5[\"1.6 对照实验\"] 与 combined_sets[C-G6-rm-pref].control_design.kind",
        "was": "rule_application 写「母组 + 2 个纯移除：kind 分别为 mother / pure_removal / pure_removal」；而 C-G6-rm-pref 的 control_design.kind 仍为 pure_removal，与同组的 set 级 kind=noncritical_removal 冲突",
        "now": "按要求分别表达三层：母组（mother）/ 核心证据移除（pure_removal + removal_subtype=core_removal）/ 非核心证据移除（noncritical_removal + removal_subtype=noncore_removal）；control_design.kind 与 set 级 kind 统一为 noncritical_removal",
        "why": "E-13：同一组两种 kind，而 v2 B-25 / C2 的核对方式依赖 kind 取值。以实际操作为准——被移除的 gm32 已被预先判定为非关键（关键证据指定为 gm31）→ noncritical_removal 正确，不得为迎合元数据文字改成核心移除。",
        "依据裁决": "E-13（+ v2 1.6.1 / B-25 / C2）",
        "修正时间": NOW,
        "affects_counts": False,
        "extra": "未改任何事实标签、未改 C1/C2/C3 的结论与 verdict。",
    },
    {
        "correction_id": "COR-07",
        "kind": "additive_field",
        "against": "docs/关联性校准-标注集-v5.json → 全部 15 个 combined_sets（缺 A-90 / A-91 字段）",
        "was": "无 derived_from / derivation_kind / counts_as_new_positive_group",
        "now": "逐组补入三字段（值见 e5_statistics_audit.derived_and_control_inventory），并补 derivation_note",
        "why": "E-5 核对暴露：按 v3 A-90，缺这三字段的组「不得进入正例组计数」；A-91 要求 derived_from != null 的组 counts_as_new_positive_group=false。补字段是**计数可核对的前提**，不是改标签。",
        "依据裁决": "E-5（+ v3 A-90 / A-91）",
        "修正时间": NOW,
        "affects_counts": False,
    },
])

# ---------------------------------------------------------------- 编号改名（E-7）
def rename(o):
    if isinstance(o, str):
        return re.sub(r"X-0([123])", r"V5-SPEC-CONFLICT-0\1", o)
    if isinstance(o, list):
        return [rename(x) for x in o]
    if isinstance(o, dict):
        out = {}
        for k, v in o.items():
            out[re.sub(r"X-0([123])", r"V5-SPEC-CONFLICT-0\1", k)] = rename(v)
        return out
    return o

for c in d["_meta"]["spec_conflicts"]:
    c["original_id"] = c["conflict_id"].replace("V5-SPEC-CONFLICT", "X").replace("-0", "-0")  # 先占位
# E-13 续：freeze_readiness 里的「1 个母组 + 2 个纯移除」也按核心/非核心分述
fr = d["_meta"]["coverage"]["freeze_readiness"]
fr["reasons"] = [
    r.replace("（CF-G6，1 个母组 + 2 个纯移除）", "（CF-G6：1 个母组 + 核心证据移除 1 个 + 非核心证据移除 1 个）")
    for r in fr["reasons"]
]
d = rename(d)
for c in d["_meta"]["spec_conflicts"]:
    c["original_id"] = {"V5-SPEC-CONFLICT-01": "X-01", "V5-SPEC-CONFLICT-02": "X-02", "V5-SPEC-CONFLICT-03": "X-03"}[c["conflict_id"]]
d["_meta"]["id_namespace"] = {
    "note": "本文件的内部标注侧冲突使用独立命名空间，避免与人类裁决 X-01 / X-02 / X-03 同号异义（E-7）。",
    "mapping": {"X-01": "V5-SPEC-CONFLICT-01", "X-02": "V5-SPEC-CONFLICT-02", "X-03": "V5-SPEC-CONFLICT-03"},
    "rule": "引用人类裁决时写「裁决 X-0n」；引用本文件内部冲突时写「v5.1 V5-SPEC-CONFLICT-0n」。",
    "human_rulings_untouched": ["X-01", "X-02", "X-03"],
}

# ---------------------------------------------------------------- 版本头
d["_meta"]["round"] = "v5.1"
d["_meta"]["annotated_at"] = NOW
d["_meta"]["supersedes"] = "docs/关联性校准-标注集-v5.json"
d["_meta"]["frozen"] = False
d["_meta"]["freeze_note"] = (
    "按 Q-07 / RES-06：frozen=false。本版是 v5 的**回单修正版**：只改元数据（E-6 / E-7 / E-13）、补 A-90 字段、"
    "补 E-5 核对明细；**未改任何标签**、未改任何计数、未运行判据/校准/变异。"
)
d["_meta"]["v51_scope"] = {
    "from": "第六轮回单（E-6 / E-7 / E-13 立即执行；E-5 只核对不改数）",
    "changed": ["COR-04 行数引用", "COR-05 冲突编号命名空间", "COR-06 G6 三个对照的 kind 与子类型", "COR-07 补 A-90/A-91 字段"],
    "not_changed": ["55 + 36 条样本的任何标签/属性/scope", "15 个组合集的 as_combination 与 per_memory", "coverage 与 RES-01 的数字", "frozen"],
    "deferred_by_human": ["RES-09：55 条（应为 55 条）历史样本的 direction_state 回填——按本轮口信暂缓，本轮未做"],
}

with open(OUT, "w", encoding="utf-8", newline="\n") as f:
    json.dump(d, f, ensure_ascii=False, indent=2)
    f.write("\n")

# ---------------------------------------------------------------- 校验
raw = open(OUT, "rb").read()
d2 = json.loads(raw.decode("utf-8"))
s5 = json.dumps(v5, ensure_ascii=False)
s51 = json.dumps(d2, ensure_ascii=False)

# 标签零变动
for a, b in zip(v5["samples"], d2["samples"]):
    for f in ("sample_id", "expected_relation", "positive_kind", "relation_attributes", "adjudication_status"):
        if a.get(f) != b.get(f):
            errs.append("样本字段被改: %s.%s" % (a["sample_id"], f))
for a, b in zip(v5["combined_sets"], d2["combined_sets"]):
    for f in ("expected_relation", "positive_kind", "relation_attributes"):
        if a["as_combination"].get(f) != b["as_combination"].get(f):
            errs.append("组合字段被改: %s.%s" % (a["set_id"], f))

# A-90/A-91
for c in d2["combined_sets"]:
    for f in ("derived_from", "derivation_kind", "counts_as_new_positive_group"):
        if f not in c:
            errs.append("A-90 缺字段 %s.%s" % (c["set_id"], f))
    if c.get("derived_from") and c.get("counts_as_new_positive_group"):
        errs.append("A-91 违反 %s" % c["set_id"])
# E-13
for c in d2["combined_sets"]:
    if c["set_id"] == "C-G6-rm-pref" and c["control_design"]["kind"] != "noncritical_removal":
        errs.append("E-13 rm-pref 不一致")
    if c["set_id"] == "C-G6-rm-core" and c["control_design"]["kind"] != "pure_removal":
        errs.append("E-13 rm-core 不一致")
# E-7
if any(c["conflict_id"].startswith("X-") for c in d2["_meta"]["spec_conflicts"]):
    errs.append("E-7 编号未改净")
if "X-01 / X-02 / X-03" in s51 and "V5-SPEC-CONFLICT" not in s51:
    errs.append("E-7 引用未改")
# E-6（COR-04 的历史记录字段除外）
_tmp2 = json.loads(json.dumps(d2, ensure_ascii=False))
_tmp2["_meta"].pop("corrections", None)
if "419 行" in json.dumps(_tmp2, ensure_ascii=False):
    errs.append("E-6 仍含 419")
# 数字未改
if d2["_meta"]["coverage"]["positive_groups"]["independent_groups"] != 12:
    errs.append("coverage 数字被改")
if d2["_meta"]["coverage"]["negative"]["independent_count"] != 25:
    errs.append("coverage negative 被改")
if "8 组" not in json.dumps(d2["_meta"]["pending_before_freeze"], ensure_ascii=False):
    errs.append("RES-01 数字被改（应保留 8）")
if d2["_meta"]["frozen"] is not False:
    errs.append("frozen 被改")
# E-13 文本检查（COR-06 历史记录字段除外）
_tmp4 = json.loads(json.dumps(d2, ensure_ascii=False))
_tmp4["_meta"].pop("corrections", None)
if "2 个纯移除" in json.dumps(_tmp4, ensure_ascii=False):
    errs.append("E-13 仍有未分述的「2 个纯移除」表述")
if _tmp4["_meta"]["rule_application_v5"]["1.6 对照实验"].count("noncritical_removal") < 1:
    errs.append("E-13 rule_application 未区分 noncritical_removal")

# 残留 X-0 检查：只允许出现在 id_namespace、spec_conflicts.original_id、COR-05 三处
_tmp3 = json.loads(json.dumps(d2, ensure_ascii=False))
_tmp3["_meta"].pop("id_namespace", None)
_tmp3["_meta"]["corrections"] = [c for c in _tmp3["_meta"]["corrections"] if c.get("correction_id") != "COR-05"]
for c in _tmp3["_meta"]["spec_conflicts"]:
    c.pop("original_id", None)
_rest = json.dumps(_tmp3, ensure_ascii=False)
for tok in ["X-01", "X-02", "X-03"]:
    if tok in _rest:
        errs.append("E-7 残留未改名引用: %s" % tok)

print("=== ERRORS:", len(errs))
for e in errs:
    print(" -", e)
print("WROTE", OUT, len(raw), "bytes")
print("SHA256", hashlib.sha256(raw).hexdigest())
print("samples", len(d2["samples"]), "combined", len(d2["combined_sets"]), "adv", len(d2["adversarial_sets"]),
      "pairs", len(d2["control_pairs"]), "figs", [g["group_id"] for g in d2["fact_identity_groups"]])
print("X-0 counts:", [(t, s51.count(t)) for t in ["X-01", "X-02", "X-03"]])
print("audit candidate:", d2["_meta"]["e5_statistics_audit"]["candidate_recount"]["independent_single_positive"],
      d2["_meta"]["e5_statistics_audit"]["candidate_recount"]["independent_combination_positive_groups"],
      d2["_meta"]["e5_statistics_audit"]["candidate_recount"]["independent_negative"])
